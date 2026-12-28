import mongoose from 'mongoose';
import fs from 'fs';
import path from 'path';
import os from 'os';
import connectDB from '../config/db.js';
import LaunchSale from '../models/launchSale.model.js';
import { getActiveLaunchSalesRaw } from './launchSale.controller.js';
import Media from '../models/media.model.js';
import { deleteFromCloudinary } from '../config/cloudinary.js';
import {
  validateProductMediaForSave,
  normalizeProductMediaClassification,
} from '../utils/gifValidation.js';
import Product, {
  DEFAULT_SELECT_STORY,
  DEFAULT_OBJECTS_STORY,
  buildPublicProductVisibilityFilter,
  isProductPubliclyVisible,
  parseScheduledPublishTimestamp,
  publishDueScheduledProducts,
} from '../models/product.model.js';
import { sanitizeProductShipping } from '../utils/shippingPolicies.js';
import {
  computeInventorySummary,
  normalizeSizeList,
  sanitizeSizeVariants,
  sanitizeColorVariants,
  sanitizePublicProductInventory,
  deriveProductImagesFromColors,
  normalizeColorMediaList,
  validateNonNegativeInteger,
} from '../utils/inventoryUtils.js';
import {
  isShadesProduct,
  normalizeOptionalAccessories,
} from '../utils/shadesAccessories.js';
import {
  getCachedResponse,
  setCachedResponse,
  invalidateProductRelatedCaches,
} from '../utils/responseCache.js';
import {
  getSafeErrorMessage,
  logSecurityEvent,
  pickAllowedFields,
  timingSafeStringEqual,
} from '../utils/securityUtils.js';

const PRODUCT_WRITABLE_FIELDS = [
  'title',
  'handle',
  'category',
  'subCategory',
  'fit',
  'price',
  'comparePrice',
  'salePrice',
  'regularPrice',
  'badge',
  'images',
  'thumbnail',
  'productGif',
  'productMediaType',
  'productMedia',
  'productMediaUrl',
  'availableSizes',
  'description',
  'details',
  'specs',
  'shipping',
  'selectStory',
  'isObject',
  'optionalAccessories',
  'inventoryMode',
  'hasColorVariants',
  'stock',
  'sizeVariants',
  'colorVariants',
  'inStock',
  'publishStatus',
  'scheduledPublishAt',
  'scheduledDate',
  'scheduledTime',
  'confirmColorConversion',
  'featured',
  'newArrival',
  'measurements',
  'sizeChartImage',
  'swipeCategory',
  'sortOrder',
  'sku',
];
import {
  buildSevenDayNewWindowFilter,
  isWithinNewTagWindow,
  resolveEffectiveProductBadge,
  applyEffectiveProductTagline,
} from '../utils/newTagUtils.js';
import {
  extractProductTaxonomy,
  buildCategoryStemPattern,
  selectRelatedProducts,
} from '../utils/relatedProductsUtils.js';

const CARD_VIEW_FIELDS =
  '_id title handle category isObject subCategory fit swipeCategory badge price comparePrice salePrice regularPrice thumbnail images tagline manualTagline publishedAt createdAt publishStatus scheduledPublishAt availableSizes inventoryMode hasColorVariants colorVariants sizeVariants stock reservedStock availableStock inStock featured sortOrder optionalAccessories';

const collectColorMediaAssets = (colorVariants = []) => {
  const assets = [];
  const seen = new Set();
  for (const c of Array.isArray(colorVariants) ? colorVariants : []) {
    const res = normalizeColorMediaList(c);
    for (const item of res.media || []) {
      if (!item?.url || seen.has(item.url)) continue;
      seen.add(item.url);
      assets.push({
        url: item.url,
        mediaType: item.type === 'video' ? 'mp4' : item.type === 'gif' ? 'gif' : '',
      });
    }
  }
  return assets;
};

const resolveProductInventoryUpdates = (payload = {}, existingProduct = null) => {
  const hasColorVariantsInPayload = payload.colorVariants !== undefined;
  const hasSizeVariantsInPayload = payload.sizeVariants !== undefined;
  const requestedMode = payload.inventoryMode;

  // Determine target inventory mode safely (preserving existing mode on partial updates)
  let targetMode;
  if (
    requestedMode === 'color_size' ||
    payload.hasColorVariants === true ||
    (hasColorVariantsInPayload && requestedMode !== 'size' && requestedMode !== 'legacy')
  ) {
    targetMode = 'color_size';
  } else if (
    requestedMode === 'size' ||
    (hasSizeVariantsInPayload && requestedMode !== 'legacy')
  ) {
    targetMode = 'size';
  } else if (requestedMode === 'legacy') {
    targetMode = 'legacy';
  } else if (
    existingProduct?.inventoryMode === 'color_size' ||
    (existingProduct?.hasColorVariants &&
      Array.isArray(existingProduct?.colorVariants) &&
      existingProduct.colorVariants.length > 0)
  ) {
    targetMode = 'color_size';
  } else if (existingProduct?.inventoryMode === 'size') {
    targetMode = 'size';
  } else {
    targetMode = 'legacy';
  }

  if (targetMode === 'color_size') {
    // Partial update (e.g. publish/title edit) without modifying colorVariants
    if (
      !hasColorVariantsInPayload &&
      existingProduct &&
      (existingProduct.inventoryMode === 'color_size' || existingProduct.hasColorVariants)
    ) {
      const summary = computeInventorySummary(existingProduct);
      return {
        updates: {
          inventoryMode: 'color_size',
          hasColorVariants: true,
          colorVariants: existingProduct.colorVariants || [],
          sizeVariants: [],
          availableSizes:
            summary.variants.length > 0
              ? normalizeSizeList(summary.variants.map((v) => v.size))
              : normalizeSizeList(existingProduct.availableSizes),
          stock: summary.totalPhysicalStock,
          reservedStock: summary.totalReservedStock,
          availableStock: summary.totalAvailableStock,
          inStock: summary.inStock,
        },
      };
    }

    // Require safe conversion when upgrading an existing legacy/size product
    if (existingProduct && existingProduct.inventoryMode !== 'color_size') {
      if (Number(existingProduct?.reservedStock || 0) > 0) {
        return {
          error:
            'Cannot convert this product to Color Variants while it has open order reservations. Confirm or cancel pending orders first.',
        };
      }
      if (Number(existingProduct?.stock || 0) > 0 && payload.confirmColorConversion !== true) {
        return {
          error:
            'Explicit confirmation (confirmColorConversion) is required before converting an existing product with stock to Color Variants.',
        };
      }
    }

    const validation = sanitizeColorVariants(
      payload.colorVariants,
      existingProduct?.colorVariants || [],
      {
        productHandle: payload.handle || existingProduct?.handle || '',
        productTitle: payload.title || existingProduct?.title || '',
        preserveExistingReservations: Boolean(existingProduct),
      }
    );
    if (!validation.ok) {
      return { error: validation.errors[0] || 'Invalid color variant inventory data.' };
    }

    const summary = computeInventorySummary({
      inventoryMode: 'color_size',
      hasColorVariants: true,
      colorVariants: validation.colorVariants,
    });

    const unionSizes = normalizeSizeList(
      summary.colorVariants
        .filter((c) => c.isActive !== false)
        .flatMap((c) => c.sizeVariants.filter((sv) => sv.isActive !== false).map((sv) => sv.size))
    );

    const derivedMedia = deriveProductImagesFromColors(
      validation.colorVariants,
      payload.images !== undefined ? payload.images : existingProduct?.images || []
    );

    if (derivedMedia.images.length === 0) {
      return {
        error: 'Please upload at least one image for a product color before saving.',
      };
    }

    return {
      updates: {
        inventoryMode: 'color_size',
        hasColorVariants: true,
        colorVariants: validation.colorVariants,
        sizeVariants: [],
        images: derivedMedia.images,
        thumbnail: derivedMedia.thumbnail,
        availableSizes: unionSizes.length > 0 ? unionSizes : normalizeSizeList(payload.availableSizes),
        stock: summary.totalPhysicalStock,
        reservedStock: summary.totalReservedStock,
        availableStock: summary.totalAvailableStock,
        inStock: summary.inStock,
      },
    };
  }

  if (targetMode === 'size') {
    if (
      existingProduct?.inventoryMode === 'color_size' &&
      requestedMode === 'size' &&
      Number(existingProduct?.reservedStock || 0) > 0
    ) {
      return {
        error:
          'Cannot disable Color Variants while this product has active order reservations.',
      };
    }

    // Switching from existing size product without sending sizeVariants (e.g. partial edit / publish)
    if (!hasSizeVariantsInPayload && existingProduct?.inventoryMode === 'size') {
      const summary = computeInventorySummary(existingProduct);
      return {
        updates: {
          inventoryMode: 'size',
          hasColorVariants: false,
          sizeVariants: existingProduct.sizeVariants || [],
          availableSizes:
            summary.variants.length > 0
              ? summary.variants.map((v) => v.size)
              : normalizeSizeList(existingProduct.availableSizes),
          stock: summary.totalPhysicalStock,
          reservedStock: summary.totalReservedStock,
          availableStock: summary.totalAvailableStock,
          inStock: summary.inStock,
        },
      };
    }

    if (!Array.isArray(payload.sizeVariants) || payload.sizeVariants.length === 0) {
      return {
        error: 'At least one size variant is required when using size-wise inventory mode.',
      };
    }

    const validation = sanitizeSizeVariants(
      payload.sizeVariants,
      existingProduct?.sizeVariants || [],
      { preserveExistingReservations: Boolean(existingProduct) }
    );
    if (!validation.ok) {
      return { error: validation.errors[0] || 'Invalid size-wise inventory data.' };
    }

    const summary = computeInventorySummary({
      inventoryMode: 'size',
      sizeVariants: validation.variants,
    });

    return {
      updates: {
        inventoryMode: 'size',
        hasColorVariants: false,
        colorVariants: [],
        sizeVariants: validation.variants,
        availableSizes: validation.variants.map((v) => v.size),
        stock: summary.totalPhysicalStock,
        reservedStock: summary.totalReservedStock,
        availableStock: summary.totalAvailableStock,
        inStock: summary.inStock,
      },
    };
  }

  // Legacy mode validation & preservation
  if (
    (existingProduct?.inventoryMode === 'size' || existingProduct?.inventoryMode === 'color_size') &&
    requestedMode === 'legacy' &&
    Number(existingProduct?.reservedStock || 0) > 0
  ) {
    return {
      error:
        'Cannot switch back to legacy inventory while this product has active order reservations.',
    };
  }

  let nextPhysicalStock;
  if (payload.stock !== undefined) {
    const stockCheck = validateNonNegativeInteger(payload.stock, 'Stock quantity');
    if (!stockCheck.valid) {
      return { error: stockCheck.error };
    }
    nextPhysicalStock = stockCheck.value;
  } else if (payload.inStock !== undefined) {
    nextPhysicalStock = payload.inStock ? Number(existingProduct?.stock) || 50 : 0;
  } else if (existingProduct) {
    nextPhysicalStock = Math.max(0, Math.floor(Number(existingProduct.stock) || 0));
  } else {
    nextPhysicalStock = 50;
  }

  const existingReserved =
    existingProduct && existingProduct.inventoryMode !== 'size' && existingProduct.inventoryMode !== 'color_size'
      ? Math.max(0, Math.floor(Number(existingProduct.reservedStock) || 0))
      : 0;

  if (nextPhysicalStock < existingReserved) {
    return {
      error: `Cannot set stock to ${nextPhysicalStock} because ${existingReserved} unit(s) are currently reserved by open orders.`,
    };
  }

  const available = Math.max(0, nextPhysicalStock - existingReserved);
  const legacyUpdates = {
    inventoryMode: 'legacy',
    hasColorVariants: false,
    stock: nextPhysicalStock,
    reservedStock: existingReserved,
    availableStock: available,
    inStock: available > 0,
  };

  if (requestedMode === 'legacy' && (existingProduct?.inventoryMode === 'size' || existingProduct?.inventoryMode === 'color_size')) {
    legacyUpdates.sizeVariants = [];
    legacyUpdates.colorVariants = [];
  }

  if (payload.availableSizes !== undefined) {
    const cleanSizes = normalizeSizeList(payload.availableSizes);
    if (cleanSizes.length > 0) {
      legacyUpdates.availableSizes = cleanSizes;
    }
  }

  return { updates: legacyUpdates };
};

