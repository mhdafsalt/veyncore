/**
 * VEYNCORE Authoritative Promotion & Discount Evaluation Engine
 * Shared by backend Coupon model, Coupon controller, Order controller, and verification tests.
 * Supports:
 * - Legacy & Standard coupons: percentage, fixed, category, product, cart_value, custom, first_order
 * - Buy X Get Y (BOGO): B1G1, B2G1, B3G1, BXGY % off, BXGY fixed price, Buy More Save More
 * - Tiered Quantity / Subtotal discounts: dynamic configurable tiers (single highest tier wins)
 * - Usage restrictions, first-order checks, anti-double-counting & lowest-priced-free allocation
 */

import { computeInventorySummary } from '../utils/inventoryUtils.js';

export function hasMisleadingNumericClaim(rawText = '') {
  const text = String(rawText || '').trim();
  if (!text) return false;
  return (
    /\b\d+(?:\.\d+)?\s*%/i.test(text) ||
    /(?:₹|rs\.?|inr)\s*\d+/i.test(text) ||
    /\bup\s*to\s*\d+/i.test(text) ||
    /\bflat\s+\d+/i.test(text) ||
    /\bsave\s+\d+/i.test(text)
  );
}

export function computeMaxCapMetadata(couponDoc) {
  const rawCap = Number(couponDoc?.maxDiscountAmount);
  if (!Number.isFinite(rawCap) || rawCap <= 0) {
    return { hasCap: false, isPctCap: false, isFixedCap: false, capValue: 0, pillText: '', adminLabel: '' };
  }
  const capVal = Math.round(rawCap);
  const capType = String(couponDoc?.maxDiscountType || '').trim().toLowerCase();
  const isPctCap = capType === 'percentage' || (!capType && capVal <= 100);
  if (isPctCap) {
    return {
      hasCap: true,
      isPctCap: true,
      isFixedCap: false,
      capValue: capVal,
      pillText: `MAX CAP: ${capVal}%`,
      adminLabel: `Max ${capVal}% cap`,
    };
  }
  return {
    hasCap: true,
    isPctCap: false,
    isFixedCap: true,
    capValue: capVal,
    pillText: `MAX SAVINGS: ₹${capVal.toLocaleString('en-IN')}`,
    adminLabel: `Max ₹${capVal.toLocaleString('en-IN')} cap`,
  };
}

export const VALID_COUPON_TYPES = [
  'category',
  'product',
  'cart_value',
  'custom',
  'percentage',
  'fixed',
  'free_shipping',
  'first_order',
  'bogo',
  'tiered',
];

export const VALID_DISPLAY_MODES = ['off', 'upto', 'custom'];

export function resolveBackendDisplayMode(couponDoc, { isMultiTierRange = false } = {}) {
  const mc = couponDoc?.marketingConfig;
  const rawMode = String(mc?.displayMode || '').trim().toLowerCase();
  if (VALID_DISPLAY_MODES.includes(rawMode)) return rawMode;

  const rawFormat = String(mc?.displayFormat || '').trim().toLowerCase();
  if (rawFormat === 'custom_text' || rawFormat === 'free_shipping' || rawFormat === 'free_gift') {
    return 'custom';
  }
  if (typeof mc?.showUpTo === 'boolean') {
    return mc.showUpTo ? 'upto' : 'off';
  }
  const style = String(couponDoc?.marketingDisplayStyle || '').trim().toLowerCase();
  if (style === 'upto') return 'upto';
  if (style === 'flat') return 'off';
  if (isMultiTierRange) return 'upto';
  return 'off';
}

export function doesPromotionGrantFreeShipping(promo, { isKerala = null, pincode = '' } = {}) {
  if (!promo) return false;
  const isFreeShipPromo =
    promo.grantsFreeShipping === true ||
    promo.couponType === 'free_shipping' ||
    promo.discountType === 'free_shipping';
  if (!isFreeShipPromo) return false;

  const region = String(promo.shippingConfig?.applicableRegions || 'all')
    .trim()
    .toLowerCase();
  let resolvedKerala = typeof isKerala === 'boolean' ? isKerala : null;
  if (resolvedKerala === null && pincode) {
    const cleanPin = String(pincode).replace(/\s/g, '');
    if (/^[1-9][0-9]{5}$/.test(cleanPin)) {
      resolvedKerala = /^(67|68|69)/.test(cleanPin);
    }
  }
  if (resolvedKerala === null || region === 'all') return true;
  if (region === 'kerala') return resolvedKerala === true;
  if (region === 'outside_kerala') return resolvedKerala === false;
  return true;
}

export const VALID_PROMOTION_CATEGORIES = [
  '',
  'discount_coupon',
  'automatic_promotion',
  'quantity_promotion',
  'marketing_offer',
];

