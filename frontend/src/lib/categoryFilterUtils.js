/**
 * Category Filtration Utilities for VEYNCORE
 * Provides unified, robust, slug-aware category matching and defaults
 * across All Drops, Objects Drops, SubCategories, and Storefront carousels.
 */

export const DEFAULT_SELECTS_CATEGORIES = [
  { id: 'all', label: 'ALL DROPS' },
  { id: 'baggy', label: 'BAGGY' },
  { id: 'bootcut', label: 'BOOTCUT' },
  { id: 'wide', label: 'WIDE LEG' },
  { id: 'straight', label: 'STRAIGHT' },
  { id: 'cargo', label: 'CARGO' },
  { id: 'denims', label: 'DENIMS' },
  { id: 'tops', label: 'TOPS' },
];

export const DEFAULT_OBJECTS_CATEGORIES = [
  { id: 'all', label: 'ALL' },
  { id: 'bags', label: 'BAGS & UTILITY' },
  { id: 'chains', label: 'CHAINS & HARDWARE' },
  { id: 'caps', label: 'CAPS & HEADWEAR' },
  { id: 'shades', label: 'SHADES & EYEWEAR' },
  { id: 'bracelets', label: 'BRACELETS' },
];

/**
 * Normalizes any category string into an alphanumeric slug for safe comparisons
 */
export const toCategorySlug = (str = '') =>
  String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/**
 * Robust category matching function.
 * Matches a product against a target category key or slug with:
 * - Exact and slug-normalized matching
 * - Singular/plural tolerance ('top'/'tops', 'baggy'/'baggies', 'denim'/'denims', 'cap'/'caps')
 * - Streetwear alias matching ('wide' <-> 'wide leg', 'straight' <-> 'stright', 'caps' <-> 'headwear')
 * - Denims vs Tops exclusivity (denims includes all pants fits, excludes tops/tees)
 * - Word-boundary title search
 */
