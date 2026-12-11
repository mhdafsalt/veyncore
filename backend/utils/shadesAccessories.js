/**
 * Shared SHADES (Sunglasses) Optional Accessories Rules & Sanitization Helpers
 * Strictly restricted to the SHADES category under VEYN-OBJECTS.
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
 * Returns true ONLY when the product strictly belongs to VEYN-OBJECTS -> SHADES (or eyewear/sunglasses).
 * Explicitly excludes VEYN-SELECTS and all other VEYN-OBJECTS subcategories (WATCHES, BAGS, etc.).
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

/**
 * Sanitizes an accessory price to a clean non-negative integer, falling back to defaultPrice if invalid.
 */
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

/**
 * Normalizes product.optionalAccessories for storage or presentation.
 * If isShades is false, forces both accessories disabled while keeping default catalog prices.
 */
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
 * Returns ordered list of enabled optional accessories for a SHADES product.
 * Always returns [] for non-SHADES products or when both options are disabled.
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
 * Normalizes a requested selection (array of keys or {key, quantity} objects) against a DB Product.
 * Rejects unknown keys, disabled accessories, out-of-range quantities, or accessories on non-SHADES products when strict=true.
 * Computes accessoriesTotal = sum(price * quantity) across selected add-ons for the line item.
 */
export function resolveSelectedAccessoriesForProduct(
  product,
  rawRequested = [],
  { strict = false, maxQuantity = 1 } = {}
) {
  const requestedList = Array.isArray(rawRequested) ? rawRequested : [];
  if (requestedList.length === 0) {
    return { ok: true, selectedAccessories: [], accessoriesTotal: 0 };
  }

  const maxAllowedQty = Math.max(1, Math.floor(Number(maxQuantity) || 1));
  const shadesEligible = isShadesProduct(product);
  const enabledList = shadesEligible ? getEnabledShadesAccessories(product) : [];
  const enabledMap = new Map(enabledList.map((a) => [a.key, a]));

  const requestedQtyByKey = new Map();
  for (const entry of requestedList) {
    const rawKey =
      typeof entry === 'string'
        ? entry.trim()
        : entry && typeof entry === 'object'
        ? String(entry.key || entry.id || '').trim()
        : '';
    if (!rawKey) continue;

    let qty = 1;
    if (entry && typeof entry === 'object' && entry.quantity !== undefined && entry.quantity !== null) {
      const parsedQty = Number(entry.quantity);
      if (!Number.isFinite(parsedQty) || !Number.isInteger(parsedQty) || parsedQty < 0) {
        if (strict) {
          return {
            ok: false,
            code: 'INVALID_ACCESSORY_QUANTITY',
            accessoryKey: rawKey,
            message: `Invalid quantity for optional accessory "${rawKey}".`,
            selectedAccessories: [],
            accessoriesTotal: 0,
          };
        }
        continue;
      }
      if (parsedQty === 0) {
        continue;
      }
      qty = parsedQty;
    }

    if (!enabledMap.has(rawKey)) {
      if (strict) {
        return {
          ok: false,
          code: shadesEligible ? 'ACCESSORY_UNAVAILABLE' : 'ACCESSORY_NOT_ALLOWED',
          accessoryKey: rawKey,
          message: shadesEligible
            ? `Optional accessory "${rawKey}" is not currently available for "${product?.title || 'this item'}".`
            : `Optional accessories are only available for SHADES products (not "${product?.title || 'this item'}").`,
          selectedAccessories: [],
          accessoriesTotal: 0,
        };
      }
      continue;
    }

    const nextQty = (requestedQtyByKey.get(rawKey) || 0) + qty;
    if (nextQty > maxAllowedQty) {
      if (strict) {
        return {
          ok: false,
          code: 'ACCESSORY_QUANTITY_EXCEEDS_PRODUCT',
          accessoryKey: rawKey,
          message: `Accessory "${enabledMap.get(rawKey).label}" quantity (${nextQty}) cannot exceed product quantity (${maxAllowedQty}).`,
          selectedAccessories: [],
          accessoriesTotal: 0,
        };
      }
      requestedQtyByKey.set(rawKey, maxAllowedQty);
    } else {
      requestedQtyByKey.set(rawKey, nextQty);
    }
  }

  const selectedAccessories = SHADES_ACCESSORY_CATALOG.filter((c) => (requestedQtyByKey.get(c.key) || 0) > 0).map(
    (c) => {
      const authoritative = enabledMap.get(c.key);
      return {
        key: authoritative.key,
        label: authoritative.label,
        price: authoritative.price,
        quantity: requestedQtyByKey.get(c.key),
      };
    }
  );

  const accessoriesTotal = selectedAccessories.reduce(
    (sum, acc) => sum + acc.price * acc.quantity,
    0
  );
  return { ok: true, selectedAccessories, accessoriesTotal };
}
