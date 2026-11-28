import { API_URL } from './api';
import { distanceKm } from '../utils/rideMetrics';

export function tripKey(pickupLat, pickupLng, dropoffLat, dropoffLng) {
  return JSON.stringify([pickupLat, pickupLng, dropoffLat, dropoffLng]);
}

export const PICKUP_ACCURACY_METERS = 100;

export function getPickupPosition(cached, signal) {
  const age = Date.now() - cached?.timestamp;
  if (age >= 0 && age <= 15000 && Number.isFinite(cached.accuracy) && cached.accuracy <= PICKUP_ACCURACY_METERS) {
    return Promise.resolve(cached);
  }
  if (!navigator.geolocation) return Promise.reject(new Error('Geolocation unavailable.'));

  return new Promise((resolve, reject) => {
    function finish(callback, value) {
      clearTimeout(timeout);
      signal.removeEventListener('abort', onAbort);
      callback(value);
    }
    const onAbort = () => finish(reject, signal.reason);
    const timeout = setTimeout(() => finish(reject, new Error('Geolocation timed out.')), 12000);
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) return onAbort();
    try {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => finish(resolve, { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy }),
        (error) => finish(reject, error),
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 3000 },
      );
    } catch (error) {
      finish(reject, error);
    }
  });
}

export async function getMapRoute(waypoints, signal) {
  const start = waypoints[0];
  const end = waypoints.at(-1);
  const fallback = {
    coords: [[start.lat, start.lng], [end.lat, end.lng]],
    routeType: 'straight-line',
    distanceMeters: Math.round(distanceKm(start, end) * 1000),
    durationSeconds: null,
  };
  const params = waypoints.length === 2
    ? new URLSearchParams({ startLat: start.lat, startLng: start.lng, endLat: end.lat, endLng: end.lng })
    : new URLSearchParams({ waypoints: waypoints.map(({ lng, lat }) => lng + ',' + lat).join(';') });
  try {
    const response = await fetch(API_URL + '/route?' + params, { credentials: 'include', signal });
    if (!response.ok) return fallback;
    const route = await response.json();
    const hasRoadTime = route.routeType === 'road' && Number.isFinite(route.durationSeconds);
    const isDirect = route.routeType === 'straight-line' && route.durationSeconds === null;
    if (route.coords?.length >= 2 && Number.isFinite(route.distanceMeters) && (hasRoadTime || isDirect)) return route;
  } catch {
    // The map can still show the direct distance when the route request fails.
  }
  return fallback;
}

function addressParts(parts) {
  return [...new Set(parts.filter((part) => typeof part === 'string' && part.trim()).map((part) => part.trim()))];
}

export async function searchPlaces(text, { lang, signal }) {
  const params = new URLSearchParams({ text, lang, limit: '7' });
  const response = await fetch(API_URL + '/geocode/search?' + params, { credentials: 'include', signal });
  if (!response.ok) throw new Error('Location search unavailable');
  const { features } = await response.json();

  return features.map(({ properties: place }) => {
    const [primary, ...rest] = place.formatted.split(',');
    const name = addressParts([place.address_line1, place.name, primary])[0] || place.formatted.trim();
    const detail = addressParts([place.suburb, place.district, place.city || place.municipality || place.county, place.state])
      .filter((part) => part !== name);
    const lat = Number(place.lat);
    const lng = Number(place.lon);
    return {
      id: 'geo-' + (typeof place.place_id === 'string' && place.place_id || [lat, lng, name].join(':')),
      name,
      detail: (detail.length ? detail : addressParts(rest)).join(', '),
      lat,
      lng,
      type: typeof place.result_type === 'string' ? place.result_type : '',
      category: typeof place.category === 'string' ? place.category : '',
      label: place.formatted.slice(0, 255),
    };
  });
}

export async function reverseLocationLabel(lat, lng, { lang = 'en', signal } = {}) {
  const fallback = lat.toFixed(5) + ', ' + lng.toFixed(5);
  try {
    const params = new URLSearchParams({ lat, lon: lng, lang });
    const timeout = AbortSignal.timeout(6000);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const response = await fetch(API_URL + '/geocode/reverse?' + params, { credentials: 'include', signal: requestSignal });
    if (!response.ok) return fallback;
    const data = await response.json();
    const label = data.features?.[0]?.properties?.formatted;
    return label?.split(',').slice(0, 3).join(',').trim().slice(0, 255) || fallback;
  } catch {
    return fallback;
  }
}
