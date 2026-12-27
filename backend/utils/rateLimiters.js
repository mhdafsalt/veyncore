import rateLimit from 'express-rate-limit';
import { logSecurityEvent } from './securityUtils.js';

/**
 * Lightweight, serverless-safe rate limiter factory matching existing Express rateLimit conventions.
 */
export const createRateLimiter = ({
  windowMs,
  max,
  message,
  event = 'RATE_LIMIT_EXCEEDED',
}) =>
  rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    statusCode: 429,
    handler: (req, res) => {
      logSecurityEvent('warn', event, req);
      res.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
      res.status(429).json({
        success: false,
        message,
        error: 'TOO_MANY_REQUESTS',
      });
    },
  });

// Strict authentication limits
export const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many authentication attempts from this IP. Please try again after 15 minutes.',
  event: 'AUTH_RATE_LIMIT',
});

export const authProfileLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 120,
  message: 'Too many profile verification requests. Please try again shortly.',
  event: 'AUTH_PROFILE_RATE_LIMIT',
});

// Public shopping write/validation protections (never mounted on GET /products browsing)
export const orderCreateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many order attempts from this IP. Please wait a few minutes before retrying.',
  event: 'ORDER_CREATE_RATE_LIMIT',
});

export const orderLookupLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: 'Too many order lookup requests. Please try again later.',
  event: 'ORDER_LOOKUP_RATE_LIMIT',
});

export const couponValidateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 35,
  message: 'Too many promo code attempts. Please wait a few minutes and try again.',
  event: 'COUPON_RATE_LIMIT',
});

export const analyticsWriteLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: 'Too many requests. Please slow down.',
  event: 'ANALYTICS_RATE_LIMIT',
});

export const uploadAdminLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 120,
  message: 'Upload rate limit reached. Please wait a few minutes before uploading more assets.',
  event: 'UPLOAD_RATE_LIMIT',
});

export const cronEndpointLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many scheduler requests.',
  event: 'CRON_RATE_LIMIT',
});
