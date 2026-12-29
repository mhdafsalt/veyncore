import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import fs from 'fs';
import os from 'os';
import mongoose from 'mongoose';
import apiRoutes from './routes/index.js';
import connectDB from './config/db.js';
import notFoundHandler from './middleware/notFoundHandler.js';
import errorHandler from './middleware/errorHandler.js';
import { createCompressionMiddleware } from './utils/responseCache.js';
import { getSafeErrorMessage, logSecurityEvent } from './utils/securityUtils.js';

const app = express();

// Trust reverse proxy hops (e.g. Vercel, AWS) so rate-limiter and req.ip accurately read real client IP
app.set('trust proxy', 1);

// Prevent search engines from indexing backend API responses while allowing crawling to read this directive
app.use((_req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
});

app.use(createCompressionMiddleware({ threshold: 1024 }));

// Baseline Security Headers via Helmet
app.use(
  helmet({
    contentSecurityPolicy: false, // Managed at frontend edge / allows external Cloudinary and WhatsApp origins
    crossOriginResourcePolicy: { policy: 'cross-origin' }, // Crucial so frontend can load assets / APIs across domains
    crossOriginEmbedderPolicy: false,
    frameguard: { action: 'deny' }, // X-Frame-Options: DENY
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' }, // Referrer-Policy
    noSniff: true, // X-Content-Type-Options: nosniff
  })
);

// Dynamic CORS configuration supporting explicitly trusted production origins and local development
const extraConfiguredOrigins = String(process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((o) => o.trim())
  .filter((o) => Boolean(o) && !o.includes('*'));

const allowedOrigins = Array.from(
  new Set(
    [
      'https://veyncore.in',
      'https://www.veyncore.in',
      'https://apiveyncore.vercel.app',
      'https://veyncore-sable.vercel.app',
      process.env.CLIENT_URL ? process.env.CLIENT_URL.trim() : '',
      ...extraConfiguredOrigins,
    ].filter(Boolean)
  )
);

const devOrigins = [
  'http://localhost:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:3001',
];

const VEYNCORE_VERCEL_PREVIEW_RE = /^https:\/\/veyncore(?:-[a-z0-9-]+)*\.vercel\.app$/i;

const corsOptions = {
  origin: (origin, callback) => {
    // Allow server-to-server, mobile app, and CLI health probes (no Origin header)
    if (!origin) return callback(null, true);

    const isProduction = process.env.NODE_ENV === 'production';
    const isAllowedProd = allowedOrigins.includes(origin) || VEYNCORE_VERCEL_PREVIEW_RE.test(origin);
    const isAllowedDev = !isProduction && devOrigins.includes(origin);

    if (isAllowedProd || isAllowedDev) {
      return callback(null, true);
    }
    logSecurityEvent('warn', 'CORS_ORIGIN_BLOCKED', null, { origin });
    const corsError = new Error('CORS policy violation: Origin not allowed.');
    corsError.statusCode = 403;
    return callback(corsError);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Requested-With',
    'Accept',
    'Cache-Control',
    'Pragma',
    'Expires',
    'If-Modified-Since',
    'If-None-Match',
  ],
  exposedHeaders: ['Cache-Control', 'Pragma', 'Expires', 'ETag'],
  maxAge: 86400,
  optionsSuccessStatus: 200,
};

app.use(cors(corsOptions));

// Standard body-parsing middleware (capture rawBody only on webhook paths for HMAC signature verification)
app.use(
  express.json({
    limit: '2mb',
    verify: (req, _res, buf) => {
      const url = String(req.originalUrl || req.url || '');
      if (
        url.includes('/whatsapp/webhook') ||
        url.includes('/webhooks/whatsapp') ||
        url.includes('/webhooks/razorpay')
      ) {
        req.rawBody = buf;
      }
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Database connection & route-gating middleware (fast-path when already connected)
app.use(async (req, res, next) => {
  const isNonDbRoute =
    req.method === 'OPTIONS' ||
    req.path === '/' ||
    req.path.startsWith('/api/health') ||
    req.path.startsWith('/health') ||
    (req.method === 'GET' && req.path.includes('/webhooks/whatsapp'));

  if (isNonDbRoute) {
    return next();
  }

  if (mongoose.connection.readyState === 1) {
    return next();
  }

  // Ensure database is connected before handling database-dependent routes
  try {
    let conn = await connectDB();
    if (conn && mongoose.connection.readyState === 1) {
      return next();
    }

    // Graceful cold-start retry: if connection is handshaking, wait briefly and retry once
    if (mongoose.connection.readyState !== 1) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      conn = await connectDB();
      if (conn && mongoose.connection.readyState === 1) {
        return next();
      }
    }

    return res.status(503).json({
      success: false,
      message: 'Database connection is temporarily unavailable. Please verify MONGODB_URI in Vercel settings and ensure MongoDB Atlas Network Access allows 0.0.0.0/0.',
      error: 'DATABASE_UNAVAILABLE',
      database: 'disconnected',
    });
  } catch (err) {
    console.error('[Database Middleware Error]', err.message);
    return res.status(503).json({
      success: false,
      message: 'Database connection failed. Service temporarily unavailable.',
      error: getSafeErrorMessage(err, 'DATABASE_ERROR'),
      database: 'disconnected',
    });
  }
});

// Static uploads serving for uploaded media assets (safe on read-only serverless filesystems)
const staticUploadOptions = {
  dotfiles: 'deny',
  setHeaders: (res, filePath) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (String(filePath || '').toLowerCase().endsWith('.svg')) {
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Content-Disposition', 'attachment');
    }
  },
};
try {
  const uploadsPath = path.resolve(process.cwd(), 'uploads');
  if (fs.existsSync(uploadsPath)) {
    app.use('/uploads', express.static(uploadsPath, staticUploadOptions));
  }
  const tmpUploadsPath = path.join(os.tmpdir(), 'uploads');
  if (fs.existsSync(tmpUploadsPath)) {
    app.use('/uploads', express.static(tmpUploadsPath, staticUploadOptions));
  }
} catch (e) {
  // Gracefully ignored on read-only environments
}

// Private/authenticated route & error cache security safeguard:
// Never allow orders, admin, auth, user data, or 4xx/5xx errors to inherit public CDN caching
app.use((req, res, next) => {
  const url = String(req.originalUrl || req.url || '');
  const isPrivatePath =
    /^\/(?:api\/)?(?:orders|admin|auth|users|user|webhooks|whatsapp|subscribers|upload)/i.test(url) ||
    Boolean(req.headers.authorization || req.headers.cookie);

  if (isPrivatePath) {
    res.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    res.vary('Authorization');
  }

  const origWriteHead = res.writeHead.bind(res);
  res.writeHead = (statusCode, ...rest) => {
    if (Number(statusCode) >= 400 || isPrivatePath) {
      res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    return origWriteHead(statusCode, ...rest);
  };

  next();
});

// Mount API routes at both /api and root / for seamless flexibility
app.use('/api', apiRoutes);
app.use('/', apiRoutes);

// Root route
app.get('/', (req, res) => {
  res.status(200).json({
    name: 'Veyncore Backend API',
    version: '1.0.0',
    documentation: '/api/health',
  });
});

// 404 handler for undefined routes
app.use(notFoundHandler);

// Centralized error handler
app.use(errorHandler);

export default app;
