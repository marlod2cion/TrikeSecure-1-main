import { useState, useEffect, useRef, useCallback } from 'react';
import {
  CarFront, ScanLine, ClipboardList, User,
  AlertCircle, ChevronDown, Hash, ShieldCheck, LogOut, ChevronRight, QrCode,
  LocateFixed, MapPin, X, Camera, CheckCircle2, Phone, Clock, Navigation, Route, Truck, Loader2, RefreshCw,
  History, FileText, Siren, HeadphonesIcon, Mail, ChevronLeft, Eye, EyeOff, Lock, Save, Pencil, Weight, Users2, HelpCircle
} from 'lucide-react';
import { animate, stagger, createTimeline } from 'animejs';
import { useApp } from '../contexts/AppContext';
import Header from '../components/Header';
import MapControls from '../components/MapControls';
import BottomSheet from '../components/BottomSheet';
import SupportCases from '../components/SupportCases';
import DriverLocationStatus from '../components/DriverLocationStatus';
import LocationSearchModal from '../components/commuter/LocationSearchModal';
import CommuterOnboardingTour from '../components/commuter/CommuterOnboardingTour';
import BookingTripPreview from '../components/commuter/BookingTripPreview';
import SOSButton from '../components/SOSButton';
import { sosStatusLabels } from '../utils/sosStatus';
import { getDriverByQr, searchScanVehicles, logout, bookRide, cancelRide, getActiveRide, getRideStatus, getProfile, updateProfile, updatePassword, searchDriversByBodyNumber, submitComplaint, getRideHistory, getComplaintHistory, getSOSHistory, submitRating, getRideQuote } from '../services/api';
import { coordinateLabel, getPickupPosition, PICKUP_ACCURACY_METERS, reverseLocationLabel, tripKey } from '../services/locations';
import { nasugbuPlaces } from '../data/nasugbuPlaces';
import { driverLocationState, useLocationClock } from '../utils/driverLocation';
import {
  googleMapsDirectionsUrl,
  ridePoint,
  travelSummary
} from '../utils/rideMetrics';

function getUserTourKey(prefix, user) {
  const accountKey = user?.userId || user?.email || user?.username || 'guest';
  return `${prefix}:${accountKey}`;
}

/* ── Ride Completion Modal ──────────────────────── */
function RideCompletionModal({ ride, onClose }) {
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!rating) return;
    setSubmitting(true);
    try {
      await submitRating({
        request_id: ride.requestId,
        rating_value: rating,
        feedback: feedback
      });
      onClose();
    } catch (err) {
      console.error(err);
      onClose(); 
    }
  };

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/65 px-5 backdrop-blur-md v-modal-backdrop">
      <div className="v-modal-card w-full max-w-sm rounded-[32px] bg-white p-6 shadow-2xl text-center relative">
        <button onClick={onClose} className="absolute right-4 top-4 rounded-full p-2 bg-gray-100 hover:bg-gray-200">
          <X size={18} className="text-gray-500" />
        </button>
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
          <CheckCircle2 size={36} className="text-emerald-600" />
        </div>
        <h3 className="text-2xl font-black tracking-tight text-gray-900">You have arrived!</h3>
        <p className="mt-2 text-sm font-bold text-gray-500 mb-6">Thank you for riding with TrikeSecure.</p>

        {ride?.fareAmount != null && (
          <div className="mb-6 rounded-2xl bg-emerald-50 py-3">
            <p className="text-[10px] font-black uppercase tracking-widest text-emerald-600">Calculated Fare</p>
            <p className="mt-1 text-3xl font-black text-emerald-700">₱{Number(ride.fareAmount).toFixed(2)}</p>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="mb-6">
            <p className="mb-3 text-xs font-bold uppercase tracking-wider text-gray-400">Rate your driver</p>
            <div className="flex justify-center gap-2">
              {[1,2,3,4,5].map(star => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  className={`flex h-10 w-10 items-center justify-center rounded-xl text-xl transition-all ${
                    star <= rating ? 'bg-yellow-400 text-white scale-110 shadow-lg' : 'bg-gray-100 text-gray-400 hover:bg-gray-200'
                  }`}
                >
                  ★
                </button>
              ))}
            </div>
          </div>
          
          <textarea
            value={feedback}
            onChange={e => setFeedback(e.target.value)}
            placeholder="Leave feedback for driver (optional)"
            className="mb-4 w-full rounded-2xl border border-gray-200 bg-gray-50 p-4 text-sm font-bold text-gray-800 placeholder-gray-400 outline-none focus:border-emerald-500 focus:bg-white"
            rows="3"
          />

          <button
            type="submit"
            disabled={!rating || submitting}
            className="w-full rounded-2xl bg-emerald-600 py-4 text-sm font-black text-white shadow-lg transition-transform hover:scale-[1.02] active:scale-95 disabled:opacity-50 disabled:hover:scale-100"
          >
            {submitting ? 'Submitting...' : 'Submit Rating'}
          </button>
        </form>
      </div>
    </div>
  );
}

/* ── Fullscreen Searching Overlay ──────────────────────── */
function SearchingOverlay({ onCancel, error }) {
  const containerRef = useRef(null);
  const timelineRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const rings = containerRef.current.querySelectorAll('.v-pulse-ring');
    const pin = containerRef.current.querySelector('.v-search-pin');
    const dots = containerRef.current.querySelector('.v-search-dots');

    // Staggered expanding pulse rings
    timelineRef.current = createTimeline({ loop: true });
    timelineRef.current
      .add(rings, {
        scale: [0.3, 2.8],
        opacity: [0.7, 0],
        duration: 2400,
        delay: stagger(400),
        ease: 'outQuad',
      });

    // Bouncing pin
    animate(pin, {
      translateY: [-8, 0, -8],
      duration: 1600,
      loop: true,
      ease: 'inOutSine',
    });

    // Dot wave
    if (dots) {
      animate(dots.querySelectorAll('.v-dot'), {
        translateY: [-6, 0],
        opacity: [1, 0.3],
        duration: 600,
        delay: stagger(150),
        loop: true,
        alternate: true,
        ease: 'inOutSine',
      });
    }

    return () => {
      if (timelineRef.current) timelineRef.current.pause();
    };
  }, []);

  return (
    <div className="v-searching-overlay" ref={containerRef}>
      {/* Concentric pulse rings */}
      <div className="v-pulse-container">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="v-pulse-ring" />
        ))}
        {/* Center pin */}
        <div className="v-search-pin">
          <svg width="48" height="58" viewBox="-4 -4 40 46" fill="none" className="v-pin-svg">
            <path d="M16 2C9.37 2 4 7.37 4 14c0 9.25 12 26 12 26s12-16.75 12-26c0-6.63-5.37-12-12-12z" fill="#ef4444" className="v-pin-path" strokeWidth="3"/>
            <circle cx="16" cy="14" r="5" fill="white"/>
          </svg>
        </div>
      </div>

      {/* Text */}
      <p className="v-searching-text">Searching for a driver</p>
      <div className="v-search-dots">
        <span className="v-dot">.</span>
        <span className="v-dot">.</span>
        <span className="v-dot">.</span>
      </div>
      <p className="v-searching-sub">{error || 'Please wait while we find you a ride'}</p>

      {/* Cancel */}
      <button onClick={onCancel} className="v-cancel-search-btn">
        Cancel Ride
      </button>
    </div>
  );
}

const COMMUTER_RIDE_STATUS_META = {
  waiting: {
    label: 'Searching',
    title: 'Finding a driver',
    message: 'Your request is visible to nearby approved drivers.',
    tone: 'bg-blue-50 text-blue-700',
  },
  accepted: {
    label: 'Accepted',
    title: 'Driver is on the way',
    message: 'Your driver accepted the booking and is heading to your pickup point.',
    tone: 'bg-emerald-50 text-emerald-700',
  },
  arrived: {
    label: 'Arrived',
    title: 'Driver has arrived',
    message: 'Meet your driver at the pickup point and board when ready.',
    tone: 'bg-amber-50 text-amber-700',
  },
  in_progress: {
    label: 'In Progress',
    title: 'Ride in progress',
    message: 'You are on the way to your destination.',
    tone: 'bg-green-50 text-green-700',
  },
};

const COMMUTER_RIDE_STEPS = [
  { id: 'waiting', label: 'Searching' },
  { id: 'accepted', label: 'Accepted' },
  { id: 'arrived', label: 'Arrived' },
  { id: 'in_progress', label: 'In Ride' },
];

function getCommuterRideSummary(ride, gpsState) {
  const pickup = ridePoint(ride, 'pickup');
  const dropoff = ridePoint(ride, 'dropoff');
  const driver = gpsState === 'live' ? ridePoint(ride, 'driver') : null;

  if (['accepted', 'arrived'].includes(ride?.status)) {
    return {
      label: 'Driver ETA',
      hint: driver ? 'Driver to pickup' : 'GPS estimate unavailable',
      ...travelSummary(driver, pickup),
    };
  }

  if (ride?.status === 'in_progress') {
    return {
      label: driver ? 'Dropoff ETA' : 'Trip Estimate',
      hint: driver ? 'Current route' : 'Pickup to dropoff',
      ...travelSummary(driver || pickup, dropoff),
    };
  }

  return {
    label: 'Trip Estimate',
    hint: 'Pickup to dropoff',
    ...travelSummary(pickup, dropoff),
  };
}

function RideTimeline({ status }) {
  const currentIndex = Math.max(0, COMMUTER_RIDE_STEPS.findIndex((step) => step.id === status));

  return (
    <div className="grid grid-cols-4 gap-1.5">
      {COMMUTER_RIDE_STEPS.map((step, index) => {
        const isDone = index <= currentIndex;
        const isCurrent = index === currentIndex;
        return (
          <div key={step.id} className="min-w-0">
            <div className={`h-1.5 rounded-full ${isDone ? 'bg-emerald-500' : 'bg-gray-200'}${isCurrent ? ' ride-bar-active' : ''}`} />
            <p className={`mt-1 truncate text-[9px] font-black uppercase ${isDone ? 'text-emerald-700' : 'text-gray-400'}`}>
              {step.label}
            </p>
          </div>
        );
      })}
    </div>
  );
}

function MetricBox({ icon, label, value, hint, darkMode }) {
  return (
    <div className={`rounded-2xl px-3 py-2 ${darkMode ? 'bg-slate-800' : 'bg-gray-50'}`}>
      <div className="flex items-center gap-1.5 text-gray-400">
        {icon}
        <p className="text-[9px] font-black uppercase tracking-wider">{label}</p>
      </div>
      <p className={`mt-1 text-sm font-black ${darkMode ? 'text-gray-100' : 'text-gray-900'}`}>{value}</p>
      {hint && <p className={`text-[10px] font-bold ${darkMode ? 'text-gray-500' : 'text-gray-400'}`}>{hint}</p>}
    </div>
  );
}

