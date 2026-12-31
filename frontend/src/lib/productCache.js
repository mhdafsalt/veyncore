/**
 * In-memory client-side product cache and preloader for VEYNCORE.
 * Allows immediate, zero-lag rendering of Product Details Pages
 * with strict TTL expiration, duplicate-request prevention, and
 * cache invalidation on admin updates.
 */

const memoryCache = new Map();
const preloadedImages = new Set();
const previewImageCache = new Map();
const CACHE_TTL_MS = 60 * 1000; // 60 seconds TTL to ensure freshness
const MAX_CACHE_ENTRIES = 100;
const MAX_PREVIEW_ENTRIES = 100;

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
export function getCachedProduct(handleOrId, { allowStale = false } = {}) {
  if (typeof window === 'undefined' || !handleOrId) return null;
  const key = String(handleOrId).trim().toLowerCase();
  const entry = memoryCache.get(key);
  if (!entry) return null;

  // Check TTL freshness
  if (!allowStale && Date.now() - entry.timestamp > CACHE_TTL_MS) {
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
    previewImageCache.clear();
    return;
  }
  const key = String(handleOrId).trim().toLowerCase();
  memoryCache.delete(key);
  previewImageCache.delete(key);
}

/**
 * Record the exact rendered card image URL (`img.currentSrc`) for a product handle
 * or source media URL so the PDP gallery can display that already-cached bitmap at Frame 0
 * while the higher-resolution PDP asset finishes loading.
 */
export function setCachedPreviewImage(keyOrUrl, renderedUrl) {
  if (typeof window === 'undefined' || !keyOrUrl || !renderedUrl) return;
  const key = String(keyOrUrl).trim().toLowerCase();
  const val = String(renderedUrl).trim();
  if (!key || !val) return;

  while (previewImageCache.size >= MAX_PREVIEW_ENTRIES) {
    const oldestKey = previewImageCache.keys().next().value;
    if (oldestKey === undefined) break;
    previewImageCache.delete(oldestKey);
  }
  previewImageCache.set(key, val);
}

export function getCachedPreviewImage(...keysOrUrls) {
  if (typeof window === 'undefined') return '';
  for (const candidate of keysOrUrls) {
    if (!candidate) continue;
    const key = String(candidate).trim().toLowerCase();
    if (!key) continue;
    const hit = previewImageCache.get(key);
    if (hit) return hit;
  }
  return '';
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