export function matchProductCategory(product, targetCategory) {
  if (!product || !targetCategory) return false;
  const targetRaw = String(targetCategory).toLowerCase().trim();
  if (!targetRaw || targetRaw === 'all' || targetRaw === 'all-drops') return true;

  const targetSlug = toCategorySlug(targetRaw);
  if (!targetSlug) return true;

  const pSub = String(product.subCategory || '').toLowerCase().trim();
  const pFit = String(product.fit || '').toLowerCase().trim();
  const pSwipe = String(product.swipeCategory || '').toLowerCase().trim();
  const pTitle = String(product.title || '').toLowerCase().trim();
  const pCat = String(product.category || '').toUpperCase().trim();

  const subSlug = toCategorySlug(pSub);
  const fitSlug = toCategorySlug(pFit);
  const swipeSlug = toCategorySlug(pSwipe);

  // Strict separation: VEYN-SELECTS and VEYN-OBJECTS are completely independent
  const isObjectTarget = [
    'bags', 'chains', 'caps', 'shades', 'bracelets', 'hardware', 'eyewear', 'headwear',
    'watches', 'belts', 'wallets', 'rings', 'accessories', 'utility'
  ].includes(targetSlug);
  const isSelectsTarget = [
    'denims', 'denim', 'baggy', 'bootcut', 'wide', 'wideleg', 'straight', 'cargo', 'tops', 'top', 'tees'
  ].includes(targetSlug);

  const isObjectProduct = Boolean(product?.isObject || pCat === 'VEYN-OBJECTS');

  if (isObjectProduct && isSelectsTarget) {
    return false;
  }
  if (!isObjectProduct && isObjectTarget) {
    return false;
  }

  // 1. Direct or slug equality on any category field
  if (
    pSub === targetRaw ||
    pFit === targetRaw ||
    pSwipe === targetRaw ||
    (subSlug && subSlug === targetSlug) ||
    (fitSlug && fitSlug === targetSlug) ||
    (swipeSlug && swipeSlug === targetSlug)
  ) {
    return true;
  }

  // 2. Singular/Plural tolerance
  const toSingular = (s = '') => {
    if (!s) return '';
    if (s.endsWith('ies')) return s.slice(0, -3) + 'y';
    if (s.endsWith('es') && (s.endsWith('shes') || s.endsWith('ches') || s.endsWith('xes') || s.endsWith('zes') || s.endsWith('sses') || s.endsWith('tches'))) {
      return s.slice(0, -2);
    }
    if (s.endsWith('s') && !s.endsWith('ss')) return s.slice(0, -1);
    return s;
  };
  const targetSingular = toSingular(targetSlug);
  const subSingular = toSingular(subSlug);
  const fitSingular = toSingular(fitSlug);
  const swipeSingular = toSingular(swipeSlug);
  if (
    (targetSingular && subSingular && targetSingular === subSingular) ||
    (targetSingular && fitSingular && targetSingular === fitSingular) ||
    (targetSingular && swipeSingular && targetSingular === swipeSingular)
  ) {
    return true;
  }

  // 3. Domain-Specific Streetwear Category Mappings

  // --- TOPS (Tees, T-shirts, Hoodies, Shirts, Jackets, Sweaters) ---
  if (targetSlug === 'top' || targetSlug === 'tops' || targetSlug === 'tees' || targetSlug === 'tee') {
    if (isObjectProduct) return false;
    return (
      subSlug.includes('top') ||
      fitSlug.includes('top') ||
      subSlug.includes('tee') ||
      subSlug.includes('shirt') ||
      subSlug.includes('hoodie') ||
      subSlug.includes('jacket') ||
      subSlug.includes('sweater') ||
      /\b(top|tops|tee|tees|t-shirt|shirt|hoodie|jacket|sweater|knit|polo)\b/i.test(pTitle)
    );
  }

  // --- DENIMS (All denim fits & pants; strictly excludes tops & accessories) ---
  if (targetSlug === 'denim' || targetSlug === 'denims') {
    if (isObjectProduct) return false;
    const isTopItem =
      subSlug.includes('top') ||
      fitSlug.includes('top') ||
      subSlug.includes('tee') ||
      subSlug.includes('shirt') ||
      subSlug.includes('hoodie') ||
      /\b(top|tops|tee|tees|t-shirt|shirt|hoodie|jacket)\b/i.test(pTitle);
    if (isTopItem) return false;

    if (subSlug.includes('accessory') || subSlug.includes('accessories')) return false;

    return (
      subSlug.includes('denim') ||
      fitSlug.includes('denim') ||
      subSlug.includes('jean') ||
      fitSlug.includes('jean') ||
      subSlug.includes('baggy') ||
      fitSlug.includes('baggy') ||
      subSlug.includes('bootcut') ||
      fitSlug.includes('bootcut') ||
      subSlug.includes('wide') ||
      fitSlug.includes('wide') ||
      subSlug.includes('straight') ||
      subSlug.includes('stright') ||
      fitSlug.includes('straight') ||
      fitSlug.includes('stright') ||
      subSlug.includes('cargo') ||
      fitSlug.includes('cargo') ||
      /\b(denim|jean|jeans|pant|pants|trousers|bottoms|baggy|bootcut|wide|straight|cargo)\b/i.test(pTitle) ||
      (pCat === 'VEYN-SELECTS' && (subSlug === '' || subSlug === 'denims'))
    );
  }

  // --- WIDE / WIDE LEG ---
  if (targetSlug === 'wide' || targetSlug === 'wideleg' || targetSlug === 'wide-leg') {
    if (isObjectProduct) return false;
    return (
      subSlug.includes('wide') ||
      fitSlug.includes('wide') ||
      swipeSlug.includes('wide') ||
      /\bwide\b/i.test(pTitle)
    );
  }

  // --- BAGGY ---
  if (targetSlug === 'baggy' || targetSlug === 'baggies') {
    if (isObjectProduct) return false;
    return (
      subSlug.includes('baggy') ||
      fitSlug.includes('baggy') ||
      swipeSlug.includes('baggy') ||
      /\bbaggy\b/i.test(pTitle)
    );
  }

  // --- BOOTCUT ---
  if (targetSlug === 'bootcut' || targetSlug === 'boot') {
    if (isObjectProduct) return false;
    return (
      subSlug.includes('boot') ||
      fitSlug.includes('boot') ||
      swipeSlug.includes('boot') ||
      /\bbootcut\b/i.test(pTitle)
    );
  }

  // --- STRAIGHT / STRIGHT ---
  if (targetSlug === 'straight' || targetSlug === 'stright') {
    if (isObjectProduct) return false;
    return (
      subSlug.includes('straight') ||
      subSlug.includes('stright') ||
      fitSlug.includes('straight') ||
      fitSlug.includes('stright') ||
      swipeSlug.includes('straight') ||
      swipeSlug.includes('stright') ||
      /\b(straight|stright)\b/i.test(pTitle)
    );
  }

  // --- CARGO ---
  if (targetSlug === 'cargo' || targetSlug === 'cargos') {
    if (isObjectProduct) return false;
    return (
      subSlug.includes('cargo') ||
      fitSlug.includes('cargo') ||
      swipeSlug.includes('cargo') ||
      /\bcargo\b/i.test(pTitle)
    );
  }

  // --- VEYN-OBJECTS: BAGS ---
  if (targetSlug === 'bag' || targetSlug === 'bags' || targetSlug === 'bagsutility') {
    return (
      subSlug.includes('bag') ||
      swipeSlug.includes('bag') ||
      /\b(bag|bags|tote|backpack|crossbody|duffle|utility)\b/i.test(pTitle)
    );
  }

  // --- VEYN-OBJECTS: CHAINS & HARDWARE ---
  if (targetSlug === 'chain' || targetSlug === 'chains' || targetSlug === 'hardware' || targetSlug === 'chainshardware') {
    return (
      subSlug.includes('chain') ||
      subSlug.includes('hardware') ||
      swipeSlug.includes('chain') ||
      swipeSlug.includes('hardware') ||
      /\b(chain|chains|necklace|pendant|hardware|cuban|link)\b/i.test(pTitle)
    );
  }

  // --- VEYN-OBJECTS: CAPS & HEADWEAR ---
  if (targetSlug === 'cap' || targetSlug === 'caps' || targetSlug === 'headwear' || targetSlug === 'capsheadwear') {
    return (
      subSlug.includes('cap') ||
      subSlug.includes('headwear') ||
      subSlug.includes('hat') ||
      swipeSlug.includes('cap') ||
      swipeSlug.includes('headwear') ||
      /\b(cap|caps|hat|headwear|beanie|bucket)\b/i.test(pTitle)
    );
  }

  // --- VEYN-OBJECTS: SHADES & EYEWEAR ---
  if (targetSlug === 'shade' || targetSlug === 'shades' || targetSlug === 'eyewear' || targetSlug === 'shadeseyewear') {
    return (
      subSlug.includes('shade') ||
      subSlug.includes('eyewear') ||
      swipeSlug.includes('shade') ||
      swipeSlug.includes('eyewear') ||
      /\b(shade|shades|sunglass|sunglasses|eyewear|glasses)\b/i.test(pTitle)
    );
  }

  // --- VEYN-OBJECTS: BRACELETS ---
  if (targetSlug === 'bracelet' || targetSlug === 'bracelets') {
    return (
      subSlug.includes('bracelet') ||
      swipeSlug.includes('bracelet') ||
      fitSlug.includes('bracelet') ||
      /\b(bracelet|bracelets|wristband|cuff)\b/i.test(pTitle)
    );
  }

  // --- VEYN-OBJECTS: WATCHES ---
  if (targetSlug === 'watch' || targetSlug === 'watches') {
    return (
      subSlug.includes('watch') ||
      swipeSlug.includes('watch') ||
      fitSlug.includes('watch') ||
      /\b(watch|watches|chronograph|timepiece)\b/i.test(pTitle)
    );
  }

  // --- VEYN-OBJECTS: BELTS ---
  if (targetSlug === 'belt' || targetSlug === 'belts') {
    return (
      subSlug.includes('belt') ||
      swipeSlug.includes('belt') ||
      fitSlug.includes('belt') ||
      /\b(belt|belts|strap)\b/i.test(pTitle)
    );
  }

  // 4. Substring contains on slug (e.g. 'accessories', custom categories)
  if (subSlug && (subSlug.includes(targetSlug) || targetSlug.includes(subSlug))) {
    return true;
  }
  if (fitSlug && (fitSlug.includes(targetSlug) || targetSlug.includes(fitSlug))) {
    return true;
  }

  // 5. Word boundary title match
  try {
    const wordRegex = new RegExp(`\\b${targetRaw}\\b`, 'i');
    if (wordRegex.test(pTitle)) return true;
  } catch (e) {
    // ignore invalid regex characters
  }

  return false;
}

