export default function BookingTripPreview({ route, quote, retryQuote, darkMode, t }) {
  const road = route?.routeType === 'road';
  const panel = darkMode ? 'border-slate-700 bg-slate-900 text-slate-100' : 'border-slate-200 bg-slate-50 text-slate-950';
  const muted = darkMode ? 'text-slate-300' : 'text-slate-600';

  return (
    <section aria-label={t('commuter-trip-preview')} aria-live="polite" className={'mb-4 space-y-3 rounded-xl border p-4 ' + panel}>
      {route ? (
        <div>
          <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm font-bold">
            <span>{t(road ? 'commuter-road-distance' : 'commuter-direct-distance')} · {(route.distanceMeters / 1000).toFixed(1)} km</span>
            {road && <span>{t('commuter-estimated-time')} · {Math.ceil(route.durationSeconds / 60)} {t('commuter-minutes')}</span>}
          </div>
          {!road && <p className={'mt-1 text-xs ' + muted}>{t('commuter-road-unavailable')}</p>}
        </div>
      ) : (
        <p className={'text-sm ' + muted}>{t('commuter-checking-route')}</p>
      )}

      <div className={'border-t pt-3 ' + (darkMode ? 'border-slate-700' : 'border-slate-200')}>
        {quote?.status === 'ready' ? (
          <>
            <div className="flex items-baseline justify-between gap-3 font-bold">
              <span>{t('commuter-fare-quote')}</span>
              <strong className="text-xl" data-testid="fare-quote">₱{quote.fareAmount.toFixed(2)}</strong>
            </div>
            <p className={'mt-1 text-xs ' + muted}>{t('commuter-fare-basis')}</p>
          </>
        ) : quote ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{t(quote.status === 'expired' ? 'commuter-quote-expired' : quote.messageKey || 'commuter-quote-unavailable')}</span>
            <button type="button" onClick={retryQuote} className={'rounded-md px-2 py-1 font-bold underline ' + (darkMode ? 'text-blue-300' : 'text-blue-700')}>
              {t('commuter-refresh-quote')}
            </button>
          </div>
        ) : (
          <p className={'text-sm ' + muted}>{t('commuter-checking-fare')}</p>
        )}
      </div>
    </section>
  );
}
