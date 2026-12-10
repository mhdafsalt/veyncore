/**
 * Shared SHADES (Sunglasses) Optional Accessories Helpers for VEYNCORE Frontend
 * Strictly scoped to VEYN-OBJECTS -> SHADES products only.
 */

export const SHADES_ACCESSORY_CATALOG = [
  { key: 'zipper', label: 'Zipper', defaultPrice: 50 },
  { key: 'ogKit', label: 'Brand Kit', defaultPrice: 200 },
];

export const SHADES_ACCESSORY_DEFAULTS = {
  zipper: { enabled: false, price: 50 },
  ogKit: { enabled: false, price: 200 },
};

const toSlug = (val = '') =>
  String(val || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const SHADES_SUBCATEGORY_SLUGS = new Set([
  'shade',
  'shades',
  'shadeseyewear',
  'sunglass',
  'sunglasses',
  'eyewear',
]);

/**
 * Returns true ONLY when the product belongs to VEYN-OBJECTS -> SHADES (or eyewear/sunglasses).
 * Never returns true for VEYN-SELECTS, WATCHES, BAGS, clothing, tops, or pants.
 */
export function isShadesProduct(product) {
  if (!product || typeof product !== 'object') return false;
  const catUpper = String(product.category || '').toUpperCase().trim();
  const isObjectsCat = Boolean(product.isObject) || catUpper.includes('OBJECT');
  if (!isObjectsCat || catUpper === 'VEYN-SELECTS') {
    return false;
  }

  const primarySlug = toSlug(product.subCategory || '');
  if (primarySlug) {
    return SHADES_SUBCATEGORY_SLUGS.has(primarySlug);
  }

  const fitSlug = toSlug(product.fit || '');
  const swipeSlug = toSlug(product.swipeCategory || '');
  return (
    (fitSlug && SHADES_SUBCATEGORY_SLUGS.has(fitSlug)) ||
    (swipeSlug && SHADES_SUBCATEGORY_SLUGS.has(swipeSlug))
  );
}

export function sanitizeAccessoryPrice(rawPrice, defaultPrice) {
  if (rawPrice === undefined || rawPrice === null || rawPrice === '') {
    return defaultPrice;
  }
  const num = Number(rawPrice);
  if (!Number.isFinite(num) || num < 0) {
    return defaultPrice;
  }
  return Math.round(num);
}

export function normalizeOptionalAccessories(raw = {}, { isShades = true } = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const rawZipper = source.zipper && typeof source.zipper === 'object' ? source.zipper : {};
  const rawOgKit = source.ogKit && typeof source.ogKit === 'object' ? source.ogKit : {};

  if (!isShades) {
    return {
      zipper: { enabled: false, price: SHADES_ACCESSORY_DEFAULTS.zipper.price },
      ogKit: { enabled: false, price: SHADES_ACCESSORY_DEFAULTS.ogKit.price },
    };
  }

  return {
    zipper: {
      enabled: Boolean(rawZipper.enabled),
      price: sanitizeAccessoryPrice(rawZipper.price, SHADES_ACCESSORY_DEFAULTS.zipper.price),
    },
    ogKit: {
      enabled: Boolean(rawOgKit.enabled),
      price: sanitizeAccessoryPrice(rawOgKit.price, SHADES_ACCESSORY_DEFAULTS.ogKit.price),
    },
  };
}

/**
 * Returns enabled optional accessories for a SHADES product in catalog order.
 */
export function getEnabledShadesAccessories(product) {
  if (!isShadesProduct(product)) return [];
  const normalized = normalizeOptionalAccessories(product?.optionalAccessories, { isShades: true });
  return SHADES_ACCESSORY_CATALOG.filter((item) => normalized[item.key]?.enabled).map((item) => ({
    key: item.key,
    label: item.label,
    price: normalized[item.key].price,
  }));
}

/**
 * Builds canonical deduplicated accessory key string (e.g. 'ogKit+zipper' or '') for cart-line matching.
 */
export function getAccessorySelectionSignature(selectedAccessories = []) {
  if (!Array.isArray(selectedAccessories) || selectedAccessories.length === 0) return '';
  const keys = Array.from(
    new Set(
      selectedAccessories
        .map((entry) =>
          typeof entry === 'string'
            ? entry.trim()
            : entry && typeof entry === 'object'
            ? String(entry.key || entry.id || '').trim()
            : ''
        )
        .filter((k) => k === 'zipper' || k === 'ogKit')
    )
  ).sort();
  return keys.join('+');
}

export function resolveSelectedAccessoriesFromEnabled(product, selectedKeys = []) {
  const enabledList = getEnabledShadesAccessories(product);
  if (enabledList.length === 0 || !Array.isArray(selectedKeys) || selectedKeys.length === 0) {
    return { selectedAccessories: [], accessoriesTotal: 0 };
  }
  const keySet = new Set(
    selectedKeys.map((entry) =>
      typeof entry === 'string' ? entry.trim() : String(entry?.key || entry?.id || '').trim()
    )
  );
  const selectedAccessories = enabledList.filter((item) => keySet.has(item.key));
  const accessoriesTotal = selectedAccessories.reduce((sum, item) => sum + item.price, 0);
  return { selectedAccessories, accessoriesTotal };
}
