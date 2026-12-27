import crypto from 'crypto';
import logger from './logger.js';

/**
 * Constant-time string comparison using fixed-length SHA-256 digests
 * so neither secret length nor prefix leaks via timing side-channels.
 */
export const timingSafeStringEqual = (leftRaw, rightRaw) => {
  const left = typeof leftRaw === 'string' ? leftRaw : '';
  const right = typeof rightRaw === 'string' ? rightRaw : '';
  if (!left || !right) return false;
  const leftDigest = crypto.createHash('sha256').update(left, 'utf8').digest();
  const rightDigest = crypto.createHash('sha256').update(right, 'utf8').digest();
  return crypto.timingSafeEqual(leftDigest, rightDigest);
};

export const maskEmail = (emailRaw = '') => {
  const email = String(emailRaw || '').trim();
  const atIdx = email.indexOf('@');
  if (atIdx <= 1) return atIdx === -1 ? '***' : `***${email.slice(atIdx)}`;
  const domain = email.slice(atIdx + 1);
  return `${email[0]}***${email[atIdx - 1]}@${domain}`;
};

export const maskPhone = (phoneRaw = '') => {
  const digits = String(phoneRaw || '').replace(/\D/g, '');
  if (!digits) return '***';
  return digits.length <= 4 ? '****' : `******${digits.slice(-4)}`;
};

export const getClientIp = (req) => {
  if (!req) return '';
  if (req.ip) return String(req.ip);
  const forwarded = req.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return String(req.socket?.remoteAddress || '');
};

export const maskIp = (ipRaw = '') => {
  const ip = String(ipRaw || '').trim();
  if (!ip) return '';
  if (ip.includes('.')) {
    const parts = ip.split('.');
    return parts.length === 4 ? `${parts[0]}.${parts[1]}.x.x` : 'ipv4';
  }
  if (ip.includes(':')) {
    return `${ip.split(':').slice(0, 2).join(':')}::`;
  }
  return 'unknown';
};

export const logSecurityEvent = (level, event, req = null, meta = {}) => {
  const payload = {
    event,
    ...(req
      ? {
          method: req.method,
          path: req.originalUrl ? String(req.originalUrl).split('?')[0] : req.path,
          ip: maskIp(getClientIp(req)),
        }
      : {}),
    ...meta,
  };
  if (level === 'error') {
    logger.error(`[SECURITY] ${event}`, payload);
  } else if (level === 'warn') {
    logger.warn(`[SECURITY] ${event}`, payload);
  } else {
    logger.info(`[SECURITY] ${event}`, payload);
  }
};

export const getSafeErrorMessage = (err, fallbackMessage = 'Internal server error.') => {
  if (process.env.NODE_ENV === 'development' && err?.message) {
    return err.message;
  }
  return fallbackMessage;
};

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively clones plain objects/arrays while dropping $-prefixed MongoDB operator keys
 * and prototype-pollution keys (__proto__, constructor, prototype).
 */
export const stripDollarKeys = (value, depth = 0) => {
  if (depth > 12 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripDollarKeys(item, depth + 1));
  }
  if (typeof value !== 'object') return value;
  if (value instanceof Date || value instanceof RegExp || Buffer.isBuffer(value)) {
    return value;
  }
  // Preserve Mongoose/BSON ObjectId instances untouched
  if (value._bsontype === 'ObjectId' || value._bsontype === 'ObjectID') {
    return value;
  }

  const out = {};
  for (const key of Object.keys(value)) {
    if (DANGEROUS_KEYS.has(key) || key.startsWith('$')) continue;
    out[key] = stripDollarKeys(value[key], depth + 1);
  }
  return out;
};

/**
 * Extracts only explicit allowlisted top-level fields and strips nested $ operators.
 */
export const pickAllowedFields = (source, allowedKeys) => {
  const out = {};
  if (!source || typeof source !== 'object' || Array.isArray(source)) return out;
  for (const key of allowedKeys) {
    if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined) {
      out[key] = stripDollarKeys(source[key]);
    }
  }
  return out;
};

