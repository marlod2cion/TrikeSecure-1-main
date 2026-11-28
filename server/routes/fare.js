const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireAuth } = require('../auth/sessionAuth');
const { getLatestFareSettings } = require('../services/fareQuote');

// Get the latest active fare settings
router.get('/latest', requireAuth, async (req, res) => {
  try {
    const settings = await getLatestFareSettings(db);
    res.json(settings);
  } catch (error) {
    console.error('Error fetching fare:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Admin ONLY: update the fare settings
router.post('/update', requireAuth, async (req, res) => {
  const role = req.session.accountRole || req.session.role;
  if (role !== 'admin' && role !== 'lgu') {
    return res.status(403).json({ error: 'Admin access required' });
  }

  const fares = ['base_fare', 'base_distance_km', 'per_km_rate'].map((key) => {
    const value = req.body?.[key];
    if (typeof value === 'number' || (typeof value === 'string' && /^\d+(\.\d{1,2})?$/.test(value.trim()))) {
      return Number(value);
    }
    return NaN;
  });
  const [baseFare, baseDistance, perKmRate] = fares;
  if (!fares.every((value) => Number.isFinite(value) && value >= 0)
    || baseFare > 99999999.99 || baseDistance <= 0 || baseDistance > 9999.99 || perKmRate > 99999999.99) {
    return res.status(400).json({ error: 'Enter valid fare rates and a base distance greater than zero.' });
  }

  try {
    await db.query(
      `INSERT INTO fare_settings (base_fare, base_distance_km, per_km_rate, set_by_admin_id)
       VALUES (?, ?, ?, ?)`,
      [...fares, req.session.userId]
    );
    res.json({ success: true, message: 'Fare settings updated.' });
  } catch (error) {
    console.error('Error updating fare:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Admin: full fare history
router.get('/history', requireAuth, async (req, res) => {
  const role = req.session.accountRole || req.session.role;
  if (role !== 'admin' && role !== 'lgu') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  try {
    const [rows] = await db.query(
      `SELECT fs.id, fs.base_fare, fs.base_distance_km, fs.per_km_rate,
              fs.effective_date, u.full_name AS set_by_name
       FROM fare_settings fs
       LEFT JOIN users u ON u.user_id = fs.set_by_admin_id
       ORDER BY fs.effective_date DESC, fs.id DESC`
    );
    res.json(rows);
  } catch (error) {
    console.error('Error fetching fare history:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
