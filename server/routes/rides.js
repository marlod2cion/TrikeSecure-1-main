const express = require('express');
const router = express.Router();
const db = require('../db');
const config = require('../config');
const { calculateHaversineDistanceKm } = require('../services/geo');
const { getLatestFareSettings, calculateFareAmount, issueFareQuote, readQuotedFare } = require('../services/fareQuote');
const { DRIVER_LOCATION_ACTIVE_STATUSES, EXPIRES_AFTER_MS, describeDriverLocation } = require('../services/driverLocation');
const { getAccountRole, requireAuth, requireRole } = require('../auth/sessionAuth');
const {
  getDriverAccessContext,
  getDriverAccessMessage,
  getDriverDashboardState,
} = require('../services/driverState');

const ACTIVE_RIDE_STATUSES = ['waiting', 'accepted', 'arrived', 'in_progress'];
const ACTIVE_RIDE_STATUS_PLACEHOLDERS = ACTIVE_RIDE_STATUSES.map(() => '?').join(', ');

function parsePositiveInt(value) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function normalizeNullableNumber(value) {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function roundCoordinate(value, decimals = 3) {
  if (value === null || value === undefined) {
    return null;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return null;
  }

  const factor = 10 ** decimals;
  return Math.round(parsed * factor) / factor;
}

function isValidCoordinate(lat, lng) {
  return Number.isFinite(lat)
    && Number.isFinite(lng)
    && lat >= -90
    && lat <= 90
    && lng >= -180
    && lng <= 180;
}

function serializeRide(row) {
  if (!row) {
    return null;
  }

  return {
    requestId: row.requestId,
    commuterId: row.commuterId,
    pickupLocation: row.pickupLocation,
    dropoffLocation: row.dropoffLocation,
    pickupLat: row.pickupLat == null ? null : Number(row.pickupLat),
    pickupLng: row.pickupLng == null ? null : Number(row.pickupLng),
    dropoffLat: row.dropoffLat == null ? null : Number(row.dropoffLat),
    dropoffLng: row.dropoffLng == null ? null : Number(row.dropoffLng),
    fareAmount: row.fareAmount == null ? null : Number(row.fareAmount),
    requestTime: row.requestTime,
    acceptedAt: row.acceptedAt,
    arrivedAt: row.arrivedAt,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    cancelledAt: row.cancelledAt,
    assignedDriverId: row.assignedDriverId,
    status: row.status,
    driverLocation: DRIVER_LOCATION_ACTIVE_STATUSES.includes(row.status) ? describeDriverLocation(row) : null,
    commuter: {
      fullName: row.commuterName,
      email: row.commuterEmail,
    },
    driver: row.assignedDriverId
      ? {
          id: row.assignedDriverId,
          fullName: row.driverName,
          email: row.driverEmail,
          contactNumber: row.driverContactNumber,
          licenseNumber: row.driverLicenseNumber,
          todaName: row.todaName,
        }
      : null,
    tricycle: row.tricycleId
      ? {
          id: row.tricycleId,
          bodyNumber: row.bodyNumber,
          plateNumber: row.plateNumber,
          makeModel: row.makeModel,
          color: row.color,
        }
      : null,
  };
}

async function getRideDetails(executor, requestId) {
  const [rows] = await executor.query(
    `
      SELECT
        r.request_id AS requestId,
        r.commuter_id AS commuterId,
        r.pickup_location AS pickupLocation,
        r.dropoff_location AS dropoffLocation,
        r.pickup_lat AS pickupLat,
        r.pickup_lng AS pickupLng,
        r.dropoff_lat AS dropoffLat,
        r.dropoff_lng AS dropoffLng,
        r.fare_amount AS fareAmount,
        r.request_time AS requestTime,
        r.accepted_at AS acceptedAt,
        r.arrived_at AS arrivedAt,
        r.started_at AS startedAt,
        r.completed_at AS completedAt,
        r.cancelled_at AS cancelledAt,
        r.assigned_driver_id AS assignedDriverId,
        r.status,
        commuter.full_name AS commuterName,
        commuter.email AS commuterEmail,
        driver_user.full_name AS driverName,
        driver_user.email AS driverEmail,
        d.contact_number AS driverContactNumber,
        d.license_number AS driverLicenseNumber,
        td.toda_name AS todaName,
        t.tricycle_id AS tricycleId,
        t.body_number AS bodyNumber,
        t.plate_number AS plateNumber,
        t.make_model AS makeModel,
        t.color,
        loc.observed_at_ms AS observedAtMs,
        loc.latitude,
        loc.longitude,
        loc.accuracy
      FROM ride_requests r
      INNER JOIN users commuter ON commuter.user_id = r.commuter_id
      LEFT JOIN drivers d ON d.driver_id = r.assigned_driver_id
      LEFT JOIN driver_live_locations loc ON loc.driver_id = d.driver_id
      LEFT JOIN users driver_user ON driver_user.user_id = d.user_id
      LEFT JOIN todas td ON td.toda_id = d.toda_id
      LEFT JOIN tricycles t ON t.driver_id = d.driver_id AND t.status = 'approved'
      WHERE r.request_id = ?
      LIMIT 1
    `,
    [requestId],
  );

  return serializeRide(rows[0]);
}

function requireRideOwner(ride, req, driverContext = null) {
  const role = getAccountRole(req);

  if (role === 'commuter') {
    return ride.commuterId === req.session.userId;
  }

  if (role === 'driver') {
    return Boolean(driverContext?.driverId && ride.assignedDriverId === driverContext.driverId);
  }

  return false;
}

async function transitionAssignedDriverRide(req, res, options) {
  const { fromStatus, toStatus, timestampColumn, successMessage } = options;
  const requestId = parsePositiveInt(req.params.id);

  if (!requestId) {
    return res.status(400).json({ message: 'Invalid ride request ID.' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const driverContext = await lockDriverAccessContext(conn, req.session.userId);
    const accessMessage = getDriverAccessMessage(driverContext);

    if (accessMessage) {
      await conn.rollback();
      return res.status(403).json({
        message: accessMessage,
        onboardingState: driverContext || null,
      });
    }

    const [rows] = await conn.query(
      `
        SELECT request_id, assigned_driver_id, status
        FROM ride_requests
        WHERE request_id = ?
        FOR UPDATE
      `,
      [requestId],
    );

    if (rows.length === 0 || rows[0].assigned_driver_id !== driverContext.driverId) {
      await conn.rollback();
      return res.status(404).json({ message: 'Ride request not found.' });
    }

    if (rows[0].status !== fromStatus) {
      await conn.rollback();
      return res.status(409).json({ message: `This ride must be ${fromStatus.replace('_', ' ')} before it can move to ${toStatus.replace('_', ' ')}.` });
    }

    await conn.query(
      `
        UPDATE ride_requests
        SET status = ?, ${timestampColumn} = CURRENT_TIMESTAMP
        WHERE request_id = ?
      `,
      [toStatus, requestId],
    );

    if (toStatus === 'completed') {
      const [remaining] = await conn.query(
        `SELECT COUNT(*) AS cnt FROM ride_requests
         WHERE assigned_driver_id = ? AND status IN ('accepted', 'arrived', 'in_progress') AND request_id <> ?`,
        [driverContext.driverId, requestId],
      );
      if (remaining[0].cnt === 0) {
        await conn.execute('DELETE FROM driver_live_locations WHERE driver_id = ?', [driverContext.driverId]);
      }
    }

    const ride = await getRideDetails(conn, requestId);

    await conn.commit();
    return res.json({
      message: successMessage,
      requestId,
      status: toStatus,
      ride,
    });
  } catch (error) {
    await conn.rollback();
    console.error(`Ride ${toStatus} transition error:`, error);
    return res.status(500).json({ message: 'Server error.' });
  } finally {
    conn.release();
  }
}

async function lockDriverAccessContext(conn, userId) {
  // All operations that change a driver's occupied seats take this lock first.
  await conn.execute('SELECT driver_id FROM drivers WHERE user_id = ? FOR UPDATE', [userId]);
  return getDriverAccessContext(conn, userId);
}

function farePoints(body = {}) {
  const [pickupLat, pickupLng, dropoffLat, dropoffLng] = [
    body.pickupLat, body.pickupLng, body.dropoffLat, body.dropoffLng,
  ].map((value) => typeof value === 'number' || (typeof value === 'string' && value.trim()) ? normalizeNullableNumber(value) : null);
  const points = [pickupLat, pickupLng, dropoffLat, dropoffLng];
  const valid = isValidCoordinate(pickupLat, pickupLng) && isValidCoordinate(dropoffLat, dropoffLng);
  return { points, valid };
}

router.post('/quote', requireAuth, requireRole('commuter'), async (req, res) => {
  const { points, valid } = farePoints(req.body);
  if (!valid) return res.status(400).json({ message: 'Set valid pickup and dropoff locations first.' });

  try {
    const amount = calculateFareAmount(await getLatestFareSettings(db), points);
    if (!Number.isFinite(amount)) {
      return res.status(503).json({ code: 'FARE_SETTINGS_UNAVAILABLE', message: 'Fare settings are unavailable.' });
    }
    res.set('Cache-Control', 'no-store');
    return res.json(issueFareQuote({ userId: req.session.userId, points, amount, secret: config.security.sessionSecret }));
  } catch (error) {
    console.error('Fare quote failed:', error.code || error.name);
    return res.status(500).json({ message: 'Could not calculate the fare quote.' });
  }
});

// POST /api/rides/request - commuter creates a ride request
router.post('/request', requireAuth, requireRole('commuter'), async (req, res) => {
  const body = req.body || {};
  const pickup = typeof body.pickup === 'string' ? body.pickup.trim() : '';
  const dropoff = typeof body.dropoff === 'string' ? body.dropoff.trim() : '';
  const { points, valid } = farePoints(body);
  const [pickupLat, pickupLng, dropoffLat, dropoffLng] = points;

  if (!pickup) {
    return res.status(400).json({ message: 'Pickup location is required.' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute('SELECT user_id FROM users WHERE user_id = ? FOR UPDATE', [req.session.userId]);
    const [activeRows] = await conn.query(
      `
        SELECT request_id
        FROM ride_requests
        WHERE commuter_id = ? AND status IN (${ACTIVE_RIDE_STATUS_PLACEHOLDERS})
        ORDER BY request_time DESC
        LIMIT 1
      `,
      [req.session.userId, ...ACTIVE_RIDE_STATUSES],
    );

    if (activeRows.length > 0) {
      const activeRide = await getRideDetails(conn, activeRows[0].request_id);
      await conn.rollback();
      return res.status(409).json({
        message: 'You already have an active ride request.',
        ride: activeRide,
      });
    }

    let fareAmount = null;
    if (body.quoteToken !== undefined) {
      fareAmount = valid ? readQuotedFare({
        token: body.quoteToken, userId: req.session.userId, points, secret: config.security.sessionSecret,
      }) : null;
      if (fareAmount === null) {
        await conn.rollback();
        return res.status(409).json({ code: 'FARE_QUOTE_INVALID', message: 'Refresh the fare quote before booking.' });
      }
    } else if (valid) {
      fareAmount = calculateFareAmount(await getLatestFareSettings(conn), points);
    }

    const [result] = await conn.query(
      `
        INSERT INTO ride_requests (
          commuter_id,
          pickup_location,
          dropoff_location,
          pickup_lat,
          pickup_lng,
          dropoff_lat,
          dropoff_lng,
          fare_amount,
          status
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'waiting')
      `,
      [req.session.userId, pickup, dropoff || '', pickupLat, pickupLng, dropoffLat, dropoffLng, fareAmount],
    );

    const ride = await getRideDetails(conn, result.insertId);
    await conn.commit();

    return res.status(201).json({
      requestId: result.insertId,
      status: 'waiting',
      ride,
      message: 'Ride request created.',
    });
  } catch (error) {
    await conn.rollback();
    console.error('Ride request error:', error.code || error.name);
    return res.status(500).json({ message: 'Server error.' });
  } finally {
    conn.release();
  }
});

// GET /api/rides/active - current waiting/accepted ride for this account
router.get('/active', requireAuth, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const role = getAccountRole(req);

  try {
    if (role === 'commuter') {
      const [rows] = await db.query(
        `
          SELECT request_id
          FROM ride_requests
          WHERE commuter_id = ? AND status IN (${ACTIVE_RIDE_STATUS_PLACEHOLDERS})
          ORDER BY request_time DESC
          LIMIT 1
        `,
        [req.session.userId, ...ACTIVE_RIDE_STATUSES],
      );

      const ride = rows.length > 0 ? await getRideDetails(db, rows[0].request_id) : null;
      return res.json({ ride });
    }

    if (role === 'driver') {
      const driverContext = await getDriverAccessContext(db, req.session.userId);
      const accessMessage = getDriverAccessMessage(driverContext);

      if (accessMessage) {
        return res.status(403).json({
          message: accessMessage,
          onboardingState: driverContext || null,
        });
      }

      const [rows] = await db.query(
        `
          SELECT request_id
          FROM ride_requests
          WHERE assigned_driver_id = ? AND status IN ('accepted', 'arrived', 'in_progress')
          ORDER BY request_time ASC
        `,
        [driverContext.driverId],
      );

      const rides = await Promise.all(rows.map((row) => getRideDetails(db, row.request_id)));
      return res.json({ rides: rides.filter(Boolean) });
    }

    return res.status(403).json({ message: 'Only commuters and drivers can view active rides.' });
  } catch (error) {
    console.error('Active ride lookup error:', error);
    return res.status(500).json({ message: 'Server error.' });
  }
});

// GET /api/rides/:id/status - ride status for the commuter or assigned driver
router.get('/:id/status', requireAuth, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const requestId = parsePositiveInt(req.params.id);

  if (!requestId) {
    return res.status(400).json({ message: 'Invalid ride request ID.' });
  }

  try {
    const ride = await getRideDetails(db, requestId);
    if (!ride) {
      return res.status(404).json({ message: 'Ride request not found.' });
    }

    const role = getAccountRole(req);
    const driverContext = role === 'driver'
      ? await getDriverAccessContext(db, req.session.userId)
      : null;

    if (!requireRideOwner(ride, req, driverContext)) {
      return res.status(404).json({ message: 'Ride request not found.' });
    }

    return res.json({ ride });
  } catch (error) {
    console.error('Ride status error:', error);
    return res.status(500).json({ message: 'Server error.' });
  }
});

// POST /api/rides/:id/driver-location - assigned driver shares live location during an active ride
router.post('/:id/driver-location', requireAuth, requireRole('driver'), async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const requestId = parsePositiveInt(req.params.id);
  const lat = normalizeNullableNumber(req.body.lat);
  const lng = normalizeNullableNumber(req.body.lng);
  const accuracy = normalizeNullableNumber(req.body.accuracy);
  const now = Date.now();
  const observedAt = req.body.observedAtMs ?? now;

  if (!requestId) {
    return res.status(400).json({ message: 'Invalid ride request ID.' });
  }

  if (!isValidCoordinate(lat, lng)) {
    return res.status(400).json({ message: 'A valid driver location is required.' });
  }

  if (!Number.isSafeInteger(observedAt) || observedAt > now + 30_000 || observedAt <= now - EXPIRES_AFTER_MS) {
    return res.status(400).json({ message: 'A recent GPS update is required.' });
  }

  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();
    const driverContext = await lockDriverAccessContext(conn, req.session.userId);
    const accessMessage = getDriverAccessMessage(driverContext);

    if (accessMessage) {
      await conn.rollback();
      return res.status(403).json({
        message: accessMessage,
        onboardingState: driverContext || null,
      });
    }

    const [rows] = await conn.execute(
      `
        SELECT status
        FROM ride_requests
        WHERE request_id = ? AND assigned_driver_id = ?
        FOR UPDATE
      `,
      [requestId, driverContext.driverId],
    );

    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ message: 'Ride request not found.' });
    }

    if (!DRIVER_LOCATION_ACTIVE_STATUSES.includes(rows[0].status)) {
      await conn.rollback();
      return res.status(409).json({ message: 'Driver location can only be shared during an active ride.' });
    }

    await conn.execute(
      `INSERT INTO driver_live_locations (driver_id, latitude, longitude, accuracy, observed_at_ms)
        VALUES (?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          latitude = IF(observed_at_ms < VALUES(observed_at_ms), VALUES(latitude), latitude),
          longitude = IF(observed_at_ms < VALUES(observed_at_ms), VALUES(longitude), longitude),
          accuracy = IF(observed_at_ms < VALUES(observed_at_ms), VALUES(accuracy), accuracy),
          observed_at_ms = GREATEST(observed_at_ms, VALUES(observed_at_ms))`,
      [driverContext.driverId, lat, lng, accuracy >= 0 && accuracy <= 40_100_000 ? accuracy : null, Math.min(now, observedAt)],
    );
    const [[location]] = await conn.execute(
      'SELECT latitude, longitude, accuracy, observed_at_ms AS observedAtMs FROM driver_live_locations WHERE driver_id = ?',
      [driverContext.driverId],
    );
    await conn.commit();

    return res.json({
      message: 'Driver location updated.',
      driverLocation: describeDriverLocation(location),
    });
  } catch (error) {
    if (conn) await conn.rollback();
    console.error('Driver ride location update error:', error.code || error.name);
    return res.status(500).json({ message: 'Server error.' });
  } finally {
    conn?.release();
  }
});