const sanitizeProductSelectStory = (story, product = {}) => {
  const isObj = Boolean(product?.isObject || product?.category === 'VEYN-OBJECTS');
  const trimmed = typeof story === 'string' ? story.trim() : '';
  if (!trimmed) {
    return isObj ? DEFAULT_OBJECTS_STORY : DEFAULT_SELECT_STORY;
  }
  if (isObj && trimmed === DEFAULT_SELECT_STORY) {
    return DEFAULT_OBJECTS_STORY;
  }
  return trimmed;
};

const resolveProductScheduling = (body = {}, existingProduct = null) => {
  const hasExplicitStatus = body.publishStatus !== undefined;
  const hasScheduleDateTime =
    (body.scheduledPublishAt !== undefined && body.scheduledPublishAt !== null && body.scheduledPublishAt !== '') ||
    Boolean(body.scheduledDate) ||
    Boolean(body.scheduledTime);

  // On partial updates without explicit scheduling changes (e.g. toggling stock), preserve existing schedule
  if (existingProduct && !hasExplicitStatus && !hasScheduleDateTime) {
    return { updates: {} };
  }

  const rawStatus = hasExplicitStatus
    ? String(body.publishStatus || '').trim().toLowerCase()
    : existingProduct?.publishStatus || 'published';

  if (!['published', 'scheduled', 'draft'].includes(rawStatus)) {
    return { error: 'Invalid publishStatus. Must be published, scheduled, or draft.' };
  }

  if (rawStatus === 'scheduled') {
    const parsedDate = hasScheduleDateTime
      ? parseScheduledPublishTimestamp(body)
      : existingProduct?.scheduledPublishAt
      ? new Date(existingProduct.scheduledPublishAt)
      : null;

    if (!parsedDate || isNaN(parsedDate.getTime())) {
      return { error: 'Scheduled publish date and time are required when Schedule for Later is selected.' };
    }

    if (parsedDate.getTime() <= Date.now()) {
      return { error: 'Scheduled publish date and time must be in the future (IST).' };
    }

    return {
      updates: {
        publishStatus: 'scheduled',
        scheduledPublishAt: parsedDate,
        publishedAt: null,
      },
    };
  }

  if (rawStatus === 'draft') {
    return {
      updates: {
        publishStatus: 'draft',
        scheduledPublishAt: null,
        publishedAt: null,
      },
    };
  }

  const preservedPublishedAt = existingProduct
    ? existingProduct.publishStatus === 'published' || !existingProduct.publishStatus
      ? existingProduct.publishedAt || existingProduct.createdAt || new Date()
      : new Date()
    : new Date();

  return {
    updates: {
      publishStatus: 'published',
      scheduledPublishAt: null,
      publishedAt: preservedPublishedAt,
    },
  };
};

const validateExtraProductMediaList = async (rawList, primaryUrl = '') => {
  if (!Array.isArray(rawList)) {
    return { valid: true, items: [] };
  }
  const seen = new Set();
  if (primaryUrl) seen.add(String(primaryUrl).trim());
  const validated = [];

  for (const entry of rawList) {
    const rawUrl = typeof entry === 'string' ? entry : entry?.url;
    const rawType = typeof entry === 'object' && entry ? entry.mediaType : '';
    const trimmedUrl = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!trimmedUrl || seen.has(trimmedUrl)) continue;

    const mediaCheck = await validateProductMediaForSave(trimmedUrl, { allowMp4: true });
    if (!mediaCheck.valid) {
      return {
        valid: false,
        message:
          mediaCheck.message ||
          'Invalid Extra Product Media format. Only valid GIF (.gif) or MP4 (.mp4) files/URLs are allowed.',
      };
    }
    if (mediaCheck.url && !seen.has(mediaCheck.url)) {
      seen.add(mediaCheck.url);
      validated.push({
        url: mediaCheck.url,
        mediaType: mediaCheck.mediaType || (rawType === 'mp4' ? 'mp4' : 'gif'),
      });
    }
  }

  return { valid: true, items: validated };
};

