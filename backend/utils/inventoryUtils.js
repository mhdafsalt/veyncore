/**
 * Shared Inventory Utilities (Backend)
 * Supports:
 * - Legacy global inventory ('legacy')
 * - Size-wise inventory ('size')
 * - Color + Size variant inventory ('color_size')
 */

export const normalizeSizeName = (size) => {
  if (size === undefined || size === null) return '';
  return String(size).trim().toUpperCase();
};

export const normalizeSizeList = (sizes) => {
  if (!Array.isArray(sizes)) return [];
  const seen = new Set();
  const result = [];
  for (const raw of sizes) {
    const clean = normalizeSizeName(raw);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    result.push(clean);
  }
  return result;
};

export const parseCommaSeparatedSizes = (text) => {
  if (typeof text !== 'string') return [];
  return normalizeSizeList(text.split(','));
};

export const normalizeColorName = (name) => {
  if (name === undefined || name === null) return '';
  return String(name).trim().replace(/\s+/g, ' ');
};

export const normalizeHexColor = (hex) => {
  if (hex === undefined || hex === null) return null;
  const raw = String(hex).trim();
  if (!raw) return null;
  const prefixed = raw.startsWith('#') ? raw : `#${raw}`;
  if (/^#[0-9A-Fa-f]{6}$/.test(prefixed)) {
    return prefixed.toUpperCase();
  }
  if (/^#[0-9A-Fa-f]{3}$/.test(prefixed)) {
    const r = prefixed[1];
    const g = prefixed[2];
    const b = prefixed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return null;
};

export const normalizeSku = (sku) => {
  if (sku === undefined || sku === null) return '';
  return String(sku).trim().toUpperCase().replace(/[^A-Z0-9._-]+/g, '-').replace(/(^-|-$)+/g, '');
};

const toSkuSegment = (value, fallback = 'ITEM') => {
  const cleaned = String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '');
  return cleaned || fallback;
};

export const generateStableVariantId = (prefix = 'id') =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

export const generateVariantSku = ({ productHandle, productTitle, colorName, colorSkuPrefix, size }) => {
  const baseSeg = toSkuSegment(productHandle || productTitle, 'VC').slice(0, 14);
  const colorSeg = toSkuSegment(colorSkuPrefix || colorName, 'CLR').slice(0, 10);
  const sizeSeg = toSkuSegment(size, 'OS').slice(0, 8);
  return `${baseSeg}-${colorSeg}-${sizeSeg}`;
};

export const validateNonNegativeInteger = (rawValue, label = 'Stock') => {
  if (rawValue === '' || rawValue === null || rawValue === undefined) {
    return { valid: false, error: `${label} is required and must be a whole number (0 or greater).` };
  }
  const num = typeof rawValue === 'number' ? rawValue : Number(String(rawValue).trim());
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    return { valid: false, error: `${label} must be a valid whole integer (no decimals).` };
  }
  if (num < 0) {
    return { valid: false, error: `${label} cannot be negative.` };
  }
  return { valid: true, value: num };
};

/**
 * Validates and normalizes flat sizeVariants against existing DB variants.
 */
