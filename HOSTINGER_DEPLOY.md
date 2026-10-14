# Hostinger ZIP deployment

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
3. Enter the environment variables below in Hostinger's deployment settings. Set `DB_PASSWORD` to the password created for the MySQL user; it is not visible in the screenshot. Hostinger usually uses `localhost` as the MySQL host; confirm it in hPanel if the connection fails.
4. Deploy, then open `https://YOUR_DOMAIN/api/health`. It should return JSON with `"status":"OK"`. Open the homepage and a nested route directly, then test sign in and a database backed action.

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `CLIENT_ORIGIN` | `https://trikesecure.online` (add the temporary domain as a comma separated origin while testing there) |
| `SESSION_SECRET` | A new random secret of at least 32 characters |
| `SESSION_COOKIE_SECURE` | `true` |
| `DB_HOST` | `localhost` (or the host shown in hPanel) |
| `DB_PORT` | `3306` |
| `DB_NAME` | `u194833956_trikesec` |
| `DB_USER` | `u194833956_trick` |
| `DB_PASSWORD` | The MySQL user's password |
| `SESSION_TABLE` | `user_sessions` |
| `GEOAPIFY_KEY` | Optional server side geocoding key, if those features are used |

Do not add a fixed `PORT` unless Hostinger explicitly asks for one; the server reads the port Hostinger assigns and otherwise uses 3000 in production.

The existing database in hPanel shows data. Check its tables in phpMyAdmin before deploying. Do **not** import `server/schema.sql` into it: that script drops existing tables and selects the local database name `trikesec`. The ZIP does not import or modify database tables.

Driver documents stored under `server/uploads` are also outside the ZIP. Back up existing uploaded documents and plan persistent storage for future documents; Hostinger says files managed by Node.js deployments can be overwritten on redeploy. If `trikesecure.online` is already assigned to another Hostinger website, test the Node app on a temporary domain first. Hostinger's instructions say an existing website must be removed before reusing its domain, and removal can delete its files and databases, so download a full backup before changing that website.

For later releases, run the packaging command again, then use **Website Dashboard → Redeploy → Upload new files** to upload the new ZIP.

## Optional demo data for testing

If the selected Hostinger database is empty, import `trikesec (2).sql` to create the tables and add six users (the two original commuter accounts plus four demo accounts), one TODA, two drivers, five tricycles, five franchises, three rides, two ratings, and one complaint. Four tricycles have approved franchises; one is pending. Select `u194833956_trikesec` in phpMyAdmin before importing. This file creates tables and is only for an empty database. It no longer creates or switches to a local database named `trikesec`.

If the selected Hostinger database already has the TrikeSecure tables, use the additive demo seed below instead.

If you already imported demo seed `fbf667ac`, import `dist-hostinger/trikesecure-more-demo-data-fbf667ac.sql` to add four tricycles, their franchise records, two completed rides, and a rating. You can reimport this file without creating duplicate sample records. If you have not imported that seed yet, import the updated `trikesecure-demo-seed-fbf667ac.sql` instead; it includes the extra data.

Run `npm.cmd run seed:hostinger-demo` to create a uniquely named SQL import and a private demo login file in `dist-hostinger/`. In hPanel, open **Databases → Management → Enter phpMyAdmin** for `u194833956_trikesec`, select that database in the left sidebar, then use **Import → Choose File → Go** with only the generated `trikesecure-demo-seed-*.sql` file. Back up the existing database first. The import adds four demo accounts and linked TODA, driver, tricycle, franchise, ride, rating, and complaint rows. Importing the same file twice skips the existing demo rows.

The generated `trikesecure-demo-accounts-*.txt` contains the login emails and random passwords. Keep it private and do not upload it to the website. The demo records use document path placeholders and do not contain real identity documents. Remove the demo accounts and records after testing, especially the LGU admin account.