// POST /api/rides/:id/cancel - commuter cancels their own waiting request
router.post('/:id/cancel', requireAuth, requireRole('commuter'), async (req, res) => {
  const requestId = parsePositiveInt(req.params.id);

  if (!requestId) {
    return res.status(400).json({ message: 'Invalid ride request ID.' });
  }

  try {
    const [result] = await db.query(
      `
        UPDATE ride_requests
        SET status = 'cancelled', cancelled_at = CURRENT_TIMESTAMP
        WHERE request_id = ? AND commuter_id = ? AND status = 'waiting'
      `,
      [requestId, req.session.userId],
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Request not found or already accepted/cancelled.' });
    }

    return res.json({ message: 'Ride request cancelled.', requestId, status: 'cancelled' });
  } catch (error) {
    console.error('Cancel ride error:', error);
    return res.status(500).json({ message: 'Server error.' });
  }
});

// GET /api/rides/nearby - approved driver sees waiting ride requests
router.get('/nearby', requireAuth, requireRole('driver'), async (req, res) => {
  try {
    const driverContext = await getDriverAccessContext(db, req.session.userId);
    const accessMessage = getDriverAccessMessage(driverContext);

    if (accessMessage) {
      return res.status(403).json({
        message: accessMessage,
        onboardingState: driverContext || null,
      });
    }

    const [rows] = await db.query(
      `
        SELECT
          r.request_id,
          r.pickup_location,
          r.dropoff_location,
          r.fare_amount,
          r.request_time,
          r.pickup_lat,
          r.pickup_lng,
          r.dropoff_lat,
          r.dropoff_lng,
          commuter.full_name AS commuter_name
        FROM ride_requests r
        INNER JOIN users commuter ON commuter.user_id = r.commuter_id
        WHERE r.status = 'waiting'
        ORDER BY r.request_time DESC
      `,
    );

    return res.json(rows.map((row) => ({
      ...row,
      pickup_lat: roundCoordinate(row.pickup_lat),
      pickup_lng: roundCoordinate(row.pickup_lng),
      // dropoff coords are NOT rounded/blurred — they are the destination, not the person's location
      dropoff_lat: row.dropoff_lat == null ? null : Number(row.dropoff_lat),
      dropoff_lng: row.dropoff_lng == null ? null : Number(row.dropoff_lng),
      pickup_precision: 'approximate',
    })));
  } catch (error) {
    console.error('Nearby rides error:', error);
    return res.status(500).json({ message: 'Server error.' });
  }
});

