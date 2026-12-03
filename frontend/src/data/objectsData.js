/**
 * VEYN-OBJECTS Catalog & Editorial Data
 * Static products data completely removed.
 * Real products are loaded dynamically from MongoDB via the backend API.
 */

export const OBJECTS_HERO_SLIDES = [];

export const OBJECTS_BRAND_STORY =
  'VEYN OBJECTS: A curated selection of accessories and everyday essentials, chosen to complement your style and complete your identity. From subtle details to statement pieces, each object brings its own character, adding another dimension to the way you express yourself.';

export const OBJECTS_DETAILS = [];

export const OBJECTS_SHIPPING = [
  'DELIVERY IN 2–5 WORKING DAYS',
  'FREE SHIPPING IN SELECTED LOCATIONS',
  'RETURNS ACCEPTED ONLY FOR DAMAGED OR DEFECTIVE ITEMS',
  'COMPLETE UNBOXING VIDEO REQUIRED AS PROOF FOR DAMAGE OR DEFECT CLAIMS',
  'SIZE EXCHANGE AVAILABLE AT ₹150 (EXCHANGE DELIVERY CHARGES INCLUDED)',
  'ITEM MUST BE RETURNED IN ITS ORIGINAL CONDITION FOR EXCHANGE',
  'CHECK THE SIZE CHART AND CONFIRM YOUR SIZE BEFORE PURCHASING.',
];

export const OBJECTS_MANIFESTO = {
  quote: '"FORM DICTATED BY TACTICAL NECESSITY."',
  subquote: 'REJECTING DECORATIVE FRIVOLITY IN PURSUIT OF PURE STRUCTURAL RESILIENCE.',
  body: 'VEYN-OBJECTS operates as our research lab for wearable utilitarian hardware. Every artifact is fabricated with solid 316L stainless steel, military cordura, and high-tensile modular strapping.',
  stats: [
    { value: '316L', label: 'SURGICAL STEEL' },
    { value: '1000D', label: 'BALLISTIC NYLON' },
    { value: '100%', label: 'WEATHERPROOF' },
  ]
};

export const OBJECTS_CATEGORIES = [
  { id: 'cat-bags', href: '/collections/objects-drops?category=bags', label: 'BAGS & UTILITY' },
  { id: 'cat-chains', href: '/collections/objects-drops?category=chains', label: 'CHAINS & HARDWARE' },
  { id: 'cat-caps', href: '/collections/objects-drops?category=caps', label: 'CAPS & HEADWEAR' },
];

/**
 * Static product objects completely removed.
 */
export const ALL_OBJECTS_PRODUCTS = [];
export const OBJECTS_PRODUCTS = [];
export const OBJECTS_DROP_CATEGORIES = [];
export const OBJECTS_CATEGORY_DATA = {};

/**
 * Dynamic resolution fallback
 */
export function getObjectByHandle(handle) {
  return null;
}

export function getAllObjectHandles() {
  return [];
}

export default ALL_OBJECTS_PRODUCTS;
