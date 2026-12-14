/**
 * Shared Category-Based Related Products Matching & Ranking Utilities
 * Dynamically matches products within the exact storefront division (category)
 * and normalized product category/subcategory (subCategory / fit / swipeCategory)
 * without hardcoding category names or falling back to unrelated categories.
 */

export const normalizeCategorySlug = (value = '') =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

export const toSingularCategoryToken = (value = '') => {
  const slug = normalizeCategorySlug(value);
  if (!slug) return '';
  if (slug.length > 4 && slug.endsWith('ies')) {
    return `${slug.slice(0, -3)}y`;
  }
  if (
    slug.length > 4 &&
    slug.endsWith('es') &&
    (slug.endsWith('ches') ||
      slug.endsWith('shes') ||
      slug.endsWith('xes') ||
      slug.endsWith('zes') ||
      slug.endsWith('sses') ||
      slug.endsWith('tches'))
  ) {
    return slug.slice(0, -2);
  }
  if (slug.length > 3 && slug.endsWith('s') && !slug.endsWith('ss')) {
    return slug.slice(0, -1);
  }
  return slug;
};

/**
 * Extracts normalized division & category/subcategory tokens for any product.
 */
export function extractProductTaxonomy(product = {}) {
  const isObject = Boolean(
    product?.isObject || String(product?.category || '').toUpperCase().trim() === 'VEYN-OBJECTS'
  );

  const subRaw = String(product?.subCategory || '').trim();
  const fitRaw = String(product?.fit || '').trim();
  const swipeRaw = String(product?.swipeCategory || '').trim();

  const subToken = toSingularCategoryToken(subRaw);
  const fitToken = toSingularCategoryToken(fitRaw);
  const swipeToken = toSingularCategoryToken(swipeRaw);

  const primaryToken = subToken || fitToken || swipeToken || '';
  const primaryRaw = subRaw || fitRaw || swipeRaw || '';

  const secondaryToken =
    (fitToken && fitToken !== primaryToken && fitToken) ||
    (swipeToken && swipeToken !== primaryToken && swipeToken) ||
    '';

  const allTokens = new Set([subToken, fitToken, swipeToken].filter(Boolean));

  return {
    isObject,
    primaryToken,
    primaryRaw,
    secondaryToken,
    allTokens,
  };
}

/**
 * Builds a stem pattern string for case-insensitive Mongo candidate pre-filtering
 * before strict normalized token comparison.
 */
export function buildCategoryStemPattern(rawCategory = '') {
  const clean = String(rawCategory || '').trim();
  if (!clean) return '';
  let stem = clean;
  if (stem.length > 4 && /ies$/i.test(stem)) {
    stem = stem.slice(0, -3);
  } else if (stem.length > 4 && /(ches|shes|xes|zes|sses|tches)$/i.test(stem)) {
    stem = stem.slice(0, -2);
  } else if (stem.length > 3 && /s$/i.test(stem) && !/ss$/i.test(stem)) {
    stem = stem.slice(0, -1);
  }
  return stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Filters, scores, and deterministically sorts related products for a source product.
 * Priority:
 *  1. Same category + matching secondary subcategory (when distinct)
 *  2. Same category
 *  Within matching tier: In-Stock > Featured > sortOrder asc > newest > _id
 */
export function selectRelatedProducts(sourceProduct, candidates = [], limit = 4, isAvailableFn = null) {
  if (!sourceProduct || !Array.isArray(candidates) || candidates.length === 0) {
    return [];
  }

  const maxItems = Math.max(1, Math.min(12, Number(limit) || 4));
  const sourceId = sourceProduct?._id ? String(sourceProduct._id) : '';
  const sourceHandle = String(sourceProduct?.handle || '').trim().toLowerCase();
  const sourceTax = extractProductTaxonomy(sourceProduct);

  const seenIds = new Set();
  const scored = [];

  for (const cand of candidates) {
    if (!cand) continue;
    const candId = cand._id || cand.id ? String(cand._id || cand.id) : '';
    const candHandle = String(cand.handle || '').trim().toLowerCase();

    if ((sourceId && candId && candId === sourceId) || (sourceHandle && candHandle && candHandle === sourceHandle)) {
      continue;
    }

    const dedupeKey = candId || candHandle;
    if (!dedupeKey || seenIds.has(dedupeKey)) continue;

    const candTax = extractProductTaxonomy(cand);
    if (candTax.isObject !== sourceTax.isObject) continue;

    let matchTier = 0;
    if (sourceTax.primaryToken) {
      if (!candTax.allTokens.has(sourceTax.primaryToken)) {
        continue;
      }
      matchTier =
        sourceTax.secondaryToken && candTax.allTokens.has(sourceTax.secondaryToken) ? 2 : 1;
    } else {
      // Legacy fallback only when source item has no category/subcategory metadata
      matchTier = 1;
    }

    seenIds.add(dedupeKey);

    const available =
      typeof isAvailableFn === 'function' ? Boolean(isAvailableFn(cand)) : cand.inStock !== false;
    const featured = Boolean(cand.featured);
    const sortOrder =
      cand.sortOrder !== undefined && cand.sortOrder !== null && Number.isFinite(Number(cand.sortOrder))
        ? Number(cand.sortOrder)
        : Number.MAX_SAFE_INTEGER;
    const tsRaw = cand.publishedAt || cand.createdAt;
    const ts = tsRaw ? new Date(tsRaw).getTime() : 0;

    scored.push({
      cand,
      matchTier,
      available,
      featured,
      sortOrder,
      ts: Number.isFinite(ts) ? ts : 0,
      dedupeKey,
    });
  }

  scored.sort((a, b) => {
    if (b.matchTier !== a.matchTier) return b.matchTier - a.matchTier;
    if (b.available !== a.available) return b.available ? 1 : -1;
    if (b.featured !== a.featured) return b.featured ? 1 : -1;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    if (b.ts !== a.ts) return b.ts - a.ts;
    return b.dedupeKey.localeCompare(a.dedupeKey);
  });

  return scored.slice(0, maxItems).map((entry) => entry.cand);
}
