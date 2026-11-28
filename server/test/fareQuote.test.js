const assert = require('node:assert/strict');
const { test } = require('node:test');
const { getLatestFareSettings, calculateFareAmount, issueFareQuote, readQuotedFare } = require('../services/fareQuote');

test('fare quotes use existing straight-line pricing and round to cents', () => {
  const settings = { base_fare: '20.00', base_distance_km: '3.00', per_km_rate: '0.50' };
  assert.equal(calculateFareAmount(settings, [0, 0, 0.01, 0]), 20);
  assert.equal(calculateFareAmount(settings, [0, 0, 0.04, 0]), 20.72);
  assert.equal(calculateFareAmount(null, [0, 0, 0.04, 0]), null);
});

test('an empty fare table uses the defaults for both settings and ride quotes', async () => {
  const settings = await getLatestFareSettings({ query: async () => [[], []] });
  assert.deepEqual(settings, { base_fare: 20, base_distance_km: 3, per_km_rate: 0.50 });
  assert.equal(calculateFareAmount(settings, [0, 0, 0.01, 0]), 20);
});

test('fare quotes are bound to the commuter, route coordinates, and validity period', () => {
  const now = 10000;
  const input = { userId: 7, points: [14.072, 120.629, 14.077, 120.632], secret: 'synthetic-server-secret', now };
  const quote = issueFareQuote({ ...input, amount: 21.75 });
  const token = quote.quoteToken;
  assert.equal(readQuotedFare({ ...input, token }), quote.fareAmount);
  assert.equal(readQuotedFare({ ...input, token, userId: 8 }), null);
  assert.equal(readQuotedFare({ ...input, token, points: [14.08, 120.629, 14.077, 120.632] }), null);
  assert.equal(readQuotedFare({ ...input, token, now: Date.parse(quote.expiresAt) }), null);
  assert.equal(readQuotedFare({ ...input, token: 'invalid-quote' }), null);
});
