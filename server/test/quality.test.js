const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdtemp, rm, rmdir, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const mysql = require('mysql2/promise');
const readQaAccounts = require('../../scripts/qa-accounts.cjs');
const { requireAuth, requireRole, getClientRole } = require('../auth/sessionAuth');

test('role middleware authenticates sessions and recognizes the LGU administrator role', () => {
  let status;
  const response = { status(value) { status = value; return this; }, json() {} };
  requireAuth({}, response, () => assert.fail('Anonymous request was accepted'));
  assert.equal(status, 401);
  requireRole('admin')({ session: { userId: 1, accountRole: 'commuter' } }, response, () => assert.fail('Wrong role was accepted'));
  assert.equal(status, 403);
  requireRole('admin')({ session: { userId: 2, accountRole: 'lgu' } }, response, () => { status = 200; });
  assert.equal(status, 200);
  assert.equal(getClientRole('lgu'), 'admin');
});

async function startApplication(t, storage) {
  process.env.HOST = '127.0.0.1';
  process.env.PORT = '0';
  process.env.DOCUMENT_UPLOAD_DIR = storage;
  process.env.SESSION_COOKIE_SECURE = 'false';
  const { start, stop } = require('../index');
  let server;
  t.after(async () => {
    try {
      await stop(server);
    } finally {
      await rmdir(storage);
    }
  });
  server = await start();
  return 'http://127.0.0.1:' + server.address().port;
}