const cleanupOrphanedGifAsset = async (oldGifUrl, excludeProductId = null, oldMediaType = '') => {
  const cleanUrl = typeof oldGifUrl === 'string' ? oldGifUrl.trim() : '';
  if (!cleanUrl || cleanUrl.startsWith('data:')) return;
  try {
    if (typeof Product.countDocuments === 'function') {
      const refFilter = {
        $or: [
          { productGif: cleanUrl },
          { 'productMedia.url': cleanUrl },
          { images: cleanUrl },
          { thumbnail: cleanUrl },
          { 'colorVariants.images': cleanUrl },
          { 'colorVariants.media.url': cleanUrl },
        ],
      };
      if (excludeProductId) {
        refFilter._id = { $ne: excludeProductId };
      }
      const inUseCount = await Product.countDocuments(refFilter);
      if (inUseCount > 0) return;
    }

    if (typeof Media?.findOne === 'function') {
      const media = await Media.findOne({ $or: [{ url: cleanUrl }, { fullUrl: cleanUrl }] });
      if (media) {
        if (media.publicId) {
          const inferredResourceType =
            media.resourceType ||
            (oldMediaType === 'mp4' || /\.mp4(\?|#|$)/i.test(cleanUrl) ? 'video' : 'image');
          await deleteFromCloudinary(media.publicId, inferredResourceType).catch(() => {});
        }
        await Media.deleteOne({ _id: media._id }).catch(() => {});
        const safeName = path.basename(media.filename || '');
        if (safeName) {
          for (const dir of [
            path.resolve(process.cwd(), 'uploads'),
            path.join(os.tmpdir(), 'uploads'),
            path.resolve(process.cwd(), '../frontend/public/uploads'),
          ]) {
            const p = path.join(dir, safeName);
            if (fs.existsSync(p)) fs.unlinkSync(p);
          }
        }
      }
    }
  } catch (err) {
    // Non-fatal: never break product update/delete on media cleanup
  }
};

const LEGACY_DEFAULT_DETAILS_SET = new Set([
  'handpicked by veyncore',
  'not manufactured by veyncore',
  'carefully selected from trusted suppliers',
  'premium quality standards',
  'quality checked before dispatch',
  'designed for everyday comfort and style',
  'easy 7-day returns and exchanges on eligible products',
]);

const sanitizeProductDetails = (details) =>
  Array.isArray(details)
    ? details.filter(
        (item) =>
          typeof item === 'string' &&
          item.trim() &&
          !LEGACY_DEFAULT_DETAILS_SET.has(item.replace(/^[•\s-]+/, '').trim().toLowerCase())
      )
    : [];

/**
 * Helper to escape special regex characters for safe MongoDB queries
 * Prevents ReDoS attacks and regex syntax errors from special user inputs
 */
const escapeRegex = (str = '') =>
  String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * GET /api/products
 * Query products with optional filters, safe regex matching, pagination, and caching
 */
export const getProducts = async (req, res) => {
  try {
    await connectDB();
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        success: false,
        message: 'Database connection is not ready. Please try again shortly.',
        error: 'DATABASE_DISCONNECTED',
      });
    }
    const cacheKey = `products:${req.originalUrl || ''}`;
    const cachedList = getCachedResponse(cacheKey);
    if (cachedList) {
      res.set('Cache-Control', 'public, max-age=0, must-revalidate');
      return res.status(200).json({
        success: true,
        count: cachedList.length,
        data: cachedList,
      });
    }

    const {
      category,
      subCategory,
      fit,
      swipeCategory,
      search,
      featured,
      newArrival,
      sort,
      view,
      page = 1,
      limit = 100,
    } = req.query;

    const andConditions = [];

    // 1. Category filter with strict independence between VEYN-SELECTS and VEYN-OBJECTS
    if (category) {
      const upperCat = String(category).trim().toUpperCase();
      if (upperCat === 'VEYN-OBJECTS' || upperCat === 'OBJECTS') {
        andConditions.push({
          $or: [
            { category: 'VEYN-OBJECTS' },
            { isObject: true },
          ],
        });
      } else if (upperCat === 'VEYN-SELECTS' || upperCat === 'SELECTS') {
        andConditions.push({
          category: 'VEYN-SELECTS',
          isObject: { $ne: true },
        });
      } else {
        // Specific subcategory/fit/slug passed as category param (e.g. ?category=caps, ?category=shades, ?category=baggy)
        const cleanCat = escapeRegex(String(category).trim().replace(/[-_]/g, ' '));
        const catRegex = new RegExp(`^${cleanCat}$`, 'i');
        const catFuzzyRegex = new RegExp(cleanCat, 'i');
        andConditions.push({
          $or: [
            { category: catRegex },
            { subCategory: catFuzzyRegex },
            { fit: catFuzzyRegex },
            { swipeCategory: catFuzzyRegex },
            { handle: catFuzzyRegex },
          ],
        });
      }
    }

    // 2. Subcategory filter with safe regex across subCategory, fit, and swipeCategory
    if (subCategory) {
      const cleanSub = escapeRegex(String(subCategory).trim().replace(/[-_]/g, ' '));
      const subRegex = new RegExp(cleanSub, 'i');
      andConditions.push({
        $or: [
          { subCategory: subRegex },
          { fit: subRegex },
          { swipeCategory: subRegex },
        ],
      });
    }

    // 3. Fit filter with safe regex
    if (fit) {
      const cleanFit = escapeRegex(String(fit).trim().replace(/[-_]/g, ' '));
      const fitRegex = new RegExp(cleanFit, 'i');
      andConditions.push({
        $or: [
          { fit: fitRegex },
          { subCategory: fitRegex },
          { swipeCategory: fitRegex },
        ],
      });
    }

    // 4. SwipeCategory filter with exact/regex matching
    if (swipeCategory) {
      const cleanSwipe = escapeRegex(String(swipeCategory).trim());
      andConditions.push({
        $or: [
          { swipeCategory: new RegExp(`^${cleanSwipe}$`, 'i') },
          { subCategory: new RegExp(cleanSwipe, 'i') },
        ],
      });
    }

    const isNewArrivalsQuery = newArrival === 'true';

    // 5. Featured filter
    if (featured === 'true') {
      andConditions.push({ featured: true });
    }

    const now = new Date();
    // Run scheduled-publication sweep non-blocking; buildPublicProductVisibilityFilter enforces due timestamps live
    publishDueScheduledProducts(now).catch(() => {});

    // Note: For newArrival === 'true', eligibility uses buildPublicProductVisibilityFilter
    // and the automatic 7-day publication window (no maximum product count limit).
    if (isNewArrivalsQuery) {
      andConditions.push(buildSevenDayNewWindowFilter(now));
    }

    // 6. Safe Search across title, handle, subCategory, fit, and swipeCategory
    if (search && String(search).trim()) {
      const safeSearch = escapeRegex(String(search).trim());
      const searchRegex = new RegExp(safeSearch, 'i');
      andConditions.push({
        $or: [
          { title: searchRegex },
          { handle: searchRegex },
          { subCategory: searchRegex },
          { fit: searchRegex },
          { swipeCategory: searchRegex },
        ],
      });
    }

    // 7. Public storefront product visibility: exclude deleted, inactive, drafts, and un-elapsed scheduled items
    andConditions.push(buildPublicProductVisibilityFilter(now));

    const filter = andConditions.length > 0 ? { $and: andConditions } : {};

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const requestedLimit = parseInt(limit, 10);

    const isCardView = view === 'cards';

    if (isNewArrivalsQuery) {
      const newArrivalsLimit = Math.min(
        500,
        Math.max(1, Number.isFinite(requestedLimit) && requestedLimit > 0 ? requestedLimit : 100)
      );
      const skip = (pageNum - 1) * newArrivalsLimit;
      let newQuery = Product.find(filter);
      if (isCardView) {
        newQuery = newQuery.select(CARD_VIEW_FIELDS);
      }
      const products = await newQuery
        .sort({ publishedAt: -1, createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(newArrivalsLimit)
        .lean();

      const cleanedProducts = products
        .filter((p) => isProductPubliclyVisible(p, now) && isWithinNewTagWindow(p, now))
        .map((p) =>
          applyEffectiveProductTagline(
            sanitizePublicProductInventory(
              isCardView
                ? p
                : {
                    ...p,
                    details: sanitizeProductDetails(p.details),
                    shipping: sanitizeProductShipping(p.shipping, p),
                    selectStory: sanitizeProductSelectStory(p.selectStory, p),
                  }
            ),
            now
          )
        );

      setCachedResponse(cacheKey, cleanedProducts, 15 * 1000);
      res.set('Cache-Control', 'public, max-age=0, must-revalidate');
      return res.status(200).json({
        success: true,
        count: cleanedProducts.length,
        data: cleanedProducts,
      });
    }

    // 5. Indexed Sorting & Published-Latest Mode
    const limitNum = Math.min(500, Math.max(1, requestedLimit || 100));
    const skip = (pageNum - 1) * limitNum;

    let products;
    if (sort === 'published') {
      const candidateLimit = Math.min(500, skip + limitNum);
      const nonNullPubFilter = { ...filter, publishedAt: { $ne: null } };
      const nullPubFilter = {
        ...filter,
        $or: [{ publishedAt: null }, { publishedAt: { $exists: false } }],
      };

      const buildPublishedQuery = (qFilter, qSort, qLimit) => {
        let q = Product.find(qFilter);
        if (isCardView) {
          q = q.select(CARD_VIEW_FIELDS);
        }
        return q.sort(qSort).limit(qLimit).lean();
      };

      // Query non-null publishedAt docs plus any legacy/newly-elapsed scheduled docs awaiting sweep
      const [publishedDocs, fallbackDocs] = await Promise.all([
        buildPublishedQuery(nonNullPubFilter, { publishedAt: -1, createdAt: -1, _id: -1 }, candidateLimit),
        buildPublishedQuery(nullPubFilter, { scheduledPublishAt: -1, createdAt: -1, _id: -1 }, candidateLimit),
      ]);

      const mergedMap = new Map();
      for (const doc of publishedDocs) {
        if (doc?._id) mergedMap.set(String(doc._id), doc);
      }
      for (const doc of fallbackDocs) {
        if (doc?._id && !mergedMap.has(String(doc._id))) {
          mergedMap.set(String(doc._id), doc);
        }
      }

      const toValidMs = (val) => {
        if (!val) return 0;
        const ms = new Date(val).getTime();
        return Number.isFinite(ms) ? ms : 0;
      };
      const getEffectivePubMs = (doc) => {
        const pubMs = toValidMs(doc.publishedAt);
        if (pubMs > 0) return pubMs;
        if (doc.publishStatus === 'scheduled') {
          const schedMs = toValidMs(doc.scheduledPublishAt);
          if (schedMs > 0) return schedMs;
        }
        return toValidMs(doc.createdAt);
      };

      products = Array.from(mergedMap.values())
        .filter((p) => isProductPubliclyVisible(p, now))
        .sort((a, b) => {
          const pubDiff = getEffectivePubMs(b) - getEffectivePubMs(a);
          if (pubDiff !== 0) return pubDiff;
          const createdDiff = toValidMs(b.createdAt) - toValidMs(a.createdAt);
          if (createdDiff !== 0) return createdDiff;
          return String(b._id || '').localeCompare(String(a._id || ''));
        })
        .slice(skip, skip + limitNum);
    } else {
      let query = Product.find(filter);

      if (isCardView) {
        query = query.select(CARD_VIEW_FIELDS);
      }

      if (sort === 'price-low') {
        query = query.sort({ price: 1, _id: -1 });
      } else if (sort === 'price-high') {
        query = query.sort({ price: -1, _id: -1 });
      } else if (sort === 'newest') {
        query = query.sort({ createdAt: -1, _id: -1 });
      } else {
        query = query.sort({ sortOrder: 1, createdAt: -1, _id: -1 });
      }

      // 6. Pagination & High-performance Lean Query Execution
      products = await query.skip(skip).limit(limitNum).lean();
    }
    const cleanedProducts = products
      .filter((p) => isProductPubliclyVisible(p, now))
      .map((p) =>
        applyEffectiveProductTagline(
          sanitizePublicProductInventory(
            isCardView
              ? p
              : {
                  ...p,
                  details: sanitizeProductDetails(p.details),
                  shipping: sanitizeProductShipping(p.shipping, p),
                  selectStory: sanitizeProductSelectStory(p.selectStory, p),
                }
          ),
          now
        )
      );

    setCachedResponse(cacheKey, cleanedProducts, 15 * 1000);
    res.set('Cache-Control', 'public, max-age=0, must-revalidate');
    return res.status(200).json({
      success: true,
      count: cleanedProducts.length,
      data: cleanedProducts,
    });
  } catch (error) {
    console.error('[Product Controller] Error fetching products:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve products.',
      error: error.message,
    });
  }
};

