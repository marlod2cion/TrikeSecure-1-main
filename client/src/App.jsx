import { lazy, Suspense, useRef } from 'react';
import { AppProvider, useApp } from './contexts/AppContext';
import LoginView from './pages/LoginView';

const MapBackground = lazy(() => import('./components/MapBackground'));
const DriverView = lazy(() => import('./pages/DriverView'));
const CommuterView = lazy(() => import('./pages/CommuterView'));
const AdminLogin = lazy(() => import('./pages/AdminLogin'));
const AdminView = lazy(() => import('./pages/AdminView'));

function AppInner() {
  const { view } = useApp();
  const mapRef = useRef(null);

  return (
    <Suspense fallback={<p className="p-6 text-sm font-semibold" role="status">Loading…</p>}>
      {/* Map always rendered in background once logged in to mobile app */}
      {!['login', 'admin-login', 'admin-dashboard'].includes(view) && <MapBackground mapRef={mapRef} />}

      {view === 'login'    && <LoginView />}
      {view === 'driver'   && <DriverView mapRef={mapRef} />}
      {view === 'commuter' && <CommuterView mapRef={mapRef} />}
      {view === 'admin-login' && <AdminLogin />}
      {view === 'admin-dashboard' && <AdminView />}
    </Suspense>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppInner />
    </AppProvider>
  );
}

