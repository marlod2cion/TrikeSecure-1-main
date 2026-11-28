const express = require('express');
const router = express.Router();
const db = require('../db');
const config = require('../config');
const bcrypt = require('bcrypt');
const { serializeUser } = require('../auth/sessionAuth');
const { startAccountSession } = require('../auth/accountSession');
const { validateEmail, validatePassword } = require('../auth/passwordPolicy');

const BCRYPT_ROUNDS = config.security.bcryptSaltRounds;

function validateUsername(username) {
  return typeof username === 'string' && username.length >= 3 && username.length <= 30;
}

function validateFullName(fullName) {
  return typeof fullName === 'string' && fullName.length >= 2 && fullName.length <= 100;
}

function isLikelyBcryptHash(value) {
  return typeof value === 'string' && /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(value);
}

// Register
router.post('/register', async (req, res) => {
  const body = req.body || {};
  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = body.password;
  // Only allow self-registration as commuter or driver (not admin/officer)
  const allowedRoles = ['commuter', 'driver'];
  const role = allowedRoles.includes(body.role) ? body.role : 'commuter';

  if (!validateFullName(fullName) || !validateUsername(username) || !validateEmail(email) || !validatePassword(password)) {
    return res.status(400).json({
      message: 'Use a valid email and a password of at least 8 characters and at most 72 bytes, with an uppercase letter, a number, and a symbol.',
    });
  }

  try {
    const [existing] = await db.query('SELECT user_id FROM users WHERE email = ? OR username = ?', [email, username]);
    if (existing.length > 0) {
      return res.status(409).json({ message: 'Email or username already in use.' });
    }

    const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    await db.query(
      `INSERT INTO users (full_name, username, email, password, role)
       VALUES (?, ?, ?, ?, ?)`,
      [fullName, username, email, hash, role],
    );

    res.status(201).json({ message: 'User registered successfully.' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'Email or username already in use.' });
    console.error('Registration error:', err.code || err.name);
    res.status(500).json({ message: 'Server error.' });
  }
});

// Login
router.post('/login', async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = req.body?.password;

  if (!validateEmail(email) || typeof password !== 'string' || !password || password.length > 128)
    return res.status(400).json({ message: 'Email and password are required.' });

  try {
    const [rows] = await db.query(
      'SELECT user_id, username, full_name, email, password, role, status FROM users WHERE email = ? LIMIT 1',
      [email],
    );
    if (rows.length === 0) {
      return res.status(401).json({ message: 'Invalid credentials.' });
    }

    const user = rows[0];

    if (user.status !== 'active') {
      return res.status(403).json({ message: 'This account is not active.' });
    }

    if (!isLikelyBcryptHash(user.password)) {
      console.warn(`Skipping login for user_id=${user.user_id}: stored password is not a valid bcrypt hash.`);
      return res.status(401).json({ message: 'Invalid credentials.' });
    }

    let match;
    try {
      match = await bcrypt.compare(password, user.password);
    } catch (compareError) {
      if (compareError && /invalid salt|invalid hash/i.test(compareError.message || '')) {
        console.warn(`Password compare failed for user_id=${user.user_id}: ${compareError.message}`);
        return res.status(401).json({ message: 'Invalid credentials.' });
      }
      throw compareError;
    }

    if (!match) {
      return res.status(401).json({ message: 'Invalid credentials.' });
    }

    const sessionUser = await startAccountSession(req, user);
    return res.json({ message: 'Login successful.', ...sessionUser });
  } catch (err) {
    console.error('Login error:', err.code || err.name);
    res.status(500).json({ message: 'Server error.' });
  }
});

// Logout
router.post('/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) return res.status(500).json({ message: 'Logout failed.' });
    res.clearCookie('sid', { secure: config.session.cookieSecure, httpOnly: true, sameSite: 'lax' });
    res.json({ message: 'Logged out.' });
  });
});

// Get current session user
router.get('/me', (req, res) => {
  if (!req.account) {
    return res.status(401).json({ message: 'Not authenticated.' });
  }

  res.json(serializeUser(req.account));
});

module.exports = router;
