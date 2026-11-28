const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdtemp, rm, rmdir, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const mysql = require('mysql2/promise');
const readQaAccounts = require('../../scripts/qa-accounts.cjs');
const { requireAuth, requireRole, getClientRole } = require('../auth/sessionAuth');
const { describeDriverLocation } = require('../services/driverLocation');

test('driver location expires without disclosing coordinates from the last GPS fix', () => {
  const observedAtMs = 1_780_000_000_000;
  const location = { observedAtMs, latitude: '14.07', longitude: '120.63', accuracy: 12 };
  assert.equal(describeDriverLocation(location, observedAtMs + 29_999).state, 'live');
  assert.equal(describeDriverLocation(location, observedAtMs + 30_000).state, 'stale');
  assert.equal(describeDriverLocation(location, observedAtMs + 119_999).lat, 14.07);
  assert.deepEqual(describeDriverLocation(location, observedAtMs + 120_000), {
    lat: null, lng: null, accuracy: null, state: 'stale', ageSeconds: 120, updatedAt: new Date(observedAtMs).toISOString(),
  });
});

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
  process.env.ENABLE_API_RATE_LIMIT = 'true';
  process.env.DISABLE_RATE_LIMIT = 'false';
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
  async function request(route, { cookie, method = 'GET', data, origin } = {}) {
    const headers = data !== undefined ? { 'Content-Type': 'application/json' } : {};
    if (cookie) headers.Cookie = cookie;
    if (origin) headers.Origin = origin;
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

  await t.test('requires a current account for maps and rejects foreign browser origins', async () => {
    const mapPath = '/api/geocode/search?text=a';
    assert.equal((await request(mapPath)).status, 401);
    assert.equal((await request('/api/route')).status, 401);
    const allowedOrigin = process.env.CLIENT_ORIGIN.split(',')[0].trim();
    const signedIn = await request(mapPath, { cookie: sessions.commuter, origin: allowedOrigin });
    assert.equal(signedIn.status, 400);
    assert.equal(signedIn.headers.get('access-control-allow-origin'), allowedOrigin);
    assert.equal(signedIn.headers.get('cache-control'), 'private, no-store');
    const rejected = await request('/api/support/contact', {
      cookie: sessions.commuter, method: 'POST', origin: 'https://unlisted-client.example.invalid',
      data: { subject: 'QA case', message: 'QA case body' },
    });
    assert.equal(rejected.status, 403);
    assert.equal(rejected.headers.get('access-control-allow-origin'), null);
    assert.equal(signedIn.headers.get('ratelimit-limit'), '120');
  });

  await t.test('reauthenticates account changes and revokes old or suspended sessions', async () => {
    const username = 'qa_account_' + randomUUID().slice(0, 8);
    const account = { email: username + '@example.invalid', password: 'QA-Account-Synthetic7!' };
    const newEmail = username + '+updated@example.invalid';
    const newPassword = 'QA-New-Account-Synthetic8!';
    assert.equal((await request('/api/auth/register', {
      method: 'POST', data: { ...account, username, fullName: 'QA Account', role: 'commuter' },
    })).status, 201);
    const first = await signIn(account);
    const second = await signIn(account);
    const passwordPath = '/api/profile/password';
    const profile = { fullName: 'QA Account Edit', email: newEmail };
    assert.equal((await request('/api/profile', { method: 'PUT', cookie: first, data: profile })).status, 403);
    assert.equal((await request(passwordPath, { method: 'PUT', cookie: first, data: { newPassword } })).status, 403);
    assert.equal((await request(passwordPath, {
      method: 'PUT', cookie: first, data: { currentPassword: account.password, newPassword: 'QA1!' + 'é'.repeat(35) },
    })).status, 400);
    const emailChange = await request('/api/profile', {
      method: 'PUT', cookie: first, data: { ...profile, currentPassword: account.password },
    });
    assert.equal(emailChange.status, 200);
    const editedSession = emailChange.headers.get('set-cookie')?.split(';')[0];
    assert.match(editedSession, /^sid=/);
    assert.equal((await request('/api/auth/me', { cookie: second })).status, 401);
    assert.equal((await request('/api/auth/me', { cookie: editedSession })).body.email, newEmail);
    const third = await signIn({ email: newEmail, password: account.password });

    const passwordChange = await request(passwordPath, {
      method: 'PUT', cookie: editedSession, data: { currentPassword: account.password, newPassword },
    });
    assert.equal(passwordChange.status, 200);
    const current = passwordChange.headers.get('set-cookie')?.split(';')[0];
    assert.match(current, /^sid=/);
    assert.equal((await request('/api/auth/me', { cookie: current })).status, 200);
    assert.equal((await request('/api/profile/me', { cookie: third })).status, 401);
    assert.equal((await request('/api/auth/login', {
      method: 'POST', data: { email: newEmail, password: account.password },
    })).status, 401);
    const options = { cookie: current, method: 'POST', data: {} };
    for (let i = 0; i < 8; i += 1) assert.equal((await request('/api/support/contact', options)).status, 400);
    assert.equal((await request('/api/support/contact', options)).status, 429);
    const db = require('../db');
    await db.execute("UPDATE users SET status = 'suspended' WHERE email = ?", [newEmail]);
    assert.equal((await request('/api/support/cases', { cookie: current })).status, 401);
  });

  await t.test('keeps driver lookup private and records complaints for the assigned driver', async () => {
    const db = require('../db');
    const [[vehicle]] = await db.execute(
      "SELECT t.qr_code_value, t.body_number, t.plate_number FROM tricycles t JOIN drivers d USING (driver_id) JOIN users u ON u.user_id = d.user_id WHERE t.status = 'approved' AND u.email = ? LIMIT 1",
      [credentials.driver.email],
    );
    const commuter = { cookie: sessions.commuter };
    const scanPath = '/api/scan/qr/' + encodeURIComponent(vehicle.qr_code_value);
    assert.equal((await request(scanPath, { cookie: sessions.driver })).status, 403);
    const qr = await request(scanPath, commuter);
    assert.equal(qr.status, 200);
    assert.equal(qr.body.plateNumber, vehicle.plate_number);
    assert.equal('licenseNumber' in qr.body.driver, false);
    assert.equal('contactNumber' in qr.body.driver, false);
    const searchPath = '/api/scan/search?';
    for (const query of [qr.body.driver.fullName, vehicle.body_number, vehicle.plate_number, vehicle.qr_code_value]) {
      const url = searchPath + new URLSearchParams({ q: query });
      assert.equal((await request(url)).status, 401);
      assert.equal((await request(url, { cookie: sessions.driver })).status, 403);
      const result = await request(url, commuter);
      assert.equal(result.status, 200);
      assert.deepEqual(result.body.vehicles.find((entry) => entry.tricycleId === qr.body.tricycleId), qr.body);
    }
    assert.equal((await request(searchPath + 'q=missing-' + randomUUID(), commuter)).body.vehicles.length, 0);
    const queryQr = '/api/scan/qr?' + new URLSearchParams({ value: vehicle.qr_code_value });
    assert.deepEqual((await request(queryQr, commuter)).body, qr.body);
    const lookup = '/api/complaints/drivers/search';
    assert.deepEqual((await request(lookup, commuter)).body, { drivers: [] });
    const result = await request(lookup + '?plateNumber=' + encodeURIComponent(vehicle.plate_number), commuter);
    const item = result.body.drivers.find((driver) => driver.tricycleId === qr.body.tricycleId);
    assert.equal(item.driverId, qr.body.driver.id);
    assert.equal('licenseNumber' in item, false);
    assert.equal('contactNumber' in item, false);
    const data = { tricycleId: item.tricycleId, driverId: item.driverId, complaintType: 'QA report', description: 'Synthetic report' };
    assert.equal((await request('/api/complaints', { ...commuter, method: 'POST', data: { ...data, driverId: item.driverId + 1 } })).status, 400);
    const report = await request('/api/complaints', { ...commuter, method: 'POST', data });
    assert.equal(report.status, 200);
    assert.ok((await request('/api/complaints/history', commuter)).body.complaints.some((entry) => entry.id === report.body.complaintId));
  });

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

  await t.test('keeps support requests private and allows only LGU staff to resolve cases and see provider activity', async () => {
    const commuter = { cookie: sessions.commuter };
    const lgu = { cookie: sessions.lgu };
    const path = '/api/admin/support/cases';
    const data = { subject: ' Test location report ', message: ' Test support request content ' };
    const create = (payload, session) => request('/api/support/contact', { ...session, method: 'POST', data: payload });
    assert.equal((await create(data)).status, 401);
    assert.equal((await create({ subject: ' ', message: ' ' }, commuter)).status, 400);
    const result = await create(data, commuter);
    assert.equal(result.status, 201);
    const supportCase = result.body.case;
    assert.match(supportCase.reference, /^TS-[0-9A-F]{12}$/);
    assert.equal(supportCase.subject, data.subject.trim());
    assert.equal(supportCase.status, 'open');
    assert.equal((await request('/api/support/cases', { cookie: sessions.driver })).body.cases.some((item) => item.reference === supportCase.reference), false);
    assert.equal((await request(path, commuter)).status, 403);
    assert.equal((await request(path + '?reference=' + supportCase.reference, lgu)).body.cases[0].reference, supportCase.reference);
    const resolvePath = path + '/' + supportCase.reference + '/resolve';
    assert.equal((await request(resolvePath, { ...commuter, method: 'PATCH' })).status, 403);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      assert.deepEqual((await request(resolvePath, { ...lgu, method: 'PATCH' })).body, { resolved: true });
    }
    const history = await request('/api/support/cases', commuter);
    assert.equal(history.headers.get('cache-control'), 'private, no-store');
    assert.equal(history.body.cases.find((item) => item.reference === supportCase.reference).status, 'resolved');
    assert.equal((await request('/api/admin/map-services', commuter)).status, 403);
    assert.deepEqual((await request('/api/admin/map-services', lgu)).body.providers.map((entry) => entry.provider), ['geoapify', 'osrm']);
  });

  await t.test('books the displayed fare when a rate changes and requires a fresh quote for another pin', async () => {
    const options = { method: 'POST', cookie: sessions.commuter };
    const preview = await request('/api/rides/quote', { ...options, data: trip });
    assert.equal(preview.status, 200);
    const modifiedTrip = { ...trip, dropoffLat: trip.dropoffLat + 0.01, quoteToken: preview.body.quoteToken };
    const invalid = await request('/api/rides/request', { ...options, data: modifiedTrip });
    assert.equal(invalid.status, 409);
    assert.equal(invalid.body.code, 'FARE_QUOTE_INVALID');

    const db = require('../db');
    const [changed] = await db.execute(
      'INSERT INTO fare_settings (base_fare, base_distance_km, per_km_rate) VALUES (?, 3, 0.50)',
      [preview.body.fareAmount + 15],
    );
    let rideId;
    try {
      const next = await request('/api/rides/quote', { ...options, data: trip });
      assert.ok(next.body.fareAmount > preview.body.fareAmount);
      const result = await request('/api/rides/request', {
        ...options,
        data: { ...trip, quoteToken: preview.body.quoteToken },
      });
      assert.equal(result.status, 201);
      rideId = result.body.requestId;
      assert.equal(result.body.ride.fareAmount, preview.body.fareAmount);
    } finally {
      await db.execute('DELETE FROM fare_settings WHERE id = ?', [changed.insertId]);
      if (rideId) assert.equal((await request('/api/rides/' + rideId + '/cancel', options)).status, 200);
    }
  });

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
    const rating = { request_id: ride, rating_value: 5, feedback: 'Synthetic ride rating' };
    const ratingRequest = { method: 'POST', cookie: sessions.commuter };
    assert.equal((await request('/api/ratings', { ...ratingRequest, data: { ...rating, rating_value: 4.5 } })).status, 400);
    assert.equal((await request('/api/ratings', { ...ratingRequest, data: rating })).status, 200);
    assert.equal((await request('/api/ratings/all', { cookie: sessions.commuter })).status, 403);
    assert.equal((await request('/api/ratings/all', { cookie: sessions.lgu })).status, 200);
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
    const acceptedRides = results.filter((entry) => entry.status === 200);
    const [first, next] = acceptedRides.map((entry) => entry.body.requestId);
    const gps = { lat: 14.071, lng: 120.628, accuracy: 8, observedAtMs: Date.now() - 35_000 };
    const update = (id, data) => request('/api/rides/' + id + '/driver-location', {
      method: 'POST', cookie: sessions.driver, data,
    });
    const firstUpdate = await update(first, gps);
    assert.equal(firstUpdate.status, 200);
    assert.equal(firstUpdate.body.driverLocation.state, 'stale');
    const older = await update(first, { ...gps, lat: 14.061, observedAtMs: gps.observedAtMs - 1000 });
    assert.equal(older.body.driverLocation.lat, gps.lat);
    for (const result of acceptedRides) {
      const id = result.body.requestId;
      for (const action of ['arrive', 'start', 'complete']) assert.equal((await operate(result.body.requestId, action)).status, 200);
      if (id === first) {
        assert.equal((await update(id, gps)).status, 409);
        const latest = await request('/api/admin/rides/live', { cookie: sessions.lgu });
        assert.equal(latest.status, 200);
        assert.equal(latest.body.some((item) => item.requestId === first), false);
        assert.equal(latest.body.find((item) => item.requestId === next).driverLocation.lat, gps.lat);
      }
    }
    assert.equal((await request('/api/rides/' + first + '/status', { cookie: sessions.driver })).body.ride.driverLocation, null);
    const db = require('../db');
    const [[location]] = await db.execute(
      'SELECT loc.driver_id FROM driver_live_locations loc JOIN drivers d USING (driver_id) JOIN users u USING (user_id) WHERE u.email = ?',
      [credentials.driver.email],
    );
    assert.equal(location, undefined);
  });
});