const toSingularToken = (value = '') => {
  const slug = toCategorySlug(value);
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

const getProductTaxonomyTokens = (product = {}) => {
  const isObject = Boolean(
    product?.isObject || String(product?.category || '').toUpperCase().trim() === 'VEYN-OBJECTS'
  );
  const subToken = toSingularToken(product?.subCategory);
  const fitToken = toSingularToken(product?.fit);
  const swipeToken = toSingularToken(product?.swipeCategory);
  const primaryToken = subToken || fitToken || swipeToken || '';
  const secondaryToken =
    (fitToken && fitToken !== primaryToken && fitToken) ||
    (swipeToken && swipeToken !== primaryToken && swipeToken) ||
    '';

  return {
    isObject,
    primaryToken,
    secondaryToken,
    allTokens: new Set([subToken, fitToken, swipeToken].filter(Boolean)),
  };
};

/**
 * Filters, ranks, and limits same-category related products for a source product.
 * Guarantees strict division + category isolation, excludes the current product,
 * deduplicates, prioritizes secondary subcategory & in-stock & featured items deterministically.
 */
export function filterAndRankRelatedProducts(
  sourceProduct,
  candidates = [],
  limit = 4,
  isAvailableFn = null
) {
  if (!sourceProduct || !Array.isArray(candidates) || candidates.length === 0) {
    return [];
  }

  const maxItems = Math.max(1, Math.min(12, Number(limit) || 4));
  const sourceId = sourceProduct?._id || sourceProduct?.id ? String(sourceProduct._id || sourceProduct.id) : '';
  const sourceHandle = String(sourceProduct?.handle || '').trim().toLowerCase();
  const sourceTax = getProductTaxonomyTokens(sourceProduct);

  const seen = new Set();
  const scored = [];

  for (const cand of candidates) {
    if (!cand) continue;
    const candId = cand._id || cand.id ? String(cand._id || cand.id) : '';
    const candHandle = String(cand.handle || '').trim().toLowerCase();

    if ((sourceId && candId && candId === sourceId) || (sourceHandle && candHandle && candHandle === sourceHandle)) {
      continue;
    }

    const dedupeKey = candId || candHandle;
    if (!dedupeKey || seen.has(dedupeKey)) continue;

    const candTax = getProductTaxonomyTokens(cand);
    if (candTax.isObject !== sourceTax.isObject) continue;

    let matchTier = 0;
    if (sourceTax.primaryToken) {
      if (!candTax.allTokens.has(sourceTax.primaryToken)) {
        continue;
      }
      matchTier =
        sourceTax.secondaryToken && candTax.allTokens.has(sourceTax.secondaryToken) ? 2 : 1;
    } else {
      matchTier = 1;
    }

    seen.add(dedupeKey);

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

  return scored.slice(0, maxItems).map((item) => item.cand);
}