export const sanitizeSizeVariants = (
  rawVariants,
  existingVariants = [],
  { preserveExistingReservations = true } = {}
) => {
  if (!Array.isArray(rawVariants)) {
    return { ok: false, errors: ['sizeVariants must be an array.'], variants: [] };
  }

  const existingMap = new Map();
  if (Array.isArray(existingVariants)) {
    for (const v of existingVariants) {
      const key = normalizeSizeName(v?.size);
      if (key) {
        existingMap.set(key, {
          size: key,
          stock: Math.max(0, Math.floor(Number(v?.stock) || 0)),
          reservedStock: Math.max(0, Math.floor(Number(v?.reservedStock) || 0)),
          sku: typeof v?.sku === 'string' ? v.sku.trim() : '',
        });
      }
    }
  }

  const seen = new Set();
  const errors = [];
  const variants = [];

  for (let i = 0; i < rawVariants.length; i += 1) {
    const item = rawVariants[i] || {};
    const size = normalizeSizeName(item.size);
    if (!size) {
      errors.push(`Size row #${i + 1} is missing a size label.`);
      continue;
    }
    if (seen.has(size)) {
      errors.push(`Duplicate size "${size}" is not allowed.`);
      continue;
    }
    seen.add(size);

    const stockCheck = validateNonNegativeInteger(item.stock, `Stock for size ${size}`);
    if (!stockCheck.valid) {
      errors.push(stockCheck.error);
      continue;
    }

    const existing = existingMap.get(size);
    let reservedStock = 0;
    if (preserveExistingReservations && existing) {
      reservedStock = existing.reservedStock;
    } else if (item.reservedStock !== undefined && item.reservedStock !== null) {
      const resCheck = validateNonNegativeInteger(
        item.reservedStock,
        `Reserved stock for size ${size}`
      );
      if (!resCheck.valid) {
        errors.push(resCheck.error);
        continue;
      }
      reservedStock = resCheck.value;
    }

    if (stockCheck.value < reservedStock) {
      errors.push(
        `Cannot set stock for size ${size} to ${stockCheck.value} because ${reservedStock} unit(s) are currently reserved by open orders.`
      );
      continue;
    }

    variants.push({
      size,
      stock: stockCheck.value,
      reservedStock,
      sku:
        typeof item.sku === 'string'
          ? item.sku.trim()
          : existing?.sku || '',
    });
  }

  if (preserveExistingReservations && existingMap.size > 0) {
    for (const [oldSize, oldVar] of existingMap.entries()) {
      if (!seen.has(oldSize) && oldVar.reservedStock > 0) {
        errors.push(
          `Cannot remove size ${oldSize} because ${oldVar.reservedStock} unit(s) are currently reserved by open orders.`
        );
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    variants,
  };
};

/**
 * Validates and normalizes nested colorVariants against existing DB colorVariants.
 * Guarantees:
 * - Unique colorId and unique color name (case-insensitive)
 * - Valid HEX color code (#RRGGBB)
 * - Unique variantId and unique size within each color
 * - Globally unique SKUs across the product (auto-generated when left blank; duplicates rejected)
 * - Non-negative integer stock & reservedStock preservation (stock >= reservedStock)
 * - Blocks deleting any color or color-size variant that has active reservations (reservedStock > 0)
 */
const extractCloudinaryPublicIdFromUrl = (url = '') => {
  const s = String(url || '').trim();
  if (!s) return '';
  const m = s.match(/^https?:\/\/res\.cloudinary\.com\/[^/]+\/(?:image|video)\/upload\/(?:[^/]+,[^/]+\/)?(?:v\d+\/)?(.+?)\.[a-z0-9]{2,5}(?:\?.*)?$/i);
  return m ? decodeURIComponent(m[1]) : '';
};

const getVideoPosterImageUrl = (url = '') => {
  const s = String(url || '').trim();
  if (!s) return '';
  const m = s.match(/^((?:https?:)?\/\/res\.cloudinary\.com\/[^/]+\/video\/upload\/)(?:[^/]+,[^/]+\/)?(.+?)\.(mp4|mov|webm)(?:\?.*)?$/i);
  if (!m) return '';
  return `${m[1]}so_0,w_800,c_limit,f_jpg/${m[2]}.jpg`;
};

const UNSUPPORTED_COLOR_MEDIA_EXT_RE = /\.(webm|avi|mkv|wmv|flv|ogv|m4v)(?:\?|#|$)/i;

export const isColorVideoMediaUrl = (url = '') => {
  const s = String(url || '').trim().toLowerCase();
  if (!s) return false;
  if (/^data:video\/(?:mp4|quicktime)\b/i.test(s)) return true;
  if (/\.(?:mp4|mov)(?:\?|#|$)/i.test(s) || /[?&](?:format|f)=(?:mp4|mov)\b/i.test(s)) return true;
  if (s.includes('/video/upload/') && !/(?:^|[\/,])f_gif(?:$|[\/,])/i.test(s)) return true;
  return false;
};

export const isColorGifMediaUrl = (url = '') => {
  const s = String(url || '').trim().toLowerCase();
  if (!s) return false;
  if (isColorVideoMediaUrl(s)) return false;
  if (/^data:image\/gif\b/i.test(s)) return true;
  if (/\.gif(?:\?|#|$)/i.test(s) || /[?&](?:format|f)=gif\b/i.test(s)) return true;
  if (/(?:^|[\/,])f_gif(?:$|[\/,])/i.test(s)) return true;
  return false;
};

export const inferColorMediaEntry = (rawEntry, idx = 0) => {
  const isObj = rawEntry && typeof rawEntry === 'object';
  const rawUrl = isObj ? rawEntry.url || rawEntry.secure_url || '' : rawEntry;
  const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!url) return null;

  if (/^(javascript|vbscript):/i.test(url)) {
    return { error: 'Unsafe media URL scheme is not allowed.' };
  }

  if (UNSUPPORTED_COLOR_MEDIA_EXT_RE.test(url)) {
    return {
      error: `Unsupported media file format in color gallery ("${url.split('/').pop()}"). Use JPG, PNG, WebP, GIF, or MP4.`,
    };
  }

  const rawType = isObj ? String(rawEntry.type || rawEntry.mediaType || '').trim().toLowerCase() : '';
  const rawResource = isObj ? String(rawEntry.resourceType || rawEntry.resource_type || '').trim().toLowerCase() : '';
  const isVideo = isColorVideoMediaUrl(url) || rawType === 'video' || rawType === 'mp4' || rawResource === 'video';
  const isGif = !isVideo && (isColorGifMediaUrl(url) || rawType === 'gif');
  const type = isVideo ? 'video' : isGif ? 'gif' : 'image';
  const resourceType = isVideo ? 'video' : 'image';

  let format = isObj ? String(rawEntry.format || '').trim().toLowerCase() : '';
  if (!format) {
    if (isVideo) {
      format = /\.mov(?:\?|#|$)/i.test(url) ? 'mov' : 'mp4';
    } else if (isGif) format = 'gif';
    else {
      const extMatch = url.split(/[?#]/)[0].match(/\.([a-z0-9]{2,5})$/i);
      format = extMatch ? extMatch[1].toLowerCase() : 'jpg';
    }
  }

  const publicId =
    (isObj && typeof rawEntry.publicId === 'string' && rawEntry.publicId.trim()) ||
    extractCloudinaryPublicIdFromUrl(url);

  return {
    item: {
      url,
      type,
      format,
      publicId,
      resourceType,
      isPrimary: isObj ? Boolean(rawEntry.isPrimary) : idx === 0,
      order: idx,
    },
  };
};

export const normalizeColorMediaList = (rawColor = {}) => {
  const hasExplicitMedia = Array.isArray(rawColor?.media) && rawColor.media.length > 0;
  const sources = hasExplicitMedia
    ? [...rawColor.media, ...(Array.isArray(rawColor?.images) ? rawColor.images : [])]
    : Array.isArray(rawColor?.images)
    ? rawColor.images
    : [];

  const media = [];
  const seenUrls = new Set();
  for (const entry of sources) {
    const inferred = inferColorMediaEntry(entry, media.length);
    if (!inferred) continue;
    if (inferred.error) {
      return { error: inferred.error, media: [] };
    }
    if (seenUrls.has(inferred.item.url)) continue;
    seenUrls.add(inferred.item.url);
    media.push({
      ...inferred.item,
      order: media.length,
    });
  }

  if (media.length > 0) {
    let primaryIdx = media.findIndex((m) => m.isPrimary && m.type === 'image');
    if (primaryIdx < 0) primaryIdx = media.findIndex((m) => m.type === 'image');
    if (primaryIdx < 0) primaryIdx = media.findIndex((m) => m.isPrimary);
    if (primaryIdx < 0) primaryIdx = 0;
    for (let i = 0; i < media.length; i += 1) {
      media[i].isPrimary = i === primaryIdx;
    }
  }

  return { error: null, media };
};

export const sanitizeColorVariants = (
  rawColorVariants,
  existingColorVariants = [],
  { productHandle = '', productTitle = '', preserveExistingReservations = true } = {}
) => {
  if (!Array.isArray(rawColorVariants) || rawColorVariants.length === 0) {
    return {
      ok: false,
      errors: ['At least one color variant is required when Color Variants mode is enabled.'],
      colorVariants: [],
    };
  }

  const existingColorById = new Map();
  const existingColorByName = new Map();
  if (Array.isArray(existingColorVariants)) {
    for (const ec of existingColorVariants) {
      if (!ec) continue;
      const cid = String(ec.colorId || '').trim();
      const cnameKey = normalizeColorName(ec.name).toLowerCase();
      if (cid) existingColorById.set(cid, ec);
      if (cnameKey) existingColorByName.set(cnameKey, ec);
    }
  }

  const seenColorIds = new Set();
  const seenColorNames = new Set();
  const seenSkus = new Set();
  const seenVariantIds = new Set();
  const errors = [];
  const colorVariants = [];

  for (let cIdx = 0; cIdx < rawColorVariants.length; cIdx += 1) {
    const rawColor = rawColorVariants[cIdx] || {};
    const name = normalizeColorName(rawColor.name);
    if (!name) {
      errors.push(`Color #${cIdx + 1} is missing a color name.`);
      continue;
    }

    const nameKey = name.toLowerCase();
    if (seenColorNames.has(nameKey)) {
      errors.push(`Duplicate color "${name}" is not allowed.`);
      continue;
    }
    seenColorNames.add(nameKey);

    const normalizedHex = normalizeHexColor(rawColor.hex || rawColor.colorCode);
    if (!normalizedHex) {
      errors.push(`Invalid HEX color code for "${name}". Use a valid 3 or 6 digit HEX value (e.g. #DC2626).`);
      continue;
    }

    const existingColor =
      (rawColor.colorId && existingColorById.get(String(rawColor.colorId).trim())) ||
      existingColorByName.get(nameKey) ||
      null;

    let colorId = String(rawColor.colorId || existingColor?.colorId || '').trim();
    if (!colorId || seenColorIds.has(colorId)) {
      colorId = generateStableVariantId('col');
    }
    seenColorIds.add(colorId);

    const isActive = rawColor.isActive !== false;
    const rawSizes = Array.isArray(rawColor.sizeVariants) ? rawColor.sizeVariants : [];
    if (rawSizes.length === 0) {
      errors.push(`Color "${name}" must have at least one size variant.`);
      continue;
    }

    const existingSizeById = new Map();
    const existingSizeByLabel = new Map();
    if (existingColor && Array.isArray(existingColor.sizeVariants)) {
      for (const esv of existingColor.sizeVariants) {
        if (!esv) continue;
        const vid = String(esv.variantId || '').trim();
        const slabel = normalizeSizeName(esv.size);
        if (vid) existingSizeById.set(vid, esv);
        if (slabel) existingSizeByLabel.set(slabel, esv);
      }
    }

    const seenColorSizes = new Set();
    const sizeVariants = [];

    for (let sIdx = 0; sIdx < rawSizes.length; sIdx += 1) {
      const rawSv = rawSizes[sIdx] || {};
      const size = normalizeSizeName(rawSv.size);
      if (!size) {
        errors.push(`Color "${name}" size row #${sIdx + 1} is missing a size label.`);
        continue;
      }
      if (seenColorSizes.has(size)) {
        errors.push(`Duplicate size "${size}" within color "${name}" is not allowed.`);
        continue;
      }
      seenColorSizes.add(size);

      const stockCheck = validateNonNegativeInteger(
        rawSv.stock,
        `Stock for ${name} / ${size}`
      );
      if (!stockCheck.valid) {
        errors.push(stockCheck.error);
        continue;
      }

      const existingSv =
        (rawSv.variantId && existingSizeById.get(String(rawSv.variantId).trim())) ||
        existingSizeByLabel.get(size) ||
        null;

      let reservedStock = 0;
      if (preserveExistingReservations && existingSv) {
        reservedStock = Math.max(0, Math.floor(Number(existingSv.reservedStock) || 0));
      } else if (rawSv.reservedStock !== undefined && rawSv.reservedStock !== null) {
        const resCheck = validateNonNegativeInteger(
          rawSv.reservedStock,
          `Reserved stock for ${name} / ${size}`
        );
        if (!resCheck.valid) {
          errors.push(resCheck.error);
          continue;
        }
        reservedStock = resCheck.value;
      }

      if (stockCheck.value < reservedStock) {
        errors.push(
          `Cannot set stock for ${name} / ${size} to ${stockCheck.value} because ${reservedStock} unit(s) are reserved by open orders.`
        );
        continue;
      }

      let variantId = String(rawSv.variantId || existingSv?.variantId || '').trim();
      if (!variantId || seenVariantIds.has(variantId)) {
        variantId = generateStableVariantId('var');
      }
      seenVariantIds.add(variantId);

      let sku = normalizeSku(rawSv.sku);
      if (!sku) {
        let baseSku = generateVariantSku({
          productHandle,
          productTitle,
          colorName: name,
          colorSkuPrefix: rawColor.skuPrefix,
          size,
        });
        let candidate = baseSku;
        let suffix = 2;
        while (seenSkus.has(candidate)) {
          candidate = `${baseSku}-${suffix}`;
          suffix += 1;
        }
        sku = candidate;
      } else if (seenSkus.has(sku)) {
        errors.push(`Duplicate SKU "${sku}" detected (${name} / ${size}). Every color-size variant must have a unique SKU.`);
        continue;
      }
      seenSkus.add(sku);

      sizeVariants.push({
        variantId,
        size,
        sku,
        stock: stockCheck.value,
        reservedStock,
        isActive: rawSv.isActive !== false,
      });
    }

    // Protect against removing or deactivating sizes inside an existing color that still hold reservations
    if (preserveExistingReservations && existingColor && Array.isArray(existingColor.sizeVariants)) {
      for (const oldSv of existingColor.sizeVariants) {
        const oldReserved = Math.max(0, Math.floor(Number(oldSv?.reservedStock) || 0));
        if (oldReserved <= 0) continue;
        const retained = sizeVariants.find(
          (sv) =>
            (oldSv.variantId && sv.variantId === oldSv.variantId) ||
            sv.size === normalizeSizeName(oldSv.size)
        );
        if (!retained) {
          errors.push(
            `Cannot remove ${name} / ${normalizeSizeName(oldSv.size)} because ${oldReserved} unit(s) are reserved by open orders.`
          );
        }
      }
    }

    const mediaResult = normalizeColorMediaList(rawColor);
    if (mediaResult.error) {
      errors.push(`Color "${name}": ${mediaResult.error}`);
      continue;
    }

    const cleanMedia = mediaResult.media;
    const cleanImages = cleanMedia.map((m) => m.url);

    colorVariants.push({
      colorId,
      name,
      hex: normalizedHex,
      skuPrefix: toSkuSegment(rawColor.skuPrefix || name, '').slice(0, 12),
      images: cleanImages,
      media: cleanMedia,
      isActive,
      sizeVariants,
    });
  }

  // Protect against removing an existing color that still holds open order reservations
  if (preserveExistingReservations && Array.isArray(existingColorVariants)) {
    for (const oldColor of existingColorVariants) {
      if (!oldColor) continue;
      const oldColorReserved = (oldColor.sizeVariants || []).reduce(
        (sum, sv) => sum + Math.max(0, Math.floor(Number(sv?.reservedStock) || 0)),
        0
      );
      if (oldColorReserved <= 0) continue;
      const stillExists = colorVariants.some(
        (nc) =>
          (oldColor.colorId && nc.colorId === oldColor.colorId) ||
          nc.name.toLowerCase() === normalizeColorName(oldColor.name).toLowerCase()
      );
      if (!stillExists) {
        errors.push(
          `Cannot remove color "${oldColor.name}" because ${oldColorReserved} unit(s) are currently reserved by open orders.`
        );
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    colorVariants,
  };
};

/**
 * Derives synchronized primary listing images and thumbnail from color variants.
 * Prefers the first active, in-stock color with images as primary thumbnail,
 * then collects all remaining unique color images in Admin display order.
 */
export const deriveProductImagesFromColors = (colorVariants = [], fallbackImages = []) => {
  const list = Array.isArray(colorVariants) ? colorVariants : [];
  const cleanUrls = (c) => {
    const res = normalizeColorMediaList(c);
    return (res.media || []).map((m) => m.url);
  };

  const activeColors = list.filter((c) => c && c.isActive !== false);
  const colorHasAvailableStock = (c) =>
    (Array.isArray(c?.sizeVariants) ? c.sizeVariants : []).some((sv) => {
      if (!sv || sv.isActive === false) return false;
      const stock = Math.max(0, Math.floor(Number(sv.stock) || 0));
      const reserved = Math.max(0, Math.floor(Number(sv.reservedStock) || 0));
      const avail =
        sv.stock === undefined && sv.availableStock !== undefined
          ? Math.max(0, Math.floor(Number(sv.availableStock) || 0))
          : Math.max(0, stock - reserved);
      return avail > 0;
    });

  const leadColor =
    activeColors.find((c) => colorHasAvailableStock(c) && cleanUrls(c).length > 0) ||
    activeColors.find((c) => cleanUrls(c).length > 0) ||
    list.find((c) => c && cleanUrls(c).length > 0) ||
    null;

  const merged = [];
  const seen = new Set();
  const pushAll = (urls) => {
    for (const raw of Array.isArray(urls) ? urls : []) {
      const u = typeof raw === 'string' ? raw.trim() : '';
      if (!u || seen.has(u)) continue;
      seen.add(u);
      merged.push(u);
    }
  };

  if (leadColor) {
    pushAll(cleanUrls(leadColor));
  }
  for (const c of activeColors) {
    if (c === leadColor) continue;
    pushAll(cleanUrls(c));
  }
  for (const c of list) {
    if (!c || c === leadColor || c.isActive !== false) continue;
    pushAll(cleanUrls(c));
  }

  if (merged.length === 0) {
    pushAll(fallbackImages);
  }

  const leadMedia = leadColor ? normalizeColorMediaList(leadColor).media || [] : [];
  const leadPrimaryUrl =
    leadMedia.find((m) => m.isPrimary && m.type === 'image')?.url ||
    leadMedia.find((m) => m.type === 'image')?.url ||
    '';

  const firstVisual =
    leadPrimaryUrl ||
    merged.find((u) => !isColorVideoMediaUrl(u)) ||
    getVideoPosterImageUrl(merged[0]) ||
    merged[0] ||
    '';

  return {
    images: merged,
    thumbnail: firstVisual,
  };
};

export const computeVariantAvailableStock = (variant) => {
  if (!variant) return 0;
  if (variant.stock === undefined && variant.availableStock !== undefined) {
    return Math.max(0, Math.floor(Number(variant.availableStock) || 0));
  }
  const stock = Math.max(0, Math.floor(Number(variant.stock) || 0));
  const reserved = Math.max(0, Math.min(stock, Math.floor(Number(variant.reservedStock) || 0)));
  return Math.max(0, stock - reserved);
};

export const hasActiveColorVariants = (product) =>
  Boolean(
    product &&
      (product.inventoryMode === 'color_size' || product.hasColorVariants) &&
      Array.isArray(product.colorVariants) &&
      product.colorVariants.length > 0
  );

export const getColorVariants = (product, { includeInactive = false } = {}) => {
  if (!hasActiveColorVariants(product)) return [];
  return product.colorVariants.filter((c) => c && (includeInactive || c.isActive !== false));
};

export const resolveColorVariant = (product, colorRef = null) => {
  const colors = getColorVariants(product, { includeInactive: false });
  if (colors.length === 0) return null;

  if (colorRef && typeof colorRef === 'object') {
    const refId = String(colorRef.colorId || '').trim();
    const refName = normalizeColorName(colorRef.colorName || colorRef.color || colorRef.name).toLowerCase();
    if (refId) {
      const byId = colors.find((c) => String(c.colorId || '').trim() === refId);
      if (byId) return byId;
    }
    if (refName) {
      const byName = colors.find((c) => normalizeColorName(c.name).toLowerCase() === refName);
      if (byName) return byName;
    }
    return null;
  }

  if (typeof colorRef === 'string' && colorRef.trim()) {
    const clean = colorRef.trim();
    const lower = normalizeColorName(clean).toLowerCase();
    return (
      colors.find((c) => String(c.colorId || '').trim() === clean) ||
      colors.find((c) => normalizeColorName(c.name).toLowerCase() === lower) ||
      null
    );
  }

  return null;
};

export const computeInventorySummary = (product) => {
  if (hasActiveColorVariants(product)) {
    const rawColors = Array.isArray(product?.colorVariants) ? product.colorVariants : [];
    let totalPhysicalStock = 0;
    let totalReservedStock = 0;
    let totalAvailableStock = 0;
    let activeColorsCount = 0;
    let totalVariantsCount = 0;
    let availableVariantsCount = 0;
    let soldOutVariantsCount = 0;
    const flatVariants = [];

    const colorSummaries = rawColors.map((c) => {
      const isColorActive = c?.isActive !== false;
      if (isColorActive) activeColorsCount += 1;
      const rawSizes = Array.isArray(c?.sizeVariants) ? c.sizeVariants : [];
      let colorPhysical = 0;
      let colorReserved = 0;
      let colorAvailable = 0;

      const normalizedSizes = rawSizes.map((sv) => {
        const size = normalizeSizeName(sv?.size);
        const isSizeActive = sv?.isActive !== false;
        const availableStock = computeVariantAvailableStock(sv);
        const stock =
          sv?.stock !== undefined ? Math.max(0, Math.floor(Number(sv.stock) || 0)) : availableStock;
        const reservedStock =
          sv?.reservedStock !== undefined
            ? Math.max(0, Math.min(stock, Math.floor(Number(sv.reservedStock) || 0)))
            : 0;
        const effectiveAvail = isColorActive && isSizeActive ? availableStock : 0;

        totalPhysicalStock += stock;
        totalReservedStock += reservedStock;
        colorPhysical += stock;
        colorReserved += reservedStock;
        colorAvailable += effectiveAvail;
        totalAvailableStock += effectiveAvail;

        if (isColorActive && isSizeActive) {
          totalVariantsCount += 1;
          if (effectiveAvail > 0) availableVariantsCount += 1;
          else soldOutVariantsCount += 1;
        }

        const item = {
          variantId: String(sv?.variantId || ''),
          colorId: String(c?.colorId || ''),
          colorName: normalizeColorName(c?.name),
          colorHex: normalizeHexColor(c?.hex) || '#111827',
          size,
          sku: normalizeSku(sv?.sku),
          stock,
          reservedStock,
          availableStock: effectiveAvail,
          isActive: isSizeActive,
          isSoldOut: effectiveAvail <= 0,
        };
        flatVariants.push(item);
        return item;
      });

      const normalizedColorMedia = normalizeColorMediaList(c).media || [];
      return {
        colorId: String(c?.colorId || ''),
        name: normalizeColorName(c?.name),
        hex: normalizeHexColor(c?.hex) || '#111827',
        skuPrefix: String(c?.skuPrefix || ''),
        images: normalizedColorMedia.map((m) => m.url),
        media: normalizedColorMedia,
        isActive: isColorActive,
        totalPhysicalStock: colorPhysical,
        totalReservedStock: colorReserved,
        totalAvailableStock: colorAvailable,
        inStock: isColorActive && colorAvailable > 0,
        sizeVariants: normalizedSizes,
      };
    });

    const soldOutSizes = flatVariants.filter((v) => v.availableStock <= 0).map((v) => v.size);
    const inStockSizes = normalizeSizeList(
      flatVariants.filter((v) => v.availableStock > 0).map((v) => v.size)
    );

    return {
      inventoryMode: 'color_size',
      hasColorVariants: true,
      variants: flatVariants,
      colorVariants: colorSummaries,
      activeColorsCount,
      totalVariantsCount,
      availableVariantsCount,
      soldOutVariantsCount,
      totalPhysicalStock,
      totalReservedStock,
      totalAvailableStock,
      inStock: totalAvailableStock > 0,
      soldOutSizes,
      inStockSizes,
    };
  }

  const mode = product?.inventoryMode === 'size' ? 'size' : 'legacy';

  if (mode === 'size') {
    const rawVariants = Array.isArray(product?.sizeVariants) ? product.sizeVariants : [];
    const variants = rawVariants.map((v) => {
      const size = normalizeSizeName(v?.size);
      const availableStock = computeVariantAvailableStock(v);
      const stock =
        v?.stock !== undefined ? Math.max(0, Math.floor(Number(v.stock) || 0)) : availableStock;
      const reservedStock =
        v?.reservedStock !== undefined
          ? Math.max(0, Math.min(stock, Math.floor(Number(v.reservedStock) || 0)))
          : 0;
      return {
        size,
        stock,
        reservedStock,
        availableStock,
        sku: typeof v?.sku === 'string' ? v.sku.trim() : '',
        isSoldOut: availableStock <= 0,
      };
    });

    const totalPhysicalStock = variants.reduce((sum, v) => sum + v.stock, 0);
    const totalReservedStock = variants.reduce((sum, v) => sum + v.reservedStock, 0);
    const totalAvailableStock = variants.reduce((sum, v) => sum + v.availableStock, 0);
    const soldOutSizes = variants.filter((v) => v.availableStock <= 0).map((v) => v.size);
    const inStockSizes = variants.filter((v) => v.availableStock > 0).map((v) => v.size);

    return {
      inventoryMode: 'size',
      hasColorVariants: false,
      variants,
      colorVariants: [],
      totalPhysicalStock,
      totalReservedStock,
      totalAvailableStock,
      inStock: totalAvailableStock > 0,
      soldOutSizes,
      inStockSizes,
    };
  }

  const rawStock =
    product?.stock !== undefined && product?.stock !== null
      ? Math.max(0, Math.floor(Number(product.stock) || 0))
      : product?.availableStock !== undefined && product?.availableStock !== null
      ? Math.max(0, Math.floor(Number(product.availableStock) || 0))
      : 50;
  const reservedStock =
    product?.reservedStock !== undefined && product?.reservedStock !== null
      ? Math.max(0, Math.min(rawStock, Math.floor(Number(product.reservedStock) || 0)))
      : 0;
  const legacyMarkedOut = product?.inStock === false;
  const availableStock = legacyMarkedOut
    ? 0
    : product?.stock === undefined && product?.availableStock !== undefined
    ? Math.max(0, Math.floor(Number(product.availableStock) || 0))
    : Math.max(0, rawStock - reservedStock);

  return {
    inventoryMode: 'legacy',
    hasColorVariants: false,
    variants: [],
    colorVariants: [],
    totalPhysicalStock: rawStock,
    totalReservedStock: reservedStock,
    totalAvailableStock: availableStock,
    inStock: !legacyMarkedOut && availableStock > 0,
    soldOutSizes: [],
    inStockSizes: [],
  };
};

export const getFirstAvailableColor = (product) => {
  const summary = computeInventorySummary(product);
  const activeColors = (summary.colorVariants || []).filter((c) => c.isActive !== false);
  if (activeColors.length === 0) return null;
  return activeColors.find((c) => c.totalAvailableStock > 0) || activeColors[0];
};

export const getProductDisplaySizes = (product, colorRef = null) => {
  if (hasActiveColorVariants(product)) {
    const activeColors = getColorVariants(product);
    if (colorRef !== null && colorRef !== undefined) {
      const targetColor = resolveColorVariant(product, colorRef);
      if (targetColor) {
        return normalizeSizeList(
          (targetColor.sizeVariants || [])
            .filter((sv) => sv && sv.isActive !== false)
            .map((sv) => sv.size)
        );
      }
      return [];
    }
    const defaultColor = getFirstAvailableColor(product) || activeColors[0];
    if (defaultColor) {
      return normalizeSizeList(
        (defaultColor.sizeVariants || [])
          .filter((sv) => sv && sv.isActive !== false)
          .map((sv) => sv.size)
      );
    }
  }

  if (
    product?.inventoryMode === 'size' &&
    Array.isArray(product?.sizeVariants) &&
    product.sizeVariants.length > 0
  ) {
    const variantSizes = normalizeSizeList(product.sizeVariants.map((v) => v?.size));
    if (variantSizes.length > 0) return variantSizes;
  }
  const existingSizes = normalizeSizeList(product?.availableSizes);
  if (existingSizes.length > 0) return existingSizes;
  const isObject = Boolean(product?.isObject || product?.category === 'VEYN-OBJECTS');
  return isObject ? ['ONE SIZE'] : ['28', '30', '32', '34'];
};

/**
 * Authoritative variant lookup supporting color + size, flat size, and legacy modes.
 * When colorVariants are present:
 * - Strictly isolates stock to the resolved color + size (never falls back across colors).
 */
export const getVariantInventoryStatus = (
  product,
  { colorId = '', colorName = '', color = '', variantId = '', size = '' } = {}
) => {
  const summary = computeInventorySummary(product);
  const normalizedTargetSize = normalizeSizeName(size);

  if (summary.inventoryMode === 'color_size') {
    const activeColors = (summary.colorVariants || []).filter((c) => c.isActive !== false);
    if (activeColors.length === 0) {
      return {
        found: false,
        inventoryMode: 'color_size',
        hasColorVariants: true,
        colorFound: false,
        colorId: '',
        colorName: '',
        colorHex: '',
        variantId: '',
        size: normalizedTargetSize,
        sku: '',
        physicalStock: 0,
        reservedStock: 0,
        availableStock: 0,
        isSoldOut: true,
        canPurchase: false,
      };
    }

    const refId = String(colorId || '').trim();
    const refName = normalizeColorName(colorName || color).toLowerCase();
    let matchedColor = null;

    if (refId || refName) {
      if (refId) {
        matchedColor = activeColors.find((c) => c.colorId === refId) || null;
      }
      if (!matchedColor && refName) {
        matchedColor = activeColors.find((c) => c.name.toLowerCase() === refName) || null;
      }
      if (!matchedColor) {
        return {
          found: false,
          inventoryMode: 'color_size',
          hasColorVariants: true,
          colorFound: false,
          colorId: refId,
          colorName: normalizeColorName(colorName || color),
          colorHex: '',
          variantId: '',
          size: normalizedTargetSize,
          sku: '',
          physicalStock: 0,
          reservedStock: 0,
          availableStock: 0,
          isSoldOut: true,
          canPurchase: false,
        };
      }
    } else if (variantId) {
      const targetVid = String(variantId).trim();
      for (const c of activeColors) {
        const hit = c.sizeVariants.find((sv) => sv.variantId === targetVid && sv.isActive !== false);
        if (hit) {
          matchedColor = c;
          break;
        }
      }
      if (!matchedColor) {
        return {
          found: false,
          inventoryMode: 'color_size',
          hasColorVariants: true,
          colorFound: false,
          colorId: '',
          colorName: '',
          colorHex: '',
          variantId: targetVid,
          size: normalizedTargetSize,
          sku: '',
          physicalStock: 0,
          reservedStock: 0,
          availableStock: 0,
          isSoldOut: true,
          canPurchase: false,
        };
      }
    } else {
      // No color specified (e.g. legacy quick-add call): pick default first available active color
      matchedColor = getFirstAvailableColor(product) || activeColors[0];
    }

    const activeSizes = matchedColor.sizeVariants.filter((sv) => sv.isActive !== false);
    const effectiveVid = String(variantId || '').trim();
    let matchedSize = null;

    if (effectiveVid) {
      matchedSize = activeSizes.find((sv) => sv.variantId === effectiveVid) || null;
      if (matchedSize && normalizedTargetSize && matchedSize.size !== normalizedTargetSize) {
        matchedSize = null;
      }
    }
    if (!matchedSize && normalizedTargetSize) {
      matchedSize = activeSizes.find((sv) => sv.size === normalizedTargetSize) || null;
    }
    if (!matchedSize && !normalizedTargetSize && activeSizes.length === 1) {
      matchedSize = activeSizes[0];
    }

    if (!matchedSize) {
      return {
        found: false,
        inventoryMode: 'color_size',
        hasColorVariants: true,
        colorFound: true,
        colorId: matchedColor.colorId,
        colorName: matchedColor.name,
        colorHex: matchedColor.hex,
        variantId: effectiveVid,
        size: normalizedTargetSize,
        sku: '',
        physicalStock: 0,
        reservedStock: 0,
        availableStock: 0,
        isSoldOut: true,
        canPurchase: false,
      };
    }

    return {
      found: true,
      inventoryMode: 'color_size',
      hasColorVariants: true,
      colorFound: true,
      colorId: matchedColor.colorId,
      colorName: matchedColor.name,
      colorHex: matchedColor.hex,
      colorImages: matchedColor.images || [],
      variantId: matchedSize.variantId,
      size: matchedSize.size,
      sku: matchedSize.sku || '',
      physicalStock: matchedSize.stock,
      reservedStock: matchedSize.reservedStock,
      availableStock: matchedSize.availableStock,
      isSoldOut: matchedSize.availableStock <= 0,
      canPurchase: matchedSize.availableStock > 0,
    };
  }

  if (summary.inventoryMode === 'size') {
    const matched = summary.variants.find((v) => v.size === normalizedTargetSize);
    if (!matched) {
      return {
        found: false,
        inventoryMode: 'size',
        hasColorVariants: false,
        colorFound: false,
        colorId: '',
        colorName: '',
        colorHex: '',
        variantId: '',
        size: normalizedTargetSize,
        sku: '',
        physicalStock: 0,
        reservedStock: 0,
        availableStock: 0,
        isSoldOut: true,
        canPurchase: false,
      };
    }
    return {
      found: true,
      inventoryMode: 'size',
      hasColorVariants: false,
      colorFound: false,
      colorId: '',
      colorName: '',
      colorHex: '',
      variantId: '',
      size: matched.size,
      sku: matched.sku || '',
      physicalStock: matched.stock,
      reservedStock: matched.reservedStock,
      availableStock: matched.availableStock,
      isSoldOut: matched.availableStock <= 0,
      canPurchase: matched.availableStock > 0,
    };
  }

  // Legacy mode: validate requested size belongs to availableSizes if specified
  const displaySizes = getProductDisplaySizes(product);
  const effectiveSize = normalizedTargetSize || displaySizes[0] || 'ONE SIZE';
  const sizeKnown =
    displaySizes.length === 0 ||
    displaySizes.includes(effectiveSize) ||
    effectiveSize === 'ONE SIZE';

  return {
    found: sizeKnown,
    inventoryMode: 'legacy',
    hasColorVariants: false,
    colorFound: false,
    colorId: '',
    colorName: '',
    colorHex: '',
    variantId: '',
    size: effectiveSize,
    sku: '',
    physicalStock: summary.totalPhysicalStock,
    reservedStock: summary.totalReservedStock,
    availableStock: sizeKnown ? summary.totalAvailableStock : 0,
    isSoldOut: !sizeKnown || !summary.inStock || summary.totalAvailableStock <= 0,
    canPurchase: sizeKnown && summary.inStock && summary.totalAvailableStock > 0,
  };
};

export const getSizeInventoryStatus = (product, requestedSize, colorRef = null) => {
  if (colorRef && typeof colorRef === 'object') {
    return getVariantInventoryStatus(product, {
      colorId: colorRef.colorId || '',
      colorName: colorRef.colorName || colorRef.name || colorRef.color || '',
      variantId: colorRef.variantId || '',
      size: requestedSize,
    });
  }
  if (typeof colorRef === 'string' && colorRef.trim()) {
    return getVariantInventoryStatus(product, {
      colorName: colorRef.trim(),
      colorId: colorRef.trim(),
      size: requestedSize,
    });
  }
  return getVariantInventoryStatus(product, { size: requestedSize });
};

export const getFirstAvailableSize = (product, colorRef = null) => {
  const sizes = getProductDisplaySizes(product, colorRef);
  for (const size of sizes) {
    const status = getSizeInventoryStatus(product, size, colorRef);
    if (status.canPurchase) return size;
  }
  return null;
};

/**
 * Sanitizes public storefront product payloads so internal reservation counts (`reservedStock`)
 * and raw physical `stock` are never exposed on public APIs, while preserving accurate derived
 * `availableStock`, `inStock`, `hasColorVariants`, and active color-size choices.
 */
export const sanitizePublicProductInventory = (product) => {
  if (!product || typeof product !== 'object') return product;
  const summary = computeInventorySummary(product);
  const out = { ...product };
  delete out.reservedStock;
  delete out.stock;
  out.inventoryMode = summary.inventoryMode;
  out.hasColorVariants = summary.hasColorVariants;
  out.availableStock = summary.totalAvailableStock;
  out.inStock = summary.inStock;

  if (summary.inventoryMode === 'color_size') {
    out.colorVariants = summary.colorVariants
      .filter((c) => c.isActive !== false)
      .map((c) => ({
        colorId: c.colorId,
        name: c.name,
        hex: c.hex,
        images: c.images,
        media: Array.isArray(c.media) ? c.media : normalizeColorMediaList(c).media,
        isActive: true,
        availableStock: c.totalAvailableStock,
        inStock: c.inStock,
        sizeVariants: c.sizeVariants
          .filter((sv) => sv.isActive !== false)
          .map((sv) => ({
            variantId: sv.variantId,
            size: sv.size,
            sku: sv.sku,
            availableStock: sv.availableStock,
            isSoldOut: sv.availableStock <= 0,
            isActive: true,
          })),
      }));
  } else if (summary.inventoryMode === 'size') {
    out.sizeVariants = summary.variants.map((sv) => ({
      size: sv.size,
      sku: sv.sku || '',
      availableStock: sv.availableStock,
      isSoldOut: sv.availableStock <= 0,
    }));
  } else {
    out.sizeVariants = [];
    out.colorVariants = [];
  }

  return out;
};
