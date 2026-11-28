const express = require('express');
const router = express.Router();
const db = require('../db');
const bcrypt = require('bcrypt');
const config = require('../config');
const { requireAuth } = require('../auth/sessionAuth');
const { startAccountSession } = require('../auth/accountSession');
const { validateEmail, validatePassword } = require('../auth/passwordPolicy');

function matchesCurrentPassword(password, user) {
  return typeof password === 'string' && password.length > 0 && password.length <= 128
    ? bcrypt.compare(password, user.password)
    : false;
}

router.get('/me', requireAuth, async (req, res) => {
  const userId = req.session?.userId;
  
  if (!userId) {
    return res.status(401).json({ message: 'Not authenticated.' });
  }

  try {
    const [rows] = await db.query(
      `SELECT user_id, full_name, sex, weight, mobile_number, username, email, role, status, created_at FROM users WHERE user_id = ?`,
      [userId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const user = rows[0];
    res.json({
      user: {
        userId: user.user_id,
        fullName: user.full_name,
        sex: user.sex,
        weight: user.weight,
        mobileNumber: user.mobile_number,
        username: user.username,
        email: user.email,
        role: user.role,
        status: user.status,
        createdAt: user.created_at,
      }
    });
  } catch (error) {
    console.error('Get profile error:', error);
    res.status(500).json({ message: 'Server error.' });
  }
});

router.put('/', requireAuth, async (req, res) => {
  const body = req.body || {};
  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  const emailInput = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const sex = body.sex === '' || body.sex == null ? null : body.sex;
  const rawWeight = body.weight;
  const weight = rawWeight === '' || rawWeight == null ? null
    : (typeof rawWeight === 'number' || typeof rawWeight === 'string' ? Number(rawWeight) : NaN);
  const mobileNumber = typeof body.mobileNumber === 'string' ? body.mobileNumber.trim() : body.mobileNumber;

  if (fullName.length < 2 || fullName.length > 100 || !validateEmail(emailInput)
      || (sex !== null && !['male', 'female', 'other'].includes(sex))
      || (weight !== null && (!Number.isFinite(weight) || weight <= 0 || weight > 999.99))
      || (mobileNumber != null && (typeof mobileNumber !== 'string' || !/^[0-9+(). -]{0,20}$/.test(mobileNumber)))) {
    return res.status(400).json({ message: 'Check your name, email, and other profile details.' });
  }

  try {
    const user = req.account;
    const emailChanged = emailInput !== user.email.toLowerCase();
    const email = emailChanged ? emailInput : user.email;
    if (emailChanged && !await matchesCurrentPassword(body.currentPassword, user)) {
      return res.status(403).json({ message: 'Enter your current password to change your email.' });
    }
    const [result] = await db.execute(
      "UPDATE users SET full_name = ?, email = ?, sex = ?, weight = ?, mobile_number = ? WHERE user_id = ? AND status = 'active' AND BINARY password = ? AND BINARY email = ?",
      [fullName, email, sex, weight, mobileNumber || null, user.user_id, user.password, user.email],
    );
    if (!result.affectedRows) return res.status(409).json({ message: 'Your account changed. Sign in again and retry.' });
    if (emailChanged) await startAccountSession(req, { ...user, full_name: fullName, email });
    return res.json({ message: 'Profile updated successfully.', profile: { fullName, email } });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'This email is already in use.' });
    console.error('Profile update error:', error.code || error.name);
    return res.status(500).json({ message: 'Server error.' });
  }
});

router.put('/password', requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};

  if (!validatePassword(newPassword) || newPassword === currentPassword) {
    return res.status(400).json({ message: 'Use a different password of at least 8 characters and at most 72 bytes, with an uppercase letter, a number, and a symbol.' });
  }

  try {
    const user = req.account;
    if (!await matchesCurrentPassword(currentPassword, user)) {
      return res.status(403).json({ message: 'Current password is incorrect.' });
    }
    const hashedPassword = await bcrypt.hash(newPassword, config.security.bcryptSaltRounds);
    const [result] = await db.execute(
      "UPDATE users SET password = ? WHERE user_id = ? AND status = 'active' AND BINARY password = ? AND BINARY email = ?",
      [hashedPassword, user.user_id, user.password, user.email],
    );
    if (!result.affectedRows) return res.status(409).json({ message: 'Your account changed. Sign in again and retry.' });
    await startAccountSession(req, { ...user, password: hashedPassword });
    return res.json({ success: true, message: 'Password updated. Other sessions have been signed out.' });
  } catch (error) {
    console.error('Password update error:', error.code || error.name);
    return res.status(500).json({ message: 'Server error.' });
  }
});

module.exports = router;
