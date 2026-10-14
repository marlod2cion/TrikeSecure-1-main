import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { buildExtraDemoSql } from './demo-extra-data.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputRoot = path.join(root, 'dist-hostinger');
const require = createRequire(import.meta.url);
const bcrypt = require(path.join(root, 'server', 'node_modules', 'bcrypt'));

const id = randomBytes(4).toString('hex');
const roles = ['lgu', 'president', 'driver', 'commuter'];
const passwordFor = () => `${randomBytes(18).toString('base64url')}!A1`;
const accounts = Object.fromEntries(await Promise.all(roles.map(async (role) => {
  const password = passwordFor();
  return [role, {
    username: `demo_${role}_${id}`,
    email: `demo.${role}.${id}@example.invalid`,
    password,
    hash: await bcrypt.hash(password, 12),
  }];
})));

const sqlString = (value) => `'${String(value).replaceAll("'", "''")}'`;
const user = (role) => accounts[role];
const todaCode = `DEMO-${id}`;
const todaName = `TrikeSecure Demo TODA ${id}`;
const plate = `DEMO-PLATE-${id}`;
const pickup = `Demo Nasugbu Plaza ${id}`;
const complaint = `Demo only (${id}): sample route complaint for testing.`;
const documentPlaceholder = '/uploads/demo-only-document-not-provided.pdf';

const accountSql = [
  ['lgu', 'Demo LGU Officer', 'lgu'],
  ['president', 'Demo TODA President', 'driver'],
  ['driver', 'Demo Tricycle Driver', 'driver'],
  ['commuter', 'Demo Commuter', 'commuter'],
].map(([key, fullName, role]) => {
  const record = user(key);
  return `INSERT INTO users (full_name, username, email, password, role, status)
SELECT ${sqlString(fullName)}, ${sqlString(record.username)}, ${sqlString(record.email)}, ${sqlString(record.hash)}, ${sqlString(role)}, 'active'
FROM DUAL
WHERE NOT EXISTS (
  SELECT 1 FROM users WHERE username = ${sqlString(record.username)} OR email = ${sqlString(record.email)}
);`;
}).join('\n\n');

