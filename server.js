const express = require('express');
const cors = require('cors');
const apiRoutes = require('./src/routes');
const { port, initializeDatabase } = require('./src/config/database');

const app = express();

const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const vercelFrontendPattern = /^https:\/\/frontend(?:-[a-z0-9-]+)?-pooja-be2d\.vercel\.app$/;

app.use(cors({
  origin(origin, callback) {
    if (
      !origin
      || allowedOrigins.length === 0
      || allowedOrigins.includes(origin)
      || origin === 'https://frontend-dprjfz7zl-pooja-be2d.vercel.app'
      || vercelFrontendPattern.test(origin)
    ) {
      return callback(null, true);
    }
    return callback(new Error('Origin not allowed by CORS'));
  }
}));
app.use(express.json({ limit: '8mb' }));

let databaseReady;
async function ensureDatabase(req, res, next) {
  try {
    databaseReady ||= initializeDatabase();
    await databaseReady;
    next();
  } catch (error) {
    res.status(503).json({ message: 'Database is temporarily unavailable.' });
  }
}

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', services: ['attendance-api'] });
});
app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    message: 'Attendance backend is running',
    health: '/api/health'
  });
});
app.use('/api', ensureDatabase, apiRoutes);

app.use((error, req, res, next) => {
  if (error.message === 'Origin not allowed by CORS') {
    return res.status(403).json({ message: error.message });
  }
  return res.status(500).json({ message: 'Unexpected server error.' });
});

if (require.main === module) {
  initializeDatabase()
    .then(() => app.listen(port, () => console.log(`Attendance server running on port ${port}`)))
    .catch((error) => {
      console.error('Unable to start attendance server:', error.message);
      process.exitCode = 1;
    });
}

module.exports = app;
