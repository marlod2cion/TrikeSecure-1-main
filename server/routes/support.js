const express = require('express');
const { randomBytes } = require('node:crypto');
const router = express.Router();
const adminRouter = express.Router();
const db = require('../db');
const { requireAuth } = require('../auth/sessionAuth');
const CASE_FIELDS = 's.reference, s.subject, s.message, s.status, s.created_at AS createdAt, s.resolved_at AS resolvedAt';
const REFERENCE_PATTERN = /^TS-[A-F0-9]{12}$/;

function preventCaching(_req, res, next) {
  res.set('Cache-Control', 'private, no-store');
  next();
}

router.use(requireAuth, preventCaching);
adminRouter.use(preventCaching);

router.post('/contact', async (req, res) => {
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';

  if (!subject || subject.length > 120 || !message || message.length > 2000) {
    return res.status(400).json({ message: 'Enter a subject of up to 120 characters and a message of up to 2,000 characters.' });
  }

  try {
    const reference = 'TS-' + randomBytes(6).toString('hex').toUpperCase();
    await db.execute(
      'INSERT INTO support_cases (reference, user_id, subject, message) VALUES (?, ?, ?, ?)',
      [reference, req.session.userId, subject, message],
    );
    return res.status(201).json({
      message: 'Your support request was received.',
      case: { reference, subject, status: 'open' },
    });
  } catch (error) {
    console.error('Support case create error:', error.code || error.name);
    return res.status(500).json({ message: 'Could not save your support request.' });
  }
});

router.get('/cases', async (req, res) => {
  try {
    const [cases] = await db.execute(
      'SELECT ' + CASE_FIELDS + ' FROM support_cases s WHERE s.user_id = ? ORDER BY s.case_id DESC LIMIT 50',
      [req.session.userId],
    );
    return res.json({ cases });
  } catch (error) {
    console.error('Support case list error:', error.code || error.name);
    return res.status(500).json({ message: 'Could not load your support requests.' });
  }
});

adminRouter.get('/cases', async (req, res) => {
  const { status = 'open', reference } = req.query;
  const normalizedReference = typeof reference === 'string' ? reference.trim().toUpperCase() : '';
  if (!['open', 'resolved'].includes(status) || (reference !== undefined && !REFERENCE_PATTERN.test(normalizedReference))) {
    return res.status(400).json({ message: 'Enter a valid case status or reference.' });
  }
  try {
    const filter = normalizedReference ? 's.reference = ?' : 's.status = ?';
    const order = status === 'open' ? 'ASC' : 'DESC';
    const [cases] = await db.execute(
      'SELECT ' + CASE_FIELDS + ', u.full_name AS submittedBy FROM support_cases s '
        + 'JOIN users u ON u.user_id = s.user_id WHERE ' + filter + ' ORDER BY s.case_id ' + order + ' LIMIT 50',
      [normalizedReference || status],
    );
    return res.json({ cases });
  } catch (error) {
    console.error('LGU support case list error:', error.code || error.name);
    return res.status(500).json({ message: 'Could not load support cases.' });
  }
});

adminRouter.patch('/cases/:reference/resolve', async (req, res) => {
  const reference = req.params.reference.toUpperCase();
  if (!REFERENCE_PATTERN.test(reference)) return res.status(400).json({ message: 'Enter a valid case reference.' });
  try {
    const [result] = await db.execute(
      "UPDATE support_cases SET status = 'resolved', resolved_at = CURRENT_TIMESTAMP, resolved_by = ? WHERE reference = ? AND status = 'open'",
      [req.session.userId, reference],
    );
    if (result.affectedRows) return res.json({ resolved: true });
    const [[supportCase]] = await db.execute('SELECT status FROM support_cases WHERE reference = ?', [reference]);
    if (!supportCase) return res.status(404).json({ message: 'Support case not found.' });
    return res.json({ resolved: true });
  } catch (error) {
    console.error('LGU support case resolution error:', error.code || error.name);
    return res.status(500).json({ message: 'Could not resolve this case.' });
  }
});

module.exports = { router, adminRouter };
