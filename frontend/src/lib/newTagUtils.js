/**
 * Frontend 7-Day Automatic NEW Tag Expiry Utilities
 * Mirrors backend `NEW_TAG_WINDOW_MS` (7 * 24h from original publication timestamp)
 * so cached responses also expire cleanly without polling or stale NEW badges.
 */

export const NEW_TAG_WINDOW_DAYS = 7;
export const NEW_TAG_WINDOW_MS = NEW_TAG_WINDOW_DAYS * 24 * 60 * 60 * 1000;

export function getProductPublicationDate(product) {
  if (!product || typeof product !== 'object') return null;
  const rawPub = product.publishedAt || product.createdAt;
  if (!rawPub) return null;
  const d = rawPub instanceof Date ? rawPub : new Date(rawPub);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function isProductPublishedNow(product, now = Date.now()) {
  if (!product || product.isDeleted === true || product.isActive === false) return false;
  const status = product.publishStatus || 'published';
  if (status === 'draft') return false;
  if (status === 'scheduled' && product.scheduledPublishAt) {
    const schedMs = new Date(product.scheduledPublishAt).getTime();
    if (!Number.isFinite(schedMs) || schedMs > now) return false;
  }
  return status === 'published' || status === 'scheduled';
}

export function isWithinNewTagWindow(product, nowMs = Date.now()) {
  if (!isProductPublishedNow(product, nowMs)) return false;
  const pubDate = getProductPublicationDate(product);
  if (!pubDate) return false;
  const elapsed = nowMs - pubDate.getTime();
  return elapsed >= 0 && elapsed < NEW_TAG_WINDOW_MS;
}

/**
 * Evaluates effective tagline for product cards & PDP:
 * - Non-NEW manual taglines (SALE, BESTSELLER, HOT, etc.) always remain unchanged.
 * - NEW is displayed only while within 7 * 24 hours of publication; returns '' (NONE) once expired.
 */
export function getEffectiveProductBadge(product, nowMs = Date.now()) {
  if (!product || typeof product !== 'object') return '';
  const raw = typeof product.badge === 'string' ? product.badge.trim() : '';
  if (!raw) return '';
  if (raw.toUpperCase() === 'NEW') {
    return isWithinNewTagWindow(product, nowMs) ? 'NEW' : '';
  }
  return raw;
}

export function getRemainingNewTagDuration(product, nowMs = Date.now()) {
  const pubDate = getProductPublicationDate(product);
  if (!pubDate) return 0;
  return Math.max(0, pubDate.getTime() + NEW_TAG_WINDOW_MS - nowMs);
}

/**
 * Resolves the primary card/gallery display badge with SOLD OUT stock priority:
 * - Out-of-stock products always show 'SOLD OUT' (overriding NEW, SALE, or other labels).
 * - In-stock products preserve their existing effective badge unchanged.
 */
export function resolveCardDisplayBadge(baseBadge, isSoldOut = false) {
  if (isSoldOut) return 'SOLD OUT';
  return typeof baseBadge === 'string' ? baseBadge : '';
}
