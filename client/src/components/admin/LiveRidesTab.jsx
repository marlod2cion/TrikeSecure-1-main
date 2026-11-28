import { useEffect, useRef, useState, useCallback } from 'react';
import { MapPin, Navigation, Clock, Car, Loader2, RefreshCw, AlertCircle, User, Route } from 'lucide-react';
import { getAdminLiveRides } from '../../api';
import DriverLocationStatus from '../DriverLocationStatus';
import { driverLocationState, useLocationClock } from '../../utils/driverLocation';
import { getMapTileConfig } from '../../utils/mapTiles';

/* ── Status config ── */
const STATUS_CFG = {
  waiting:     { label: 'Waiting',     color: '#f59e0b', bg: 'bg-amber-400/10  text-amber-300  border-amber-400/20',  dot: '#f59e0b' },
  accepted:    { label: 'Accepted',    color: '#3b82f6', bg: 'bg-blue-400/10   text-blue-300   border-blue-400/20',   dot: '#3b82f6' },
  arrived:     { label: 'Arrived',     color: '#a78bfa', bg: 'bg-violet-400/10 text-violet-300 border-violet-400/20', dot: '#a78bfa' },
  in_progress: { label: 'In Ride',     color: '#22c55e', bg: 'bg-emerald-400/10 text-emerald-300 border-emerald-400/20', dot: '#22c55e' },
};

const POLL_MS = 10_000;

