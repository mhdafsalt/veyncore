/**
 * Shared helpers for per-image Campaign Gallery destination options,
 * validation, serialization, and human-readable display formatting.
 */

const VALID_DESTINATION_TYPES = new Set(['none', 'selects', 'objects', 'custom']);

const IGNORED_SUBCATEGORY_SLUGS = new Set([
  'home',
  'all-drops',
  'all-drops-obj',
  'all-objects',
  'all-selects',
]);

function toSlug(raw = '') {
  return String(raw || '')
    .replace(/⚡|⚡️/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function formatReadableCategoryLabel(raw = '') {
  const cleaned = String(raw || '')
    .replace(/⚡|⚡️/g, '')
    .trim();
  if (!cleaned) return '';
  return cleaned
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function normalizeDestinationType(rawType) {
  const normalized = String(rawType || 'none').trim().toLowerCase();
  return VALID_DESTINATION_TYPES.has(normalized) ? normalized : 'none';
}

export function isValidInternalDestinationPath(rawPath) {
  if (typeof rawPath !== 'string') return false;
  const val = rawPath.trim();
  if (!val || val.length > 300) return false;
  if (/\s/.test(val) || /[<>"'`\\]/.test(val)) return false;
  return /^\/(?!\/)/.test(val);
}

export function isExternalDestinationUrl(rawPath) {
  if (typeof rawPath !== 'string') return false;
  const val = rawPath.trim();
  if (!val || val.length > 500) return false;
  if (/\s/.test(val) || /[<>"'`\\]/.test(val)) return false;
  if (!/^https?:\/\//i.test(val)) return false;
  try {
    const parsed = new URL(val);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

function normalizeInternalPath(val) {
  const qIdx = val.indexOf('?');
  const hIdx = val.indexOf('#');
  const splitIdx =
    qIdx === -1 ? hIdx : hIdx === -1 ? qIdx : Math.min(qIdx, hIdx);
  const pathPart = splitIdx === -1 ? val : val.slice(0, splitIdx);
  const suffix = splitIdx === -1 ? '' : val.slice(splitIdx);
  const trimmedPath = pathPart.length > 1 ? pathPart.replace(/\/+$/, '') : pathPart;
  return `${trimmedPath || '/'}${suffix}`;
}

export function sanitizeBannerDestinationPath(rawPath) {
  if (typeof rawPath !== 'string') return '';
  const trimmed = rawPath.trim();
  if (isValidInternalDestinationPath(trimmed)) {
    return normalizeInternalPath(trimmed);
  }
  if (isExternalDestinationUrl(trimmed)) {
    return trimmed;
  }
  return '';
}

export function buildDestinationCatalog({ subcategories = [], products = [] } = {}) {
  const selectsOptions = [];
  const objectsOptions = [];
  const selectsSeenPaths = new Set();
  const selectsSeenSlugs = new Set();
  const objectsSeenPaths = new Set();
  const objectsSeenSlugs = new Set();

  const addOption = (groupType, label, path) => {
    const cleanPath = sanitizeBannerDestinationPath(path);
    const readable = formatReadableCategoryLabel(label);
    if (!cleanPath || !readable) return;

    const groupTitle = groupType === 'objects' ? 'VEYN-OBJECTS' : 'VEYN-SELECTS';
    const seenPaths = groupType === 'objects' ? objectsSeenPaths : selectsSeenPaths;
    if (seenPaths.has(cleanPath)) return;
    seenPaths.add(cleanPath);

    const slug = toSlug(readable);
    if (slug) {
      (groupType === 'objects' ? objectsSeenSlugs : selectsSeenSlugs).add(slug);
    }

    const entry = {
      type: groupType,
      label: readable,
      path: cleanPath,
      displayLabel: `${groupTitle} → ${readable}`,
    };
    if (groupType === 'objects') {
      objectsOptions.push(entry);
    } else {
      selectsOptions.push(entry);
    }
  };

  // Canonical collection root destinations
  addOption('selects', 'All Selects Drops', '/collections/all-drops');
  addOption('objects', 'All Objects Drops', '/collections/objects-drops');

  // Populate from real active database subcategories
  if (Array.isArray(subcategories)) {
    subcategories.forEach((sub) => {
      if (!sub || sub.active === false) return;
      const isObj = sub.mainCategory === 'VEYN-OBJECTS';
      const groupType = isObj ? 'objects' : 'selects';
      const baseCollectionPath = isObj ? '/collections/objects-drops' : '/collections/all-drops';
      const rawLabel = String(sub.label || '').replace(/⚡|⚡️/g, '').trim();
      const slug = toSlug(rawLabel || sub.id);
      const idSlug = toSlug(sub.id);

      if (
        !slug ||
        IGNORED_SUBCATEGORY_SLUGS.has(slug) ||
        IGNORED_SUBCATEGORY_SLUGS.has(idSlug)
      ) {
        return;
      }

      const candidateHref = String(sub.href || '').trim();
      const resolvedPath = isValidInternalDestinationPath(candidateHref)
        ? candidateHref
        : `${baseCollectionPath}?category=${slug}`;

      if (resolvedPath === '/' || resolvedPath === '/veyn-objects') return;
      addOption(groupType, rawLabel, resolvedPath);
    });
  }

  // Enrich with real product categories if not already listed via subcategories
  if (Array.isArray(products)) {
    products.forEach((product) => {
      if (!product) return;
      const isObj = product.category === 'VEYN-OBJECTS';
      const groupType = isObj ? 'objects' : 'selects';
      const baseCollectionPath = isObj ? '/collections/objects-drops' : '/collections/all-drops';
      const seenSlugs = isObj ? objectsSeenSlugs : selectsSeenSlugs;
      const rawCat = String(product.subCategory || product.fit || '').trim();
      const slug = toSlug(rawCat);
      if (!slug || IGNORED_SUBCATEGORY_SLUGS.has(slug) || seenSlugs.has(slug)) return;
      addOption(groupType, rawCat, `${baseCollectionPath}?category=${slug}`);
    });
  }

  const byPath = new Map();
  [...selectsOptions, ...objectsOptions].forEach((opt) => {
    if (!byPath.has(opt.path)) {
      byPath.set(opt.path, opt);
    }
  });

  const nowMs = Date.now();
  const productSuggestions = Array.isArray(products)
    ? products
        .filter((p) => {
          if (!p || !p.handle || !p.title) return false;
          if (p.isDeleted === true || p.isActive === false) return false;
          const status = p.publishStatus || 'published';
          if (status === 'published') return true;
          if (status === 'scheduled' && p.scheduledPublishAt) {
            const schedMs = new Date(p.scheduledPublishAt).getTime();
            return Number.isFinite(schedMs) && schedMs <= nowMs;
          }
          return false;
        })
        .slice(0, 40)
        .map((p) => ({
          title: String(p.title).trim(),
          path: `/products/${String(p.handle).trim()}`,
        }))
    : [];

  return {
    selectsOptions,
    objectsOptions,
    byPath,
    productSuggestions,
  };
}

export function resolveDestinationSelectValue(item, catalog) {
  if (!item || item.destinationType === 'none') return 'none';
  const cleanPath = sanitizeBannerDestinationPath(item.destinationPath);
  if (!cleanPath && item.destinationType === 'custom') return 'custom';
  if (!cleanPath) return 'none';

  const matched = catalog?.byPath?.get(cleanPath);
  if (matched && item.destinationType !== 'custom') {
    return `${matched.type}::${matched.path}`;
  }
  if (item.destinationType === 'custom') return 'custom';
  if (matched) return `${matched.type}::${matched.path}`;
  return 'custom';
}

export function formatDestinationSummary(item, catalog) {
  if (!item || item.destinationType === 'none') return 'No Destination';
  const cleanPath = sanitizeBannerDestinationPath(item.destinationPath);
  if (item.destinationType === 'custom') {
    return cleanPath ? `Destination: Custom → ${cleanPath}` : 'Custom route required';
  }
  if (!cleanPath) return 'No Destination';

  const matched = catalog?.byPath?.get(cleanPath);
  if (matched) {
    return `Destination: ${matched.displayLabel}`;
  }
  if (item.destinationLabel) {
    return `Destination: ${item.destinationLabel}`;
  }
  return `Destination: ${cleanPath}`;
}