const HTML_OR_SCRIPT_PREFIX_RE = /^\s*(?:<\?php|<!doctype\s+html|<html\b|<script\b|<iframe\b)/i;
const DANGEROUS_SVG_PATTERNS = [
  /<!entity\b/i,
  /<!doctype\b/i,
  /<script\b/i,
  /<\/script>/i,
  /<foreignobject\b/i,
  /<iframe\b/i,
  /<object\b/i,
  /<embed\b/i,
  /\bon[a-z]+\s*=/i,
  /\b(?:href|xlink:href|src|action)\s*=\s*["']?\s*(?:javascript:|vbscript:|data:text\/html)/i,
  /javascript\s*:/i,
];

/**
 * Inspects uploaded image bytes for default single-image uploads (.jpg, .png, .webp, .gif, .avif, .svg).
 * Rejects MIME/extension spoofing, HTML-disguised-as-image, and SVG payloads with active script/event vectors.
 */
export const inspectDefaultImageBuffer = (file) => {
  const buffer = file?.buffer;
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length < 4) {
    return { valid: false, message: 'Uploaded file appears empty or unreadable.' };
  }

  const originalName = String(file?.originalname || '').trim();
  const ext = (originalName.includes('.') ? `.${originalName.split('.').pop()}` : '').toLowerCase();
  const mime = String(file?.mimetype || '').toLowerCase().split(';')[0].trim();

  const headUtf8 = buffer.subarray(0, Math.min(buffer.length, 4096)).toString('utf8');
  if (HTML_OR_SCRIPT_PREFIX_RE.test(headUtf8)) {
    return {
      valid: false,
      suspicious: true,
      message: 'Rejected HTML or script content disguised as an image.',
    };
  }

  if (ext === '.svg' || mime === 'image/svg+xml') {
    if (ext !== '.svg') {
      return { valid: false, suspicious: true, message: 'SVG content must use the .svg file extension.' };
    }
    const svgText = buffer.toString('utf8');
    if (!/<svg[\s>]/i.test(svgText)) {
      return { valid: false, suspicious: true, message: 'Invalid SVG markup.' };
    }
    if (DANGEROUS_SVG_PATTERNS.some((re) => re.test(svgText))) {
      return {
        valid: false,
        suspicious: true,
        message: 'SVG files containing scripts, event handlers, entities, or unsafe URIs are blocked.',
      };
    }
    return { valid: true, detectedType: 'svg' };
  }

  // Magic byte verification for raster formats
  const b0 = buffer[0];
  const b1 = buffer[1];
  const b2 = buffer[2];
  const b3 = buffer[3];

  const isJpeg = b0 === 0xff && b1 === 0xd8 && b2 === 0xff;
  const isPng =
    buffer.length >= 8 &&
    b0 === 0x89 &&
    b1 === 0x50 &&
    b2 === 0x4e &&
    b3 === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  const isWebp =
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP';
  const ascii6 = buffer.length >= 6 ? buffer.toString('ascii', 0, 6) : '';
  const isGif = ascii6 === 'GIF87a' || ascii6 === 'GIF89a';
  const isAvif =
    buffer.length >= 12 &&
    buffer.toString('ascii', 4, 8) === 'ftyp' &&
    /^(?:avif|avis|mif1|msf1)$/i.test(buffer.toString('ascii', 8, 12));

  if ((ext === '.jpg' || ext === '.jpeg') && isJpeg) return { valid: true, detectedType: 'jpeg' };
  if (ext === '.png' && isPng) return { valid: true, detectedType: 'png' };
  if (ext === '.webp' && isWebp) return { valid: true, detectedType: 'webp' };
  if (ext === '.gif' && isGif) return { valid: true, detectedType: 'gif' };
  if (ext === '.avif' && isAvif) return { valid: true, detectedType: 'avif' };

  return {
    valid: false,
    suspicious: true,
    message: `File signature does not match the claimed ${ext || mime || 'image'} format.`,
  };
};