// Greedy nearest-neighbor PDP: respects pickup-before-dropoff constraint
function buildOrderedWaypoints(rides, startPos) {
  const LABELS = 'ABCDEFGHIJKLMNOP';
  const pickedUp = new Set(
    rides.filter((r) => r.status === 'in_progress').map((r) => r.requestId),
  );

  let remaining = [];
  for (const ride of rides) {
    if (['accepted', 'arrived'].includes(ride.status) && ride.pickupLat != null) {
      remaining.push({ type: 'pickup', requestId: ride.requestId, lat: Number(ride.pickupLat), lng: Number(ride.pickupLng), ride });
    }
    if (ride.dropoffLat != null) {
      remaining.push({ type: 'dropoff', requestId: ride.requestId, lat: Number(ride.dropoffLat), lng: Number(ride.dropoffLng), ride });
    }
  }

  const result = [];
  let cur = startPos || (remaining[0] ? { lat: remaining[0].lat, lng: remaining[0].lng } : null);

  while (remaining.length > 0 && cur) {
    const eligible = remaining.filter((s) => s.type === 'pickup' || pickedUp.has(s.requestId));
    if (eligible.length === 0) break;

    let nearest = null;
    let minDist = Infinity;
    for (const stop of eligible) {
      const dist = calculateHaversineDistanceKm(cur.lat, cur.lng, stop.lat, stop.lng);
      if (dist < minDist) { minDist = dist; nearest = stop; }
    }
    if (!nearest) break;

    const label = LABELS[result.length] || String(result.length + 1);
    result.push({
      type: nearest.type,
      requestId: nearest.requestId,
      label,
      lat: nearest.lat,
      lng: nearest.lng,
      commuterName: nearest.ride.commuter?.fullName || 'Commuter',
      status: nearest.ride.status,
      pickupLocation: nearest.ride.pickupLocation,
      dropoffLocation: nearest.ride.dropoffLocation,
      fareAmount: nearest.ride.fareAmount,
    });

    remaining = remaining.filter(
      (s) => !(s.type === nearest.type && s.requestId === nearest.requestId),
    );
    if (nearest.type === 'pickup') pickedUp.add(nearest.requestId);
    cur = { lat: nearest.lat, lng: nearest.lng };
  }

  return result;
}