function fmt(v) {
  if (!v) return '--';
  const d = new Date(v);
  return isNaN(d) ? v : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

const STEPS = [
  { key: 'accepted',    label: 'ACCEPTED' },
  { key: 'arrived',     label: 'ARRIVED'  },
  { key: 'in_progress', label: 'IN RIDE'  },
  { key: 'done',        label: 'DONE'     },
];

const STEP_INDEX = { waiting: -1, accepted: 0, arrived: 1, in_progress: 2, done: 3 };

function RideStatusBar({ status }) {
  const currentIdx = STEP_INDEX[status] ?? -1;
  // waiting = 0%, accepted = 25%, arrived = 50%, in_progress = 75%, done = 100%
  const barFill = currentIdx < 0 ? 0 : ((currentIdx + 1) / STEPS.length) * 100;
  return (
    <div className="mb-3">
      {/* Labels */}
      <div className="flex justify-between mb-1.5">
        {STEPS.map((step, i) => {
          const done   = i < currentIdx;
          const active = i === currentIdx;
          return (
            <span
              key={step.key}
              className={`text-[9px] font-black uppercase tracking-wider transition-colors ${
                active ? 'text-emerald-400'
                : done  ? 'text-emerald-600'
                : 'text-gray-600'
              }`}
            >
              {step.label}
            </span>
          );
        })}
      </div>
      {/* Track */}
      <div className="relative h-[3px] rounded-full bg-white/10">
        <div
          className="absolute left-0 top-0 h-full rounded-full transition-all duration-700"
          style={{ width: `${barFill}%`, background: 'linear-gradient(90deg, #22c55e, #16a34a)' }}
        />
      </div>
    </div>
  );
}

/* ── Leaflet map (lazy-loaded) ── */
function rideMapPoint(ride, now) {
  const state = driverLocationState(ride.driverLocation, now);
  const tracking = state === 'live' || state === 'stale';
  const lat = tracking ? ride.driverLocation.lat : ride.pickupLat;
  const lng = tracking ? ride.driverLocation.lng : ride.pickupLng;
  return lat == null || lng == null ? null : { coords: [Number(lat), Number(lng)], tracking, state };
}

function ridePopupContent(ride, point) {
  const panel = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = ride.commuterName || 'Commuter';
  panel.append(title);
  const location = point.tracking
    ? (point.state === 'live' ? 'Live driver location' : 'Last known driver location')
    : 'Pickup location';
  const details = [location, ride.pickupLocation, ride.dropoffLocation ? 'To ' + ride.dropoffLocation : null, ride.driverName];
  for (const detail of details.filter(Boolean)) {
    const line = document.createElement('p');
    line.textContent = detail;
    panel.append(line);
  }
  return panel;
}

function LiveMap({ rides, selectedId, onSelect, dm, now }) {
  const containerRef = useRef(null);
  const markersRef = useRef(new Map());
  const focusedRef = useRef(null);
  const [mapApi, setMapApi] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let disposed = false;
    let map;
    const markers = markersRef.current;
    import('../../utils/leafletIcons').then(({ default: L }) => {
      if (disposed || !containerRef.current) return;
      map = L.map(containerRef.current, {
        center: [14.054, 120.645],
        zoom: 14,
        zoomControl: false,
      });
      L.control.zoom({ position: 'bottomright' }).addTo(map);
      const { url, options } = getMapTileConfig(dm);
      L.tileLayer(url, options).addTo(map);
      setMapApi({ L, map });
    }).catch(() => {
      if (!disposed) setError(true);
    });

    return () => {
      disposed = true;
      map?.remove();
      markers.clear();
      focusedRef.current = null;
    };
  }, [dm]);

  useEffect(() => {
    if (!mapApi || !mapApi.map.getPane('markerPane')?.isConnected) return;
    const { L, map } = mapApi;
    const markers = markersRef.current;
    const seen = new Set();
    for (const ride of rides) {
      const point = rideMapPoint(ride, now);
      if (!point) continue;
      const { requestId } = ride;
      const cfg = STATUS_CFG[ride.status] || STATUS_CFG.waiting;
      const selected = requestId === selectedId;
      const size = selected ? 42 : 34;
      const label = point.tracking ? 'Driver' : 'Pickup';
      const icon = L.divIcon({
        className: '',
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
        html: `<span title="${label}" style="display:grid;place-items:center;width:100%;height:100%;border-radius:50%;background:${cfg.color};border:2px solid white;color:#0f172a;font-weight:900">${point.tracking ? 'D' : 'P'}</span>`,
      });

      const popup = ridePopupContent(ride, point);
      const opacity = point.state === 'stale' ? 0.55 : 1;
      const marker = markers.get(requestId);
      if (marker) {
        marker.setLatLng(point.coords).setIcon(icon).setOpacity(opacity).setPopupContent(popup);
      } else {
        markers.set(requestId, L.marker(point.coords, { icon, opacity, title: 'Ride #' + requestId })
          .addTo(map)
          .on('click', () => onSelect(requestId))
          .bindPopup(popup, { className: 'rides-popup' }));
      }
      seen.add(requestId);
      if (selected && focusedRef.current !== requestId) {
        focusedRef.current = requestId;
        map.flyTo(point.coords, 16, { duration: 0.8 });
      }
    }
    for (const [id, marker] of markers) {
      if (seen.has(id)) continue;
      marker.remove();
      markers.delete(id);
    }
  }, [mapApi, rides, selectedId, onSelect, now]);

  return (
    <div className="relative h-[38dvh] min-h-64 w-full lg:h-full">
      <div ref={containerRef} className="h-full w-full rounded-2xl overflow-hidden" style={{ background: dm ? '#0f172a' : '#f0f2f5' }} />
      {error && <p role="alert" className="absolute inset-x-0 top-0 bg-white p-3 text-sm font-bold text-red-700">Could not load the map. Ride details are still available.</p>}
    </div>
  );
}

