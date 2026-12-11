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
 * Clamps optional accessory quantities cleanly within [0, maxProductQuantity] and omits 0 quantities.
 */
export function clampAccessoryQuantitiesMap(accessoryQuantities = {}, maxProductQuantity = 1) {
  if (!accessoryQuantities || typeof accessoryQuantities !== 'object') return {};
  const maxAllowed = Math.max(0, Math.floor(Number(maxProductQuantity) || 0));
  if (maxAllowed <= 0) return {};

  const next = {};
  for (const [key, rawVal] of Object.entries(accessoryQuantities)) {
    if (key !== 'zipper' && key !== 'ogKit') continue;
    const parsed = Math.floor(Number(rawVal) || 0);
    const clamped = Math.min(maxAllowed, Math.max(0, parsed));
    if (clamped > 0) {
      next[key] = clamped;
    }
  }
  return next;
}

/**
 * Builds canonical deduplicated accessory key+quantity signature (e.g. 'ogKit:2+zipper:1' or '') for cart-line matching.
 */
export function getAccessorySelectionSignature(selectedAccessories = []) {
  if (!Array.isArray(selectedAccessories) || selectedAccessories.length === 0) return '';
  const qtyByKey = new Map();
  for (const entry of selectedAccessories) {
    const key =
      typeof entry === 'string'
        ? entry.trim()
        : entry && typeof entry === 'object'
        ? String(entry.key || entry.id || '').trim()
        : '';
    if (key !== 'zipper' && key !== 'ogKit') continue;
    const rawQty =
      entry && typeof entry === 'object' && entry.quantity !== undefined && entry.quantity !== null
        ? Math.floor(Number(entry.quantity) || 0)
        : 1;
    if (rawQty > 0) {
      qtyByKey.set(key, (qtyByKey.get(key) || 0) + rawQty);
    }
  }
  return Array.from(qtyByKey.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, qty]) => `${key}:${qty}`)
    .join('+');
}

/**
 * Resolves enabled optional accessories with explicit quantities clamped to [0, maxProductQuantity].
 */
export function resolveSelectedAccessoriesFromQuantities(
  product,
  accessoryQuantities = {},
  maxProductQuantity = 1
) {
  const enabledList = getEnabledShadesAccessories(product);
  const maxAllowed = Math.max(0, Math.floor(Number(maxProductQuantity) || 0));
  if (enabledList.length === 0 || maxAllowed === 0 || !accessoryQuantities || typeof accessoryQuantities !== 'object') {
    return { selectedAccessories: [], accessoriesTotal: 0 };
  }

  const selectedAccessories = [];
  for (const item of enabledList) {
    const rawQty = Number(accessoryQuantities[item.key]);
    const qty = Number.isFinite(rawQty) ? Math.min(maxAllowed, Math.max(0, Math.floor(rawQty))) : 0;
    if (qty > 0) {
      selectedAccessories.push({
        key: item.key,
        label: item.label,
        price: item.price,
        quantity: qty,
      });
    }
  }
  const accessoriesTotal = selectedAccessories.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );
  return { selectedAccessories, accessoriesTotal };
}

export function resolveSelectedAccessoriesFromEnabled(product, selectedEntries = [], maxProductQuantity = null) {
  const enabledList = getEnabledShadesAccessories(product);
  if (enabledList.length === 0 || !Array.isArray(selectedEntries) || selectedEntries.length === 0) {
    return { selectedAccessories: [], accessoriesTotal: 0 };
  }
  const maxLimit =
    maxProductQuantity !== null && maxProductQuantity !== undefined
      ? Math.max(0, Math.floor(Number(maxProductQuantity) || 0))
      : null;
  const qtyByKey = new Map();
  for (const entry of selectedEntries) {
    const key =
      typeof entry === 'string' ? entry.trim() : String(entry?.key || entry?.id || '').trim();
    if (!key) continue;
    const rawQty =
      entry && typeof entry === 'object' && entry.quantity !== undefined && entry.quantity !== null
        ? Math.floor(Number(entry.quantity) || 0)
        : 1;
    if (rawQty > 0) {
      const nextQty = (qtyByKey.get(key) || 0) + rawQty;
      qtyByKey.set(key, maxLimit !== null ? Math.min(maxLimit, nextQty) : nextQty);
    }
  }
  const selectedAccessories = enabledList
    .filter((item) => (qtyByKey.get(item.key) || 0) > 0)
    .map((item) => ({
      ...item,
      quantity: qtyByKey.get(item.key),
    }));
  const accessoriesTotal = selectedAccessories.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );
  return { selectedAccessories, accessoriesTotal };
}

/**
 * Single authoritative frontend pricing helper for a product/cart/checkout line item
 * supporting independent add-on quantities:
 * lineTotal = (basePrice * productQty) + sum(addon.price * addon.quantity)
 */
export function getCartItemLinePricing(item = {}, parsePriceFn = null) {
  const parseNum =
    typeof parsePriceFn === 'function'
      ? parsePriceFn
      : (val, fb = 0) => {
          if (typeof val === 'number' && Number.isFinite(val)) return val;
          const cleaned = String(val ?? '').replace(/[^0-9.]/g, '');
          const n = Number.parseFloat(cleaned);
          return Number.isFinite(n) ? n : fb;
        };

  const productQty = Math.max(1, Math.floor(Number(item?.quantity) || 1));
  const selectedAccessories = Array.isArray(item?.selectedAccessories)
    ? item.selectedAccessories
        .filter((a) => a && (a.key === 'zipper' || a.key === 'ogKit'))
        .map((a) => ({
          key: a.key,
          label:
            a.label === 'OG Kit'
              ? 'Brand Kit'
              : a.label || (a.key === 'zipper' ? 'Zipper' : 'Brand Kit'),
          price: Math.max(0, Math.round(Number(a.price) || 0)),
          quantity: Math.min(productQty, Math.max(0, Math.floor(Number(a.quantity ?? 1) || 0))),
        }))
        .filter((a) => a.quantity > 0)
    : [];

  const accessoriesTotal = selectedAccessories.reduce(
    (sum, acc) => sum + acc.price * acc.quantity,
    0
  );

  const hasExplicitBasePrice =
    item?.basePrice !== undefined && item?.basePrice !== null && Number.isFinite(Number(item.basePrice));
  const fallbackUnitPrice = Math.max(
    0,
    Math.round(parseNum(item?.unitPrice ?? item?.price ?? item?.salePrice, 0))
  );
  const basePrice = hasExplicitBasePrice
    ? Math.max(0, Math.round(parseNum(item.basePrice, fallbackUnitPrice)))
    : selectedAccessories.length > 0 && productQty === 1
    ? Math.max(0, fallbackUnitPrice - accessoriesTotal)
    : fallbackUnitPrice;

  const lineBaseTotal = basePrice * productQty;
  const lineTotal =
    item?.itemTotal !== undefined && item?.itemTotal !== null && Number.isFinite(Number(item.itemTotal))
      ? Math.max(0, Math.round(Number(item.itemTotal)))
      : lineBaseTotal + accessoriesTotal;

  return {
    productQty,
    basePrice,
    selectedAccessories,
    accessoriesTotal,
    lineBaseTotal,
    lineTotal,
  };
}
