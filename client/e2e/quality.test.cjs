const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { access, mkdtemp, rmdir } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { Browser, Builder, By, Key, WebElement, until } = require('selenium-webdriver');
const chrome = require('selenium-webdriver/chrome');
const { Network } = require('selenium-webdriver/bidi/network');
const { AddInterceptParameters } = require('selenium-webdriver/bidi/addInterceptParameters');
const { ProvideResponseParameters } = require('selenium-webdriver/bidi/provideResponseParameters');
const { BytesValue, Header } = require('selenium-webdriver/bidi/networkTypes');
const { UrlPattern } = require('selenium-webdriver/bidi/urlPattern');
const readAccounts = require('../../scripts/qa-accounts.cjs');

const port = 5273;
const origin = 'http://127.0.0.1:' + port;
const tileHosts = ['a.basemaps.cartocdn.com', 'b.basemaps.cartocdn.com', 'c.basemaps.cartocdn.com', 'tiles.stadiamaps.com'];
const tile = new BytesValue(
  BytesValue.Type.BASE64,
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jFDoAAAAASUVORK5CYII=',
);
const tileHeaders = [new Header('Content-Type', new BytesValue(BytesValue.Type.STRING, 'image/png'))];
const tutorialButton = By.css('button[aria-label="Open commuter tutorial"]');
let accounts;
let documentDir;
let server;
let stop;

before(async () => {
  accounts = readAccounts();
  const clientBuild = path.resolve(process.env.QA_CLIENT_BUILD || path.join(__dirname, '../dist'));
  await access(path.join(clientBuild, 'index.html'));
  documentDir = await mkdtemp(path.join(tmpdir(), 'trikesecure-selenium-documents-'));
  Object.assign(process.env, {
    NODE_ENV: 'production',
    HOST: '127.0.0.1',
    PORT: String(port),
    CLIENT_ORIGIN: origin,
    CLIENT_BUILD_DIR: clientBuild,
    DOCUMENT_UPLOAD_DIR: documentDir,
    SESSION_COOKIE_SECURE: 'false',
  });
  const app = require('../../server/index.js');
  stop = app.stop;
  server = await app.start();
});

after(async () => {
  try {
    if (stop) await stop(server);
  } finally {
    if (documentDir) await rmdir(documentDir);
  }
});

async function startBrowser(t) {
  const options = new chrome.Options()
    .enableBidi()
    .setPageLoadStrategy('eager')
    .addArguments('--headless', '--disable-dev-shm-usage', '--disable-gpu', '--window-size=1280,900')
    .setUserPreferences({ 'profile.default_content_setting_values.geolocation': 2 });
  if (process.env.CHROME_PATH) options.setChromeBinaryPath(process.env.CHROME_PATH);
  const builder = new Builder().forBrowser(Browser.CHROME).setChromeOptions(options);
  if (process.env.CHROMEDRIVER_PATH) builder.setChromeService(new chrome.ServiceBuilder(process.env.CHROMEDRIVER_PATH));
  const driver = await builder.build();
  let closing = false;
  let tileQueue = Promise.resolve();
  t.after(async () => {
    closing = true;
    try {
      await tileQueue;
    } finally {
      await driver.quit();
    }
  });
  await driver.manage().setTimeouts({ pageLoad: 15000, script: 15000 });

  const network = await Network(driver);
  let fixtureError;
  await network.beforeRequestSent(({ request }) => {
    if (closing || !tileHosts.includes(new URL(request.url).hostname)) return;
    const response = new ProvideResponseParameters(request.request).statusCode(200).headers(tileHeaders).body(tile);
    tileQueue = tileQueue.then(() => {
      if (!closing) return network.provideResponse(response);
    }).catch((error) => { fixtureError ??= error; });
  });
  await network.addIntercept(new AddInterceptParameters('beforeRequestSent').urlPatterns(
    tileHosts.map((host) => new UrlPattern().protocol('https').hostname(host)),
  ));
  return { driver, checkFixtures: () => assert.ifError(fixtureError) };
}

async function visible(driver, locator, timeout = 10000) {
  const element = await driver.wait(until.elementLocated(locator), timeout);
  return driver.wait(until.elementIsVisible(element), timeout);
}

async function signIn(driver, credentials) {
  await driver.get(origin);
  await (await visible(driver, By.id('login-email'))).sendKeys(credentials.email);
  await (await visible(driver, By.id('login-pass'))).sendKeys(credentials.password);
  await (await visible(driver, By.css('form button[type="submit"]'))).click();
  await visible(driver, tutorialButton);
  const [skip] = await driver.findElements(By.css('[title="Skip tutorial"]'));
  if (skip && await skip.isDisplayed()) await skip.click();
}

async function waitForTile(browser, urlPart) {
  const { driver, checkFixtures } = browser;
  await driver.wait(async () => {
    checkFixtures();
    return driver.executeScript((part) => [...document.querySelectorAll('.leaflet-tile')]
      .some((image) => image.src.includes(part) && image.complete && image.naturalWidth > 0), urlPart);
  }, 12000, 'Expected a loaded map tile for ' + urlPart, 150);
}

