/**
 * Shared Size-Wise Inventory Utilities (Backend)
 * Handles normalization, validation, backward-compatible legacy fallback,
 * available stock computation, and variant syncing inside Product documents.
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
 * Validates and normalizes an array of sizeVariants against existing DB variants.
 * Ensures:
 * - No empty or duplicate sizes
 * - Non-negative integer stock & reservedStock
 * - stock >= reservedStock when preserving reservations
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

export const computeVariantAvailableStock = (variant) => {
  if (!variant) return 0;
  const stock = Math.max(0, Math.floor(Number(variant.stock) || 0));
  const reserved = Math.max(0, Math.min(stock, Math.floor(Number(variant.reservedStock) || 0)));
  return Math.max(0, stock - reserved);
};

export const computeInventorySummary = (product) => {
  const mode = product?.inventoryMode === 'size' ? 'size' : 'legacy';

  if (mode === 'size') {
    const rawVariants = Array.isArray(product?.sizeVariants) ? product.sizeVariants : [];
    const variants = rawVariants.map((v) => {
      const size = normalizeSizeName(v?.size);
      const stock = Math.max(0, Math.floor(Number(v?.stock) || 0));
      const reservedStock = Math.max(
        0,
        Math.min(stock, Math.floor(Number(v?.reservedStock) || 0))
      );
      const availableStock = Math.max(0, stock - reservedStock);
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
      variants,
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
      : 50;
  const reservedStock = Math.max(
    0,
    Math.min(rawStock, Math.floor(Number(product?.reservedStock) || 0))
  );
  const legacyMarkedOut = product?.inStock === false;
  const availableStock = legacyMarkedOut ? 0 : Math.max(0, rawStock - reservedStock);

  return {
    inventoryMode: 'legacy',
    variants: [],
    totalPhysicalStock: rawStock,
    totalReservedStock: reservedStock,
    totalAvailableStock: availableStock,
    inStock: !legacyMarkedOut && availableStock > 0,
    soldOutSizes: [],
    inStockSizes: [],
  };
};

export const getProductDisplaySizes = (product) => {
  if (product?.inventoryMode === 'size' && Array.isArray(product?.sizeVariants) && product.sizeVariants.length > 0) {
    const variantSizes = normalizeSizeList(product.sizeVariants.map((v) => v?.size));
    if (variantSizes.length > 0) return variantSizes;
  }
  const existingSizes = normalizeSizeList(product?.availableSizes);
  if (existingSizes.length > 0) return existingSizes;
  const isObject = Boolean(product?.isObject || product?.category === 'VEYN-OBJECTS');
  return isObject ? ['ONE SIZE'] : ['28', '30', '32', '34'];
};

export const getSizeInventoryStatus = (product, requestedSize) => {
  const summary = computeInventorySummary(product);
  const normalizedTarget = normalizeSizeName(requestedSize);

  if (summary.inventoryMode === 'size') {
    const matched = summary.variants.find((v) => v.size === normalizedTarget);
    if (!matched) {
      return {
        found: false,
        inventoryMode: 'size',
        size: normalizedTarget,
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
  const effectiveSize = normalizedTarget || displaySizes[0] || 'ONE SIZE';
  const sizeKnown =
    displaySizes.length === 0 ||
    displaySizes.includes(effectiveSize) ||
    effectiveSize === 'ONE SIZE';

  return {
    found: sizeKnown,
    inventoryMode: 'legacy',
    size: effectiveSize,
    sku: '',
    physicalStock: summary.totalPhysicalStock,
    reservedStock: summary.totalReservedStock,
    availableStock: sizeKnown ? summary.totalAvailableStock : 0,
    isSoldOut: !sizeKnown || !summary.inStock || summary.totalAvailableStock <= 0,
    canPurchase: sizeKnown && summary.inStock && summary.totalAvailableStock > 0,
  };
};

export const getFirstAvailableSize = (product) => {
  const sizes = getProductDisplaySizes(product);
  for (const size of sizes) {
    const status = getSizeInventoryStatus(product, size);
    if (status.canPurchase) return size;
  }
  return null;
};