/**
 * GET /api/products/:handleOrId/related
 * Returns same-category & subcategory-prioritized recommendations excluding the viewed item
 */
export const getRelatedProducts = async (req, res) => {
  try {
    await connectDB();
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        success: false,
        message: 'Database connection is not ready. Please try again shortly.',
        error: 'DATABASE_DISCONNECTED',
      });
    }

    const { handleOrId } = req.params;
    const requestedLimit = parseInt(req.query.limit, 10);
    const limit = Math.max(1, Math.min(12, Number.isFinite(requestedLimit) ? requestedLimit : 4));

    if (!handleOrId) {
      return res.status(400).json({
        success: false,
        message: 'Product handle or ID is required.',
      });
    }

    const rawParam = String(handleOrId).trim();
    const relatedCacheKey = `related:${rawParam.toLowerCase()}:${limit}`;
    const cachedRelated = getCachedResponse(relatedCacheKey);
    if (cachedRelated) {
      res.set('Cache-Control', 'public, max-age=0, must-revalidate');
      return res.status(200).json({
        success: true,
        count: cachedRelated.length,
        data: cachedRelated,
      });
    }

    let decodedParam = rawParam;
    try {
      decodedParam = decodeURIComponent(rawParam).trim();
    } catch {
      // keep rawParam
    }

    const now = new Date();
    const sourceProjection =
      '_id handle category isObject subCategory fit swipeCategory publishStatus scheduledPublishAt isActive isDeleted';
    let sourceProduct = await Product.findOne({
      handle: rawParam.toLowerCase(),
      isDeleted: { $ne: true },
    })
      .select(sourceProjection)
      .lean();

    if (!sourceProduct && decodedParam.toLowerCase() !== rawParam.toLowerCase()) {
      sourceProduct = await Product.findOne({
        handle: decodedParam.toLowerCase(),
        isDeleted: { $ne: true },
      })
        .select(sourceProjection)
        .lean();
    }

    if (!sourceProduct && mongoose.Types.ObjectId.isValid(rawParam)) {
      sourceProduct = await Product.findOne({ _id: rawParam, isDeleted: { $ne: true } })
        .select(sourceProjection)
        .lean();
    }

    if (!sourceProduct || !isProductPubliclyVisible(sourceProduct, now)) {
      return res.status(404).json({
        success: false,
        message: 'Product not found.',
      });
    }

    const taxonomy = extractProductTaxonomy(sourceProduct);
    const andConditions = [
      { _id: { $ne: sourceProduct._id } },
      buildPublicProductVisibilityFilter(now),
      taxonomy.isObject
        ? { $or: [{ category: 'VEYN-OBJECTS' }, { isObject: true }] }
        : { category: 'VEYN-SELECTS', isObject: { $ne: true } },
    ];

    if (taxonomy.primaryRaw) {
      const stem = buildCategoryStemPattern(taxonomy.primaryRaw);
      if (stem) {
        const stemRegex = new RegExp(stem, 'i');
        andConditions.push({
          $or: [
            { subCategory: stemRegex },
            { fit: stemRegex },
            { swipeCategory: stemRegex },
          ],
        });
      }
    }

    const candidateLimit = Math.min(48, Math.max(24, limit * 6));
    const rawCandidates = await Product.find({ $and: andConditions })
      .select(CARD_VIEW_FIELDS)
      .sort({ inStock: -1, featured: -1, sortOrder: 1, publishedAt: -1, createdAt: -1, _id: -1 })
      .limit(candidateLimit)
      .lean();

    const cleanedCandidates = rawCandidates
      .filter((p) => isProductPubliclyVisible(p, now))
      .map((p) => applyEffectiveProductTagline(sanitizePublicProductInventory(p), now));

    const recommended = selectRelatedProducts(
      sourceProduct,
      cleanedCandidates,
      limit,
      (p) => {
        const inv = computeInventorySummary(p);
        return Boolean(inv.inStock && inv.totalAvailableStock > 0);
      }
    );

    setCachedResponse(relatedCacheKey, recommended, 30 * 1000);
    res.set('Cache-Control', 'public, max-age=0, must-revalidate');
    return res.status(200).json({
      success: true,
      count: recommended.length,
      data: recommended,
    });
  } catch (error) {
    console.error('[Product Controller] Error fetching related products:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve related products.',
      error: error.message,
    });
  }
};

const HEAD_CHECK_FIELDS = '_id isDeleted isActive publishStatus scheduledPublishAt';

const findSingleProductByParam = async (rawParam, { selectFields = null, lean = true } = {}) => {
  let decodedParam = rawParam;
  try {
    decodedParam = decodeURIComponent(rawParam).trim();
  } catch (e) {
    // Keep rawParam if decoding fails
  }

  const cleanLower = rawParam.toLowerCase();
  const cleanDecodedLower = decodedParam.toLowerCase();
  const isHexId = /^[0-9a-f]{24}$/i.test(rawParam);

  const runFindOne = (filter) => {
    let q = Product.findOne(filter);
    if (selectFields) q = q.select(selectFields);
    return lean ? q.lean() : q;
  };

  const primaryQuery =
    isHexId && mongoose.Types.ObjectId.isValid(rawParam)
      ? { $or: [{ _id: rawParam }, { handle: cleanLower }], isDeleted: { $ne: true } }
      : { handle: cleanLower, isDeleted: { $ne: true } };

  let product = await runFindOne(primaryQuery);

  if (!product && cleanDecodedLower !== cleanLower) {
    product = await runFindOne({
      handle: cleanDecodedLower,
      isDeleted: { $ne: true },
    });
  }

  if (!product && !isHexId && mongoose.Types.ObjectId.isValid(decodedParam)) {
    product = await runFindOne({ _id: decodedParam, isDeleted: { $ne: true } });
  }

  if (!product) {
    product = await runFindOne({
      $or: [
        { handle: new RegExp(`^${escapeRegex(rawParam)}$`, 'i') },
        { handle: new RegExp(`^${escapeRegex(decodedParam)}$`, 'i') },
      ],
      isDeleted: { $ne: true },
    });
  }

  if (!product) {
    const slugifiedRaw = rawParam.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '');
    const slugifiedDecoded = decodedParam.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '');
    const titleClean = decodedParam.replace(/[-_]/g, ' ').trim();

    product = await runFindOne({
      $or: [
        { handle: slugifiedRaw },
        { handle: slugifiedDecoded },
        { title: new RegExp(`^${escapeRegex(titleClean)}$`, 'i') },
      ],
      isDeleted: { $ne: true },
    });
  }

  return product;
};

/**
 * GET / HEAD /api/products/:handleOrId
 * Retrieve single product by handle or MongoDB _id
 */