// GET /api/rides/driver-route — returns optimized stop order for the driver
router.get('/driver-route', requireAuth, requireRole('driver'), async (req, res) => {
  const driverLat = parseFloat(req.query.lat);
  const driverLng = parseFloat(req.query.lng);

  try {
    const driverContext = await getDriverAccessContext(db, req.session.userId);
    const accessMessage = getDriverAccessMessage(driverContext);
    if (accessMessage) return res.status(403).json({ message: accessMessage });

    const [rows] = await db.query(
      `SELECT request_id FROM ride_requests
       WHERE assigned_driver_id = ? AND status IN ('accepted', 'arrived', 'in_progress')
       ORDER BY request_time ASC`,
      [driverContext.driverId],
    );

    if (rows.length === 0) return res.json({ waypoints: [], currentTarget: null });

    const rides = (await Promise.all(rows.map((r) => getRideDetails(db, r.request_id)))).filter(Boolean);
    const startPos = isValidCoordinate(driverLat, driverLng) ? { lat: driverLat, lng: driverLng } : null;
    const waypoints = buildOrderedWaypoints(rides, startPos);

    return res.json({ waypoints, currentTarget: waypoints[0] || null });
  } catch (error) {
    console.error('Driver route error:', error);
    return res.status(500).json({ message: 'Server error.' });
  }
});

