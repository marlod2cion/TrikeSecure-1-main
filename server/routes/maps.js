const express = require('express');
const { calculateHaversineDistanceKm } = require('../services/geo');
const { mapProviderMetrics } = require('../services/mapProviderMetrics');

const NASUGBU_BIAS = 'proximity:120.63269,14.07328';
const COUNTRY_FILTER = 'countrycode:ph';
const REVERSE_TIMEOUT_MS = 1800;
const REVERSE_RETRY_MS = 10000;
const COORDINATE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

function coordinate(value, maximum) {
  if (typeof value === 'string' && COORDINATE.test(value.trim())) value = Number(value);
  return Number.isFinite(value) && Math.abs(value) <= maximum ? value : null;
}

function point(lng, lat) {
  const longitude = coordinate(lng, 180);
  const latitude = coordinate(lat, 90);
  return longitude === null || latitude === null ? null : [longitude, latitude];
}

function routePoints(query) {
  if (query.waypoints === undefined) {
    return [point(query.startLng, query.startLat), point(query.endLng, query.endLat)];
  }
  if (typeof query.waypoints !== 'string' || query.waypoints.length > 1024) return [];
  // An active driver can have six pickup/drop-off pairs plus a starting point.
  const waypoints = query.waypoints.split(';', 17);
  if (waypoints.length > 16) return [];
  return waypoints.map((waypoint) => {
    const pair = waypoint.split(',');
    return pair.length === 2 ? point(...pair) : null;
  });
}

function featureCollection(data, limit) {
  if (!Array.isArray(data?.features)) throw new Error('Invalid geocoding response');
  const features = [];
  for (const feature of data.features) {
    const properties = feature?.properties;
    if (typeof properties?.formatted !== 'string' || !properties.formatted.trim()) continue;
    const coordinates = point(properties.lon, properties.lat);
    if (!coordinates) continue;
    const [lon, lat] = coordinates;
    features.push({ ...feature, properties: { ...properties, lon, lat } });
    if (features.length === limit) break;
  }
  if (data.features.length && !features.length) throw new Error('Invalid geocoding features');
  return { type: 'FeatureCollection', features };
}

function reverseRetryDelay(upstream) {
  const retryAfter = upstream?.headers.get('Retry-After');
  if (!retryAfter) return REVERSE_RETRY_MS;
  const delay = /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
  return Number.isFinite(delay) && delay > 0 ? delay : REVERSE_RETRY_MS;
}

