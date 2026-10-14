// Extra sample records for an existing TrikeSecure demo seed.
export function buildExtraDemoSql(id) {
  if (!/^[0-9a-f]{8}$/.test(id)) throw new Error('Expected an 8-character demo seed ID');

  const tricycles = [
    { code: 'P1', owner: 'president', model: 'Bajaj RE', color: 'Red', approved: true },
    { code: 'D2', owner: 'driver', model: 'TVS King', color: 'Yellow', approved: true },
    { code: 'D3', owner: 'driver', model: 'Bajaj RE', color: 'Green', approved: true },
    { code: 'P2', owner: 'president', model: 'Piaggio Ape', color: 'White', approved: false },
  ];

  const tricycleSql = tricycles.map(({ code, owner, model, color, approved }) => {
    const driver = owner === 'president' ? '@demo_president_driver_id' : '@demo_driver_id';
    const plate = `DEMO-PLATE-${code}-${id}`;
    const body = `DEMO-${id}-${code}`;
    const qr = `DEMO-QR-${code}-${id}`;
    const ref = `DEMO-FR-${code}-${id}`;
    return `INSERT INTO tricycles (
  driver_id, toda_id, body_number, plate_number, make_model, color, qr_code_value, status
)
SELECT ${driver}, @demo_toda_id, '${body}', '${plate}', '${model}', '${color}', '${qr}', 'pending'
FROM DUAL
WHERE ${driver} IS NOT NULL AND @demo_toda_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM tricycles WHERE plate_number = '${plate}');

SET @demo_extra_tricycle_id = (SELECT tricycle_id FROM tricycles WHERE plate_number = '${plate}' LIMIT 1);

INSERT INTO franchises (
  tricycle_id, status, toda_certificate_document, or_cr_document, insurance_document,
  issue_date, expiry_date, lgu_reference_no, reviewed_at, reviewed_by_user_id, remarks
)
SELECT @demo_extra_tricycle_id, '${approved ? 'approved' : 'pending'}',
  '/uploads/demo-only-document-not-provided.pdf',
  '/uploads/demo-only-document-not-provided.pdf',
  '/uploads/demo-only-document-not-provided.pdf',
  ${approved ? `CURDATE(), DATE_ADD(CURDATE(), INTERVAL 1 YEAR), '${ref}', NOW(), @demo_lgu_id` : 'NULL, NULL, NULL, NULL, NULL'},
  'Demo only: no real franchise documents or approval.'
FROM DUAL
WHERE @demo_extra_tricycle_id IS NOT NULL ${approved ? 'AND @demo_lgu_id IS NOT NULL ' : ''}
  AND NOT EXISTS (SELECT 1 FROM franchises WHERE tricycle_id = @demo_extra_tricycle_id);`;
  }).join('\n\n');

  return `-- More TrikeSecure demo data for seed ${id}.
-- Select the existing database in phpMyAdmin before importing.
-- Requires the original ${id} demo users, drivers, and TODA.
-- All document paths are placeholders. Re-importing skips existing sample rows.

START TRANSACTION;

SET @demo_lgu_id = (SELECT user_id FROM users WHERE username = 'demo_lgu_${id}' AND role = 'lgu' LIMIT 1);
SET @demo_president_user_id = (SELECT user_id FROM users WHERE username = 'demo_president_${id}' AND role = 'driver' LIMIT 1);
SET @demo_driver_user_id = (SELECT user_id FROM users WHERE username = 'demo_driver_${id}' AND role = 'driver' LIMIT 1);
SET @demo_commuter_id = (SELECT user_id FROM users WHERE username = 'demo_commuter_${id}' AND role = 'commuter' LIMIT 1);
SET @demo_toda_id = (SELECT toda_id FROM todas WHERE toda_code = 'DEMO-${id}' LIMIT 1);
SET @demo_president_driver_id = (SELECT driver_id FROM drivers WHERE user_id = @demo_president_user_id AND toda_id = @demo_toda_id LIMIT 1);
SET @demo_driver_id = (SELECT driver_id FROM drivers WHERE user_id = @demo_driver_user_id AND toda_id = @demo_toda_id LIMIT 1);

${tricycleSql}

INSERT INTO ride_requests (
  commuter_id, pickup_location, dropoff_location, pickup_lat, pickup_lng,
  dropoff_lat, dropoff_lng, fare_amount, request_time, accepted_at,
  arrived_at, started_at, completed_at, assigned_driver_id, status
)
SELECT @demo_commuter_id, 'Demo extra ${id}: Nasugbu Plaza', 'Demo Barangay Wawa',
  14.07280000, 120.63220000, 14.07500000, 120.62600000, 38.00,
  NOW() - INTERVAL 1 DAY, NOW() - INTERVAL 1 DAY + INTERVAL 5 MINUTE,
  NOW() - INTERVAL 1 DAY + INTERVAL 10 MINUTE,
  NOW() - INTERVAL 1 DAY + INTERVAL 12 MINUTE,
  NOW() - INTERVAL 1 DAY + INTERVAL 35 MINUTE,
  @demo_president_driver_id, 'completed'
FROM DUAL
WHERE @demo_commuter_id IS NOT NULL AND @demo_president_driver_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM ride_requests WHERE pickup_location = 'Demo extra ${id}: Nasugbu Plaza');

INSERT INTO ride_requests (
  commuter_id, pickup_location, dropoff_location, pickup_lat, pickup_lng,
  dropoff_lat, dropoff_lng, fare_amount, request_time, accepted_at,
  arrived_at, started_at, completed_at, assigned_driver_id, status
)
SELECT @demo_commuter_id, 'Demo extra ${id}: Public Market', 'Demo Nasugbu Hospital',
  14.06970000, 120.63360000, 14.07730000, 120.62890000, 52.00,
  NOW() - INTERVAL 3 DAY, NOW() - INTERVAL 3 DAY + INTERVAL 4 MINUTE,
  NOW() - INTERVAL 3 DAY + INTERVAL 8 MINUTE,
  NOW() - INTERVAL 3 DAY + INTERVAL 10 MINUTE,
  NOW() - INTERVAL 3 DAY + INTERVAL 38 MINUTE,
  @demo_driver_id, 'completed'
FROM DUAL
WHERE @demo_commuter_id IS NOT NULL AND @demo_driver_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM ride_requests WHERE pickup_location = 'Demo extra ${id}: Public Market');

SET @demo_extra_ride_id = (SELECT request_id FROM ride_requests WHERE pickup_location = 'Demo extra ${id}: Nasugbu Plaza' LIMIT 1);

INSERT INTO ride_ratings (request_id, driver_id, commuter_id, rating_value, feedback)
SELECT @demo_extra_ride_id, @demo_president_driver_id, @demo_commuter_id, 4,
  'Demo only: sample completed trip feedback.'
FROM DUAL
WHERE @demo_extra_ride_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM ride_ratings WHERE request_id = @demo_extra_ride_id);

COMMIT;
`;
}
