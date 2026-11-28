const express = require('express');
const fs = require('fs');
const path = require('path');
const { isIPv4 } = require('node:net');
const cors = require('cors');
const session = require('express-session');
const MySQLStoreFactory = require('express-mysql-session');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const config = require('./config');
const db = require('./db');
const { runMigrations } = require('./migrations');
const { createMapsRouter } = require('./routes/maps');
const { verifyAccountSession } = require('./auth/accountSession');
const { requireAuth } = require('./auth/sessionAuth');

const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const driverRoutes = require('./routes/driver');
const scanRoutes = require('./routes/scan');
const ridesRoutes = require('./routes/rides');
const sosRoutes = require('./routes/sos');
const fuelRoutes = require('./routes/fuel');
const complaintsRoutes = require('./routes/complaints');
const profileRoutes = require('./routes/profile');
const { router: supportRoutes } = require('./routes/support');
const fareRoutes = require('./routes/fare');
const ratingsRoutes = require('./routes/ratings');
const documentRoutes = require('./routes/documents');

const app = express();
const MySQLStore = MySQLStoreFactory(session);

function isDevPrivateNetworkOrigin(origin) {
  try {
    const url = new URL(origin);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return false;
    }

    const host = url.hostname;
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
      return true;
    }
    if (!isIPv4(host)) return false;

    if (host.startsWith('10.') || host.startsWith('192.168.')) {
      return true;
    }

    if (host.startsWith('172.')) {
      const secondOctet = Number(host.split('.')[1]);
      return Number.isInteger(secondOctet) && secondOctet >= 16 && secondOctet <= 31;
    }

    return false;
  } catch {
    return false;
  }
}

const sessionStore = new MySQLStore({
  host: config.database.host,
  port: config.database.port,
  user: config.database.user,
  password: config.database.password,
  database: config.database.name,
  createDatabaseTable: true,
  schema: {
    tableName: config.session.tableName,
    columnNames: {
      session_id: 'session_id',
      expires: 'expires',
      data: 'data',
    },
  },
});

sessionStore.on('error', (error) => {
  console.error('Session store error:', error.message);
});

// Middleware
app.disable('x-powered-by');
app.set('trust proxy', config.proxyHops);

function isAllowedOrigin(origin) {
  return !origin || config.clientOrigins.includes(origin)
    || (!config.isProduction && isDevPrivateNetworkOrigin(origin));
}

app.use(['/api', '/uploads/driver-documents'], (req, res, next) => {
  if (!isAllowedOrigin(req.get('Origin'))) {
    return res.status(403).json({ code: 'ORIGIN_NOT_ALLOWED', message: 'Origin is not allowed.' });
  }
  return next();
});

app.use(cors({
  origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
  credentials: true,
}));
app.use(helmet({
  crossOriginResourcePolicy: false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  contentSecurityPolicy: {
    directives: {
      imgSrc: [
        "'self'",
        'data:',
        'blob:',
        'https://tile.openstreetmap.org',
        'https://*.basemaps.cartocdn.com',
        'https://tiles.stadiamaps.com',
      ],
      // The license OCR worker is served locally and loads its engine and English model from jsDelivr.
      scriptSrc: ["'self'", "'wasm-unsafe-eval'", 'https://cdn.jsdelivr.net/npm/tesseract.js-core@v7.0.0/'],
      workerSrc: ["'self'"],
      connectSrc: ["'self'", 'https://translate.googleapis.com', 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/'],
    },
  },
}));
app.use(express.json({ limit: '10kb' }));

const enableRateLimits = (config.isProduction || process.env.ENABLE_API_RATE_LIMIT === 'true')
  && process.env.DISABLE_RATE_LIMIT !== 'true';
if (enableRateLimits) {
  const authLimiter = (max) => rateLimit({
    windowMs: 15 * 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many attempts. Please try again in 15 minutes.' },
  });
  app.post('/api/auth/login', authLimiter(20));
  app.post('/api/auth/register', authLimiter(12));

  // Moderate limiter — admin write operations only (not reads/polls)
  const adminWriteLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 60,             // 60 admin writes per minute per IP
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => ['GET', 'HEAD', 'OPTIONS'].includes(req.method),
    message: { message: 'Too many requests. Please slow down.' },
  });
  app.use('/api/admin', adminWriteLimiter);
}

