const express = require('express');
const router = express.Router();
const db = require('../db');
const { getAccountRole, requireAuth } = require('../auth/sessionAuth');

const requestKeyPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function alertReceipt(row) {
  return {
    alertId: row.alert_id,
    status: row.status,
    workflowStatus: row.status === 'resolved' ? 'resolved' : row.acknowledged_at ? 'acknowledged' : 'submitted',
    acknowledgedAt: row.acknowledged_at,
    hasLocation: row.latitude !== null && row.longitude !== null,
  };
}

async function findAlert(userId, alertId) {
  const [[row]] = await db.execute(
    'SELECT alert_id, status, acknowledged_at, latitude, longitude FROM sos_alerts WHERE user_id = ? AND alert_id = ?',
    [userId, alertId],
  );
  return row;
}

// POST /api/sos - Create an emergency SOS alert
router.post('/', requireAuth, async (req, res) => {
  const { latitude, longitude, rideId, message, requestKey } = req.body || {};
  const accountRole = getAccountRole(req);
  const userId = req.session.userId;

  if (!['commuter', 'driver'].includes(accountRole)) {
    return res.status(403).json({ message: 'Only drivers and commuters can send SOS alerts.' });
  }

  if (requestKey != null && (typeof requestKey !== 'string' || !requestKeyPattern.test(requestKey))) {
    return res.status(400).json({ message: 'Invalid SOS request key.' });
  }
  const hasLatitude = latitude !== undefined && latitude !== null && latitude !== '';
  const hasLongitude = longitude !== undefined && longitude !== null && longitude !== '';
  const parsedLatitude = hasLatitude ? Number(latitude) : null;
  const parsedLongitude = hasLongitude ? Number(longitude) : null;

  if (
    (hasLatitude && (!Number.isFinite(parsedLatitude) || parsedLatitude < -90 || parsedLatitude > 90))
    || (hasLongitude && (!Number.isFinite(parsedLongitude) || parsedLongitude < -180 || parsedLongitude > 180))
    || (hasLatitude !== hasLongitude)
  ) {
    return res.status(400).json({ message: 'Invalid location coordinates.' });
  }

  const parsedRideId = Number(rideId);
  let linkedRideId = null;

  try {
    if (Number.isSafeInteger(parsedRideId) && parsedRideId > 0) {
      const [rides] = await db.execute(
        'SELECT r.request_id FROM ride_requests r LEFT JOIN drivers d ON d.driver_id = r.assigned_driver_id '
          + 'WHERE r.request_id = ? AND (r.commuter_id = ? OR d.user_id = ?)',
        [parsedRideId, userId, userId],
      );
      linkedRideId = rides[0]?.request_id ?? null;
    }

    const [result] = await db.query(
      `
        INSERT INTO sos_alerts (user_id, user_role, latitude, longitude, ride_id, message, request_key, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'active')
        ON DUPLICATE KEY UPDATE alert_id = LAST_INSERT_ID(alert_id)
      `,
      [
        userId,
        accountRole,
        parsedLatitude,
        parsedLongitude,
        linkedRideId,
        typeof message === 'string' ? message.trim() || null : null,
        requestKey?.toLowerCase() ?? null,
      ],
    );

    const row = await findAlert(userId, result.insertId);
    return res.status(201).json(alertReceipt(row));
  } catch (error) {
    console.error('SOS alert could not be recorded:', error.code || error.name);
    return res.status(500).json({ message: 'Server error creating SOS alert.' });
  }
});

router.get('/history', requireAuth, async (req, res) => {
  const userId = req.session?.userId;
  const { limit = 20, offset = 0 } = req.query;

  try {
    const [rows] = await db.query(
      `
        SELECT
          s.alert_id,
          s.latitude,
          s.longitude,
          s.ride_id,
          s.message,
          s.created_at,
          s.acknowledged_at,
          s.status
        FROM sos_alerts s
        WHERE s.user_id = ?
        ORDER BY s.created_at DESC
        LIMIT ? OFFSET ?
      `,
      [userId, Number(limit) || 20, Number(offset) || 0]
    );

    const alerts = rows.map((row) => ({
      ...alertReceipt(row),
      id: row.alert_id,
      latitude: row.latitude,
      longitude: row.longitude,
      rideId: row.ride_id,
      message: row.message,
      createdAt: row.created_at,
    }));

    res.json({ alerts });
  } catch (error) {
    console.error('SOS history error:', error);
    res.status(500).json({ message: 'Server error.' });
  }
});

router.get('/:id', requireAuth, async (req, res) => {
  const alertId = Number(req.params.id);
  if (!Number.isSafeInteger(alertId) || alertId < 1) {
    return res.status(400).json({ message: 'Invalid SOS alert ID.' });
  }

  try {
    const row = await findAlert(req.session.userId, alertId);
    res.set('Cache-Control', 'no-store');
    return row ? res.json(alertReceipt(row)) : res.status(404).json({ message: 'SOS alert not found.' });
  } catch {
    return res.status(500).json({ message: 'Unable to load SOS alert status.' });
  }
});

module.exports = router;