function createMapsRouter({
  geoapifyKey,
  fetchProvider = (...args) => fetch(...args),
  geocodeTimeoutMs = 4500,
  routeTimeoutMs = 6500,
  metrics = mapProviderMetrics,
} = {}) {
  const router = express.Router();
  const providerKey = geoapifyKey?.trim();
  let reverseRetryAt = 0;

  async function geocode(endpoint, params, limit, res, { timeoutMs = geocodeTimeoutMs, onUnavailable } = {}) {
    const startedAt = performance.now();

    function unavailable(status, outcome, upstream) {
      metrics.record('geoapify', outcome, startedAt, upstream?.status);
      if (onUnavailable) return onUnavailable(outcome, upstream);
      return res.status(status).json({ code: 'GEOCODING_UNAVAILABLE', message: 'Location search is temporarily unavailable.' });
    }

    if (!providerKey) return unavailable(503, 'unconfigured');

    const query = new URLSearchParams({ ...params, format: 'geojson', apiKey: providerKey });
    const timeout = AbortSignal.timeout(timeoutMs);
    const request = new AbortController();
    const abort = () => request.abort();
    res.once('close', abort);
    try {
      const signal = AbortSignal.any([timeout, request.signal]);
      const response = await fetchProvider('https://api.geoapify.com/v1/geocode/' + endpoint + '?' + query, { signal });
      if (!response.ok) {
        const rateLimited = response.status === 429;
        return unavailable(rateLimited ? 503 : 502, rateLimited ? 'rateLimited' : 'failure', response);
      }
      const results = featureCollection(await response.json(), limit);
      metrics.record('geoapify', 'success', startedAt);
      return res.json(results);
    } catch {
      if (!request.signal.aborted) {
        return timeout.aborted ? unavailable(504, 'timeout') : unavailable(502, 'failure');
      }
    } finally {
      res.off('close', abort);
    }
  }

  router.get('/geocode/search', (req, res) => {
    const { text, limit = '7', lang = 'en', filter } = req.query;
    if (
      typeof text !== 'string' || text.trim().length < 2 || text.trim().length > 160
      || typeof limit !== 'string' || !/^(?:[1-9]|10)$/.test(limit)
      || typeof lang !== 'string' || !/^[a-z]{2}$/.test(lang)
      || (filter !== undefined && filter !== COUNTRY_FILTER)
    ) {
      return res.status(400).json({ code: 'INVALID_LOCATION_QUERY', message: 'Enter a location with 2 to 160 characters and a valid result limit.' });
    }
    return geocode('autocomplete', { text: text.trim(), limit, lang, filter: COUNTRY_FILTER, bias: NASUGBU_BIAS }, Number(limit), res);
  });

  router.get('/geocode/reverse', (req, res) => {
    const { lng, lon = lng, lat, lang = 'en' } = req.query;
    const coordinates = point(lon, lat);
    if (!coordinates || typeof lang !== 'string' || !/^[a-z]{2}$/.test(lang)) {
      return res.status(400).json({ code: 'INVALID_COORDINATES', message: 'Enter valid latitude and longitude.' });
    }
    res.set('Cache-Control', 'no-store');
    const useCoordinates = () => res.json({ type: 'FeatureCollection', features: [], source: 'coordinates' });
    if (Date.now() < reverseRetryAt) return useCoordinates();

    const [longitude, latitude] = coordinates;
    return geocode('reverse', { lon: longitude, lat: latitude, lang, limit: 1 }, 1, res, {
      timeoutMs: Math.min(geocodeTimeoutMs, REVERSE_TIMEOUT_MS),
      onUnavailable(outcome, upstream) {
        if (outcome !== 'unconfigured') {
          reverseRetryAt = Math.max(reverseRetryAt, Date.now() + reverseRetryDelay(upstream));
        }
        return useCoordinates();
      },
    });
  });

  router.get('/route', async (req, res) => {
    const points = routePoints(req.query);
    if (points.length < 2 || points.some((item) => !item)) {
      return res.status(400).json({ code: 'INVALID_ROUTE_POINTS', message: 'Enter between 2 and 16 valid route points.' });
    }

    const toLatLng = ([lng, lat]) => [lat, lng];
    const straight = [points[0], points.at(-1)].map(toLatLng);
    const url = 'https://router.project-osrm.org/route/v1/driving/' + points.map((item) => item.join(',')).join(';')
      + '?overview=full&geometries=geojson';
    const startedAt = performance.now();
    const timeout = AbortSignal.timeout(routeTimeoutMs);
    let outcome = 'failure';
    try {
      const response = await fetchProvider(url, { signal: timeout });
      if (response.status === 429) outcome = 'rateLimited';
      if (response.ok || response.status === 400) {
        const data = await response.json();
        if (data?.code === 'NoRoute') outcome = 'noRoute';
        const route = data?.routes?.[0];
        const coordinates = route?.geometry?.coordinates;
        if (response.ok && Array.isArray(coordinates) && coordinates.length >= 2) {
          const road = coordinates.map((item) => Array.isArray(item) ? point(...item) : null);
          if (road.every(Boolean) && Number.isFinite(route.distance) && route.distance >= 0
            && Number.isFinite(route.duration) && route.duration >= 0) {
            outcome = 'success';
            return res.json({ coords: road.map(toLatLng), routeType: 'road', distanceMeters: route.distance, durationSeconds: route.duration });
          }
        }
      }
    } catch {
      outcome = timeout.aborted ? 'timeout' : 'failure';
    } finally {
      metrics.record('osrm', outcome, startedAt);
    }
    const distanceMeters = Math.round(calculateHaversineDistanceKm(...straight.flat()) * 1000);
    return res.json({ coords: straight, routeType: 'straight-line', distanceMeters, durationSeconds: null });
  });

  return router;
}

module.exports = { createMapsRouter };
