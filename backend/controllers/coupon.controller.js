import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import Coupon, {
  evaluateCouponAgainstVerifiedItems,
  extractSubcategorySlug,
  toCategorySlug,
} from '../models/coupon.model.js';
import Product, {
  isProductPubliclyVisible,
  publishDueScheduledProducts,
} from '../models/product.model.js';
import Subcategory from '../models/subcategory.model.js';
import SiteContent from '../models/content.model.js';
import LaunchSale from '../models/launchSale.model.js';
import { resolveSelectedAccessoriesForProduct } from '../utils/shadesAccessories.js';
import {
  getCachedResponse,
  setCachedResponse,
  invalidateCouponCaches,
} from '../utils/responseCache.js';

// Serialize floating-offer single-selection writes in-process to eliminate race conditions
let floatingOfferLockQueue = Promise.resolve();
const withFloatingOfferLock = async (fn) => {
  const nextRun = floatingOfferLockQueue.then(fn, fn);
  floatingOfferLockQueue = nextRun.catch(() => {});
  return nextRun;
};

const isFloatingOfferIndexConflict = (err) =>
  err &&
  err.code === 11000 &&
  (err.keyPattern?.showAsFloatingOffer ||
    String(err.message || '').includes('showAsFloatingOffer'));

const VALID_CUSTOM_TEMPLATE_IDS = new Set([
  '',
  'onam',
  'christmas',
  'eid',
  'new_year',
  'welcome',
  'premium_sale',
  'luxury_gift',
  'custom',
]);

const VALID_FONT_STYLES = new Set([
  '',
  'editorial-serif',
  'modern-sans',
  'bold-display',
  'minimal-classic',
]);

const VALID_LAYOUT_STYLES = new Set([
  '',
  'hero-badge',
  'ticket-ribbon',
  'minimal-split',
]);

const EMPTY_CUSTOM_OFFER_DESIGN = Object.freeze({
  templateId: '',
  bgColor: '',
  accentColor: '',
  textColor: '',
  fontStyle: '',
  layoutStyle: '',
  promoImage: '',
});

