import { useState, useEffect, useRef, useCallback, useId } from 'react';
import { getSosAlert, triggerSOS } from '../services/api';
import { sosStatusLabels } from '../utils/sosStatus';

const COUNTDOWN_SECONDS = 5;
const RADIUS = 54;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function createRequestKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

function getLocation() {
  return new Promise((resolve) => {
    const noLocation = { latitude: null, longitude: null };
    if (!navigator.geolocation) return resolve(noLocation);

    const timeout = setTimeout(() => resolve(noLocation), 7000);
    const finish = (location) => {
      clearTimeout(timeout);
      resolve(location);
    };
    try {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => finish({ latitude: coords.latitude, longitude: coords.longitude }),
        () => finish(noLocation),
        { enableHighAccuracy: true, timeout: 7000, maximumAge: 5000 },
      );
    } catch {
      finish(noLocation);
    }
  });
}

export default function SOSButton({ rideId = null }) {
  const [phase, setPhase] = useState('idle');
  const [secondsLeft, setSecondsLeft] = useState(COUNTDOWN_SECONDS);
  const [receipt, setReceipt] = useState(null);
  const countdown = useRef(null);
  const modal = useRef(null);
  const pendingRequest = useRef(null);
  const titleId = useId();

  const showDialog = useCallback((dialog) => {
    modal.current = dialog;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  async function sendAlert() {
    setPhase('sending');
    try {
      if (!pendingRequest.current) {
        const location = await getLocation();
        pendingRequest.current = { ...location, rideId, requestKey: createRequestKey() };
      }
      const result = await triggerSOS(pendingRequest.current);
      pendingRequest.current = null;
      setReceipt(result);
      setPhase('sent');
    } catch {
      setPhase('error');
    }
  }

  function closeAlert() {
    clearInterval(countdown.current);
    modal.current?.close();
    setPhase('idle');
  }

  function startCountdown() {
    clearInterval(countdown.current);
    const deadline = Date.now() + COUNTDOWN_SECONDS * 1000;
    setSecondsLeft(COUNTDOWN_SECONDS);
    setPhase('countdown');
    countdown.current = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining === 0) {
        clearInterval(countdown.current);
        void sendAlert();
      }
    }, 250);
  }

  useEffect(() => () => clearInterval(countdown.current), []);

  const pendingAlertId = phase === 'sent' && receipt?.workflowStatus !== 'resolved' ? receipt?.alertId : null;
  useEffect(() => {
    if (!pendingAlertId) return;
    let cancelled = false;
    let timer;
    async function refreshStatus() {
      try {
        const next = await getSosAlert(pendingAlertId);
        if (!cancelled && next.alertId === pendingAlertId) setReceipt(next);
      } catch {
        // Keep the last confirmed receipt while status is temporarily unavailable.
      }
      if (!cancelled) timer = setTimeout(refreshStatus, 5000);
    }
    timer = setTimeout(refreshStatus, 5000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pendingAlertId]);

  return (
    <>
      <button type="button" className="v-sos-fab" onClick={startCountdown} aria-label="Emergency SOS">
        <span className="v-sos-fab-pulse" />
        <span className="v-sos-fab-text">SOS</span>
      </button>
      {phase !== 'idle' && (
        <dialog
          className="v-sos-overlay"
          aria-labelledby={titleId}
          ref={showDialog}
          onCancel={(event) => {
            event.preventDefault();
            if (phase !== 'sending') closeAlert();
          }}
        >
          {phase === 'countdown' && (
            <>
              <div className="v-sos-countdown-container" aria-hidden="true">
                <svg className="v-sos-ring-svg" viewBox="0 0 120 120">
                  <circle cx="60" cy="60" r={RADIUS} fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="6" />
                  <circle
                    cx="60" cy="60" r={RADIUS} fill="none" stroke="white" strokeWidth="6"
                    strokeLinecap="round" strokeDasharray={CIRCUMFERENCE}
                    strokeDashoffset={CIRCUMFERENCE * secondsLeft / COUNTDOWN_SECONDS} transform="rotate(-90 60 60)"
                  />
                </svg>
                <span className="v-sos-countdown-number">{secondsLeft}</span>
              </div>
              <h2 className="v-sos-countdown-title" id={titleId}>Emergency SOS</h2>
              <p className="v-sos-countdown-subtitle">Your alert will be submitted to the LGU after the countdown.</p>
              <button type="button" className="v-sos-action" onClick={closeAlert}>Cancel SOS</button>
            </>
          )}
          {phase === 'sending' && (
            <div className="v-sos-status-container" role="status">
              <div className="v-sos-spinner" aria-hidden="true" />
              <h2 className="v-sos-countdown-title" id={titleId}>Submitting SOS</h2>
              <p className="v-sos-countdown-subtitle">Checking for a location and waiting for confirmation.</p>
            </div>
          )}
          {phase === 'sent' && (
            <>
              <div className="v-sos-status-container" role="status">
                <div className="v-sos-checkmark" aria-hidden="true">✓</div>
                <h2 className="v-sos-countdown-title" id={titleId}>{sosStatusLabels[receipt.workflowStatus]}</h2>
                <p className="v-sos-countdown-subtitle">
                  Alert #{receipt.alertId}. {receipt.hasLocation ? 'GPS location included.' : 'GPS location unavailable.'}
                  {receipt.workflowStatus === 'submitted' && ' Waiting for LGU acknowledgment.'}
                </p>
              </div>
              <button type="button" className="v-sos-action" onClick={closeAlert}>Close</button>
            </>
          )}
          {phase === 'error' && (
            <>
              <div className="v-sos-status-container" role="alert">
                <div className="v-sos-error-icon" aria-hidden="true">!</div>
                <h2 className="v-sos-countdown-title" id={titleId}>SOS submission unconfirmed</h2>
                <p className="v-sos-countdown-subtitle">
                  Try again. Call emergency services directly if you need immediate help.
                </p>
              </div>
              <div className="v-sos-actions">
                <button type="button" className="v-sos-action" onClick={sendAlert}>Retry SOS</button>
                <button type="button" className="v-sos-action" onClick={closeAlert}>Close</button>
              </div>
            </>
          )}
        </dialog>
      )}
    </>
  );
}
