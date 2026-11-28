const { createHmac, timingSafeEqual } = require('node:crypto');
const { calculateHaversineDistanceKm } = require('./geo');

const QUOTE_VALID_MS = 5 * 60 * 1000;
const DEFAULT_FARE_SETTINGS = { base_fare: 20, base_distance_km: 3, per_km_rate: 0.50 };

async function getLatestFareSettings(executor) {
  const [[settings]] = await executor.query('SELECT * FROM fare_settings ORDER BY effective_date DESC, id DESC LIMIT 1');
  return settings ?? DEFAULT_FARE_SETTINGS;
}

function calculateFareAmount(settings, points) {
  if (!settings) return null;
  const distanceKm = calculateHaversineDistanceKm(...points);
  const extraKm = Math.max(0, distanceKm - Number(settings.base_distance_km));
  return Math.round((Number(settings.base_fare) + extraKm * Number(settings.per_km_rate)) * 100) / 100;
}

function signQuote(payload, secret) {
  return createHmac('sha256', secret).update('trikesecure:fare-quote:v1:').update(payload).digest();
}

function issueFareQuote({ userId, points, amount, secret, now = Date.now() }) {
  const expiry = now + QUOTE_VALID_MS;
  const payload = Buffer.from(JSON.stringify([userId, points, amount, expiry])).toString('base64url');
  return {
    fareAmount: amount,
    expiresAt: new Date(expiry).toISOString(),
    quoteToken: payload + '.' + signQuote(payload, secret).toString('base64url'),
  };
}

function readQuotedFare({ token, userId, points, secret, now = Date.now() }) {
  if (typeof token !== 'string' || token.length > 1024 || !/^[\w-]+\.[\w-]{43}$/.test(token)) return null;
  const [payload, encodedSignature] = token.split('.');
  const signature = Buffer.from(encodedSignature, 'base64url');
  if (signature.length !== 32 || !timingSafeEqual(signature, signQuote(payload, secret))) return null;

  const [owner, quotedPoints, amount, expiry] = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  if (owner !== userId || expiry <= now || !Number.isFinite(amount)) return null;
  return points.every((coordinate, index) => coordinate === quotedPoints[index]) ? amount : null;
}

module.exports = { getLatestFareSettings, calculateFareAmount, issueFareQuote, readQuotedFare };