test('MySQL API regression checks', { skip: !process.env.QA_ACCOUNTS_FILE && 'requires a disposable, seeded MySQL database' }, async (t) => {
  const credentials = readQaAccounts();
  const storage = await mkdtemp(path.join(tmpdir(), 'trikesecure-test-documents-'));
  const base = await startApplication(t, storage);
  async function request(route, { cookie, method = 'GET', data } = {}) {
    const headers = data ? { 'Content-Type': 'application/json' } : {};
    if (cookie) headers.Cookie = cookie;
    const response = await fetch(base + route, { method, headers, body: JSON.stringify(data), signal: AbortSignal.timeout(10000) });
    const body = response.headers.get('content-type')?.includes('application/json') ? await response.json() : await response.text();
    return { status: response.status, body, headers: response.headers };
  }
  async function signIn(account) {
    const response = await request('/api/auth/login', { method: 'POST', data: account });
    assert.equal(response.status, 200);
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    assert.match(cookie, /^sid=/);
    return cookie;
  }
  const sessions = {};
  for (const [role, account] of Object.entries(credentials)) sessions[role] = await signIn(account);
  assert.equal((await request('/api/ready')).status, 200);

  await t.test('protects synthetic documents and preserves authorized downloads', async () => {
    const filename = Date.now() + '-' + randomUUID() + '.pdf';
    const documentUrl = '/uploads/driver-documents/' + filename;
    const file = path.join(storage, filename);
    await writeFile(file, 'Synthetic QA document');
    const db = await mysql.createConnection({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
    });
    const [[original]] = await db.execute(
      'SELECT d.driver_license_document AS document FROM drivers d JOIN users u ON d.user_id = u.user_id WHERE u.email = ?',
      [credentials.driver.email],
    );
    const update = 'UPDATE drivers d JOIN users u ON d.user_id = u.user_id SET d.driver_license_document = ? WHERE u.email = ?';
    try {
      await db.execute(update, [documentUrl, credentials.driver.email]);
      assert.equal((await request(documentUrl)).status, 401);
      assert.equal((await request(documentUrl, { cookie: sessions.commuter })).status, 404);
      for (const role of ['driver', 'president', 'lgu']) {
        const result = await request(documentUrl, { cookie: sessions[role] });
        assert.equal(result.status, 200, role);
        assert.equal(result.body, 'Synthetic QA document');
        assert.equal(result.headers.get('cache-control'), 'private, no-store');
      }
    } finally {
      await db.execute(update, [original.document, credentials.driver.email]);
      await db.end();
      await rm(file, { force: true });
    }
  });

  const trip = { pickup: 'QA Plaza', dropoff: 'QA Market', pickupLat: 14.072, pickupLng: 120.629, dropoffLat: 14.077, dropoffLng: 120.632 };
  const book = (cookie) => request('/api/rides/request', { method: 'POST', cookie, data: trip });
  const operate = (id, action) => request('/api/rides/' + id + '/' + action, { method: 'POST', cookie: sessions.driver });

  await t.test('allows one concurrent booking and keeps SOS retries idempotent through acknowledgment and resolution', async () => {
    const bookings = await Promise.all(Array.from({ length: 5 }, () => book(sessions.commuter)));
    assert.deepEqual(bookings.map((response) => response.status).sort(), [201, 409, 409, 409, 409]);
    const ride = bookings.find((response) => response.status === 201).body.requestId;
    assert.equal((await operate(ride, 'accept')).body.status, 'accepted');
    const payload = { rideId: ride, latitude: null, longitude: null, requestKey: randomUUID() };
    const options = { method: 'POST', cookie: sessions.commuter, data: payload };
    const [first, retry] = await Promise.all([request('/api/sos', options), request('/api/sos', options)]);
    assert.equal(first.status, 201);
    assert.equal(first.body.workflowStatus, 'submitted');
    assert.equal(first.body.hasLocation, false);
    assert.equal(retry.body.alertId, first.body.alertId);

    const adminPath = '/api/admin/sos-alerts/' + first.body.alertId;
    const statusPath = '/api/sos/' + first.body.alertId;
    const adminAction = { method: 'PATCH', cookie: sessions.lgu };
    const commuter = { cookie: sessions.commuter };
    assert.equal((await request(adminPath + '/acknowledge', adminAction)).status, 200);
    assert.equal((await request(statusPath, commuter)).body.workflowStatus, 'acknowledged');
    assert.equal((await request(adminPath + '/resolve', adminAction)).status, 200);
    assert.equal((await request(statusPath, commuter)).body.workflowStatus, 'resolved');
    assert.equal((await operate(ride, 'arrive')).body.status, 'arrived');
    assert.equal((await operate(ride, 'start')).body.status, 'in_progress');
    assert.equal((await operate(ride, 'complete')).body.status, 'completed');
  });

  await t.test('serializes cancellation against acceptance and concurrent accepts against driver capacity', async () => {
    const raceBooking = await book(sessions.commuter);
    assert.equal(raceBooking.status, 201);
    const raceId = raceBooking.body.requestId;
    const [accepted, cancelled] = await Promise.all([
      operate(raceId, 'accept'),
      request('/api/rides/' + raceId + '/cancel', { method: 'POST', cookie: sessions.commuter }),
    ]);
    assert.equal([accepted.status, cancelled.status].filter((status) => status === 200).length, 1);
    if (accepted.status === 200) {
      for (const action of ['arrive', 'start', 'complete']) assert.equal((await operate(raceId, action)).status, 200);
    }
    const run = randomUUID().slice(0, 8);
    const rides = [];
    for (let index = 0; index < 7; index += 1) {
      const username = 'qa_' + run + '_' + index;
      const account = { email: username + '@example.invalid', password: 'Qa-Synthetic-432!' };
      assert.equal((await request('/api/auth/register', {
        method: 'POST',
        data: { ...account, username, fullName: 'QA Commuter', role: 'commuter' },
      })).status, 201);
      const booking = await book(await signIn(account));
      assert.equal(booking.status, 201);
      rides.push(booking.body.requestId);
    }
    const results = await Promise.all(rides.map((id) => operate(id, 'accept')));
    assert.deepEqual(results.map((result) => result.status).sort(), [200, 200, 200, 200, 200, 200, 409]);
    for (const result of results.filter((entry) => entry.status === 200)) {
      for (const action of ['arrive', 'start', 'complete']) assert.equal((await operate(result.body.requestId, action)).status, 200);
    }
  });
});
