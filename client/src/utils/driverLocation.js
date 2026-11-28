import { useEffect, useState } from 'react';

export function useLocationClock(enabled) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return;
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 5000);
    return () => clearInterval(timer);
  }, [enabled]);
  return now;
}

export function driverLocationState(location, now) {
  if (!location?.updatedAt) return 'waiting';
  const age = Math.max(location.ageSeconds || 0, (now - Date.parse(location.updatedAt)) / 1000);
  if (location.lat == null || location.lng == null || age >= 120) return 'expired';
  if (location.state === 'stale' || age >= 30) return 'stale';
  return 'live';
}
