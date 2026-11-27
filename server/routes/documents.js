const express = require('express');
const db = require('../db');
const config = require('../config');
const { getClientRole, hasRole, requireAuth } = require('../auth/sessionAuth');
const { getPresidentScope } = require('../services/driverState');

const router = express.Router();
const documentPrefix = '/uploads/driver-documents';
const documentNotFound = { message: 'Document not found.' };

router.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

router.get('/:filename', requireAuth, async (req, res, next) => {
  const { filename } = req.params;
  if (!/^\d+-[0-9a-f-]{36}(?:\.[\w-]+)?$/i.test(filename)) {
    return res.status(404).json(documentNotFound);
  }

  try {
    const userId = req.session.userId;
    const [[account]] = await db.execute('SELECT role, status FROM users WHERE user_id = ?', [userId]);
    if (!account || account.status !== 'active' || !hasRole(req, account.role)) {
      return res.status(403).json({ message: 'Document access denied.' });
    }

    const role = getClientRole(account.role);
    if (role !== 'driver' && role !== 'admin') return res.status(404).json(documentNotFound);
    const isAdmin = role === 'admin';
    const president = isAdmin ? null : await getPresidentScope(db, userId);
    const document = documentPrefix + '/' + filename;
    const [matches] = await db.execute(
      'SELECT 1 FROM drivers d '
        + 'WHERE ? IN (d.driver_license_document, d.valid_id_document) '
        + 'AND (? OR d.user_id = ? OR d.toda_id = ?) '
      + 'UNION ALL '
      + 'SELECT 1 FROM todas t '
        + 'WHERE ? IN (t.letter_of_intent_document, t.officers_list_document, t.members_list_document, t.barangay_approval_document) '
        + 'AND (? OR t.president_user_id = ?) '
      + 'UNION ALL '
      + 'SELECT 1 FROM franchises f '
        + 'JOIN tricycles t ON t.tricycle_id = f.tricycle_id '
        + 'JOIN drivers d ON d.driver_id = t.driver_id '
        + 'WHERE ? IN (f.toda_certificate_document, f.or_cr_document, f.insurance_document) '
        + 'AND (? OR d.user_id = ?) LIMIT 1',
      [document, isAdmin, userId, president?.todaId ?? null, document, isAdmin, userId, document, isAdmin, userId],
    );
    if (!matches.length) return res.status(404).json(documentNotFound);

    return res.download(filename, filename, { root: config.documentUploadDir, cacheControl: false }, (error) => {
      if (!error) return;
      if (error.status === 404 && !res.headersSent) {
        res.status(404).json(documentNotFound);
      } else {
        next(error);
      }
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
