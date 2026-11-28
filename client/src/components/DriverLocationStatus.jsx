import { useApp } from '../contexts/AppContext';

export default function DriverLocationStatus({ location, state, darkMode = false }) {
  const { t } = useApp();
  const color = state === 'live'
    ? (darkMode ? 'text-emerald-300' : 'text-emerald-700')
    : (darkMode ? 'text-amber-300' : 'text-amber-800');
  return (
    <p className={`text-xs font-semibold ${color}`}>
      {t('driver-location-' + state)}
      {location?.updatedAt && (
        <>
          {' · ' + t('driver-location-last-update') + ' '}
          <time dateTime={location.updatedAt}>
            {new Date(location.updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}
          </time>
        </>
      )}
    </p>
  );
}
