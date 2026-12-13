/**
 * Shared Inventory Utilities (Frontend)
 * Mirrors backend inventory rules for PDP, Quick Buy, Cart, Checkout, and Admin UI.
 * Supports 'legacy', 'size', and 'color_size' inventory modes.
 */

import { getAccessorySelectionSignature } from './shadesAccessories';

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
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

export const generateVariantSku = ({ productHandle, productTitle, colorName, colorSkuPrefix, size }) => {
  const baseSeg = toSkuSegment(productHandle || productTitle, 'VC').slice(0, 14);
  const colorSeg = toSkuSegment(colorSkuPrefix || colorName, 'CLR').slice(0, 10);
  const sizeSeg = toSkuSegment(size, 'OS').slice(0, 8);
  return `${baseSeg}-${colorSeg}-${sizeSeg}`;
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

const computeVariantAvailableStock = (variant) => {
  if (!variant) return 0;
  if (variant.stock === undefined && variant.availableStock !== undefined) {
    return Math.max(0, Math.floor(Number(variant.availableStock) || 0));
  }
  const stock = Math.max(0, Math.floor(Number(variant.stock) || 0));
  const reserved = Math.max(0, Math.min(stock, Math.floor(Number(variant.reservedStock) || 0)));
  return Math.max(0, stock - reserved);
};

export const isColorVideoUrl = (url = '') => {
  const s = String(url || '').trim().toLowerCase();
  if (!s) return false;
  if (/^data:video\/(?:mp4|quicktime)\b/i.test(s)) return true;
  if (/\.(?:mp4|mov)(?:\?|#|$)/i.test(s) || /[?&](?:format|f)=(?:mp4|mov)\b/i.test(s)) return true;
  if (s.includes('/video/upload/') && !/(?:^|[\/,])f_gif(?:$|[\/,])/i.test(s)) return true;
  return false;
};

export const isColorGifUrl = (url = '') => {
  const s = String(url || '').trim().toLowerCase();
  if (!s) return false;
  if (isColorVideoUrl(s)) return false;
  if (/^data:image\/gif\b/i.test(s)) return true;
  if (/\.gif(?:\?|#|$)/i.test(s) || /[?&](?:format|f)=gif\b/i.test(s)) return true;
  if (/(?:^|[\/,])f_gif(?:$|[\/,])/i.test(s)) return true;
  return false;
};

export const getColorVideoPosterUrl = (url = '') => {
  const s = String(url || '').trim();
  if (!s) return '';
  const m = s.match(/^((?:https?:)?\/\/res\.cloudinary\.com\/[^/]+\/video\/upload\/)(?:[^/]+,[^/]+\/)?(.+?)\.(mp4|mov|webm)(?:\?.*)?$/i);
  if (!m) return '';
  return `${m[1]}so_0,w_600,c_limit,f_jpg/${m[2]}.jpg`;
};

export const buildColorMediaItem = (rawEntry, idx = 0) => {
  const isObj = rawEntry && typeof rawEntry === 'object';
  const rawUrl = isObj ? rawEntry.url || rawEntry.secure_url || '' : rawEntry;
  const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!url) return null;

  const rawType = isObj ? String(rawEntry.type || rawEntry.mediaType || '').trim().toLowerCase() : '';
  const rawResource = isObj ? String(rawEntry.resourceType || rawEntry.resource_type || '').trim().toLowerCase() : '';
  const isVideo = isColorVideoUrl(url) || rawType === 'video' || rawType === 'mp4' || rawResource === 'video';
  const isGif = !isVideo && (isColorGifUrl(url) || rawType === 'gif');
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

  let publicId = isObj ? String(rawEntry.publicId || rawEntry.public_id || '').trim() : '';
  if (!publicId) {
    const m = url.match(/^https?:\/\/res\.cloudinary\.com\/[^/]+\/(?:image|video)\/upload\/(?:[^/]+,[^/]+\/)?(?:v\d+\/)?(.+?)\.[a-z0-9]{2,5}(?:\?.*)?$/i);
    if (m) publicId = decodeURIComponent(m[1]);
  }

  return {
    url,
    type,
    format,
    publicId,
    resourceType,
    isPrimary: isObj ? Boolean(rawEntry.isPrimary) : idx === 0,
    order: idx,
  };
};

export const getColorVariantMedia = (color = {}) => {
  const hasStructuredMedia = Array.isArray(color?.media) && color.media.length > 0;
  const sources = hasStructuredMedia
    ? [...color.media, ...(Array.isArray(color?.images) ? color.images : [])]
    : Array.isArray(color?.images)
    ? color.images
    : [];

  const list = [];
  const seen = new Set();
  for (const raw of sources) {
    const item = buildColorMediaItem(raw, list.length);
    if (!item || seen.has(item.url)) continue;
    seen.add(item.url);
    list.push({
      ...item,
      order: list.length,
    });
  }

  if (list.length > 0) {
    let primaryIdx = list.findIndex((m) => m.isPrimary && m.type === 'image');
    if (primaryIdx < 0) primaryIdx = list.findIndex((m) => m.type === 'image');
    if (primaryIdx < 0) primaryIdx = list.findIndex((m) => m.isPrimary);
    if (primaryIdx < 0) primaryIdx = 0;
    return list.map((m, i) => ({ ...m, isPrimary: i === primaryIdx }));
  }

  return list;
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

      const normalizedColorMedia = getColorVariantMedia(c);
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
        colorImages: [],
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
      if (refId) matchedColor = activeColors.find((c) => c.colorId === refId) || null;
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
          colorImages: [],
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
          colorImages: [],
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
        colorImages: matchedColor.images || [],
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
        colorImages: [],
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
      colorImages: [],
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
    colorImages: [],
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
 * Safely reconciles sizeVariants rows when the Admin changes available sizes in ProductModal.
 */
export const reconcileSizeVariantsWithSizes = (nextSizes, currentVariants = []) => {
  const normalizedNextSizes = normalizeSizeList(nextSizes);
  const existingMap = new Map();

  for (const variant of Array.isArray(currentVariants) ? currentVariants : []) {
    const key = normalizeSizeName(variant?.size);
    if (!key || existingMap.has(key)) continue;
    existingMap.set(key, {
      ...(variant?.variantId ? { variantId: variant.variantId } : {}),
      size: key,
      stock: variant?.stock === '' ? '' : Math.max(0, Math.floor(Number(variant?.stock) || 0)),
      reservedStock: Math.max(0, Math.floor(Number(variant?.reservedStock) || 0)),
      sku: typeof variant?.sku === 'string' ? variant.sku : '',
      ...(variant?.isActive !== undefined ? { isActive: variant.isActive !== false } : {}),
    });
  }

  const nextSet = new Set(normalizedNextSizes);
  const removedWithInventory = [];
  for (const [key, variant] of existingMap.entries()) {
    if (!nextSet.has(key)) {
      const numericStock = Number(variant.stock) || 0;
      const numericReserved = Number(variant.reservedStock) || 0;
      if (numericStock > 0 || numericReserved > 0) {
        removedWithInventory.push({
          ...variant,
          stock: numericStock,
          reservedStock: numericReserved,
        });
      }
    }
  }

  const nextVariants = normalizedNextSizes.map((size) => {
    if (existingMap.has(size)) {
      return existingMap.get(size);
    }
    return {
      variantId: generateStableVariantId('var'),
      size,
      stock: 0,
      reservedStock: 0,
      sku: '',
      isActive: true,
    };
  });

  return {
    nextSizes: normalizedNextSizes,
    nextVariants,
    removedWithInventory,
  };
};

/**
 * Client-side validation for Admin Color Variants editor before submitting to backend.
 */
export const validateColorVariantsForAdmin = (colorVariants = []) => {
  const errors = [];
  if (!Array.isArray(colorVariants) || colorVariants.length === 0) {
    errors.push('Add at least one color variant.');
    return { ok: false, errors };
  }

  const seenColors = new Set();
  const seenSkus = new Set();

  for (let i = 0; i < colorVariants.length; i += 1) {
    const c = colorVariants[i] || {};
    const name = normalizeColorName(c.name);
    if (!name) {
      errors.push(`Color #${i + 1} requires a valid color name.`);
      continue;
    }
    const colorKey = name.toLowerCase();
    if (seenColors.has(colorKey)) {
      errors.push(`Duplicate color "${name}" is not allowed.`);
      continue;
    }
    seenColors.add(colorKey);

    if (!normalizeHexColor(c.hex)) {
      errors.push(`Color "${name}" requires a valid HEX code (e.g. #DC2626).`);
      continue;
    }

    const sizes = Array.isArray(c.sizeVariants) ? c.sizeVariants : [];
    if (sizes.length === 0) {
      errors.push(`Color "${name}" must have at least one size.`);
      continue;
    }

    const seenSizes = new Set();
    for (let j = 0; j < sizes.length; j += 1) {
      const sv = sizes[j] || {};
      const sz = normalizeSizeName(sv.size);
      if (!sz) {
        errors.push(`Color "${name}" size row #${j + 1} requires a size label.`);
        continue;
      }
      if (seenSizes.has(sz)) {
        errors.push(`Duplicate size "${sz}" inside color "${name}".`);
        continue;
      }
      seenSizes.add(sz);

      if (sv.stock === '' || sv.stock === null || sv.stock === undefined) {
        errors.push(`Enter stock quantity for ${name} / ${sz}.`);
        continue;
      }
      const numStock = Number(sv.stock);
      if (!Number.isInteger(numStock) || numStock < 0) {
        errors.push(`Stock for ${name} / ${sz} must be a non-negative integer.`);
        continue;
      }
      const reserved = Math.max(0, Math.floor(Number(sv.reservedStock) || 0));
      if (numStock < reserved) {
        errors.push(`Stock for ${name} / ${sz} (${numStock}) cannot be less than reserved (${reserved}).`);
        continue;
      }

      const sku = normalizeSku(sv.sku);
      if (sku) {
        if (seenSkus.has(sku)) {
          errors.push(`Duplicate SKU "${sku}" (${name} / ${sz}). SKUs must be unique across all color variants.`);
          continue;
        }
        seenSkus.add(sku);
      }
    }
  }

  return { ok: errors.length === 0, errors };
};

/**
 * Derives synchronized primary listing images and thumbnail from color variants.
 * Prefers the first active, in-stock color with images as primary thumbnail,
 * then collects all remaining unique color images in Admin display order.
 */
export const deriveProductImagesFromColors = (colorVariants = [], fallbackImages = []) => {
  const list = Array.isArray(colorVariants) ? colorVariants : [];
  const cleanUrls = (c) => getColorVariantMedia(c).map((m) => m.url);

  const activeColors = list.filter((c) => c && c.isActive !== false);
  const colorHasAvailableStock = (c) =>
    (Array.isArray(c?.sizeVariants) ? c.sizeVariants : []).some(
      (sv) => sv && sv.isActive !== false && computeVariantAvailableStock(sv) > 0
    );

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

  const leadMedia = leadColor ? getColorVariantMedia(leadColor) : [];
  const leadPrimaryUrl =
    leadMedia.find((m) => m.isPrimary && m.type === 'image')?.url ||
    leadMedia.find((m) => m.type === 'image')?.url ||
    '';

  const firstVisual =
    leadPrimaryUrl ||
    merged.find((u) => !isColorVideoUrl(u)) ||
    getColorVideoPosterUrl(merged[0]) ||
    merged[0] ||
    '';

  return {
    images: merged,
    thumbnail: firstVisual,
  };
};

/**
 * Extracts normalized inventory fields so storefront list mappers and caches
 * preserve complete color-wise and size-wise stock metadata instead of stripping it.
 */
export const extractProductInventoryFields = (product) => {
  if (!product || typeof product !== 'object') return {};
  const hasColors = hasActiveColorVariants(product);
  const inventoryMode = hasColors
    ? 'color_size'
    : product.inventoryMode === 'size'
    ? 'size'
    : 'legacy';
  const sizeVariants = Array.isArray(product.sizeVariants) ? product.sizeVariants : [];
  const colorVariants = Array.isArray(product.colorVariants) ? product.colorVariants : [];
  const summary = computeInventorySummary({
    ...product,
    inventoryMode,
    hasColorVariants: hasColors,
    sizeVariants,
    colorVariants,
  });

  return {
    _id: product._id || product.id,
    inventoryMode,
    hasColorVariants: summary.hasColorVariants,
    sizeVariants,
    colorVariants,
    ...(product.optionalAccessories ? { optionalAccessories: product.optionalAccessories } : {}),
    stock: product.stock,
    reservedStock: product.reservedStock ?? summary.totalReservedStock,
    availableStock: product.availableStock ?? summary.totalAvailableStock,
    inStock: summary.inStock,
  };
};

export const buildCartLineId = (
  productKey,
  { colorId = '', colorName = '', size = 'ONE SIZE', selectedAccessories = [] } = {}
) => {
  const baseKey = String(productKey || 'item').trim();
  const cleanSize = normalizeSizeName(size || 'ONE SIZE') || 'ONE SIZE';
  const colorKey = String(colorId || normalizeColorName(colorName) || '')
    .trim()
    .toLowerCase();
  const baseLine = colorKey ? `${baseKey}::${colorKey}::${cleanSize}` : `${baseKey}-${cleanSize}`;
  const accSig = getAccessorySelectionSignature(selectedAccessories);
  return accSig ? `${baseLine}::acc=${accSig}` : baseLine;
};

const NON_COLOR_PLACEHOLDERS = new Set([
  'standard',
  'one size',
  'default',
  'none',
  'n/a',
  'na',
]);

/**
 * Returns a clean, explicit color name for a cart/order item, or '' when no real
 * color variant is configured. Rejects placeholder labels ('Standard', etc.) and
 * product classification metadata (fit, subCategory, category, swipeCategory) unless
 * backed by an explicit colorId or variantId.
 */
export const resolveValidItemColorName = (item) => {
  if (!item || typeof item !== 'object') return '';
  const hasVariantIdentity = Boolean(
    String(item.colorId || '').trim() || String(item.variantId || '').trim()
  );

  const metadataValues = new Set();
  if (!hasVariantIdentity) {
    [item.fit, item.subCategory, item.category, item.swipeCategory].forEach((val) => {
      const clean = normalizeColorName(val).toLowerCase();
      if (clean) metadataValues.add(clean);
    });
  }

  const candidates = [item.colorName, item.color, item.variant];
  for (const raw of candidates) {
    const clean = normalizeColorName(raw);
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (NON_COLOR_PLACEHOLDERS.has(lower)) continue;
    if (metadataValues.has(lower)) continue;
    return clean;
  }
  return '';
};

/**
 * Normalizes a persisted cart entry without discarding items, quantities,
 * sizes, prices, accessories, or genuine color variant selections.
 */
export const normalizeStoredCartItem = (item) => {
  if (!item || typeof item !== 'object') return item;
  const cleanColorName = resolveValidItemColorName(item);
  if (!cleanColorName && !String(item.colorId || '').trim()) {
    return {
      ...item,
      colorId: '',
      colorName: '',
      colorHex: '',
      color: '',
      variant: '',
    };
  }
  const resolvedName = cleanColorName || normalizeColorName(item.colorName || '');
  return {
    ...item,
    colorName: resolvedName,
    color: resolvedName,
    variant: resolvedName,
  };
};

export const buildCartItemFromVariantStatus = (product, status, size, overrides = {}) => {
  const productKey = product?._id || product?.productId || product?.id || product?.handle || 'item';
  const resolvedSize = normalizeSizeName(size || status?.size || 'ONE SIZE') || 'ONE SIZE';
  const colorId = status?.colorId || '';
  const colorName = status?.colorName || '';
  const colorHex = status?.colorHex || '';
  const variantId = status?.variantId || '';
  const sku = status?.sku || '';
  const colorImagesList = Array.isArray(status?.colorImages) ? status.colorImages : [];
  const colorImage =
    colorImagesList.find((u) => !isColorVideoUrl(u)) ||
    getColorVideoPosterUrl(colorImagesList[0]) ||
    '';
  const selectedAccessories = Array.isArray(overrides.selectedAccessories)
    ? overrides.selectedAccessories
        .filter((a) => a && (a.key === 'zipper' || a.key === 'ogKit'))
        .map((a) => ({
          key: a.key,
          label: a.label === 'OG Kit' ? 'Brand Kit' : a.label || (a.key === 'zipper' ? 'Zipper' : 'Brand Kit'),
          price: Math.max(0, Math.round(Number(a.price) || 0)),
          quantity: Math.max(0, Math.floor(Number(a.quantity ?? 1) || 0)),
        }))
        .filter((a) => a.quantity > 0)
    : [];
  const accessoriesTotal =
    overrides.accessoriesTotal !== undefined
      ? Math.max(0, Math.round(Number(overrides.accessoriesTotal) || 0))
      : selectedAccessories.reduce((sum, a) => sum + a.price * a.quantity, 0);

  return {
    id: buildCartLineId(productKey, { colorId, colorName, size: resolvedSize, selectedAccessories }),
    productId: product?._id || product?.productId || product?.id || product?.handle,
    handle: product?.handle || product?.id || product?._id,
    title: product?.title || 'Product',
    category: product?.category || 'VEYN-SELECTS',
    subCategory: product?.subCategory || '',
    fit: product?.fit || '',
    swipeCategory: product?.swipeCategory || '',
    isObject: Boolean(product?.isObject || product?.category === 'VEYN-OBJECTS'),
    size: resolvedSize,
    color: colorName,
    colorName,
    colorHex,
    colorId,
    variantId,
    sku,
    variant: colorName,
    availableStock: status?.availableStock ?? 0,
    maxStock: status?.availableStock ?? 0,
    inventoryMode: status?.inventoryMode || product?.inventoryMode || 'legacy',
    basePrice: overrides.basePrice !== undefined ? overrides.basePrice : product?.price,
    accessoriesTotal,
    selectedAccessories,
    price: overrides.price ?? product?.price,
    comparePrice: overrides.comparePrice ?? product?.comparePrice,
    image:
      colorImage ||
      overrides.image ||
      product?.thumbnail ||
      (Array.isArray(product?.images) && product.images[0]) ||
      '/images/products/artic-blue-wide.jpg',
    quantity: overrides.quantity ?? 1,
    ...overrides,
    // Always keep resolved color image / identity unless explicitly overridden
    ...(colorImage ? { image: colorImage } : {}),
  };
};
