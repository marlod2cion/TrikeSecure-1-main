# TrikeSecure

TrikeSecure is a tricycle transport and safety web application for Nasugbu. It connects commuters, drivers, TODA presidents, and LGU administrators through a React frontend, an Express API, and MySQL/MariaDB.

## Current features

| User | Features |
| --- | --- |
| Commuter | Register and sign in, search pickup and destination locations, request and cancel rides, follow ride status and driver location, scan driver QR codes, view ride history, submit ratings and complaints, and send SOS alerts. |
| Driver | Apply for TODA membership, upload supporting documents, apply for a tricycle franchise, accept nearby ride requests, mark arrival/start/completion, share ride location, view ride history and fuel prices, and download a QR identity card as a PDF. |
| TODA president | Submit a TODA application and review driver membership requests through the driver dashboard. |
| LGU administrator | Review TODA and franchise applications, inspect drivers and tricycles, monitor live rides, review ratings, resolve complaints and SOS alerts, and manage fare settings. |

The frontend also includes onboarding tours, English/Filipino language controls, dark mode, and license image OCR to help fill in license details. Review OCR results before submitting an application.

### Driver approval flow

1. A driver can apply to an approved TODA, or submit a new TODA application for LGU review.
2. The TODA president reviews membership applications.
3. An approved member submits tricycle details and franchise documents for LGU review.
4. Ride operations become available after membership, tricycle, and franchise approval.

Self-registration supports commuter and driver accounts. LGU accounts must already exist in the database; public registration does not create administrators. A TODA president uses a driver account associated with their TODA.

## Project structure

```text
TrikeSecure-1-main/
├── client/                  # React 19 + Vite 7 frontend
│   └── src/
│       ├── components/      # Shared, commuter, driver, and admin components
│       ├── contexts/        # App state, language, theme, and session handling
│       ├── pages/           # Login and role-specific dashboards
│       ├── services/        # Frontend API helpers
│       └── utils/           # OCR, translations, and ride calculations
├── server/                  # Express 5 API
│   ├── auth/                # Session authentication and role checks
│   ├── routes/              # API endpoints
│   ├── services/            # Driver onboarding and access state
│   ├── uploads/             # Locally stored uploaded documents
│   ├── schema.sql           # Database reset and schema creation
│   └── .env.example         # Backend configuration template
├── scripts/                 # Hostinger packaging and demo SQL generation
└── HOSTINGER_DEPLOY.md       # Deployment and demo-data instructions
```

## Local setup

### Requirements

- Node.js compatible with the locked Vite version: `^20.19.0 || >=22.12.0`.
- npm and a running MySQL or MariaDB server, such as the one supplied by Laragon.
- A browser with camera and location permissions for QR scanning and location features. Use localhost or HTTPS for these browser APIs.

### 1. Install dependencies

Run from the project root:

```powershell
npm install
npm run install:all
```

On Windows, use `npm.cmd` instead of `npm` if PowerShell blocks `npm.ps1`.

### 2. Configure the environment

Copy the templates only if the corresponding `.env` files do not already exist:

```powershell
Copy-Item server/.env.example server/.env
Copy-Item client/.env.example client/.env
```

Edit `server/.env` with your database credentials and a strong, unique `SESSION_SECRET`. The default local database name is `trikesec`. The client template uses `VITE_API_URL=/api`. Vite proxies requests to the local Express server, and production serves the frontend and API on the same origin.

### 3. Initialize a fresh local database

**`server/schema.sql` is a reset script: it drops existing TrikeSecure tables and their data. Use it only for a fresh or disposable local database, or after taking a backup.** It creates and selects the database named `trikesec`.

Import it through your database manager, or run this inside the MySQL command-line client from the project root:

```sql
SOURCE server/schema.sql;
```

