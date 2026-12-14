/**
 * In-memory client-side product cache and preloader for VEYNCORE.
 * Allows immediate, zero-lag rendering of Product Details Pages
 * with strict TTL expiration, duplicate-request prevention, and
 * cache invalidation on admin updates.
 */

const memoryCache = new Map();
const preloadedImages = new Set();
const CACHE_TTL_MS = 60 * 1000; // 60 seconds TTL to ensure freshness
const MAX_CACHE_ENTRIES = 100;

/**
 * Store a product object in memory with timestamp
 */
export function setCachedProduct(handleOrId, product) {
  if (typeof window === 'undefined' || !handleOrId || !product) return;
  
  // Prune cache cleanly before exceeding max entries
  while (memoryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey === undefined) break;
    memoryCache.delete(oldestKey);
  }

  const key = String(handleOrId).trim().toLowerCase();
  const entry = { product, timestamp: Date.now() };

  memoryCache.set(key, entry);
  if (product.handle) {
    memoryCache.set(String(product.handle).trim().toLowerCase(), entry);
  }
  if (product._id) {
    memoryCache.set(String(product._id).trim().toLowerCase(), entry);
  }
  if (product.id) {
    memoryCache.set(String(product.id).trim().toLowerCase(), entry);
  }
}

/**
 * Retrieve a cached product object if not expired
 */
export function getCachedProduct(handleOrId) {
  if (typeof window === 'undefined' || !handleOrId) return null;
  const key = String(handleOrId).trim().toLowerCase();
  const entry = memoryCache.get(key);
  if (!entry) return null;

  // Check TTL freshness
  if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
    memoryCache.delete(key);
    return null;
  }

  return entry.product;
}

/**
 * Invalidate a specific product or clear entire cache
 */
export function invalidateCachedProduct(handleOrId = null) {
  if (!handleOrId) {
    memoryCache.clear();
    preloadedImages.clear();
    return;
  }
  const key = String(handleOrId).trim().toLowerCase();
  memoryCache.delete(key);
}

/**
 * Prefetch high-res image into browser cache on intent (hover / touch)
 * Deduplicates requests to prevent redundant network usage on mobile
 */
export function preloadProductImage(imageUrl) {
  if (typeof window === 'undefined' || !imageUrl) return;
  if (preloadedImages.has(imageUrl)) return;

  // Cap image preload cache size via FIFO eviction (preserve active warm entries)
  while (preloadedImages.size >= 80) {
    const oldestImg = preloadedImages.values().next().value;
    if (oldestImg === undefined) break;
    preloadedImages.delete(oldestImg);
  }

  preloadedImages.add(imageUrl);

  try {
    const img = new Image();
    img.src = imageUrl;
  } catch (e) {
    // Ignore preload errors
  }
}
