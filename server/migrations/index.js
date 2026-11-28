const db = require('../db');

const JOURNAL = 'trikesecure_migrations';
const migrations = [
  {
    version: '001_sos_receipts',
    async up(connection) {
      const [columns] = await connection.query('SHOW COLUMNS FROM sos_alerts');
      const existingColumns = new Set(columns.map((column) => column.Field));
      const definitions = {
        request_key: 'CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL',
        acknowledged_at: 'TIMESTAMP NULL DEFAULT NULL',
        acknowledged_by_user_id: 'INT NULL',
      };
      const changes = Object.entries(definitions)
        .filter(([name]) => !existingColumns.has(name))
        .map(([name, definition]) => 'ADD COLUMN ' + name + ' ' + definition);
      const [indexes] = await connection.query('SHOW INDEX FROM sos_alerts');
      if (!indexes.some((index) => index.Key_name === 'uq_sos_user_request')) {
        changes.push('ADD UNIQUE KEY uq_sos_user_request (user_id, request_key)');
      }
      if (changes.length) await connection.query('ALTER TABLE sos_alerts ' + changes.join(', '));
    },
  },
  {
    version: '002_driver_live_locations',
    async up(connection) {
      await connection.query(`
        CREATE TABLE IF NOT EXISTS driver_live_locations (
          driver_id INT PRIMARY KEY,
          latitude DECIMAL(10, 8) NOT NULL,
          longitude DECIMAL(11, 8) NOT NULL,
          accuracy FLOAT NULL,
          observed_at_ms BIGINT UNSIGNED NOT NULL,
          FOREIGN KEY (driver_id) REFERENCES drivers(driver_id) ON DELETE CASCADE
        ) ENGINE=InnoDB
      `);
    },
  },
  {
    version: '003_support_cases',
    async up(connection) {
      await connection.query(`
        CREATE TABLE IF NOT EXISTS support_cases (
          case_id INT AUTO_INCREMENT PRIMARY KEY,
          reference CHAR(15) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
          user_id INT NOT NULL,
          subject VARCHAR(120) NOT NULL,
          message TEXT NOT NULL,
          status ENUM('open', 'resolved') NOT NULL DEFAULT 'open',
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          resolved_at TIMESTAMP NULL DEFAULT NULL,
          resolved_by INT NULL,
          UNIQUE KEY uq_support_reference (reference),
          KEY idx_support_user_case (user_id, case_id),
          KEY idx_support_status_case (status, case_id),
          FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
          FOREIGN KEY (resolved_by) REFERENCES users(user_id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);
    },
  },
];

async function runMigrations() {
  const connection = await db.getConnection();
  const lock = "SHA2(CONCAT(DATABASE(), ':trikesecure_migrations'), 256)";
  let locked = false;
  try {
    const [[row]] = await connection.query('SELECT GET_LOCK(' + lock + ', 30) AS acquired');
    locked = row.acquired === 1;
    if (!locked) throw new Error('Could not acquire the database migration lock.');

    const [tables] = await connection.execute(
      'SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?',
      [JOURNAL],
    );
    if (!tables.length) {
      await connection.query(
        'CREATE TABLE trikesecure_migrations (version VARCHAR(100) PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB',
      );
    }
    const [applied] = await connection.query('SELECT version FROM trikesecure_migrations');
    const versions = new Set(applied.map((entry) => entry.version));
    for (const migration of migrations) {
      if (versions.has(migration.version)) continue;
      await migration.up(connection);
      await connection.execute('INSERT INTO trikesecure_migrations (version) VALUES (?)', [migration.version]);
      console.log('Applied database migration ' + migration.version);
    }
  } finally {
    try {
      if (locked) await connection.query('SELECT RELEASE_LOCK(' + lock + ')');
    } finally {
      connection.release();
    }
  }
}

if (require.main === module) {
  runMigrations().catch((error) => {
    console.error('Database migration failed:', error.message);
    process.exitCode = 1;
  }).finally(() => db.end());
}

module.exports = { runMigrations };