export const getProductByHandleOrId = async (req, res) => {
  try {
    const { handleOrId } = req.params;

    if (!handleOrId) {
      return res.status(400).json({
        success: false,
        message: 'Product handle or ID is required.',
      });
    }

    const rawParam = String(handleOrId).trim();
    const cleanLower = rawParam.toLowerCase();
    const now = new Date();

    // Fast path for Edge middleware HEAD existence checks (no LaunchSale or full-document work)
    if (req.method === 'HEAD') {
      const headCacheKey = `productHead:${cleanLower}`;
      const cachedHead = getCachedResponse(headCacheKey);
      if (cachedHead === 'found') {
        res.set('Cache-Control', 'public, max-age=0, must-revalidate');
        return res.status(200).end();
      }
      if (cachedHead === 'missing') {
        res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
        return res.status(404).end();
      }

      await connectDB();
      if (mongoose.connection.readyState !== 1) {
        res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
        return res.status(503).end();
      }
      const headDoc = await findSingleProductByParam(rawParam, { selectFields: HEAD_CHECK_FIELDS });
      const existsPublicly = Boolean(headDoc && isProductPubliclyVisible(headDoc, now));
      setCachedResponse(headCacheKey, existsPublicly ? 'found' : 'missing', 15 * 1000);

      if (!existsPublicly) {
        res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
        return res.status(404).end();
      }
      res.set('Cache-Control', 'public, max-age=0, must-revalidate');
      return res.status(200).end();
    }

    // Serve cached full product payload cleanly while keeping activeLaunchSale expiry accurate
    const detailCacheKey = `productDetail:${cleanLower}`;
    const cachedDetail = getCachedResponse(detailCacheKey);
    if (cachedDetail) {
      let hydratedCached = cachedDetail;
      if (cachedDetail.activeLaunchSale) {
        const saleEndMs = new Date(cachedDetail.activeLaunchSale.endDateTime).getTime();
        if (!Number.isFinite(saleEndMs) || saleEndMs <= now.getTime()) {
          hydratedCached = { ...cachedDetail, activeLaunchSale: null };
        } else {
          hydratedCached = {
            ...cachedDetail,
            activeLaunchSale: {
              ...cachedDetail.activeLaunchSale,
              remainingMs: Math.max(0, saleEndMs - now.getTime()),
            },
          };
        }
      }
      res.set('Cache-Control', 'public, max-age=0, must-revalidate');
      return res.status(200).json({
        success: true,
        data: hydratedCached,
      });
    }

    await connectDB();
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        success: false,
        message: 'Database connection is temporarily unavailable. Please try again shortly.',
        error: 'DATABASE_DISCONNECTED',
      });
    }
    // Run scheduled-publication sweep non-blocking; isProductPubliclyVisible enforces scheduled timestamps live
    publishDueScheduledProducts(now).catch(() => {});

    let decodedParam = rawParam;
    try {
      decodedParam = decodeURIComponent(rawParam).trim();
    } catch (e) {
      // Keep rawParam if decoding fails
    }

    // 1. Fast Primary Path: resolve product & cached active LaunchSales concurrently (1 DB RTT on fast path)
    const cleanDecodedLower = decodedParam.toLowerCase();
    const isHexId = /^[0-9a-f]{24}$/i.test(rawParam);
    const primaryQuery =
      isHexId && mongoose.Types.ObjectId.isValid(rawParam)
        ? { $or: [{ _id: rawParam }, { handle: cleanLower }], isDeleted: { $ne: true } }
        : { handle: cleanLower, isDeleted: { $ne: true } };

    const [primaryProduct, activeSalesList] = await Promise.all([
      Product.findOne(primaryQuery).lean(),
      getActiveLaunchSalesRaw(now).catch(() => []),
    ]);
    let product = primaryProduct;

    if (!product && cleanDecodedLower !== cleanLower) {
      product = await Product.findOne({
        handle: cleanDecodedLower,
        isDeleted: { $ne: true },
      }).lean();
    }

    if (!product) {
      product = await findSingleProductByParam(rawParam);
    }

    if (!product || !isProductPubliclyVisible(product, now)) {
      setCachedResponse(`productHead:${cleanLower}`, 'missing', 15 * 1000);
      res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
      return res.status(404).json({
        success: false,
        message: 'Product not found.',
      });
    }

    const prodObj = applyEffectiveProductTagline(
      sanitizePublicProductInventory({ ...product }),
      now
    );
    prodObj.details = sanitizeProductDetails(prodObj.details);
    prodObj.shipping = sanitizeProductShipping(prodObj.shipping, prodObj);
    prodObj.selectStory = sanitizeProductSelectStory(prodObj.selectStory, prodObj);

    // Attach active launch sale from parallel/cached active sales list without extra DB roundtrip
    const prodIdStr = String(product._id);
    const activeSale = Array.isArray(activeSalesList)
      ? activeSalesList.find((s) => String(s.productId) === prodIdStr) || null
      : null;

    if (activeSale) {
      const originalPrice = Number(product.price) || 0;
      const numDiscount = Number(activeSale.discountPercentage) || 0;
      const discountedPrice = Math.round(originalPrice * (1 - numDiscount / 100));

      prodObj.activeLaunchSale = {
        _id: activeSale._id,
        productId: product._id,
        discountPercentage: activeSale.discountPercentage,
        startDateTime: activeSale.startDateTime,
        endDateTime: activeSale.endDateTime,
        originalPrice,
        discountedPrice,
        remainingMs: Math.max(0, new Date(activeSale.endDateTime).getTime() - now.getTime()),
        status: 'active',
      };
    } else {
      prodObj.activeLaunchSale = null;
    }

    setCachedResponse(detailCacheKey, prodObj, 10 * 1000);
    setCachedResponse(`productHead:${cleanLower}`, 'found', 15 * 1000);

    // Revalidate via ETag cleanly so fresh stock/media updates always reflect without blocking 304 checks
    res.set('Cache-Control', 'public, max-age=0, must-revalidate');
    return res.status(200).json({
      success: true,
      data: prodObj,
    });
  } catch (error) {
    console.error('[Product Controller] Error fetching product:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve product details.',
      error: error.message,
    });
  }
};

/**
 * GET /api/products/admin/list
 * Admin only: returns all non-deleted products including published, scheduled, and draft states
 */
export const getAdminProducts = async (req, res) => {
  try {
    await connectDB();
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        success: false,
        message: 'Database connection is temporarily unavailable. Please try again shortly.',
        error: 'DATABASE_DISCONNECTED',
      });
    }
    const now = new Date();
    await publishDueScheduledProducts(now).catch(() => {});

    const limitNum = Math.min(500, Math.max(1, parseInt(req.query?.limit, 10) || 250));
    const products = await Product.find({ isDeleted: { $ne: true } })
      .sort({ sortOrder: 1, createdAt: -1 })
      .limit(limitNum)
      .lean();

    const cleanedProducts = products.map((p) => ({
      ...p,
      details: sanitizeProductDetails(p.details),
      effectiveBadge: resolveEffectiveProductBadge(p, now),
      isNewTagActive: isWithinNewTagWindow(p, now),
    }));

    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    return res.status(200).json({
      success: true,
      count: cleanedProducts.length,
      data: cleanedProducts,
    });
  } catch (error) {
    console.error('[Product Controller] Error fetching admin products:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve admin product catalog.',
      error: error.message,
    });
  }
};

/**
 * GET / POST /api/products/cron/publish-scheduled
 * Idempotent scheduler endpoint: atomically promotes due scheduled products to published.
 * Fails closed unless authenticated as Admin OR matching timing-safe Bearer CRON_SECRET.
 */
export const publishScheduledProductsCron = async (req, res) => {
  try {
    const cronSecret = String(process.env.CRON_SECRET || '').trim();
    const authHeader = String(req.headers.authorization || '').trim();
    const isAdminUser = req.user?.role === 'admin';
    const hasValidCronSecret =
      Boolean(cronSecret) && timingSafeStringEqual(authHeader, `Bearer ${cronSecret}`);

    if (!isAdminUser && !hasValidCronSecret) {
      logSecurityEvent('warn', 'UNAUTHORIZED_CRON_ACCESS', req);
      return res.status(401).json({
        success: false,
        message: 'Unauthorized scheduler request.',
      });
    }

    await connectDB();
    const now = new Date();
    const result = await publishDueScheduledProducts(now, { force: true });
    if ((result?.modifiedCount || 0) > 0) {
      invalidateProductRelatedCaches();
    }

    return res.status(200).json({
      success: true,
      publishedCount: result?.modifiedCount || 0,
      checkedAt: now.toISOString(),
    });
  } catch (error) {
    console.error('[Product Controller] Scheduler sweep error:', error);
    return res.status(500).json({
      success: false,
      message: 'Scheduler execution failed.',
      error: getSafeErrorMessage(error, 'SCHEDULER_ERROR'),
    });
  }
};

/**
 * PATCH /api/products/:id/publish-now
 * Admin only: immediately publish a scheduled or draft product
 */
export const publishProductNow = async (req, res) => {
  try {
    await connectDB();
    const { id } = req.params;
    const now = new Date();

    const updateDoc = {
      publishStatus: 'published',
      scheduledPublishAt: null,
      publishedAt: now,
    };

    let product = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      product = await Product.findOneAndUpdate(
        { _id: id, isDeleted: { $ne: true } },
        updateDoc,
        { new: true }
      );
    }
    if (!product) {
      product = await Product.findOneAndUpdate(
        {
          $or: [
            { handle: String(id).toLowerCase().trim() },
            { id: String(id).trim() },
          ],
          isDeleted: { $ne: true },
        },
        updateDoc,
        { new: true }
      );
    }

    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found.',
      });
    }

    invalidateProductRelatedCaches();
    return res.status(200).json({
      success: true,
      message: `Product "${product.title}" published immediately.`,
      data: product,
    });
  } catch (error) {
    console.error('[Product Controller] Error publishing product immediately:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to publish product.',
      error: error.message,
    });
  }
};

const normalizeProductHandleSlug = (rawHandle, fallbackTitle = '') => {
  const candidate = String(rawHandle ?? '').trim() || String(fallbackTitle ?? '').trim();
  return candidate
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
};

const parseOptionalNonNegativePrice = (rawValue, fieldLabel = 'Price') => {
  if (rawValue === undefined || rawValue === null) {
    return { valid: true, empty: true, value: null };
  }
  const normalized = typeof rawValue === 'string' ? rawValue.replace(/,/g, '').trim() : rawValue;
  if (normalized === '') {
    return { valid: true, empty: true, value: null };
  }
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return {
      valid: false,
      message: `${fieldLabel} must be a valid non-negative number.`,
    };
  }
  return { valid: true, empty: false, value: parsed };
};

