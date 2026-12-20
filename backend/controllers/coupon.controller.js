import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import Coupon, {
  evaluateCouponAgainstVerifiedItems,
  extractSubcategorySlug,
  toCategorySlug,
} from '../models/coupon.model.js';
import {
  VALID_COUPON_TYPES,
  VALID_PROMOTION_CATEGORIES,
  VALID_DISPLAY_MODES,
  computeHonestOfferSummary,
  doesProductMatchCategoryTarget,
  doesProductMatchProductList,
  hasMisleadingNumericClaim,
  inferPromotionCategory,
  normalizePhoneDigits,
  resolveBackendDisplayMode,
} from '../services/promotionEngine.js';
import { computeInventorySummary } from '../utils/inventoryUtils.js';
import { buildUsageContextForCoupon } from '../services/couponUsage.service.js';
import Product, {
  isProductPubliclyVisible,
  publishDueScheduledProducts,
} from '../models/product.model.js';
import Subcategory from '../models/subcategory.model.js';
import SiteContent from '../models/content.model.js';
import LaunchSale from '../models/launchSale.model.js';
import Media from '../models/media.model.js';
import { deleteFromCloudinary, isCloudinaryConfigured } from '../config/cloudinary.js';
import { isValidPromoPublicId } from '../utils/promoImageValidation.js';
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
  // 4 reusable core templates
  'veyncore_signature',
  'editorial_luxury',
  'premium_campaign',
  'seasonal_premium',
  // Legacy template IDs preserved for existing MongoDB coupons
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

const VALID_PROMO_IMAGE_MODES = new Set(['', 'template', 'background', 'artwork']);

