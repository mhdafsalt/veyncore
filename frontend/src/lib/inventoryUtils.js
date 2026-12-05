/**
 * Shared Size-Wise Inventory Utilities (Frontend)
 * Mirrors backend inventory rules for PDP, Cart, Checkout, and Admin UI.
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

/**
 * Safely reconciles sizeVariants rows when the Admin changes available sizes in ProductModal.
 * Preserves existing values for retained sizes, initializes newly added sizes with 0 stock,
 * and reports any removed sizes that had non-zero stock or reservations so UI can confirm.
 */
export const reconcileSizeVariantsWithSizes = (nextSizes, currentVariants = []) => {
  const normalizedNextSizes = normalizeSizeList(nextSizes);
  const existingMap = new Map();

  for (const variant of Array.isArray(currentVariants) ? currentVariants : []) {
    const key = normalizeSizeName(variant?.size);
    if (!key || existingMap.has(key)) continue;
    existingMap.set(key, {
      size: key,
      stock: variant?.stock === '' ? '' : Math.max(0, Math.floor(Number(variant?.stock) || 0)),
      reservedStock: Math.max(0, Math.floor(Number(variant?.reservedStock) || 0)),
      sku: typeof variant?.sku === 'string' ? variant.sku : '',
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
      size,
      stock: 0,
      reservedStock: 0,
      sku: '',
    };
  });

  return {
    nextSizes: normalizedNextSizes,
    nextVariants,
    removedWithInventory,
  };
};

/**
 * Extracts normalized inventory fields so storefront list mappers and caches
 * preserve complete size-wise stock metadata instead of stripping it.
 */
export const extractProductInventoryFields = (product) => {
  if (!product || typeof product !== 'object') return {};
  const inventoryMode = product.inventoryMode === 'size' ? 'size' : 'legacy';
  const sizeVariants = Array.isArray(product.sizeVariants) ? product.sizeVariants : [];
  const summary = computeInventorySummary({
    ...product,
    inventoryMode,
    sizeVariants,
  });
  return {
    _id: product._id || product.id,
    inventoryMode,
    sizeVariants,
    stock: product.stock,
    reservedStock: product.reservedStock ?? summary.totalReservedStock,
    availableStock: product.availableStock ?? summary.totalAvailableStock,
    inStock: summary.inStock,
  };
};