const mapProductPersistenceError = (error, defaultMessage, safeCode) => {
  if (error?.code === 11000) {
    const dupFields = Object.keys(error?.keyValue || {});
    if (dupFields.includes('handle')) {
      const dupVal = String(error.keyValue.handle || '').trim();
      return {
        status: 409,
        body: {
          success: false,
          message: dupVal
            ? `Another product already uses URL handle "${dupVal}". Please choose a different handle.`
            : 'Another product already uses this URL handle. Please choose a different handle.',
        },
      };
    }
    const fieldList = dupFields.join(', ') || 'value';
    return {
      status: 409,
      body: {
        success: false,
        message: `A product with this ${fieldList} already exists.`,
      },
    };
  }

  if (error?.name === 'ValidationError') {
    const messages = Object.values(error.errors || {})
      .map((item) => item?.message)
      .filter(Boolean);
    return {
      status: 400,
      body: {
        success: false,
        message: messages[0] || 'Product validation failed. Please review your inputs.',
      },
    };
  }

  if (error?.name === 'CastError') {
    const pathLabel = error?.path ? ` "${error.path}"` : '';
    return {
      status: 400,
      body: {
        success: false,
        message: `Invalid value format for field${pathLabel}. Please check your inputs and retry.`,
      },
    };
  }

  return {
    status: 500,
    body: {
      success: false,
      message: defaultMessage,
      error: getSafeErrorMessage(error, safeCode),
    },
  };
};

/**
 * POST /api/products
 * Admin only: Create a new product
 */
export const createProduct = async (req, res) => {
  try {
    const data = pickAllowedFields(req.body, PRODUCT_WRITABLE_FIELDS);

    if (data.badge === undefined || data.badge === null) {
      data.badge = 'NEW';
    }

    const priceCheck = parseOptionalNonNegativePrice(data.price, 'Product price');
    if (!String(data.title || '').trim() || priceCheck.empty || !priceCheck.valid) {
      return res.status(400).json({
        success: false,
        message: 'Product title and a valid price (0 or higher) are required.',
      });
    }

    const compareCheck = parseOptionalNonNegativePrice(data.comparePrice, 'Compare price');
    if (!compareCheck.valid) {
      return res.status(400).json({
        success: false,
        message: compareCheck.message,
      });
    }

    data.title = String(data.title).toUpperCase().trim();

    // Auto-generate and normalize handle slug cleanly
    data.handle = normalizeProductHandleSlug(data.handle, data.title);
    if (!data.handle) {
      return res.status(400).json({
        success: false,
        message: 'Product URL handle must contain at least one letter or number.',
      });
    }

    // Ensure handle uniqueness
    const existing = await Product.findOne({ handle: data.handle }).select('_id').lean();
    if (existing) {
      data.handle = `${data.handle}-${Date.now().toString().slice(-4)}`;
    }

    // Formatting prices safely
    const numPrice = priceCheck.value;
    const numCompare = !compareCheck.empty && compareCheck.value > 0 ? compareCheck.value : null;
    data.price = numPrice;
    data.comparePrice = numCompare;
    data.salePrice = `Rs. ${numPrice.toLocaleString('en-IN')}.00`;
    if (numCompare) {
      data.regularPrice = `Rs. ${numCompare.toLocaleString('en-IN')}.00`;
    } else {
      data.regularPrice = '';
    }

    const hasExplicitMediaInput =
      data.images !== undefined ||
      data.thumbnail !== undefined ||
      data.productGif !== undefined ||
      data.productMediaUrl !== undefined ||
      data.productMedia !== undefined;

    const rawPrimaryGif =
      data.productGif !== undefined
        ? data.productGif
        : data.productMediaUrl !== undefined
        ? data.productMediaUrl
        : undefined;
    delete data.productMediaUrl;

    const isColorCreate =
      data.inventoryMode === 'color_size' ||
      data.hasColorVariants === true ||
      (Array.isArray(data.colorVariants) && data.colorVariants.length > 0 && data.inventoryMode !== 'size' && data.inventoryMode !== 'legacy');

    if (hasExplicitMediaInput && !isColorCreate) {
      const classified = normalizeProductMediaClassification({
        images: data.images,
        thumbnail: data.thumbnail,
        productGif: rawPrimaryGif,
        productMediaType: data.productMediaType,
        productMedia: data.productMedia,
      });

      if (classified.images.length === 0) {
        return res.status(400).json({
          success: false,
          message:
            'At least one valid image (JPG, JPEG, PNG, or WEBP) is required for the main product thumbnail.',
        });
      }

      data.images = classified.images;
      data.thumbnail = classified.thumbnail;
      data.productGif = classified.productGif;
      data.productMediaType = classified.productMediaType;
      data.productMedia = classified.productMedia;
    } else if (isColorCreate) {
      data.productGif = rawPrimaryGif || '';
      data.productMediaType = '';
      data.productMedia = Array.isArray(data.productMedia) ? data.productMedia : [];
    }

    if (data.category === 'VEYN-OBJECTS') {
      data.isObject = true;
    }

    data.optionalAccessories = normalizeOptionalAccessories(data.optionalAccessories, {
      isShades: isShadesProduct(data),
    });

    const inventoryCheck = resolveProductInventoryUpdates(data, null);
    if (inventoryCheck.error) {
      return res.status(400).json({
        success: false,
        message: inventoryCheck.error,
      });
    }
    Object.assign(data, inventoryCheck.updates);

    if (data.sizeChartImage) {
      data.sizeChartImage = String(data.sizeChartImage).trim();
    }

    const incomingMediaUrl = data.productGif || undefined;
    if (incomingMediaUrl !== undefined) {
      const mediaCheck = await validateProductMediaForSave(incomingMediaUrl, { allowMp4: true });
      if (!mediaCheck.valid) {
        return res.status(400).json({
          success: false,
          message:
            mediaCheck.message ||
            'Invalid Product Media format. Only valid GIF (.gif) or MP4 (.mp4) files/URLs are allowed.',
        });
      }
      data.productGif = mediaCheck.url;
      data.productMediaType = mediaCheck.url
        ? mediaCheck.mediaType || (data.productMediaType === 'mp4' ? 'mp4' : 'gif')
        : '';
    } else {
      data.productGif = '';
      data.productMediaType = '';
    }

    if (data.productMedia !== undefined) {
      const extraMediaCheck = await validateExtraProductMediaList(data.productMedia, data.productGif);
      if (!extraMediaCheck.valid) {
        return res.status(400).json({
          success: false,
          message: extraMediaCheck.message,
        });
      }
      data.productMedia = extraMediaCheck.items;
    } else {
      data.productMedia = [];
    }

    if (Array.isArray(data.details)) {
      data.details = sanitizeProductDetails(data.details);
    } else {
      data.details = [];
    }
    data.shipping = sanitizeProductShipping(data.shipping, data);
    data.selectStory = sanitizeProductSelectStory(data.selectStory, data);

    const scheduleCheck = resolveProductScheduling(data, null);
    if (scheduleCheck.error) {
      return res.status(400).json({
        success: false,
        message: scheduleCheck.error,
      });
    }
    Object.assign(data, scheduleCheck.updates);

    const product = await Product.create(data);
    invalidateProductRelatedCaches();

    return res.status(201).json({
      success: true,
      message: 'Product created successfully.',
      data: product,
    });
  } catch (error) {
    console.error('[Product Controller] Error creating product:', error);
    const mapped = mapProductPersistenceError(error, 'Failed to create product.', 'PRODUCT_CREATE_ERROR');
    return res.status(mapped.status).json(mapped.body);
  }
};

/**
 * PUT /api/products/:id
 * Admin only: Update an existing product
 */