const sanitizeHexColorToken = (raw) => {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (/^#[0-9a-fA-F]{6}$/.test(val)) return val.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(val)) {
    const r = val[1];
    const g = val[2];
    const b = val[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return null;
};

const sanitizePromoImageUrl = (raw) => {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (val.length > 1000) return null;
  // Block HTML/CSS/script characters and dangerous URI schemes
  if (/[<>"'`]/.test(val) || /^(javascript|data|vbscript):/i.test(val)) {
    return null;
  }
  if (/^https?:\/\//i.test(val)) return val;
  if (/^\/(images|uploads)\//i.test(val)) return val;
  return null;
};

const sanitizeCustomOfferDesign = (rawDesign, fallbackTemplate = '') => {
  const src = rawDesign && typeof rawDesign === 'object' ? rawDesign : {};
  const rawTemplateId = String(src.templateId ?? fallbackTemplate ?? '').trim().slice(0, 40);
  // Map legacy aliases gracefully if encountered while validating modern template IDs
  const templateId = VALID_CUSTOM_TEMPLATE_IDS.has(rawTemplateId)
    ? rawTemplateId
    : rawTemplateId === 'festive'
      ? 'luxury_gift'
      : '';

  const bgColor = sanitizeHexColorToken(src.bgColor);
  if (bgColor === null) return { error: 'Invalid Background Color format. Use a hex color like #0B3B24.' };
  const accentColor = sanitizeHexColorToken(src.accentColor);
  if (accentColor === null) return { error: 'Invalid Accent Color format. Use a hex color like #D4AF37.' };
  const textColor = sanitizeHexColorToken(src.textColor);
  if (textColor === null) return { error: 'Invalid Text Color format. Use a hex color like #FFFFFF.' };

  const fontStyle = String(src.fontStyle || '').trim();
  if (!VALID_FONT_STYLES.has(fontStyle)) {
    return { error: 'Invalid promotional font style preset.' };
  }

  const layoutStyle = String(src.layoutStyle || '').trim();
  if (!VALID_LAYOUT_STYLES.has(layoutStyle)) {
    return { error: 'Invalid promotional layout style preset.' };
  }

  const promoImage = sanitizePromoImageUrl(src.promoImage);
  if (promoImage === null) {
    return { error: 'Promotional image URL must be a valid HTTP(S) or /images/ or /uploads/ image path.' };
  }

  return {
    design: {
      templateId,
      bgColor,
      accentColor,
      textColor,
      fontStyle,
      layoutStyle,
      promoImage,
    },
  };
};

/**
 * Atomically clears any previous showAsFloatingOffer=true document before persisting
 * the newly selected coupon. Uses a MongoDB transaction when supported, falling back
 * gracefully to serialized updateMany + partial-unique-index retry on standalone/mocked DBs.
 */
const saveCouponWithSingleFloatingOffer = async ({
  createData = null,
  existingDoc = null,
  updateData = null,
}) => {
  const wantsFloating = createData
    ? Boolean(createData.showAsFloatingOffer)
    : Boolean(updateData?.showAsFloatingOffer);

  // If not turning ON floating offer, simply persist target without touching other coupons
  if (!wantsFloating) {
    if (createData) {
      return await Coupon.create(createData);
    }
    Object.assign(existingDoc, updateData);
    return await existingDoc.save();
  }

  const excludeFilter = existingDoc ? { _id: { $ne: existingDoc._id } } : {};

  // Attempt atomic Mongoose transaction when running on a replica-set MongoDB deployment
  let session = null;
  try {
    if (mongoose.connection?.db && typeof mongoose.startSession === 'function') {
      session = await mongoose.startSession();
      session.startTransaction();
      await Coupon.updateMany(
        { ...excludeFilter, showAsFloatingOffer: true },
        { $set: { showAsFloatingOffer: false } },
        { session }
      );
      let saved;
      if (createData) {
        const created = await Coupon.create([createData], { session });
        saved = created[0];
      } else {
        Object.assign(existingDoc, updateData);
        saved = await existingDoc.save({ session });
      }
      await session.commitTransaction();
      return saved;
    }
  } catch (txErr) {
    if (session) {
      try {
        await session.abortTransaction();
      } catch (e) {}
    }
    const msg = String(txErr?.message || '');
    const isTxUnsupported =
      txErr?.code === 20 ||
      msg.includes('Transaction') ||
      msg.includes('replica set') ||
      msg.includes('mongos');
    if (!isTxUnsupported && !isFloatingOfferIndexConflict(txErr)) {
      throw txErr;
    }
  } finally {
    if (session) {
      try {
        await session.endSession();
      } catch (e) {}
    }
  }

  // Serialized fallback for standalone MongoDB / mocked unit tests (backed by partial unique index)
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await Coupon.updateMany(
      { ...excludeFilter, showAsFloatingOffer: true },
      { $set: { showAsFloatingOffer: false } }
    );
    try {
      if (createData) {
        return await Coupon.create(createData);
      }
      Object.assign(existingDoc, updateData);
      return await existingDoc.save();
    } catch (err) {
      if (attempt === 0 && isFloatingOfferIndexConflict(err)) {
        continue;
      }
      throw err;
    }
  }
};

/**
 * Compute live status for Admin table display (active, paused, scheduled, expired)
 */
const computeLiveStatus = (coupon, now = new Date()) => {
  if (coupon.status === 'paused') return 'paused';
  if (coupon.startDate && now < new Date(coupon.startDate)) return 'scheduled';
  if (coupon.expiryDate && now > new Date(coupon.expiryDate)) return 'expired';
  return 'active';
};

/**
 * Lookup live Subcategory record by targetCategoryId / targetMainCategory / slug
 * Returns undefined if category system unavailable; null if specifically deleted.
 */
const findLiveSubcategoryForCoupon = async (coupon) => {
  if (!coupon || coupon.couponType !== 'category') return undefined;

  const targetId = String(coupon.targetCategoryId || '').trim();
  const targetMain = String(coupon.targetMainCategory || '').trim();
  const targetSlug = toCategorySlug(coupon.targetCategorySlug || coupon.targetCategoryName || '');

  // Check primary Subcategory collection
  const allSubs = await Subcategory.find({}).lean();
  if (Array.isArray(allSubs) && allSubs.length > 0) {
    const matchById = allSubs.find((s) => {
      if (targetId && (String(s._id || '') === targetId || String(s.id || '') === targetId)) {
        return !targetMain || (s.mainCategory || 'VEYN-SELECTS') === targetMain;
      }
      return false;
    });
    if (matchById) return matchById;

    const matchBySlug = allSubs.find((s) => {
      const sameMain = !targetMain || (s.mainCategory || 'VEYN-SELECTS') === targetMain;
      return sameMain && extractSubcategorySlug(s) === targetSlug;
    });
    if (matchBySlug) return matchBySlug;

    return null; // Category was deleted from DB
  }

  // Fallback to SiteContent subcategories array if Subcategory collection is empty
  const content = await SiteContent.findOne({ key: 'main_site_content' }).lean();
  const contentSubs = Array.isArray(content?.subcategories) ? content.subcategories : [];
  if (contentSubs.length > 0) {
    const match =
      contentSubs.find((s) => {
        const sameMain = !targetMain || (s.mainCategory || 'VEYN-SELECTS') === targetMain;
        if (!sameMain) return false;
        return (
          (targetId && (String(s._id || '') === targetId || String(s.id || '') === targetId)) ||
          (targetSlug && extractSubcategorySlug(s) === targetSlug)
        );
      }) || null;
    return match;
  }

  return undefined;
};

/**
 * Resolves cart items authoritatively against Product & LaunchSale collections in MongoDB.
 * Never trusts client-submitted prices, categories, or handles.
 */
export const resolveCartItemsFromDB = async (rawItems = []) => {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return [];

  const now = new Date();
  await publishDueScheduledProducts(now);

  // Batch fetch all distinct products referenced in the cart in a single DB query
  const objectIds = [];
  const handles = [];
  for (const item of rawItems) {
    const rawId = String(item?.productId || item?._id || '').trim();
    const rawHandle = String(item?.handle || item?.productHandle || '').trim().toLowerCase();
    if (rawId && mongoose.Types.ObjectId.isValid(rawId)) objectIds.push(rawId);
    if (rawHandle) handles.push(rawHandle);
    else if (rawId && !mongoose.Types.ObjectId.isValid(rawId)) handles.push(rawId.toLowerCase());
  }

  const orConditions = [];
  if (objectIds.length > 0) orConditions.push({ _id: { $in: objectIds } });
  if (handles.length > 0) orConditions.push({ handle: { $in: handles } });
  if (orConditions.length === 0) return [];

  const dbProducts = await Product.find({
    $or: orConditions,
    isDeleted: { $ne: true },
    isActive: { $ne: false },
  }).lean();

  const productById = new Map();
  const productByHandle = new Map();
  const visibleProductIds = [];
  for (const p of dbProducts) {
    if (!isProductPubliclyVisible(p, now)) continue;
    productById.set(String(p._id), p);
    if (p.handle) productByHandle.set(String(p.handle).toLowerCase(), p);
    visibleProductIds.push(p._id);
  }

  // Batch fetch active LaunchSales for all resolved products in 1 query
  const activeSaleByProductId = new Map();
  if (visibleProductIds.length > 0) {
    try {
      const activeSales = await LaunchSale.find({
        productId: { $in: visibleProductIds },
        status: { $nin: ['paused', 'expired'] },
        startDateTime: { $lte: now },
        endDateTime: { $gt: now },
      }).lean();
      for (const s of activeSales) {
        if (!activeSaleByProductId.has(String(s.productId))) {
          activeSaleByProductId.set(String(s.productId), s);
        }
      }
    } catch (e) {}
  }

  const resolved = [];
  for (const item of rawItems) {
    const qty = Math.max(1, parseInt(item?.quantity, 10) || 1);
    const rawId = String(item?.productId || item?._id || '').trim();
    const rawHandle = String(item?.handle || item?.productHandle || '').trim().toLowerCase();
    const product =
      (rawId && productById.get(rawId)) ||
      (rawHandle && productByHandle.get(rawHandle)) ||
      (rawId && productByHandle.get(rawId.toLowerCase())) ||
      null;

    if (!product) continue;

    let unitPrice = Number(product.price) || 0;
    const activeSale = activeSaleByProductId.get(String(product._id));
    if (activeSale && Number(activeSale.discountPercentage) > 0) {
      unitPrice = Math.round(unitPrice * (1 - Number(activeSale.discountPercentage) / 100));
    }

    const accessoryResult = resolveSelectedAccessoriesForProduct(
      product,
      item?.selectedAccessories || item?.accessories || [],
      { strict: false, maxQuantity: qty }
    );
    const verifiedItemTotal = Math.max(0, unitPrice) * qty + (accessoryResult.accessoriesTotal || 0);
    const verifiedUnitPrice = qty > 0 ? Math.round(verifiedItemTotal / qty) : Math.max(0, unitPrice);

    resolved.push({
      product,
      quantity: qty,
      unitPrice: verifiedUnitPrice,
      itemTotal: verifiedItemTotal,
    });
  }

  return resolved;
};

/**
 * Shared server-side validator & sanitizer for creating and updating the 3 coupon types
 */
const validateAndSanitizeCouponPayload = async (body = {}, existingId = null, existingDoc = null) => {
  const rawCode = String(body.code || '').trim().toUpperCase();
  if (!rawCode) {
    return { error: 'Coupon code is required.' };
  }
  if (/\s/.test(rawCode)) {
    return { error: 'Coupon code cannot contain spaces.' };
  }
  if (!/^[A-Z0-9_-]{2,32}$/.test(rawCode)) {
    return {
      error: 'Coupon code must be 2–32 characters using letters, numbers, hyphens, or underscores.',
    };
  }

  const couponType = String(body.couponType || '').trim().toLowerCase();
  if (!['category', 'product', 'cart_value', 'custom'].includes(couponType)) {
    return { error: 'Coupon type must be category, product, cart_value, or custom.' };
  }

  const discountType = String(body.discountType || '').trim().toLowerCase();
  if (!['percentage', 'fixed'].includes(discountType)) {
    return { error: 'Discount type must be either percentage or fixed.' };
  }

  const discountValue = Number(body.discountValue);
  if (isNaN(discountValue) || discountValue <= 0) {
    return { error: 'Discount value must be greater than 0.' };
  }
  if (discountType === 'percentage' && discountValue > 100) {
    return { error: 'Percentage discount cannot exceed 100%.' };
  }

  let minOrderValue = 0;
  if (body.minOrderValue !== undefined && body.minOrderValue !== null && body.minOrderValue !== '') {
    minOrderValue = Number(body.minOrderValue);
    if (isNaN(minOrderValue) || minOrderValue < 0) {
      return { error: 'Minimum order value must be 0 or a positive number.' };
    }
  }
  if (couponType === 'cart_value' && minOrderValue <= 0) {
    return { error: 'Minimum cart subtotal is required and must be greater than 0 for Cart Value-Based coupons.' };
  }

  let maxDiscountAmount = null;
  if (
    body.maxDiscountAmount !== undefined &&
    body.maxDiscountAmount !== null &&
    body.maxDiscountAmount !== ''
  ) {
    const parsedMax = Number(body.maxDiscountAmount);
    if (isNaN(parsedMax) || parsedMax <= 0 || parsedMax > 100) {
      return { error: 'Upto discount percentage must be between 1 and 100 when configured.' };
    }
    maxDiscountAmount = Math.round(parsedMax);
  }

  let startDate = null;
  if (body.startDate !== undefined && body.startDate !== null && body.startDate !== '') {
    const parsedStart = new Date(body.startDate);
    if (isNaN(parsedStart.getTime())) {
      return { error: 'Invalid Start Date format.' };
    }
    startDate = parsedStart;
  }

  let expiryDate = null;
  if (body.expiryDate !== undefined && body.expiryDate !== null && body.expiryDate !== '') {
    const parsedExpiry = new Date(body.expiryDate);
    if (isNaN(parsedExpiry.getTime())) {
      return { error: 'Invalid Expiry Date format.' };
    }
    expiryDate = parsedExpiry;
  }

  if (startDate && expiryDate && expiryDate <= startDate) {
    return { error: 'Expiry date/time must be later than Start date/time.' };
  }

  const status = body.status === 'paused' ? 'paused' : 'active';
  const showAsFloatingOffer =
    body.showAsFloatingOffer !== undefined
      ? Boolean(body.showAsFloatingOffer)
      : existingDoc
      ? Boolean(existingDoc.showAsFloatingOffer)
      : false;

  // Enforce unique coupon code
  const conflictQuery = existingId
    ? { code: rawCode, _id: { $ne: existingId } }
    : { code: rawCode };
  const duplicate = await Coupon.findOne(conflictQuery).lean();
  if (duplicate) {
    return { error: `Coupon code "${rawCode}" already exists.` };
  }

  // Target validation & strict cleanup of unrelated fields when couponType changes
  let targetFields = {
    targetMainCategory: '',
    targetCategoryId: '',
    targetCategorySlug: '',
    targetCategoryName: '',
    targetProductId: null,
    targetProductHandle: '',
    targetProductTitle: '',
    customOfferTitle: '',
    customOfferDescription: '',
    customOfferTemplate: '',
    customOfferDesign: { ...EMPTY_CUSTOM_OFFER_DESIGN },
  };

  if (couponType === 'category') {
    const targetMainCategory = String(body.targetMainCategory || '').trim().toUpperCase();
    if (!['VEYN-SELECTS', 'VEYN-OBJECTS'].includes(targetMainCategory)) {
      return { error: 'Main category (VEYN-SELECTS or VEYN-OBJECTS) is required for Category-Based coupons.' };
    }
    const targetCategoryId = String(body.targetCategoryId || '').trim();
    const rawSlug = toCategorySlug(body.targetCategorySlug || body.targetCategoryName || targetCategoryId);

    const liveSub = await findLiveSubcategoryForCoupon({
      couponType: 'category',
      targetMainCategory,
      targetCategoryId,
      targetCategorySlug: rawSlug,
      targetCategoryName: body.targetCategoryName,
    });

    const targetCategoryName = String(
      liveSub?.label || body.targetCategoryName || ''
    ).trim();
    const targetCategorySlug =
      (liveSub ? extractSubcategorySlug(liveSub) : '') || rawSlug;

    if (!targetCategoryId || !targetCategorySlug) {
      return { error: 'Please select a target category.' };
    }

    targetFields = {
      ...targetFields,
      targetMainCategory,
      targetCategoryId: String(liveSub?.id || liveSub?._id || targetCategoryId),
      targetCategorySlug,
      targetCategoryName: targetCategoryName || targetCategorySlug.toUpperCase(),
    };
  } else if (couponType === 'product') {
    const targetProductId = String(body.targetProductId || '').trim();
    if (!targetProductId || !mongoose.Types.ObjectId.isValid(targetProductId)) {
      return { error: 'Please select a valid target product.' };
    }
    const prod = await Product.findOne({
      _id: targetProductId,
      isDeleted: { $ne: true },
      isActive: { $ne: false },
    }).lean();
    if (!prod) {
      return { error: 'Selected target product is deleted or unavailable.' };
    }

    targetFields = {
      ...targetFields,
      targetProductId: prod._id,
      targetProductHandle: prod.handle || '',
      targetProductTitle: prod.title || '',
    };
  } else if (couponType === 'custom') {
    const customOfferTitle = String(body.customOfferTitle || '').trim();
    const customOfferDescription = String(body.customOfferDescription || '').trim();
    const rawTemplate = String(body.customOfferTemplate || '').trim().slice(0, 40);
    if (!customOfferTitle) {
      return { error: 'Custom Offer Title is required for Custom / Occasion-Based coupons.' };
    }
    if (customOfferTitle.length < 2) {
      return { error: 'Custom Offer Title must be at least 2 characters.' };
    }
    if (customOfferTitle.length > 80) {
      return { error: 'Custom Offer Title cannot exceed 80 characters.' };
    }
    if (customOfferDescription.length > 240) {
      return { error: 'Promotional description cannot exceed 240 characters.' };
    }
    const designResult = sanitizeCustomOfferDesign(body.customOfferDesign, rawTemplate);
    if (designResult.error) {
      return { error: designResult.error };
    }
    const effectiveTemplateKey = designResult.design.templateId || rawTemplate;
    targetFields = {
      ...targetFields,
      customOfferTitle,
      customOfferDescription,
      customOfferTemplate: effectiveTemplateKey,
      customOfferDesign: designResult.design,
    };
  }

  return {
    data: {
      code: rawCode,
      couponType,
      discountType,
      discountValue: discountType === 'fixed' ? Math.round(discountValue) : Number(discountValue),
      ...targetFields,
      minOrderValue: Math.round(minOrderValue),
      maxDiscountAmount,
      startDate,
      expiryDate,
      status,
      showAsFloatingOffer,
    },
  };
};

/**
 * Shared DB-backed evaluation helper used by both /api/coupons/validate and /api/orders.
 * Pre-resolved items may be passed from createOrder; otherwise cart items are resolved from DB.
 */
export const evaluateCouponCodeFromDB = async (
  code,
  rawOrResolvedItems = [],
  { fallbackSubtotal = null, itemsAlreadyResolved = false } = {}
) => {
  const cleanCode = String(code || '').trim().toUpperCase();
  const safeFallback = Math.max(0, Math.round(Number(fallbackSubtotal) || 0));

  if (!cleanCode) {
    return {
      valid: false,
      reason: 'empty_code',
      code: '',
      couponType: '',
      discountAmount: 0,
      eligibleSubtotal: 0,
      cartSubtotal: safeFallback,
      finalSubtotal: safeFallback,
      message: 'Please enter a coupon code.',
    };
  }

  const [coupon, resolvedItems] = await Promise.all([
    Coupon.findOne({ code: cleanCode }).lean(),
    itemsAlreadyResolved
      ? Promise.resolve(rawOrResolvedItems)
      : resolveCartItemsFromDB(rawOrResolvedItems),
  ]);
  if (!coupon) {
    return evaluateCouponAgainstVerifiedItems(null, [], { fallbackSubtotal: safeFallback });
  }

  let liveSubcategory = undefined;
  let liveTargetProduct = undefined;

  if (coupon.couponType === 'category') {
    liveSubcategory = await findLiveSubcategoryForCoupon(coupon);
  } else if (coupon.couponType === 'product' && coupon.targetProductId) {
    const targetInCart = resolvedItems.find(
      (r) => String(r?.product?._id) === String(coupon.targetProductId)
    )?.product;
    liveTargetProduct =
      targetInCart || (await Product.findOne({ _id: coupon.targetProductId }).lean());
  }

  return evaluateCouponAgainstVerifiedItems(coupon, resolvedItems, {
    liveSubcategory,
    liveTargetProduct,
    fallbackSubtotal: safeFallback,
    now: new Date(),
  });
};

/**
 * POST /api/coupons/validate
 * Public route: validates coupon against verified products & quantities from MongoDB
 */
export const validateCoupon = async (req, res) => {
  try {
    await connectDB();
    const { code, items = [], subtotal } = req.body || {};

    if (!code || !String(code).trim()) {
      return res.status(400).json({
        success: false,
        valid: false,
        message: 'Please enter a coupon code.',
      });
    }

    const result = await evaluateCouponCodeFromDB(code, items, {
      fallbackSubtotal: subtotal,
      itemsAlreadyResolved: false,
    });

    if (!result.valid) {
      return res.status(400).json({
        success: false,
        valid: false,
        reason: result.reason,
        message: result.message,
      });
    }

    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    return res.status(200).json({
      success: true,
      valid: true,
      message: result.message,
      data: {
        code: result.code,
        couponType: result.couponType,
        customOfferTitle: result.customOfferTitle || '',
        customOfferDescription: result.customOfferDescription || '',
        discountType: result.discountType,
        discountValue: result.discountValue,
        minOrderValue: result.minOrderValue,
        maxDiscountAmount: result.maxDiscountAmount,
        targetMainCategory: result.targetMainCategory,
        targetCategoryId: result.targetCategoryId,
        targetCategorySlug: result.targetCategorySlug,
        targetCategoryName: result.targetCategoryName,
        targetProductId: result.targetProductId,
        targetProductHandle: result.targetProductHandle,
        targetProductTitle: result.targetProductTitle,
        eligibleSubtotal: result.eligibleSubtotal,
        cartSubtotal: result.cartSubtotal,
        discountAmount: result.discountAmount,
        finalSubtotal: result.finalSubtotal,
        label: result.label,
      },
    });
  } catch (error) {
    console.error('[Coupon Controller] Validate error:', error);
    return res.status(500).json({
      success: false,
      valid: false,
      message: 'Failed to validate coupon code. Please try again.',
    });
  }
};

/**
 * GET /api/coupons/floating-offer
 * Public route: returns the single coupon with showAsFloatingOffer=true ONLY when
 * eligible under existing coupon rules. Never falls back to another coupon and never
 * invents products for category/cart_value coupons.
 */
const getClampedFloatingOfferTtlMs = (payload, nowMs) => {
  const defaultTtlMs = 20 * 1000;
  if (payload?.active && payload?.data?.coupon?.expiryDate) {
    const expMs = new Date(payload.data.coupon.expiryDate).getTime();
    if (Number.isFinite(expMs)) return Math.max(0, Math.min(defaultTtlMs, expMs - nowMs));
  }
  if (!payload?.active && payload?.nextStartAt) {
    const startMs = new Date(payload.nextStartAt).getTime();
    if (Number.isFinite(startMs)) return Math.max(0, Math.min(defaultTtlMs, startMs - nowMs));
  }
  return defaultTtlMs;
};

const isCachedFloatingOfferStillValid = (payload, nowMs) => {
  if (!payload) return false;
  if (payload.active && payload.data?.coupon?.expiryDate) {
    const expMs = new Date(payload.data.coupon.expiryDate).getTime();
    if (Number.isFinite(expMs) && nowMs >= expMs) return false;
  }
  if (!payload.active && payload.nextStartAt) {
    const startMs = new Date(payload.nextStartAt).getTime();
    if (Number.isFinite(startMs) && nowMs >= startMs) return false;
  }
  return true;
};

const sendFloatingOfferResponse = (req, res, payload, nowMs, { storeInCache = true } = {}) => {
  const safeTtlMs = getClampedFloatingOfferTtlMs(payload, nowMs);
  if (storeInCache && safeTtlMs >= 1000) {
    setCachedResponse('coupons:floating-offer', payload, safeTtlMs);
  }
  const edgeMaxAge = Math.min(30, Math.floor(safeTtlMs / 1000));
  const browserMaxAge = Math.min(15, edgeMaxAge);
  if (edgeMaxAge >= 2) {
    res.set(
      'Cache-Control',
      `public, max-age=${browserMaxAge}, s-maxage=${edgeMaxAge}, stale-while-revalidate=${edgeMaxAge}`
    );
  } else {
    res.set('Cache-Control', 'public, max-age=0, must-revalidate');
  }
  return res.status(200).json(payload);
};

export const getFloatingOfferCoupon = async (req, res) => {
  try {
    const now = new Date();
    const nowMs = now.getTime();
    const cachedFloating = getCachedResponse('coupons:floating-offer');
    if (isCachedFloatingOfferStillValid(cachedFloating, nowMs)) {
      return sendFloatingOfferResponse(req, res, cachedFloating, nowMs, { storeInCache: false });
    }

    await connectDB();
    const coupon = await Coupon.findOne({ showAsFloatingOffer: true }).lean();
    if (!coupon) {
      return sendFloatingOfferResponse(
        req,
        res,
        { success: true, active: false, reason: 'none_selected', data: null },
        nowMs
      );
    }

    if (coupon.status !== 'active') {
      return sendFloatingOfferResponse(
        req,
        res,
        { success: true, active: false, reason: 'paused', data: null },
        nowMs
      );
    }
    if (coupon.startDate && now < new Date(coupon.startDate)) {
      return sendFloatingOfferResponse(
        req,
        res,
        {
          success: true,
          active: false,
          reason: 'not_started',
          nextStartAt: coupon.startDate,
          data: null,
        },
        nowMs
      );
    }
    if (coupon.expiryDate && now > new Date(coupon.expiryDate)) {
      return sendFloatingOfferResponse(
        req,
        res,
        { success: true, active: false, reason: 'expired', data: null },
        nowMs
      );
    }

    const discVal = Number(coupon.discountValue) || 0;
    if (discVal <= 0 || (coupon.discountType === 'percentage' && discVal > 100)) {
      return sendFloatingOfferResponse(
        req,
        res,
        { success: true, active: false, reason: 'invalid_value', data: null },
        nowMs
      );
    }

    const couponType = ['category', 'product', 'cart_value', 'custom'].includes(coupon.couponType)
      ? coupon.couponType
      : 'cart_value';

    let product = null;
    let category = null;

    if (couponType === 'product') {
      await publishDueScheduledProducts(now);
      const targetProd = coupon.targetProductId
        ? await Product.findById(coupon.targetProductId).lean()
        : null;
      const isUnavailable =
        !targetProd ||
        !isProductPubliclyVisible(targetProd, now) ||
        targetProd.inStock === false ||
        (targetProd.stock !== undefined && Number(targetProd.stock) <= 0);

      if (isUnavailable) {
        return sendFloatingOfferResponse(
          req,
          res,
          { success: true, active: false, reason: 'target_unavailable', data: null },
          nowMs
        );
      }

      let effectivePrice = Number(targetProd.price) || 0;
      try {
        const activeSale = await LaunchSale.findOne({
          productId: targetProd._id,
          status: { $nin: ['paused', 'expired'] },
          startDateTime: { $lte: now },
          endDateTime: { $gt: now },
        }).lean();
        if (activeSale && Number(activeSale.discountPercentage) > 0) {
          effectivePrice = Math.round(effectivePrice * (1 - Number(activeSale.discountPercentage) / 100));
        }
      } catch (e) {}

      product = {
        _id: String(targetProd._id),
        title: targetProd.title,
        handle: targetProd.handle,
        thumbnail:
          targetProd.thumbnail ||
          (Array.isArray(targetProd.images) ? targetProd.images[0] : '') ||
          '',
        price: effectivePrice,
        category: targetProd.category,
        subCategory: targetProd.subCategory || '',
        url: `/products/${targetProd.handle}`,
      };
    } else if (couponType === 'category') {
      const liveSub = await findLiveSubcategoryForCoupon(coupon);
      if (liveSub === null || liveSub?.active === false) {
        return sendFloatingOfferResponse(
          req,
          res,
          { success: true, active: false, reason: 'target_unavailable', data: null },
          nowMs
        );
      }
      const cleanName = String(liveSub?.label || coupon.targetCategoryName || coupon.targetCategorySlug || '')
        .replace(/⚡|⚡️/g, '')
        .trim();
      const slug = liveSub ? extractSubcategorySlug(liveSub) : coupon.targetCategorySlug || '';
      const mainCategory = liveSub?.mainCategory || coupon.targetMainCategory || 'VEYN-SELECTS';
      const basePath = mainCategory === 'VEYN-OBJECTS' ? '/collections/objects-drops' : '/collections/all-drops';
      category = {
        mainCategory,
        name: cleanName,
        slug,
        collectionUrl: slug ? `${basePath}?category=${encodeURIComponent(slug)}` : basePath,
      };
    }

    const responsePayload = {
      success: true,
      active: true,
      data: {
        coupon: {
          _id: String(coupon._id),
          code: coupon.code,
          couponType,
          customOfferTitle: couponType === 'custom' ? String(coupon.customOfferTitle || '').trim() : '',
          customOfferDescription: couponType === 'custom' ? String(coupon.customOfferDescription || '').trim() : '',
          customOfferTemplate: couponType === 'custom' ? String(coupon.customOfferTemplate || '').trim() : '',
          customOfferDesign: couponType === 'custom'
            ? {
                templateId: String(coupon.customOfferDesign?.templateId || coupon.customOfferTemplate || '').trim(),
                bgColor: String(coupon.customOfferDesign?.bgColor || '').trim(),
                accentColor: String(coupon.customOfferDesign?.accentColor || '').trim(),
                textColor: String(coupon.customOfferDesign?.textColor || '').trim(),
                fontStyle: String(coupon.customOfferDesign?.fontStyle || '').trim(),
                layoutStyle: String(coupon.customOfferDesign?.layoutStyle || '').trim(),
                promoImage: String(coupon.customOfferDesign?.promoImage || '').trim(),
              }
            : null,
          discountType: coupon.discountType,
          discountValue: discVal,
          minOrderValue: Math.max(0, Math.round(Number(coupon.minOrderValue) || 0)),
          maxDiscountAmount: coupon.maxDiscountAmount ? Math.round(Number(coupon.maxDiscountAmount)) : null,
          startDate: coupon.startDate || null,
          expiryDate: coupon.expiryDate || null,
        },
        product,
        category,
      },
    };
    return sendFloatingOfferResponse(req, res, responsePayload, nowMs);
  } catch (error) {
    console.error('[Coupon Controller] Floating offer error:', error);
    return res.status(500).json({
      success: false,
      active: false,
      message: 'Failed to retrieve active floating offer.',
      error: error.message,
    });
  }
};

/**
 * GET /api/coupons
 * Protected admin route: lists all coupons with live target labels & schedule status
 */
export const getAllCoupons = async (req, res) => {
  try {
    await connectDB();
    const coupons = await Coupon.find()
      .populate('targetProductId', 'title handle category subCategory price thumbnail images isDeleted isActive inStock')
      .sort({ createdAt: -1 })
      .lean();
    const now = new Date();

    const formatted = coupons.map((c) => {
      const popProd = c.targetProductId && typeof c.targetProductId === 'object' ? c.targetProductId : null;
      return {
        ...c,
        targetProductId: popProd ? String(popProd._id) : c.targetProductId,
        targetProduct: popProd,
        targetProductTitle: popProd?.title || c.targetProductTitle || '',
        liveStatus: computeLiveStatus(c, now),
      };
    });

    return res.status(200).json({
      success: true,
      count: formatted.length,
      data: formatted,
    });
  } catch (error) {
    console.error('[Coupon Controller] Fetch all error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve coupons.',
      error: error.message,
    });
  }
};

/**
 * POST /api/coupons
 * Protected admin route: creates a new coupon
 */
export const createCoupon = async (req, res) => {
  try {
    return await withFloatingOfferLock(async () => {
      await connectDB();
      const validation = await validateAndSanitizeCouponPayload(req.body);
      if (validation.error) {
        return res.status(400).json({
          success: false,
          message: validation.error,
        });
      }

      const coupon = await saveCouponWithSingleFloatingOffer({
        createData: validation.data,
      });
      invalidateCouponCaches();
      return res.status(201).json({
        success: true,
        message: coupon.showAsFloatingOffer
          ? `Coupon "${coupon.code}" created and set as the active Floating Offer.`
          : `Coupon "${coupon.code}" created successfully.`,
        data: {
          ...(coupon.toObject ? coupon.toObject() : coupon),
          liveStatus: computeLiveStatus(coupon),
        },
      });
    });
  } catch (error) {
    console.error('[Coupon Controller] Create error:', error);
    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: 'Coupon code already exists.',
      });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to create coupon.',
      error: error.message,
    });
  }
};