// POST /api/rides/:id/accept - approved driver accepts a ride
router.post('/:id/accept', requireAuth, requireRole('driver'), async (req, res) => {
  const requestId = parsePositiveInt(req.params.id);

  if (!requestId) {
    return res.status(400).json({ message: 'Invalid ride request ID.' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const driverContext = await lockDriverAccessContext(conn, req.session.userId);
    const accessMessage = getDriverAccessMessage(driverContext);

    if (accessMessage) {
      await conn.rollback();
      return res.status(403).json({
        message: accessMessage,
        onboardingState: driverContext || null,
      });
    }

    // Allow up to 6 concurrent active rides per driver (tricycle capacity)
    const [activeRows] = await conn.query(
      `
        SELECT COUNT(*) AS cnt
        FROM ride_requests
        WHERE assigned_driver_id = ? AND status IN ('accepted', 'arrived', 'in_progress') AND request_id <> ?
      `,
      [driverContext.driverId, requestId],
    );

    if (activeRows[0].cnt >= 6) {
      await conn.rollback();
      return res.status(409).json({ message: 'Tricycle is at passenger capacity (6/6). Complete a ride first.' });
    }

    const [rows] = await conn.query(
      'SELECT request_id, status FROM ride_requests WHERE request_id = ? FOR UPDATE',
      [requestId],
    );

    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ message: 'Ride request not found.' });
    }

    if (rows[0].status !== 'waiting') {
      await conn.rollback();
      return res.status(409).json({ message: 'This ride has already been accepted or cancelled.' });
    }

    await conn.query(
      `
        UPDATE ride_requests
        SET status = 'accepted', assigned_driver_id = ?, accepted_at = CURRENT_TIMESTAMP
        WHERE request_id = ?
      `,
      [driverContext.driverId, requestId],
    );

    const ride = await getRideDetails(conn, requestId);

    await conn.commit();
    return res.json({
      message: 'Ride accepted successfully.',
      requestId,
      status: 'accepted',
      ride,
    });
  } catch (error) {
    await conn.rollback();
    console.error('Accept ride error:', error);
    return res.status(500).json({ message: 'Server error.' });
  } finally {
    conn.release();
  }
});

