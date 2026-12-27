import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import User from '../models/user.model.js';
import { connectDB } from '../config/db.js';
import { logSecurityEvent } from '../utils/securityUtils.js';

const verifyJwtAndLoadUser = async (token) => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    return { error: 'MISSING_SECRET' };
  }

  let decoded;
  try {
    decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
  } catch (err) {
    return { error: 'INVALID_TOKEN', reason: err?.name || 'JsonWebTokenError' };
  }

  const userId = decoded?.id ? String(decoded.id).trim() : '';
  if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
    return { error: 'INVALID_CLAIMS' };
  }

  if (mongoose.connection.readyState !== 1 && typeof User.findById === 'function' && User.findById.name === 'findById') {
    await connectDB().catch(() => null);
  }

  let user;
  try {
    user = await User.findById(userId).select('-password').lean();
  } catch (dbErr) {
    if (mongoose.connection.readyState !== 1 || /must be connected|topology|selection|timeout|ENOTFOUND|ECONNREFUSED/i.test(String(dbErr?.message || ''))) {
      return { error: 'DATABASE_UNAVAILABLE' };
    }
    throw dbErr;
  }

  if (!user) {
    return { error: 'USER_NOT_FOUND' };
  }

  if (user.isActive === false) {
    return { error: 'ACCOUNT_DISABLED' };
  }

  return { user };
};

/**
 * Authentication Middleware
 * Validates JWT from Authorization Bearer header and attaches authoritative DB req.user
 */
export const authenticate = async (req, res, next) => {
  try {
    let token = null;
    const authHeader = req.headers.authorization;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    }

    if (!token) {
      res.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Please sign in to continue.',
      });
    }

    const result = await verifyJwtAndLoadUser(token);
    if (result.error === 'MISSING_SECRET') {
      console.error('[Auth Middleware] Critical configuration error: JWT_SECRET environment variable is missing.');
      return res.status(500).json({
        success: false,
        message: 'Authentication service configuration error. Please contact administrator.',
      });
    }

    if (result.error === 'DATABASE_UNAVAILABLE') {
      res.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
      return res.status(503).json({
        success: false,
        message: 'Database connection is temporarily unavailable. Please try again shortly.',
        error: 'DATABASE_UNAVAILABLE',
      });
    }

    if (result.error) {
      res.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
      logSecurityEvent('warn', 'INVALID_JWT_ATTEMPT', req, { error: result.error, reason: result.reason });
      return res.status(401).json({
        success: false,
        message:
          result.error === 'USER_NOT_FOUND'
            ? 'The user account associated with this token no longer exists.'
            : result.error === 'ACCOUNT_DISABLED'
            ? 'Your account has been disabled. Please contact support.'
            : 'Session expired or invalid. Please sign in again.',
      });
    }

    req.user = result.user;
    next();
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Authentication failed due to internal server error.',
    });
  }
};

/**
 * Optional Authentication Middleware
 * Attaches req.user when a valid Bearer JWT is supplied; silently continues as guest otherwise.
 */
export const optionalAuthenticate = async (req, _res, next) => {
  try {
    req.user = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token) {
        const result = await verifyJwtAndLoadUser(token);
        if (result.user) {
          req.user = result.user;
        }
      }
    }
  } catch {
    req.user = null;
  }
  next();
};

/**
 * Admin Authorization Middleware
 * Strictly enforces that req.user has role === 'admin' from current DB record
 */
export const requireAdmin = (req, res, next) => {
  if (!req.user) {
    res.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    return res.status(401).json({
      success: false,
      message: 'Authentication required before checking admin authorization.',
    });
  }

  if (req.user.role !== 'admin') {
    res.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    logSecurityEvent('warn', 'UNAUTHORIZED_ADMIN_ACCESS', req, {
      userId: String(req.user._id || ''),
      role: req.user.role,
    });
    return res.status(403).json({
      success: false,
      message: 'Access denied: Administrator privileges required.',
    });
  }

  next();
};

export default {
  authenticate,
  optionalAuthenticate,
  requireAdmin,
};
