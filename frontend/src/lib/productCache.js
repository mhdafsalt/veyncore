/**
 * In-memory client-side product cache and preloader for VEYNCORE.
 * Allows immediate, zero-lag rendering of Product Details Pages
 * by reusing product metadata already fetched by catalog/feed cards.
 */

const memoryCache = new Map();

/**
 * Store a product object in memory keyed by handle and ID
 */
export function setCachedProduct(handleOrId, product) {
  if (!handleOrId || !product) return;
  const key = String(handleOrId).trim().toLowerCase();
  memoryCache.set(key, product);
  if (product.handle) {
    memoryCache.set(String(product.handle).trim().toLowerCase(), product);
  }
  if (product._id) {
    memoryCache.set(String(product._id).trim().toLowerCase(), product);
  }
  if (product.id) {
    memoryCache.set(String(product.id).trim().toLowerCase(), product);
  }
}

/**
 * Retrieve a cached product object by handle or ID
 */
export function getCachedProduct(handleOrId) {
  if (!handleOrId) return null;
  const key = String(handleOrId).trim().toLowerCase();
  return memoryCache.get(key) || null;
}

/**
 * Prefetch high-res image into browser cache on intent (hover / touch)
 */
export function preloadProductImage(imageUrl) {
  if (typeof window === 'undefined' || !imageUrl) return;
  try {
    const img = new Image();
    img.src = imageUrl;
  } catch (e) {
    // Ignore preload errors
  }
}