/**
 * PUT /api/coupons/:id
 * Protected admin route: updates an existing coupon record in place
 */
export const updateCoupon = async (req, res) => {
  try {
    return await withFloatingOfferLock(async () => {
      await connectDB();
      const { id } = req.params;

      if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid coupon ID.',
        });
      }

      const existing = await Coupon.findById(id);
      if (!existing) {
        return res.status(404).json({
          success: false,
          message: 'Coupon not found.',
        });
      }

      const validation = await validateAndSanitizeCouponPayload(req.body, id, existing);
      if (validation.error) {
        return res.status(400).json({
          success: false,
          message: validation.error,
        });
      }

      const updatedCoupon = await saveCouponWithSingleFloatingOffer({
        existingDoc: existing,
        updateData: validation.data,
      });
      invalidateCouponCaches();

      return res.status(200).json({
        success: true,
        message: updatedCoupon.showAsFloatingOffer
          ? `Coupon "${updatedCoupon.code}" updated and set as the active Floating Offer.`
          : `Coupon "${updatedCoupon.code}" updated successfully.`,
        data: {
          ...(updatedCoupon.toObject ? updatedCoupon.toObject() : updatedCoupon),
          liveStatus: computeLiveStatus(updatedCoupon),
        },
      });
    });
  } catch (error) {
    console.error('[Coupon Controller] Update error:', error);
    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: 'Coupon code already exists.',
      });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to update coupon.',
      error: error.message,
    });
  }
};