export const updateProduct = async (req, res) => {
  try {
    const { id } = req.params;
    const updates = pickAllowedFields(req.body, PRODUCT_WRITABLE_FIELDS);

    if (updates.title !== undefined) {
      const cleanedTitle = String(updates.title ?? '').toUpperCase().trim();
      if (!cleanedTitle) {
        return res.status(400).json({
          success: false,
          message: 'Product title is required.',
        });
      }
      updates.title = cleanedTitle;
    }

    if (updates.price !== undefined) {
      const priceCheck = parseOptionalNonNegativePrice(updates.price, 'Product price');
      if (priceCheck.empty || !priceCheck.valid) {
        return res.status(400).json({
          success: false,
          message: priceCheck.message || 'Product price must be 0 or higher.',
        });
      }
      updates.price = priceCheck.value;
      updates.salePrice = `Rs. ${updates.price.toLocaleString('en-IN')}.00`;
    }

    if (updates.comparePrice !== undefined) {
      const compareCheck = parseOptionalNonNegativePrice(updates.comparePrice, 'Compare price');
      if (!compareCheck.valid) {
        return res.status(400).json({
          success: false,
          message: compareCheck.message,
        });
      }
      if (compareCheck.empty || compareCheck.value === 0) {
        updates.comparePrice = null;
        updates.regularPrice = '';
      } else {
        updates.comparePrice = compareCheck.value;
        updates.regularPrice = `Rs. ${updates.comparePrice.toLocaleString('en-IN')}.00`;
      }
    }

    if (updates.category === 'VEYN-OBJECTS') {
      updates.isObject = true;
    } else if (updates.category === 'VEYN-SELECTS') {
      updates.isObject = false;
    }

    if (updates.sizeChartImage !== undefined) {
      updates.sizeChartImage =
        updates.sizeChartImage === null ? '' : String(updates.sizeChartImage).trim();
    }

    const existingBeforeUpdate = mongoose.Types.ObjectId.isValid(id)
      ? await Product.findById(id).lean()
      : await Product.findOne({
          $or: [
            { handle: String(id).toLowerCase().trim() },
            { id: String(id).trim() },
          ],
        }).lean();

    if (!existingBeforeUpdate) {
      return res.status(404).json({
        success: false,
        message: 'Product not found.',
      });
    }

    if (updates.handle !== undefined) {
      const normalizedHandle = normalizeProductHandleSlug(
        updates.handle,
        updates.title ?? existingBeforeUpdate.title
      );
      if (!normalizedHandle) {
        return res.status(400).json({
          success: false,
          message: 'Product URL handle must contain at least one letter or number.',
        });
      }
      const conflictingProduct = await Product.findOne({
        handle: normalizedHandle,
        _id: { $ne: existingBeforeUpdate._id },
      })
        .select('_id')
        .lean();
      if (conflictingProduct) {
        return res.status(409).json({
          success: false,
          message: `Another product already uses URL handle "${normalizedHandle}". Please choose a different handle.`,
        });
      }
      updates.handle = normalizedHandle;
    }

    const previousStaticImages = Array.isArray(existingBeforeUpdate.images)
      ? existingBeforeUpdate.images.filter((img) => typeof img === 'string' && img.trim())
      : [];
    const hasExplicitImageUpdates =
      updates.images !== undefined || updates.thumbnail !== undefined;

    const isColorUpdate =
      updates.inventoryMode === 'color_size' ||
      updates.hasColorVariants === true ||
      (Array.isArray(updates.colorVariants) &&
        updates.colorVariants.length > 0 &&
        updates.inventoryMode !== 'size' &&
        updates.inventoryMode !== 'legacy') ||
      (existingBeforeUpdate.inventoryMode === 'color_size' && updates.inventoryMode === undefined);

    if (hasExplicitImageUpdates && !isColorUpdate) {
      const classified = normalizeProductMediaClassification({
        images: updates.images !== undefined ? updates.images : previousStaticImages,
        thumbnail: updates.thumbnail !== undefined ? updates.thumbnail : '',
        productGif:
          updates.productGif !== undefined
            ? updates.productGif
            : updates.productMediaUrl !== undefined
            ? updates.productMediaUrl
            : existingBeforeUpdate.productGif || '',
        productMediaType:
          updates.productMediaType !== undefined
            ? updates.productMediaType
            : existingBeforeUpdate.productMediaType || '',
        productMedia:
          updates.productMedia !== undefined
            ? updates.productMedia
            : existingBeforeUpdate.productMedia || [],
      });

      if (classified.images.length === 0) {
        return res.status(400).json({
          success: false,
          message:
            'At least one valid image (JPG, JPEG, PNG, or WEBP) is required for the main product thumbnail.',
        });
      }

      updates.images = classified.images;
      updates.thumbnail = classified.thumbnail;
      updates.productGif = classified.productGif;
      updates.productMediaType = classified.productMediaType;
      updates.productMedia = classified.productMedia;
    }

    const previousColorAssets = collectColorMediaAssets(existingBeforeUpdate.colorVariants);

    const effectiveCategoryCheck = {
      ...existingBeforeUpdate,
      ...updates,
    };
    const effectiveIsShades = isShadesProduct(effectiveCategoryCheck);
    if (updates.optionalAccessories !== undefined) {
      updates.optionalAccessories = normalizeOptionalAccessories(updates.optionalAccessories, {
        isShades: effectiveIsShades,
      });
    } else if (!effectiveIsShades) {
      updates.optionalAccessories = normalizeOptionalAccessories({}, { isShades: false });
    }

    delete updates.reservedStock;
    delete updates.availableStock;
    const confirmColorConversion = Boolean(updates.confirmColorConversion);
    delete updates.confirmColorConversion;
    const inventoryUpdateCheck = resolveProductInventoryUpdates(
      { ...updates, confirmColorConversion },
      existingBeforeUpdate
    );
    if (inventoryUpdateCheck.error) {
      return res.status(400).json({
        success: false,
        message: inventoryUpdateCheck.error,
      });
    }
    Object.assign(updates, inventoryUpdateCheck.updates);

    const incomingUpdateMedia =
      updates.productGif !== undefined
        ? updates.productGif
        : updates.productMediaUrl !== undefined
        ? updates.productMediaUrl
        : undefined;
    delete updates.productMediaUrl;

    let previousGifUrl = '';
    let previousMediaType = '';
    if (incomingUpdateMedia !== undefined) {
      const mediaCheck = await validateProductMediaForSave(incomingUpdateMedia, { allowMp4: true });
      if (!mediaCheck.valid) {
        return res.status(400).json({
          success: false,
          message:
            mediaCheck.message ||
            'Invalid Product Media format. Only valid GIF (.gif) or MP4 (.mp4) files/URLs are allowed.',
        });
      }
      updates.productGif = mediaCheck.url;
      updates.productMediaType = mediaCheck.url
        ? mediaCheck.mediaType || (updates.productMediaType === 'mp4' ? 'mp4' : 'gif')
        : '';
      previousGifUrl = existingBeforeUpdate.productGif || '';
      previousMediaType = existingBeforeUpdate.productMediaType || '';
    } else if (existingBeforeUpdate.productGif) {
      // Preserve existing media & type on unrelated partial updates
      delete updates.productMediaType;
    }

    const incomingUpdateExtraMedia = updates.productMedia !== undefined ? updates.productMedia : undefined;
    const previousExtraMedia = Array.isArray(existingBeforeUpdate.productMedia)
      ? existingBeforeUpdate.productMedia
      : [];
    const targetPrimaryMedia =
      incomingUpdateMedia !== undefined ? updates.productGif : existingBeforeUpdate.productGif || '';
    if (incomingUpdateExtraMedia !== undefined) {
      const extraMediaCheck = await validateExtraProductMediaList(incomingUpdateExtraMedia, targetPrimaryMedia);
      if (!extraMediaCheck.valid) {
        return res.status(400).json({
          success: false,
          message: extraMediaCheck.message,
        });
      }
      updates.productMedia = extraMediaCheck.items;
    }

    const scheduleCheck = resolveProductScheduling(updates, existingBeforeUpdate);
    if (scheduleCheck.error) {
      return res.status(400).json({
        success: false,
        message: scheduleCheck.error,
      });
    }
    Object.assign(updates, scheduleCheck.updates);
    delete updates.scheduledDate;
    delete updates.scheduledTime;

    if (Array.isArray(updates.details)) {
      updates.details = sanitizeProductDetails(updates.details);
    }

    const targetProductForStory = {
      isObject:
        updates.isObject !== undefined
          ? Boolean(updates.isObject)
          : updates.category
          ? updates.category === 'VEYN-OBJECTS'
          : existingBeforeUpdate.isObject,
      category: updates.category || existingBeforeUpdate.category,
    };
    if (updates.selectStory !== undefined) {
      updates.selectStory = sanitizeProductSelectStory(updates.selectStory, targetProductForStory);
    } else if (
      (targetProductForStory.isObject || targetProductForStory.category === 'VEYN-OBJECTS') &&
      existingBeforeUpdate.selectStory === DEFAULT_SELECT_STORY
    ) {
      updates.selectStory = DEFAULT_OBJECTS_STORY;
    }

    if (
      updates.shipping !== undefined ||
      updates.category !== undefined ||
      updates.isObject !== undefined
    ) {
      const mergedProductCtx = {
        ...existingBeforeUpdate,
        ...updates,
        isObject: targetProductForStory.isObject,
        category: targetProductForStory.category,
      };
      updates.shipping = sanitizeProductShipping(
        updates.shipping !== undefined ? updates.shipping : existingBeforeUpdate.shipping,
        mergedProductCtx
      );
    }

    const product = await Product.findByIdAndUpdate(existingBeforeUpdate._id, updates, {
      new: true,
      runValidators: true,
    });

    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found.',
      });
    }

    if ((hasExplicitImageUpdates || updates.colorVariants !== undefined) && (previousStaticImages.length > 0 || previousColorAssets.length > 0)) {
      const retainedStaticSet = new Set([
        ...(Array.isArray(product.images) ? product.images : []),
        ...collectColorMediaAssets(product.colorVariants).map((a) => a.url),
      ]);
      for (const prevImgUrl of previousStaticImages) {
        if (prevImgUrl && !retainedStaticSet.has(prevImgUrl)) {
          await cleanupOrphanedGifAsset(prevImgUrl, product._id, '');
        }
      }
      for (const prevColorAsset of previousColorAssets) {
        if (prevColorAsset?.url && !retainedStaticSet.has(prevColorAsset.url)) {
          await cleanupOrphanedGifAsset(prevColorAsset.url, product._id, prevColorAsset.mediaType);
        }
      }
    }
    if (incomingUpdateMedia !== undefined && previousGifUrl && previousGifUrl !== product.productGif) {
      await cleanupOrphanedGifAsset(previousGifUrl, product._id, previousMediaType);
    }
    if (incomingUpdateExtraMedia !== undefined && previousExtraMedia.length > 0) {
      const retainedUrls = new Set([
        ...(product.productGif ? [product.productGif] : []),
        ...(Array.isArray(product.productMedia) ? product.productMedia.map((m) => m?.url).filter(Boolean) : []),
      ]);
      for (const prevItem of previousExtraMedia) {
        if (prevItem?.url && !retainedUrls.has(prevItem.url)) {
          await cleanupOrphanedGifAsset(prevItem.url, product._id, prevItem.mediaType || '');
        }
      }
    }

    invalidateProductRelatedCaches();
    return res.status(200).json({
      success: true,
      message: 'Product updated successfully.',
      data: product,
    });
  } catch (error) {
    console.error('[Product Controller] Error updating product:', error);
    const mapped = mapProductPersistenceError(error, 'Failed to update product.', 'PRODUCT_UPDATE_ERROR');
    return res.status(mapped.status).json(mapped.body);
  }
};