Register commuter and driver accounts through the app after importing. For optional demo accounts, including an LGU account, follow the demo-data instructions in [HOSTINGER_DEPLOY.md](HOSTINGER_DEPLOY.md#optional-demo-data-for-testing).

### 4. Start the application

```powershell
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend: `http://localhost:5000`
- Health endpoint: `http://localhost:5000/api/health`
- Database readiness: `http://localhost:5000/api/ready`

The server applies pending database migrations before listening. Use `/api/health` for HTTP liveness and `/api/ready` for database readiness. Readiness returns HTTP 503 when the database check fails.

To run each process separately, use `npm run dev:server` and `npm run dev:client` in separate terminals. Vite uses port 5173 with `strictPort` enabled, so free that port if startup reports that it is occupied.

## Configuration

Use [server/.env.example](server/.env.example) as the backend configuration template.

| Backend variable | Purpose |
| --- | --- |
| `PORT` | API port; defaults to 5000 in development and 3000 in production. Hosting platforms can supply it. |
| `NODE_ENV` | `development` locally or `production` when deployed. |
| `CLIENT_ORIGIN` | Comma-separated allowed frontend origins. Include the protocol and port where applicable. |
| `TRUST_PROXY` | Number of trusted reverse proxy hops. Defaults to `0` for direct access. |
| `SESSION_SECRET` | Unique session-signing secret; production requires at least 32 characters. |
| `SESSION_COOKIE_SECURE` | `false` for local HTTP; `true` for production HTTPS. |
| `BCRYPT_SALT_ROUNDS` | Password hashing cost, from 10 to 15; defaults to 12. |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Database connection settings. Production requires a nonempty database password. |
| `SESSION_TABLE` | MySQL session table; defaults to `user_sessions`. |
| `DOCUMENT_UPLOAD_DIR` | Private directory for driver documents. Defaults to `server/uploads/driver-documents` locally. Set an absolute path to persistent storage in production. |
| `GEOAPIFY_KEY` | Key for the server's Geoapify location search and reverse-geocoding proxies; add it when using those features. |

Frontend variables belong in `client/.env` and are read at development startup or build time:

| Frontend variable | Purpose |
| --- | --- |
| `VITE_API_URL` | API base URL. Defaults to `/api`; Vite proxies `/api` to the local backend. The Hostinger packaging script builds with `/api`. |
| `VITE_STADIA_API_KEY` | Optional key used by the dark map tile layer. |

Values prefixed with `VITE_` are included in browser code. Use browser-appropriate keys with provider restrictions, and keep database credentials and session secrets in the backend environment. Restart Vite after changing local environment values; rebuild to change a deployed frontend.

## API overview

Authentication uses a session cookie stored in MySQL. Frontend API requests include credentials. Access to protected endpoints depends on the signed-in user's role and approval state.

| Route or prefix | Purpose |
| --- | --- |
| `/api/auth` | Register, login, logout, and session user (`/me`). |
| `/api/driver` | Onboarding, TODA references and applications, membership reviews, and franchise applications. |
| `/api/rides` | Ride requests, nearby requests, acceptance, status transitions, driver location, and histories. |
| `/api/scan/qr/:value` | Driver lookup by QR value. |
| `/api/admin` | Overview, TODA/driver/franchise review, ride monitoring, complaints, SOS alerts, and ratings. |
| `/api/complaints`, `/api/ratings`, `/api/sos` | Complaint submission/history, ride ratings, and SOS submission/history. |
| `/api/profile` | Profile details and password updates. |
| `/api/fare`, `/api/fuel/prices` | Fare configuration/history and fuel-price snapshots. |
| `/api/geocode/search`, `/api/geocode/reverse`, `/api/route` | Location lookup and route proxies. |
| `/api/support/contact`, `/api/support/cases` | Submit a support request and view your recent cases by reference and status. |
| `/api/admin/support/cases`, `/api/admin/map-services` | LGU case queue and map provider activity. |
| `/api/health` | HTTP server health response. |

See [server/routes](server/routes) and [server/index.js](server/index.js) for methods, request fields, and access checks.

## Development checks

```powershell
npm run lint --prefix client
npm run build --prefix client
npm test --prefix server
```

The frontend build is written to `client/dist`. `npm run preview --prefix client` previews that build; it does not start the backend or provide Vite's development API proxy. Supply a reachable API URL at build time or preview the packaged server for same-origin API requests.

The [quality workflow](.github/workflows/quality.yml) creates a disposable MySQL database and synthetic accounts, then runs lint, the production build, API regression tests, and Selenium browser tests. Production deployment requires the same checks to pass. For local integration and browser tests, use a disposable database seeded with `npm run seed:hostinger-demo` and point `QA_ACCOUNTS_FILE` at the generated synthetic account file. Run `npm run test:e2e --prefix client` after building with `VITE_API_URL=/api`. Selenium runs Chrome headlessly and uses [Selenium Manager](https://www.selenium.dev/documentation/selenium_manager/) to find or download ChromeDriver. Set `CHROME_PATH` or `CHROMEDRIVER_PATH` to use a specific local executable.

Map tiles, Geoapify search, OSRM routing, and fuel-price retrieval require external network access. Ride updates use polling, and driver location depends on browser location permission. Document downloads require authorization. Back up the private document directory alongside the database and test restoring both in staging.

Location search and route requests require an active session. Production rate limits apply to map calls, support case submissions, driver searches, and account changes. Changing the sign-in email or password requires the current password and signs out other sessions. Users with an older session will sign in again after this update.

Location search prioritizes Nasugbu and shows verified local landmarks while Geoapify is unavailable. Riders can also choose a pickup or destination on the map. Search accepts 2–160 characters and a result limit of 1–10. A successful empty search returns an empty feature collection. Address search reports `GEOCODING_UNAVAILABLE` when Geoapify fails. Reverse geocoding returns `source: "coordinates"` with an empty feature collection when Geoapify is unconfigured or unavailable. Pickup and destination pins are usable immediately, and an address replaces the coordinate label when available. The route API accepts up to 16 valid waypoints.

The route API returns geometry, route type, and distance in meters. It returns estimated travel time in seconds for road routes and `null` for the straight-line fallback. Commuter booking uses `POST /api/rides/quote` to preview the server-calculated fare. A quote is valid for five minutes and applies to the commuter and the selected pickup and dropoff coordinates. Fare rules continue to use straight-line distance.

The commuter and LGU live ride screens show the time of the driver's last GPS fix. A fix is marked stale at 30 seconds and its coordinates are hidden at two minutes. The server keeps one fix per driver and deletes it when their last active ride completes.

Commuters and drivers can create a case under **Account → Support** and use its reference to check the status. LGU staff can find and resolve cases under **Support Operations**. The same screen shows Geoapify and OSRM request counts and the last request outcome and timing for the current server process. Provider metrics contain outcomes and timings and reset when that process restarts.

## Hostinger deployment and demo data

```powershell
npm run package:hostinger
```

This builds the frontend with `/api` and creates `dist-hostinger/trikesecure-hostinger.zip`, containing the Express server and built frontend in `public/`. Packaging requires a `tar` executable with ZIP support. The archive excludes local environment files, dependencies, SQL dumps, and uploaded documents.

```powershell
npm run seed:hostinger-demo
```

This generates an additive demo SQL file and a separate private login file in `dist-hostinger/`; it does not import data automatically. The generated demo documents are placeholders.

Follow [HOSTINGER_DEPLOY.md](HOSTINGER_DEPLOY.md) for hosting configuration, database import precautions, persistent uploads, and demo account handling. Keep the generated login file private and remove demo records after testing.