// POST /api/rides/:id/arrive - assigned driver marks arrival at pickup
router.post('/:id/arrive', requireAuth, requireRole('driver'), async (req, res) => (
  transitionAssignedDriverRide(req, res, {
    fromStatus: 'accepted',
    toStatus: 'arrived',
    timestampColumn: 'arrived_at',
    successMessage: 'Driver arrival marked successfully.',
  })
));

// POST /api/rides/:id/start - assigned driver starts the ride
router.post('/:id/start', requireAuth, requireRole('driver'), async (req, res) => (
  transitionAssignedDriverRide(req, res, {
    fromStatus: 'arrived',
    toStatus: 'in_progress',
    timestampColumn: 'started_at',
    successMessage: 'Ride started successfully.',
  })
));

// POST /api/rides/:id/complete - assigned driver completes an in-progress ride
router.post('/:id/complete', requireAuth, requireRole('driver'), async (req, res) => (
  transitionAssignedDriverRide(req, res, {
    fromStatus: 'in_progress',
    toStatus: 'completed',
    timestampColumn: 'completed_at',
    successMessage: 'Ride completed successfully.',
  })
));

// GET /api/rides/driver-profile - driver profile, onboarding state, and today's stats
router.get('/driver-profile', requireAuth, requireRole('driver'), async (req, res) => {
  try {
    const driverState = await getDriverDashboardState(db, req.session.userId);

    const [[stats]] = await db.query(
      `
        SELECT
          COUNT(CASE
            WHEN status IN ('accepted', 'arrived', 'in_progress', 'completed') AND DATE(request_time) = CURDATE() THEN 1
          END) AS todayTrips,
          COALESCE(SUM(CASE
            WHEN status = 'completed' AND DATE(COALESCE(completed_at, request_time)) = CURDATE() THEN fare_amount
            ELSE 0
          END), 0) AS todayEarnings,
          COUNT(CASE WHEN status = 'completed' THEN 1 END) AS overallTrips,
          COALESCE(SUM(CASE WHEN status = 'completed' THEN fare_amount ELSE 0 END), 0) AS overallEarnings
        FROM ride_requests
        WHERE assigned_driver_id = ?
      `,
      [driverState.driverId || 0],
    );

    const [[ratingRow]] = await db.query(
      `SELECT ROUND(AVG(rr.rating_value), 1) AS averageRating, COUNT(*) AS totalRatings
       FROM ride_ratings rr
       INNER JOIN ride_requests r ON r.request_id = rr.request_id
       WHERE r.assigned_driver_id = ?`,
      [driverState.driverId || 0],
    );

    return res.json({
      ...driverState,
      todayTrips: Number(stats.todayTrips || 0),
      todayEarnings: Number(stats.todayEarnings || 0),
      overallTrips: Number(stats.overallTrips || 0),
      overallEarnings: Number(stats.overallEarnings || 0),
      averageRating: ratingRow?.averageRating != null ? Number(ratingRow.averageRating) : null,
      totalRatings: Number(ratingRow?.totalRatings || 0),
    });
  } catch (error) {
    console.error('Driver profile error:', error);
    return res.status(500).json({ message: 'Server error.' });
  }
});