app.use(session({
  name: 'sid',
  secret: config.security.sessionSecret,
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: config.session.cookieSecure,
    sameSite: 'lax',
    maxAge: 1000 * 60 * 60 * 24, // 1 day
  },
}));

app.use(['/api', '/uploads/driver-documents'], verifyAccountSession);

function accountRateLimit({ max, windowMs }) {
  return rateLimit({
    windowMs,
    max,
    keyGenerator: (req) => String(req.session.userId),
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many requests. Please try again later.' },
  });
}

app.use(['/api/geocode', '/api/route'], requireAuth);
if (enableRateLimits) {
  app.use(['/api/geocode', '/api/route'], accountRateLimit({ max: 120, windowMs: 60_000 }));
  app.post('/api/support/contact', requireAuth, accountRateLimit({ max: 8, windowMs: 15 * 60_000 }));
  app.put(['/api/profile', '/api/profile/password'], requireAuth, accountRateLimit({ max: 15, windowMs: 15 * 60_000 }));
  app.use(['/api/scan', '/api/complaints/drivers/search'], requireAuth, accountRateLimit({ max: 60, windowMs: 60_000 }));
}

// Routes
app.use('/uploads/driver-documents', documentRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/driver', driverRoutes);
app.use('/api/scan', scanRoutes);
app.use('/api/rides', ridesRoutes);
app.use('/api/sos', sosRoutes);
app.use('/api/fuel', fuelRoutes);
app.use('/api/complaints', complaintsRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/fare', fareRoutes);
app.use('/api/ratings', ratingsRoutes);

app.use('/api', createMapsRouter({ geoapifyKey: process.env.GEOAPIFY_KEY }));


// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

app.get('/api/ready', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    await db.query({ sql: 'SELECT 1 FROM trikesecure_migrations LIMIT 1', timeout: 3000 });
    return res.json({ status: 'ready' });
  } catch {
    return res.status(503).json({ status: 'unavailable' });
  }
});

// The Hostinger package puts the built React app beside this server.
const clientBuildRoot = config.clientBuildDir;
const clientIndex = path.join(clientBuildRoot, 'index.html');
if (fs.existsSync(clientIndex)) {
  const clientHtml = fs.readFileSync(clientIndex);
  app.use(express.static(clientBuildRoot));
  app.use((req, res, next) => {
    if (
      req.method !== 'GET' ||
      req.path === '/api' || req.path.startsWith('/api/') ||
      req.path === '/uploads' || req.path.startsWith('/uploads/') ||
      path.extname(req.path)
    ) {
      return next();
    }
    return res.type('html').send(clientHtml);
  });
}

app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.status === 413) return res.status(413).json({ message: 'Request body is too large.' });
  if (error.status >= 400 && error.status < 500) return res.status(error.status).json({ message: 'Invalid request.' });
  console.error('Unhandled request error:', error.code || error.name);
  return res.status(500).json({ message: 'Server error.' });
});

async function start() {
  await runMigrations();
  return new Promise((resolve, reject) => {
    const server = app.listen(config.port, config.host, () => resolve(server));
    server.once('error', reject);
  });
}

async function stop(server) {
  if (server) {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
  await Promise.all([sessionStore.close(), db.end()]);
}

function launch() {
  console.log('Starting TrikeSecure and checking database migrations.');
  start().then((server) => {
    const address = server.address();
    console.log(address?.port ? 'Server running on port ' + address.port : 'TrikeSecure is listening.');
  }).catch((error) => {
    console.error('Unable to start TrikeSecure:', error.message);
    process.exit(1);
  });
}

if (require.main === module) {
  launch();
}

module.exports = { launch, start, stop };