const EMPTY_CUSTOM_OFFER_DESIGN = Object.freeze({
  templateId: '',
  bgColor: '',
  accentColor: '',
  textColor: '',
  fontStyle: '',
  layoutStyle: '',
  promoImage: '',
  promoImagePublicId: '',
  promoImageDisplayMode: '',
  promoImageWidth: 0,
  promoImageHeight: 0,
  promoImageSize: 0,
  promoImageFilename: '',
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

  const promoImagePublicId = String(src.promoImagePublicId || '').trim().slice(0, 300);
  if (promoImagePublicId && !isValidPromoPublicId(promoImagePublicId)) {
    return { error: 'Invalid promotional image Cloudinary public ID.' };
  }

  const rawImgMode = String(src.promoImageDisplayMode || '').trim().toLowerCase();
  const promoImageDisplayMode = VALID_PROMO_IMAGE_MODES.has(rawImgMode) ? rawImgMode : '';

  const promoImageWidth = Math.max(0, Math.round(Number(src.promoImageWidth) || 0));
  const promoImageHeight = Math.max(0, Math.round(Number(src.promoImageHeight) || 0));
  const promoImageSize = Math.max(0, Math.round(Number(src.promoImageSize) || 0));
  const promoImageFilename = promoImage
    ? String(src.promoImageFilename || '').trim().slice(0, 180)
    : '';

  return {
    design: {
      templateId,
      bgColor,
      accentColor,
      textColor,
      fontStyle,
      layoutStyle,
      promoImage,
      promoImagePublicId: promoImage ? promoImagePublicId : '',
      promoImageDisplayMode: promoImage
        ? promoImageDisplayMode || 'background'
        : promoImageDisplayMode === 'template'
        ? 'template'
        : '',
      promoImageWidth: promoImage ? promoImageWidth : 0,
      promoImageHeight: promoImage ? promoImageHeight : 0,
      promoImageSize: promoImage ? promoImageSize : 0,
      promoImageFilename,
    },
  };
};

async function cleanupPromotionImageIfUnreferenced({
  publicId = '',
  url = '',
  excludeCouponId = null,
} = {}) {
  let targetPublicId = String(publicId || '').trim();
  const cleanUrl = String(url || '').trim();

  if (!targetPublicId && cleanUrl) {
    try {
      const mediaDoc = await Media.findOne({
        $or: [{ url: cleanUrl }, { fullUrl: cleanUrl }],
      }).lean();
      if (mediaDoc?.publicId && isValidPromoPublicId(mediaDoc.publicId)) {
        targetPublicId = mediaDoc.publicId;
      }
    } catch {}
  }

  if (!isValidPromoPublicId(targetPublicId)) return;

  try {
    const refOr = [{ 'customOfferDesign.promoImagePublicId': targetPublicId }];
    if (cleanUrl) refOr.push({ 'customOfferDesign.promoImage': cleanUrl });
    const filter = { $or: refOr };
    if (excludeCouponId && mongoose.Types.ObjectId.isValid(excludeCouponId)) {
      filter._id = { $ne: excludeCouponId };
    }
    const stillUsed = await Coupon.exists(filter);
    if (stillUsed) return;

    if (isCloudinaryConfigured()) {
      await deleteFromCloudinary(targetPublicId, 'image').catch((err) => {
        console.warn('[Coupon Controller] Old promo image Cloudinary cleanup warning:', err?.message || err);
      });
    }
    await Media.deleteOne({ publicId: targetPublicId }).catch(() => {});
  } catch (err) {
    console.warn('[Coupon Controller] Safe promo image cleanup skipped:', err?.message || err);
  }
}

const saveCouponWithSingleFloatingOffer = async ({
  createData = null,
  existingDoc = null,
  updateData = null,
}) => {
  const wantsFloating = createData
    ? Boolean(createData.showAsFloatingOffer)
    : Boolean(updateData?.showAsFloatingOffer);

  if (!wantsFloating) {
    if (createData) {
      return await Coupon.create(createData);
    }
    Object.assign(existingDoc, updateData);
    return await existingDoc.save();
  }

  const excludeFilter = existingDoc ? { _id: { $ne: existingDoc._id } } : {};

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

const computeLiveStatus = (coupon, now = new Date()) => {
  if (coupon.status === 'paused') return 'paused';
  if (coupon.startDate && now < new Date(coupon.startDate)) return 'scheduled';
  if (coupon.expiryDate && now > new Date(coupon.expiryDate)) return 'expired';
  if (
    coupon.usageLimit &&
    Number(coupon.usageLimit) > 0 &&
    (Number(coupon.usageCount) || 0) >= Number(coupon.usageLimit)
  ) {
    return 'exhausted';
  }
  return 'active';
};

const loadAllSubcategoriesMerged = async () => {
  const allSubs = await Subcategory.find({}).lean();
  if (Array.isArray(allSubs) && allSubs.length > 0) return allSubs;
  const content = await SiteContent.findOne({ key: 'main_site_content' }).lean();
  return Array.isArray(content?.subcategories) ? content.subcategories : [];
};

const matchSubcategoryInList = (subs, { targetId = '', targetMain = '', targetSlug = '' }) => {
  if (!Array.isArray(subs) || subs.length === 0) return undefined;
  const cleanId = String(targetId || '').trim();
  const cleanMain = String(targetMain || '').toUpperCase().trim();
  const cleanSlug = toCategorySlug(targetSlug);

  const byId = subs.find((s) => {
    if (cleanId && (String(s._id || '') === cleanId || String(s.id || '') === cleanId)) {
      return !cleanMain || (s.mainCategory || 'VEYN-SELECTS') === cleanMain;
    }
    return false;
  });
  if (byId) return byId;

  const bySlug = subs.find((s) => {
    const sameMain = !cleanMain || (s.mainCategory || 'VEYN-SELECTS') === cleanMain;
    return sameMain && cleanSlug && extractSubcategorySlug(s) === cleanSlug;
  });
  if (bySlug) return bySlug;

  return null;
};

const getCouponCategoryDescriptors = (coupon) => {
  if (!coupon) return [];
  const mainTargets =
    Array.isArray(coupon.targetCategories) && coupon.targetCategories.length > 0
      ? coupon.targetCategories
      : coupon.targetCategorySlug || coupon.targetCategoryId
      ? [
          {
            mainCategory: coupon.targetMainCategory,
            categoryId: coupon.targetCategoryId,
            categorySlug: coupon.targetCategorySlug,
            categoryName: coupon.targetCategoryName,
          },
        ]
      : [];
  const rewardTargets = Array.isArray(coupon.bogoConfig?.rewardCategories)
    ? coupon.bogoConfig.rewardCategories
    : [];
  return [...mainTargets, ...rewardTargets];
};

const buildLiveSubcategoryContextFromList = (coupon, allSubs = []) => {
  if (!coupon) return undefined;
  const descriptors = getCouponCategoryDescriptors(coupon);
  if (descriptors.length === 0) return undefined;
  if (!Array.isArray(allSubs) || allSubs.length === 0) return undefined;

  const statusByKey = new Map();
  const matchedSubs = [];
  let anyActive = false;
  let primarySub = null;

  const mainCount =
    Array.isArray(coupon.targetCategories) && coupon.targetCategories.length > 0
      ? coupon.targetCategories.length
      : coupon.targetCategorySlug || coupon.targetCategoryId
      ? 1
      : 0;

  descriptors.forEach((desc, idx) => {
    const main = String(desc?.mainCategory || coupon.targetMainCategory || '').toUpperCase().trim();
    const slug = toCategorySlug(
      desc?.categorySlug || desc?.categoryName || desc?.categoryId || coupon.targetCategorySlug || ''
    );
    const key = `${main}::${slug}`;
    const sub = matchSubcategoryInList(allSubs, {
      targetId: desc?.categoryId || coupon.targetCategoryId,
      targetMain: main,
      targetSlug: desc?.categorySlug || desc?.categoryName || coupon.targetCategorySlug || '',
    });
    statusByKey.set(key, sub);
    if (sub && sub.active !== false) {
      matchedSubs.push(sub);
      if (idx < mainCount) {
        anyActive = true;
        if (!primarySub) primarySub = sub;
      }
    }
  });

  if (!primarySub && mainCount > 0) {
    const firstKey = Array.from(statusByKey.keys())[0];
    primarySub = statusByKey.get(firstKey) ?? null;
  }

  return {
    _isCategoryTargetContext: true,
    statusByKey,
    matchedSubs,
    primarySub,
    anyActive,
  };
};

const findLiveSubcategoryContextForCoupon = async (coupon) => {
  if (!coupon) return undefined;
  const descriptors = getCouponCategoryDescriptors(coupon);
  if (descriptors.length === 0) return undefined;
  const allSubs = await loadAllSubcategoriesMerged();
  return buildLiveSubcategoryContextFromList(coupon, allSubs);
};

const findLiveSubcategoryForCoupon = async (coupon) => {
  const ctx = await findLiveSubcategoryContextForCoupon(coupon);
  if (!ctx) return undefined;
  return ctx.primarySub ?? null;
};

const extractItemCandidateIdentifiers = (item = {}) => {
  const rawPrimaryId = String(item?.productId || item?._id || '').trim();
  const rawLineId = String(item?.id || '').trim();
  const rawHandle = String(item?.handle || item?.productHandle || '').trim().toLowerCase();

  let cleanObjectId = '';
  let candidateHandle = rawHandle;

  const inspectStringId = (candidateStr) => {
    if (!candidateStr) return;
    if (mongoose.Types.ObjectId.isValid(candidateStr)) {
      if (!cleanObjectId) cleanObjectId = candidateStr;
      return;
    }
    const basePart = candidateStr.split('::')[0];
    if (mongoose.Types.ObjectId.isValid(basePart)) {
      if (!cleanObjectId) cleanObjectId = basePart;
      return;
    }
    const oidDashMatch = basePart.match(/^([a-f0-9]{24})-/i);
    if (oidDashMatch && mongoose.Types.ObjectId.isValid(oidDashMatch[1])) {
      if (!cleanObjectId) cleanObjectId = oidDashMatch[1];
      return;
    }
    if (!candidateHandle && !rawPrimaryId) {
      candidateHandle = basePart.toLowerCase();
    }
  };

  inspectStringId(rawPrimaryId);
  if (!cleanObjectId) inspectStringId(rawLineId);
  if (!candidateHandle && rawPrimaryId && !mongoose.Types.ObjectId.isValid(rawPrimaryId)) {
    candidateHandle = rawPrimaryId.split('::')[0].toLowerCase();
  }

  return { cleanObjectId, candidateHandle };
};

/**
 * Resolves cart items authoritatively against Product & LaunchSale collections in MongoDB.
 * Preserves exact basePrice, accessoriesTotal, and itemTotal without rounding drift.
 */
export const resolveCartItemsFromDB = async (rawItems = []) => {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return [];

  const now = new Date();
  await publishDueScheduledProducts(now);

  const objectIds = [];
  const handles = [];
  const extractedList = rawItems.map((item) => {
    const ids = extractItemCandidateIdentifiers(item);
    if (ids.cleanObjectId) objectIds.push(ids.cleanObjectId);
    if (ids.candidateHandle) handles.push(ids.candidateHandle);
    return ids;
  });

  const orConditions = [];
  if (objectIds.length > 0) orConditions.push({ _id: { $in: Array.from(new Set(objectIds)) } });
  if (handles.length > 0) orConditions.push({ handle: { $in: Array.from(new Set(handles)) } });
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
  for (let i = 0; i < rawItems.length; i += 1) {
    const item = rawItems[i];
    const { cleanObjectId, candidateHandle } = extractedList[i];
    const qty = Math.max(1, parseInt(item?.quantity, 10) || 1);
    const product =
      (cleanObjectId && productById.get(cleanObjectId)) ||
      (candidateHandle && productByHandle.get(candidateHandle)) ||
      null;

    if (!product) continue;

    let basePrice = Math.max(0, Number(product.price) || 0);
    const activeSale = activeSaleByProductId.get(String(product._id));
    if (activeSale && Number(activeSale.discountPercentage) > 0) {
      basePrice = Math.round(basePrice * (1 - Number(activeSale.discountPercentage) / 100));
    }

    const accessoryResult = resolveSelectedAccessoriesForProduct(
      product,
      item?.selectedAccessories || item?.accessories || [],
      { strict: false, maxQuantity: qty }
    );
    const accessoriesTotal = Math.round(accessoryResult.accessoriesTotal || 0);
    const verifiedItemTotal = basePrice * qty + accessoriesTotal;
    const verifiedUnitPrice = qty > 0 ? Math.round(verifiedItemTotal / qty) : basePrice;

    resolved.push({
      product,
      quantity: qty,
      basePrice,
      accessoriesTotal,
      unitPrice: verifiedUnitPrice,
      itemTotal: verifiedItemTotal,
      colorName: String(item?.colorName || item?.color || ''),
      size: String(item?.size || ''),
      title: product.title || item?.title || '',
    });
  }

  return resolved;
};

const sanitizeCategoryTargets = async (rawCategories, fallbackBody, allSubs) => {
  const inputList =
    Array.isArray(rawCategories) && rawCategories.length > 0
      ? rawCategories
      : fallbackBody?.targetCategoryId || fallbackBody?.targetCategorySlug
      ? [
          {
            mainCategory: fallbackBody.targetMainCategory,
            categoryId: fallbackBody.targetCategoryId,
            categorySlug: fallbackBody.targetCategorySlug,
            categoryName: fallbackBody.targetCategoryName,
          },
        ]
      : [];

  const sanitized = [];
  const seen = new Set();

  for (const rawCat of inputList) {
    const targetMain = String(rawCat?.mainCategory || '').trim().toUpperCase();
    const targetId = String(rawCat?.categoryId || rawCat?.id || '').trim();
    const rawSlug = toCategorySlug(rawCat?.categorySlug || rawCat?.categoryName || rawCat?.slug || targetId);
    const liveSub = matchSubcategoryInList(allSubs, {
      targetId,
      targetMain,
      targetSlug: rawSlug,
    });

    const cleanMain = String(liveSub?.mainCategory || targetMain || '').toUpperCase().trim();
    const cleanName = String(liveSub?.label || rawCat?.categoryName || rawCat?.label || '')
      .replace(/⚡|⚡️/g, '')
      .trim();
    const cleanSlug = (liveSub ? extractSubcategorySlug(liveSub) : '') || rawSlug;
    const cleanId = String(liveSub?.id || liveSub?._id || targetId || cleanSlug).trim();

    if (!cleanSlug) continue;
    const dedupKey = `${cleanMain}:${cleanSlug}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    sanitized.push({
      mainCategory: ['VEYN-SELECTS', 'VEYN-OBJECTS'].includes(cleanMain) ? cleanMain : '',
      categoryId: cleanId,
      categorySlug: cleanSlug,
      categoryName: cleanName || cleanSlug.toUpperCase(),
    });
  }

  return sanitized;
};

const sanitizeProductIdList = async (rawIds) => {
  const validIds = Array.from(
    new Set(
      (Array.isArray(rawIds) ? rawIds : [])
        .map((id) => String(id?._id || id || '').trim())
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
    )
  );
  if (validIds.length === 0) return [];
  const products = await Product.find({
    _id: { $in: validIds },
    isDeleted: { $ne: true },
    isActive: { $ne: false },
  })
    .select('_id handle title')
    .lean();
  return products;
};

/**
 * Shared server-side validator & sanitizer for creating and updating all promotion types.
 */
const VALID_DISPLAY_FORMATS = new Set([
  '',
  'auto',
  'percent_off',
  'percent_word',
  'fixed_off',
  'save_fixed',
  'free_shipping',
  'free_gift',
  'bogo_custom',
  'custom_text',
]);

const sanitizeMarketingConfig = (raw = {}, fallbackStyle = 'flat') => {
  const cfg = raw && typeof raw === 'object' ? raw : {};
  const rawFmt = String(cfg.displayFormat || '').trim().toLowerCase();
  const displayFormat = VALID_DISPLAY_FORMATS.has(rawFmt) ? rawFmt : '';
  const rawMode = String(cfg.displayMode || '').trim().toLowerCase();
  let displayMode = VALID_DISPLAY_MODES.includes(rawMode) ? rawMode : '';
  if (!displayMode) {
    if (displayFormat === 'custom_text') {
      displayMode = 'custom';
    } else if (typeof cfg.showUpTo === 'boolean') {
      displayMode = cfg.showUpTo ? 'upto' : 'off';
    } else if (fallbackStyle === 'upto') {
      displayMode = 'upto';
    } else {
      displayMode = 'off';
    }
  }
  const showUpTo = displayMode === 'upto';
  return {
    showMainHeading: cfg.showMainHeading === undefined ? true : Boolean(cfg.showMainHeading),
    showSecondaryHeading: Boolean(cfg.showSecondaryHeading),
    secondaryHeading: String(cfg.secondaryHeading || '').trim().slice(0, 80),
    displayMode,
    showUpTo,
    displayFormat,
    showDiscountValue: cfg.showDiscountValue === undefined ? true : Boolean(cfg.showDiscountValue),
    customDisplayText: String(cfg.customDisplayText || '').trim().slice(0, 80),
    showSuffix: displayMode === 'off' ? (cfg.showSuffix === undefined ? true : Boolean(cfg.showSuffix)) : false,
    showAdditionalText: cfg.showAdditionalText === undefined ? true : Boolean(cfg.showAdditionalText),
    showDescription: cfg.showDescription === undefined ? true : Boolean(cfg.showDescription),
    showMaxCap: Boolean(cfg.showMaxCap),
    showConditionPills: cfg.showConditionPills === undefined ? true : Boolean(cfg.showConditionPills),
    showFooterText: Boolean(cfg.showFooterText),
    footerText: String(cfg.footerText || '').trim().slice(0, 140),
  };
};

const validateAndSanitizeCouponPayload = async (body = {}, existingId = null, existingDoc = null) => {
  const applicationMode = body.applicationMode === 'automatic' ? 'automatic' : 'code';
  let rawCode = String(body.code || '').trim().toUpperCase();

  if (!rawCode && applicationMode === 'automatic') {
    rawCode = existingDoc?.code || `AUTO-${Date.now().toString(36).toUpperCase()}`;
  }

  if (!rawCode) {
    return { error: 'Promotion code is required.' };
  }
  if (/\s/.test(rawCode)) {
    return { error: 'Promotion code cannot contain spaces.' };
  }
  if (!/^[A-Z0-9_-]{2,32}$/.test(rawCode)) {
    return {
      error: 'Promotion code must be 2–32 characters using letters, numbers, hyphens, or underscores.',
    };
  }

  const couponType = String(body.couponType || existingDoc?.couponType || 'cart_value')
    .trim()
    .toLowerCase();
  if (!VALID_COUPON_TYPES.includes(couponType)) {
    return { error: `Invalid promotion type "${couponType}".` };
  }

  const promotionCategory = VALID_PROMOTION_CATEGORIES.includes(String(body.promotionCategory || ''))
    ? String(body.promotionCategory || '')
    : inferPromotionCategory({ couponType, applicationMode });

  const isQuantityPromo = couponType === 'bogo' || couponType === 'tiered';

  let discountType = String(
    body.discountType ||
      (couponType === 'free_shipping' ? 'free_shipping' : '') ||
      existingDoc?.discountType ||
      'percentage'
  )
    .trim()
    .toLowerCase();
  if (couponType === 'free_shipping') {
    discountType = 'free_shipping';
  } else if (couponType === 'fixed' && !body.discountType) {
    discountType = 'fixed';
  }
  if (!['percentage', 'fixed', 'free_shipping', 'none'].includes(discountType)) {
    return { error: 'Discount type must be percentage, fixed, free_shipping, or none.' };
  }

  const isFreeShippingPromo =
    couponType === 'free_shipping' ||
    (couponType === 'custom' && discountType === 'free_shipping');
  const isNonDiscountCustom =
    couponType === 'custom' && discountType === 'none';

  let discountValue = Number(body.discountValue ?? 0);
  if (!isQuantityPromo && !isFreeShippingPromo && !isNonDiscountCustom) {
    if (isNaN(discountValue) || discountValue <= 0) {
      return { error: 'Discount value must be greater than 0.' };
    }
    if (discountType === 'percentage' && discountValue > 100) {
      return { error: 'Percentage discount cannot exceed 100%.' };
    }
  } else {
    discountValue = 0;
  }

  const shippingConfig = {
    applicableRegions: ['all', 'outside_kerala', 'kerala'].includes(
      String(body.shippingConfig?.applicableRegions || existingDoc?.shippingConfig?.applicableRegions || 'all')
        .trim()
        .toLowerCase()
    )
      ? String(body.shippingConfig?.applicableRegions || existingDoc?.shippingConfig?.applicableRegions || 'all')
          .trim()
          .toLowerCase()
      : 'all',
  };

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

  const capEligible = !isQuantityPromo && !isFreeShippingPromo && !isNonDiscountCustom;
  const maxDiscountType =
    !capEligible
      ? ''
      : discountType === 'fixed'
      ? body.maxDiscountAmount !== undefined && body.maxDiscountAmount !== null && body.maxDiscountAmount !== ''
        ? 'fixed'
        : ''
      : ['percentage', 'fixed'].includes(String(body.maxDiscountType || ''))
      ? String(body.maxDiscountType)
      : '';
  let maxDiscountAmount = null;
  if (
    capEligible &&
    body.maxDiscountAmount !== undefined &&
    body.maxDiscountAmount !== null &&
    body.maxDiscountAmount !== ''
  ) {
    const parsedMax = Number(body.maxDiscountAmount);
    if (isNaN(parsedMax) || parsedMax <= 0) {
      return { error: 'Maximum discount cap must be greater than 0 when configured.' };
    }
    if (maxDiscountType === 'percentage' && parsedMax > 100) {
      return { error: 'Maximum percentage cap cannot exceed 100%.' };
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
  } else if (body.startDate === undefined && existingDoc?.startDate) {
    startDate = existingDoc.startDate;
  }

  let expiryDate = null;
  if (body.expiryDate !== undefined && body.expiryDate !== null && body.expiryDate !== '') {
    const parsedExpiry = new Date(body.expiryDate);
    if (isNaN(parsedExpiry.getTime())) {
      return { error: 'Invalid Expiry Date format.' };
    }
    expiryDate = parsedExpiry;
  } else if (body.expiryDate === undefined && existingDoc?.expiryDate) {
    expiryDate = existingDoc.expiryDate;
  }

  if (startDate && expiryDate && expiryDate <= startDate) {
    return { error: 'Expiry date/time must be later than Start date/time.' };
  }

  const status =
    body.status === 'paused' || body.status === 'active'
      ? body.status
      : existingDoc?.status || 'active';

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
    return { error: `Promotion code "${rawCode}" already exists.` };
  }

  const allSubs = await loadAllSubcategoriesMerged();

  // Usage restrictions
  let usageLimit = null;
  if (body.usageLimit !== undefined && body.usageLimit !== null && body.usageLimit !== '') {
    const parsed = parseInt(body.usageLimit, 10);
    if (isNaN(parsed) || parsed < 1) {
      return { error: 'Total usage limit must be at least 1 when set.' };
    }
    usageLimit = parsed;
  }

  let perCustomerLimit = null;
  if (
    body.perCustomerLimit !== undefined &&
    body.perCustomerLimit !== null &&
    body.perCustomerLimit !== ''
  ) {
    const parsed = parseInt(body.perCustomerLimit, 10);
    if (isNaN(parsed) || parsed < 1) {
      return { error: 'Per-customer usage limit must be at least 1 when set.' };
    }
    perCustomerLimit = parsed;
  }

  const firstOrderOnly =
    couponType === 'first_order' || Boolean(body.firstOrderOnly);

  const allowedCustomerPhones = Array.isArray(body.allowedCustomerPhones)
    ? Array.from(
        new Set(body.allowedCustomerPhones.map((p) => normalizePhoneDigits(p)).filter(Boolean))
      )
    : [];

  const allowStacking = Boolean(body.allowStacking);
  const stackableWithAutoPromo = Boolean(body.stackableWithAutoPromo);
  const priority = Number.isFinite(Number(body.priority)) ? Math.round(Number(body.priority)) : 0;
  const marketingHeadline = String(body.marketingHeadline || '').trim().slice(0, 120);
  const marketingEyebrow = String(body.marketingEyebrow || '').trim().slice(0, 60);
  const marketingOffLabel = String(body.marketingOffLabel || '').trim().slice(0, 24);
  const eligibleCollectionLabel = String(body.eligibleCollectionLabel || '').trim().slice(0, 80);
  const rawMarketingDisplayStyle = ['auto', 'flat', 'upto'].includes(
    String(body.marketingDisplayStyle || '').trim().toLowerCase()
  )
    ? String(body.marketingDisplayStyle).trim().toLowerCase()
    : 'flat';

  const hasMarketingConfigInput = body.marketingConfig && typeof body.marketingConfig === 'object';
  const marketingConfig = sanitizeMarketingConfig(
    hasMarketingConfigInput ? body.marketingConfig : existingDoc?.marketingConfig || {},
    rawMarketingDisplayStyle
  );
  const marketingDisplayStyle = hasMarketingConfigInput
    ? marketingConfig.displayMode === 'upto'
      ? 'upto'
      : 'flat'
    : rawMarketingDisplayStyle;

  if (hasMisleadingNumericClaim(marketingEyebrow)) {
    return {
      error:
        'Campaign eyebrow cannot contain numeric % or ₹ discount claims. Discount figures are automatically verified by the promotion engine.',
    };
  }
  if (hasMisleadingNumericClaim(marketingOffLabel)) {
    return {
      error:
        'Offer badge label cannot contain numeric % or ₹ discount claims.',
    };
  }
  if (hasMisleadingNumericClaim(eligibleCollectionLabel)) {
    return {
      error:
        'Eligible collection label cannot contain numeric % or ₹ discount claims. Enter a scope label such as "ON ALL SHADES".',
    };
  }

  // Target validation
  const sanitizedCategories = await sanitizeCategoryTargets(body.targetCategories, body, allSubs);
  const rawProductIdCandidates = [
    ...(Array.isArray(body.targetProductIds) ? body.targetProductIds : []),
    ...(body.targetProductId ? [body.targetProductId] : []),
  ];
  const matchedProducts = await sanitizeProductIdList(rawProductIdCandidates);

  let targetFields = {
    targetCategories: sanitizedCategories,
    targetMainCategory: sanitizedCategories[0]?.mainCategory || '',
    targetCategoryId: sanitizedCategories[0]?.categoryId || '',
    targetCategorySlug: sanitizedCategories[0]?.categorySlug || '',
    targetCategoryName: sanitizedCategories[0]?.categoryName || '',
    targetProductIds: matchedProducts.map((p) => p._id),
    targetProductId: matchedProducts[0]?._id || null,
    targetProductHandle: matchedProducts[0]?.handle || '',
    targetProductTitle: matchedProducts[0]?.title || '',
    customOfferTitle: String(body.customOfferTitle || '').trim().slice(0, 80),
    customOfferDescription: String(body.customOfferDescription || '').trim().slice(0, 240),
    customOfferTemplate: '',
    customOfferDesign: { ...EMPTY_CUSTOM_OFFER_DESIGN },
    bogoConfig: {
      preset: '',
      buyQuantity: 1,
      getQuantity: 1,
      rewardType: 'free',
      rewardValue: 100,
      sameProductRequired: false,
      maxRewardQuantity: null,
      qualifyingScope: 'all',
      rewardScope: 'same_as_qualifying',
      rewardCategories: [],
      rewardProductIds: [],
    },
    tieredConfig: {
      tierBasis: 'quantity',
      tierScope: 'all',
      tiers: [],
    },
  };

  if (couponType === 'category') {
    if (sanitizedCategories.length === 0) {
      return { error: 'Please select at least one valid target category.' };
    }
    if (!['VEYN-SELECTS', 'VEYN-OBJECTS'].includes(sanitizedCategories[0].mainCategory)) {
      const targetMainCategory = String(body.targetMainCategory || '').trim().toUpperCase();
      if (!['VEYN-SELECTS', 'VEYN-OBJECTS'].includes(targetMainCategory)) {
        return { error: 'Main category (VEYN-SELECTS or VEYN-OBJECTS) is required for Category-Based coupons.' };
      }
      sanitizedCategories[0].mainCategory = targetMainCategory;
      targetFields.targetMainCategory = targetMainCategory;
    }
  } else if (couponType === 'product') {
    if (matchedProducts.length === 0) {
      return { error: 'Please select at least one valid active product.' };
    }
  } else if (couponType === 'custom') {
    if (!targetFields.customOfferTitle || targetFields.customOfferTitle.length < 2) {
      return { error: 'Promotional headline/title (min 2 characters) is required for Custom / Occasion offers.' };
    }
    if (hasMisleadingNumericClaim(targetFields.customOfferTitle)) {
      return {
        error:
          'Promotional campaign title cannot include unverified % or ₹ figures. Numbers are automatically calculated from your discount rules.',
      };
    }
  } else if (couponType === 'bogo') {
    const rawBogo = body.bogoConfig || {};
    const buyQuantity = parseInt(rawBogo.buyQuantity, 10) || 1;
    const getQuantity = parseInt(rawBogo.getQuantity, 10) || 1;
    if (buyQuantity < 1 || getQuantity < 1) {
      return { error: 'Buy quantity and reward quantity must both be at least 1.' };
    }
    const rewardType = ['free', 'percentage_discount', 'fixed_price', 'fixed_discount'].includes(
      rawBogo.rewardType
    )
      ? rawBogo.rewardType
      : 'free';
    const rewardValue =
      rewardType === 'free' ? 100 : Number(rawBogo.rewardValue);
    if (rewardType !== 'free' && (isNaN(rewardValue) || rewardValue <= 0)) {
      return { error: 'Reward value must be greater than 0 for discounted/fixed-price rewards.' };
    }
    if (rewardType === 'percentage_discount' && rewardValue > 100) {
      return { error: 'Reward percentage discount cannot exceed 100%.' };
    }
    const qualifyingScope = ['all', 'category', 'products'].includes(rawBogo.qualifyingScope)
      ? rawBogo.qualifyingScope
      : 'all';
    const rewardScope = ['same_as_qualifying', 'all', 'category', 'products'].includes(
      rawBogo.rewardScope
    )
      ? rawBogo.rewardScope
      : 'same_as_qualifying';

    if (qualifyingScope === 'category' && sanitizedCategories.length === 0) {
      return { error: 'Select qualifying categories for this Buy X Get Y promotion.' };
    }
    if (qualifyingScope === 'products' && matchedProducts.length === 0) {
      return { error: 'Select qualifying products for this Buy X Get Y promotion.' };
    }

    const rewardCategories =
      rewardScope === 'category'
        ? await sanitizeCategoryTargets(rawBogo.rewardCategories, null, allSubs)
        : [];
    const rewardProds =
      rewardScope === 'products'
        ? await sanitizeProductIdList(rawBogo.rewardProductIds)
        : [];

    if (rewardScope === 'category' && rewardCategories.length === 0) {
      return { error: 'Select reward categories for this Buy X Get Y promotion.' };
    }
    if (rewardScope === 'products' && rewardProds.length === 0) {
      return { error: 'Select reward products for this Buy X Get Y promotion.' };
    }

    const maxRewardQuantity =
      rawBogo.maxRewardQuantity !== undefined &&
      rawBogo.maxRewardQuantity !== null &&
      rawBogo.maxRewardQuantity !== ''
        ? Math.max(1, parseInt(rawBogo.maxRewardQuantity, 10) || 1)
        : null;

    targetFields.bogoConfig = {
      preset: ['b1g1', 'b2g1', 'b3g1', 'bxgy_percent', 'bxgy_fixed', 'custom'].includes(
        rawBogo.preset
      )
        ? rawBogo.preset
        : 'custom',
      buyQuantity,
      getQuantity,
      rewardType,
      rewardValue: rewardType === 'fixed_price' || rewardType === 'fixed_discount'
        ? Math.round(rewardValue)
        : Number(rewardValue),
      sameProductRequired: Boolean(rawBogo.sameProductRequired),
      maxRewardQuantity,
      qualifyingScope,
      rewardScope,
      rewardCategories,
      rewardProductIds: rewardProds.map((p) => p._id),
    };
  } else if (couponType === 'tiered') {
    const rawTiered = body.tieredConfig || {};
    const tierBasis = rawTiered.tierBasis === 'subtotal' ? 'subtotal' : 'quantity';
    const tierScope = ['all', 'category', 'products'].includes(rawTiered.tierScope)
      ? rawTiered.tierScope
      : 'all';

    if (tierScope === 'category' && sanitizedCategories.length === 0) {
      return { error: 'Select eligible categories for this Tiered promotion.' };
    }
    if (tierScope === 'products' && matchedProducts.length === 0) {
      return { error: 'Select eligible products for this Tiered promotion.' };
    }

    const rawTiers = Array.isArray(rawTiered.tiers) ? rawTiered.tiers : [];
    const cleanTiers = [];
    const thresholdSet = new Set();
    for (const t of rawTiers) {
      const minThreshold = Number(t?.minThreshold);
      const tDiscType = t?.discountType === 'fixed' ? 'fixed' : 'percentage';
      const tDiscVal = Number(t?.discountValue);
      if (isNaN(minThreshold) || minThreshold <= 0) {
        return { error: 'Each tier must have a qualifying threshold greater than 0.' };
      }
      if (isNaN(tDiscVal) || tDiscVal <= 0) {
        return { error: 'Each tier discount value must be greater than 0.' };
      }
      if (tDiscType === 'percentage' && tDiscVal > 100) {
        return { error: 'Tier percentage discount cannot exceed 100%.' };
      }
      if (thresholdSet.has(minThreshold)) {
        return { error: `Duplicate tier threshold (${minThreshold}) is not allowed.` };
      }
      thresholdSet.add(minThreshold);
      cleanTiers.push({
        minThreshold: Math.round(minThreshold),
        discountType: tDiscType,
        discountValue: tDiscType === 'fixed' ? Math.round(tDiscVal) : Number(tDiscVal),
        maxDiscountAmount:
          t?.maxDiscountAmount !== null &&
          t?.maxDiscountAmount !== undefined &&
          t?.maxDiscountAmount !== '' &&
          Number(t.maxDiscountAmount) > 0
            ? Math.round(Number(t.maxDiscountAmount))
            : null,
        label: String(t?.label || '').trim().slice(0, 80),
      });
    }

    if (cleanTiers.length === 0) {
      return { error: 'Add at least one valid discount tier.' };
    }
    cleanTiers.sort((a, b) => a.minThreshold - b.minThreshold);

    targetFields.tieredConfig = {
      tierBasis,
      tierScope,
      tiers: cleanTiers,
    };
  }

  // Always validate & store customOfferDesign cleanly if supplied (e.g. for custom or floating promo styling)
  const rawTemplate = String(body.customOfferTemplate || '').trim().slice(0, 40);
  if (couponType === 'custom' || (body.customOfferDesign && typeof body.customOfferDesign === 'object') || rawTemplate) {
    const designResult = sanitizeCustomOfferDesign(body.customOfferDesign, rawTemplate);
    if (designResult.error) {
      return { error: designResult.error };
    }
    targetFields.customOfferTemplate = designResult.design.templateId || rawTemplate;
    targetFields.customOfferDesign = designResult.design;
  }

  const draftData = {
    code: rawCode,
    promotionCategory,
    applicationMode,
    couponType,
    discountType,
    discountValue:
      isQuantityPromo || isFreeShippingPromo || isNonDiscountCustom
        ? 0
        : discountType === 'fixed'
        ? Math.round(discountValue)
        : Number(discountValue),
    ...targetFields,
    shippingConfig,
    minOrderValue: Math.round(minOrderValue),
    maxDiscountAmount,
    maxDiscountType,
    usageLimit,
    perCustomerLimit,
    firstOrderOnly,
    allowedCustomerPhones,
    allowStacking,
    stackableWithAutoPromo,
    priority,
    marketingHeadline: '',
    marketingEyebrow,
    marketingOffLabel,
    eligibleCollectionLabel,
    marketingDisplayStyle,
    marketingConfig,
    startDate,
    expiryDate,
    status,
    showAsFloatingOffer,
  };

  if (marketingHeadline && hasMisleadingNumericClaim(marketingHeadline)) {
    const verifyNow = new Date();
    const verifiedProducts = await resolveEligibleProductsForMarketing(draftData, verifyNow);
    const verifiedCtx = await fetchActiveMarketingContext(verifiedProducts, verifyNow);
    const verifiedSummary = computeHonestOfferSummary(draftData, {
      eligibleProducts: verifiedProducts,
      ...verifiedCtx,
      now: verifyNow,
    });
    const allowedHeadline = String(verifiedSummary?.headline || '').trim().toUpperCase();
    if (marketingHeadline.toUpperCase() !== allowedHeadline) {
      return {
        error: allowedHeadline
          ? `Manual headline "${marketingHeadline}" does not match verified offer "${allowedHeadline}". Leave headline blank to auto-sync.`
          : `Manual numeric headline "${marketingHeadline}" is not allowed without verified eligible rules.`,
      };
    }
    draftData.marketingHeadline = verifiedSummary.headline;
  } else {
    draftData.marketingHeadline = marketingHeadline;
  }

  return { data: draftData };
};

async function hydrateEvaluationContext(coupon, resolvedItems, { customerPhone = '', userId = null, now = new Date() } = {}) {
  let liveSubcategory = undefined;
  let liveTargetProduct = undefined;
  let liveTargetProducts = undefined;

  const needsCategoryLookup =
    coupon.couponType === 'category' ||
    (Array.isArray(coupon.targetCategories) && coupon.targetCategories.length > 0) ||
    (Array.isArray(coupon.bogoConfig?.rewardCategories) &&
      coupon.bogoConfig.rewardCategories.length > 0) ||
    Boolean(coupon.targetCategorySlug || coupon.targetCategoryId);

  if (needsCategoryLookup) {
    liveSubcategory = await findLiveSubcategoryContextForCoupon(coupon);
  }

  const prodIds = Array.from(
    new Set([
      ...(Array.isArray(coupon.targetProductIds) ? coupon.targetProductIds.map(String) : []),
      ...(coupon.targetProductId ? [String(coupon.targetProductId)] : []),
    ])
  ).filter((id) => mongoose.Types.ObjectId.isValid(id));

  if (prodIds.length > 0) {
    const inCartProducts = resolvedItems
      .map((r) => r?.product)
      .filter((p) => p && prodIds.includes(String(p._id)));

    if (inCartProducts.length === prodIds.length) {
      liveTargetProducts = inCartProducts;
      liveTargetProduct = inCartProducts[0];
    } else {
      liveTargetProducts = await Product.find({ _id: { $in: prodIds } }).lean();
      liveTargetProduct = liveTargetProducts[0] || null;
    }
  }

  const usageContext = await buildUsageContextForCoupon(coupon, {
    customerPhone,
    userId,
    now,
  });

  return {
    liveSubcategory,
    liveTargetProduct,
    liveTargetProducts,
    usageContext,
  };
}

/**
 * Shared DB-backed single coupon evaluation helper (preserved contract).
 */
export const evaluateCouponCodeFromDB = async (
  code,
  rawOrResolvedItems = [],
  { fallbackSubtotal = null, itemsAlreadyResolved = false, customerPhone = '', userId = null, pincode = '', isKerala = null } = {}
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

  const now = new Date();
  const ctx = await hydrateEvaluationContext(coupon, resolvedItems, {
    customerPhone,
    userId,
    now,
  });

  const evalRes = evaluateCouponAgainstVerifiedItems(coupon, resolvedItems, {
    ...ctx,
    fallbackSubtotal: safeFallback,
    pincode,
    isKerala,
    now,
  });

  return {
    ...evalRes,
    _couponDoc: evalRes.valid ? coupon : null,
  };
};

/**
 * Checks whether an automatic promo and a manual coupon can safely combine.
 */
function canCombinePromotions(manualEval, autoEval) {
  if (!manualEval?.valid || !autoEval?.valid) return false;
  if (String(manualEval.code) === String(autoEval.code)) return false;
  if (!manualEval.stackableWithAutoPromo || !autoEval.allowStacking) return false;
  // Disallow double percentage or double fixed unless both explicitly configured allowStacking
  if (
    manualEval.couponType === 'bogo' &&
    autoEval.couponType === 'bogo'
  ) {
    return false;
  }
  return true;
}

/**
 * Evaluates active automatic promotions + optional manual code against verified cart items.
 */
export const evaluateCartPromotionsFromDB = async ({
  code = '',
  items = [],
  subtotal = 0,
  itemsAlreadyResolved = false,
  customerPhone = '',
  userId = null,
  pincode = '',
  isKerala = null,
  replaceAutoWithCode = false,
} = {}) => {
  const now = new Date();
  const resolvedItems = itemsAlreadyResolved
    ? items
    : await resolveCartItemsFromDB(items);

  const safeFallback = Math.max(0, Math.round(Number(subtotal) || 0));
  const cartSubtotal =
    resolvedItems.length > 0
      ? Math.round(resolvedItems.reduce((s, e) => s + (e.itemTotal || e.unitPrice * e.quantity || 0), 0))
      : safeFallback;

  // 1. Evaluate all active automatic promotions
  const autoPromos = await Coupon.find({
    applicationMode: 'automatic',
    status: 'active',
    $or: [{ startDate: null }, { startDate: { $lte: now } }],
    $and: [{ $or: [{ expiryDate: null }, { expiryDate: { $gt: now } }] }],
  })
    .sort({ priority: -1, createdAt: -1 })
    .lean();

  let bestAutoEval = null;
  for (const promo of autoPromos) {
    const ctx = await hydrateEvaluationContext(promo, resolvedItems, {
      customerPhone,
      userId,
      now,
    });
    const res = evaluateCouponAgainstVerifiedItems(promo, resolvedItems, {
      ...ctx,
      fallbackSubtotal: cartSubtotal,
      pincode,
      isKerala,
      now,
    });
    if (res.valid && (res.discountAmount > 0 || res.grantsFreeShipping)) {
      if (
        !bestAutoEval ||
        (promo.priority || 0) > (bestAutoEval._couponDoc?.priority || 0) ||
        ((promo.priority || 0) === (bestAutoEval._couponDoc?.priority || 0) &&
          res.discountAmount > bestAutoEval.discountAmount)
      ) {
        bestAutoEval = { ...res, _couponDoc: promo };
      }
    }
  }

  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) {
    return {
      cartSubtotal,
      resolvedItems,
      automaticPromotion: bestAutoEval,
      manualCoupon: null,
      totalDiscountAmount: bestAutoEval ? bestAutoEval.discountAmount : 0,
      finalSubtotal: bestAutoEval
        ? Math.max(0, cartSubtotal - bestAutoEval.discountAmount)
        : cartSubtotal,
      stackingConflict: null,
    };
  }

  // 2. Evaluate manual code
  const manualEval = await evaluateCouponCodeFromDB(cleanCode, resolvedItems, {
    fallbackSubtotal: cartSubtotal,
    itemsAlreadyResolved: true,
    customerPhone,
    userId,
    pincode,
    isKerala,
  });

  if (!manualEval.valid) {
    return {
      cartSubtotal,
      resolvedItems,
      automaticPromotion: bestAutoEval,
      manualCoupon: manualEval,
      totalDiscountAmount: bestAutoEval ? bestAutoEval.discountAmount : 0,
      finalSubtotal: bestAutoEval
        ? Math.max(0, cartSubtotal - bestAutoEval.discountAmount)
        : cartSubtotal,
      stackingConflict: null,
    };
  }

  // 3. Apply explicit stacking rules when both automatic promotion & manual code qualify
  if (bestAutoEval && bestAutoEval.valid) {
    if (String(bestAutoEval.code) === String(manualEval.code)) {
      return {
        cartSubtotal,
        resolvedItems,
        automaticPromotion: null,
        manualCoupon: {
          valid: false,
          reason: 'duplicate_promotion',
          message: `Promotion "${manualEval.code}" is already active automatically on your cart.`,
        },
        totalDiscountAmount: bestAutoEval.discountAmount,
        finalSubtotal: Math.max(0, cartSubtotal - bestAutoEval.discountAmount),
        stackingConflict: 'duplicate_promotion',
      };
    }

    if (!canCombinePromotions(manualEval, bestAutoEval)) {
      if (!replaceAutoWithCode) {
        return {
          cartSubtotal,
          resolvedItems,
          automaticPromotion: bestAutoEval,
          manualCoupon: {
            valid: false,
            reason: 'stacking_conflict',
            message: `Coupon "${manualEval.code}" cannot be combined with active automatic offer "${bestAutoEval.code}" (${bestAutoEval.rulesSummary}).`,
          },
          totalDiscountAmount: bestAutoEval.discountAmount,
          finalSubtotal: Math.max(0, cartSubtotal - bestAutoEval.discountAmount),
          stackingConflict: 'stacking_conflict',
        };
      }
      // If caller explicitly chooses to use the manual coupon instead of automatic promo:
      return {
        cartSubtotal,
        resolvedItems,
        automaticPromotion: null,
        manualCoupon: manualEval,
        totalDiscountAmount: manualEval.discountAmount,
        finalSubtotal: Math.max(0, cartSubtotal - manualEval.discountAmount),
        stackingConflict: null,
      };
    }

    // Compatible stackable combination: cap manual discount against remaining subtotal after auto promo
    const remainingAfterAuto = Math.max(0, cartSubtotal - bestAutoEval.discountAmount);
    const adjustedManualDiscount = Math.min(remainingAfterAuto, manualEval.discountAmount);
    const combinedTotal = Math.min(
      cartSubtotal,
      bestAutoEval.discountAmount + adjustedManualDiscount
    );
    return {
      cartSubtotal,
      resolvedItems,
      automaticPromotion: bestAutoEval,
      manualCoupon: { ...manualEval, discountAmount: adjustedManualDiscount },
      totalDiscountAmount: combinedTotal,
      finalSubtotal: Math.max(0, cartSubtotal - combinedTotal),
      stackingConflict: null,
    };
  }

  return {
    cartSubtotal,
    resolvedItems,
    automaticPromotion: null,
    manualCoupon: manualEval,
    totalDiscountAmount: manualEval.discountAmount,
    finalSubtotal: Math.max(0, cartSubtotal - manualEval.discountAmount),
    stackingConflict: null,
  };
};

const formatPublicPromoSummary = (evalResult) => {
  if (!evalResult) return null;
  return {
    code: evalResult.code,
    couponType: evalResult.couponType,
    promotionCategory: evalResult.promotionCategory || '',
    applicationMode: evalResult.applicationMode || 'code',
    customOfferTitle: evalResult.customOfferTitle || '',
    customOfferDescription: evalResult.customOfferDescription || '',
    discountType: evalResult.discountType,
    discountValue: evalResult.discountValue,
    minOrderValue: evalResult.minOrderValue || 0,
    maxDiscountAmount: evalResult.maxDiscountAmount ?? null,
    maxDiscountType: evalResult.maxDiscountType || '',
    grantsFreeShipping: Boolean(evalResult.grantsFreeShipping),
    shippingConfig: evalResult.shippingConfig || null,
    isNonDiscountCustom: Boolean(evalResult.isNonDiscountCustom),
    targetMainCategory: evalResult.targetMainCategory || '',
    targetCategoryId: evalResult.targetCategoryId || '',
    targetCategorySlug: evalResult.targetCategorySlug || '',
    targetCategoryName: evalResult.targetCategoryName || '',
    targetCategories: evalResult.targetCategories || [],
    targetProductId: evalResult.targetProductId || '',
    targetProductIds: evalResult.targetProductIds || [],
    targetProductHandle: evalResult.targetProductHandle || '',
    targetProductHandles: evalResult.targetProductHandles || [],
    targetProductTitle: evalResult.targetProductTitle || '',
    eligibleSubtotal: evalResult.eligibleSubtotal,
    cartSubtotal: evalResult.cartSubtotal,
    discountAmount: evalResult.discountAmount,
    finalSubtotal: evalResult.finalSubtotal,
    freeQuantity: evalResult.freeQuantity || 0,
    rewardItems: evalResult.rewardItems || [],
    eligibleItems: evalResult.eligibleItems || [],
    rulesSummary: evalResult.rulesSummary || evalResult.label || '',
    label: evalResult.label,
  };
};

/**
 * POST /api/coupons/evaluate-cart
 * Evaluates active automatic promotions (+ optional manual code) for Cart & Checkout.
 */
export const evaluateCartPromotions = async (req, res) => {
  try {
    await connectDB();
    const {
      code = '',
      items = [],
      subtotal = 0,
      customerPhone = '',
      pincode = '',
      replaceAutoWithCode = false,
    } = req.body || {};

    const result = await evaluateCartPromotionsFromDB({
      code,
      items,
      subtotal,
      customerPhone,
      pincode,
      userId: req.user?._id || null,
      replaceAutoWithCode: Boolean(replaceAutoWithCode),
    });

    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    return res.status(200).json({
      success: true,
      cartSubtotal: result.cartSubtotal,
      totalDiscountAmount: result.totalDiscountAmount,
      finalSubtotal: result.finalSubtotal,
      automaticPromotion: result.automaticPromotion
        ? formatPublicPromoSummary(result.automaticPromotion)
        : null,
      manualCoupon: result.manualCoupon?.valid
        ? formatPublicPromoSummary(result.manualCoupon)
        : null,
      manualCouponError:
        result.manualCoupon && !result.manualCoupon.valid
          ? {
              reason: result.manualCoupon.reason,
              message: result.manualCoupon.message,
            }
          : null,
      stackingConflict: result.stackingConflict,
    });
  } catch (error) {
    console.error('[Coupon Controller] Evaluate cart error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to evaluate cart promotions.',
    });
  }
};

/**
 * POST /api/coupons/validate
 * Public route: validates manual coupon code against verified products & active promotions.
 */
export const validateCoupon = async (req, res) => {
  try {
    await connectDB();
    const {
      code,
      items = [],
      subtotal,
      customerPhone = '',
      pincode = '',
      replaceAutoWithCode = false,
    } = req.body || {};

    if (!code || !String(code).trim()) {
      return res.status(400).json({
        success: false,
        valid: false,
        message: 'Please enter a coupon code.',
      });
    }

    const evalRes = await evaluateCartPromotionsFromDB({
      code,
      items,
      subtotal,
      customerPhone,
      pincode,
      userId: req.user?._id || null,
      replaceAutoWithCode: Boolean(replaceAutoWithCode),
    });

    const manual = evalRes.manualCoupon;
    if (!manual || !manual.valid) {
      return res.status(400).json({
        success: false,
        valid: false,
        reason: manual?.reason || 'invalid',
        message: manual?.message || 'Invalid coupon code.',
      });
    }

    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    return res.status(200).json({
      success: true,
      valid: true,
      message: manual.message,
      data: {
        ...formatPublicPromoSummary(manual),
        automaticPromotion: evalRes.automaticPromotion
          ? formatPublicPromoSummary(evalRes.automaticPromotion)
          : null,
        totalDiscountAmount: evalRes.totalDiscountAmount,
        combinedFinalSubtotal: evalRes.finalSubtotal,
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

/**
 * Helper to fetch live available eligible products for honest marketing headline calculation.
 */
const PRODUCT_MARKETING_SELECT =
  '_id title handle category subCategory fit swipeCategory price comparePrice inventoryMode hasColorVariants sizeVariants colorVariants stock reservedStock availableStock inStock isObject publishStatus scheduledPublishAt thumbnail images';

const isProductMarketingEligible = (p, now) => {
  if (!isProductPubliclyVisible(p, now)) return false;
  if (p.inStock === false) return false;
  const inv = computeInventorySummary(p);
  return Boolean(inv.inStock && inv.totalAvailableStock > 0);
};

async function resolveEligibleProductsForMarketing(coupon, now = new Date()) {
  await publishDueScheduledProducts(now);
  const couponType = coupon.couponType;

  const hasProductList =
    (Array.isArray(coupon.targetProductIds) && coupon.targetProductIds.length > 0) ||
    Boolean(coupon.targetProductId || coupon.targetProductHandle);
  const hasCategoryList =
    (Array.isArray(coupon.targetCategories) && coupon.targetCategories.length > 0) ||
    Boolean(coupon.targetCategorySlug || coupon.targetCategoryId);

  if (couponType === 'product' || (hasProductList && !hasCategoryList)) {
    const ids = Array.from(
      new Set([
        ...(Array.isArray(coupon.targetProductIds) ? coupon.targetProductIds.map(String) : []),
        ...(coupon.targetProductId ? [String(coupon.targetProductId)] : []),
      ])
    ).filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (ids.length === 0) return [];
    const docs = await Product.find({
      _id: { $in: ids },
      isDeleted: { $ne: true },
      isActive: { $ne: false },
    })
      .select(PRODUCT_MARKETING_SELECT)
      .lean();
    return docs.filter((p) => isProductMarketingEligible(p, now));
  }

  const candidates = await Product.find({
    isDeleted: { $ne: true },
    isActive: { $ne: false },
    inStock: { $ne: false },
  })
    .select(PRODUCT_MARKETING_SELECT)
    .limit(250)
    .lean();

  const available = candidates.filter((p) => isProductMarketingEligible(p, now));

  if (couponType === 'category' || hasCategoryList) {
    const liveSubCtx = await findLiveSubcategoryContextForCoupon(coupon);
    if (liveSubCtx && !liveSubCtx.anyActive && !hasProductList) return [];
    return available.filter((p) => {
      const catOk = doesProductMatchCategoryTarget(p, coupon, liveSubCtx);
      const prodOk = hasProductList
        ? doesProductMatchProductList(
            p,
            coupon.targetProductIds,
            coupon.targetProductId,
            coupon.targetProductHandle
          )
        : false;
      return catOk || prodOk;
    });
  }

  return available;
}

async function fetchActiveMarketingContext(eligibleProducts = [], now = new Date()) {
  const productIds = (eligibleProducts || []).map((p) => p._id).filter(Boolean);
  const [activeLaunchSales, activeAutoPromotions] = await Promise.all([
    productIds.length > 0
      ? LaunchSale.find({
          productId: { $in: productIds },
          status: { $nin: ['paused', 'expired'] },
          startDateTime: { $lte: now },
          endDateTime: { $gt: now },
        })
          .select('productId discountPercentage status startDateTime endDateTime')
          .lean()
      : Promise.resolve([]),
    Coupon.find({
      applicationMode: 'automatic',
      status: 'active',
      allowStacking: true,
      $or: [{ startDate: null }, { startDate: { $lte: now } }],
      $and: [{ $or: [{ expiryDate: null }, { expiryDate: { $gt: now } }] }],
    })
      .select('_id code discountType discountValue maxDiscountAmount maxDiscountType applicationMode status allowStacking startDate expiryDate')
      .lean(),
  ]);
  return { activeLaunchSales, activeAutoPromotions };
}

/**
 * GET /api/coupons/floating-offer
 * Public route: returns the single coupon with showAsFloatingOffer=true ONLY when eligible
 * and with honest dynamically verified marketing ranges.
 */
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

    if (
      coupon.usageLimit &&
      Number(coupon.usageLimit) > 0 &&
      (Number(coupon.usageCount) || 0) + (Number(coupon.reservedUsageCount) || 0) >=
        Number(coupon.usageLimit)
    ) {
      return sendFloatingOfferResponse(
        req,
        res,
        { success: true, active: false, reason: 'usage_limit_reached', data: null },
        nowMs
      );
    }

    const couponType = VALID_COUPON_TYPES.includes(coupon.couponType)
      ? coupon.couponType
      : 'cart_value';
    const isQuantityPromo = couponType === 'bogo' || couponType === 'tiered';
    const isFreeShippingOrNonDiscount =
      couponType === 'free_shipping' ||
      (couponType === 'custom' && ['free_shipping', 'none'].includes(coupon.discountType));
    const discVal = Number(coupon.discountValue) || 0;

    if (
      !isQuantityPromo &&
      !isFreeShippingOrNonDiscount &&
      (discVal <= 0 || (coupon.discountType === 'percentage' && discVal > 100))
    ) {
      return sendFloatingOfferResponse(
        req,
        res,
        { success: true, active: false, reason: 'invalid_value', data: null },
        nowMs
      );
    }

    let product = null;
    let category = null;

    if (couponType === 'product') {
      const eligibleProds = await resolveEligibleProductsForMarketing(coupon, now);
      if (eligibleProds.length === 0) {
        return sendFloatingOfferResponse(
          req,
          res,
          { success: true, active: false, reason: 'target_unavailable', data: null },
          nowMs
        );
      }
      const targetProd = eligibleProds[0];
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
      const liveSubCtx = await findLiveSubcategoryContextForCoupon(coupon);
      if (liveSubCtx && !liveSubCtx.anyActive) {
        return sendFloatingOfferResponse(
          req,
          res,
          { success: true, active: false, reason: 'target_unavailable', data: null },
          nowMs
        );
      }
      const liveSub = liveSubCtx?.primarySub || null;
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

    const eligibleProductsForSummary = await resolveEligibleProductsForMarketing(coupon, now);
    if ((couponType === 'category' || couponType === 'product') && eligibleProductsForSummary.length === 0) {
      return sendFloatingOfferResponse(
        req,
        res,
        { success: true, active: false, reason: 'target_unavailable', data: null },
        nowMs
      );
    }

    const marketingContext = await fetchActiveMarketingContext(eligibleProductsForSummary, now);
    const marketingSummary = computeHonestOfferSummary(coupon, {
      eligibleProducts: eligibleProductsForSummary,
      ...marketingContext,
      categoryName: category?.name || '',
      now,
    });

    if (isQuantityPromo && !marketingSummary) {
      return sendFloatingOfferResponse(
        req,
        res,
        { success: true, active: false, reason: 'target_unavailable', data: null },
        nowMs
      );
    }

    const hasDesign =
      couponType === 'custom' ||
      Boolean(coupon.customOfferDesign?.templateId || coupon.customOfferTemplate);

    const responsePayload = {
      success: true,
      active: true,
      data: {
        coupon: {
          _id: String(coupon._id),
          code: coupon.code,
          couponType,
          promotionCategory: inferPromotionCategory(coupon),
          applicationMode: coupon.applicationMode || 'code',
          customOfferTitle: String(coupon.customOfferTitle || '').trim(),
          customOfferDescription: String(coupon.customOfferDescription || '').trim(),
          customOfferTemplate: String(coupon.customOfferTemplate || '').trim(),
          customOfferDesign: hasDesign
            ? {
                templateId: String(coupon.customOfferDesign?.templateId || coupon.customOfferTemplate || '').trim(),
                bgColor: String(coupon.customOfferDesign?.bgColor || '').trim(),
                accentColor: String(coupon.customOfferDesign?.accentColor || '').trim(),
                textColor: String(coupon.customOfferDesign?.textColor || '').trim(),
                fontStyle: String(coupon.customOfferDesign?.fontStyle || '').trim(),
                layoutStyle: String(coupon.customOfferDesign?.layoutStyle || '').trim(),
                promoImage: String(coupon.customOfferDesign?.promoImage || '').trim(),
                promoImagePublicId: String(coupon.customOfferDesign?.promoImagePublicId || '').trim(),
                promoImageDisplayMode: String(coupon.customOfferDesign?.promoImageDisplayMode || '').trim(),
                promoImageWidth: Number(coupon.customOfferDesign?.promoImageWidth) || 0,
                promoImageHeight: Number(coupon.customOfferDesign?.promoImageHeight) || 0,
                promoImageSize: Number(coupon.customOfferDesign?.promoImageSize) || 0,
                promoImageFilename: String(coupon.customOfferDesign?.promoImageFilename || '').trim(),
              }
            : null,
          discountType: coupon.discountType,
          discountValue: discVal,
          shippingConfig: coupon.shippingConfig || null,
          minOrderValue: Math.max(0, Math.round(Number(coupon.minOrderValue) || 0)),
          maxDiscountAmount: coupon.maxDiscountAmount ? Math.round(Number(coupon.maxDiscountAmount)) : null,
          maxDiscountType: coupon.maxDiscountType || '',
          firstOrderOnly: Boolean(coupon.firstOrderOnly || couponType === 'first_order'),
          bogoConfig: couponType === 'bogo' ? coupon.bogoConfig : null,
          tieredConfig: couponType === 'tiered' ? coupon.tieredConfig : null,
          marketingHeadline: String(marketingSummary?.headline || coupon.marketingHeadline || '').trim(),
          marketingEyebrow: String(coupon.marketingEyebrow || '').trim(),
          marketingOffLabel: String(coupon.marketingOffLabel || '').trim(),
          eligibleCollectionLabel: String(coupon.eligibleCollectionLabel || '').trim(),
          marketingDisplayStyle: coupon.marketingDisplayStyle || 'flat',
          marketingConfig: coupon.marketingConfig || null,
          startDate: coupon.startDate || null,
          expiryDate: coupon.expiryDate || null,
        },
        product,
        category,
        marketingSummary,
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
 * Protected admin route: lists all coupons/promotions with usage & live status
 */
export const getAllCoupons = async (req, res) => {
  try {
    await connectDB();
    await publishDueScheduledProducts(new Date());
    const now = new Date();
    const [coupons, catalogProducts] = await Promise.all([
      Coupon.find()
        .populate('targetProductId', PRODUCT_MARKETING_SELECT)
        .populate('targetProductIds', PRODUCT_MARKETING_SELECT)
        .sort({ createdAt: -1 })
        .lean(),
      Product.find({
        isDeleted: { $ne: true },
        isActive: { $ne: false },
        inStock: { $ne: false },
      })
        .select(PRODUCT_MARKETING_SELECT)
        .limit(250)
        .lean(),
    ]);

    const availableCatalog = catalogProducts.filter((p) => isProductMarketingEligible(p, now));
    const sharedCtx = await fetchActiveMarketingContext(availableCatalog, now);
    const hasCategorySubs = coupons.some(
      (c) =>
        c.couponType === 'category' ||
        (Array.isArray(c.targetCategories) && c.targetCategories.length > 0) ||
        Boolean(c.targetCategorySlug || c.targetCategoryId)
    );
    const allSubs = hasCategorySubs ? await Subcategory.find({}).lean() : [];

    const formatted = coupons.map((c) => {
      const popProd = c.targetProductId && typeof c.targetProductId === 'object' ? c.targetProductId : null;
      const popProds = Array.isArray(c.targetProductIds)
        ? c.targetProductIds.filter((p) => p && typeof p === 'object')
        : [];
      const combinedProdTargets = popProds.length > 0 ? popProds : popProd ? [popProd] : [];

      const hasCatTarget =
        c.couponType === 'category' ||
        (Array.isArray(c.targetCategories) && c.targetCategories.length > 0) ||
        Boolean(c.targetCategorySlug || c.targetCategoryId);
      const hasProdTarget = c.couponType === 'product' || combinedProdTargets.length > 0;

      let eligibleForSummary = availableCatalog;
      let matchedCategoryName = c.targetCategoryName || '';
      if (hasProdTarget && !hasCatTarget) {
        eligibleForSummary = combinedProdTargets.filter((p) => isProductMarketingEligible(p, now));
      } else if (hasCatTarget) {
        const liveSubCtx = buildLiveSubcategoryContextFromList(c, allSubs);
        if (liveSubCtx?.primarySub?.label) matchedCategoryName = liveSubCtx.primarySub.label;
        const catMatches =
          liveSubCtx && !liveSubCtx.anyActive
            ? []
            : availableCatalog.filter((p) => doesProductMatchCategoryTarget(p, c, liveSubCtx));
        if (hasProdTarget) {
          const seenIds = new Set(catMatches.map((p) => String(p._id)));
          const extraProds = combinedProdTargets.filter(
            (p) => !seenIds.has(String(p._id)) && isProductMarketingEligible(p, now)
          );
          eligibleForSummary = [...catMatches, ...extraProds];
        } else {
          eligibleForSummary = catMatches;
        }
      }

      return {
        ...c,
        promotionCategory: inferPromotionCategory(c),
        applicationMode: c.applicationMode || 'code',
        targetProductId: popProd ? String(popProd._id) : c.targetProductId,
        targetProduct: popProd,
        targetProducts: popProds,
        targetProductIds: popProds.length > 0
          ? popProds.map((p) => String(p._id))
          : Array.isArray(c.targetProductIds)
          ? c.targetProductIds.map(String)
          : [],
        targetProductTitle: popProd?.title || c.targetProductTitle || '',
        liveStatus: computeLiveStatus(c, now),
        marketingSummary: computeHonestOfferSummary(c, {
          eligibleProducts: eligibleForSummary,
          ...sharedCtx,
          categoryName: matchedCategoryName,
          now,
        }),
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
 * POST /api/coupons/preview-marketing
 * Protected admin route: computes real server-verified marketing summary for an unsaved draft promotion
 */
export const previewCouponMarketing = async (req, res) => {
  try {
    await connectDB();
    const now = new Date();
    const body = req.body || {};
    const couponType = VALID_COUPON_TYPES.includes(body.couponType)
      ? body.couponType
      : 'cart_value';

    const allSubs = await Subcategory.find({}).lean().catch(() => []);
    const sanitizedCategories = await sanitizeCategoryTargets(body.targetCategories, body, allSubs);
    const rawProductIdCandidates = [
      ...(Array.isArray(body.targetProductIds) ? body.targetProductIds : []),
      ...(body.targetProductId ? [body.targetProductId] : []),
    ];
    const matchedProducts = await sanitizeProductIdList(rawProductIdCandidates);

    const draftCoupon = {
      _id: body._id || null,
      code: String(body.code || 'PREVIEW').trim().toUpperCase(),
      promotionCategory: VALID_PROMOTION_CATEGORIES.includes(body.promotionCategory)
        ? body.promotionCategory
        : '',
      applicationMode: body.applicationMode === 'automatic' ? 'automatic' : 'code',
      couponType,
      discountType: ['percentage', 'fixed', 'free_shipping', 'none'].includes(body.discountType)
        ? body.discountType
        : couponType === 'free_shipping'
        ? 'free_shipping'
        : 'percentage',
      discountValue: Number(body.discountValue) || 0,
      shippingConfig: body.shippingConfig || { applicableRegions: 'all' },
      customOfferTitle: String(body.customOfferTitle || '').trim().slice(0, 80),
      minOrderValue: Math.max(0, Number(body.minOrderValue) || 0),
      maxDiscountAmount:
        body.maxDiscountAmount !== null && body.maxDiscountAmount !== '' && body.maxDiscountAmount !== undefined
          ? Number(body.maxDiscountAmount)
          : null,
      maxDiscountType: ['percentage', 'fixed'].includes(body.maxDiscountType) ? body.maxDiscountType : '',
      firstOrderOnly: Boolean(body.firstOrderOnly || couponType === 'first_order'),
      allowStacking: Boolean(body.allowStacking),
      stackableWithAutoPromo: Boolean(body.stackableWithAutoPromo),
      marketingEyebrow: String(body.marketingEyebrow || '').trim().slice(0, 60),
      marketingOffLabel: String(body.marketingOffLabel || '').trim().slice(0, 24),
      eligibleCollectionLabel: String(body.eligibleCollectionLabel || '').trim().slice(0, 80),
      marketingDisplayStyle: ['auto', 'flat', 'upto'].includes(body.marketingDisplayStyle)
        ? body.marketingDisplayStyle
        : 'flat',
      marketingConfig:
        body.marketingConfig && typeof body.marketingConfig === 'object'
          ? sanitizeMarketingConfig(body.marketingConfig, body.marketingDisplayStyle)
          : undefined,
      targetCategories: sanitizedCategories,
      targetMainCategory: sanitizedCategories[0]?.mainCategory || body.targetMainCategory || '',
      targetCategoryId: sanitizedCategories[0]?.categoryId || body.targetCategoryId || '',
      targetCategorySlug: sanitizedCategories[0]?.categorySlug || body.targetCategorySlug || '',
      targetCategoryName: sanitizedCategories[0]?.categoryName || body.targetCategoryName || '',
      targetProductIds: matchedProducts.map((p) => p._id),
      targetProductId: matchedProducts[0]?._id || null,
      bogoConfig: body.bogoConfig || {},
      tieredConfig: body.tieredConfig || {},
    };

    const eligibleProducts = await resolveEligibleProductsForMarketing(draftCoupon, now);
    const marketingContext = await fetchActiveMarketingContext(eligibleProducts, now);
    const marketingSummary = computeHonestOfferSummary(draftCoupon, {
      eligibleProducts,
      ...marketingContext,
      categoryName: draftCoupon.targetCategoryName || '',
      now,
    });

    return res.status(200).json({
      success: true,
      data: {
        marketingSummary,
        eligibleCount: eligibleProducts.length,
        hasActiveLaunchSales: (marketingContext.activeLaunchSales || []).length > 0,
      },
    });
  } catch (error) {
    console.error('[Coupon Controller] Preview marketing error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to generate verified marketing preview.',
      error: error.message,
    });
  }
};

/**
 * POST /api/coupons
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
          ? `Promotion "${coupon.code}" created and set as the active Floating Offer.`
          : `Promotion "${coupon.code}" created successfully.`,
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
        message: 'Promotion code already exists.',
      });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to create promotion.',
      error: error.message,
    });
  }
};

/**
 * PUT /api/coupons/:id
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

      const previousPromoUrl = String(existing.customOfferDesign?.promoImage || '').trim();
      const previousPromoPublicId = String(existing.customOfferDesign?.promoImagePublicId || '').trim();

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

      // Remove previous Cloudinary promotional asset ONLY after DB update succeeds cleanly
      const nextPromoUrl = String(updatedCoupon.customOfferDesign?.promoImage || '').trim();
      const nextPromoPublicId = String(updatedCoupon.customOfferDesign?.promoImagePublicId || '').trim();
      if (
        (previousPromoPublicId && previousPromoPublicId !== nextPromoPublicId) ||
        (!previousPromoPublicId && previousPromoUrl && previousPromoUrl !== nextPromoUrl)
      ) {
        await cleanupPromotionImageIfUnreferenced({
          publicId: previousPromoPublicId,
          url: previousPromoUrl,
          excludeCouponId: updatedCoupon._id,
        });
      }

      return res.status(200).json({
        success: true,
        message: updatedCoupon.showAsFloatingOffer
          ? `Promotion "${updatedCoupon.code}" updated and set as the active Floating Offer.`
          : `Promotion "${updatedCoupon.code}" updated successfully.`,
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
        message: 'Promotion code already exists.',
      });
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to update promotion.',
      error: error.message,
    });
  }
};

/**
 * PATCH /api/coupons/:id/status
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
      message: `Promotion "${coupon.code}" ${coupon.status === 'active' ? 'activated' : 'paused'}.`,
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

    if (deleted.customOfferDesign?.promoImagePublicId || deleted.customOfferDesign?.promoImage) {
      await cleanupPromotionImageIfUnreferenced({
        publicId: deleted.customOfferDesign?.promoImagePublicId || '',
        url: deleted.customOfferDesign?.promoImage || '',
        excludeCouponId: deleted._id,
      });
    }

    return res.status(200).json({
      success: true,
      message: `Promotion "${deleted.code}" deleted successfully.`,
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