export const toCategorySlug = (str = '') =>
  String(str || '')
    .replace(/⚡|⚡️/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const toSingularSlug = (s = '') => {
  if (!s) return '';
  if (s.endsWith('ies')) return `${s.slice(0, -3)}y`;
  if (
    s.endsWith('es') &&
    (s.endsWith('shes') ||
      s.endsWith('ches') ||
      s.endsWith('xes') ||
      s.endsWith('zes') ||
      s.endsWith('sses') ||
      s.endsWith('tches'))
  ) {
    return s.slice(0, -2);
  }
  if (s.endsWith('s') && !s.endsWith('ss')) return s.slice(0, -1);
  return s;
};

export function extractSubcategorySlug(sub) {
  if (!sub) return '';
  if (sub.slug) {
    const slug = toCategorySlug(sub.slug);
    if (slug) return slug;
  }
  if (sub.href && typeof sub.href === 'string') {
    const match = sub.href.match(/[?&]category=([^&#]+)/i);
    if (match && match[1]) {
      try {
        const decoded = toCategorySlug(decodeURIComponent(match[1]));
        if (decoded && decoded !== 'all') return decoded;
      } catch (e) {}
    }
  }
  if (sub.label) {
    const labelSlug = toCategorySlug(sub.label);
    if (labelSlug) return labelSlug;
  }
  return toCategorySlug(sub.id || '');
}

const CATEGORY_ALIAS_GROUPS = [
  ['wide', 'wideleg', 'widefits'],
  ['baggy', 'baggies'],
  ['bootcut', 'boot'],
  ['straight', 'stright'],
  ['cargo', 'cargos'],
  ['cap', 'caps', 'capsheadwear', 'headwear'],
  ['chain', 'chains', 'chainshardware', 'hardware'],
  ['bag', 'bags', 'bagsutility'],
  ['shade', 'shades', 'shadeseyewear', 'eyewear'],
  ['watch', 'watches', 'timepiece', 'timepieces'],
  ['bracelet', 'bracelets'],
  ['top', 'tops', 'tee', 'tees'],
];

const expandAliases = (slug) => {
  if (!slug) return [];
  const singular = toSingularSlug(slug);
  const set = new Set([slug, singular].filter(Boolean));
  for (const group of CATEGORY_ALIAS_GROUPS) {
    if (group.includes(slug) || group.includes(singular)) {
      group.forEach((a) => set.add(a));
    }
  }
  return Array.from(set);
};

export const normalizePhoneDigits = (raw = '') => {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) return digits.slice(-10);
  if (digits.length > 10) return digits.slice(-10);
  return digits;
};

export const inferPromotionCategory = (couponDoc) => {
  if (!couponDoc) return 'discount_coupon';
  if (
    couponDoc.promotionCategory &&
    VALID_PROMOTION_CATEGORIES.includes(couponDoc.promotionCategory)
  ) {
    return couponDoc.promotionCategory;
  }
  if (couponDoc.couponType === 'bogo' || couponDoc.couponType === 'tiered') {
    return 'quantity_promotion';
  }
  if (couponDoc.applicationMode === 'automatic') {
    return 'automatic_promotion';
  }
  if (couponDoc.couponType === 'custom' && couponDoc.showAsFloatingOffer) {
    return 'marketing_offer';
  }
  return 'discount_coupon';
};

/**
 * Checks whether a resolved product matches a single category target descriptor.
 */
export function doesProductMatchCategoryDescriptor(product, target = {}, liveSubcategory = null) {
  if (!product) return false;
  const prodIsObject = Boolean(
    product.isObject || String(product.category || '').toUpperCase().includes('OBJECT')
  );
  const targetMain = String(
    liveSubcategory?.mainCategory || target.mainCategory || target.targetMainCategory || ''
  )
    .toUpperCase()
    .trim();

  if (targetMain === 'VEYN-OBJECTS' && !prodIsObject) return false;
  if (targetMain === 'VEYN-SELECTS' && prodIsObject) return false;

  const rawTargets = [
    target.categorySlug,
    target.targetCategorySlug,
    target.categoryName,
    target.targetCategoryName,
    liveSubcategory ? extractSubcategorySlug(liveSubcategory) : '',
    liveSubcategory?.label,
    liveSubcategory?.id,
  ]
    .map((v) => toCategorySlug(v))
    .filter(Boolean);

  if (rawTargets.length === 0) return false;

  const targetMatchSet = new Set();
  rawTargets.forEach((t) => {
    expandAliases(t).forEach((alias) => targetMatchSet.add(alias));
  });

  const prodFields = [product.subCategory, product.fit, product.swipeCategory]
    .map((v) => toCategorySlug(v))
    .filter(Boolean);

  for (const pf of prodFields) {
    if (targetMatchSet.has(pf) || targetMatchSet.has(toSingularSlug(pf))) {
      return true;
    }
  }

  if (prodFields.length === 0 && product.title) {
    const titleLower = String(product.title).toLowerCase();
    for (const t of rawTargets) {
      try {
        if (new RegExp(`\\b${t}\\b`, 'i').test(titleLower)) return true;
      } catch (e) {}
    }
  }

  return false;
}

const buildCategoryTargetLookupKey = (target = {}) => {
  const main = String(target?.mainCategory || target?.targetMainCategory || '')
    .toUpperCase()
    .trim();
  const slug = toCategorySlug(
    target?.categorySlug || target?.targetCategorySlug || target?.categoryName || target?.targetCategoryName || target?.categoryId || ''
  );
  return `${main}::${slug}`;
};

const resolveLiveSubForCategoryTarget = (target, liveSubcategoryContext) => {
  if (!liveSubcategoryContext) return liveSubcategoryContext; // preserves null or undefined
  if (liveSubcategoryContext._isCategoryTargetContext) {
    const key = buildCategoryTargetLookupKey(target);
    if (liveSubcategoryContext.statusByKey instanceof Map && liveSubcategoryContext.statusByKey.has(key)) {
      return liveSubcategoryContext.statusByKey.get(key);
    }
    const slugOnly = toCategorySlug(target?.categorySlug || target?.categoryName || '');
    if (slugOnly && Array.isArray(liveSubcategoryContext.matchedSubs)) {
      return (
        liveSubcategoryContext.matchedSubs.find((s) => extractSubcategorySlug(s) === slugOnly) || null
      );
    }
    return undefined;
  }
  return liveSubcategoryContext;
};

export function doesProductMatchCategoryTarget(product, couponDoc, liveSubcategory = null) {
  if (!product || !couponDoc) return false;

  const targets =
    Array.isArray(couponDoc.targetCategories) && couponDoc.targetCategories.length > 0
      ? couponDoc.targetCategories
      : [
          {
            mainCategory: couponDoc.targetMainCategory,
            categoryId: couponDoc.targetCategoryId,
            categorySlug: couponDoc.targetCategorySlug,
            categoryName: couponDoc.targetCategoryName,
          },
        ];

  return targets.some((target) => {
    const resolvedSub = resolveLiveSubForCategoryTarget(target, liveSubcategory);
    if (resolvedSub === null || resolvedSub?.active === false) {
      return false;
    }
    return doesProductMatchCategoryDescriptor(product, target, resolvedSub);
  });
}

export function doesProductMatchProductList(
  product,
  productIds = [],
  singleId = null,
  singleHandle = '',
  extraHandles = []
) {
  if (!product) return false;
  const itemIdStr = product._id ? String(product._id) : '';
  const itemHandleLower = String(product.handle || '').trim().toLowerCase();

  if (Array.isArray(productIds) && productIds.length > 0) {
    const idSet = new Set();
    const populatedHandles = new Set();
    for (const entry of productIds) {
      if (!entry) continue;
      if (typeof entry === 'object' && entry.handle) {
        populatedHandles.add(String(entry.handle).trim().toLowerCase());
      }
      const idVal = String(entry?._id || entry || '').trim();
      if (idVal) idSet.add(idVal);
    }
    if (itemIdStr && idSet.has(itemIdStr)) return true;
    if (itemHandleLower && populatedHandles.has(itemHandleLower)) return true;
  }

  const targetIdStr = singleId ? String(singleId?._id || singleId).trim() : '';
  const targetHandleLower = String(singleHandle || '').trim().toLowerCase();
  if (targetIdStr && itemIdStr && targetIdStr === itemIdStr) return true;
  if (targetHandleLower && itemHandleLower && targetHandleLower === itemHandleLower) return true;
  if (Array.isArray(extraHandles) && extraHandles.length > 0 && itemHandleLower) {
    for (const h of extraHandles) {
      if (String(h || '').trim().toLowerCase() === itemHandleLower) return true;
    }
  }
  return false;
}

function getEntryLineTotal(entry) {
  if (!entry) return 0;
  const qty = Math.max(1, Number(entry.quantity) || 1);
  if (Number.isFinite(Number(entry.itemTotal)) && Number(entry.itemTotal) > 0) {
    return Math.round(Number(entry.itemTotal));
  }
  const baseUnit = Number(entry.basePrice ?? entry.unitPrice ?? 0) || 0;
  const accTotal = Number(entry.accessoriesTotal || 0) || 0;
  if (accTotal > 0 || entry.basePrice !== undefined) {
    return Math.round(baseUnit * qty + accTotal);
  }
  return Math.round(Math.max(0, Number(entry.unitPrice) || 0) * qty);
}

function getEntryProductUnitPrice(entry) {
  if (!entry) return 0;
  if (Number.isFinite(Number(entry.basePrice)) && Number(entry.basePrice) > 0) {
    return Math.round(Number(entry.basePrice));
  }
  const qty = Math.max(1, Number(entry.quantity) || 1);
  const lineTotal = getEntryLineTotal(entry);
  const accTotal = Number(entry.accessoriesTotal || 0) || 0;
  if (accTotal > 0 && lineTotal >= accTotal) {
    return Math.round((lineTotal - accTotal) / qty);
  }
  return Math.round(Math.max(0, Number(entry.unitPrice) || 0));
}

function doesEntryMatchScope(
  entry,
  scope,
  couponDoc,
  { liveSubcategory = null, customCategories = null, customProductIds = null } = {}
) {
  if (!entry?.product) return false;
  if (scope === 'all' || !scope) return true;
  if (scope === 'category') {
    const catList =
      Array.isArray(customCategories) && customCategories.length > 0
        ? customCategories
        : null;
    if (catList) {
      return catList.some((c) => {
        const subForTarget = resolveLiveSubForCategoryTarget(
          c,
          liveSubcategory?._isCategoryTargetContext ? liveSubcategory : null
        );
        if (subForTarget === null || subForTarget?.active === false) return false;
        return doesProductMatchCategoryDescriptor(entry.product, c, subForTarget);
      });
    }
    return doesProductMatchCategoryTarget(entry.product, couponDoc, liveSubcategory);
  }
  if (scope === 'products') {
    const pids =
      Array.isArray(customProductIds) && customProductIds.length > 0
        ? customProductIds
        : couponDoc.targetProductIds;
    return doesProductMatchProductList(
      entry.product,
      pids,
      couponDoc.targetProductId,
      couponDoc.targetProductHandle
    );
  }
  return false;
}

/**
 * Evaluates a percentage or numeric cap against a base subtotal cleanly.
 * Supports explicit maxDiscountType ('fixed' | 'percentage') while preserving
 * backward compatibility for legacy docs where maxDiscountType is empty ('').
 */
export function applyMaxDiscountCap(rawDiscount, eligibleSubtotal, couponDoc, overrideCap = null, overrideCapType = '') {
  const capValRaw = overrideCap !== null ? overrideCap : couponDoc?.maxDiscountAmount;
  const maxCapValue =
    capValRaw !== null && capValRaw !== undefined && Number(capValRaw) > 0
      ? Math.round(Number(capValRaw))
      : null;

  if (maxCapValue === null) return rawDiscount;

  const capType = String(overrideCapType || couponDoc?.maxDiscountType || '').trim();
  const usePercentageCap =
    capType === 'percentage'
      ? true
      : capType === 'fixed'
      ? false
      : maxCapValue <= 100;

  const maxCapAmount = usePercentageCap
    ? Math.round((eligibleSubtotal * Math.min(100, maxCapValue)) / 100)
    : maxCapValue;

  return Math.min(rawDiscount, Math.max(0, maxCapAmount));
}

/**
 * Computes Buy X Get Y (BOGO / BXGY) discount across resolved cart entries.
 * Never counts the same unit twice, never double-discounts accessories,
 * and always rewards the lowest-priced eligible reward unit by default.
 */
function evaluateBogoPromotion(couponDoc, resolvedItems, { liveSubcategory, now } = {}) {
  const cfg = couponDoc.bogoConfig || {};
  const buyQuantity = Math.max(1, Math.round(Number(cfg.buyQuantity) || 1));
  const getQuantity = Math.max(1, Math.round(Number(cfg.getQuantity) || 1));
  const rewardType = ['free', 'percentage_discount', 'fixed_price', 'fixed_discount'].includes(
    cfg.rewardType
  )
    ? cfg.rewardType
    : 'free';
  const rewardValue =
    rewardType === 'free' ? 100 : Math.max(0, Number(cfg.rewardValue) || 0);
  const sameProductRequired = Boolean(cfg.sameProductRequired);
  const maxRewardQuantity =
    cfg.maxRewardQuantity !== null &&
    cfg.maxRewardQuantity !== undefined &&
    Number(cfg.maxRewardQuantity) > 0
      ? Math.round(Number(cfg.maxRewardQuantity))
      : null;
  const qualifyingScope = ['all', 'category', 'products'].includes(cfg.qualifyingScope)
    ? cfg.qualifyingScope
    : couponDoc.targetProductIds?.length || couponDoc.targetProductId
    ? 'products'
    : couponDoc.targetCategorySlug || couponDoc.targetCategories?.length
    ? 'category'
    : 'all';
  const rewardScope = ['same_as_qualifying', 'all', 'category', 'products'].includes(
    cfg.rewardScope
  )
    ? cfg.rewardScope
    : 'same_as_qualifying';

  // Expand line items into discrete physical units for accurate pairing & anti-double-counting
  const units = [];
  resolvedItems.forEach((entry, itemIndex) => {
    if (!entry?.product) return;
    const qty = Math.max(1, Math.round(Number(entry.quantity) || 1));
    const unitPrice = getEntryProductUnitPrice(entry);
    const isQualifying = doesEntryMatchScope(entry, qualifyingScope, couponDoc, { liveSubcategory });
    const isReward =
      rewardScope === 'same_as_qualifying'
        ? isQualifying
        : doesEntryMatchScope(entry, rewardScope, couponDoc, {
            liveSubcategory: rewardScope === 'category' ? liveSubcategory : null,
            customCategories: cfg.rewardCategories,
            customProductIds: cfg.rewardProductIds,
          });

    for (let u = 0; u < qty; u++) {
      units.push({
        uid: `${itemIndex}:${u}`,
        productId: String(entry.product._id || ''),
        handle: String(entry.product.handle || ''),
        title: String(entry.product.title || entry.title || ''),
        colorName: String(entry.colorName || ''),
        size: String(entry.size || ''),
        unitPrice,
        isQualifying,
        isReward,
      });
    }
  });

  const qualifyingUnits = units.filter((u) => u.isQualifying);
  const rewardPoolUnits = units.filter((u) => u.isReward);

  if (qualifyingUnits.length === 0) {
    return {
      ok: false,
      reason: 'no_matching_qualifying',
      message: `Add eligible items for "${couponDoc.code}" (${buyQuantity} required).`,
    };
  }

  let selectedRewardUnits = [];
  let qualifyingCountUsed = 0;

  if (sameProductRequired) {
    // Group strictly by productId (supports variants & multiple sizes of same product)
    const groups = new Map();
    for (const u of units) {
      if (!u.isQualifying && !u.isReward) continue;
      if (!groups.has(u.productId)) groups.set(u.productId, []);
      groups.get(u.productId).push(u);
    }

    const cycleSize = buyQuantity + getQuantity;
    const allGroupRewards = [];

    for (const groupUnits of groups.values()) {
      const eligible = groupUnits.filter((u) => u.isQualifying && u.isReward);
      const cycles = Math.floor(eligible.length / cycleSize);
      if (cycles <= 0) continue;

      // Reserve highest-priced units as qualifying purchases; lowest-priced become rewards
      const asc = [...eligible].sort((a, b) => a.unitPrice - b.unitPrice);
      const rewardsForProduct = cycles * getQuantity;
      qualifyingCountUsed += cycles * buyQuantity;
      allGroupRewards.push(...asc.slice(0, rewardsForProduct));
    }

    allGroupRewards.sort((a, b) => a.unitPrice - b.unitPrice);
    selectedRewardUnits =
      maxRewardQuantity !== null
        ? allGroupRewards.slice(0, maxRewardQuantity)
        : allGroupRewards;
  } else if (rewardScope === 'same_as_qualifying') {
    const cycleSize = buyQuantity + getQuantity;
    const pool = [...qualifyingUnits].sort((a, b) => a.unitPrice - b.unitPrice);
    const cycles = Math.floor(pool.length / cycleSize);
    if (cycles > 0) {
      let rewardCount = cycles * getQuantity;
      if (maxRewardQuantity !== null) {
        rewardCount = Math.min(rewardCount, maxRewardQuantity);
      }
      qualifyingCountUsed = Math.min(pool.length - rewardCount, cycles * buyQuantity);
      selectedRewardUnits = pool.slice(0, rewardCount);
    }
  } else {
    // Separate qualifying and reward pools: satisfy buyQuantity first using non-reward qualifying units,
    // then remaining highest-priced shared units, leaving lowest-priced reward units available.
    const usedForQualifying = new Set();
    const rewardIdSet = new Set(rewardPoolUnits.map((u) => u.uid));
    const pureQualifying = qualifyingUnits.filter((u) => !rewardIdSet.has(u.uid));
    const sharedUnits = qualifyingUnits
      .filter((u) => rewardIdSet.has(u.uid))
      .sort((a, b) => b.unitPrice - a.unitPrice);

    // Iteratively allocate sets (B qualifying -> G reward) so no unit is ever reused
    const ascReward = [...rewardPoolUnits].sort((a, b) => a.unitPrice - b.unitPrice);
    const chosenRewards = [];
    let pureIdx = 0;
    let sharedIdx = 0;

    while (true) {
      if (maxRewardQuantity !== null && chosenRewards.length >= maxRewardQuantity) break;

      // Can we claim buyQuantity unused qualifying units and at least 1 unused reward unit?
      const nextQualifying = [];
      let pCursor = pureIdx;
      let sCursor = sharedIdx;
      while (nextQualifying.length < buyQuantity && pCursor < pureQualifying.length) {
        nextQualifying.push(pureQualifying[pCursor++]);
      }
      while (nextQualifying.length < buyQuantity && sCursor < sharedUnits.length) {
        const cand = sharedUnits[sCursor++];
        if (!chosenRewards.some((r) => r.uid === cand.uid) && !usedForQualifying.has(cand.uid)) {
          nextQualifying.push(cand);
        }
      }
      if (nextQualifying.length < buyQuantity) break;

      const tempQualSet = new Set(usedForQualifying);
      nextQualifying.forEach((u) => tempQualSet.add(u.uid));

      const availableRewards = ascReward.filter(
        (u) => !tempQualSet.has(u.uid) && !chosenRewards.some((r) => r.uid === u.uid)
      );
      if (availableRewards.length === 0) break;

      const takeCount =
        maxRewardQuantity !== null
          ? Math.min(getQuantity, availableRewards.length, maxRewardQuantity - chosenRewards.length)
          : Math.min(getQuantity, availableRewards.length);
      if (takeCount <= 0) break;

      pureIdx = pCursor;
      sharedIdx = sCursor;
      nextQualifying.forEach((u) => usedForQualifying.add(u.uid));
      chosenRewards.push(...availableRewards.slice(0, takeCount));
    }

    qualifyingCountUsed = usedForQualifying.size;
    selectedRewardUnits = chosenRewards;
  }

  if (selectedRewardUnits.length === 0) {
    const needed = Math.max(1, buyQuantity + getQuantity - qualifyingUnits.length);
    return {
      ok: false,
      reason: 'min_quantity',
      message:
        qualifyingUnits.length < buyQuantity
          ? `Add ${buyQuantity - qualifyingUnits.length} more eligible item(s) to unlock "${couponDoc.code}".`
          : `Add ${needed} more eligible item(s) to receive your Buy ${buyQuantity} Get ${getQuantity} reward.`,
    };
  }

  // Group reward units into item breakdown rows
  const rewardGrouped = new Map();
  let totalDiscount = 0;

  for (const rUnit of selectedRewardUnits) {
    let unitSavings = 0;
    if (rewardType === 'free') {
      unitSavings = rUnit.unitPrice;
    } else if (rewardType === 'percentage_discount') {
      unitSavings = Math.round((rUnit.unitPrice * Math.min(100, rewardValue)) / 100);
    } else if (rewardType === 'fixed_price') {
      unitSavings = Math.max(0, rUnit.unitPrice - Math.round(rewardValue));
    } else if (rewardType === 'fixed_discount') {
      unitSavings = Math.min(rUnit.unitPrice, Math.round(rewardValue));
    }
    totalDiscount += unitSavings;

    const groupKey = `${rUnit.productId}|${rUnit.colorName}|${rUnit.size}|${unitSavings}`;
    if (!rewardGrouped.has(groupKey)) {
      rewardGrouped.set(groupKey, {
        productId: rUnit.productId || null,
        title: rUnit.title,
        handle: rUnit.handle,
        colorName: rUnit.colorName,
        size: rUnit.size,
        quantity: 0,
        unitPrice: rUnit.unitPrice,
        discountPerUnit: unitSavings,
        totalSavings: 0,
      });
    }
    const g = rewardGrouped.get(groupKey);
    g.quantity += 1;
    g.totalSavings += unitSavings;
  }

  const eligibleSubtotal = Math.round(
    qualifyingUnits.reduce((s, u) => s + u.unitPrice, 0)
  );
  const cappedDiscount = applyMaxDiscountCap(totalDiscount, eligibleSubtotal, couponDoc);
  const finalDiscount = Math.min(eligibleSubtotal, Math.max(0, cappedDiscount));

  const freeQuantity =
    rewardType === 'free' ? selectedRewardUnits.length : 0;

  return {
    ok: true,
    eligibleSubtotal,
    discountAmount: finalDiscount,
    freeQuantity,
    rewardQuantity: selectedRewardUnits.length,
    qualifyingQuantity: qualifyingCountUsed || qualifyingUnits.length,
    rewardItems: Array.from(rewardGrouped.values()),
    eligibleItems: resolvedItems
      .filter((e) => doesEntryMatchScope(e, qualifyingScope, couponDoc, { liveSubcategory }))
      .map((e) => ({
        productId: e.product?._id || null,
        title: e.product?.title || e.title || '',
        handle: e.product?.handle || '',
        quantity: Math.max(1, Number(e.quantity) || 1),
        unitPrice: getEntryProductUnitPrice(e),
        lineTotal: getEntryLineTotal(e),
      })),
    rulesSummary: `Buy ${buyQuantity} Get ${getQuantity} (${rewardType === 'free' ? 'Free lowest eligible' : rewardType === 'percentage_discount' ? `${rewardValue}% OFF` : rewardType === 'fixed_price' ? `At ₹${rewardValue}` : `₹${rewardValue} OFF`})`,
  };
}

/**
 * Evaluates Tiered Quantity or Subtotal promotions cleanly (picks ONLY single best matching tier).
 */
function evaluateTieredPromotion(couponDoc, resolvedItems, { liveSubcategory } = {}) {
  const cfg = couponDoc.tieredConfig || {};
  const tierBasis = cfg.tierBasis === 'subtotal' ? 'subtotal' : 'quantity';
  const tierScope = ['all', 'category', 'products'].includes(cfg.tierScope)
    ? cfg.tierScope
    : couponDoc.targetProductIds?.length || couponDoc.targetProductId
    ? 'products'
    : couponDoc.targetCategorySlug || couponDoc.targetCategories?.length
    ? 'category'
    : 'all';
  const rawTiers = Array.isArray(cfg.tiers) ? cfg.tiers : [];
  const validTiers = rawTiers
    .filter((t) => Number(t?.minThreshold) > 0 && Number(t?.discountValue) > 0)
    .sort((a, b) => Number(b.minThreshold) - Number(a.minThreshold));

  if (validTiers.length === 0) {
    return { ok: false, reason: 'invalid_value', message: 'Tiered promotion has no valid tiers configured.' };
  }

  const matchedEntries = resolvedItems.filter((entry) =>
    doesEntryMatchScope(entry, tierScope, couponDoc, { liveSubcategory })
  );

  if (matchedEntries.length === 0) {
    return {
      ok: false,
      reason: 'no_matching_eligible',
      message: `Add eligible items to qualify for tiered promotion "${couponDoc.code}".`,
    };
  }

  const eligibleQty = matchedEntries.reduce(
    (s, e) => s + Math.max(1, Math.round(Number(e.quantity) || 1)),
    0
  );
  const eligibleSubtotal = Math.round(
    matchedEntries.reduce((s, e) => s + getEntryLineTotal(e), 0)
  );
  const metric = tierBasis === 'subtotal' ? eligibleSubtotal : eligibleQty;

  // Single highest matching tier only (no stacking)
  const matchedTier = validTiers.find((t) => metric >= Number(t.minThreshold)) || null;
  if (!matchedTier) {
    const lowestTier = validTiers[validTiers.length - 1];
    const diff = Number(lowestTier.minThreshold) - metric;
    return {
      ok: false,
      reason: tierBasis === 'subtotal' ? 'min_order' : 'min_quantity',
      message:
        tierBasis === 'subtotal'
          ? `Add ₹${diff.toLocaleString('en-IN')} more in eligible items to unlock ${lowestTier.label || 'tier discount'}.`
          : `Add ${diff} more eligible item(s) to unlock ${lowestTier.discountType === 'percentage' ? `${lowestTier.discountValue}% OFF` : `₹${lowestTier.discountValue} OFF`}.`,
    };
  }

  const tierPctOrFixed = Number(matchedTier.discountValue) || 0;
  let rawDiscount =
    matchedTier.discountType === 'fixed'
      ? Math.round(tierPctOrFixed)
      : Math.round((eligibleSubtotal * Math.min(100, tierPctOrFixed)) / 100);

  rawDiscount = applyMaxDiscountCap(
    rawDiscount,
    eligibleSubtotal,
    couponDoc,
    matchedTier.maxDiscountAmount ?? couponDoc.maxDiscountAmount
  );
  const discountAmount = Math.min(eligibleSubtotal, Math.max(0, rawDiscount));

  const tierDesc =
    matchedTier.label ||
    (tierBasis === 'quantity'
      ? `Buy ${matchedTier.minThreshold}+ → ${matchedTier.discountType === 'percentage' ? `${tierPctOrFixed}% OFF` : `₹${tierPctOrFixed} OFF`}`
      : `Spend ₹${matchedTier.minThreshold}+ → ${matchedTier.discountType === 'percentage' ? `${tierPctOrFixed}% OFF` : `₹${tierPctOrFixed} OFF`}`);

  return {
    ok: true,
    eligibleSubtotal,
    discountAmount,
    matchedTier,
    eligibleItems: matchedEntries.map((e) => ({
      productId: e.product?._id || null,
      title: e.product?.title || e.title || '',
      handle: e.product?.handle || '',
      quantity: Math.max(1, Number(e.quantity) || 1),
      unitPrice: getEntryProductUnitPrice(e),
      lineTotal: getEntryLineTotal(e),
    })),
    rewardItems: [],
    freeQuantity: 0,
    rulesSummary: tierDesc,
  };
}

/**
 * Unified server-authoritative evaluation entry point across all promotion types.
 */
export function evaluateCouponAgainstVerifiedItems(
  couponDoc,
  resolvedItems = [],
  {
    liveSubcategory = undefined,
    liveTargetProduct = undefined,
    liveTargetProducts = undefined,
    fallbackSubtotal = null,
    usageContext = null,
    pincode = '',
    isKerala = null,
    now = new Date(),
  } = {}
) {
  const computedSubtotalFromItems = Array.isArray(resolvedItems)
    ? resolvedItems.reduce((sum, entry) => sum + getEntryLineTotal(entry), 0)
    : 0;

  const cartSubtotal =
    Array.isArray(resolvedItems) && resolvedItems.length > 0
      ? Math.round(computedSubtotalFromItems)
      : Math.max(0, Math.round(Number(fallbackSubtotal) || 0));

  const buildFail = (reason, message, extras = {}) => ({
    valid: false,
    reason,
    code: couponDoc ? String(couponDoc.code || '').trim().toUpperCase() : '',
    couponType: couponDoc?.couponType || '',
    promotionCategory: inferPromotionCategory(couponDoc),
    applicationMode: couponDoc?.applicationMode || 'code',
    discountAmount: 0,
    eligibleSubtotal: extras.eligibleSubtotal ?? 0,
    cartSubtotal,
    finalSubtotal: cartSubtotal,
    freeQuantity: 0,
    rewardItems: [],
    eligibleItems: [],
    message,
    ...extras,
  });

  if (!couponDoc) {
    return buildFail('not_found', 'Invalid coupon code. Please check and try again.');
  }

  const code = String(couponDoc.code || '').trim().toUpperCase();
  const couponType = VALID_COUPON_TYPES.includes(couponDoc.couponType)
    ? couponDoc.couponType
    : 'cart_value';

  if (couponDoc.status !== 'active') {
    return buildFail('paused', `Promotion "${code}" is currently paused.`);
  }

  if (couponDoc.startDate) {
    const start = new Date(couponDoc.startDate);
    if (!isNaN(start.getTime()) && now < start) {
      return buildFail('not_started', `Promotion "${code}" is not active yet.`);
    }
  }

  if (couponDoc.expiryDate) {
    const expiry = new Date(couponDoc.expiryDate);
    if (!isNaN(expiry.getTime()) && now > expiry) {
      return buildFail('expired', `Promotion "${code}" has expired.`);
    }
  }

  // Usage & customer restrictions checked server-side via usageContext
  if (usageContext) {
    const usageLimit =
      couponDoc.usageLimit !== null && couponDoc.usageLimit !== undefined
        ? Number(couponDoc.usageLimit)
        : null;
    if (usageLimit !== null && usageLimit > 0) {
      const committed = Math.max(0, Number(couponDoc.usageCount) || 0);
      const reserved = Math.max(0, Number(usageContext.activeReservedCount ?? couponDoc.reservedUsageCount) || 0);
      if (committed + reserved >= usageLimit) {
        return buildFail('usage_limit_reached', `Coupon "${code}" has reached its maximum usage limit.`);
      }
    }

    const perCustomerLimit =
      couponDoc.perCustomerLimit !== null && couponDoc.perCustomerLimit !== undefined
        ? Number(couponDoc.perCustomerLimit)
        : null;
    if (
      perCustomerLimit !== null &&
      perCustomerLimit > 0 &&
      typeof usageContext.customerUsageCount === 'number' &&
      usageContext.customerUsageCount >= perCustomerLimit
    ) {
      return buildFail(
        'customer_limit_reached',
        `You have already used coupon "${code}" the maximum allowed number of times.`
      );
    }

    if (
      (couponDoc.firstOrderOnly || couponType === 'first_order') &&
      usageContext.hasPriorNonCancelledOrder === true
    ) {
      return buildFail(
        'first_order_only',
        `Coupon "${code}" is valid only on your first VEYNCORE order.`
      );
    }

    if (Array.isArray(couponDoc.allowedCustomerPhones) && couponDoc.allowedCustomerPhones.length > 0) {
      const normalized = normalizePhoneDigits(usageContext.customerPhone || '');
      const allowedSet = new Set(
        couponDoc.allowedCustomerPhones.map((p) => normalizePhoneDigits(p)).filter(Boolean)
      );
      if (!normalized || !allowedSet.has(normalized)) {
        return buildFail(
          'customer_not_eligible',
          `Coupon "${code}" is restricted to eligible customer accounts.`
        );
      }
    }
  }

  if (cartSubtotal <= 0) {
    return buildFail('empty_cart', 'Add items to your cart before applying a coupon code.');
  }

  const minOrderValue = Math.max(0, Math.round(Number(couponDoc.minOrderValue) || 0));
  let targetCategoryName =
    couponDoc.targetCategoryName ||
    couponDoc.targetCategories?.[0]?.categoryName ||
    couponDoc.targetCategorySlug ||
    '';
  if (Array.isArray(couponDoc.targetCategories) && couponDoc.targetCategories.length > 1) {
    const catNames = couponDoc.targetCategories
      .map((tc) => String(tc?.categoryName || tc?.categorySlug || '').replace(/⚡|⚡️/g, '').trim())
      .filter(Boolean);
    if (catNames.length > 1) {
      targetCategoryName = catNames.slice(0, 3).join(', ') + (catNames.length > 3 ? ' & more' : '');
    }
  }
  const targetProductHandles = Array.from(
    new Set([
      ...(Array.isArray(liveTargetProducts) ? liveTargetProducts.map((p) => String(p?.handle || '').trim().toLowerCase()) : []),
      ...(liveTargetProduct?.handle ? [String(liveTargetProduct.handle).trim().toLowerCase()] : []),
      ...(couponDoc.targetProductHandle ? [String(couponDoc.targetProductHandle).trim().toLowerCase()] : []),
    ].filter(Boolean))
  );
  let targetProductTitle =
    (Array.isArray(liveTargetProducts) && liveTargetProducts.length > 1
      ? liveTargetProducts.map((p) => p?.title).filter(Boolean).slice(0, 2).join(', ') +
        (liveTargetProducts.length > 2 ? ` (+${liveTargetProducts.length - 2} more)` : '')
      : liveTargetProduct?.title || couponDoc.targetProductTitle || '');
  const customOfferTitle = String(couponDoc.customOfferTitle || '').trim();
  const customOfferDescription = String(couponDoc.customOfferDescription || '').trim();

  // Branch A: Buy X Get Y (BOGO)
  if (couponType === 'bogo') {
    if (!Array.isArray(resolvedItems) || resolvedItems.length === 0) {
      return buildFail('missing_items', 'Cart items are required to evaluate Buy X Get Y offers.');
    }
    if (minOrderValue > 0 && cartSubtotal < minOrderValue) {
      return buildFail(
        'min_order',
        `Minimum cart subtotal of ₹${minOrderValue.toLocaleString('en-IN')} is required for "${code}".`,
        { minOrderValue }
      );
    }
    const bogoRes = evaluateBogoPromotion(couponDoc, resolvedItems, { liveSubcategory, now });
    if (!bogoRes.ok) {
      return buildFail(bogoRes.reason, bogoRes.message);
    }
    const finalSubtotal = Math.max(0, cartSubtotal - bogoRes.discountAmount);
    return {
      valid: true,
      code,
      couponType: 'bogo',
      promotionCategory: inferPromotionCategory(couponDoc),
      applicationMode: couponDoc.applicationMode || 'code',
      customOfferTitle,
      customOfferDescription,
      discountType: 'fixed',
      discountValue: bogoRes.discountAmount,
      minOrderValue,
      maxDiscountAmount: couponDoc.maxDiscountAmount ?? null,
      maxDiscountType: couponDoc.maxDiscountType || '',
      targetMainCategory: couponDoc.targetMainCategory || '',
      targetCategoryId: couponDoc.targetCategoryId || '',
      targetCategorySlug: couponDoc.targetCategorySlug || '',
      targetCategoryName,
      targetProductId: couponDoc.targetProductId ? String(couponDoc.targetProductId) : '',
      targetProductHandle: couponDoc.targetProductHandle || '',
      targetProductTitle,
      eligibleSubtotal: bogoRes.eligibleSubtotal,
      cartSubtotal,
      discountAmount: bogoRes.discountAmount,
      finalSubtotal,
      freeQuantity: bogoRes.freeQuantity,
      rewardQuantity: bogoRes.rewardQuantity,
      qualifyingQuantity: bogoRes.qualifyingQuantity,
      rewardItems: bogoRes.rewardItems,
      eligibleItems: bogoRes.eligibleItems,
      rulesSummary: bogoRes.rulesSummary,
      allowStacking: Boolean(couponDoc.allowStacking),
      stackableWithAutoPromo: Boolean(couponDoc.stackableWithAutoPromo),
      label: `${customOfferTitle || bogoRes.rulesSummary} – Save ₹${bogoRes.discountAmount.toLocaleString('en-IN')}`,
      message: `Offer "${code}" applied! ${bogoRes.freeQuantity > 0 ? `${bogoRes.freeQuantity} free item(s) — ` : ''}You save ₹${bogoRes.discountAmount.toLocaleString('en-IN')}.`,
    };
  }

  // Branch B: Tiered Quantity / Subtotal Promotion
  if (couponType === 'tiered') {
    if (!Array.isArray(resolvedItems) || resolvedItems.length === 0) {
      return buildFail('missing_items', 'Cart items are required to evaluate tiered discounts.');
    }
    if (minOrderValue > 0 && cartSubtotal < minOrderValue) {
      return buildFail(
        'min_order',
        `Minimum cart subtotal of ₹${minOrderValue.toLocaleString('en-IN')} is required for "${code}".`,
        { minOrderValue }
      );
    }
    const tierRes = evaluateTieredPromotion(couponDoc, resolvedItems, { liveSubcategory });
    if (!tierRes.ok) {
      return buildFail(tierRes.reason, tierRes.message);
    }
    const finalSubtotal = Math.max(0, cartSubtotal - tierRes.discountAmount);
    return {
      valid: true,
      code,
      couponType: 'tiered',
      promotionCategory: inferPromotionCategory(couponDoc),
      applicationMode: couponDoc.applicationMode || 'code',
      customOfferTitle,
      customOfferDescription,
      discountType: tierRes.matchedTier.discountType || 'percentage',
      discountValue: Number(tierRes.matchedTier.discountValue) || 0,
      minOrderValue,
      maxDiscountAmount:
        tierRes.matchedTier.maxDiscountAmount ?? couponDoc.maxDiscountAmount ?? null,
      maxDiscountType: couponDoc.maxDiscountType || '',
      targetMainCategory: couponDoc.targetMainCategory || '',
      targetCategoryId: couponDoc.targetCategoryId || '',
      targetCategorySlug: couponDoc.targetCategorySlug || '',
      targetCategoryName,
      targetProductId: couponDoc.targetProductId ? String(couponDoc.targetProductId) : '',
      targetProductHandle: couponDoc.targetProductHandle || '',
      targetProductTitle,
      eligibleSubtotal: tierRes.eligibleSubtotal,
      cartSubtotal,
      discountAmount: tierRes.discountAmount,
      finalSubtotal,
      freeQuantity: 0,
      rewardItems: [],
      eligibleItems: tierRes.eligibleItems,
      rulesSummary: tierRes.rulesSummary,
      allowStacking: Boolean(couponDoc.allowStacking),
      stackableWithAutoPromo: Boolean(couponDoc.stackableWithAutoPromo),
      label: `${customOfferTitle || 'Tiered Offer'} (${tierRes.rulesSummary})`,
      message: `Offer "${code}" applied (${tierRes.rulesSummary})! You save ₹${tierRes.discountAmount.toLocaleString('en-IN')}.`,
    };
  }

  // Branch C: Free Shipping & Non-Discount Custom Promotions, plus Standard/Targeted Coupons
  const isFreeShippingPromo =
    couponType === 'free_shipping' ||
    (couponType === 'custom' && couponDoc.discountType === 'free_shipping');
  const isNonDiscountCustom =
    couponType === 'custom' && couponDoc.discountType === 'none';

  const effectiveDiscountType = isFreeShippingPromo
    ? 'free_shipping'
    : isNonDiscountCustom
    ? 'none'
    : couponDoc.discountType === 'fixed'
    ? 'fixed'
    : couponDoc.discountType === 'percentage'
    ? 'percentage'
    : couponType === 'fixed'
    ? 'fixed'
    : 'percentage';
  const discountValue =
    isFreeShippingPromo || isNonDiscountCustom ? 0 : Number(couponDoc.discountValue) || 0;
  if (
    !isFreeShippingPromo &&
    !isNonDiscountCustom &&
    (discountValue <= 0 ||
      (effectiveDiscountType === 'percentage' && discountValue > 100))
  ) {
    return buildFail('invalid_value', 'This coupon configuration is invalid.');
  }

  let eligibleSubtotal = 0;
  let matchedEntries = [];

  const primaryLiveSub = liveSubcategory?._isCategoryTargetContext
    ? liveSubcategory.primarySub
    : liveSubcategory;
  const isCategoryTargetUnavailable = liveSubcategory?._isCategoryTargetContext
    ? !liveSubcategory.anyActive
    : liveSubcategory === null || liveSubcategory?.active === false;

  if (couponType === 'category') {
    if (isCategoryTargetUnavailable) {
      return buildFail(
        'target_unavailable',
        `Target category "${targetCategoryName || 'selected'}" for coupon "${code}" is currently unavailable.`
      );
    }
    if (!Array.isArray(couponDoc.targetCategories) || couponDoc.targetCategories.length <= 1) {
      if (primaryLiveSub?.label) {
        targetCategoryName = String(primaryLiveSub.label).replace(/⚡|⚡️/g, '').trim();
      }
    }
    if (!Array.isArray(resolvedItems) || resolvedItems.length === 0) {
      return buildFail(
        'missing_items',
        'Cart product details are required to validate this category coupon.'
      );
    }

    matchedEntries = resolvedItems.filter(
      (entry) =>
        entry?.product && doesProductMatchCategoryTarget(entry.product, couponDoc, liveSubcategory)
    );
    eligibleSubtotal = Math.round(
      matchedEntries.reduce((sum, entry) => sum + getEntryLineTotal(entry), 0)
    );

    if (eligibleSubtotal <= 0) {
      return buildFail(
        'no_matching_category',
        `Coupon "${code}" applies only to ${targetCategoryName} products (${couponDoc.targetMainCategory || 'selected category'}).`,
        { targetCategoryName }
      );
    }

    if (minOrderValue > 0 && eligibleSubtotal < minOrderValue) {
      return buildFail(
        'min_order',
        `Add ₹${(minOrderValue - eligibleSubtotal).toLocaleString('en-IN')} more of ${targetCategoryName} items (min ₹${minOrderValue.toLocaleString('en-IN')}) for "${code}".`,
        { minOrderValue, targetCategoryName, eligibleSubtotal }
      );
    }
  } else if (couponType === 'product') {
    const productTargets =
      Array.isArray(couponDoc.targetProductIds) && couponDoc.targetProductIds.length > 0
        ? couponDoc.targetProductIds
        : couponDoc.targetProductId
        ? [couponDoc.targetProductId]
        : [];

    const checkList = Array.isArray(liveTargetProducts) && liveTargetProducts.length > 0
      ? liveTargetProducts
      : liveTargetProduct
      ? [liveTargetProduct]
      : [];

    const hasExplicitUnavailable =
      liveTargetProduct === null && checkList.length === 0;
    const anyAvailable = checkList.some(
      (p) =>
        p &&
        p.isDeleted !== true &&
        p.isActive !== false &&
        p.inStock !== false &&
        (p.stock === undefined || Number(p.stock) > 0)
    );

    if (hasExplicitUnavailable || (checkList.length > 0 && !anyAvailable)) {
      return buildFail(
        'target_unavailable',
        `The target product(s) for coupon "${code}" are currently unavailable.`
      );
    }

    if (!Array.isArray(resolvedItems) || resolvedItems.length === 0) {
      return buildFail(
        'missing_items',
        'Cart product details are required to validate this product coupon.'
      );
    }

    matchedEntries = resolvedItems.filter((entry) =>
      doesProductMatchProductList(
        entry?.product,
        productTargets,
        couponDoc.targetProductId,
        couponDoc.targetProductHandle,
        targetProductHandles
      )
    );
    eligibleSubtotal = Math.round(
      matchedEntries.reduce((sum, entry) => sum + getEntryLineTotal(entry), 0)
    );

    if (eligibleSubtotal <= 0) {
      return buildFail(
        'no_matching_product',
        `Coupon "${code}" applies only to "${targetProductTitle || 'the selected product(s)'}".`,
        { targetProductTitle }
      );
    }

    if (minOrderValue > 0 && eligibleSubtotal < minOrderValue) {
      return buildFail(
        'min_order',
        `Minimum ₹${minOrderValue.toLocaleString('en-IN')} of "${targetProductTitle || 'eligible items'}" required for "${code}".`,
        { minOrderValue, targetProductTitle, eligibleSubtotal }
      );
    }
  } else if (couponType === 'cart_value') {
    eligibleSubtotal = cartSubtotal;
    matchedEntries = Array.isArray(resolvedItems) ? resolvedItems : [];
    if (minOrderValue <= 0 || eligibleSubtotal < minOrderValue) {
      return buildFail(
        'min_order',
        `Minimum cart subtotal of ₹${minOrderValue.toLocaleString('en-IN')} is required for "${code}".`,
        { minOrderValue, eligibleSubtotal }
      );
    }
  } else {
    // custom, percentage, fixed, first_order
    const hasScopedCategory =
      (Array.isArray(couponDoc.targetCategories) && couponDoc.targetCategories.length > 0) ||
      Boolean(couponDoc.targetCategorySlug || couponDoc.targetCategoryId);
    const hasScopedProduct =
      (Array.isArray(couponDoc.targetProductIds) && couponDoc.targetProductIds.length > 0) ||
      Boolean(couponDoc.targetProductId || couponDoc.targetProductHandle);

    if (hasScopedCategory || hasScopedProduct) {
      if (hasScopedCategory && !hasScopedProduct && isCategoryTargetUnavailable) {
        return buildFail(
          'target_unavailable',
          `Target category "${targetCategoryName || 'selected'}" for coupon "${code}" is currently unavailable.`
        );
      }
      if (!Array.isArray(resolvedItems) || resolvedItems.length === 0) {
        return buildFail(
          'missing_items',
          'Cart product details are required to validate this coupon.'
        );
      }
      matchedEntries = resolvedItems.filter((entry) => {
        if (!entry?.product) return false;
        const catOk = hasScopedCategory
          ? doesProductMatchCategoryTarget(entry.product, couponDoc, liveSubcategory)
          : false;
        const prodOk = hasScopedProduct
          ? doesProductMatchProductList(
              entry.product,
              couponDoc.targetProductIds,
              couponDoc.targetProductId,
              couponDoc.targetProductHandle,
              targetProductHandles
            )
          : false;
        return catOk || prodOk;
      });
      eligibleSubtotal = Math.round(
        matchedEntries.reduce((sum, entry) => sum + getEntryLineTotal(entry), 0)
      );
      if (eligibleSubtotal <= 0) {
        return buildFail(
          'no_matching_eligible',
          `Coupon "${code}" applies only to selected eligible products or collections.`,
          { targetCategoryName, targetProductTitle }
        );
      }
    } else {
      eligibleSubtotal = cartSubtotal;
      matchedEntries = Array.isArray(resolvedItems) ? resolvedItems : [];
    }

    if (minOrderValue > 0 && eligibleSubtotal < minOrderValue) {
      return buildFail(
        'min_order',
        (hasScopedCategory || hasScopedProduct)
          ? `Minimum eligible subtotal of ₹${minOrderValue.toLocaleString('en-IN')} is required for "${code}" (currently ₹${eligibleSubtotal.toLocaleString('en-IN')}).`
          : `Minimum eligible subtotal of ₹${minOrderValue.toLocaleString('en-IN')} is required for "${code}".`,
        { minOrderValue, eligibleSubtotal, customOfferTitle }
      );
    }
  }

  // Branch C1: Free Shipping Return (does NOT calculate % or ₹ product discount)
  if (isFreeShippingPromo) {
    const applicableRegions = ['all', 'outside_kerala', 'kerala'].includes(
      couponDoc.shippingConfig?.applicableRegions
    )
      ? couponDoc.shippingConfig.applicableRegions
      : 'all';

    let resolvedIsKerala = typeof isKerala === 'boolean' ? isKerala : null;
    if (resolvedIsKerala === null && pincode) {
      const cleanPin = String(pincode).replace(/\s/g, '');
      if (/^[1-9][0-9]{5}$/.test(cleanPin)) {
        resolvedIsKerala = /^(67|68|69)/.test(cleanPin);
      }
    }

    if (applicableRegions === 'kerala' && resolvedIsKerala === false) {
      return buildFail(
        'region_not_eligible',
        `Free shipping coupon "${code}" applies only to Kerala pincodes.`
      );
    }

    const regionLabel =
      applicableRegions === 'outside_kerala'
        ? 'Outside Kerala Delivery'
        : applicableRegions === 'kerala'
        ? 'Kerala Delivery'
        : 'All India Delivery';
    const shippingLabel =
      minOrderValue > 0
        ? `Free Shipping (${regionLabel}, Min ₹${minOrderValue.toLocaleString('en-IN')})`
        : `Free Shipping (${regionLabel})`;

    return {
      valid: true,
      code,
      couponType,
      promotionCategory: inferPromotionCategory(couponDoc),
      applicationMode: couponDoc.applicationMode || 'code',
      customOfferTitle,
      customOfferDescription,
      discountType: 'free_shipping',
      discountValue: 0,
      minOrderValue,
      maxDiscountAmount: null,
      maxDiscountType: '',
      grantsFreeShipping: true,
      shippingConfig: { applicableRegions },
      targetMainCategory: couponDoc.targetMainCategory || '',
      targetCategoryId: couponDoc.targetCategoryId || '',
      targetCategorySlug:
        primaryLiveSub ? extractSubcategorySlug(primaryLiveSub) : couponDoc.targetCategorySlug || '',
      targetCategoryName,
      targetCategories: Array.isArray(couponDoc.targetCategories) ? couponDoc.targetCategories : [],
      targetProductId: couponDoc.targetProductId ? String(couponDoc.targetProductId) : '',
      targetProductIds: Array.isArray(couponDoc.targetProductIds)
        ? couponDoc.targetProductIds.map((id) => String(id?._id || id))
        : [],
      targetProductHandle: liveTargetProduct?.handle || couponDoc.targetProductHandle || '',
      targetProductHandles,
      targetProductTitle,
      firstOrderOnly: Boolean(couponDoc.firstOrderOnly),
      allowStacking: Boolean(couponDoc.allowStacking),
      stackableWithAutoPromo: Boolean(couponDoc.stackableWithAutoPromo),
      eligibleSubtotal,
      cartSubtotal,
      discountAmount: 0,
      finalSubtotal: cartSubtotal,
      freeQuantity: 0,
      rewardItems: [],
      eligibleItems: matchedEntries.map((e) => ({
        productId: e.product?._id || null,
        title: e.product?.title || e.title || '',
        handle: e.product?.handle || '',
        quantity: Math.max(1, Number(e.quantity) || 1),
        unitPrice: getEntryProductUnitPrice(e),
        lineTotal: getEntryLineTotal(e),
      })),
      rulesSummary: shippingLabel,
      label: shippingLabel,
      message: `Free shipping unlocked with "${code}"! Delivery fees will be waived where applicable at checkout.`,
    };
  }

  // Branch C2: Non-Discount Custom Campaign Promotion
  if (isNonDiscountCustom) {
    const customLabel = customOfferTitle || 'Custom Promotional Offer';
    return {
      valid: true,
      code,
      couponType: 'custom',
      promotionCategory: inferPromotionCategory(couponDoc),
      applicationMode: couponDoc.applicationMode || 'code',
      customOfferTitle,
      customOfferDescription,
      discountType: 'none',
      discountValue: 0,
      minOrderValue,
      maxDiscountAmount: null,
      maxDiscountType: '',
      isNonDiscountCustom: true,
      grantsFreeShipping: false,
      targetMainCategory: couponDoc.targetMainCategory || '',
      targetCategoryId: couponDoc.targetCategoryId || '',
      targetCategorySlug:
        primaryLiveSub ? extractSubcategorySlug(primaryLiveSub) : couponDoc.targetCategorySlug || '',
      targetCategoryName,
      targetCategories: Array.isArray(couponDoc.targetCategories) ? couponDoc.targetCategories : [],
      targetProductId: couponDoc.targetProductId ? String(couponDoc.targetProductId) : '',
      targetProductIds: Array.isArray(couponDoc.targetProductIds)
        ? couponDoc.targetProductIds.map((id) => String(id?._id || id))
        : [],
      targetProductHandle: liveTargetProduct?.handle || couponDoc.targetProductHandle || '',
      targetProductHandles,
      targetProductTitle,
      firstOrderOnly: Boolean(couponDoc.firstOrderOnly),
      allowStacking: Boolean(couponDoc.allowStacking),
      stackableWithAutoPromo: Boolean(couponDoc.stackableWithAutoPromo),
      eligibleSubtotal,
      cartSubtotal,
      discountAmount: 0,
      finalSubtotal: cartSubtotal,
      freeQuantity: 0,
      rewardItems: [],
      eligibleItems: matchedEntries.map((e) => ({
        productId: e.product?._id || null,
        title: e.product?.title || e.title || '',
        handle: e.product?.handle || '',
        quantity: Math.max(1, Number(e.quantity) || 1),
        unitPrice: getEntryProductUnitPrice(e),
        lineTotal: getEntryLineTotal(e),
      })),
      rulesSummary: customLabel,
      label: customLabel,
      message: `Promotion "${code}" (${customLabel}) applied!`,
    };
  }

  const maxCapValue =
    couponDoc.maxDiscountAmount !== null &&
    couponDoc.maxDiscountAmount !== undefined &&
    Number(couponDoc.maxDiscountAmount) > 0
      ? Math.round(Number(couponDoc.maxDiscountAmount))
      : null;

  let rawDiscount =
    effectiveDiscountType === 'percentage'
      ? Math.round((eligibleSubtotal * discountValue) / 100)
      : Math.round(discountValue);

  rawDiscount = applyMaxDiscountCap(rawDiscount, eligibleSubtotal, couponDoc);

  const discountAmount = Math.min(eligibleSubtotal, Math.max(0, rawDiscount));
  const finalSubtotal = Math.max(0, cartSubtotal - discountAmount);

  const discountRateText =
    effectiveDiscountType === 'percentage'
      ? `${discountValue}%`
      : `₹${Math.round(discountValue).toLocaleString('en-IN')}`;

  let label = '';
  if (couponType === 'category') {
    label = `Category Discount – ${targetCategoryName} – ${discountRateText}`;
  } else if (couponType === 'product') {
    label = `Product Discount – ${targetProductTitle || 'Selected Items'} – ${discountRateText}`;
  } else if (couponType === 'first_order') {
    label = `Welcome / First Order – ${discountRateText}`;
  } else if (couponType === 'custom') {
    label = customOfferTitle
      ? `${customOfferTitle} – ${discountRateText}`
      : `Custom Offer – ${discountRateText}`;
  } else if (couponType === 'percentage' || couponType === 'fixed') {
    label = minOrderValue > 0
      ? `Storewide Offer – Min ₹${minOrderValue.toLocaleString('en-IN')} – ${discountRateText}`
      : `Storewide Offer – ${discountRateText}`;
  } else {
    label = `Cart Value Discount – Minimum ₹${minOrderValue.toLocaleString('en-IN')} – ${discountRateText}`;
  }

  return {
    valid: true,
    code,
    couponType,
    promotionCategory: inferPromotionCategory(couponDoc),
    applicationMode: couponDoc.applicationMode || 'code',
    customOfferTitle: couponType === 'custom' ? customOfferTitle : '',
    customOfferDescription: couponType === 'custom' ? customOfferDescription : '',
    discountType: effectiveDiscountType,
    discountValue,
    minOrderValue,
    maxDiscountAmount: maxCapValue,
    maxDiscountType: couponDoc.maxDiscountType || '',
    targetMainCategory: couponDoc.targetMainCategory || '',
    targetCategoryId: couponDoc.targetCategoryId || '',
    targetCategorySlug:
      primaryLiveSub ? extractSubcategorySlug(primaryLiveSub) : couponDoc.targetCategorySlug || '',
    targetCategoryName,
    targetCategories: Array.isArray(couponDoc.targetCategories) ? couponDoc.targetCategories : [],
    targetProductId: couponDoc.targetProductId ? String(couponDoc.targetProductId) : '',
    targetProductIds: Array.isArray(couponDoc.targetProductIds)
      ? couponDoc.targetProductIds.map((id) => String(id?._id || id))
      : [],
    targetProductHandle: liveTargetProduct?.handle || couponDoc.targetProductHandle || '',
    targetProductHandles,
    targetProductTitle,
    firstOrderOnly: Boolean(couponDoc.firstOrderOnly || couponType === 'first_order'),
    allowStacking: Boolean(couponDoc.allowStacking),
    stackableWithAutoPromo: Boolean(couponDoc.stackableWithAutoPromo),
    eligibleSubtotal,
    cartSubtotal,
    discountAmount,
    finalSubtotal,
    freeQuantity: 0,
    rewardItems: [],
    eligibleItems: matchedEntries.map((e) => ({
      productId: e.product?._id || null,
      title: e.product?.title || e.title || '',
      handle: e.product?.handle || '',
      quantity: Math.max(1, Number(e.quantity) || 1),
      unitPrice: getEntryProductUnitPrice(e),
      lineTotal: getEntryLineTotal(e),
    })),
    rulesSummary: label,
    label,
    message: `Coupon "${code}" applied! You save ₹${discountAmount.toLocaleString('en-IN')}.`,
  };
}

/**
 * Computes an honest storefront promotional summary (including genuine "UP TO X% OFF"
 * only when mathematically verified across live active/available products/tiers).
 */
const isMarketingProductAvailable = (p, now = new Date()) => {
  if (!p || p.isDeleted === true || p.isActive === false || p.inStock === false) return false;
  if (p.publishStatus === 'draft' || p.publishStatus === 'archived') return false;
  if (p.publishStatus === 'scheduled' && p.scheduledPublishAt) {
    const pubMs = new Date(p.scheduledPublishAt).getTime();
    if (Number.isFinite(pubMs) && pubMs > now.getTime()) return false;
  }
  const hasRichInventory =
    Boolean(p.inventoryMode) ||
    (Array.isArray(p.sizeVariants) && p.sizeVariants.length > 0) ||
    (Array.isArray(p.colorVariants) && p.colorVariants.length > 0);
  if (hasRichInventory) {
    const summary = computeInventorySummary(p);
    return Boolean(summary.inStock && summary.totalAvailableStock > 0);
  }
  if (p.availableStock !== undefined && Number(p.availableStock) <= 0) return false;
  if (p.stock !== undefined && Number(p.stock) <= 0) return false;
  return true;
};

const getCleanSupportingLabel = (couponDoc, { defaultLabel = 'ON ELIGIBLE ORDERS', categoryName = '' } = {}) => {
  const customCol = String(couponDoc?.eligibleCollectionLabel || '').trim();
  if (customCol && !hasMisleadingNumericClaim(customCol)) {
    return customCol.toUpperCase();
  }
  if (categoryName) {
    return `ON ${String(categoryName).trim().toUpperCase()}`;
  }
  const type = couponDoc?.couponType;
  if (couponDoc?.firstOrderOnly || type === 'first_order') {
    return 'FIRST ORDER EXCLUSIVE';
  }
  return defaultLabel;
};

export function computeHonestOfferSummary(
  couponDoc,
  {
    eligibleProducts = [],
    activeLaunchSales = [],
    activeAutoPromotions = [],
    categoryName = '',
    now = new Date(),
  } = {}
) {
  if (!couponDoc) return null;
  const evalNow = now instanceof Date ? now : new Date(now);
  const type = VALID_COUPON_TYPES.includes(couponDoc.couponType)
    ? couponDoc.couponType
    : 'cart_value';

  const availableProducts = Array.isArray(eligibleProducts)
    ? eligibleProducts.filter((p) => isMarketingProductAvailable(p, evalNow))
    : [];

  const capMeta = computeMaxCapMetadata(couponDoc);
  const displayMode = resolveBackendDisplayMode(couponDoc, {
    isMultiTierRange: type === 'tiered',
  });
  const customDisplayText = String(couponDoc.marketingConfig?.customDisplayText || '').trim();

  const activeSaleByProdId = new Map();
  if (Array.isArray(activeLaunchSales)) {
    for (const sale of activeLaunchSales) {
      if (!sale || !sale.productId) continue;
      if (sale.status === 'paused' || sale.status === 'expired') continue;
      if (sale.startDateTime && new Date(sale.startDateTime) > evalNow) continue;
      if (sale.endDateTime && new Date(sale.endDateTime) <= evalNow) continue;
      const pct = Number(sale.discountPercentage) || 0;
      if (pct > 0 && !activeSaleByProdId.has(String(sale.productId))) {
        activeSaleByProdId.set(String(sale.productId), Math.min(100, pct));
      }
    }
  }

  if (type === 'free_shipping' || (type === 'custom' && couponDoc.discountType === 'free_shipping')) {
    const customHeadline =
      displayMode === 'custom' && customDisplayText ? customDisplayText : 'FREE SHIPPING';
    return {
      displayKind: 'free_shipping',
      displayMode,
      headline: customHeadline,
      heroMainText: customHeadline,
      heroUnitText: '',
      isUpTo: false,
      grantsFreeShipping: true,
      maxCapText: '',
      eligibleProductCount: availableProducts.length,
      hasAvailableTargets: availableProducts.length > 0,
      hasActiveSaleStack: false,
      verifiedSource: 'server_verified',
      supportingText: getCleanSupportingLabel(couponDoc, {
        categoryName,
        defaultLabel:
          Number(couponDoc.minOrderValue) > 0
            ? `ON ORDERS ABOVE ₹${Math.round(Number(couponDoc.minOrderValue)).toLocaleString('en-IN')}`
            : 'NO DELIVERY CHARGE AT CHECKOUT',
      }),
    };
  }

  if (type === 'custom' && couponDoc.discountType === 'none') {
    const customHeadline =
      customDisplayText ||
      String(couponDoc.customOfferTitle || '').trim() ||
      'SPECIAL OFFER';
    return {
      displayKind: 'custom',
      displayMode: 'custom',
      headline: customHeadline,
      heroMainText: customHeadline,
      heroUnitText: '',
      isUpTo: false,
      isNonDiscountCustom: true,
      maxCapText: '',
      eligibleProductCount: availableProducts.length,
      hasAvailableTargets: availableProducts.length > 0,
      hasActiveSaleStack: false,
      verifiedSource: 'server_verified',
      supportingText: getCleanSupportingLabel(couponDoc, {
        categoryName,
        defaultLabel: 'CURATED CAMPAIGN OFFER',
      }),
    };
  }

  if (type === 'tiered') {
    const tiers = (couponDoc.tieredConfig?.tiers || []).filter(
      (t) => Number(t?.discountValue) > 0 && Number(t?.minThreshold) > 0
    );
    if (tiers.length === 0) return null;
    const pctTiers = tiers.filter((t) => t.discountType !== 'fixed');
    const fixedTiers = tiers.filter((t) => t.discountType === 'fixed');
    const hasScopedTargets =
      couponDoc.tieredConfig?.tierScope && couponDoc.tieredConfig.tierScope !== 'all';
    if (hasScopedTargets && availableProducts.length === 0) return null;

    const sortedByThresh = [...tiers].sort((a, b) => Number(a.minThreshold) - Number(b.minThreshold));
    const tierBasis = couponDoc.tieredConfig?.tierBasis === 'subtotal' ? 'subtotal' : 'quantity';
    const serializedTiers = sortedByThresh.map((t) => ({
      minThreshold: Number(t.minThreshold),
      discountType: t.discountType === 'fixed' ? 'fixed' : 'percentage',
      discountValue: Number(t.discountValue),
      label: String(t.label || '').trim(),
    }));

    if (pctTiers.length > 0) {
      const rawMaxPct = Math.min(100, Math.max(...pctTiers.map((t) => Number(t.discountValue) || 0)));
      const rawMinPct = Math.min(100, Math.min(...pctTiers.map((t) => Number(t.discountValue) || 0)));
      const maxPct = rawMaxPct;
      const minPct = rawMinPct;
      const minThresh = Number(sortedByThresh[0].minThreshold);
      const isCustomMode = displayMode === 'custom' && Boolean(customDisplayText);
      const isRange = displayMode === 'upto';
      const headline = isCustomMode
        ? customDisplayText
        : isRange
        ? `UP TO ${maxPct}%`
        : `${maxPct}% OFF`;
      return {
        displayKind: isCustomMode ? 'custom' : isRange ? 'up_to_percentage' : 'percentage',
        displayMode,
        headline,
        heroMainText: isCustomMode ? customDisplayText : `${maxPct}`,
        heroUnitText: isCustomMode ? '' : isRange ? '%' : '% OFF',
        isUpTo: isRange,
        minPercentage: minPct,
        maxPercentage: maxPct,
        tierBasis,
        tierItems: serializedTiers,
        maxCapText: capMeta.pillText,
        eligibleProductCount: availableProducts.length,
        hasAvailableTargets: availableProducts.length > 0,
        verifiedSource: 'server_verified',
        supportingText: getCleanSupportingLabel(couponDoc, {
          categoryName,
          defaultLabel:
            tierBasis === 'subtotal'
              ? `SPEND ₹${minThresh.toLocaleString('en-IN')}+ FOR TIERED SAVINGS`
              : `BUY ${minThresh}+ ITEMS TO UNLOCK TIERS`,
        }),
      };
    }

    const fixedVals = fixedTiers.map((t) => Math.round(Number(t.discountValue) || 0));
    const maxFixed = Math.max(...fixedVals);
    const minFixed = Math.min(...fixedVals);
    const isCustomMode = displayMode === 'custom' && Boolean(customDisplayText);
    const isRange = displayMode === 'upto';
    const headline = isCustomMode
      ? customDisplayText
      : isRange
      ? `UP TO ₹${maxFixed.toLocaleString('en-IN')}`
      : `₹${maxFixed.toLocaleString('en-IN')} OFF`;
    return {
      displayKind: isCustomMode ? 'custom' : isRange ? 'up_to_fixed' : 'fixed',
      displayMode,
      headline,
      heroMainText: isCustomMode ? customDisplayText : `₹${maxFixed.toLocaleString('en-IN')}`,
      heroUnitText: isCustomMode ? '' : isRange ? '' : 'OFF',
      isUpTo: isRange,
      minFixed,
      maxFixed,
      tierBasis,
      tierItems: serializedTiers,
      maxCapText: capMeta.pillText,
      eligibleProductCount: availableProducts.length,
      hasAvailableTargets: availableProducts.length > 0,
      verifiedSource: 'server_verified',
      supportingText: getCleanSupportingLabel(couponDoc, {
        categoryName,
        defaultLabel: 'TIERED VOLUME SAVINGS',
      }),
    };
  }

  if (type === 'bogo') {
    const cfg = couponDoc.bogoConfig || {};
    const buyQty = Math.max(1, Number(cfg.buyQuantity) || 1);
    const getQty = Math.max(1, Number(cfg.getQuantity) || 1);
    const rewardType = cfg.rewardType || 'free';
    const rewardVal = Number(cfg.rewardValue) || 0;
    const hasScopedTargets =
      (cfg.qualifyingScope && cfg.qualifyingScope !== 'all') ||
      (cfg.rewardScope && cfg.rewardScope !== 'same_as_qualifying' && cfg.rewardScope !== 'all');
    if (hasScopedTargets && availableProducts.length === 0) return null;

    const baseBogo = {
      displayKind: 'bogo',
      isUpTo: false,
      bogoSummary: {
        buyQuantity: buyQty,
        getQuantity: getQty,
        rewardType,
        rewardValue: rewardVal,
        sameProductRequired: Boolean(cfg.sameProductRequired),
      },
      maxCapText: capMeta.pillText,
      eligibleProductCount: availableProducts.length,
      hasAvailableTargets: availableProducts.length > 0,
      verifiedSource: 'server_verified',
    };

    if (displayMode === 'custom' && customDisplayText) {
      return {
        ...baseBogo,
        displayMode: 'custom',
        headline: customDisplayText,
        heroMainText: customDisplayText,
        heroUnitText: '',
        supportingText: getCleanSupportingLabel(couponDoc, {
          categoryName,
          defaultLabel: `BUY ${buyQty} GET ${getQty}`,
        }),
      };
    }

    if (rewardType === 'free') {
      return {
        ...baseBogo,
        headline: `BUY ${buyQty} GET ${getQty} FREE`,
        heroMainText: `B${buyQty}G${getQty}`,
        heroUnitText: 'FREE',
        supportingText: getCleanSupportingLabel(couponDoc, {
          categoryName,
          defaultLabel: cfg.sameProductRequired
            ? 'ON IDENTICAL QUALIFYING ITEMS'
            : 'LOWEST-PRICED ELIGIBLE ITEM FREE',
        }),
      };
    }
    if (rewardType === 'percentage_discount') {
      return {
        ...baseBogo,
        headline: `BUY ${buyQty} GET ${getQty} AT ${rewardVal}% OFF`,
        heroMainText: `${rewardVal}`,
        heroUnitText: '% OFF',
        supportingText: getCleanSupportingLabel(couponDoc, {
          categoryName,
          defaultLabel: `BUY ${buyQty}, SAVE ${rewardVal}% ON ${getQty}`,
        }),
      };
    }
    if (rewardType === 'fixed_price') {
      return {
        ...baseBogo,
        headline: `BUY ${buyQty} GET ${getQty} AT ₹${Math.round(rewardVal).toLocaleString('en-IN')}`,
        heroMainText: `₹${Math.round(rewardVal).toLocaleString('en-IN')}`,
        heroUnitText: 'REWARD',
        supportingText: getCleanSupportingLabel(couponDoc, {
          categoryName,
          defaultLabel: `BUY ${buyQty}, GET ${getQty} FOR ₹${Math.round(rewardVal).toLocaleString('en-IN')}`,
        }),
      };
    }
    return {
      ...baseBogo,
      headline: `BUY ${buyQty} GET ₹${Math.round(rewardVal).toLocaleString('en-IN')} OFF`,
      heroMainText: `₹${Math.round(rewardVal).toLocaleString('en-IN')}`,
      heroUnitText: 'OFF',
      supportingText: getCleanSupportingLabel(couponDoc, {
        categoryName,
        defaultLabel: `ON ${getQty} REWARD ITEM${getQty > 1 ? 'S' : ''}`,
      }),
    };
  }

  const val = Math.max(0, Number(couponDoc.discountValue) || 0);
  const stackableAutos =
    couponDoc.applicationMode !== 'automatic' && couponDoc.stackableWithAutoPromo === true && Array.isArray(activeAutoPromotions)
      ? activeAutoPromotions.filter(
          (ap) =>
            ap &&
            String(ap._id || '') !== String(couponDoc._id || '') &&
            ap.applicationMode === 'automatic' &&
            ap.status === 'active' &&
            ap.allowStacking === true &&
            (!ap.startDate || new Date(ap.startDate) <= evalNow) &&
            (!ap.expiryDate || new Date(ap.expiryDate) > evalNow)
        )
      : [];

  if (couponDoc.discountType === 'percentage') {
    const configuredPct = Math.min(100, val);
    const minPct = configuredPct;
    const maxPct = configuredPct;
    const isCustomMode = displayMode === 'custom' && Boolean(customDisplayText);
    const isUpToFlag = displayMode === 'upto';
    const headline = isCustomMode
      ? customDisplayText
      : isUpToFlag
      ? `UP TO ${maxPct}%`
      : `${maxPct}% OFF`;

    return {
      displayKind: isCustomMode ? 'custom' : isUpToFlag ? 'up_to_percentage' : 'percentage',
      displayMode,
      headline,
      heroMainText: isCustomMode ? customDisplayText : `${maxPct}`,
      heroUnitText: isCustomMode ? '' : isUpToFlag ? '%' : '% OFF',
      isUpTo: isUpToFlag,
      minPercentage: minPct,
      maxPercentage: maxPct,
      maxCapText: capMeta.pillText,
      eligibleProductCount: availableProducts.length,
      hasAvailableTargets: availableProducts.length > 0,
      hasActiveSaleStack: false,
      verifiedSource: 'server_verified',
      supportingText: getCleanSupportingLabel(couponDoc, {
        categoryName,
        defaultLabel:
          couponDoc.firstOrderOnly || type === 'first_order'
            ? 'FIRST ORDER EXCLUSIVE'
            : 'ON ELIGIBLE ORDERS',
      }),
    };
  }

  const fixedVal = Math.round(val);
  const isCustomMode = displayMode === 'custom' && Boolean(customDisplayText);
  const isFixedRange = displayMode === 'upto';
  const fixedHeadline = isCustomMode
    ? customDisplayText
    : isFixedRange
    ? `UP TO ₹${fixedVal.toLocaleString('en-IN')}`
    : `₹${fixedVal.toLocaleString('en-IN')} OFF`;
  return {
    displayKind: isCustomMode ? 'custom' : isFixedRange ? 'up_to_fixed' : 'fixed',
    displayMode,
    headline: fixedHeadline,
    heroMainText: isCustomMode
      ? customDisplayText
      : `₹${fixedVal.toLocaleString('en-IN')}`,
    heroUnitText: isCustomMode ? '' : isFixedRange ? '' : 'OFF',
    isUpTo: isFixedRange,
    minFixed: fixedVal,
    maxFixed: fixedVal,
    maxCapText: capMeta.pillText,
    eligibleProductCount: availableProducts.length,
    hasAvailableTargets: availableProducts.length > 0,
    hasActiveSaleStack: false,
    verifiedSource: 'server_verified',
    supportingText: getCleanSupportingLabel(couponDoc, {
      categoryName,
      defaultLabel:
        couponDoc.firstOrderOnly || type === 'first_order'
          ? 'FIRST ORDER EXCLUSIVE'
          : 'FLAT SAVINGS ON ELIGIBLE ORDERS',
    }),
  };
}
