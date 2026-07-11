import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import 'express-async-errors';
import https from 'https';
import http from 'http';
import connectDB from './config/database.js';
import errorHandler from './middleware/errorHandler.js';
import authRoutes from './routes/auth.js';
import examRoutes from './routes/exams.js';
import questionRoutes from './routes/questions.js';
import attemptRoutes from './routes/attempts.js';
import userRoutes from './routes/users.js';
import materialRoutes from './routes/materials.js';
import adRoutes from './routes/ads.js';
import mediaGalleryRoutes from './routes/mediaGallery.js';
import magazineRoutes from './routes/magazines.js';
import mediaCategoryRoutes from './routes/mediaCategories.js';

// Load environment variables
dotenv.config();

// Connect to MongoDB
connectDB();

const app = express();

// ─── CORS ────────────────────────────────────────────────────────────────────
const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);

const defaultOrigins = [
  'http://localhost:5173',
  'http://localhost:8080',
  'http://localhost:3000',
  'http://localhost:4173',
];

const allAllowedOrigins = [...new Set([...defaultOrigins, ...allowedOrigins])];

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (allAllowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      console.warn(`CORS blocked: ${origin}`);
      callback(new Error(`CORS policy: origin ${origin} not allowed`));
    }
  },
  credentials: true,
}));

app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ limit: '100mb', extended: true }));

// ─── API Routes ───────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/exams', examRoutes);
app.use('/api/questions', questionRoutes);
app.use('/api/attempts', attemptRoutes);
app.use('/api/users', userRoutes);
app.use('/api/materials', materialRoutes);
app.use('/api/ads', adRoutes);
app.use('/api/media-gallery', mediaGalleryRoutes);
app.use('/api/media-categories', mediaCategoryRoutes);
app.use('/api/magazines', magazineRoutes);

// ─── Health check (also used by the keep-alive pinger) ───────────────────────
app.get('/api/health', (req, res) => {
  res.json({
    status: 'OK',
    message: 'ExamMaster Pro API is running',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

// ─── 404 handler ─────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route not found',
  });
});

// ─── Error handler ────────────────────────────────────────────────────────────
app.use(errorHandler);

// ─── Start server ─────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`
╔════════════════════════════════════════╗
║   ExamMaster Pro API Server Running    ║
║   🚀 Port: ${PORT}                        ║
║   📨 API: http://localhost:${PORT}/api     ║
║   ✅ Status: Ready for requests        ║
╚════════════════════════════════════════╝
  `);

  // ─── Keep-alive pinger (prevents Render free tier sleep) ─────────────────
  // Pings this server's own /api/health endpoint every 5 minutes.
  // On Render free tier the instance sleeps after ~15 min of no requests;
  // this self-ping keeps it awake indefinitely.
  startKeepAlivePinger();
});

// ─── Keep-Alive Pinger ────────────────────────────────────────────────────────
function startKeepAlivePinger() {
  const PING_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

  // Build the URL to ping:
  //  - On Render, RENDER_EXTERNAL_URL is injected automatically (e.g. https://myapp.onrender.com)
  //  - Fallback to self-hosted localhost health check
  const renderUrl = process.env.RENDER_EXTERNAL_URL;
  const selfUrl   = renderUrl
    ? `${renderUrl}/api/health`
    : `http://localhost:${process.env.PORT || 5000}/api/health`;

  const isHttps  = selfUrl.startsWith('https');
  const requester = isHttps ? https : http;

  function ping() {
    const startTime = Date.now();
    requester.get(selfUrl, (res) => {
      const duration = Date.now() - startTime;
      console.log(`[Keep-Alive] ✅ Pinged ${selfUrl} → ${res.statusCode} (${duration}ms) at ${new Date().toISOString()}`);
      // Consume response body to free the socket
      res.resume();
    }).on('error', (err) => {
      console.warn(`[Keep-Alive] ⚠️  Ping failed: ${err.message}`);
    });
  }

  // First ping after 1 minute (give the DB time to fully connect)
  setTimeout(() => {
    ping();
    // Then every 5 minutes
    setInterval(ping, PING_INTERVAL_MS);
  }, 60 * 1000);

  console.log(`[Keep-Alive] 🏓 Pinger started — will ping ${selfUrl} every 5 minutes`);
}

export default app;