/**
 * DELETE /api/products/:id
 * Admin only: Delete product by ID
 */
export const deleteProduct = async (req, res) => {
  try {
    const { id } = req.params;
    let product = null;

    if (mongoose.Types.ObjectId.isValid(id)) {
      product = await Product.findByIdAndDelete(id);
    }

    if (!product) {
      product = await Product.findOneAndDelete({
        $or: [
          { handle: String(id).toLowerCase().trim() },
          { id: String(id).trim() },
          { slug: String(id).toLowerCase().trim() },
        ],
      });
    }

    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found.',
      });
    }

    if (product.productGif) {
      await cleanupOrphanedGifAsset(product.productGif, product._id, product.productMediaType);
    }
    if (Array.isArray(product.productMedia) && product.productMedia.length > 0) {
      for (const extraItem of product.productMedia) {
        if (extraItem?.url) {
          await cleanupOrphanedGifAsset(extraItem.url, product._id, extraItem.mediaType || '');
        }
      }
    }
    for (const colorAsset of collectColorMediaAssets(product.colorVariants)) {
      await cleanupOrphanedGifAsset(colorAsset.url, product._id, colorAsset.mediaType);
    }

    invalidateProductRelatedCaches();
    return res.status(200).json({
      success: true,
      message: `Product "${product.title}" deleted successfully.`,
      deletedId: product._id || id,
    });
  } catch (error) {
    console.error('[Product Controller] Error deleting product:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete product.',
      error: error.message,
    });
  }
};

/**
 * POST /api/products/seed
 * Seed initial catalog data into MongoDB if collection is empty
 */
export const seedProducts = async (req, res) => {
  try {
    const count = await Product.countDocuments();
    if (count > 0 && req.query.force !== 'true') {
      return res.status(200).json({
        success: true,
        message: `Database already has ${count} products. Pass ?force=true to overwrite.`,
        count,
      });
    }

    if (req.query.force === 'true') {
      await Product.deleteMany({});
    }

    // Default Seed Products
    const DEFAULT_PRODUCTS = [
      // Denim Fits (VEYN-SELECTS)
      {
        title: 'VEXO BLUE BAGGY',
        handle: 'vexo-blue-baggy',
        category: 'VEYN-SELECTS',
        subCategory: 'BAGGY',
        fit: 'baggy',
        swipeCategory: 'baggy',
        price: 1499,
        comparePrice: 1700,
        badge: 'NEW',
        images: [
          'https://blurgvillage.com/cdn/shop/files/WEBP_File_6930.webp?v=1795179025&width=800',
          'https://blurgvillage.com/cdn/shop/files/WEBP_File_6933.webp?v=1795179029&width=800',
          'https://blurgvillage.com/cdn/shop/files/WEBP_File_6931.webp?v=1795179025&width=800',
        ],
        availableSizes: ['28', '30', '32', '34', '36'],
        description: 'Heavyweight rigid denim with relaxed stacking and authentic wash.',
        featured: true,
        newArrival: true,
        sortOrder: 1,
      },
      {
        title: 'TINTED BLUE WIDE',
        handle: 'tinted-blue-wide',
        category: 'VEYN-SELECTS',
        subCategory: 'WIDE',
        fit: 'wide',
        swipeCategory: 'wide',
        price: 1499,
        comparePrice: 1700,
        badge: 'SALE',
        images: [
          'https://blurgvillage.com/cdn/shop/files/WEBP_File_6875.webp?v=1795178652&width=800',
          'https://blurgvillage.com/cdn/shop/files/WEBP_File_6877.webp?v=1795178657&width=800',
        ],
        availableSizes: ['28', '30', '32', '34'],
        description: 'Vintage tinted wash with ultra-wide leg silhouette.',
        featured: true,
        sortOrder: 2,
      },
      {
        title: 'NID BLUE WIDE',
        handle: 'nid-blue-wide',
        category: 'VEYN-SELECTS',
        subCategory: 'WIDE',
        fit: 'wide',
        swipeCategory: 'wide',
        price: 1499,
        comparePrice: 1700,
        badge: 'MUST HAVE',
        images: [
          'https://blurgvillage.com/cdn/shop/files/WEBP_File_6820.webp?v=1795178401&width=800',
          'https://blurgvillage.com/cdn/shop/files/WEBP_File_6822.webp?v=1795178408&width=800',
        ],
        availableSizes: ['28', '30', '32', '34'],
        description: 'Light wash relaxed wide leg cut tailored for effortless drape.',
        featured: true,
        sortOrder: 3,
      },
      {
        title: 'COAL BLUE BAGGY',
        handle: 'coal-blue-baggy',
        category: 'VEYN-SELECTS',
        subCategory: 'BAGGY',
        fit: 'baggy',
        swipeCategory: 'baggy',
        price: 1499,
        comparePrice: 1700,
        badge: 'SALE',
        images: [
          'https://blurgvillage.com/cdn/shop/files/WEBP_File_6900.webp?v=1795178822&width=800',
          'https://blurgvillage.com/cdn/shop/files/WEBP_File_6902.webp?v=1795178828&width=800',
        ],
        availableSizes: ['28', '30', '32', '34', '36'],
        description: 'Deep indigo coal wash denim with rugged pocket finishing.',
        featured: true,
        sortOrder: 4,
      },
      {
        title: 'ARTIC BLUE WIDE',
        handle: 'artic-blue-wide',
        category: 'VEYN-SELECTS',
        subCategory: 'WIDE',
        fit: 'wide',
        swipeCategory: 'wide',
        price: 1199,
        comparePrice: 1599,
        badge: 'SALE',
        images: [
          'https://veyncult.com/cdn/shop/files/Photoroom_20261114_161026_7cdcaaa2-a323-4305-befb-1dfb2be657aa.jpg?v=1794653177&width=832',
          'https://veyncult.com/cdn/shop/files/Photoroom_20261114_161205.jpg?v=1794652964&width=832',
        ],
        availableSizes: ['28', '30', '32', '34', '36'],
        description: 'Frosty arctic wash wide denim engineered for daily wear.',
        newArrival: true,
        sortOrder: 5,
      },
      {
        title: 'SMOKE ASH SEMI BOOTCUT',
        handle: 'smoke-ash-semi-bootcut',
        category: 'VEYN-SELECTS',
        subCategory: 'BOOTCUT',
        fit: 'bootcut',
        swipeCategory: 'bootcut',
        price: 1299,
        comparePrice: 1799,
        badge: 'SALE',
        images: [
          'https://veyncult.com/cdn/shop/files/Photoroom_20261120_185006.jpg?v=1795182656&width=1000',
          'https://veyncult.com/cdn/shop/files/Photoroom_20261120_185049.jpg?v=1795182684&width=1000',
        ],
        availableSizes: ['28', '30', '32', '34'],
        description: 'Smoke ash subtle flare silhouette.',
        sortOrder: 6,
      },
      // Objects (VEYN-OBJECTS)
      {
        title: 'TACTICAL CROSSBODY CARGO BAG',
        handle: 'tactical-crossbody-cargo-bag',
        category: 'VEYN-OBJECTS',
        subCategory: 'BAGS',
        swipeCategory: 'bags',
        isObject: true,
        price: 1499,
        comparePrice: 2199,
        badge: 'NEW',
        images: [
          '/images/hero/ObjectHero01.png',
          '/images/hero/hero-card-3.jpg',
        ],
        availableSizes: ['ONE SIZE'],
        description: '1000D Ballistic tactical canvas with quick-release metal cobra buckle.',
        featured: true,
        sortOrder: 10,
      },
      {
        title: 'HEAVY LINK INDUSTRIAL CHAIN',
        handle: 'heavy-link-industrial-chain',
        category: 'VEYN-OBJECTS',
        subCategory: 'CHAINS',
        swipeCategory: 'chains',
        isObject: true,
        price: 1199,
        comparePrice: 1799,
        badge: 'BESTSELLER',
        images: [
          '/images/hero/ObjectHero02.png',
          '/images/hero/hero-card-3.jpg',
        ],
        availableSizes: ['55 CM', '65 CM'],
        description: '316L Surgical stainless steel curb link chain with custom laser engraving.',
        featured: true,
        sortOrder: 11,
      },
      {
        title: 'DISTRESSED BRUTALIST METAL CAP',
        handle: 'distressed-brutalist-metal-cap',
        category: 'VEYN-OBJECTS',
        subCategory: 'CAPS',
        swipeCategory: 'headwear',
        isObject: true,
        price: 999,
        comparePrice: 1499,
        badge: 'HOT',
        images: [
          '/images/hero/hero-card-3.jpg',
        ],
        availableSizes: ['ADJUSTABLE'],
        description: 'Heavyweight vintage washed cotton twill with distressed brass hardware.',
        featured: true,
        sortOrder: 12,
      },
    ];

    const inserted = await Product.insertMany(DEFAULT_PRODUCTS);
    invalidateProductRelatedCaches();

    return res.status(201).json({
      success: true,
      message: `Successfully seeded ${inserted.length} initial products.`,
      count: inserted.length,
      data: inserted,
    });
  } catch (error) {
    console.error('[Product Controller] Error seeding products:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to seed products.',
      error: error.message,
    });
  }
};

export default {
  getProducts,
  getProductByHandleOrId,
  createProduct,
  updateProduct,
  deleteProduct,
  seedProducts,
};
