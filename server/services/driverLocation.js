const DRIVER_LOCATION_ACTIVE_STATUSES = ['accepted', 'arrived', 'in_progress'];
const EXPIRES_AFTER_MS = 120_000;

function describeDriverLocation({ observedAtMs, latitude, longitude, accuracy }, now = Date.now()) {
  if (observedAtMs == null) return null;
  const observedAt = Number(observedAtMs);
  const age = Math.max(0, now - observedAt);
  const expired = age >= EXPIRES_AFTER_MS;
  return {
    lat: expired ? null : Number(latitude),
    lng: expired ? null : Number(longitude),
    accuracy: expired || accuracy == null ? null : Number(accuracy),
    updatedAt: new Date(observedAt).toISOString(),
    ageSeconds: Math.floor(age / 1000),
    state: age < 30_000 ? 'live' : 'stale',
  };
}

module.exports = { DRIVER_LOCATION_ACTIVE_STATUSES, EXPIRES_AFTER_MS, describeDriverLocation };
