const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const { createMapsRouter } = require('../routes/maps');
const { createMapProviderMetrics } = require('../services/mapProviderMetrics');

async function mapsApi(t, options) {
  const app = express();
  app.use('/api', createMapsRouter(options));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  return async (route) => {
    const response = await fetch(origin + '/api' + route, { signal: AbortSignal.timeout(3000) });
    return { status: response.status, body: await response.json() };
  };
}

test('map search validates input and prioritizes Nasugbu while preserving empty results', async (t) => {
  const requests = [];
  const call = await mapsApi(t, {
    geoapifyKey: 'synthetic',
    fetchProvider: async (url) => {
      requests.push(new URL(url));
      return Response.json({ features: [] });
    },
  });

  for (const path of [
    '/geocode/search?text=a',
    '/geocode/search?text=market&text=hall',
    '/geocode/search?text=market&limit=11',
    '/geocode/search?text=market&filter=countrycode:us',
    '/geocode/search?text=' + 'a'.repeat(161),
    '/geocode/reverse?lat=91&lon=120',
    '/geocode/reverse?lat=14&lon=Infinity',
  ]) assert.equal((await call(path)).status, 400);
  assert.equal(requests.length, 0);

  const search = await call('/geocode/search?text=+Public+Market+&lang=tl&limit=3&bias=proximity:1,0');
  assert.deepEqual(search, { status: 200, body: { type: 'FeatureCollection', features: [] } });
  const params = requests[0].searchParams;
  assert.equal(params.get('text'), 'Public Market');
  assert.equal(params.get('lang'), 'tl');
  assert.equal(params.get('limit'), '3');
  assert.equal(params.get('filter'), 'countrycode:ph');
  assert.equal(params.get('bias'), 'proximity:120.63269,14.07328');

  assert.equal((await call('/geocode/reverse?lat=0&lon=0')).status, 200);
  assert.equal(requests[1].searchParams.get('lat'), '0');
  assert.equal(requests[1].searchParams.get('lon'), '0');
});

test('geocoding distinguishes provider failure, quota, and timeout', async (t) => {
  const metrics = createMapProviderMetrics();
  const call = await mapsApi(t, {
    metrics,
    geoapifyKey: 'synthetic',
    geocodeTimeoutMs: 50,
    fetchProvider: async (url, { signal }) => {
      switch (new URL(url).searchParams.get('text')) {
        case 'quota': return new Response(null, { status: 429 });
        case 'bad body': return Response.json({ error: 'Unexpected format' });
        default:
          return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
      }
    },
  });
  for (const [query, status] of [['quota', 503], ['bad body', 502], ['timeout', 504]]) {
    const result = await call('/geocode/search?text=' + encodeURIComponent(query));
    assert.equal(result.status, status);
    assert.equal(result.body.code, 'GEOCODING_UNAVAILABLE');
  }
  const geoapify = metrics.snapshot().providers[0];
  assert.deepEqual(geoapify.counts, { success: 0, noRoute: 0, failure: 1, timeout: 1, rateLimited: 1, unconfigured: 0 });
  assert.equal(geoapify.last.outcome, 'timeout');
  assert.deepEqual(Object.keys(geoapify.last).sort(), ['at', 'durationMs', 'outcome']);
});

test('routing rejects malformed points and keeps its existing geometry response', async (t) => {
  const requests = [];
  const metrics = createMapProviderMetrics();
  const call = await mapsApi(t, {
    metrics,
    fetchProvider: async (url) => {
      requests.push(url);
      if (requests.length === 2) return new Response(null, { status: 503 });
      if (requests.length === 3) return Response.json({ code: 'NoRoute' }, { status: 400 });
      return Response.json({ routes: [{ distance: 160000, duration: 9000, geometry: { coordinates: [[0, 0], [0.5, 0.5], [1, 1]] } }] });
    },
  });
  for (const waypoints of ['1', '120,14;', 'NA,14;120,14', '181,14;120,14', '120,91;120,14', Array(17).fill('120,14').join(';')]) {
    assert.equal((await call('/route?waypoints=' + encodeURIComponent(waypoints))).status, 400);
  }
  assert.equal(requests.length, 0);
  const result = await call('/route?startLng=0&startLat=0&endLng=1&endLat=1');
  assert.deepEqual(result.body, { coords: [[0, 0], [0.5, 0.5], [1, 1]], routeType: 'road', distanceMeters: 160000, durationSeconds: 9000 });
  const fallback = await call('/route?waypoints=' + encodeURIComponent('120.62,14.06;120.63,14.07;120.64,14.08'));
  assert.deepEqual(fallback.body.coords, [[14.06, 120.62], [14.08, 120.64]]);
  assert.equal(fallback.body.routeType, 'straight-line');
  assert.ok(fallback.body.distanceMeters > 0);
  assert.equal(fallback.body.durationSeconds, null);
  assert.equal((await call('/route?waypoints=120,14;121,15')).body.routeType, 'straight-line');
  assert.deepEqual(metrics.snapshot().providers[1].counts, {
    success: 1, noRoute: 1, failure: 1, timeout: 0, rateLimited: 0, unconfigured: 0,
  });
});

test('map tile config uses keyless OpenStreetMap tiles by default and honors optional keys', async () => {
  const { getMapTileConfig } = await import('../../client/src/utils/mapTiles.js');

  const light = getMapTileConfig(false, {});
  assert.equal(light.key, 'osm-light');
  assert.equal(light.url, 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
  assert.equal(light.options.maxNativeZoom, 19);
  assert.equal(light.options.referrerPolicy, 'strict-origin-when-cross-origin');
  assert.equal(light.options.className, 'trike-map-tiles--light');

  const dark = getMapTileConfig(true, {});
  assert.equal(dark.key, 'osm-dark');
  assert.equal(dark.url, 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
  assert.equal(dark.options.className, 'trike-map-tiles--dark');

  const stadiaDark = getMapTileConfig(true, { VITE_STADIA_API_KEY: 'stadia-key', VITE_CARTO_API_KEY: 'carto-key' });
  assert.equal(stadiaDark.key, 'alidade-smooth-dark');
  assert.match(stadiaDark.url, /^https:\/\/tiles\.stadiamaps\.com\/.*api_key=stadia-key$/);

  const cartoLight = getMapTileConfig(false, { VITE_CARTO_API_KEY: 'carto-key' });
  assert.equal(cartoLight.key, 'carto-voyager');
  assert.match(cartoLight.url, /^https:\/\/\{s\}\.basemaps\.cartocdn\.com\/rastertiles\/voyager\/.*\?key=carto-key$/);
});