/**
 * PATCH /api/coupons/:id/status
 * Protected admin route: toggle active / paused status
 */
export const toggleCouponStatus = async (req, res) => {
  try {
    await connectDB();
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid coupon ID.',
      });
    }

    const coupon = await Coupon.findById(id);
    if (!coupon) {
      return res.status(404).json({
        success: false,
        message: 'Coupon not found.',
      });
    }

    coupon.status = coupon.status === 'paused' ? 'active' : 'paused';
    await coupon.save();
    invalidateCouponCaches();

    return res.status(200).json({
      success: true,
      message: `Coupon "${coupon.code}" ${coupon.status === 'active' ? 'activated' : 'paused'}.`,
      data: {
        ...coupon.toObject(),
        liveStatus: computeLiveStatus(coupon),
      },
    });
  } catch (error) {
    console.error('[Coupon Controller] Toggle status error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to toggle coupon status.',
      error: error.message,
    });
  }
};

/**
 * DELETE /api/coupons/:id
 * Protected admin route: deletes only the Coupon record
 */
export const deleteCoupon = async (req, res) => {
  try {
    await connectDB();
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid coupon ID.',
      });
    }

    const deleted = await Coupon.findByIdAndDelete(id);
    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: 'Coupon not found.',
      });
    }
    invalidateCouponCaches();

    return res.status(200).json({
      success: true,
      message: `Coupon "${deleted.code}" deleted successfully.`,
      deletedId: id,
    });
  } catch (error) {
    console.error('[Coupon Controller] Delete error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete coupon.',
      error: error.message,
    });
  }
};