const sql = `-- TrikeSecure additive demo data: ${id}
-- In phpMyAdmin, select the existing Hostinger database before importing this file.
-- Requires the current TrikeSecure tables. This file does not CREATE, DROP, or USE a database.
-- Demo document links are placeholders; no identity documents are included.
-- Re-importing this same file skips rows that already exist.

START TRANSACTION;

${accountSql}

SET @demo_lgu_id = (SELECT user_id FROM users WHERE username = ${sqlString(user('lgu').username)} AND email = ${sqlString(user('lgu').email)} AND role = 'lgu' LIMIT 1);
SET @demo_president_id = (SELECT user_id FROM users WHERE username = ${sqlString(user('president').username)} AND email = ${sqlString(user('president').email)} AND role = 'driver' LIMIT 1);
SET @demo_driver_user_id = (SELECT user_id FROM users WHERE username = ${sqlString(user('driver').username)} AND email = ${sqlString(user('driver').email)} AND role = 'driver' LIMIT 1);
SET @demo_commuter_id = (SELECT user_id FROM users WHERE username = ${sqlString(user('commuter').username)} AND email = ${sqlString(user('commuter').email)} AND role = 'commuter' LIMIT 1);

INSERT INTO todas (
  toda_name, toda_code, president_user_id, barangay, municipality, route_description,
  letter_of_intent_document, officers_list_document, barangay_approval_document,
  status, reviewed_at, reviewed_by_user_id, approved_at
)
SELECT ${sqlString(todaName)}, ${sqlString(todaCode)}, @demo_president_id,
  'Wawa', 'Nasugbu', 'Demo route around Nasugbu town center',
  ${sqlString(documentPlaceholder)}, ${sqlString(documentPlaceholder)}, ${sqlString(documentPlaceholder)},
  'approved', NOW(), @demo_lgu_id, NOW()
FROM DUAL
WHERE @demo_president_id IS NOT NULL AND @demo_lgu_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM todas WHERE toda_code = ${sqlString(todaCode)});

SET @demo_toda_id = (SELECT toda_id FROM todas WHERE toda_code = ${sqlString(todaCode)} LIMIT 1);

INSERT INTO drivers (
  user_id, toda_id, membership_role, membership_status, license_number,
  license_expiry_date, driver_license_document, valid_id_document,
  membership_applied_at, membership_reviewed_at, membership_reviewed_by_user_id
)
SELECT @demo_president_id, @demo_toda_id, 'president', 'approved', ${sqlString(`DEMO-LIC-P-${id}`)},
  DATE_ADD(CURDATE(), INTERVAL 3 YEAR), ${sqlString(documentPlaceholder)}, ${sqlString(documentPlaceholder)},
  NOW(), NOW(), @demo_lgu_id
FROM DUAL
WHERE @demo_president_id IS NOT NULL AND @demo_toda_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM drivers WHERE user_id = @demo_president_id);

INSERT INTO drivers (
  user_id, toda_id, membership_role, membership_status, license_number,
  license_expiry_date, driver_license_document, valid_id_document,
  membership_applied_at, membership_reviewed_at, membership_reviewed_by_user_id
)
SELECT @demo_driver_user_id, @demo_toda_id, 'member', 'approved', ${sqlString(`DEMO-LIC-D-${id}`)},
  DATE_ADD(CURDATE(), INTERVAL 3 YEAR), ${sqlString(documentPlaceholder)}, ${sqlString(documentPlaceholder)},
  NOW(), NOW(), @demo_president_id
FROM DUAL
WHERE @demo_driver_user_id IS NOT NULL AND @demo_toda_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM drivers WHERE user_id = @demo_driver_user_id);

SET @demo_driver_id = (SELECT driver_id FROM drivers WHERE user_id = @demo_driver_user_id LIMIT 1);

INSERT INTO tricycles (
  driver_id, toda_id, body_number, plate_number, make_model, color, qr_code_value, status
)
SELECT @demo_driver_id, @demo_toda_id, ${sqlString(`DEMO-${id}`)}, ${sqlString(plate)},
  'Demo tricycle', 'Blue', ${sqlString(`DEMO-QR-${id}`)}, 'pending'
FROM DUAL
WHERE @demo_driver_id IS NOT NULL AND @demo_toda_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM tricycles WHERE plate_number = ${sqlString(plate)});

SET @demo_tricycle_id = (SELECT tricycle_id FROM tricycles WHERE plate_number = ${sqlString(plate)} LIMIT 1);

INSERT INTO franchises (
  tricycle_id, status, toda_certificate_document, or_cr_document, insurance_document,
  issue_date, expiry_date, lgu_reference_no, reviewed_at, reviewed_by_user_id, remarks
)
SELECT @demo_tricycle_id, 'approved', ${sqlString(documentPlaceholder)},
  ${sqlString(documentPlaceholder)}, ${sqlString(documentPlaceholder)},
  CURDATE(), DATE_ADD(CURDATE(), INTERVAL 1 YEAR), ${sqlString(`DEMO-FR-${id}`)},
  NOW(), @demo_lgu_id, 'Demo only: not a real franchise approval.'
FROM DUAL
WHERE @demo_tricycle_id IS NOT NULL AND @demo_lgu_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM franchises WHERE lgu_reference_no = ${sqlString(`DEMO-FR-${id}`)});

INSERT INTO fare_settings (base_fare, base_distance_km, per_km_rate)
SELECT 20.00, 3.00, 0.50 FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM fare_settings);

INSERT INTO ride_requests (
  commuter_id, pickup_location, dropoff_location, pickup_lat, pickup_lng,
  dropoff_lat, dropoff_lng, fare_amount, request_time, accepted_at,
  arrived_at, started_at, completed_at, assigned_driver_id, status
)
SELECT @demo_commuter_id, ${sqlString(pickup)}, 'Demo Nasugbu Public Market',
  14.07280000, 120.63220000, 14.06970000, 120.63360000, 45.00,
  NOW() - INTERVAL 2 HOUR, NOW() - INTERVAL 110 MINUTE,
  NOW() - INTERVAL 105 MINUTE, NOW() - INTERVAL 100 MINUTE,
  NOW() - INTERVAL 85 MINUTE, @demo_driver_id, 'completed'
FROM DUAL
WHERE @demo_commuter_id IS NOT NULL AND @demo_driver_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM ride_requests WHERE pickup_location = ${sqlString(pickup)});

SET @demo_ride_id = (SELECT request_id FROM ride_requests WHERE pickup_location = ${sqlString(pickup)} LIMIT 1);

INSERT INTO ride_ratings (request_id, driver_id, commuter_id, rating_value, feedback)
SELECT @demo_ride_id, @demo_driver_id, @demo_commuter_id, 5,
  'Demo only: sample positive rating.'
FROM DUAL
WHERE @demo_ride_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM ride_ratings WHERE request_id = @demo_ride_id);

INSERT INTO complaints (
  commuter_id, tricycle_id, driver_id, complaint_type, description, status
)
SELECT @demo_commuter_id, @demo_tricycle_id, @demo_driver_id,
  'Demo complaint', ${sqlString(complaint)}, 'pending'
FROM DUAL
WHERE @demo_commuter_id IS NOT NULL AND @demo_tricycle_id IS NOT NULL AND @demo_driver_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM complaints WHERE description = ${sqlString(complaint)});

COMMIT;

${buildExtraDemoSql(id)}

SELECT ${sqlString(id)} AS demo_seed_id,
  @demo_lgu_id AS lgu_user_id,
  @demo_president_id AS president_user_id,
  @demo_driver_id AS driver_id,
  @demo_commuter_id AS commuter_user_id,
  @demo_toda_id AS toda_id,
  @demo_tricycle_id AS tricycle_id,
  @demo_ride_id AS completed_ride_id;
`;

const credentials = `TrikeSecure demo accounts (${id})\n\n` +
  roles.map((role) => `${role.toUpperCase()}\nEmail: ${user(role).email}\nPassword: ${user(role).password}\n`).join('\n') +
  '\nKeep these credentials private. These accounts have real access, including an LGU admin account. Delete the demo records after testing.\n';

fs.mkdirSync(outputRoot, { recursive: true });
const sqlPath = path.join(outputRoot, `trikesecure-demo-seed-${id}.sql`);
const credentialsPath = path.join(outputRoot, `trikesecure-demo-accounts-${id}.txt`);
fs.writeFileSync(sqlPath, sql, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
fs.writeFileSync(credentialsPath, credentials, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
console.log(`SQL import: ${sqlPath}`);
console.log(`Private demo logins: ${credentialsPath}`);
