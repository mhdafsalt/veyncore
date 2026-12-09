import { isProductPubliclyVisible } from '../models/product.model.js';

export const NEW_TAG_WINDOW_DAYS = 7;
export const NEW_TAG_WINDOW_MS = NEW_TAG_WINDOW_DAYS * 24 * 60 * 60 * 1000;

/**
 * Resolves the authoritative publication timestamp for NEW tag expiry.
 * Prefers `publishedAt`, falling back cleanly to original `createdAt` for legacy items.
 * Never uses `updatedAt` so ordinary product edits do not reset the 7-day window.
 */
export function getProductPublicationDate(product) {
  if (!product || typeof product !== 'object') return null;
  const rawPub = product.publishedAt || product.createdAt;
  if (!rawPub) return null;
  const d = rawPub instanceof Date ? rawPub : new Date(rawPub);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Returns true strictly when a product is publicly published and `now < publishedAt + 7 days`.
 */
export function isWithinNewTagWindow(product, now = new Date()) {
  if (!product || !isProductPubliclyVisible(product, now)) return false;
  const pubDate = getProductPublicationDate(product);
  if (!pubDate) return false;
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const elapsedMs = nowMs - pubDate.getTime();
  return elapsedMs >= 0 && elapsedMs < NEW_TAG_WINDOW_MS;
}

/**
 * Computes the effective customer-facing tagline for a product at `now`.
 * - Manual non-NEW taglines (SALE, BESTSELLER, HOT, RESTOCKED, etc.) are preserved indefinitely.
 * - NEW is shown only while published and < 7 * 24h from original publication; returns '' (NONE) after expiry.
 */
export function resolveEffectiveProductBadge(product, now = new Date()) {
  if (!product || typeof product !== 'object') return '';
  const raw = typeof product.badge === 'string' ? product.badge.trim() : '';
  if (!raw) return '';
  if (raw.toUpperCase() === 'NEW') {
    return isWithinNewTagWindow(product, now) ? 'NEW' : '';
  }
  return raw;
}

/**
 * Builds MongoDB filter condition matching products whose effective publication timestamp
 * is within the trailing 7-day window. Exact `< 7 * 24h` boundary is verified after query.
 */
export function buildSevenDayNewWindowFilter(now = new Date()) {
  const cutoff = new Date(now.getTime() - NEW_TAG_WINDOW_MS);
  return {
    $or: [
      { publishedAt: { $gte: cutoff, $lte: now } },
      { publishedAt: null, createdAt: { $gte: cutoff, $lte: now } },
      { publishedAt: { $exists: false }, createdAt: { $gte: cutoff, $lte: now } },
    ],
  };
}

/**
 * Returns public product payload with authoritative dynamically evaluated `badge` (NONE = '')
 * and preserves `publishedAt` / `createdAt` so frontend caches can re-evaluate expiry without polling.
 */
export function applyEffectiveProductTagline(product, now = new Date()) {
  if (!product || typeof product !== 'object') return product;
  const effectiveBadge = resolveEffectiveProductBadge(product, now);
  return {
    ...product,
    badge: effectiveBadge,
    effectiveBadge,
    isNewTagActive: isWithinNewTagWindow(product, now),
  };
}