/* ── Ride card in sidebar ── */
function RideCard({ ride, selected, dm, onSelect, now }) {
  const cfg = STATUS_CFG[ride.status] || STATUS_CFG.waiting;
  return (
    <button
      type="button"
      onClick={() => onSelect(ride.requestId)}
      className="w-full text-left rounded-xl p-3.5 transition-all duration-200"
      style={{
        background: selected
          ? `${cfg.color}14`
          : dm ? 'rgba(255,255,255,0.025)' : 'rgba(255,255,255,0.9)',
        border: `1px solid ${selected ? cfg.color + '55' : dm ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)'}`,
        boxShadow: selected ? `0 0 0 1px ${cfg.color}30, 0 4px 16px ${cfg.color}18` : 'none',
      }}
    >
      {/* Progress bar — top */}
      <RideStatusBar status={ride.status} />

      {/* Route */}
      <div className="flex flex-col gap-0.5 mb-2">
        <div className="flex items-start gap-1.5">
          <MapPin size={10} className="shrink-0 text-emerald-400 mt-0.5" />
          <p className={`text-[11px] font-semibold leading-tight ${dm ? 'text-gray-400' : 'text-gray-500'}`}>{ride.pickupLocation || 'No pickup'}</p>
        </div>
        <div className="flex items-start gap-1.5">
          <Navigation size={10} className="shrink-0 text-red-400 mt-0.5" />
          <p className={`text-[11px] font-semibold leading-tight ${dm ? 'text-gray-400' : 'text-gray-500'}`}>{ride.dropoffLocation || 'No dropoff'}</p>
        </div>
      </div>

      {/* Meta row */}
      <div className="flex items-center gap-3 flex-wrap">
        <span className={`text-xs font-black ${dm ? 'text-white' : 'text-gray-900'}`}>₱{Number(ride.fareAmount || 0).toFixed(2)}</span>
        {ride.plateNumber && (
          <span className={`flex items-center gap-1 text-[11px] font-semibold ${dm ? 'text-gray-400' : 'text-gray-500'}`}>
            <Car size={10} /> {ride.plateNumber}
          </span>
        )}
        {ride.driverName && (
          <span className={`flex items-center gap-1 text-[11px] font-semibold ${dm ? 'text-gray-400' : 'text-gray-500'} truncate max-w-[100px]`}>
            <User size={10} /> {ride.driverName}
          </span>
        )}
        <span className={`ml-auto flex items-center gap-1 text-[10px] font-bold ${dm ? 'text-gray-500' : 'text-gray-400'}`}>
          <Clock size={10} /> {fmt(ride.requestTime)}
        </span>
      </div>

      {ride.status !== 'waiting' && (
        <div className="mt-2">
          <DriverLocationStatus location={ride.driverLocation} state={driverLocationState(ride.driverLocation, now)} darkMode={dm} />
        </div>
      )}
    </button>
  );
}