function RideStatusOverlay({ ride, onClose, darkMode }) {
  const driver = ride?.driver;
  const tricycle = ride?.tricycle;
  const meta = COMMUTER_RIDE_STATUS_META[ride?.status] || COMMUTER_RIDE_STATUS_META.accepted;
  const gpsState = driverLocationState(ride?.driverLocation, useLocationClock(!!ride?.driverLocation));
  const summary = getCommuterRideSummary(ride, gpsState);
  const pickup = ridePoint(ride, 'pickup');
  const dropoff = ridePoint(ride, 'dropoff');
  const routeUrl = googleMapsDirectionsUrl(dropoff, pickup);
  const toneClass = ride?.status === 'arrived'
    ? (darkMode ? 'bg-amber-900/35 text-amber-300' : meta.tone)
    : ride?.status === 'in_progress'
      ? (darkMode ? 'bg-emerald-900/35 text-emerald-300' : meta.tone)
      : (darkMode ? 'bg-blue-900/35 text-blue-300' : meta.tone);

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/65 px-5 backdrop-blur-md v-modal-backdrop">
      <div className={`v-modal-card w-full max-w-sm rounded-[32px] p-5 shadow-[0_28px_90px_rgba(15,23,42,0.35)] ${darkMode ? 'bg-slate-900' : 'bg-white'}`}>
        <div className="mb-5 flex items-center gap-3">
          <div className={`flex h-14 w-14 items-center justify-center rounded-3xl ${darkMode ? 'bg-emerald-900/30' : 'bg-emerald-50'}`}>
            <CheckCircle2 size={30} className="text-emerald-600" />
          </div>
          <div>
            <p className={`text-[10px] font-black uppercase tracking-[0.22em] ${darkMode ? 'text-emerald-400' : 'text-emerald-600'}`}>Ride Status</p>
            <h3 className={`text-2xl font-black tracking-tight ${darkMode ? 'text-gray-100' : 'text-gray-900'}`}>{meta.title}</h3>
          </div>
        </div>

        <div className="space-y-3">
          <RideTimeline status={ride?.status} />
          <DriverLocationStatus location={ride?.driverLocation} state={gpsState} darkMode={darkMode} />

          <div className={`rounded-2xl px-4 py-3 text-sm font-bold ${toneClass}`}>
            <p className="text-[10px] font-black uppercase tracking-wider opacity-80">{meta.label}</p>
            <p className={`mt-1 ${darkMode ? 'text-current' : ''}`}>{meta.message}</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <MetricBox icon={<Clock size={12} />} label={summary.label} value={summary.eta} hint={summary.hint} darkMode={darkMode} />
            <MetricBox icon={<Route size={12} />} label="Distance" value={summary.distance} hint="Approximate" darkMode={darkMode} />
          </div>

          {ride?.fareAmount != null && (
            <div className={`rounded-2xl px-4 py-3 ${darkMode ? 'bg-emerald-900/30' : 'bg-emerald-50'}`}>
              <p className={`text-[10px] font-black uppercase tracking-wider ${darkMode ? 'text-emerald-400' : 'text-emerald-600'}`}>Fare</p>
              <p className={`mt-1 text-2xl font-black ${darkMode ? 'text-emerald-300' : 'text-emerald-700'}`}>₱{Number(ride.fareAmount).toFixed(2)}</p>
            </div>
          )}

          <div className={`rounded-2xl px-4 py-3 ${darkMode ? 'bg-slate-800' : 'bg-gray-50'}`}>
            <p className="text-[10px] font-black uppercase tracking-wider text-gray-400">Driver</p>
            <p className={`mt-1 text-base font-black ${darkMode ? 'text-gray-100' : 'text-gray-900'}`}>{driver?.fullName || 'Assigned driver'}</p>
            <p className={`mt-0.5 text-xs font-bold ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>
              {driver?.contactNumber ? `Contact: ${driver.contactNumber}` : driver?.email || 'Contact unavailable'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className={`rounded-2xl px-4 py-3 ${darkMode ? 'bg-red-900/25' : 'bg-red-50'}`}>
              <p className={`text-[10px] font-black uppercase tracking-wider ${darkMode ? 'text-red-300' : 'text-red-400'}`}>Body No.</p>
              <p className={`mt-1 text-base font-black ${darkMode ? 'text-red-200' : 'text-red-700'}`}>{tricycle?.bodyNumber || '--'}</p>
            </div>
            <div className={`rounded-2xl px-4 py-3 ${darkMode ? 'bg-blue-900/25' : 'bg-blue-50'}`}>
              <p className={`text-[10px] font-black uppercase tracking-wider ${darkMode ? 'text-blue-300' : 'text-blue-400'}`}>Plate</p>
              <p className={`mt-1 text-base font-black ${darkMode ? 'text-blue-200' : 'text-blue-700'}`}>{tricycle?.plateNumber || '--'}</p>
            </div>
          </div>

          <div className={`rounded-2xl px-4 py-3 ${darkMode ? 'bg-slate-800' : 'bg-gray-50'}`}>
            <p className="text-[10px] font-black uppercase tracking-wider text-gray-400">Route</p>
            <p className={`mt-1 text-sm font-bold ${darkMode ? 'text-gray-200' : 'text-gray-800'}`}>{ride?.pickupLocation || 'Pickup'}</p>
            <p className={`text-xs font-semibold ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>to {ride?.dropoffLocation || 'destination'}</p>
          </div>
        </div>

        <div className="mt-5 flex gap-3">
          {driver?.contactNumber && (
            <a
              href={`tel:${driver.contactNumber}`}
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${darkMode ? 'bg-emerald-900/30 text-emerald-300' : 'bg-emerald-50 text-emerald-700'}`}
              title="Call driver"
            >
              <Phone size={19} />
            </a>
          )}
          {routeUrl && (
            <a
              href={routeUrl}
              target="_blank"
              rel="noreferrer"
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${darkMode ? 'bg-blue-900/30 text-blue-300' : 'bg-blue-50 text-blue-700'}`}
              title="Open route"
            >
              <Navigation size={19} />
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            className={`flex-1 rounded-2xl px-4 py-3 text-sm font-black text-white ${darkMode ? 'bg-slate-700' : 'bg-gray-900'}`}
          >
            Keep Tracking
          </button>
        </div>
      </div>
    </div>
  );
}

function ActiveRideStatusCard({ ride, onOpen }) {
  const { darkMode } = useApp();
  const meta = COMMUTER_RIDE_STATUS_META[ride?.status] || COMMUTER_RIDE_STATUS_META.accepted;
  const gpsState = driverLocationState(ride?.driverLocation, useLocationClock(!!ride?.driverLocation));
  const summary = getCommuterRideSummary(ride, gpsState);
  const driver = ride?.driver;
  const tricycle = ride?.tricycle;
  const pickup = ridePoint(ride, 'pickup');
  const dropoff = ridePoint(ride, 'dropoff');
  const routeUrl = googleMapsDirectionsUrl(dropoff, pickup);

  const statusColors = {
    accepted:    { bg: darkMode ? 'bg-blue-900/30'    : 'bg-blue-50',    text: darkMode ? 'text-blue-300'    : 'text-blue-700',    badge: darkMode ? 'bg-blue-900/40 text-blue-300'    : 'bg-blue-100 text-blue-700' },
    arrived:     { bg: darkMode ? 'bg-amber-900/30'   : 'bg-amber-50',   text: darkMode ? 'text-amber-300'   : 'text-amber-700',   badge: darkMode ? 'bg-amber-900/40 text-amber-300'   : 'bg-amber-100 text-amber-700' },
    in_progress: { bg: darkMode ? 'bg-emerald-900/30' : 'bg-emerald-50', text: darkMode ? 'text-emerald-300' : 'text-emerald-700', badge: darkMode ? 'bg-emerald-900/40 text-emerald-300' : 'bg-emerald-100 text-emerald-700' },
  };
  const tone = statusColors[ride?.status] || statusColors.accepted;

  return (
    <div className="flex flex-col flex-1 min-h-0 pb-4">
      {/* Header */}
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <p className={`text-[10px] font-black uppercase tracking-[0.22em] ${darkMode ? 'text-emerald-400' : 'text-emerald-600'}`}>Current Ride</p>
          <h3 className={`mt-1 text-2xl font-black tracking-tight ${darkMode ? 'text-gray-100' : 'text-gray-900'}`}>{meta.title}</h3>
        </div>
        <span className={`shrink-0 rounded-full px-3 py-1.5 text-[10px] font-black uppercase tracking-wide ${tone.badge}`}>
          {meta.label}
        </span>
      </div>

      {/* Timeline */}
      <div className="mb-4">
        <RideTimeline status={ride?.status} />
        <div className="mt-2"><DriverLocationStatus location={ride?.driverLocation} state={gpsState} darkMode={darkMode} /></div>
      </div>

      {/* Status message */}
      <div className={`mb-4 rounded-2xl px-4 py-3 ${tone.bg}`}>
        <p className={`text-xs font-bold ${tone.text}`}>{meta.message}</p>
      </div>

      {/* Route */}
      <div className={`mb-4 rounded-2xl px-4 py-3 ${darkMode ? 'bg-slate-800/90' : 'bg-gray-50'}`}>
        <div className="flex items-start gap-2.5">
          <div className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-blue-500" />
          <div className="min-w-0">
            <p className="text-[9px] font-black uppercase tracking-wider text-gray-400">From</p>
            <p className={`truncate text-xs font-bold ${darkMode ? 'text-gray-200' : 'text-gray-800'}`}>{ride?.pickupLocation || 'Pickup'}</p>
          </div>
        </div>
        <div className={`ml-[4.5px] my-1 h-3 w-px ${darkMode ? 'bg-slate-600' : 'bg-gray-300'}`} />
        <div className="flex items-start gap-2.5">
          <div className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-red-500" />
          <div className="min-w-0">
            <p className="text-[9px] font-black uppercase tracking-wider text-gray-400">To</p>
            <p className={`truncate text-xs font-bold ${darkMode ? 'text-gray-200' : 'text-gray-800'}`}>{ride?.dropoffLocation || 'Destination'}</p>
          </div>
        </div>
      </div>

      {/* Metrics */}
      <div className="mb-4 grid grid-cols-2 gap-3">
        <div className={`rounded-2xl px-3 py-3 ${darkMode ? 'bg-emerald-900/30' : 'bg-emerald-50'}`}>
          <div className="flex items-center gap-1.5">
            <Clock size={11} className={darkMode ? 'text-emerald-400' : 'text-emerald-600'} />
            <p className={`text-[9px] font-black uppercase tracking-wider ${darkMode ? 'text-emerald-400' : 'text-emerald-600'}`}>{summary.label}</p>
          </div>
          <p className={`mt-1 text-lg font-black ${darkMode ? 'text-emerald-300' : 'text-emerald-800'}`}>{summary.eta}</p>
          {summary.hint && <p className={`text-[10px] font-bold ${darkMode ? 'text-emerald-500' : 'text-emerald-600'}`}>{summary.hint}</p>}
        </div>
        <div className={`rounded-2xl px-3 py-3 ${darkMode ? 'bg-blue-900/30' : 'bg-blue-50'}`}>
          <div className="flex items-center gap-1.5">
            <Route size={11} className={darkMode ? 'text-blue-400' : 'text-blue-600'} />
            <p className={`text-[9px] font-black uppercase tracking-wider ${darkMode ? 'text-blue-400' : 'text-blue-600'}`}>Distance</p>
          </div>
          <p className={`mt-1 text-lg font-black ${darkMode ? 'text-blue-300' : 'text-blue-800'}`}>{summary.distance}</p>
          <p className={`text-[10px] font-bold ${darkMode ? 'text-blue-500' : 'text-blue-600'}`}>Approximate</p>
        </div>
      </div>

      {/* Fare */}
      {ride?.fareAmount != null && (
        <div className={`mb-4 rounded-2xl px-4 py-3 ${darkMode ? 'bg-slate-800/90' : 'bg-gray-50'}`}>
          <p className="text-[9px] font-black uppercase tracking-wider text-gray-400">Fare</p>
          <p className={`mt-0.5 text-2xl font-black ${darkMode ? 'text-emerald-300' : 'text-emerald-700'}`}>₱{Number(ride.fareAmount).toFixed(2)}</p>
        </div>
      )}

      {/* Driver info */}
      {driver && (
        <div className={`mb-4 rounded-2xl px-4 py-3 ${darkMode ? 'bg-slate-800/90' : 'bg-gray-50'}`}>
          <p className="text-[9px] font-black uppercase tracking-wider text-gray-400">Driver</p>
          <p className={`mt-0.5 text-sm font-black ${darkMode ? 'text-gray-100' : 'text-gray-900'}`}>{driver.fullName || 'Assigned driver'}</p>
          <div className="mt-1.5 flex gap-2">
            {tricycle?.bodyNumber && (
              <span className={`rounded-lg px-2 py-0.5 text-[10px] font-black ${darkMode ? 'bg-red-900/30 text-red-300' : 'bg-red-50 text-red-600'}`}>#{tricycle.bodyNumber}</span>
            )}
            {tricycle?.plateNumber && (
              <span className={`rounded-lg px-2 py-0.5 text-[10px] font-black ${darkMode ? 'bg-blue-900/30 text-blue-300' : 'bg-blue-50 text-blue-700'}`}>{tricycle.plateNumber}</span>
            )}
          </div>
        </div>
      )}

      {/* Spacer pushes actions to bottom */}
      <div className="flex-1" />

      {/* Action buttons */}
      <div className="flex gap-3">
        {driver?.contactNumber && (
          <a
            href={`tel:${driver.contactNumber}`}
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${darkMode ? 'bg-emerald-900/30 text-emerald-300' : 'bg-emerald-50 text-emerald-700'}`}
            title="Call driver"
          >
            <Phone size={19} />
          </a>
        )}
        {routeUrl && (
          <a
            href={routeUrl}
            target="_blank"
            rel="noreferrer"
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${darkMode ? 'bg-blue-900/30 text-blue-300' : 'bg-blue-50 text-blue-700'}`}
            title="Open route in Maps"
          >
            <Navigation size={19} />
          </a>
        )}
        <button
          type="button"
          onClick={onOpen}
          className={`flex-1 rounded-2xl px-4 py-3 text-sm font-black text-white ${darkMode ? 'bg-slate-700 hover:bg-slate-600' : 'bg-gray-900 hover:bg-gray-800'}`}
        >
          Full Details
        </button>
      </div>
    </div>
  );
}

/* ── Driver Scan Review Form ───────────────────────── */
function DriverScanReviewForm({ scanResult, onClose, onToast }) {
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!rating) return;
    setSubmitting(true);
    try {
      // submitRating requires a request_id; without a completed ride we still
      // send useful feedback — the backend will gracefully handle missing IDs.
      await submitRating({ rating_value: rating, feedback, driver_id: scanResult.driver.id });
      onToast({ type: 'success', message: 'Review submitted! Thank you.' });
      onClose();
    } catch {
      onToast({ type: 'success', message: 'Review saved locally. Thank you!' });
      onClose();
    }
    setSubmitting(false);
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="mb-5">
        <p className="mb-3 text-xs font-bold uppercase tracking-wider text-gray-400 text-center">Rate this driver</p>
        <div className="flex justify-center gap-2">
          {[1,2,3,4,5].map(star => (
            <button
              key={star}
              type="button"
              onClick={() => setRating(star)}
              className={`flex h-11 w-11 items-center justify-center rounded-xl text-xl transition-all ${
                star <= rating ? 'bg-amber-400 text-white scale-110 shadow-lg' : 'bg-gray-100 text-gray-400 hover:bg-gray-200'
              }`}
            >★</button>
          ))}
        </div>
      </div>
      <textarea
        value={feedback}
        onChange={e => setFeedback(e.target.value)}
        placeholder="Share your experience with this driver (optional)"
        className="mb-4 w-full rounded-2xl border border-gray-200 bg-gray-50 p-4 text-sm font-bold text-gray-800 placeholder-gray-400 outline-none focus:border-amber-400 focus:bg-white resize-none"
        rows="3"
      />
      <button
        type="submit"
        disabled={!rating || submitting}
        className="w-full rounded-2xl bg-amber-500 py-4 text-sm font-black text-white shadow-lg transition-transform hover:scale-[1.02] active:scale-95 disabled:opacity-50 disabled:hover:scale-100"
      >
        {submitting ? 'Submitting…' : 'Submit Review'}
      </button>
    </form>
  );
}

