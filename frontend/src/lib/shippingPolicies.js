export const COLLECTION_IDS = Object.freeze({
  VEYN_OBJECTS: 'veyn_objects',
  VEYN_SELECTS: 'veyn_selects',
});

export const VEYN_OBJECTS_SHIPPING_POLICY = Object.freeze([
  'DELIVERY WITHIN 2–7 WORKING DAYS.',
  'FREE SHIPPING AVAILABLE IN SELECTED LOCATIONS.',
  'ALL PRODUCTS ARE QUALITY-CHECKED BEFORE DISPATCH.',
  'NO EXCHANGES OR RETURNS FOR CHANGE-OF-MIND PURCHASES.',
  'RETURNS ACCEPTED ONLY FOR DAMAGED, DEFECTIVE OR INCORRECT ITEMS.',
  'A COMPLETE UNBOXING VIDEO IS REQUIRED AS PROOF FOR DAMAGE OR DEFECT CLAIMS.',
]);

export const VEYN_SELECTS_SHIPPING_POLICY = Object.freeze([
  'DELIVERY IN 3–7 WORKING DAYS.',
  'FREE SHIPPING IN SELECTED LOCATIONS.',
  'RETURNS ACCEPTED ONLY FOR DAMAGED OR DEFECTIVE ITEMS.',
  'COMPLETE UNBOXING VIDEO REQUIRED AS PROOF FOR DAMAGE OR DEFECT CLAIMS.',
  'SIZE EXCHANGE AVAILABLE AT ₹150, SUBJECT TO SIZE AVAILABILITY. RETURN SHIPPING CHARGES MUST BE PAID BY THE CUSTOMER.',
  'ITEM MUST BE RETURNED IN ITS ORIGINAL CONDITION FOR EXCHANGE.',
  'CHECK THE SIZE CHART AND CONFIRM YOUR SIZE BEFORE PURCHASING.',
]);

export const NEUTRAL_SHIPPING_FALLBACK = Object.freeze([
  'ALL PRODUCTS ARE QUALITY-CHECKED BEFORE DISPATCH.',
  'RETURNS ACCEPTED ONLY FOR DAMAGED, DEFECTIVE OR INCORRECT ITEMS.',
  'A COMPLETE UNBOXING VIDEO IS REQUIRED AS PROOF FOR DAMAGE OR DEFECT CLAIMS.',
]);

export const COLLECTION_SHIPPING_POLICIES = Object.freeze({
  [COLLECTION_IDS.VEYN_OBJECTS]: VEYN_OBJECTS_SHIPPING_POLICY,
  [COLLECTION_IDS.VEYN_SELECTS]: VEYN_SELECTS_SHIPPING_POLICY,
});

const normalizeBullet = (value = '') =>
  String(value || '')
    .replace(/^[•\s-]+/, '')
    .trim()
    .toLowerCase();

const SYSTEM_DEFAULT_BULLET_SET = new Set([
  // Legacy generic copy
  'orders are carefully packed and dispatched within 24–48 business hours.',
  'orders are carefully packed and dispatched within 24-48 business hours.',
  'standard delivery takes approximately 3–5 working days.',
  'standard delivery takes approximately 3-5 working days.',
  'real-time order tracking available after dispatch.',
  'easy 7-day returns and exchanges on eligible products.',
  // Previous shared Selects defaults (with and without trailing periods)
  'delivery in 2–5 working days',
  'delivery in 2–5 working days.',
  'delivery in 2-5 working days',
  'delivery in 2-5 working days.',
  'delivery in 3–7 working days',
  'delivery in 3–7 working days.',
  'delivery in 3-7 working days',
  'delivery in 3-7 working days.',
  'free shipping in selected locations',
  'free shipping in selected locations.',
  'returns accepted only for damaged or defective items',
  'returns accepted only for damaged or defective items.',
  'complete unboxing video required as proof for damage or defect claims',
  'complete unboxing video required as proof for damage or defect claims.',
  'size exchange available at ₹150 (exchange delivery charges included)',
  'size exchange available at ₹150 (exchange delivery charges included).',
  'item must be returned in its original condition for exchange',
  'item must be returned in its original condition for exchange.',
  'check the size chart and confirm your size before purchasing.',
  // Canonical collection policy statements
  ...VEYN_OBJECTS_SHIPPING_POLICY.map(normalizeBullet),
  ...VEYN_SELECTS_SHIPPING_POLICY.map(normalizeBullet),
]);

const normalizeCollectionToken = (value = '') =>
  String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, '');

/**
 * Resolves the canonical collection ID strictly from structured product fields
 * (never from title text, description, or image filenames).
 */
export function resolveProductCollectionKey(product) {
  if (!product || typeof product !== 'object') return null;

  if (product.isObject === true) {
    return COLLECTION_IDS.VEYN_OBJECTS;
  }

  const candidates = [
    product.collectionId,
    product.collection,
    product.category,
  ];

  for (const raw of candidates) {
    const token = normalizeCollectionToken(raw);
    if (!token) continue;
    if (token === 'VEYNOBJECTS' || token === 'OBJECTS') {
      return COLLECTION_IDS.VEYN_OBJECTS;
    }
    if (token === 'VEYNSELECTS' || token === 'SELECTS') {
      return COLLECTION_IDS.VEYN_SELECTS;
    }
  }

  if (product.isObject === false) {
    return COLLECTION_IDS.VEYN_SELECTS;
  }

  return null;
}

export function resolveCollectionShippingPolicy(product) {
  const collectionKey = resolveProductCollectionKey(product);
  if (collectionKey && COLLECTION_SHIPPING_POLICIES[collectionKey]) {
    return COLLECTION_SHIPPING_POLICIES[collectionKey];
  }
  return NEUTRAL_SHIPPING_FALLBACK;
}

/**
 * Returns collection-specific shipping & returns bullets cleanly for ProductDetail.
 * Preserves explicit non-system custom bullets if ever configured, otherwise dynamically
 * resolves by collection identifier so legacy DB docs always match their collection policy.
 */
export function resolveProductShippingDisplay(product) {
  const raw = Array.isArray(product?.shipping) ? product.shipping : [];
  const customShipping = raw.filter(
    (item) =>
      typeof item === 'string' &&
      item.trim() &&
      !SYSTEM_DEFAULT_BULLET_SET.has(normalizeBullet(item))
  );
  if (customShipping.length > 0) {
    return customShipping;
  }
  return resolveCollectionShippingPolicy(product);
}