router.get('/history', requireAuth, async (req, res) => {
  const userId = req.session?.userId;
  const { limit = 20, offset = 0 } = req.query;

  try {
    const [rows] = await db.query(
      `
        SELECT
          r.request_id,
          r.pickup_location,
          r.dropoff_location,
          r.fare_amount,
          r.request_time,
          r.assigned_driver_id,
          r.status,
          d.driver_id,
          d.license_number,
          u.full_name AS driver_name,
          t.plate_number,
          t.body_number
        FROM ride_requests r
        LEFT JOIN drivers d ON d.driver_id = r.assigned_driver_id
        LEFT JOIN users u ON u.user_id = d.user_id
        LEFT JOIN tricycles t ON t.driver_id = d.driver_id
        WHERE r.commuter_id = ?
        ORDER BY r.request_time DESC
        LIMIT ? OFFSET ?
      `,
      [userId, Number(limit) || 20, Number(offset) || 0]
    );

    const rides = rows.map((row) => ({
      id: row.request_id,
      pickupLocation: row.pickup_location,
      dropoffLocation: row.dropoff_location,
      fareAmount: row.fare_amount,
      requestTime: row.request_time,
      status: row.status,
      driver: {
        id: row.driver_id,
        name: row.driver_name,
        licenseNumber: row.license_number,
        plateNumber: row.plate_number,
        bodyNumber: row.body_number,
      },
    }));

    res.json({ rides });
  } catch (error) {
    console.error('Ride history error:', error);
    res.status(500).json({ message: 'Server error.' });
  }
});

