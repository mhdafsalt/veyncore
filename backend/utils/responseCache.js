import zlib from 'node:zlib';

const MAX_CACHE_ENTRIES = 120;
const responseCache = new Map();

export function getCachedResponse(key) {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    responseCache.delete(key);
    return null;
  }
  return entry.value;
}

export function setCachedResponse(key, value, ttlMs = 15000) {
  if (!key || ttlMs <= 0) return;
  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey !== undefined) {
      responseCache.delete(oldestKey);
    }
  }
  responseCache.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
}

export function invalidateCacheByPrefix(prefix) {
  if (!prefix) return;
  for (const key of responseCache.keys()) {
    if (key.startsWith(prefix)) {
      responseCache.delete(key);
    }
  }
}

export function invalidateAllPublicCaches() {
  responseCache.clear();
}

export function invalidateProductRelatedCaches() {
  invalidateCacheByPrefix('products:');
  invalidateCacheByPrefix('productDetail:');
  invalidateCacheByPrefix('productHead:');
  invalidateCacheByPrefix('related:');
  invalidateCacheByPrefix('launchSales:');
  invalidateCacheByPrefix('coupons:');
}

export function invalidateContentCaches() {
  invalidateCacheByPrefix('content:');
  invalidateCacheByPrefix('coupons:');
}

export function invalidateCouponCaches() {
  invalidateCacheByPrefix('coupons:');
}

/**
 * Lightweight zero-dependency gzip compression middleware for persistent Node Express servers.
 * Serverless runtimes (Vercel Edge) already handle response compression at the edge.
 */
export function createCompressionMiddleware({ threshold = 1024 } = {}) {
  const isServerless = Boolean(
    process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.AWS_EXECUTION_ENV
  );

  return (req, res, next) => {
    if (isServerless || req.method === 'HEAD') {
      return next();
    }
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (!/\bgzip\b/i.test(acceptEncoding)) {
      return next();
    }

    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (
        res.headersSent ||
        res.statusCode === 204 ||
        res.statusCode === 304 ||
        res.getHeader('Content-Encoding')
      ) {
        return originalJson(body);
      }

      let payload;
      try {
        payload = JSON.stringify(body);
      } catch {
        return originalJson(body);
      }

      const buf = Buffer.from(payload, 'utf8');
      if (buf.length < threshold) {
        return originalJson(body);
      }

      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      zlib.gzip(buf, { level: 6 }, (err, compressed) => {
        if (err || res.headersSent) {
          if (!res.headersSent) {
            return originalJson(body);
          }
          return undefined;
        }
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Content-Length', compressed.length);
        return res.end(compressed);
      });
      return res;
    };

    return next();
  };
}
