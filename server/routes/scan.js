const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireAuth, requireRole } = require('../auth/sessionAuth');

const vehicleDetails = `
  SELECT
    t.tricycle_id, t.body_number, t.plate_number, t.make_model, t.color, td.toda_name,
    t.status AS tricycle_status, t.franchise_expiry, d.driver_id, d.membership_status, d.membership_role,
    u.full_name, u.status AS user_status, f.lgu_reference_no,
    (t.status = 'approved' AND d.membership_status = 'approved' AND u.status = 'active'
      AND t.franchise_expiry >= CURRENT_DATE AND f.franchise_id IS NOT NULL) AS verified
  FROM tricycles t
  INNER JOIN drivers d ON d.driver_id = t.driver_id
  INNER JOIN users u ON u.user_id = d.user_id
  LEFT JOIN todas td ON td.toda_id = t.toda_id
  LEFT JOIN franchises f ON f.franchise_id = (
    SELECT af.franchise_id
    FROM franchises af
    WHERE af.tricycle_id = t.tricycle_id AND af.status = 'approved'
    ORDER BY af.expiry_date DESC, af.franchise_id DESC
    LIMIT 1
  )
`;

function serializeVehicle(record) {
  return {
    tricycleId: record.tricycle_id,
    bodyNumber: record.body_number,
    plateNumber: record.plate_number,
    makeModel: record.make_model,
    color: record.color,
    todaName: record.toda_name || '',
    lguReferenceNo: record.lgu_reference_no || '',
    tricycleStatus: record.tricycle_status,
    franchiseExpiry: record.franchise_expiry,
    verified: Boolean(record.verified),
    driver: {
      id: record.driver_id,
      fullName: record.full_name,
      status: record.membership_status,
      membershipStatus: record.membership_status,
      membershipRole: record.membership_role,
    },
    userStatus: record.user_status,
  };
}

async function findVehicleByCode(value) {
  const [[record]] = await db.execute(
    vehicleDetails + 'WHERE t.qr_code_value = ? OR t.body_number = ? ORDER BY (t.qr_code_value = ?) DESC LIMIT 1',
    [value, value, value],
  );
  return record;
}

router.use(requireAuth, requireRole('commuter'));

router.get(['/qr', '/qr/:value'], async (req, res) => {
  const input = req.params.value ?? req.query.value;
  const value = typeof input === 'string' ? input.trim() : '';
  if (!value || value.length > 255) {
    return res.status(400).json({ message: 'Enter a valid tricycle QR code or body number.' });
  }

  try {
    const record = await findVehicleByCode(value);
    if (!record) return res.status(404).json({ message: 'No tricycle record found for this QR code.' });
    return res.json(serializeVehicle(record));
  } catch (error) {
    console.error('QR scan error:', error.code || error.name);
    return res.status(500).json({ message: 'Unable to verify this tricycle. Please try again.' });
  }
});

router.get('/search', async (req, res) => {
  const value = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!value || value.length > 255) {
    return res.status(400).json({ message: 'Enter a driver name, body number, plate number, or QR code.' });
  }

  try {
    const exact = await findVehicleByCode(value);
    if (exact) return res.json({ vehicles: [serializeVehicle(exact)] });
    if (value.length < 2 || value.length > 150) return res.json({ vehicles: [] });

    const [rows] = await db.execute(
      vehicleDetails
      + "WHERE t.status = 'approved' AND d.membership_status = 'approved' AND u.status = 'active' "
      + 'AND (LOCATE(?, t.body_number) > 0 OR LOCATE(?, t.plate_number) > 0 OR LOCATE(?, u.full_name) > 0) '
      + 'ORDER BY (t.plate_number = ?) DESC, (u.full_name = ?) DESC, u.full_name, t.tricycle_id LIMIT 10',
      [value, value, value, value, value],
    );
    return res.json({ vehicles: rows.map(serializeVehicle) });
  } catch (error) {
    console.error('Driver and vehicle search error:', error.code || error.name);
    return res.status(500).json({ message: 'Unable to search for drivers and vehicles. Please try again.' });
  }
});

module.exports = router;