// GET /api/rides/driver-history - driver's own completed ride list
router.get('/driver-history', requireAuth, requireRole('driver'), async (req, res) => {
  const { limit = 30, offset = 0 } = req.query;
  try {
    const driverState = await getDriverDashboardState(db, req.session.userId);
    const driverId = driverState.driverId;
    if (!driverId) return res.json({ rides: [] });

    const [rows] = await db.query(
      `
        SELECT
          r.request_id,
          r.pickup_location,
          r.dropoff_location,
          r.fare_amount,
          r.request_time,
          r.completed_at,
          r.status,
          rr.rating_value,
          rr.feedback
        FROM ride_requests r
        LEFT JOIN ride_ratings rr ON rr.request_id = r.request_id
        WHERE r.assigned_driver_id = ? AND r.status = 'completed'
        ORDER BY COALESCE(r.completed_at, r.request_time) DESC
        LIMIT ? OFFSET ?
      `,
      [driverId, Number(limit) || 30, Number(offset) || 0]
    );

    const rides = rows.map((row) => ({
      id: row.request_id,
      pickupLocation: row.pickup_location,
      dropoffLocation: row.dropoff_location,
      fareAmount: row.fare_amount != null ? Number(row.fare_amount) : null,
      requestTime: row.request_time,
      completedAt: row.completed_at,
      status: row.status,
      rating: row.rating_value != null ? Number(row.rating_value) : null,
      feedback: row.feedback || null,
    }));

    res.json({ rides });
  } catch (error) {
    console.error('Driver history error:', error);
    res.status(500).json({ message: 'Server error.' });
  }
});

module.exports = router;

