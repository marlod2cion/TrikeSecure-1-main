const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { access, mkdtemp, rmdir, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { Browser, Builder, By, Key, WebElement, until } = require('selenium-webdriver');
const chrome = require('selenium-webdriver/chrome');
const QRCode = require('qrcode');
const { Network } = require('selenium-webdriver/bidi/network');
const { AddInterceptParameters } = require('selenium-webdriver/bidi/addInterceptParameters');
const { ProvideResponseParameters } = require('selenium-webdriver/bidi/provideResponseParameters');
const { BytesValue, Header } = require('selenium-webdriver/bidi/networkTypes');
const { UrlPattern } = require('selenium-webdriver/bidi/urlPattern');
const readAccounts = require('../../scripts/qa-accounts.cjs');

const port = 5273;
const origin = 'http://127.0.0.1:' + port;
const tileHosts = [
  'tile.openstreetmap.org',
  'a.basemaps.cartocdn.com',
  'b.basemaps.cartocdn.com',
  'c.basemaps.cartocdn.com',
  'tiles.stadiamaps.com',
];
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

async function startBrowser(t, cameraFile) {
  const options = new chrome.Options()
    .enableBidi()
    .setPageLoadStrategy('eager')
    .addArguments('--headless', '--disable-dev-shm-usage', '--disable-gpu', '--window-size=1280,900')
    .setUserPreferences({ 'profile.default_content_setting_values.geolocation': 2 });
  if (cameraFile) {
    options.addArguments('--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
      '--use-file-for-fake-video-capture=' + cameraFile);
  }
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

async function waitForTile(browser, urlParts, selector = '.leaflet-tile') {
  const { driver, checkFixtures } = browser;
  const parts = Array.isArray(urlParts) ? urlParts : [urlParts];
  await driver.wait(async () => {
    checkFixtures();
    return driver.executeScript((expectedParts, tileSelector) => [...document.querySelectorAll(tileSelector)]
      .some((image) => image.complete
        && image.naturalWidth > 0
        && expectedParts.some((part) => image.src.includes(part))), parts, selector);
  }, 12000, 'Expected a loaded map tile for ' + parts.join(' or ') + ' (' + selector + ')', 150);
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

async function registerBrowserCommuter() {
  const username = 'qa_browser_' + randomUUID().slice(0, 8);
  const account = { email: username + '@example.invalid', password: 'Qa-Browser-Synthetic!42' };
  const response = await api('/api/auth/register', {
    method: 'POST', data: { ...account, username, fullName: 'QA Browser Commuter', role: 'commuter' },
  });
  assert.equal(response.status, 201);
  return account;
}

test('the Scan tab falls back to a laptop webcam, reads a QR photo, and finds drivers and vehicles', async (t) => {
  const cookie = await apiSession(accounts.driver);
  const profile = await (await api('/api/rides/driver-profile', { cookie })).json();
  assert.ok(profile.qrCodeValue);

  const fixtures = await mkdtemp(path.join(tmpdir(), 'trikesecure-qr-'));
  const cameraFile = path.join(fixtures, 'camera.y4m');
  const photo = path.join(fixtures, 'photo.png');
  await QRCode.toFile(photo, profile.qrCodeValue);

  // A single static YUV frame supplies a QR code to Chrome's camera feature.
  const width = 640;
  const height = 480;
  const qr = QRCode.create(profile.qrCodeValue).modules;
  const scale = 8;
  const pixels = Buffer.alloc(width * height * 1.5, 128);
  pixels.fill(235, 0, width * height);
  const left = (width - qr.size * scale) / 2;
  const top = (height - qr.size * scale) / 2;
  for (let row = 0; row < qr.size; row++) {
    for (let col = 0; col < qr.size; col++) {
      if (!qr.get(row, col)) continue;
      for (let line = 0; line < scale; line++) {
        const offset = (top + row * scale + line) * width + left + col * scale;
        pixels.fill(16, offset, offset + scale);
      }
    }
  }
  const header = Buffer.from('YUV4MPEG2 W640 H480 F15:1 Ip A1:1 C420\nFRAME\n');
  await writeFile(cameraFile, Buffer.concat([header, pixels]));

  const { driver } = await startBrowser(t, cameraFile);
  t.after(() => rm(fixtures, { recursive: true, force: true }));
  await signIn(driver, accounts.commuter);
  await driver.executeScript(() => {
    const devices = navigator.mediaDevices;
    const open = devices.getUserMedia.bind(devices);
    window.qaVideoConstraints = [];
    devices.getUserMedia = (constraints) => {
      window.qaVideoConstraints.push(constraints.video);
      if (constraints.video.facingMode) {
        return Promise.reject(new DOMException('No rear camera', 'OverconstrainedError'));
      }
      return open(constraints);
    };
  });
  await (await visible(driver, By.css('[data-tour="nav-scan"]'))).click();
  const verified = By.xpath('//p[normalize-space(.)="Verified Driver"]');
  const result = await visible(driver, verified, 15000);
  assert.equal(await result.findElement(By.xpath('following-sibling::p')).getText(), profile.fullName);
  assert.deepEqual(await driver.executeScript(() => window.qaVideoConstraints), [
    { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
    {},
  ]);

  const search = await visible(driver, By.css('[data-tour="manual-search"] input'));
  const noMatch = By.xpath('//*[@role="status" and contains(., "No matching drivers or vehicles found")]');
  async function searchFor(query) {
    await search.click();
    await search.sendKeys(Key.chord(Key.CONTROL, 'a'), query, Key.ENTER);
  }
  for (const query of [profile.fullName, profile.bodyNumber, profile.plateNumber]) {
    await searchFor('unknown vehicle ' + randomUUID());
    await visible(driver, noMatch);
    await searchFor(query);
    const choice = By.xpath('//button[@aria-pressed and contains(., "' + profile.plateNumber + '")]');
    const match = await driver.wait(async () => (await driver.findElements(verified))[0]
      || (await driver.findElements(choice))[0], 10000, 'Expected a result for ' + query);
    if (await match.getTagName() === 'button') await match.click();
    const details = await visible(driver, verified);
    assert.equal(await details.findElement(By.xpath('following-sibling::p')).getText(), profile.fullName);
    const plate = await visible(driver, By.xpath('//p[normalize-space(.)="Plate Number"]/following-sibling::p'));
    assert.equal(await plate.getText(), profile.plateNumber);
  }

  await searchFor('unknown vehicle ' + randomUUID());
  await visible(driver, noMatch);
  await driver.findElement(By.css('.tab-content.active input[type="file"]')).sendKeys(photo);
  assert.equal(await (await visible(driver, verified, 15000)).isDisplayed(), true);
});

test('the deployment frontend restores sign-in and renders map tiles in both themes', async (t) => {
  const browser = await startBrowser(t);
  const { driver } = browser;
  await signIn(driver, accounts.commuter);
  await waitForTile(browser, ['tile.openstreetmap.org', '/voyager/']);
  await driver.executeScript(() => localStorage.setItem('darkMode', 'enabled'));
  await driver.navigate().refresh();
  await visible(driver, tutorialButton);
  await driver.wait(async () => {
    browser.checkFixtures();
    return driver.executeScript(() => (
      [...document.querySelectorAll('.trike-map-tiles--dark .leaflet-tile')]
        .some((image) => image.src.includes('tile.openstreetmap.org') && image.complete && image.naturalWidth > 0)
      || [...document.querySelectorAll('.leaflet-tile')]
        .some((image) => image.src.includes('dark') && image.complete && image.naturalWidth > 0)
    ));
  }, 12000, 'Expected a loaded dark-mode map tile', 150);
});

test('location search keeps the newest results and supports landmarks and map pins during provider outages', async (t) => {
  const { driver } = await startBrowser(t);
  await signIn(driver, accounts.commuter);
  await driver.executeScript(() => {
    const appFetch = window.fetch.bind(window);
    window.qaLocations = { queries: [], routes: [], reverse: [] };
    const json = (body, status = 200) => Response.json(body, { status });
    const place = (name, city, lat, lon) => ({
      properties: { formatted: name + ', ' + city + ', Batangas', name, city, state: 'Batangas', lat, lon },
    });
    window.fetch = (input, options) => {
      const url = new URL(input, window.location.href);
      if (url.pathname === '/api/geocode/search') {
        const text = url.searchParams.get('text');
        window.qaLocations.queries.push(text);
        if (text === 'Delayed address') {
          window.qaLocations.olderSignal = options.signal;
          return new Promise((resolve) => {
            window.qaLocations.releaseOlder = () => {
              resolve(json({ features: [place('Old result', 'Nasugbu', 14.07, 120.63)] }));
            };
          });
        }
        if (text === 'New address') return Promise.resolve(json({ features: [
          place('San Jose', 'Nasugbu', 14.08, 120.63),
          place('San Jose', 'Lian', 14.04, 120.65),
        ] }));
        if (text === 'Palengke') return Promise.resolve(json({ code: 'GEOCODING_UNAVAILABLE' }, 503));
        return Promise.resolve(json({ features: [] }));
      }
      if (url.pathname === '/api/geocode/reverse') {
        return new Promise((resolve) => window.qaLocations.reverse.push(resolve));
      }
      if (url.pathname === '/api/route') {
        const query = Object.fromEntries(url.searchParams);
        window.qaLocations.routes.push(query);
        return Promise.resolve(json({
          coords: [[Number(query.startLat), Number(query.startLng)], [Number(query.endLat), Number(query.endLng)]],
        }));
      }
      return appFetch(input, options);
    };
  });

  const pickup = By.css('[data-tour="pickup-field"]');
  const destination = By.css('[data-tour="destination-field"]');
  const searchBox = By.css('dialog[open] input[role="combobox"]');
  const dialogText = By.css('dialog[open]');
  const option = By.css('dialog[open] [role="option"]');
  const chooseMap = By.xpath('//dialog[@open]//button[normalize-space(.)="Choose on map"]');
  const confirmPin = By.xpath('//div[contains(@class,"v-pin-confirm-banner")]//button[normalize-space(.)="Confirm pin"]');
  await (await visible(driver, pickup)).click();
  const input = await visible(driver, searchBox);
  await input.sendKeys('Delayed address');
  await driver.wait(() => driver.executeScript(() => Boolean(window.qaLocations.releaseOlder)), 5000);
  await input.sendKeys(Key.chord(Key.CONTROL, 'a'), 'New address');
  await driver.wait(async () => (await driver.findElements(option)).length === 2, 5000);
  const locations = await Promise.all((await driver.findElements(option)).map((item) => item.getText()));
  assert.match(locations[0], /San Jose.*Nasugbu/s);
  assert.match(locations[1], /San Jose.*Lian/s);
  assert.equal(await driver.executeScript(() => window.qaLocations.olderSignal.aborted), true);
  await driver.executeAsyncScript((done) => {
    window.qaLocations.releaseOlder();
    requestAnimationFrame(() => done());
  });
  assert.doesNotMatch(await (await visible(driver, dialogText)).getText(), /Old result/);

  await input.sendKeys(Key.chord(Key.CONTROL, 'a'), 'zzzz no matches');
  await driver.wait(async () => /No places found/.test(await (await driver.findElement(dialogText)).getText()), 5000);
  await input.sendKeys(Key.chord(Key.CONTROL, 'a'), 'Palengke');
  await driver.wait(async () => /Online search is temporarily unavailable/.test(await (await driver.findElement(dialogText)).getText()), 5000);
  assert.match(await (await visible(driver, option)).getText(), /Nasugbu Public Market/);
  await input.sendKeys(Key.ARROW_DOWN, Key.ENTER);
  await driver.wait(async () => /Nasugbu Public Market/.test(await (await driver.findElement(pickup)).getText()), 5000);
  assert.deepEqual(await driver.executeScript(() => window.qaLocations.queries), [
    'Delayed address', 'New address', 'zzzz no matches', 'Palengke',
  ]);

  await (await visible(driver, destination)).click();
  await (await visible(driver, chooseMap)).click();
  await (await visible(driver, confirmPin)).click();
  await driver.wait(async () => /^-?\d+\.\d+, -?\d+\.\d+$/.test(await (await driver.findElement(destination)).getText()), 5000);
  const route = await driver.wait(() => driver.executeScript(() => window.qaLocations.routes.at(-1) || null), 5000);
  assert.equal(Number(route.startLat), 14.07068);
  assert.equal(Number(route.startLng), 120.63089);
  await driver.executeScript(() => {
    window.qaLocations.reverse[0](Response.json({ features: [{ properties: { formatted: 'Resolved destination, Nasugbu' } }] }));
  });
  await driver.wait(async () => (await driver.findElement(destination).getText()).includes('Resolved destination'), 5000);

  await (await visible(driver, pickup)).click();
  await (await visible(driver, chooseMap)).click();
  await (await visible(driver, confirmPin)).click();
  await driver.wait(async () => /^-?\d+\.\d+, -?\d+\.\d+$/.test(await (await driver.findElement(pickup)).getText()), 5000);
  await driver.executeAsyncScript((done) => {
    window.qaLocations.reverse[1](Response.json({ features: [], source: 'coordinates' }));
    requestAnimationFrame(() => done());
  });
  assert.match(await (await driver.findElement(pickup)).getText(), /^-?\d+\.\d+, -?\d+\.\d+$/);
});

test('a GPS-denied commuter can adjust a pickup, see route estimates, and book the quoted fare', async (t) => {
  const { driver } = await startBrowser(t);
  const commuter = await registerBrowserCommuter();
  await signIn(driver, commuter);
  const session = await driver.manage().getCookie('sid');
  const cookie = 'sid=' + session.value;
  let bookedRideId;
  t.after(async () => {
    if (bookedRideId) {
      assert.equal((await api('/api/rides/' + bookedRideId + '/cancel', { method: 'POST', cookie })).status, 200);
    }
  });
  await driver.executeScript(() => {
    window.qaRoad = true;
    const appFetch = window.fetch.bind(window);
    window.fetch = (input, options) => {
      const url = new URL(input, window.location.href);
      if (url.pathname === '/api/geocode/reverse') return Promise.resolve(Response.json({ features: [] }));
      if (url.pathname === '/api/route') {
        const coordinates = ['startLat', 'startLng', 'endLat', 'endLng'].map((key) => Number(url.searchParams.get(key)));
        return Promise.resolve(Response.json({
          coords: [coordinates.slice(0, 2), coordinates.slice(2)],
          routeType: window.qaRoad ? 'road' : 'straight-line',
          distanceMeters: window.qaRoad ? 4200 : 1000,
          durationSeconds: window.qaRoad ? 720 : null,
        }));
      }
      return appFetch(input, options);
    };
  });

  const gps = By.xpath('//button[normalize-space(.)="Use my location"]');
  const adjustPickup = By.xpath('//button[normalize-space(.)="Adjust pickup pin"]');
  const confirm = By.xpath('//div[contains(@class,"v-pin-confirm-banner")]//button[normalize-space(.)="Confirm pin"]');
  const pickup = By.css('[data-tour="pickup-field"]');
  const destination = By.css('[data-tour="destination-field"]');
  const preview = By.css('section[aria-label="Trip preview"]');
  const quote = By.css('[data-testid="fare-quote"]');
  const book = By.css('[data-tour="book-button"]');
  await (await visible(driver, gps)).click();
  await visible(driver, By.xpath('//*[@role="status" and contains(., "Location access is off")]'));
  await driver.executeScript(() => {
    window.qaLocationAccuracy = [];
    Object.defineProperty(navigator, 'geolocation', { value: {
      getCurrentPosition: (resolve, reject, options) => {
        window.qaLocationAccuracy.push(options.enableHighAccuracy);
        if (options.enableHighAccuracy) {
          reject({ code: 2 });
        } else {
          resolve({ coords: { latitude: 14.068, longitude: 120.632, accuracy: 180 } });
        }
      },
    } });
  });
  await (await visible(driver, gps)).click();
  const warning = By.xpath('//*[@role="status" and contains(., "±180 m")]');
  await visible(driver, warning);
  assert.deepEqual(await driver.executeScript(() => window.qaLocationAccuracy), [true, false]);
  await (await visible(driver, adjustPickup)).click();
  await (await visible(driver, confirm)).click();
  await driver.wait(async () => (await driver.findElements(warning)).length === 0, 5000);
  assert.match(await (await visible(driver, pickup)).getText(), /^14\.068\d*, 120\.632\d*$/);

  async function selectLandmark(name) {
    await (await visible(driver, destination)).click();
    const item = By.xpath('//dialog[@open]//button[.//span[normalize-space(.)="' + name + '"]]');
    await (await visible(driver, item)).click();
  }
  await selectLandmark('Nasugbu Public Market');
  await driver.wait(async () => {
    const rows = await driver.findElements(preview);
    return rows.length > 0 && /Road distance.*4\.2 km.*Estimated time.*12 min/s.test(await rows[0].getText());
  }, 8000);
  await visible(driver, quote);

  await driver.executeScript(() => { window.qaRoad = false; });
  await selectLandmark('Plaza de Roxas');
  await driver.wait(async () => {
    const rows = await driver.findElements(preview);
    return rows.length > 0 && (await rows[0].getText()).includes('Road directions and ETA are unavailable.');
  }, 8000);
  assert.doesNotMatch(await (await visible(driver, preview)).getText(), /Estimated time/);
  const displayedFare = Number((await (await visible(driver, quote)).getText()).replace('₱', ''));
  assert.ok(Number.isFinite(displayedFare));
  await driver.wait(until.elementIsEnabled(await visible(driver, book)), 5000);
  await (await visible(driver, book)).click();
  const ride = await driver.wait(async () => {
    const response = await api('/api/rides/active', { cookie });
    assert.equal(response.status, 200);
    return (await response.json()).ride;
  }, 6000);
  bookedRideId = ride.requestId;
  assert.equal(ride.fareAmount, displayedFare);
});

test('keyboard cancellation, failed submission, retry, and SOS receipt use the real commuter workflow', async (t) => {
  const { driver } = await startBrowser(t);
  const driverCookie = await apiSession(accounts.driver);
  const lguCookie = await apiSession(accounts.lgu);
  const commuter = await registerBrowserCommuter();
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

test('mobile panel keyboard controls, stale tracking, and the LGU support queue work in Chrome', async (t) => {
  const { driver } = await startBrowser(t);
  const commuter = await registerBrowserCommuter();
  const driverCookie = await apiSession(accounts.driver);
  const button = (text) => By.xpath('//button[normalize-space(.)="' + text + '"]');
  await driver.sendDevToolsCommand('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
  });
  await signIn(driver, commuter);
  const handle = await visible(driver, By.css('button[aria-controls="commuter-sheet-content"]'));
  await handle.sendKeys(Key.ENTER);
  assert.equal(await handle.getAttribute('aria-expanded'), 'false');
  assert.equal(await driver.executeScript(() => document.querySelector('#commuter-sheet-content').inert), true);
  await handle.sendKeys(Key.SPACE);
  assert.equal(await handle.getAttribute('aria-expanded'), 'true');
  const pickup = await visible(driver, By.css('[data-tour="pickup-field"]'));
  assert.ok(await driver.executeScript((element) => element.clientHeight >= 44, pickup));

  const commuterSession = await driver.manage().getCookie('sid');
  const booking = await api('/api/rides/request', {
    method: 'POST', cookie: 'sid=' + commuterSession.value,
    data: { pickup: 'QA Plaza', dropoff: 'QA Market', pickupLat: 14.072, pickupLng: 120.629, dropoffLat: 14.077, dropoffLng: 120.632 },
  });
  assert.equal(booking.status, 201);
  const ride = '/api/rides/' + (await booking.json()).requestId;
  const drive = (action, data) => api(ride + '/' + action, { method: 'POST', cookie: driverCookie, data });
  assert.equal((await drive('accept')).status, 200);
  t.after(async () => {
    for (const action of ['arrive', 'start', 'complete']) assert.equal((await drive(action)).status, 200);
  });
  const recorded = await drive('driver-location', { lat: 14.071, lng: 120.628, accuracy: 8, observedAtMs: Date.now() - 34_000 });
  assert.equal(recorded.status, 200);
  await driver.navigate().refresh();
  await visible(driver, By.xpath('//p[contains(., "Driver location is stale")]'));

  async function openSupport() {
    await (await visible(driver, By.css('[data-tour="nav-account"]'))).click();
    await (await visible(driver, button('Support'))).click();
  }
  await openSupport();
  await (await visible(driver, By.xpath('//label[normalize-space(.)="Subject"]/input'))).sendKeys('QA Location search');
  await (await visible(driver, By.xpath('//label[normalize-space(.)="Message"]/textarea'))).sendKeys('A synthetic support request from the mobile booking flow.');
  await (await visible(driver, button('Send request'))).click();
  const receipt = await (await visible(driver, By.css('[data-testid="support-receipt"]'))).getText();
  const reference = receipt.match(/TS-[0-9A-F]{12}/)?.[0];
  assert.ok(reference, receipt);

  await driver.sendDevToolsCommand('Emulation.clearDeviceMetricsOverride', {});
  await driver.manage().deleteAllCookies();
  await driver.get(origin + '/admin');
  await (await visible(driver, By.id('admin-email'))).sendKeys(accounts.lgu.email);
  await (await visible(driver, By.id('admin-pass'))).sendKeys(accounts.lgu.password);
  await (await visible(driver, By.css('form button[type="submit"]'))).click();
  await (await visible(driver, By.xpath('//nav//button[normalize-space(.)="Live Rides"]'))).click();
  await visible(driver, By.xpath('//p[contains(., "Driver location is stale")]'));
  const gpsMarker = await visible(driver, By.css('.leaflet-marker-pane [title="Driver"]'));
  assert.ok(await driver.executeScript((element) => Number(element.parentElement.style.opacity) < 1, gpsMarker));
  await (await visible(driver, button('Support Operations'))).click();
  await visible(driver, By.xpath('//h3[normalize-space(.)="Geoapify location search"]'));
  await (await visible(driver, By.xpath('//label[normalize-space(.)="Case reference"]/input'))).sendKeys(reference);
  await (await visible(driver, button('Find case'))).click();
  await (await visible(driver, button('Mark resolved'))).click();
  await visible(driver, By.xpath('//p[@role="status" and contains(., "' + reference + ' resolved")]'));

  await driver.manage().deleteAllCookies();
  await signIn(driver, commuter);
  await openSupport();
  await visible(driver, By.xpath('//li//p[contains(., "' + reference + '") and contains(., "Resolved")]'));
});

test('a commuter can change their password and the previous session is revoked', async (t) => {
  const { driver } = await startBrowser(t);
  const account = await registerBrowserCommuter();
  const priorSession = await apiSession(account);
  const button = (text) => By.xpath('//button[normalize-space(.)="' + text + '"]');
  await signIn(driver, account);
  await (await visible(driver, By.css('[data-tour="nav-account"]'))).click();
  await (await visible(driver, button('Profile'))).click();
  const current = await visible(driver, By.css('input[autocomplete="current-password"]'));
  await current.sendKeys('Synthetic-Wrong8!');
  const newPassword = 'QA-Browser-Updated!78';
  await (await visible(driver, By.id('profile-new-password'))).sendKeys(newPassword);
  await (await visible(driver, By.id('profile-confirm-password'))).sendKeys(newPassword);
  const save = await visible(driver, button('Update Password'));
  await save.click();
  await visible(driver, By.xpath('//*[normalize-space(text())="Current password is incorrect."]'));
  await current.clear();
  await current.sendKeys(account.password);
  await save.click();
  await visible(driver, By.xpath('//*[normalize-space(text())="Password updated. Other sessions have been signed out."]'));
  assert.equal((await api('/api/auth/me', { cookie: priorSession })).status, 401);
  await driver.navigate().refresh();
  await visible(driver, tutorialButton);
  await apiSession({ ...account, password: newPassword });
});