async function api(route, { method = 'GET', cookie, data } = {}) {
  const headers = data ? { 'Content-Type': 'application/json' } : {};
  if (cookie) headers.Cookie = cookie;
  return fetch(origin + route, { method, headers, body: JSON.stringify(data), signal: AbortSignal.timeout(10000) });
}

async function apiSession(account) {
  const response = await api('/api/auth/login', { method: 'POST', data: account });
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie')?.split(';')[0];
  assert.match(cookie, /^sid=/);
  return cookie;
}

test('the deployment frontend restores sign-in and renders map tiles in both themes', async (t) => {
  const browser = await startBrowser(t);
  const { driver } = browser;
  await signIn(driver, accounts.commuter);
  await waitForTile(browser, '/voyager/');
  await driver.executeScript(() => localStorage.setItem('darkMode', 'enabled'));
  await driver.navigate().refresh();
  await visible(driver, tutorialButton);
  await waitForTile(browser, 'dark');
});

test('keyboard cancellation, failed submission, retry, and SOS receipt use the real commuter workflow', async (t) => {
  const { driver } = await startBrowser(t);
  const driverCookie = await apiSession(accounts.driver);
  const lguCookie = await apiSession(accounts.lgu);
  const username = 'qa_browser_' + randomUUID().slice(0, 8);
  const commuter = { email: username + '@example.invalid', password: 'Qa-Browser-Synthetic!42' };
  const registration = await api('/api/auth/register', {
    method: 'POST',
    data: { ...commuter, username, fullName: 'QA Browser Commuter', role: 'commuter' },
  });
  assert.equal(registration.status, 201);
  await signIn(driver, commuter);
  const session = await driver.manage().getCookie('sid');
  const booking = await api('/api/rides/request', {
    method: 'POST', cookie: 'sid=' + session.value,
    data: { pickup: 'Browser QA Plaza', dropoff: 'Browser QA Market' },
  });
  assert.equal(booking.status, 201);
  const ride = '/api/rides/' + (await booking.json()).requestId;
  const drive = (action) => api(ride + '/' + action, { method: 'POST', cookie: driverCookie });
  assert.equal((await drive('accept')).status, 200);
  let rideCompleted = false;
  t.after(async () => {
    if (rideCompleted) return;
    for (const action of ['arrive', 'start', 'complete']) await drive(action);
  });
  await driver.navigate().refresh();

  // Fault injection is limited to the SOS request in this synthetic browser session.
  await driver.executeScript(() => {
    const fetchFromApp = window.fetch.bind(window);
    window.qaSosKeys = [];
    window.fetch = (url, options) => {
      if (options?.method === 'POST' && new URL(url, window.location.href).pathname === '/api/sos') {
        window.qaSosKeys.push(JSON.parse(options.body).requestKey);
        if (window.qaSosKeys.length === 1) {
          return Promise.resolve(new Response(JSON.stringify({ message: 'Synthetic QA failure' }), {
            status: 503, headers: { 'Content-Type': 'application/json' },
          }));
        }
      }
      return fetchFromApp(url, options);
    };
  });

  const launch = By.css('button[aria-label="Emergency SOS"]');
  const dialogButton = (text) => By.xpath('//dialog//button[normalize-space(.)="' + text + '"]');
  const dialogTitle = (text) => By.xpath('//dialog//h2[normalize-space(.)="' + text + '"]');
  const readKeys = () => driver.executeScript(() => window.qaSosKeys);
  await (await visible(driver, launch)).click();
  const cancel = await visible(driver, dialogButton('Cancel SOS'));
  assert.ok(await WebElement.equals(cancel, await driver.switchTo().activeElement()));
  await driver.actions().sendKeys(Key.ESCAPE).perform();
  await driver.wait(async () => (await driver.findElements(By.css('dialog'))).length === 0, 4000);
  assert.deepEqual(await readKeys(), []);

  await (await visible(driver, launch)).click();
  await visible(driver, dialogTitle('SOS submission unconfirmed'), 15000);
  await (await visible(driver, dialogButton('Retry SOS'))).click();
  await visible(driver, dialogTitle('Submitted to LGU'));
  const receipt = await (await visible(driver, By.css('dialog p'))).getText();
  assert.match(receipt, /GPS location unavailable/);
  const keys = await readKeys();
  assert.equal(keys.length, 2);
  assert.ok(keys[0]);
  assert.equal(keys[0], keys[1]);

  const alert = '/api/admin/sos-alerts/' + receipt.match(/Alert #(\d+)/)[1];
  const lguAction = (action) => api(alert + '/' + action, { method: 'PATCH', cookie: lguCookie });
  assert.equal((await lguAction('acknowledge')).status, 200);
  await visible(driver, dialogTitle('Acknowledged by LGU'), 12000);
  assert.equal((await lguAction('resolve')).status, 200);
  await visible(driver, dialogTitle('Resolved'), 12000);
  await (await visible(driver, dialogButton('Close'))).click();
  for (const action of ['arrive', 'start', 'complete']) assert.equal((await drive(action)).status, 200);
  rideCompleted = true;
});
