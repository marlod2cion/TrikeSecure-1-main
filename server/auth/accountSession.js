const { createHmac } = require('node:crypto');
const { promisify } = require('node:util');
const config = require('../config');
const db = require('../db');
const { getAccountRole, setSessionUser } = require('./sessionAuth');

function credentialTag(user) {
  return createHmac('sha256', config.security.sessionSecret)
    .update('trikesecure:account-session:v1:')
    .update(JSON.stringify([user.email, user.password]))
    .digest('base64url');
}

async function startAccountSession(req, user) {
  await promisify(req.session.regenerate.bind(req.session))();
  const sessionUser = setSessionUser(req, user);
  req.session.credentialTag = credentialTag(user);
  await promisify(req.session.save.bind(req.session))();
  return sessionUser;
}

async function verifyAccountSession(req, res, next) {
  res.set('Cache-Control', 'private, no-store');
  if (!req.session.userId) return next();

  const [[user]] = await db.execute(
    'SELECT user_id, username, full_name, email, password, role, status FROM users WHERE user_id = ?',
    [req.session.userId],
  );
  if (!user || user.status !== 'active' || user.role !== getAccountRole(req)
      || req.session.credentialTag !== credentialTag(user)) {
    await promisify(req.session.regenerate.bind(req.session))();
    return next();
  }

  req.account = user;
  return next();
}

module.exports = { startAccountSession, verifyAccountSession };
