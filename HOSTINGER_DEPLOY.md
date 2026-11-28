# Hostinger deployment

## Deploy from GitHub

In hPanel, create a **Node.js Web App** and choose **Import your Git repository**. Connect GitHub and select `marlod2cion/TrikeSecure-1-main`.

| Setting | Value |
| --- | --- |
| Framework preset | Other |
| Branch | `main` |
| Node version | `22.x` |
| Root directory | `./` |
| Build command | `npm run build` |
| Package manager | `npm` |
| Output directory | `.` |
| Entry file | `app.js` |
| Start command (if shown) | `npm start` |

Choose **Other** to expose the build command for this full-stack app. Hostinger installs the Express server's runtime dependencies from the root lockfile. Select `npm run build` from the dropdown to install the client dependencies and write the React build to `server/public`. Keep the output directory at `.` so the deployment includes `app.js` and the server files. `app.js` starts Express when a managed launcher loads the entry file with `require()`. Express serves the frontend and `/api` from the same domain. Add the environment variables listed below in hPanel, including an absolute `DOCUMENT_UPLOAD_DIR` outside the deployment directory for persistent uploads.

After the initial deployment, check that auto-deployment is on for `main`. A push to `main` triggers a new build. In hPanel **Deployments**, check that the new deployment shows the pushed commit. Once it succeeds, open the homepage and `/api/ready` to check the frontend and database connection. The existing manually triggered GitHub Actions SSH deployment is a separate path.

## Deploy from a ZIP

## Create the archive

From this project folder, run:

```powershell
npm run package:hostinger
```

On Windows PowerShell, if `npm.ps1` is blocked by the execution policy, use `npm.cmd run package:hostinger` instead. The upload file is `dist-hostinger/trikesecure-hostinger.zip`.

The ZIP has `package.json` and `index.js` at its root, plus the built React app in `public/`. It excludes local `.env` files, `node_modules`, SQL dumps, and uploaded documents. The build uses `/api` on the same domain for browser requests.

## Upload and configure

1. In hPanel, create a **Web App / Node.js website** and choose **Upload your website files**. Upload the ZIP in that deployment flow, not to `public_html` in File Manager. This requires a Hostinger plan that supports Node.js web apps.
2. Choose Node.js 20, 22, or 24. Select **Express.js** if asked for the framework. Set the entry file to `index.js` and the start command to `npm start` if Hostinger does not detect them. The React site is already built, so a build command is unnecessary. Leave the output directory at the detected default; if the form requires one for this server app, use `.` (the ZIP root that contains `index.js`).
3. Enter the environment variables below in Hostinger's deployment settings. Set `DB_PASSWORD` to the password created for the MySQL user. Use `127.0.0.1` for Hostinger MySQL on the same hosting plan.
4. Deploy, then open `https://YOUR_DOMAIN/api/ready`. It should return `{"status":"ready"}` when MySQL is connected and the migration journal is available. Test sign-in on the HTTPS site. As a commuter, open **Scan** and verify a registered tricycle using its QR code, a QR photo, or a search by driver name, body number, or plate number. Select a pickup and destination in **Ride** and confirm that a fare appears before booking. The camera requires browser permission on HTTPS or localhost.

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `CLIENT_ORIGIN` | `https://trikesecure.online,https://www.trikesecure.online` (add the temporary domain as another comma-separated origin while testing there) |
| `SESSION_SECRET` | A new random secret of at least 32 characters |
| `SESSION_COOKIE_SECURE` | `true` |
| `TRUST_PROXY` | `1` when the app is reachable only through one trusted proxy that replaces forwarded headers. Use `0` if clients connect directly. |
| `DB_HOST` | `127.0.0.1` for Hostinger MySQL on the same hosting plan |
| `DB_PORT` | `3306` |
| `DB_NAME` | `u194833956_trikesec` |
| `DB_USER` | `u194833956_trick` |
| `DB_PASSWORD` | The MySQL user's password |
| `SESSION_TABLE` | `user_sessions` |
| `DOCUMENT_UPLOAD_DIR` | Absolute path to a persistent private directory outside the deployment and public web roots |
| `GEOAPIFY_KEY` | Server-side Geoapify API key for address suggestions and reverse lookup. Map pins work with coordinate labels while lookup is unavailable. |

If pins show coordinates instead of an address, check `GEOAPIFY_KEY` in hPanel and the Geoapify project quota and key restrictions. The LGU **Support Operations** screen displays provider outcomes and upstream HTTP status codes.

Do not add a fixed `PORT` unless Hostinger explicitly asks for one; the server reads the port Hostinger assigns and otherwise uses 3000 in production.

Back up the existing database and document directory before deploying. Use `server/schema.sql` only to initialize a fresh database. For a fresh Hostinger database whose name differs from `trikesec`, edit a local copy of the schema to select that database and use the credentials provided by hPanel. The app applies versioned migrations at startup. If the app's database user lacks schema privileges, run `npm run migrate --prefix server` with a database administrator account for that database before starting the new app.

Copy existing files from `server/uploads/driver-documents` to `DOCUMENT_UPLOAD_DIR` before redeploying and preserve their filenames. Confirm a document owner and an LGU reviewer can open an existing document after rollout. Verify that any web server rule for `/uploads` sends document requests to Express so its authorization checks apply. Test database and document restore together in staging before relying on the backups.

For later releases, run the packaging command again, then use **Website Dashboard → Redeploy → Upload new files** to upload the new ZIP.

## Optional demo data for testing

Use the generated synthetic seed against an initialized staging or disposable database.

Run `npm.cmd run seed:hostinger-demo` to create a uniquely named SQL import and a private demo login file in `dist-hostinger/`. In hPanel, open **Databases → Management → Enter phpMyAdmin** for `u194833956_trikesec`, select that database in the left sidebar, then use **Import → Choose File → Go** with only the generated `trikesecure-demo-seed-*.sql` file. Back up the existing database first. The import adds four demo accounts and linked TODA, driver, tricycle, franchise, ride, rating, and complaint rows. Importing the same file twice skips the existing demo rows.

The generated `trikesecure-demo-accounts-*.txt` contains the login emails and random passwords. Keep it private and do not upload it to the website. The demo records use document path placeholders and do not contain real identity documents. Remove the demo accounts and records after testing, especially the LGU admin account.
