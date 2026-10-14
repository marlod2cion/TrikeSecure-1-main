# TrikeSecure frontend

React 19 + Vite 7 frontend for the commuter, driver, TODA president, and LGU dashboards. See the [project README](../README.md) for features, database setup, approval workflows, and backend configuration.

## Run locally

Use Node.js matching `^20.19.0 || >=22.12.0`. From the project root, install all dependencies and configure the database/backend as described in the project README:

```powershell
npm install
npm run install:all
```

Copy `client/.env.example` to `client/.env` if it does not exist, then start both processes from the project root:

```powershell
npm run dev
```

The frontend opens at `http://localhost:5173`; the API runs at `http://localhost:5000`. Vite requires port 5173 to be free. On Windows, use `npm.cmd` if PowerShell blocks `npm.ps1`.

## Commands

Run these from `client/`:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite with hot reload. |
| `npm run lint` | Run ESLint. |
| `npm run build` | Build the frontend into `dist/`. |
| `npm run preview` | Preview the built frontend; the backend must run separately. |

## Environment

| Variable | Purpose |
| --- | --- |
| `VITE_API_URL` | API base URL. The example uses `http://localhost:5000/api`; the code defaults to `/api`. |
| `VITE_GEOAPIFY_REVERSE_KEY` | Browser key for the commuter view's direct reverse-geocoding request. |
| `VITE_STADIA_API_KEY` | Optional key for dark map tiles. |

Vite's development server proxies `/api` to `http://localhost:5000`. Its preview server does not have that proxy, so a build using `/api` needs a server that serves both the frontend and API, such as the Hostinger package. Alternatively, build with an explicit backend URL and configure its allowed frontend origin.

Frontend environment values are visible in the browser. Use provider restrictions for browser keys and keep backend secrets out of `VITE_` variables. Restart Vite after local changes and rebuild to update production values. The backend's separate `GEOAPIFY_KEY` powers its geocoding proxies.

## Source layout

- `src/App.jsx`: selects the current view and renders the shared map.
- `src/contexts/AppContext.jsx`: shared application state.
- `src/pages/`: login, commuter, driver, and admin views.
- `src/components/`: shared controls and role-specific tabs, onboarding forms, and tours.
- `src/services/api.js`: API helpers used by the active dashboards.
- `src/utils/`: license OCR, ride calculations, and translations.
- `src/styles/`: shared and component styles.

Maps use Leaflet/React Leaflet. QR scanning uses html5-qrcode; license OCR uses Tesseract.js; driver identity PDFs use jsPDF. Camera and location features require browser permission and localhost or HTTPS. Map tiles, geocoding, and routing require network access.

For deployment, run `npm run package:hostinger` from the project root and follow [HOSTINGER_DEPLOY.md](../HOSTINGER_DEPLOY.md). That command builds with `VITE_API_URL=/api` and packages the frontend with the Express server.