/* ── Main Tab ── */
export default function LiveRidesTab({ dm }) {
  const [rides, setRides]       = useState([]);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [lastRefresh, setLastRefresh] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const now = useLocationClock(rides.some((ride) => !!ride.driverLocation));

  const fetchRides = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    const result = await getAdminLiveRides();
    if (Array.isArray(result)) {
      setRides(result);
      setError(null);
      setLastRefresh(new Date());
    } else {
      setError(result.message || 'Failed to load live rides.');
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    const initial = setTimeout(() => fetchRides(false), 0);
    const interval = setInterval(() => fetchRides(true), POLL_MS);
    return () => {
      clearTimeout(initial);
      clearInterval(interval);
    };
  }, [fetchRides]);

  const counts = {
    total:      rides.length,
    waiting:    rides.filter(r => r.status === 'waiting').length,
    active:     rides.filter(r => ['accepted','arrived','in_progress'].includes(r.status)).length,
  };

  return (
    <div className="flex flex-col gap-4 lg:h-full lg:min-h-[400px]">
      {/* Header bar */}
      <div className="flex items-center gap-3 flex-wrap shrink-0">
        <div className="flex items-center gap-2">
          <Route size={17} className="text-red-400" />
          <h2 className={`text-sm font-black uppercase tracking-widest ${dm ? 'text-white' : 'text-gray-900'}`}>Live Rides</h2>
        </div>

        {/* Stat pills */}
        <div className="flex items-center gap-2">
          <span className={`rounded-lg px-2.5 py-1 text-[11px] font-black ${dm ? 'bg-white/5 text-gray-300' : 'bg-gray-100 text-gray-700'}`}>
            {counts.total} total
          </span>
          <span className="rounded-lg px-2.5 py-1 text-[11px] font-black bg-amber-400/10 text-amber-300">
            {counts.waiting} waiting
          </span>
          <span className="rounded-lg px-2.5 py-1 text-[11px] font-black bg-emerald-400/10 text-emerald-300">
            {counts.active} active
          </span>
        </div>

        <div className="ml-auto flex items-center gap-3">
          {lastRefresh && (
            <p className={`text-[10px] font-bold ${dm ? 'text-gray-500' : 'text-gray-400'}`}>
              Updated {lastRefresh.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </p>
          )}
          <button
            onClick={() => fetchRides(true)}
            disabled={refreshing}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-black transition disabled:opacity-60 ${dm ? 'bg-white/5 text-gray-300 hover:bg-white/10' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`}
          >
            <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="shrink-0 flex items-center gap-2 rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-300">
          <AlertCircle size={15} /> {error}
        </div>
      )}

      {/* Map + sidebar */}
      {loading ? (
        <div className={`flex flex-1 items-center justify-center gap-3 rounded-2xl ${dm ? 'bg-white/3' : 'bg-white'}`}
          style={{ border: `1px solid ${dm ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'}` }}>
          <Loader2 size={20} className="animate-spin text-red-400" />
          <span className={dm ? 'text-gray-400' : 'text-gray-500'}>Loading live rides…</span>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-4 min-h-0 lg:flex-row">
          {/* Map */}
          <div className="flex-1 min-w-0 min-h-64 rounded-2xl overflow-hidden" style={{
            border: `1px solid ${dm ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'}`,
            boxShadow: dm ? '0 8px 32px rgba(0,0,0,0.3)' : '0 4px 16px rgba(0,0,0,0.08)',
          }}>
            {rides.length > 0 ? (
              <LiveMap rides={rides} selectedId={selectedId} onSelect={setSelectedId} dm={dm} now={now} />
            ) : (
              <div className={`h-full min-h-64 flex flex-col items-center justify-center gap-3 ${dm ? 'bg-slate-900/50' : 'bg-gray-50'}`}>
                <Car size={40} className={dm ? 'text-gray-700' : 'text-gray-300'} />
                <p className={`text-sm font-bold ${dm ? 'text-gray-500' : 'text-gray-400'}`}>No active rides right now</p>
                <p className={`text-xs font-semibold ${dm ? 'text-gray-600' : 'text-gray-400'}`}>Refreshes every 10 seconds</p>
              </div>
            )}
          </div>

          {/* Sidebar list */}
          <div className="w-full lg:w-80 shrink-0 flex flex-col min-h-0 rounded-2xl overflow-hidden" style={{
            background: dm ? 'rgba(255,255,255,0.02)' : 'rgba(255,255,255,0.9)',
            border: `1px solid ${dm ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'}`,
            boxShadow: dm ? '0 8px 32px rgba(0,0,0,0.2)' : '0 4px 16px rgba(0,0,0,0.06)',
          }}>
            <div className={`px-4 py-3 shrink-0 ${dm ? 'border-b border-white/6' : 'border-b border-gray-100'}`}>
              <p className={`text-[10px] font-black uppercase tracking-widest ${dm ? 'text-gray-500' : 'text-gray-400'}`}>
                All Ride Requests · {rides.length}
              </p>
            </div>

            {rides.length === 0 ? (
              <div className="flex-1 flex items-center justify-center p-4">
                <p className={`text-sm font-semibold ${dm ? 'text-gray-500' : 'text-gray-400'}`}>No rides to show</p>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {rides.map(ride => (
                  <RideCard
                    key={ride.requestId}
                    ride={ride}
                    selected={selectedId === ride.requestId}
                    dm={dm}
                    onSelect={setSelectedId}
                    now={now}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <style>{`
        .rides-popup .leaflet-popup-content-wrapper {
          background: #1e293b;
          color: #e2e8f0;
          border-radius: 12px;
          border: 1px solid rgba(255,255,255,0.08);
          box-shadow: 0 8px 32px rgba(0,0,0,0.4);
        }
        .rides-popup .leaflet-popup-tip { background: #1e293b; }
      `}</style>
    </div>
  );
}