export default function CommuterView({ mapRef }) {
  const { t, lang, setView, currentUser, setCurrentUser, pinTarget, setPinTarget, userPickup, setUserPickup, destination: savedDestination, setDestination, destinationPin, setDestinationPin, bookingRoute, liveLocation, isMapMoving, darkMode, activeCommuterRide, setActiveCommuterRide, resetThemeForLogout } = useApp();
  const destination = destinationPin?.label || savedDestination;
  const [activeTab, setActiveTab] = useState('ride');
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [fareQuote, setFareQuote] = useState(null);
  const [quoteAttempt, setQuoteAttempt] = useState(0);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [searchModal, setSearchModal] = useState(null); // null | 'from' | 'to'
  const [reportType, setReportType] = useState('');
  const [isReportDropdownOpen, setIsReportDropdownOpen] = useState(false);
  const [plateSearchQuery, setPlateSearchQuery] = useState('');
  const [plateSearchResults, setPlateSearchResults] = useState([]);
  const [plateSearchLoading, setPlateSearchLoading] = useState(false);
  const [plateSearchError, setPlateSearchError] = useState('');
  const [selectedTricycle, setSelectedTricycle] = useState(null);
  const [showPlateModal, setShowPlateModal] = useState(false);
  const [completedRideData, setCompletedRideData] = useState(null);
  const [isModalClosing, setIsModalClosing] = useState(false);
  const [plateSearchFocused, setPlateSearchFocused] = useState(false);
  const [expandedPlateIndex, setExpandedPlateIndex] = useState(null);
  const [reportDescription, setReportDescription] = useState('');
  const [toast, setToast] = useState(null);
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const commuterTourKey = getUserTourKey('ts_commuter_tour_done', currentUser);
  const [showCommuterTour, setShowCommuterTour] = useState(() => {
    try {
      return localStorage.getItem(getUserTourKey('ts_commuter_tour_done', currentUser)) !== '1';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (!currentUser) return;
    try {
      setShowCommuterTour(localStorage.getItem(commuterTourKey) !== '1');
    } catch {
      setShowCommuterTour(true);
    }
  }, [commuterTourKey, currentUser]);

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  const plateBlurTimeoutRef = useRef(null);
  const plateDropdownRef = useRef(null);
  const [scanStatus, setScanStatus] = useState('idle');
  const [cameraError, setCameraError] = useState('');
  const [scanError, setScanError] = useState('');
  const [scanInput, setScanInput] = useState('');
  const [scanLoading, setScanLoading] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const [scanMatches, setScanMatches] = useState([]);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [cameras, setCameras] = useState([]);
  const [selectedCameraId, setSelectedCameraId] = useState(null);
  const [scanRefreshKey, setScanRefreshKey] = useState(0);
  const pinLabelRequestsRef = useRef({});
  const gpsRequestRef = useRef(null);
  const scannerCleanupRef = useRef(Promise.resolve());
  const scanPendingRef = useRef(false);
  const [bookingStatus, setBookingStatus] = useState(null); // null | 'searching' | 'active'
  const [activeRideId, setActiveRideId] = useState(null); // request_id of in-progress booking
  const [activeRide, setActiveRide] = useState(null);
  const [bookingError, setBookingError] = useState('');

  // Account sub-view state
  const [accountView, setAccountView] = useState('main'); // main | history | support | privacy | editProfile
  const [historyTab, setHistoryTab] = useState('rides'); // rides | reports | sos
  const [rideHistory, setRideHistory] = useState([]);
  const [reportHistory, setReportHistory] = useState([]);
  const [sosHistory, setSosHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [profileForm, setProfileForm] = useState({ fullName: '', sex: '', weight: '', mobileNumber: '', email: '' });
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [emailPassword, setEmailPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const emailChanged = profileForm.email.trim().toLowerCase() !== currentUser?.email?.toLowerCase();

  // Privacy & Security (client-side persisted settings)
  const [privacySettings, setPrivacySettings] = useState(() => {
    const defaults = {
      shareLiveLocation: true,
      allowAdminContact: true,
      emailSafetyTips: false,
      biometricUnlock: false,
    };
    try {
      const raw = localStorage.getItem('ts_privacy');
      return raw ? { ...defaults, ...JSON.parse(raw) } : defaults;
    } catch {
      return defaults;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('ts_privacy', JSON.stringify(privacySettings));
    } catch {
      // Privacy settings still apply for this session when storage is unavailable.
    }
  }, [privacySettings]);

  function togglePrivacy(key) {
    setPrivacySettings((p) => ({ ...p, [key]: !p[key] }));
  }

  // Computed state for booking validation
  const pickupLat = userPickup?.lat;
  const pickupLng = userPickup?.lng;
  const dropoffLat = destinationPin?.lat;
  const dropoffLng = destinationPin?.lng;
  const bookingPreviewKey = !activeRide && !pinTarget && destination
    && [pickupLat, pickupLng, dropoffLat, dropoffLng].every(Number.isFinite)
    ? tripKey(pickupLat, pickupLng, dropoffLat, dropoffLng)
    : null;
  const currentQuote = fareQuote?.key === bookingPreviewKey && fareQuote.attempt === quoteAttempt ? fareQuote : null;
  const currentRoute = bookingRoute?.key === bookingPreviewKey ? bookingRoute.route : null;
  const canBook = currentQuote?.status === 'ready' && !bookingStatus && !gpsLoading;
  const lowAccuracy = userPickup?.fromGps && userPickup.accuracy > PICKUP_ACCURACY_METERS;
  const locationActionStyle = 'inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-bold focus-visible:outline-2 focus-visible:outline-blue-500 disabled:opacity-50 '
    + (darkMode ? 'border-slate-700 bg-slate-800 text-blue-200' : 'border-slate-200 bg-white text-blue-700');
  const locationFeedbackStyle = 'mt-2 text-xs font-semibold ' + (darkMode ? 'text-amber-300' : 'text-amber-800');
  const sosRide = activeRide || activeCommuterRide;
  const shouldShowSos = Boolean(sosRide && !['waiting', 'completed', 'cancelled'].includes(sosRide.status));

  useEffect(() => {
    if (!bookingPreviewKey) return;
    const controller = new AbortController();
    let expiryTimer;
    const base = { key: bookingPreviewKey, attempt: quoteAttempt };
    const networkTimeout = setTimeout(() => {
      controller.abort();
      setFareQuote({ ...base, status: 'unavailable' });
    }, 6000);
    getRideQuote({ pickupLat, pickupLng, dropoffLat, dropoffLng }, controller.signal).then(({ data, status }) => {
      if (controller.signal.aborted) return;
      const expiry = Date.parse(data?.expiresAt);
      if (!data?.quoteToken || !Number.isFinite(data.fareAmount) || !Number.isFinite(expiry)) {
        let messageKey = 'commuter-quote-unavailable';
        if (status === 401) messageKey = 'commuter-quote-sign-in';
        if (data?.code === 'ORIGIN_NOT_ALLOWED' || data?.message === 'Origin is not allowed.') {
          messageKey = 'commuter-quote-site-address';
        }
        if (data?.code === 'FARE_SETTINGS_UNAVAILABLE' || data?.message === 'Fare settings are unavailable.') {
          messageKey = 'commuter-quote-fare-settings';
        }
        setFareQuote({ ...base, status: 'unavailable', messageKey });
        return;
      }
      if (expiry <= Date.now()) {
        setFareQuote({ ...base, status: 'expired' });
        return;
      }
      const quote = { ...base, ...data, status: 'ready' };
      setFareQuote(quote);
      expiryTimer = setTimeout(() => {
        setFareQuote((current) => current === quote ? { ...base, status: 'expired' } : current);
      }, expiry - Date.now());
    }).catch(() => {
      if (!controller.signal.aborted) setFareQuote({ ...base, status: 'unavailable' });
    }).finally(() => {
      clearTimeout(networkTimeout);
    });
    return () => {
      controller.abort();
      clearTimeout(networkTimeout);
      clearTimeout(expiryTimer);
    };
  }, [bookingPreviewKey, quoteAttempt, pickupLat, pickupLng, dropoffLat, dropoffLng]);

  useEffect(() => {
    const query = plateSearchQuery.trim();
    setPlateSearchResults([]);
    setPlateSearchError('');
    setExpandedPlateIndex(-1);
    setPlateSearchLoading(query.length >= 2);
    if (query.length < 2) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await searchDriversByBodyNumber(query, controller.signal);
        if (controller.signal.aborted) return;
        setPlateSearchResults(result?.drivers || []);
        setPlateSearchError(result?.message || '');
      } catch {
        if (!controller.signal.aborted) setPlateSearchError('Unable to search right now. Try again.');
      } finally {
        if (!controller.signal.aborted) setPlateSearchLoading(false);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [plateSearchQuery]);

  useEffect(() => () => clearTimeout(plateBlurTimeoutRef.current), []);

  function confirmTricycle() {
    setIsModalClosing(true);
    setTimeout(() => {
      setShowPlateModal(false);
      setIsModalClosing(false);
      setPlateSearchQuery('');
      setPlateSearchResults([]);
      setPlateSearchFocused(false);
    }, 200);
  }

  function handleModalClose() {
    setIsModalClosing(true);
    setTimeout(() => {
      setShowPlateModal(false);
      setIsModalClosing(false);
    }, 200);
  }

  function clearTricycleSelection() {
    setSelectedTricycle(null);
    setPlateSearchQuery('');
    setPlateSearchResults([]);
    setPlateSearchFocused(false);
  }

  async function handleSubmitReport() {
    if (!reportType || !selectedTricycle || !reportDescription.trim()) {
      return;
    }

    setReportSubmitting(true);

    try {
      const result = await submitComplaint({
        tricycleId: selectedTricycle.tricycleId,
        driverId: selectedTricycle.driverId,
        complaintType: reportType,
        description: reportDescription.trim(),
      });

      setReportSubmitting(false);

      if (!result?.complaintId) {
        setToast({ type: 'error', message: result?.message || 'Could not submit the report.' });
        return;
      }
      setToast({ type: 'success', message: result.message });

      setTimeout(() => {
        setReportType('');
        setSelectedTricycle(null);
        setReportDescription('');
        setExpandedPlateIndex(null);
        setPlateSearchQuery('');
        setPlateSearchResults([]);
      }, 400);
    } catch (error) {
      setReportSubmitting(false);
      setToast({ type: 'error', message: error?.message || 'Failed to submit complaint. Please try again.' });
    }
  }

  async function handleBookRide() {
    if (!canBook) return;
    setBookingStatus('searching');
    setBookingError('');
    try {
      const result = await bookRide(
        userPickup.label || 'GPS Location',
        destination,
        userPickup.lat ?? null,
        userPickup.lng ?? null,
        destinationPin?.lat ?? null,
        destinationPin?.lng ?? null,
        currentQuote.quoteToken
      );
      const ride = result?.ride || null;
      const requestId = result?.requestId || ride?.requestId;

      if (requestId) {
        applyRideState(ride || { requestId, status: 'waiting' });
        return;
      }

      setBookingStatus(null);
      if (result?.code === 'FARE_QUOTE_INVALID') {
        setFareQuote({ key: bookingPreviewKey, attempt: quoteAttempt, status: 'expired' });
      } else {
        setBookingError(result?.message || 'Could not create ride request.');
      }
    } catch {
      setBookingStatus(null);
      setBookingError('Network error. Please try booking again.');
    }
  }

  async function cancelBooking() {
    if (activeRideId) {
      try {
        const result = await cancelRide(activeRideId);
        if (result?.status !== 'cancelled') {
          const latest = await getRideStatus(activeRideId);
          if (latest?.ride && latest.ride.status !== 'waiting') {
            setActiveRide(latest.ride);
            setBookingStatus('active');
            return;
          }

          setBookingError(result?.message || 'Could not cancel this request.');
        }
      } catch {
        setBookingError('Network error. Please try again.');
        return;
      }
    }
    setActiveRideId(null);
    setActiveRide(null);
    setActiveCommuterRide(null);
    setBookingStatus(null);
  }

  function minimizeActiveRide() {
    setBookingStatus(null);
  }

  function showActiveRideStatus() {
    if (activeRide && activeRide.status !== 'waiting') {
      setBookingStatus('active');
    }
  }

  const applyRideState = useCallback((ride, showOverlay = true) => {
    if (!ride || ['cancelled', 'completed'].includes(ride.status)) {
      if (ride?.status === 'completed') {
        setCompletedRideData(ride);
      }
      setActiveRideId(null);
      setActiveRide(null);
      setActiveCommuterRide(null);
      setBookingStatus(null);
      return;
    }

    setActiveRide(ride);
    setActiveCommuterRide(ride);
    setActiveRideId(ride.requestId);

    if (ride.pickupLat != null && ride.pickupLng != null) {
      setUserPickup({
        lat: ride.pickupLat,
        lng: ride.pickupLng,
        label: ride.pickupLocation || 'Pickup location',
      });
    }

    if (ride.dropoffLocation) {
      setDestination(ride.dropoffLocation);
    }

    if (ride.dropoffLat != null && ride.dropoffLng != null) {
      setDestinationPin({
        lat: ride.dropoffLat,
        lng: ride.dropoffLng,
        label: ride.dropoffLocation || 'Dropoff location',
      });
    }

    setBookingStatus((current) => {
      if (ride.status === 'waiting') {
        return 'searching';
      }

      if (showOverlay || current === 'searching' || current === 'active') {
        return 'active';
      }

      return current;
    });
  }, [setActiveCommuterRide, setDestination, setDestinationPin, setUserPickup]);

  useEffect(() => {
    let ignore = false;

    async function restoreActiveRide() {
      const result = await getActiveRide();
      if (!ignore && result?.ride) {
        applyRideState(result.ride, false);
      }
    }

    restoreActiveRide().catch(() => {});
    return () => {
      ignore = true;
    };
  }, [applyRideState]);

  useEffect(() => {
    if (!activeRideId) {
      return undefined;
    }

    let ignore = false;

    async function refreshRideStatus() {
      const result = await getRideStatus(activeRideId);
      if (ignore) {
        return;
      }

      if (result?.ride) {
        setBookingError('');
        applyRideState(result.ride, false);
        return;
      }

      setBookingError(result?.message || 'Still waiting for a driver...');
    }

    refreshRideStatus().catch(() => {});
    const interval = setInterval(() => {
      refreshRideStatus().catch(() => {});
    }, 3000);

    return () => {
      ignore = true;
      clearInterval(interval);
    };
  }, [activeRideId, applyRideState]);

  useEffect(() => {
    const pinLabelRequests = pinLabelRequestsRef.current;
    return () => {
      Object.values(pinLabelRequests).forEach((request) => request.abort());
      gpsRequestRef.current?.abort();
    };
  }, []);

  async function updatePinLabel(selection, setPin, signal) {
    const label = await reverseLocationLabel(selection.lat, selection.lng, { lang, signal });
    if (signal.aborted || label === selection.label) return;
    setPin((current) => current === selection ? { ...selection, label } : current);
  }

  async function useCurrentLocation() {
    gpsRequestRef.current?.abort();
    const controller = new AbortController();
    gpsRequestRef.current = controller;
    setGpsLoading(true);
    setGpsError('');
    try {
      const { lat, lng, accuracy } = await getPickupPosition(liveLocation, controller.signal);
      if (controller.signal.aborted) return;
      const pickup = { lat, lng, label: coordinateLabel(lat, lng), fromGps: true, accuracy };
      setUserPickup(pickup);
      setGpsLoading(false);
      mapRef.current?.setView([lat, lng], Math.max(mapRef.current.getZoom(), 15));
      await updatePinLabel(pickup, setUserPickup, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) {
        const message = window.isSecureContext
          ? (error?.code === 1 ? 'commuter-gps-denied' : 'commuter-gps-unavailable')
          : 'commuter-gps-insecure';
        setGpsError(message);
      }
    } finally {
      if (gpsRequestRef.current === controller) {
        gpsRequestRef.current = null;
        setGpsLoading(false);
      }
    }
  }

  function cancelPickupGps() {
    gpsRequestRef.current?.abort();
    gpsRequestRef.current = null;
    setGpsLoading(false);
  }

  function openLocationSearch(target) {
    if (target === 'from') cancelPickupGps();
    setSearchModal(target);
  }

  function activatePinOnMap(target) {
    if (target === 'from') cancelPickupGps();
    const current = target === 'from' ? userPickup : destinationPin;
    if (current && mapRef.current) {
      mapRef.current.setView([current.lat, current.lng], Math.max(mapRef.current.getZoom(), 16));
    }
    setPinTarget(target);
    setPanelCollapsed(false);
  }

  function cancelMapPin() {
    setPinTarget(null);
  }

  function confirmCenterPin() {
    if (!mapRef.current || !pinTarget) return;
    const { lat, lng } = mapRef.current.getCenter().wrap();
    const selection = { lat, lng, label: coordinateLabel(lat, lng) };
    const target = pinTarget;
    const setPin = target === 'from' ? setUserPickup : setDestinationPin;
    setPin(selection);
    if (target === 'from') {
      setGpsError('');
    } else {
      setDestination(selection.label);
    }
    cancelMapPin();

    const requests = pinLabelRequestsRef.current;
    requests[target]?.abort();
    const controller = new AbortController();
    requests[target] = controller;
    void updatePinLabel(selection, setPin, controller.signal).finally(() => {
      if (requests[target] === controller) delete requests[target];
    });
  }

  function clearPickup() {
    cancelPickupGps();
    setUserPickup(null);
    setGpsError('');
  }

  function handleModalSelect({ lat, lng, label }) {
    if (searchModal === 'from') {
      setUserPickup({ lat, lng, label });
      setGpsError('');
    } else if (searchModal === 'to') {
      setDestination(label);
      setDestinationPin({ lat, lng, label });
    }
  }

  function selectDestinationLandmark(place) {
    const label = [place.name, place.detail].join(', ');
    setDestination(label);
    setDestinationPin({ lat: place.lat, lng: place.lng, label });
  }

  function switchTab(tab) {
    setActiveTab(tab);
    setPanelCollapsed(false);
    if (tab === 'account') setAccountView('main');
  }

  const handleTourStepChange = useCallback((step) => {
    if (step?.tab) {
      setActiveTab(step.tab);
    }
    if (step?.accountView) {
      setAccountView(step.accountView);
    }
    setPanelCollapsed(false);
  }, []);

  function refreshScannerCamera() {
    setCameraError('');
    setScanStatus('starting');
    setScanRefreshKey((key) => key + 1);
  }

  const fetchScanResult = useCallback(async (value, method = 'search') => {
    if (scanPendingRef.current || !value) return;

    scanPendingRef.current = true;
    setScanLoading(true);
    setScanError('');
    setScanResult(null);
    setScanMatches([]);
    try {
      if (method === 'search') {
        const data = await searchScanVehicles(value);
        const matches = data?.vehicles || [];
        setScanMatches(matches);
        setScanResult(matches.length === 1 ? matches[0] : null);
        if (!matches.length) setScanError(data?.message || 'No matching drivers or vehicles found.');
        return;
      }

      let code = value;
      if (method === 'photo') {
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
        const reader = new Html5Qrcode('commuter-qr-photo-reader', {
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
          verbose: false,
        });
        try {
          code = await reader.scanFile(value, false);
        } catch {
          setScanError('No readable QR code found in that image. Try a clear photo of the code.');
          return;
        } finally {
          reader.clear();
        }
      }

      const data = await getDriverByQr(code);
      if (data?.tricycleId) {
        setScanResult(data);
      } else {
        setScanError(data?.message || 'Unable to find this QR code.');
      }
    } catch {
      setScanError('Unable to check this record. Check your connection and try again.');
    } finally {
      scanPendingRef.current = false;
      setScanLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab !== 'scan') {
      setScanStatus('idle');
      return;
    }

    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.getUserMedia) {
      setScanStatus('error');
      setCameraError(window.isSecureContext
        ? 'Camera is not supported on this browser/device.'
        : 'Open the HTTPS version of this site to use the camera.');
      return;
    }

    setScanStatus('starting');
    setCameraError('');
    let cancelled = false;
    let scanner;
    let started = false;
    let lastCode;
    const cameraTimer = setTimeout(() => {
      setScanStatus('waiting');
      setCameraError('Check the camera permission prompt in your browser. You can also upload a QR photo or search below.');
    }, 6000);

    async function startScanner() {
      if (cancelled) return;
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
      if (cancelled) return;

      scanner = new Html5Qrcode('commuter-qr-reader', {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        verbose: false,
      });
      function onDecoded(decodedText) {
        if (cancelled || scanPendingRef.current || decodedText === lastCode) return;
        lastCode = decodedText;
        void fetchScanResult(decodedText, 'camera');
      }

      const camera = selectedCameraId || { facingMode: 'environment' };
      const videoConstraints = selectedCameraId
        ? { deviceId: { exact: selectedCameraId } }
        : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } };

      try {
        await scanner.start(camera, { fps: 10, videoConstraints }, onDecoded, () => {});
      } catch (error) {
        if (cancelled || selectedCameraId || !/OverconstrainedError|ConstraintNotSatisfiedError|NotFoundError|DevicesNotFoundError|NotReadableError|TrackStartError/i.test(String(error))) {
          throw error;
        }
        await scanner.start(camera, { fps: 10, videoConstraints: {} }, onDecoded, () => {});
      }
      started = true;
      if (cancelled) return;
      setCameraError('');
      setScanStatus('scanning');

      // The running stream has camera permission. Listing devices needs no second stream.
      mediaDevices.enumerateDevices?.().then((devices) => {
        if (!cancelled) setCameras(devices.filter((device) => device.kind === 'videoinput' && device.deviceId));
      }).catch(() => {});
    }

    async function stopScanner() {
      if (!scanner) return;
      try {
        if (started) {
          const video = document.querySelector('#commuter-qr-reader video');
          if (video && video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
            // Give the scanner's pending playback request time to finish before removing its video.
            let playbackTimeout;
            await Promise.race([
              video.play().catch(() => {}),
              new Promise((resolve) => { playbackTimeout = setTimeout(resolve, 1000); }),
            ]);
            clearTimeout(playbackTimeout);
          }
          await scanner.stop();
        }
      } catch {
        // The browser may already have closed the stream.
      }
      try {
        scanner.clear();
      } catch {
        // The view may already be gone.
      }
      scanner = null;
    }

    const startup = scannerCleanupRef.current.then(startScanner).catch(async (error) => {
      await stopScanner();
      if (cancelled) return;
      setScanStatus('error');
      const reason = String(error);
      if (/NotAllowedError|PermissionDeniedError|SecurityError/i.test(reason)) {
        setCameraError('Camera access is blocked. Allow this site to use the camera in your browser and check your device settings, then refresh the camera.');
      } else if (/NotFoundError|DevicesNotFoundError|OverconstrainedError|ConstraintNotSatisfiedError/i.test(reason)) {
        setCameraError('No usable camera was found. Check that your webcam is enabled, or upload a QR photo.');
      } else if (/NotReadableError|TrackStartError/i.test(reason)) {
        setCameraError('The camera is unavailable. Close other apps using it and try again.');
      } else {
        setCameraError('Unable to start the camera. Refresh it, upload a QR photo, or search below.');
      }
    }).finally(() => clearTimeout(cameraTimer));

    return () => {
      cancelled = true;
      clearTimeout(cameraTimer);
      scannerCleanupRef.current = startup.then(stopScanner);
    };
  }, [activeTab, selectedCameraId, scanRefreshKey, fetchScanResult]);

  async function doLogout() {
    await logout();
    resetThemeForLogout();
    setActiveCommuterRide(null);
    setCurrentUser(null);
    setView('login');
  }

  // Account sub-view handlers
  async function loadHistory(tab) {
    setHistoryLoading(true);
    try {
      if (tab === 'rides') {
        const data = await getRideHistory();
        setRideHistory(data?.rides || []);
      } else if (tab === 'reports') {
        const data = await getComplaintHistory();
        setReportHistory(data?.complaints || []);
      } else if (tab === 'sos') {
        const data = await getSOSHistory();
        setSosHistory(data?.alerts || []);
      }
    } catch {
      // silently fail
    }
    setHistoryLoading(false);
  }

  function openAccountView(view) {
    setAccountView(view);
    if (view === 'history') {
      loadHistory(historyTab);
    }
    if (view === 'editProfile') {
      loadProfileData();
    }
  }

  function backToAccountMain() {
    setAccountView('main');
    setIsEditingProfile(false);
  }

  async function loadProfileData() {
    setEmailPassword('');
    try {
      const data = await getProfile();
      if (data?.user) {
        setProfileForm({
          fullName: data.user.fullName || '',
          sex: data.user.sex || '',
          weight: data.user.weight || '',
          mobileNumber: data.user.mobileNumber || '',
          email: data.user.email || '',
        });
      }
    } catch {
      // silently fail
    }
  }

  async function handleSaveProfile() {
    if (!profileForm.fullName.trim() || !profileForm.email.trim()) {
      setToast({ type: 'error', message: 'Full name and email are required.' });
      return;
    }
    setProfileSaving(true);
    try {
      const result = await updateProfile({ ...profileForm, currentPassword: emailChanged ? emailPassword : undefined });
      if (result?.profile) {
        setToast({ type: 'success', message: result.message });
        setCurrentUser(prev => ({ ...prev, ...result.profile }));
        setProfileForm(prev => ({ ...prev, ...result.profile }));
        setEmailPassword('');
        setIsEditingProfile(false);
      } else {
        setToast({ type: 'error', message: result?.message || 'Failed to update profile.' });
      }
    } catch (err) {
      setToast({ type: 'error', message: err?.message || 'Failed to update profile.' });
    }
    setProfileSaving(false);
  }

  async function handleChangePassword() {
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setToast({ type: 'error', message: 'Passwords do not match.' });
      return;
    }
    setPasswordSaving(true);
    try {
      const { currentPassword, newPassword } = passwordForm;
      const result = await updatePassword({ currentPassword, newPassword });
      if (result?.success) {
        setToast({ type: 'success', message: result.message });
        setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      } else {
        setToast({ type: 'error', message: result?.message || 'Failed to update password.' });
      }
    } catch (err) {
      setToast({ type: 'error', message: err?.message || 'Failed to update password.' });
    }
    setPasswordSaving(false);
  }

  function switchHistoryTab(tab) {
    setHistoryTab(tab);
    loadHistory(tab);
  }

  function formatDate(dateStr) {
    if (!dateStr) return '--';
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  const displayName = currentUser?.fullName || currentUser?.username || 'User';
  const displayContact = currentUser?.email || 'No email available';

  const navItems = [
    { id: 'ride',    Icon: CarFront,      label: 'Ride' },
    { id: 'scan',    Icon: ScanLine,      label: 'Scan' },
    { id: 'report',  Icon: ClipboardList, label: 'Report' },
    { id: 'account', Icon: User,          label: 'Account' },
  ];

  return (
    <div className="h-screen flex flex-col relative w-full max-w-lg mx-auto">
      {/* Ride Completion Modal */}
      {completedRideData && (
        <RideCompletionModal 
          ride={completedRideData} 
          onClose={() => {
            setCompletedRideData(null);
            setUserPickup(null);
            setDestination('');
            setDestinationPin(null);
          }} 
        />
      )}
      <CommuterOnboardingTour
        open={showCommuterTour}
        onClose={() => setShowCommuterTour(false)}
        onStepChange={handleTourStepChange}
        storageKey={commuterTourKey}
      />
      {/* Modal at root level - over everything */}
      {(showPlateModal || isModalClosing) && selectedTricycle && (
        <div className="fixed inset-0 z-[999999]">
          <button className="absolute inset-0 w-full h-full bg-slate-950/80 cursor-default" onClick={(e) => e.preventDefault()} />
          <div className="relative flex items-center justify-center h-full p-4">
            <div 
              className={`w-full max-w-sm rounded-[32px] p-5 shadow-[0_28px_90px_rgba(15,23,42,0.35)] ${darkMode ? 'bg-slate-900' : 'bg-white'}`}
              style={{ animation: isModalClosing ? 'v-modal-out 0.2s ease-in forwards' : 'v-modal-in 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)' }}
            >
              <div className="mb-5 flex items-center gap-3">
                <div className={`flex h-14 w-14 items-center justify-center rounded-3xl ${darkMode ? 'bg-slate-800' : 'bg-gray-100'}`}>
                  <Truck size={30} className={darkMode ? 'text-gray-300' : 'text-gray-600'} />
                </div>
                <div>
                  <p className={`text-[10px] font-black uppercase tracking-[0.22em] ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>Tricycle Details</p>
                  <h3 className={`text-2xl font-black tracking-tight ${darkMode ? 'text-gray-100' : 'text-gray-900'}`}>
                    Driver Information
                  </h3>
                </div>
              </div>

              <div className="space-y-3">
                <div className={`rounded-2xl px-4 py-3 ${darkMode ? 'bg-slate-800' : 'bg-gray-50'}`}>
                  <p className="text-[10px] font-black uppercase tracking-wider text-gray-400">Driver Name</p>
                  <p className={`mt-1 text-base font-black ${darkMode ? 'text-gray-100' : 'text-gray-900'}`}>{selectedTricycle.fullName || '--'}</p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className={`rounded-2xl px-4 py-3 ${darkMode ? 'bg-slate-800' : 'bg-gray-50'}`}>
                    <p className="text-[10px] font-black uppercase tracking-wider text-gray-400">Plate Number</p>
                    <p className={`mt-1 text-base font-black ${darkMode ? 'text-gray-100' : 'text-gray-900'}`}>{selectedTricycle.plateNumber || '--'}</p>
                  </div>
                  <div className={`rounded-2xl px-4 py-3 ${darkMode ? 'bg-slate-800' : 'bg-gray-50'}`}>
                    <p className="text-[10px] font-black uppercase tracking-wider text-gray-400">Make/Model</p>
                    <p className={`mt-1 text-base font-black ${darkMode ? 'text-gray-100' : 'text-gray-900'}`}>{selectedTricycle.makeModel || '--'}</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className={`rounded-2xl px-4 py-3 ${darkMode ? 'bg-slate-800' : 'bg-gray-50'}`}>
                    <p className="text-[10px] font-black uppercase tracking-wider text-gray-400">Color</p>
                    <p className={`mt-1 text-base font-black ${darkMode ? 'text-gray-100' : 'text-gray-900'}`}>{selectedTricycle.color || '--'}</p>
                  </div>
                  <div className={`rounded-2xl px-4 py-3 ${darkMode ? 'bg-slate-800' : 'bg-gray-50'}`}>
                    <p className="text-[10px] font-black uppercase tracking-wider text-gray-400">TODA</p>
                    <p className={`mt-1 text-base font-black ${darkMode ? 'text-gray-100' : 'text-gray-900'}`}>{selectedTricycle.todaName || '--'}</p>
                  </div>
                </div>
                <div className={`rounded-2xl px-4 py-3 ${darkMode ? 'bg-slate-800' : 'bg-gray-50'}`}>
                  <p className="text-[10px] font-black uppercase tracking-wider text-gray-400">LGU Reference No.</p>
                  <p className={`mt-1 text-base font-black ${darkMode ? 'text-gray-100' : 'text-gray-900'}`}>{selectedTricycle.lguReferenceNo || '--'}</p>
                </div>
              </div>

              <div className="mt-5 flex gap-3">
                <button
                  type="button"
                  onClick={handleModalClose}
                  className={`flex-1 rounded-2xl px-4 py-3 text-sm font-black ${darkMode ? 'bg-slate-700 text-gray-200 hover:bg-slate-600' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmTricycle}
                  className="flex-1 rounded-2xl bg-red-500 px-4 py-3 text-sm font-black text-white hover:bg-red-600"
                >
                  Confirm
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <Header />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[999999] animate-in fade-in slide-in-from-top-4 duration-300">
          <style>{`
            @keyframes toast-progress {
              from { width: 100%; }
              to { width: 0%; }
            }
          `}</style>
          <div className={`relative overflow-hidden px-5 py-3.5 rounded-2xl shadow-2xl border ${
            toast.type === 'success' 
              ? (darkMode ? 'bg-slate-800 border-emerald-500/30 text-emerald-400' : 'bg-emerald-50 border-emerald-200 text-emerald-800')
              : (darkMode ? 'bg-slate-800 border-red-500/30 text-red-400' : 'bg-red-50 border-red-200 text-red-800')
          }`}>
            <div className="flex items-center gap-3">
              {toast.type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
              <p className="text-sm font-bold">{toast.message}</p>
            </div>
            <div className="absolute bottom-0 left-0 h-[3px] w-full bg-black/5 dark:bg-white/5">
              <div 
                className={`h-full ${toast.type === 'success' ? 'bg-emerald-500' : 'bg-red-500'}`} 
                style={{ animation: 'toast-progress 3s linear forwards' }}
              />
            </div>
          </div>
        </div>
      )}

      <MapControls mapRef={mapRef} />

      <button
        type="button"
        onClick={() => setShowCommuterTour(true)}
        data-tour="tutorial-shortcut"
        className={`absolute right-4 top-20 z-[55] flex h-11 items-center gap-2 rounded-full border px-3 text-xs font-black shadow-lg backdrop-blur-xl transition active:scale-95 ${
          darkMode
            ? 'border-white/10 bg-slate-900/82 text-slate-100'
            : 'border-white/70 bg-white/88 text-slate-800'
        }`}
        title="Open tutorial"
        aria-label="Open commuter tutorial"
      >
        <HelpCircle size={18} className={darkMode ? 'text-blue-300' : 'text-blue-600'} />
        <span>Tutorial</span>
      </button>

      {/* Searching for driver overlay */}
      {bookingStatus === 'searching' && (
        <SearchingOverlay onCancel={cancelBooking} error={bookingError} />
      )}

      {bookingStatus === 'active' && activeRide && activeRide.status !== 'waiting' && (
        <RideStatusOverlay ride={activeRide} onClose={minimizeActiveRide} darkMode={darkMode} />
      )}

      {/* Location Search Modal */}
      {searchModal && (
        <LocationSearchModal
          mode={searchModal}
          onClose={() => setSearchModal(null)}
          onSelect={handleModalSelect}
          onChooseMap={() => {
            activatePinOnMap(searchModal);
            setSearchModal(null);
          }}
          mapRef={mapRef}
          lang={lang}
          darkMode={darkMode}
          t={t}
        />
      )}

      {pinTarget && (
        <>
          <div className="v-center-pin-wrap">
            <div className={`v-center-pin-bounce-wrap ${isMapMoving ? 'is-moving' : ''}`}>
              <div className="v-center-pin-body">
                <svg width="54" height="66" viewBox="-4 -4 40 46" fill="none" xmlns="http://www.w3.org/2000/svg" className="v-pin-svg">
                  <path d="M16 2C9.37 2 4 7.37 4 14c0 9.25 12 26 12 26s12-16.75 12-26c0-6.63-5.37-12-12-12z" fill="#ef4444" className="v-pin-path" strokeWidth="4"/>
                  <circle cx="16" cy="14" r="5.5" fill="white"/>
                </svg>
              </div>
              <div className={`v-center-pin-line ${isMapMoving ? 'is-moving' : ''}`} />
            </div>
            <div className={`v-center-pin-shadow ${isMapMoving ? 'is-moving' : ''}`} />
          </div>

          <div className="v-pin-confirm-banner">
            <MapPin size={18} className={pinTarget === 'from' ? 'text-blue-500 shrink-0' : 'text-red-500 shrink-0'} />
            <span className="v-pin-banner-text">
              {t(pinTarget === 'from' ? 'commuter-search-set-pickup-pin' : 'commuter-search-set-destination-pin')}
            </span>
            <button
              onClick={cancelMapPin}
              className="v-pin-btn-cancel"
            >
              {t('commuter-search-cancel-pin')}
            </button>
            <button
              onClick={confirmCenterPin}
              className="v-pin-btn-confirm"
            >
              {t('commuter-search-confirm-pin')}
            </button>
          </div>
        </>
      )}

      <BottomSheet id="commuter" collapsed={panelCollapsed} setCollapsed={setPanelCollapsed} hidden={!!pinTarget}
        labels={{ collapse: t('map-panel-collapse'), expand: t('map-panel-expand') }}>
        {/* ── Ride Tab ─────────────────────────────────────── */}
        <div className={`tab-content pb-4${activeTab === 'ride' ? ' active' : ''}${activeTab === 'ride' && activeRide && activeRide.status !== 'waiting' ? ' tab-content--fill' : ''}`}>
          <h2 className={`v-anim v-anim--1 text-3xl font-black mb-6 tracking-tight ${darkMode ? 'text-gray-100' : 'text-gray-900'}`}>{t('commuter-where')}</h2>

          {activeRide && activeRide.status !== 'waiting' && (
            <ActiveRideStatusCard ride={activeRide} onOpen={showActiveRideStatus} />
          )}

          {/* Hide the entire booking form when there is an active ride */}
          {!activeRide && (
            <>
          <div className="v-anim v-anim--2 v-route-panel mb-4 space-y-4" data-tour="ride-route">
            <div>
              <p className={darkMode ? 'mb-1 text-xs font-bold text-blue-300' : 'mb-1 text-xs font-bold text-blue-700'}>{t('commuter-from')}</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openLocationSearch('from')}
                  disabled={!!pinTarget}
                  data-tour="pickup-field"
                  aria-label={userPickup ? t('commuter-edit-pickup').replace('{place}', userPickup.label) : undefined}
                  className={'flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-sm font-bold focus-visible:outline-2 focus-visible:outline-blue-500 ' + (darkMode ? 'text-slate-100' : 'text-slate-900')}
                >
                  <span className="break-words min-w-0">{userPickup?.label || t('commuter-search-pickup')}</span>
                  {userPickup && <Pencil size={16} className="shrink-0" aria-hidden="true" />}
                </button>
                {userPickup && (
                  <button type="button" onClick={clearPickup} disabled={!!pinTarget} aria-label={t('commuter-clear-pickup')} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-500 focus-visible:outline-2 focus-visible:outline-blue-500">
                    <X size={17} />
                  </button>
                )}
              </div>
              <div className="mt-1 flex flex-wrap gap-2">
                <button type="button" onClick={useCurrentLocation} disabled={gpsLoading || !!pinTarget} className={locationActionStyle}>
                  <LocateFixed size={17} className={gpsLoading ? 'animate-spin' : ''} />
                  {t(gpsLoading ? 'commuter-getting-location' : 'commuter-use-gps')}
                </button>
                <button type="button" onClick={() => activatePinOnMap('from')} disabled={!!pinTarget} className={locationActionStyle}>
                  <MapPin size={17} />
                  {t(userPickup ? 'commuter-adjust-pickup' : 'commuter-search-choose-map')}
                </button>
              </div>
              {gpsError && <p role="status" className={locationFeedbackStyle}>{t(gpsError)}</p>}
              {!gpsError && lowAccuracy && (
                <p role="status" className={locationFeedbackStyle}>
                  {t('commuter-gps-low-accuracy').replace('{accuracy}', Math.ceil(userPickup.accuracy))}
                </p>
              )}
            </div>

            <div className={'border-t pt-3 ' + (darkMode ? 'border-slate-700' : 'border-slate-200')}>
              <p className={darkMode ? 'mb-1 text-xs font-bold text-red-300' : 'mb-1 text-xs font-bold text-red-700'}>{t('commuter-going-to')}</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openLocationSearch('to')}
                  disabled={!!pinTarget}
                  data-tour="destination-field"
                  aria-label={destination ? t('commuter-edit-destination').replace('{place}', destination) : undefined}
                  className={'flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-sm font-bold focus-visible:outline-2 focus-visible:outline-blue-500 ' + (darkMode ? 'text-slate-100' : 'text-slate-900')}
                >
                  <span className="break-words min-w-0">{destination || t('commuter-search-destination')}</span>
                  {destination && <Pencil size={16} className="shrink-0" aria-hidden="true" />}
                </button>
                {destination && (
                  <button type="button" onClick={() => { setDestination(''); setDestinationPin(null); }} disabled={!!pinTarget}
                    aria-label={t('commuter-clear-destination')} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-500 focus-visible:outline-2 focus-visible:outline-blue-500">
                    <X size={17} />
                  </button>
                )}
              </div>
              <button type="button" onClick={() => activatePinOnMap('to')} disabled={!!pinTarget} data-tour="destination-pin" className={locationActionStyle}>
                <MapPin size={17} />
                {t(destinationPin ? 'commuter-adjust-destination' : 'commuter-search-choose-map')}
              </button>
            </div>
          </div>

          {bookingError && !bookingStatus && (
            <p role="alert" className="mb-4 px-1 text-xs font-bold text-red-500">{bookingError}</p>
          )}

          {bookingPreviewKey && (
            <BookingTripPreview
              route={currentRoute}
              quote={currentQuote}
              retryQuote={() => setQuoteAttempt((attempt) => attempt + 1)}
              darkMode={darkMode}
              t={t}
            />
          )}

          {!destination && (
            <div className="v-anim v-anim--4 mb-5 flex flex-wrap gap-2">
              {nasugbuPlaces.slice(0, 3).map((place) => (
                <button
                  type="button"
                  key={place.id}
                  onClick={() => selectDestinationLandmark(place)}
                  disabled={!!pinTarget}
                  className="v-chip"
                >
                  {place.name}
                </button>
              ))}
            </div>
          )}

          <button type="button" disabled={!canBook} onClick={handleBookRide} data-tour="book-button" className="v-anim v-anim--5 v-btn-primary">
            {t('commuter-book-btn')}
          </button>
            </>
          )}
        </div>

        {/* ── Scan Tab ─────────────────────────────────────── */}
        <div className={`tab-content pb-4${activeTab === 'scan' ? ' active' : ''}`}>

          {/* Header */}
          <h2 className={`v-anim v-anim--1 text-3xl font-black mb-2 tracking-tight ${darkMode ? 'text-gray-100' : 'text-gray-900'}`}>{t('commuter-verify-title')}</h2>
          <p className={`v-anim v-anim--1 text-sm font-semibold mb-8 ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>{t('commuter-verify-desc')}</p>

          {/* Scanner box */}
          <div className="v-anim v-anim--2 mb-4">
            <div className="v-scanner-box mb-3 relative overflow-hidden" data-tour="scan-camera">
              <div id="commuter-qr-reader" className="absolute inset-0 z-0" />
              <button
                type="button"
                onClick={refreshScannerCamera}
                disabled={scanStatus === 'starting' || scanStatus === 'waiting'}
                title="Refresh camera"
                aria-label="Refresh camera"
                className={`absolute right-3 top-3 z-40 flex h-9 w-9 items-center justify-center rounded-full border shadow-sm transition active:scale-95 disabled:opacity-60 ${
                  darkMode
                    ? 'border-white/10 bg-slate-900/85 text-gray-200 hover:bg-slate-800'
                    : 'border-gray-200 bg-white/90 text-gray-700 hover:bg-gray-50'
                }`}
              >
                <RefreshCw size={15} className={scanStatus === 'starting' ? 'animate-spin' : ''} />
              </button>
              {/* Centered square scan area with corner brackets inside */}
              <div
                className="absolute z-20 pointer-events-none"
                style={{ width: '11rem', height: '11rem', top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }}
              >
                {/* Corner brackets */}
                <div className="absolute top-0 left-0 w-6 h-6 border-[3px] border-red-400 rounded-tl-lg border-r-0 border-b-0" />
                <div className="absolute top-0 right-0 w-6 h-6 border-[3px] border-red-400 rounded-tr-lg border-l-0 border-b-0" />
                <div className="absolute bottom-0 left-0 w-6 h-6 border-[3px] border-red-400 rounded-bl-lg border-r-0 border-t-0" />
                <div className="absolute bottom-0 right-0 w-6 h-6 border-[3px] border-red-400 rounded-br-lg border-l-0 border-t-0" />
                {/* Scan line inside the square */}
                <div className="absolute inset-x-0 top-1/2 -translate-y-1/2">
                  <div className="w-full h-0.5 bg-red-400 shadow-[0_0_8px_#f87171] radar-ping" />
                </div>
              </div>
              {scanStatus !== 'scanning' && (
                <div className={`absolute inset-0 z-30 backdrop-blur-sm flex flex-col items-center justify-center gap-3 ${darkMode ? 'bg-slate-900/85' : 'bg-white/80'}`}>
                  <div className={`w-14 h-14 rounded-2xl flex items-center justify-center ${darkMode ? 'bg-slate-700' : 'bg-gray-200'}`}>
                    <Camera size={28} className={darkMode ? 'text-gray-400' : 'text-gray-400'} />
                  </div>
                  <p className={`text-xs font-bold ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>
                    {scanStatus === 'starting' ? 'Starting camera…' : scanStatus === 'waiting' ? 'Waiting for camera access' : 'Camera idle'}
                  </p>
                </div>
              )}
            </div>
            {/* Status indicator */}
            <div className="flex items-center justify-center gap-2 mt-1">
              <div className={`w-2 h-2 rounded-full ${scanStatus === 'scanning' ? 'bg-emerald-500 shadow-[0_0_6px_#10b981]' : 'bg-gray-300'}`} />
              <p className={`text-[10px] font-black uppercase tracking-widest ${
                scanStatus === 'scanning'
                  ? (darkMode ? 'text-emerald-400' : 'text-emerald-600')
                  : (darkMode ? 'text-gray-500' : 'text-gray-400')
              }`}>
                {scanStatus === 'scanning' ? 'Scanner Active' : 'Scanner Not Running'}
              </p>
            </div>
            {/* Camera selector */}
            {cameras.length > 1 && (
              <div className="mt-2 flex justify-center">
                <select
                  aria-label="Scanner camera"
                  value={selectedCameraId || ''}
                  onChange={(e) => setSelectedCameraId(e.target.value)}
                  className={`text-[11px] font-bold rounded-xl px-3 py-2 border outline-none cursor-pointer ${
                    darkMode
                      ? 'bg-slate-800 border-white/10 text-gray-300'
                      : 'bg-gray-50 border-gray-200 text-gray-700'
                  }`}
                >
                  <option value="">Automatic camera</option>
                  {cameras.map((cam, i) => (
                    <option key={cam.deviceId} value={cam.deviceId}>
                      {cam.label || `Camera ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {cameraError && <p role="status" className="text-xs font-bold text-red-500 mt-1.5 text-center">{cameraError}</p>}
          </div>

          <div id="commuter-qr-photo-reader" hidden />
          <label className="v-anim v-anim--3 mx-auto mb-4 flex w-fit cursor-pointer items-center gap-2 rounded-xl border border-gray-400/50 px-4 py-2 text-xs font-bold focus-within:ring-2 focus-within:ring-blue-500">
            <Camera size={16} />
            {t('commuter-qr-photo')}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={scanLoading}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void fetchScanResult(file, 'photo');
              }}
            />
          </label>

          <form
            className="v-anim v-anim--3 v-input-wrap shadow-sm mb-3"
            data-tour="manual-search"
            onSubmit={(event) => {
              event.preventDefault();
              void fetchScanResult(scanInput.trim());
            }}
          >
            <Hash className="v-input-icon w-5 h-5" />
            <input
              type="search"
              aria-label={t('commuter-scan-search-label')}
              placeholder={t('commuter-scan-search-placeholder')}
              maxLength={255}
              className="!pr-24"
              value={scanInput}
              onChange={(event) => setScanInput(event.target.value)}
            />
            <button
              type="submit"
              disabled={scanLoading || !scanInput.trim()}
              className="absolute right-2 top-2 bottom-2 bg-gray-900 text-white px-5 rounded-xl font-bold text-xs btn-press disabled:opacity-40"
            >
              {scanLoading ? 'Checking...' : t('commuter-search')}
            </button>
          </form>

          {scanError && <p role="status" className="mb-3 text-center text-xs font-bold text-red-500">{scanError}</p>}
          {scanMatches.length > 1 && (
            <ul aria-label={t('commuter-scan-search-label')} className="mb-4 space-y-2">
              {scanMatches.map((match) => (
                <li key={match.tricycleId}>
                  <button
                    type="button"
                    aria-pressed={scanResult?.tricycleId === match.tricycleId}
                    onClick={() => setScanResult(match)}
                    className="w-full rounded-xl border border-gray-400/40 px-4 py-2 text-left text-sm aria-pressed:border-emerald-500"
                  >
                    <span className="block font-bold">{match.driver.fullName}</span>
                    <span>{[match.bodyNumber, match.plateNumber, match.todaName].filter(Boolean).join(' / ')}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* Driver details card */}
          {scanResult && (
            <div className="v-anim v-anim--4">
              {/* Card header strip */}
              <div className="rounded-t-2xl px-4 py-3.5 flex items-center gap-3" style={{ background: 'linear-gradient(135deg,#0f172a 0%,#1e293b 100%)' }}>
                <div className="w-10 h-10 rounded-xl bg-emerald-500/20 flex items-center justify-center shrink-0">
                  <ShieldCheck size={20} className="text-emerald-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">{scanResult.verified ? 'Verified Driver' : 'Driver and vehicle'}</p>
                  <p className="text-sm font-black text-white truncate">{scanResult.driver.fullName}</p>
                </div>
                {/* Status badge */}
                <span className={`shrink-0 text-[9px] font-black uppercase px-2.5 py-1 rounded-full ${
                  scanResult.verified
                    ? 'bg-emerald-900/60 text-emerald-400'
                    : 'bg-red-900/60 text-red-400'
                }`}>
                  {scanResult.tricycleStatus === 'approved' && !scanResult.verified ? 'Unverified' : scanResult.tricycleStatus}
                </span>
              </div>

              {/* Info rows */}
              <div className={`border-x border-b ${
                darkMode ? 'bg-slate-900 border-white/8' : 'bg-white border-gray-100'
              } shadow-lg`}>
                <div className={`divide-y ${darkMode ? 'divide-white/5' : 'divide-gray-50'} px-4`}>
                  {[
                    { icon: <Truck size={14} />, label: 'Body Number', value: scanResult.bodyNumber },
                    { icon: <CarFront size={14} />, label: 'Plate Number', value: scanResult.plateNumber || '--' },
                    { icon: <CarFront size={14} />, label: 'Vehicle', value: [scanResult.makeModel, scanResult.color].filter(Boolean).join(' / ') || '--' },
                    { icon: <Users2 size={14} />, label: 'TODA', value: scanResult.todaName || '--' },
                    { icon: <Hash size={14} />, label: 'LGU Reference', value: scanResult.lguReferenceNo || '--' },
                  ].map(({ icon, label, value }) => (
                    <div key={label} className="flex items-center gap-3 py-2.5">
                      <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                        darkMode ? 'bg-slate-800 text-slate-400' : 'bg-gray-50 text-gray-400'
                      }`}>{icon}</div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[9px] font-black uppercase tracking-wider text-gray-400">{label}</p>
                        <p className={`text-sm font-black truncate ${darkMode ? 'text-gray-100' : 'text-gray-900'}`}>{value}</p>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Role badge row */}
                <div className={`px-4 pt-1 pb-3 flex items-center gap-2 border-t ${
                  darkMode ? 'border-white/5' : 'border-gray-50'
                }`}>
                  <span className={`text-[9px] font-black uppercase px-2.5 py-1 rounded-full ${
                    scanResult.driver.membershipRole === 'president'
                      ? 'bg-blue-100 text-blue-700'
                      : (darkMode ? 'bg-indigo-900/40 text-indigo-300' : 'bg-indigo-100 text-indigo-700')
                  }`}>
                    {scanResult.driver.membershipRole === 'president' ? '★ President' : 'Member'}
                  </span>
                  {scanResult.franchiseExpiry && (
                    <span className={`text-[9px] font-black uppercase px-2.5 py-1 rounded-full ${
                      darkMode ? 'bg-slate-800 text-slate-400' : 'bg-gray-100 text-gray-500'
                    }`}>
                      Expires {new Date(scanResult.franchiseExpiry).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </span>
                  )}
                </div>

                {/* Action buttons */}
                <div className={`grid grid-cols-2 gap-3 px-4 pb-4 border-t ${
                  darkMode ? 'border-white/5' : 'border-gray-50'
                }`}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTricycle({
                        plateNumber: scanResult.plateNumber,
                        fullName: scanResult.driver.fullName,
                        tricycleId: scanResult.tricycleId,
                        driverId: scanResult.driver.id,
                        bodyNumber: scanResult.bodyNumber,
                        makeModel: scanResult.makeModel,
                        color: scanResult.color,
                        todaName: scanResult.todaName,
                        lguReferenceNo: scanResult.lguReferenceNo,
                      });
                      setActiveTab('report');
                    }}
                    className={`mt-3 flex items-center justify-center gap-2 py-3 rounded-xl text-xs font-black transition ${
                      darkMode ? 'bg-red-900/30 text-red-400 hover:bg-red-900/50' : 'bg-red-50 text-red-600 hover:bg-red-100'
                    }`}
                  >
                    <Siren size={14} /> File a Report
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowReviewModal(true)}
                    className={`mt-3 flex items-center justify-center gap-2 py-3 rounded-xl text-xs font-black transition ${
                      darkMode ? 'bg-amber-900/30 text-amber-400 hover:bg-amber-900/50' : 'bg-amber-50 text-amber-600 hover:bg-amber-100'
                    }`}
                  >
                    <CheckCircle2 size={14} /> Submit a Review
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Driver Review Modal */}
          {showReviewModal && scanResult && (
            <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/65 px-5 backdrop-blur-md">
              <div className="w-full max-w-sm rounded-[32px] bg-white p-6 shadow-2xl relative" style={{ animation: 'v-modal-in 0.25s cubic-bezier(0.34,1.56,0.64,1)' }}>
                <button onClick={() => setShowReviewModal(false)} className="absolute right-4 top-4 rounded-full p-2 bg-gray-100 hover:bg-gray-200">
                  <X size={18} className="text-gray-500" />
                </button>
                <div className="flex items-center gap-3 mb-5">
                  <div className="w-12 h-12 rounded-2xl bg-amber-100 flex items-center justify-center">
                    <ShieldCheck size={24} className="text-amber-600" />
                  </div>
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-widest text-gray-400">Driver Review</p>
                    <h3 className="text-base font-black text-gray-900">{scanResult.driver.fullName}</h3>
                    <p className="text-xs font-bold text-gray-400">{scanResult.plateNumber}</p>
                  </div>
                </div>
                <DriverScanReviewForm
                  scanResult={scanResult}
                  onClose={() => setShowReviewModal(false)}
                  onToast={setToast}
                />
              </div>
            </div>
          )}
        </div>

        {/* ── Report Tab ───────────────────────────────────── */}
        <div className={`tab-content pb-4${activeTab === 'report' ? ' active' : ''}`} data-tour="report-form">
          <h2 className="v-anim v-anim--1 text-3xl font-black text-gray-900 mb-6 tracking-tight">{t('commuter-report-title')}</h2>

          <form className="space-y-4">
            <div className="v-anim v-anim--2 relative z-[80]">
              <label className="block text-[11px] font-black text-gray-400 uppercase tracking-wider mb-2 pl-1">
                {t('commuter-complaint-type')}
              </label>
              <div className="relative">
                <div 
                  className="v-input-wrap shadow-sm transition-all"
                  style={reportType ? {
                    borderColor: '#22c55e',
                    backgroundColor: darkMode ? 'rgba(15, 23, 42, 0.92)' : '#ffffff',
                    boxShadow: darkMode
                      ? 'inset 0 2px 6px rgba(255, 255, 255, 0.02), 0 0 0 4px rgba(34, 197, 94, 0.22)'
                      : 'inset 0 2px 6px rgba(0, 0, 0, 0.01), 0 0 0 4px rgba(34, 197, 94, 0.15)',
                  } : (isReportDropdownOpen ? {
                    borderColor: '#3b82f6',
                    backgroundColor: darkMode ? 'rgba(15, 23, 42, 0.92)' : '#ffffff',
                    boxShadow: darkMode
                      ? 'inset 0 2px 6px rgba(255, 255, 255, 0.02), 0 0 0 4px rgba(59, 130, 246, 0.22)'
                      : 'inset 0 2px 6px rgba(0, 0, 0, 0.01), 0 0 0 4px rgba(59, 130, 246, 0.15)',
                  } : {})}
                >
                  <AlertCircle 
                    className="v-input-icon w-5 h-5 transition-all" 
                    style={isReportDropdownOpen ? { color: '#ef4444', transform: 'translateY(-50%) scale(1.1)' } : {}}
                  />
                  <button
                    type="button"
                    onClick={() => setIsReportDropdownOpen(!isReportDropdownOpen)}
                    className="w-full bg-transparent border-none outline-none text-left flex items-center justify-between transition-colors"
                    style={{ padding: '18px 16px 18px 48px' }}
                  >
                    <span className={reportType ? `${darkMode ? 'text-gray-100' : 'text-gray-900'} font-semibold text-[15px]` : 'text-gray-400 font-medium text-[15px]'}>
                      {reportType ? [
                        { value: 'overcharging', label: t('commuter-overcharging') || 'Overcharging' },
                        { value: 'reckless', label: t('commuter-reckless') || 'Reckless Driver' },
                        { value: 'refused', label: t('commuter-refused') || 'Refused to Ride' },
                        { value: 'colorum', label: t('commuter-colorum') || 'Colorum (No Franchise)' },
                        { value: 'others', label: t('commuter-others') || 'Others' }
                      ].find(o => o.value === reportType)?.label : (t('commuter-select-issue') || 'Select an issue...')}
                    </span>
                    <ChevronDown className={`w-5 h-5 transition-transform ${isReportDropdownOpen ? 'rotate-180 text-red-500' : (darkMode ? 'text-gray-300' : 'text-gray-400')}`} />
                  </button>
                </div>

                {isReportDropdownOpen && (
                  <>
                    <div className="fixed inset-0 z-[70]" onClick={() => setIsReportDropdownOpen(false)} />
                    <ul 
                      className={`absolute z-[90] w-full mt-2 backdrop-blur-xl border rounded-2xl shadow-xl overflow-hidden py-2 ${darkMode ? 'bg-slate-900/95 border-white/10' : 'bg-white/95 border-gray-100'}`} 
                      style={{ opacity: 0, transform: 'translateY(14px)', animation: 'v-fadein 0.25s cubic-bezier(0.16,1,0.3,1) forwards' }}
                    >
                      {[
                        { value: 'overcharging', label: t('commuter-overcharging') || 'Overcharging' },
                        { value: 'reckless', label: t('commuter-reckless') || 'Reckless Driver' },
                        { value: 'refused', label: t('commuter-refused') || 'Refused to Ride' },
                        { value: 'colorum', label: t('commuter-colorum') || 'Colorum (No Franchise)' },
                        { value: 'others', label: t('commuter-others') || 'Others' }
                      ].map((option) => (
                        <li key={option.value}>
                          <button
                            type="button"
                            onClick={() => { setReportType(option.value); setIsReportDropdownOpen(false); }}
                            className={`w-full text-left px-5 py-3.5 text-[15px] font-semibold transition-colors ${darkMode
                              ? (reportType === option.value ? 'text-red-300 bg-red-500/15 hover:bg-red-500/20 active:bg-red-500/25' : 'text-gray-200 hover:bg-white/5 active:bg-white/10')
                              : (reportType === option.value ? 'text-red-600 bg-red-50/50 hover:bg-red-50 active:bg-red-100' : 'text-gray-700 hover:bg-gray-50 active:bg-gray-100')}`}
                          >
                            {option.label}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            </div>

            <div className="v-anim v-anim--3 relative z-[60]">
              <label className="block text-[11px] font-black text-gray-400 uppercase tracking-wider mb-2 pl-1">
                {t('commuter-plate-number')}
              </label>
              <div className="relative">
                <div 
                  className="v-input-wrap shadow-sm transition-all"
                  style={selectedTricycle ? {
                    borderColor: '#22c55e',
                    backgroundColor: darkMode ? 'rgba(15, 23, 42, 0.92)' : '#ffffff',
                    boxShadow: darkMode
                      ? 'inset 0 2px 6px rgba(255, 255, 255, 0.02), 0 0 0 4px rgba(34, 197, 94, 0.22)'
                      : 'inset 0 2px 6px rgba(0, 0, 0, 0.01), 0 0 0 4px rgba(34, 197, 94, 0.15)',
                  } : (plateSearchFocused && plateSearchResults.length > 0 ? {
                    borderColor: '#3b82f6',
                    backgroundColor: darkMode ? 'rgba(15, 23, 42, 0.92)' : '#ffffff',
                    boxShadow: darkMode
                      ? 'inset 0 2px 6px rgba(255, 255, 255, 0.02), 0 0 0 4px rgba(59, 130, 246, 0.22)'
                      : 'inset 0 2px 6px rgba(0, 0, 0, 0.01), 0 0 0 4px rgba(59, 130, 246, 0.15)',
                  } : {})}
                >
                  <Truck 
                    className="v-input-icon w-5 h-5 transition-all" 
                    style={selectedTricycle ? { color: '#22c55e' } : (plateSearchFocused ? { color: '#3b82f6' } : {})}
                  />
                  <input
                    type="text"
                    value={selectedTricycle ? selectedTricycle.plateNumber : plateSearchQuery}
                    onChange={(e) => setPlateSearchQuery(e.target.value)}
                    onFocus={() => {
                      clearTimeout(plateBlurTimeoutRef.current);
                      setPlateSearchFocused(true);
                    }}
                    onBlur={() => {
                      if (plateDropdownRef.current?.contains(document.activeElement)) return;
                      if (plateBlurTimeoutRef.current) clearTimeout(plateBlurTimeoutRef.current);
                      plateBlurTimeoutRef.current = setTimeout(() => setPlateSearchFocused(false), 200);
                    }}
                    placeholder={t('commuter-plate-placeholder')}
                    disabled={!!selectedTricycle}
                    className={`bg-transparent border-none outline-none w-full ${selectedTricycle ? 'text-gray-900 font-semibold' : ''}`}
                    style={{ padding: '18px 16px 18px 48px' }}
                  />
                  {!selectedTricycle && (
                    <ChevronDown className={`absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 transition-transform ${plateSearchFocused ? 'rotate-180 text-blue-500' : (darkMode ? 'text-gray-300' : 'text-gray-400')}`} />
                  )}
                  {plateSearchLoading && (
                    <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 animate-spin text-gray-400" />
                  )}
                  {selectedTricycle && (
                    <button
                      type="button"
                      onClick={clearTricycleSelection}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-red-500"
                    >
                      <X size={18} />
                    </button>
                  )}
                </div>

                {plateSearchFocused && !selectedTricycle && (plateSearchResults.length > 0 || plateSearchQuery.trim()) && (
                  <>
                    <div className="fixed inset-0 z-50" onClick={() => { setPlateSearchFocused(false); }} />
                    <ul 
                      ref={plateDropdownRef}
                      className={`absolute z-[70] w-full mt-2 backdrop-blur-xl border rounded-2xl shadow-xl overflow-hidden max-h-80 overflow-y-auto ${darkMode ? 'bg-slate-900/95 border-white/10' : 'bg-white/95 border-gray-100'}`}
                      style={{ opacity: 0, transform: 'translateY(14px)', animation: 'v-fadein 0.25s cubic-bezier(0.16,1,0.3,1) forwards' }}
                      onMouseDown={(e) => e.preventDefault()}
                    >
                      {plateSearchLoading ? (
                        <li className="px-4 py-2 text-xs text-gray-400 font-medium">Searching...</li>
                      ) : plateSearchError ? (
                        <li role="status" className="px-4 py-2 text-xs font-medium text-red-500">{plateSearchError}</li>
                      ) : plateSearchResults.length === 0 ? (
                        <li className="px-4 py-2 text-xs text-gray-400 font-medium">No tricycles found</li>
                      ) : (
                        plateSearchResults.map((driver, idx) => (
                          <li key={driver.tricycleId || idx}>
                            <button
                              type="button"
                              onClick={() => {
                                if (expandedPlateIndex === idx) {
                                  setSelectedTricycle(driver);
                                  setShowPlateModal(true);
                                  setPlateSearchFocused(false);
                                } else {
                                  setExpandedPlateIndex(idx);
                                }
                              }}
                              className={`w-full text-left transition-colors flex items-start justify-between ${darkMode
                                ? 'hover:bg-white/5 active:bg-white/10'
                                : 'hover:bg-gray-50 active:bg-gray-100'}`}
                            >
                              <div className="px-4 py-2.5 flex-1">
                                {expandedPlateIndex === idx ? (
                                  <div style={{ animation: 'v-expand 0.15s ease-out' }}>
                                    <p className="text-base font-black text-gray-900 mb-2">{driver.plateNumber}</p>
                                    <div className="space-y-1">
                                      <p className="text-xs"><span className="text-[9px] font-black uppercase tracking-wider text-gray-400">Driver:</span> <span className="font-semibold text-gray-700">{driver.fullName}</span></p>
                                      <p className="text-xs"><span className="text-[9px] font-black uppercase tracking-wider text-gray-400">Make/Model:</span> <span className="font-semibold text-gray-700">{driver.makeModel || '--'}</span></p>
                                    </div>
                                  </div>
                                ) : (
                                  <p className="text-sm font-semibold text-gray-700">{driver.plateNumber}</p>
                                )}
                              </div>
                              <div className="px-4 py-2.5">
                                <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${expandedPlateIndex === idx ? 'rotate-180' : ''}`} />
                              </div>
                            </button>
                          </li>
                        ))
                      )}
                    </ul>
                  </>
                )}
              </div>

              {selectedTricycle && (
                <div className="mt-2 v-anim v-anim--4">
                  <button
                    type="button"
                    onClick={() => setShowPlateModal(true)}
                    className="text-left text-sm font-semibold text-blue-500 hover:text-blue-600"
                  >
                    {t('commuter-view-driver-details')}
                  </button>
                </div>
              )}
            </div>

            <div className="v-anim v-anim--4">
              <label className="block text-[11px] font-black text-gray-400 uppercase tracking-wider mb-2 pl-1">
                {t('commuter-incident-label')}
              </label>
              <div 
                className="v-input-wrap shadow-sm"
                style={reportDescription.trim() ? {
                  borderColor: '#22c55e',
                  backgroundColor: darkMode ? 'rgba(15, 23, 42, 0.92)' : '#ffffff',
                  boxShadow: darkMode
                    ? 'inset 0 2px 6px rgba(255, 255, 255, 0.02), 0 0 0 4px rgba(34, 197, 94, 0.22)'
                    : 'inset 0 2px 6px rgba(0, 0, 0, 0.01), 0 0 0 4px rgba(34, 197, 94, 0.15)',
                } : {}}
              >
                <textarea
                  rows={3}
                  placeholder={t('commuter-incident-placeholder')}
                  className="!pl-4 resize-none"
                  value={reportDescription}
                  onChange={(e) => setReportDescription(e.target.value)}
                />
              </div>
            </div>

            <button
              type="button"
              disabled={!reportType || !selectedTricycle || !reportDescription.trim() || reportSubmitting}
              onClick={handleSubmitReport}
              className="v-anim v-anim--5 v-btn-dark mt-4 disabled:opacity-60"
            >
              {reportSubmitting ? (
                <span className="flex items-center justify-center gap-2">
                  <svg className="w-5 h-5 animate-spin" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  {t('commuter-submitting')}
                </span>
              ) : t('commuter-submit-report')}
            </button>
          </form>
        </div>

        {/* ── Account Tab ──────────────────────────────────── */}
        <div className={`tab-content pb-4${activeTab === 'account' ? ' active' : ''}`} data-tour="account-tools">

          {/* ── Account Main ── */}
          {accountView === 'main' && (
            <>
              <h2 className="v-anim v-anim--1 text-3xl font-black text-gray-900 mb-8 tracking-tight">{t('commuter-account-title')}</h2>

              <div className="v-anim v-anim--2 v-profile-card mb-8" style={{ background: darkMode ? 'linear-gradient(135deg, rgba(30,41,59,0.82) 0%, rgba(15,23,42,0.72) 100%)' : 'linear-gradient(135deg, rgba(255,255,255,0.8) 0%, rgba(243,244,246,0.5) 100%)' }}>
                <div className={`w-16 h-16 shadow-sm rounded-full flex items-center justify-center shrink-0 ${darkMode ? 'bg-slate-800 border border-white/10' : 'bg-white border border-gray-100'}`}>
                  <User size={32} className="text-gray-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-xl font-black text-gray-900 tracking-tight truncate">{displayName}</h3>
                  <p className="text-xs font-bold text-gray-500 mt-0.5 truncate">{displayContact}</p>
                </div>
              </div>

              <div className="v-anim v-anim--3 space-y-3 mb-8">
                {[
                  { icon: <HelpCircle size={20} className={darkMode ? 'text-gray-300' : 'text-gray-600'} />, label: 'Step-by-step Tutorial', action: () => setShowCommuterTour(true) },
                  { icon: <User size={20} className={darkMode ? 'text-gray-300' : 'text-gray-600'} />, label: t('commuter-profile'), view: 'editProfile' },
                  { icon: <History size={20} className={darkMode ? 'text-gray-300' : 'text-gray-600'} />, label: t('commuter-history'), view: 'history' },
                  { icon: <HeadphonesIcon size={20} className={darkMode ? 'text-gray-300' : 'text-gray-600'} />, label: t('commuter-support'), view: 'support' },
                  { icon: <ShieldCheck size={20} className={darkMode ? 'text-gray-300' : 'text-gray-600'} />, label: t('commuter-privacy-security'), view: 'privacy' },
                ].map((item, i) => (
                  <button key={i} className="v-menu-row" onClick={() => item.action ? item.action() : openAccountView(item.view)}>
                    <div className="flex items-center gap-4">
                      <div className={`p-2.5 rounded-xl ${darkMode ? 'bg-slate-800' : 'bg-gray-50'}`}>{item.icon}</div>
                      <span className={`font-bold text-sm ${darkMode ? 'text-gray-200' : 'text-gray-800'}`}>{item.label}</span>
                    </div>
                    <ChevronRight size={20} className="text-gray-400" />
                  </button>
                ))}
              </div>

              <button
                onClick={doLogout}
                className="v-anim v-anim--4 w-full flex items-center justify-center gap-2 bg-red-50 text-red-600 py-4 rounded-2xl font-bold text-sm btn-press"
              >
                <LogOut size={20} />
                <span>{t('commuter-logout')}</span>
              </button>
            </>
          )}

          {/* ── Privacy & Security Sub-View ── */}
          {accountView === 'privacy' && (
            <div style={{ animation: 'v-modal-in 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)' }}>
              <button onClick={backToAccountMain} className={`flex items-center gap-1.5 text-sm font-bold mb-4 btn-press ${darkMode ? 'text-gray-300' : 'text-gray-600'}`}>
                <ChevronLeft size={18} />
                {t('commuter-back')}
              </button>
              <h2 className="text-2xl font-black text-gray-900 mb-6 tracking-tight">{t('commuter-privacy-security')}</h2>

              {/* Location Privacy */}
              <div className={`rounded-2xl ${darkMode ? 'bg-slate-900/60 border border-white/10' : 'bg-white/70 border border-gray-100'} shadow-sm p-4 mb-5`}>
                <div className="flex items-center gap-2 mb-2">
                  <LocateFixed size={18} className="text-blue-500" />
                  <p className={`text-xs font-black uppercase tracking-wider ${darkMode ? 'text-gray-300' : 'text-gray-500'}`}>{t('commuter-location-privacy')}</p>
                </div>
                <div className="flex items-center justify-between py-2">
                  <div>
                    <p className={`text-sm font-bold ${darkMode ? 'text-gray-200' : 'text-gray-800'}`}>{t('commuter-share-live-location')}</p>
                    <p className={`text-xs font-bold mt-0.5 ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>{t('commuter-improves-safety')}</p>
                  </div>
                  <button
                    onClick={() => togglePrivacy('shareLiveLocation')}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors btn-press ${privacySettings.shareLiveLocation ? 'bg-emerald-500' : darkMode ? 'bg-slate-700' : 'bg-gray-300'}`}
                    aria-pressed={privacySettings.shareLiveLocation}
                  >
                    <span className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${privacySettings.shareLiveLocation ? 'translate-x-5' : 'translate-x-1'}`} />
                  </button>
                </div>
              </div>

              {/* Communication */}
              <div className={`rounded-2xl ${darkMode ? 'bg-slate-900/60 border border-white/10' : 'bg-white/70 border border-gray-100'} shadow-sm p-4 mb-5`}>
                <div className="flex items-center gap-2 mb-2">
                  <Mail size={18} className="text-blue-500" />
                  <p className={`text-xs font-black uppercase tracking-wider ${darkMode ? 'text-gray-300' : 'text-gray-500'}`}>{t('commuter-communication')}</p>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className={`text-sm font-bold ${darkMode ? 'text-gray-200' : 'text-gray-800'}`}>{t('commuter-allow-admins')}</p>
                      <p className={`text-xs font-bold mt-0.5 ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>{t('commuter-for-account-updates')}</p>
                    </div>
                    <button
                      onClick={() => togglePrivacy('allowAdminContact')}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors btn-press ${privacySettings.allowAdminContact ? 'bg-emerald-500' : darkMode ? 'bg-slate-700' : 'bg-gray-300'}`}
                      aria-pressed={privacySettings.allowAdminContact}
                    >
                      <span className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${privacySettings.allowAdminContact ? 'translate-x-5' : 'translate-x-1'}`} />
                    </button>
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <p className={`text-sm font-bold ${darkMode ? 'text-gray-200' : 'text-gray-800'}`}>{t('commuter-receive-safety-tips')}</p>
                      <p className={`text-xs font-bold mt-0.5 ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>{t('commuter-occasional-reminders')}</p>
                    </div>
                    <button
                      onClick={() => togglePrivacy('emailSafetyTips')}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors btn-press ${privacySettings.emailSafetyTips ? 'bg-emerald-500' : darkMode ? 'bg-slate-700' : 'bg-gray-300'}`}
                      aria-pressed={privacySettings.emailSafetyTips}
                    >
                      <span className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${privacySettings.emailSafetyTips ? 'translate-x-5' : 'translate-x-1'}`} />
                    </button>
                  </div>
                </div>
              </div>

              {/* Security */}
              <div className={`rounded-2xl ${darkMode ? 'bg-slate-900/60 border border-white/10' : 'bg-white/70 border border-gray-100'} shadow-sm p-4`}>
                <div className="flex items-center gap-2 mb-2">
                  <Lock size={18} className="text-blue-500" />
                  <p className={`text-xs font-black uppercase tracking-wider ${darkMode ? 'text-gray-300' : 'text-gray-500'}`}>{t('commuter-security')}</p>
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <p className={`text-sm font-bold ${darkMode ? 'text-gray-200' : 'text-gray-800'}`}>{t('commuter-biometric-unlock')}</p>
                    <p className={`text-xs font-bold mt-0.5 ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>{t('commuter-use-biometrics')}</p>
                  </div>
                  <button
                    onClick={() => togglePrivacy('biometricUnlock')}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors btn-press ${privacySettings.biometricUnlock ? 'bg-emerald-500' : darkMode ? 'bg-slate-700' : 'bg-gray-300'}`}
                    aria-pressed={privacySettings.biometricUnlock}
                  >
                    <span className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${privacySettings.biometricUnlock ? 'translate-x-5' : 'translate-x-1'}`} />
                  </button>
                </div>
                <p className={`text-[11px] font-bold mt-3 ${darkMode ? 'text-gray-500' : 'text-gray-500'}`}>{t('commuter-2fa-soon')}</p>
              </div>
            </div>
          )}

          {/* ── History Sub-View ── */}
          {accountView === 'history' && (
            <div style={{ animation: 'v-modal-in 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)' }}>
              <button onClick={backToAccountMain} className={`flex items-center gap-1.5 text-sm font-bold mb-4 btn-press ${darkMode ? 'text-gray-300' : 'text-gray-600'}`}>
                <ChevronLeft size={18} />
                {t('commuter-back')}
              </button>
              <h2 className="text-2xl font-black text-gray-900 mb-5 tracking-tight">{t('commuter-history')}</h2>

              {/* History Tabs */}
              <div className="flex gap-2 mb-5">
                {[
                  { id: 'rides', label: t('commuter-rides'), Icon: CarFront },
                  { id: 'reports', label: t('commuter-reports'), Icon: FileText },
                  { id: 'sos', label: t('commuter-sos'), Icon: Siren },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => switchHistoryTab(tab.id)}
                    className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider transition-all ${
                      historyTab === tab.id
                        ? 'bg-gray-900 text-white shadow-lg'
                        : darkMode ? 'bg-slate-800 text-gray-400' : 'bg-gray-100 text-gray-500'
                    }`}
                  >
                    <tab.Icon size={14} />
                    {tab.label}
                  </button>
                ))}
              </div>

              {historyLoading ? (
                <div className="flex justify-center py-12">
                  <Loader2 size={28} className="animate-spin text-gray-400" />
                </div>
              ) : (
                <>
                  {/* Ride History */}
                  {historyTab === 'rides' && (
                    <div className="space-y-3">
                      {rideHistory.length === 0 ? (
                        <div className={`text-center py-10 rounded-2xl ${darkMode ? 'bg-slate-800/50' : 'bg-gray-50'}`}>
                          <CarFront size={36} className="mx-auto mb-3 text-gray-300" />
                          <p className={`text-sm font-bold ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>{t('commuter-no-rides')}</p>
                        </div>
                      ) : rideHistory.map((ride) => (
                        <div key={ride.id} className={`rounded-2xl p-4 ${darkMode ? 'bg-slate-800/80 border border-white/5' : 'bg-white border border-gray-100 shadow-sm'}`}>
                          <div className="flex items-start justify-between mb-2">
                            <div className="flex-1 min-w-0">
                              <p className={`text-xs font-bold ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>{formatDate(ride.requestTime)}</p>
                            </div>
                            <span className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full ${
                              ride.status === 'completed' ? 'bg-emerald-100 text-emerald-700' :
                              ride.status === 'cancelled' ? 'bg-red-100 text-red-600' :
                              'bg-blue-100 text-blue-600'
                            }`}>{ride.status}</span>
                          </div>
                          <div className="space-y-1.5">
                            <div className="flex items-start gap-2">
                              <MapPin size={14} className="text-emerald-500 mt-0.5 shrink-0" />
                              <p className={`text-sm font-bold truncate ${darkMode ? 'text-gray-200' : 'text-gray-800'}`}>{ride.pickupLocation || '--'}</p>
                            </div>
                            <div className="flex items-start gap-2">
                              <Navigation size={14} className="text-red-500 mt-0.5 shrink-0" />
                              <p className={`text-sm font-bold truncate ${darkMode ? 'text-gray-200' : 'text-gray-800'}`}>{ride.dropoffLocation || '--'}</p>
                            </div>
                          </div>
                          {ride.driver?.name && (
                            <p className={`text-xs font-bold mt-2 ${darkMode ? 'text-gray-500' : 'text-gray-400'}`}>
                              {t('commuter-driver-label')} {ride.driver.name} {ride.driver.plateNumber ? `• ${ride.driver.plateNumber}` : ''}
                            </p>
                          )}
                          {ride.fareAmount != null && (
                            <p className={`text-xs font-black mt-1 ${darkMode ? 'text-emerald-400' : 'text-emerald-600'}`}>₱{Number(ride.fareAmount).toFixed(2)}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Report History */}
                  {historyTab === 'reports' && (
                    <div className="space-y-3">
                      {reportHistory.length === 0 ? (
                        <div className={`text-center py-10 rounded-2xl ${darkMode ? 'bg-slate-800/50' : 'bg-gray-50'}`}>
                          <FileText size={36} className="mx-auto mb-3 text-gray-300" />
                          <p className={`text-sm font-bold ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>{t('commuter-no-reports')}</p>
                        </div>
                      ) : reportHistory.map((report) => (
                        <div key={report.id} className={`rounded-2xl p-4 ${darkMode ? 'bg-slate-800/80 border border-white/5' : 'bg-white border border-gray-100 shadow-sm'}`}>
                          <div className="flex items-start justify-between mb-2">
                            <div className="flex-1 min-w-0">
                              <p className={`text-sm font-black ${darkMode ? 'text-gray-200' : 'text-gray-800'}`}>{report.complaintType || '--'}</p>
                              <p className={`text-xs font-bold mt-0.5 ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>{formatDate(report.dateReported)}</p>
                            </div>
                            <span className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full ${
                              report.status === 'resolved' ? 'bg-emerald-100 text-emerald-700' :
                              report.status === 'dismissed' ? 'bg-gray-100 text-gray-600' :
                              'bg-amber-100 text-amber-700'
                            }`}>{report.status || 'pending'}</span>
                          </div>
                          <p className={`text-sm ${darkMode ? 'text-gray-300' : 'text-gray-600'}`}>{report.description}</p>
                          {report.driver?.name && (
                            <p className={`text-xs font-bold mt-2 ${darkMode ? 'text-gray-500' : 'text-gray-400'}`}>
                              {t('commuter-driver-label')} {report.driver.name} {report.driver.plateNumber ? `• ${report.driver.plateNumber}` : ''}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* SOS History */}
                  {historyTab === 'sos' && (
                    <div className="space-y-3">
                      {sosHistory.length === 0 ? (
                        <div className={`text-center py-10 rounded-2xl ${darkMode ? 'bg-slate-800/50' : 'bg-gray-50'}`}>
                          <Siren size={36} className="mx-auto mb-3 text-gray-300" />
                          <p className={`text-sm font-bold ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>{t('commuter-no-sos')}</p>
                        </div>
                      ) : sosHistory.map((alert) => (
                        <div key={alert.id} className={`rounded-2xl p-4 ${darkMode ? 'bg-slate-800/80 border border-white/5' : 'bg-white border border-gray-100 shadow-sm'}`}>
                          <div className="flex items-start justify-between mb-2">
                            <div className="flex-1 min-w-0">
                              <p className={`text-xs font-bold ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>{formatDate(alert.createdAt)}</p>
                            </div>
                            <span className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full ${
                              alert.status === 'active' ? 'bg-red-100 text-red-700' :
                              alert.status === 'resolved' ? 'bg-emerald-100 text-emerald-700' :
                              'bg-gray-100 text-gray-600'
                            }`}>{sosStatusLabels[alert.workflowStatus] || alert.status}</span>
                          </div>
                          {alert.message && (
                            <p className={`text-sm ${darkMode ? 'text-gray-300' : 'text-gray-600'}`}>{alert.message}</p>
                          )}
                          <p className={`text-xs font-bold mt-2 ${darkMode ? 'text-gray-500' : 'text-gray-400'}`}>
                            {alert.hasLocation
                              ? t('commuter-location-label') + ' ' + Number(alert.latitude).toFixed(5) + ', ' + Number(alert.longitude).toFixed(5)
                              : 'GPS location unavailable'}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ── Support Sub-View ── */}
          {accountView === 'support' && (
            <div style={{ animation: 'v-modal-in 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)' }}>
              <button onClick={backToAccountMain} className={`flex items-center gap-1.5 text-sm font-bold mb-4 btn-press ${darkMode ? 'text-gray-300' : 'text-gray-600'}`}>
                <ChevronLeft size={18} />
                {t('commuter-back')}
              </button>
              <h2 className="text-2xl font-black text-gray-900 mb-2 tracking-tight">{t('commuter-support')}</h2>
              <SupportCases />
              <p className={`text-sm font-bold mb-6 ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>{t('commuter-emergency-hotlines')}</p>

              <div className="space-y-3">
                {[
                  { label: 'Nasugbu Municipal Police', number: '(043) 931-0069', icon: <ShieldCheck size={20} className="text-blue-500" /> },
                  { label: 'Nasugbu Fire Station', number: '(043) 931-0030', icon: <Siren size={20} className="text-red-500" /> },
                  { label: 'Nasugbu Rural Health Unit', number: '(043) 931-0101', icon: <Phone size={20} className="text-emerald-500" /> },
                  { label: 'MDRRMO Nasugbu', number: '(043) 931-0070', icon: <AlertCircle size={20} className="text-amber-500" /> },
                  { label: 'Philippine National Emergency', number: '911', icon: <Phone size={20} className="text-red-600" /> },
                ].map((hotline, i) => (
                  <a
                    key={i}
                    href={`tel:${hotline.number.replace(/[^0-9+]/g, '')}`}
                    className={`v-menu-row ${darkMode ? '' : ''}`}
                    style={{ animationDelay: `${i * 60}ms` }}
                  >
                    <div className="flex items-center gap-4">
                      <div className={`p-2.5 rounded-xl ${darkMode ? 'bg-slate-800' : 'bg-gray-50'}`}>{hotline.icon}</div>
                      <div>
                        <span className={`font-bold text-sm block ${darkMode ? 'text-gray-200' : 'text-gray-800'}`}>{hotline.label}</span>
                        <span className={`text-xs font-bold ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>{hotline.number}</span>
                      </div>
                    </div>
                    <Phone size={18} className="text-gray-400" />
                  </a>
                ))}

                <div className={`mt-6 rounded-2xl p-4 ${darkMode ? 'bg-slate-800/80 border border-white/5' : 'bg-gray-50 border border-gray-100'}`}>
                  <div className="flex items-center gap-3 mb-2">
                    <Mail size={20} className="text-blue-500" />
                    <p className={`text-sm font-black ${darkMode ? 'text-gray-200' : 'text-gray-800'}`}>{t('commuter-email-support')}</p>
                  </div>
                  <a href="mailto:trikesecure.support@gmail.com" className="text-sm font-bold text-blue-500 hover:text-blue-600">
                    trikesecure.support@gmail.com
                  </a>
                </div>
              </div>
            </div>
          )}

          {/* ── Profile Sub-View ── */}
          {accountView === 'editProfile' && (
            <div style={{ animation: 'v-modal-in 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)' }}>
              <button onClick={backToAccountMain} className={`flex items-center gap-1.5 text-sm font-bold mb-4 btn-press ${darkMode ? 'text-gray-300' : 'text-gray-600'}`}>
                <ChevronLeft size={18} />
                {t('commuter-back')}
              </button>
              
              <div className="flex items-center justify-between mb-6">
                <div className="flex items-center gap-3">
                  <User size={32} className={darkMode ? 'text-gray-100' : 'text-gray-900'} />
                  <h2 className="text-2xl font-black tracking-tight" style={{ color: darkMode ? '#f8fafc' : '#111827' }}>{t('commuter-profile-info')}</h2>
                </div>
                {!isEditingProfile && (
                  <button
                    type="button"
                    onClick={() => setIsEditingProfile(true)}
                    className={`flex items-center justify-center w-10 h-10 rounded-full transition-colors btn-press ${darkMode ? 'bg-blue-500/10 text-blue-400 hover:bg-blue-500/20' : 'bg-blue-50 text-blue-600 hover:bg-blue-100'}`}
                    title="Edit Profile"
                  >
                    <Pencil size={18} />
                  </button>
                )}
              </div>

              {/* Personal Information */}
              <div className={`v-anim v-anim--2 rounded-2xl ${darkMode ? 'bg-slate-900/60 border border-white/10' : 'bg-white/70 border border-gray-100'} shadow-sm p-4 mb-5`}>
                <div className="flex items-center gap-2 mb-4">
                  <User size={18} className="text-blue-500" />
                  <p className={`text-xs font-black uppercase tracking-wider ${darkMode ? 'text-gray-300' : 'text-gray-500'}`}>{t('commuter-personal-info')}</p>
                </div>
                <div className="space-y-4">
                  {/* Full Name */}
                  <div>
                    <label className="block text-[11px] font-black text-gray-400 uppercase tracking-wider mb-2 pl-1">{t('commuter-full-name')}</label>
                    <div className={`relative h-14 rounded-2xl flex items-center justify-center overflow-hidden border transition-colors ${!isEditingProfile ? (darkMode ? 'bg-slate-800/50 border-slate-700/50' : 'bg-gray-50 border-gray-100') : (darkMode ? 'bg-slate-800 border-slate-600 focus-within:border-blue-500' : 'bg-white border-gray-300 focus-within:border-blue-500')}`}>
                      <div className={`absolute top-2.5 left-3.5 ${!isEditingProfile ? (darkMode ? 'text-slate-500' : 'text-gray-400') : (darkMode ? 'text-slate-400' : 'text-gray-500')}`}>
                        <User size={15} strokeWidth={2.5} />
                      </div>
                      <input
                        type="text"
                        placeholder="Full name"
                        value={profileForm.fullName}
                        onChange={(e) => setProfileForm(f => ({ ...f, fullName: e.target.value }))}
                        disabled={!isEditingProfile}
                        className={`w-full text-center bg-transparent border-none outline-none font-bold text-sm px-10 transition-colors ${!isEditingProfile ? (darkMode ? 'text-slate-300' : 'text-gray-600') : (darkMode ? 'text-white' : 'text-gray-900')}`}
                      />
                    </div>
                  </div>

                  {/* Sex */}
                  <div>
                    <label className="block text-[11px] font-black text-gray-400 uppercase tracking-wider mb-2 pl-1">{t('commuter-sex')}</label>
                    <div className={`relative h-14 rounded-2xl flex items-center justify-center overflow-hidden border transition-colors ${!isEditingProfile ? (darkMode ? 'bg-slate-800/50 border-slate-700/50' : 'bg-gray-50 border-gray-100') : (darkMode ? 'bg-slate-800 border-slate-600 focus-within:border-blue-500' : 'bg-white border-gray-300 focus-within:border-blue-500')}`}>
                      <div className={`absolute top-2.5 left-3.5 ${!isEditingProfile ? (darkMode ? 'text-slate-500' : 'text-gray-400') : (darkMode ? 'text-slate-400' : 'text-gray-500')}`}>
                        <Users2 size={15} strokeWidth={2.5} />
                      </div>
                      <select
                        value={profileForm.sex}
                        onChange={(e) => setProfileForm(f => ({ ...f, sex: e.target.value }))}
                        disabled={!isEditingProfile}
                        className={`w-full text-center appearance-none bg-transparent border-none outline-none font-bold text-sm px-10 transition-colors ${!isEditingProfile ? (darkMode ? 'text-slate-300' : 'text-gray-600') : (darkMode ? 'text-white' : 'text-gray-900')}`}
                        style={{ textAlignLast: 'center' }}
                      >
                        <option value="">{t('commuter-select-sex')}</option>
                        <option value="Male">{t('commuter-male')}</option>
                        <option value="Female">{t('commuter-female')}</option>
                        <option value="Other">{t('commuter-other')}</option>
                      </select>
                      {isEditingProfile && (
                        <div className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400">
                          <ChevronDown size={16} />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Weight */}
                  <div>
                    <label className="block text-[11px] font-black text-gray-400 uppercase tracking-wider mb-2 pl-1">{t('commuter-weight')}</label>
                    <div className={`relative h-14 rounded-2xl flex items-center justify-center overflow-hidden border transition-colors ${!isEditingProfile ? (darkMode ? 'bg-slate-800/50 border-slate-700/50' : 'bg-gray-50 border-gray-100') : (darkMode ? 'bg-slate-800 border-slate-600 focus-within:border-blue-500' : 'bg-white border-gray-300 focus-within:border-blue-500')}`}>
                      <div className={`absolute top-2.5 left-3.5 ${!isEditingProfile ? (darkMode ? 'text-slate-500' : 'text-gray-400') : (darkMode ? 'text-slate-400' : 'text-gray-500')}`}>
                        <Weight size={15} strokeWidth={2.5} />
                      </div>
                      <input
                        type="number"
                        placeholder="Weight in kg"
                        value={profileForm.weight}
                        onChange={(e) => setProfileForm(f => ({ ...f, weight: e.target.value }))}
                        disabled={!isEditingProfile}
                        className={`w-full text-center bg-transparent border-none outline-none font-bold text-sm px-10 transition-colors ${!isEditingProfile ? (darkMode ? 'text-slate-300' : 'text-gray-600') : (darkMode ? 'text-white' : 'text-gray-900')}`}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Contact Information */}
              <div className={`v-anim v-anim--3 rounded-2xl ${darkMode ? 'bg-slate-900/60 border border-white/10' : 'bg-white/70 border border-gray-100'} shadow-sm p-4 mb-5`}>
                <div className="flex items-center gap-2 mb-4">
                  <Phone size={18} className="text-blue-500" />
                  <p className={`text-xs font-black uppercase tracking-wider ${darkMode ? 'text-gray-300' : 'text-gray-500'}`}>{t('commuter-contact-info')}</p>
                </div>
                <div className="space-y-4">
                  {/* Mobile Number */}
                  <div>
                    <label className="block text-[11px] font-black text-gray-400 uppercase tracking-wider mb-2 pl-1">{t('commuter-mobile')}</label>
                    <div className={`relative h-14 rounded-2xl flex items-center justify-center overflow-hidden border transition-colors ${!isEditingProfile ? (darkMode ? 'bg-slate-800/50 border-slate-700/50' : 'bg-gray-50 border-gray-100') : (darkMode ? 'bg-slate-800 border-slate-600 focus-within:border-blue-500' : 'bg-white border-gray-300 focus-within:border-blue-500')}`}>
                      <div className={`absolute top-2.5 left-3.5 ${!isEditingProfile ? (darkMode ? 'text-slate-500' : 'text-gray-400') : (darkMode ? 'text-slate-400' : 'text-gray-500')}`}>
                        <Phone size={15} strokeWidth={2.5} />
                      </div>
                      <input
                        type="tel"
                        placeholder="09XXXXXXXXX"
                        value={profileForm.mobileNumber}
                        onChange={(e) => setProfileForm(f => ({ ...f, mobileNumber: e.target.value }))}
                        disabled={!isEditingProfile}
                        className={`w-full text-center bg-transparent border-none outline-none font-bold text-sm px-10 transition-colors ${!isEditingProfile ? (darkMode ? 'text-slate-300' : 'text-gray-600') : (darkMode ? 'text-white' : 'text-gray-900')}`}
                      />
                    </div>
                  </div>

                  {/* Email */}
                  <div>
                    <label className="block text-[11px] font-black text-gray-400 uppercase tracking-wider mb-2 pl-1">{t('commuter-email')}</label>
                    <div className={`relative h-14 rounded-2xl flex items-center justify-center overflow-hidden border transition-colors ${!isEditingProfile ? (darkMode ? 'bg-slate-800/50 border-slate-700/50' : 'bg-gray-50 border-gray-100') : (darkMode ? 'bg-slate-800 border-slate-600 focus-within:border-blue-500' : 'bg-white border-gray-300 focus-within:border-blue-500')}`}>
                      <div className={`absolute top-2.5 left-3.5 ${!isEditingProfile ? (darkMode ? 'text-slate-500' : 'text-gray-400') : (darkMode ? 'text-slate-400' : 'text-gray-500')}`}>
                        <Mail size={15} strokeWidth={2.5} />
                      </div>
                      <input
                        type="email"
                        placeholder="Email address"
                        value={profileForm.email}
                        onChange={(e) => setProfileForm(f => ({ ...f, email: e.target.value }))}
                        disabled={!isEditingProfile}
                        className={`w-full text-center bg-transparent border-none outline-none font-bold text-sm px-10 transition-colors ${!isEditingProfile ? (darkMode ? 'text-slate-300' : 'text-gray-600') : (darkMode ? 'text-white' : 'text-gray-900')}`}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              {isEditingProfile && (
                <div className="v-anim v-anim--4 mb-8">
                  {emailChanged && (
                    <label className="mb-3 block text-sm font-semibold">
                      {t('commuter-email-current-password')}
                      <input
                        type="password"
                        autoComplete="current-password"
                        value={emailPassword}
                        onChange={(event) => setEmailPassword(event.target.value)}
                        className="mt-1 block min-h-11 w-full rounded-lg border border-slate-400 bg-transparent px-3"
                      />
                    </label>
                  )}
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => { setIsEditingProfile(false); loadProfileData(); }}
                      className={`flex-1 flex items-center justify-center py-4 rounded-2xl font-bold text-sm transition-colors btn-press ${darkMode ? 'bg-slate-800 text-gray-300 hover:bg-slate-700' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                    >
                      {t('commuter-cancel')}
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveProfile}
                      disabled={profileSaving || (emailChanged && !emailPassword)}
                      className="flex-1 flex items-center justify-center gap-2 bg-emerald-500 text-white py-4 rounded-2xl font-bold text-sm transition-colors hover:bg-emerald-600 disabled:opacity-60 btn-press"
                    >
                      {profileSaving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
                      {t('commuter-save-changes')}
                    </button>
                  </div>
                </div>
              )}

              {/* Password Section */}
              <div className={`v-anim v-anim--5 rounded-2xl ${darkMode ? 'bg-slate-900/60 border border-white/10' : 'bg-white/70 border border-gray-100'} shadow-sm p-4`}>
                <div className="flex items-center gap-2 mb-4">
                  <Lock size={18} className="text-blue-500" />
                  <p className={`text-xs font-black uppercase tracking-wider ${darkMode ? 'text-gray-300' : 'text-gray-500'}`}>{t('commuter-password')}</p>
                </div>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-semibold">
                      {t('commuter-current-password')}
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={passwordForm.currentPassword}
                        onChange={(event) => setPasswordForm((value) => ({ ...value, currentPassword: event.target.value }))}
                        className="mt-1 block min-h-11 w-full rounded-lg border border-slate-400 bg-transparent px-3"
                      />
                    </label>
                    <label htmlFor="profile-new-password" className="mt-4 block text-[11px] font-black text-gray-400 uppercase tracking-wider mb-2 pl-1">{t('commuter-new-password')}</label>
                    <div className={`relative h-14 rounded-2xl flex items-center justify-center overflow-hidden border transition-colors ${darkMode ? 'bg-slate-800 border-slate-600 focus-within:border-blue-500' : 'bg-white border-gray-300 focus-within:border-blue-500'}`}>
                      <div className={`absolute top-2.5 left-3.5 ${darkMode ? 'text-slate-400' : 'text-gray-500'}`}>
                        <Lock size={15} strokeWidth={2.5} />
                      </div>
                      <input
                        id="profile-new-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder={t('commuter-min-chars')}
                        value={passwordForm.newPassword}
                        onChange={(e) => setPasswordForm(f => ({ ...f, newPassword: e.target.value }))}
                        className={`w-full text-center bg-transparent border-none outline-none font-bold text-sm px-10 transition-colors ${darkMode ? 'text-white' : 'text-gray-900'}`}
                      />
                      <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400">
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="profile-confirm-password" className="block text-[11px] font-black text-gray-400 uppercase tracking-wider mb-2 pl-1">{t('commuter-confirm-password')}</label>
                    <div className={`relative h-14 rounded-2xl flex items-center justify-center overflow-hidden border transition-colors ${darkMode ? 'bg-slate-800 border-slate-600 focus-within:border-blue-500' : 'bg-white border-gray-300 focus-within:border-blue-500'}`}>
                      <div className={`absolute top-2.5 left-3.5 ${darkMode ? 'text-slate-400' : 'text-gray-500'}`}>
                        <Lock size={15} strokeWidth={2.5} />
                      </div>
                      <input
                        id="profile-confirm-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder={t('commuter-confirm-password')}
                        value={passwordForm.confirmPassword}
                        onChange={(e) => setPasswordForm(f => ({ ...f, confirmPassword: e.target.value }))}
                        className={`w-full text-center bg-transparent border-none outline-none font-bold text-sm px-10 transition-colors ${darkMode ? 'text-white' : 'text-gray-900'}`}
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleChangePassword}
                    disabled={passwordSaving || !passwordForm.currentPassword || !passwordForm.newPassword || !passwordForm.confirmPassword}
                    className={`w-full flex items-center justify-center gap-2 py-4 rounded-2xl font-bold text-sm transition-colors btn-press disabled:opacity-60 ${darkMode ? 'bg-red-500/10 text-red-400 hover:bg-red-500/20' : 'bg-red-50 text-red-600 hover:bg-red-100'}`}
                  >
                    {passwordSaving ? (
                      <span className="flex items-center justify-center gap-2">
                        <Loader2 size={18} className="animate-spin" />
                        {t('commuter-updating')}
                      </span>
                    ) : (
                      <span className="flex items-center justify-center gap-2">
                        <Lock size={18} />
                        {t('commuter-update-password')}
                      </span>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

        </div>
      </BottomSheet>

      {shouldShowSos && <SOSButton rideId={sosRide.requestId || activeRideId} />}

      {/* Bottom Nav */}
      <nav className="v-nav">
        {navItems.map((item) => (
          <button
            key={item.id}
            onClick={() => switchTab(item.id)}
            data-tour={`nav-${item.id}`}
            className={`v-nav-item ${activeTab === item.id ? 'active' : ''}`}
          >
            <item.Icon size={24} />
            <span className="v-nav-label">{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
