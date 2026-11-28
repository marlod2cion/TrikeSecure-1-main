const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireAuth, requireRole } = require('../auth/sessionAuth');

router.use(requireAuth, requireRole('commuter'));

router.get('/qr/:value', async (req, res) => {
  const value = req.params.value.trim();

  if (!value || value.length > 255) {
    return res.status(400).json({ message: 'Enter a valid tricycle QR code or body number.' });
  }

  try {
    const [rows] = await db.query(
      `
        SELECT
          t.tricycle_id,
          t.body_number,
          t.plate_number,
          td.toda_name,
          t.status AS tricycle_status,
          t.franchise_expiry,
          d.driver_id,
          d.membership_status,
          d.membership_role,
          u.full_name,
          u.status AS user_status,
          f.lgu_reference_no
        FROM tricycles t
        INNER JOIN drivers d ON d.driver_id = t.driver_id
        INNER JOIN users u ON u.user_id = d.user_id
        LEFT JOIN todas td ON td.toda_id = t.toda_id
        LEFT JOIN franchises f ON f.tricycle_id = t.tricycle_id AND f.status = 'approved'
        WHERE t.qr_code_value = ? OR t.body_number = ?
        ORDER BY (t.qr_code_value = ?) DESC, f.expiry_date DESC
        LIMIT 1
      `,
      [value, value, value],
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: 'No tricycle record found for this QR code.' });
    }

    const record = rows[0];
    return res.json({
      tricycleId: record.tricycle_id,
      bodyNumber: record.body_number,
      plateNumber: record.plate_number,
      todaName: record.toda_name || '',
      lguReferenceNo: record.lgu_reference_no || '',
      tricycleStatus: record.tricycle_status,
      franchiseExpiry: record.franchise_expiry,
      driver: {
        id: record.driver_id,
        fullName: record.full_name,
        status: record.membership_status,
        membershipStatus: record.membership_status,
        membershipRole: record.membership_role,
      },
      userStatus: record.user_status,
    });
  } catch (error) {
    console.error('QR scan error:', error.code || error.name);
    return res.status(500).json({ message: 'Server error.' });
  }
});

module.exports = router;
