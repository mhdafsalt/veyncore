import mongoose from 'mongoose';

const couponSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: [true, 'Coupon code is required'],
      unique: true,
      trim: true,
      uppercase: true,
      index: true,
    },
    couponType: {
      type: String,
      enum: {
        values: ['category', 'product', 'cart_value', 'custom'],
        message: 'Coupon type must be category, product, cart_value, or custom',
      },
      required: [true, 'Coupon type is required'],
      default: 'cart_value',
    },
    discountType: {
      type: String,
      enum: {
        values: ['percentage', 'fixed'],
        message: 'Discount type must be either percentage or fixed',
      },
      required: [true, 'Discount type is required'],
    },
    discountValue: {
      type: Number,
      required: [true, 'Discount value is required'],
      min: [0.01, 'Discount value must be greater than 0'],
    },
    // Category-Based targeting
    targetMainCategory: {
      type: String,
      enum: ['', 'VEYN-SELECTS', 'VEYN-OBJECTS'],
      default: '',
    },
    targetCategoryId: {
      type: String,
      trim: true,
      default: '',
    },
    targetCategorySlug: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },
    targetCategoryName: {
      type: String,
      trim: true,
      default: '',
    },
    // Product-Based targeting
    targetProductId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      default: null,
    },
    targetProductHandle: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },
    targetProductTitle: {
      type: String,
      trim: true,
      default: '',
    },
    // Custom / Occasion-Based offer title, description & optional template key
    customOfferTitle: {
      type: String,
      trim: true,
      default: '',
      maxlength: [80, 'Custom offer title cannot exceed 80 characters'],
    },
    customOfferDescription: {
      type: String,
      trim: true,
      default: '',
      maxlength: [240, 'Promotional description cannot exceed 240 characters'],
    },
    customOfferTemplate: {
      type: String,
      trim: true,
      default: '',
      maxlength: [40, 'Template key cannot exceed 40 characters'],
    },
    // Structured safe visual design tokens for Custom / Occasion-Based floating promotions
    customOfferDesign: {
      templateId: {
        type: String,
        trim: true,
        default: '',
        maxlength: [40, 'Template ID cannot exceed 40 characters'],
      },
      bgColor: {
        type: String,
        trim: true,
        default: '',
        maxlength: [16, 'Background color token cannot exceed 16 characters'],
      },
      accentColor: {
        type: String,
        trim: true,
        default: '',
        maxlength: [16, 'Accent color token cannot exceed 16 characters'],
      },
      textColor: {
        type: String,
        trim: true,
        default: '',
        maxlength: [16, 'Text color token cannot exceed 16 characters'],
      },
      fontStyle: {
        type: String,
        enum: ['', 'editorial-serif', 'modern-sans', 'bold-display', 'minimal-classic'],
        default: '',
      },
      layoutStyle: {
        type: String,
        enum: ['', 'hero-badge', 'ticket-ribbon', 'minimal-split'],
        default: '',
      },
      promoImage: {
        type: String,
        trim: true,
        default: '',
        maxlength: [1000, 'Promotional image URL cannot exceed 1000 characters'],
      },
    },
    // Cart Value threshold (required > 0 for cart_value; optional minimum eligible amount for category/product/custom)
    minOrderValue: {
      type: Number,
      default: 0,
      min: [0, 'Minimum order value cannot be negative'],
    },
    maxDiscountAmount: {
      type: Number,
      default: null,
      min: [0, 'Upto discount percentage cannot be negative'],
    },
    startDate: {
      type: Date,
      default: null,
    },
    expiryDate: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: ['active', 'paused'],
      default: 'active',
    },
    showAsFloatingOffer: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

couponSchema.index({ status: 1, startDate: 1, expiryDate: 1 });
couponSchema.index({ couponType: 1, targetCategoryId: 1, targetProductId: 1 });
couponSchema.index(
  { showAsFloatingOffer: 1 },
  {
    unique: true,
    partialFilterExpression: { showAsFloatingOffer: true },
  }
);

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

/**
 * Extracts canonical category slug from a Subcategory document (href ?category=, slug, id, or label)
 */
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

/**
 * Checks whether a resolved product matches a Category-Based coupon target,
 * strictly respecting VEYN-SELECTS vs VEYN-OBJECTS mainCategory independence
 * and supporting renamed live subcategory documents.
 */
export function doesProductMatchCategoryTarget(product, couponDoc, liveSubcategory = null) {
  if (!product || !couponDoc) return false;

  const prodIsObject = Boolean(
    product.isObject || String(product.category || '').toUpperCase().includes('OBJECT')
  );
  const targetMain = String(
    liveSubcategory?.mainCategory || couponDoc.targetMainCategory || ''
  )
    .toUpperCase()
    .trim();

  if (targetMain === 'VEYN-OBJECTS' && !prodIsObject) return false;
  if (targetMain === 'VEYN-SELECTS' && prodIsObject) return false;

  // Build canonical candidate slugs from both stored target & live renamed subcategory
  const rawTargets = [
    couponDoc.targetCategorySlug,
    couponDoc.targetCategoryName,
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

  // Only inspect title when product has no explicit subCategory/fit/swipeCategory assigned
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

/**
 * Shared authoritative coupon validation and discount calculation helper across all 3 coupon types:
 * 1) category  2) product  3) cart_value
 */
export function evaluateCouponAgainstVerifiedItems(
  couponDoc,
  resolvedItems = [],
  {
    liveSubcategory = undefined,
    liveTargetProduct = undefined,
    fallbackSubtotal = null,
    now = new Date(),
  } = {}
) {
  const computedSubtotalFromItems = Array.isArray(resolvedItems)
    ? resolvedItems.reduce((sum, entry) => {
        const qty = Math.max(1, Number(entry.quantity) || 1);
        const unitPrice = Math.max(0, Number(entry.unitPrice) || 0);
        return sum + qty * unitPrice;
      }, 0)
    : 0;

  const cartSubtotal =
    Array.isArray(resolvedItems) && resolvedItems.length > 0
      ? Math.round(computedSubtotalFromItems)
      : Math.max(0, Math.round(Number(fallbackSubtotal) || 0));

  if (!couponDoc) {
    return {
      valid: false,
      reason: 'not_found',
      code: '',
      couponType: '',
      discountAmount: 0,
      eligibleSubtotal: 0,
      cartSubtotal,
      finalSubtotal: cartSubtotal,
      message: 'Invalid coupon code. Please check and try again.',
    };
  }

  const code = String(couponDoc.code || '').trim().toUpperCase();
  const couponType = ['category', 'product', 'cart_value', 'custom'].includes(couponDoc.couponType)
    ? couponDoc.couponType
    : 'cart_value';
  const customOfferTitle = String(couponDoc.customOfferTitle || '').trim();
  const customOfferDescription = String(couponDoc.customOfferDescription || '').trim();

  if (couponDoc.status !== 'active') {
    return {
      valid: false,
      reason: 'paused',
      code,
      couponType,
      discountAmount: 0,
      eligibleSubtotal: 0,
      cartSubtotal,
      finalSubtotal: cartSubtotal,
      message: `Coupon "${code}" is currently paused.`,
    };
  }

  if (couponDoc.startDate) {
    const start = new Date(couponDoc.startDate);
    if (!isNaN(start.getTime()) && now < start) {
      return {
        valid: false,
        reason: 'not_started',
        code,
        couponType,
        discountAmount: 0,
        eligibleSubtotal: 0,
        cartSubtotal,
        finalSubtotal: cartSubtotal,
        message: `Coupon "${code}" is not active yet.`,
      };
    }
  }

  if (couponDoc.expiryDate) {
    const expiry = new Date(couponDoc.expiryDate);
    if (!isNaN(expiry.getTime()) && now > expiry) {
      return {
        valid: false,
        reason: 'expired',
        code,
        couponType,
        discountAmount: 0,
        eligibleSubtotal: 0,
        cartSubtotal,
        finalSubtotal: cartSubtotal,
        message: `Coupon "${code}" has expired.`,
      };
    }
  }

  const discountValue = Number(couponDoc.discountValue) || 0;
  if (
    discountValue <= 0 ||
    (couponDoc.discountType === 'percentage' && discountValue > 100)
  ) {
    return {
      valid: false,
      reason: 'invalid_value',
      code,
      couponType,
      discountAmount: 0,
      eligibleSubtotal: 0,
      cartSubtotal,
      finalSubtotal: cartSubtotal,
      message: 'This coupon configuration is invalid.',
    };
  }

  if (cartSubtotal <= 0) {
    return {
      valid: false,
      reason: 'empty_cart',
      code,
      couponType,
      discountAmount: 0,
      eligibleSubtotal: 0,
      cartSubtotal: 0,
      finalSubtotal: 0,
      message: 'Add items to your cart before applying a coupon code.',
    };
  }

  const minOrderValue = Math.max(0, Math.round(Number(couponDoc.minOrderValue) || 0));
  let eligibleSubtotal = 0;
  let targetCategoryName = couponDoc.targetCategoryName || couponDoc.targetCategorySlug || '';
  let targetProductTitle = couponDoc.targetProductTitle || '';

  if (couponType === 'category') {
    if (liveSubcategory === null || liveSubcategory?.active === false) {
      return {
        valid: false,
        reason: 'target_unavailable',
        code,
        couponType,
        discountAmount: 0,
        eligibleSubtotal: 0,
        cartSubtotal,
        finalSubtotal: cartSubtotal,
        message: `Target category "${targetCategoryName || 'selected'}" for coupon "${code}" is currently unavailable.`,
      };
    }

    if (liveSubcategory?.label) {
      targetCategoryName = String(liveSubcategory.label).replace(/⚡|⚡️/g, '').trim();
    }

    if (!Array.isArray(resolvedItems) || resolvedItems.length === 0) {
      return {
        valid: false,
        reason: 'missing_items',
        code,
        couponType,
        discountAmount: 0,
        eligibleSubtotal: 0,
        cartSubtotal,
        finalSubtotal: cartSubtotal,
        message: 'Cart product details are required to validate this category coupon.',
      };
    }

    eligibleSubtotal = Math.round(
      resolvedItems.reduce((sum, entry) => {
        if (!entry?.product) return sum;
        if (!doesProductMatchCategoryTarget(entry.product, couponDoc, liveSubcategory)) {
          return sum;
        }
        const qty = Math.max(1, Number(entry.quantity) || 1);
        const unitPrice = Math.max(0, Number(entry.unitPrice) || 0);
        return sum + qty * unitPrice;
      }, 0)
    );

    if (eligibleSubtotal <= 0) {
      return {
        valid: false,
        reason: 'no_matching_category',
        code,
        couponType,
        targetCategoryName,
        discountAmount: 0,
        eligibleSubtotal: 0,
        cartSubtotal,
        finalSubtotal: cartSubtotal,
        message: `Coupon "${code}" applies only to ${targetCategoryName} products (${couponDoc.targetMainCategory || 'selected category'}).`,
      };
    }

    if (minOrderValue > 0 && eligibleSubtotal < minOrderValue) {
      return {
        valid: false,
        reason: 'min_order',
        code,
        couponType,
        minOrderValue,
        targetCategoryName,
        discountAmount: 0,
        eligibleSubtotal,
        cartSubtotal,
        finalSubtotal: cartSubtotal,
        message: `Add ₹${(minOrderValue - eligibleSubtotal).toLocaleString('en-IN')} more of ${targetCategoryName} items (min ₹${minOrderValue.toLocaleString('en-IN')}) for "${code}".`,
      };
    }
  } else if (couponType === 'product') {
    const isTargetUnavailable =
      liveTargetProduct === null ||
      liveTargetProduct?.isDeleted === true ||
      liveTargetProduct?.isActive === false ||
      liveTargetProduct?.inStock === false ||
      (liveTargetProduct?.stock !== undefined && Number(liveTargetProduct.stock) <= 0);

    if (isTargetUnavailable) {
      return {
        valid: false,
        reason: 'target_unavailable',
        code,
        couponType,
        discountAmount: 0,
        eligibleSubtotal: 0,
        cartSubtotal,
        finalSubtotal: cartSubtotal,
        message: `The target product for coupon "${code}" is currently unavailable.`,
      };
    }

    if (liveTargetProduct?.title) {
      targetProductTitle = liveTargetProduct.title;
    }

    if (!Array.isArray(resolvedItems) || resolvedItems.length === 0) {
      return {
        valid: false,
        reason: 'missing_items',
        code,
        couponType,
        discountAmount: 0,
        eligibleSubtotal: 0,
        cartSubtotal,
        finalSubtotal: cartSubtotal,
        message: 'Cart product details are required to validate this product coupon.',
      };
    }

    const targetIdStr = couponDoc.targetProductId ? String(couponDoc.targetProductId) : '';
    const targetHandleLower = String(
      liveTargetProduct?.handle || couponDoc.targetProductHandle || ''
    )
      .trim()
      .toLowerCase();

    eligibleSubtotal = Math.round(
      resolvedItems.reduce((sum, entry) => {
        if (!entry?.product) return sum;
        const itemIdStr = entry.product._id ? String(entry.product._id) : '';
        const itemHandleLower = String(entry.product.handle || '').trim().toLowerCase();
        const matchesId = Boolean(targetIdStr && itemIdStr && targetIdStr === itemIdStr);
        const matchesHandle = Boolean(!matchesId && targetHandleLower && itemHandleLower && targetHandleLower === itemHandleLower);
        if (!matchesId && !matchesHandle) return sum;
        const qty = Math.max(1, Number(entry.quantity) || 1);
        const unitPrice = Math.max(0, Number(entry.unitPrice) || 0);
        return sum + qty * unitPrice;
      }, 0)
    );

    if (eligibleSubtotal <= 0) {
      return {
        valid: false,
        reason: 'no_matching_product',
        code,
        couponType,
        targetProductTitle,
        discountAmount: 0,
        eligibleSubtotal: 0,
        cartSubtotal,
        finalSubtotal: cartSubtotal,
        message: `Coupon "${code}" applies only to "${targetProductTitle || 'the selected product'}".`,
      };
    }

    if (minOrderValue > 0 && eligibleSubtotal < minOrderValue) {
      return {
        valid: false,
        reason: 'min_order',
        code,
        couponType,
        minOrderValue,
        targetProductTitle,
        discountAmount: 0,
        eligibleSubtotal,
        cartSubtotal,
        finalSubtotal: cartSubtotal,
        message: `Minimum ₹${minOrderValue.toLocaleString('en-IN')} of "${targetProductTitle}" required for "${code}".`,
      };
    }
  } else if (couponType === 'custom') {
    // Custom / Occasion-Based Coupon (general promotional coupon; minOrderValue optional)
    eligibleSubtotal = cartSubtotal;
    if (minOrderValue > 0 && eligibleSubtotal < minOrderValue) {
      return {
        valid: false,
        reason: 'min_order',
        code,
        couponType,
        customOfferTitle,
        minOrderValue,
        discountAmount: 0,
        eligibleSubtotal,
        cartSubtotal,
        finalSubtotal: cartSubtotal,
        message: `Minimum cart subtotal of ₹${minOrderValue.toLocaleString('en-IN')} is required for "${code}".`,
      };
    }
  } else {
    // Cart Value-Based Coupon
    eligibleSubtotal = cartSubtotal;
    if (minOrderValue <= 0 || eligibleSubtotal < minOrderValue) {
      return {
        valid: false,
        reason: 'min_order',
        code,
        couponType,
        minOrderValue,
        discountAmount: 0,
        eligibleSubtotal,
        cartSubtotal,
        finalSubtotal: cartSubtotal,
        message: `Minimum cart subtotal of ₹${minOrderValue.toLocaleString('en-IN')} is required for "${code}".`,
      };
    }
  }

  const maxCapValue =
    couponDoc.maxDiscountAmount !== null &&
    couponDoc.maxDiscountAmount !== undefined &&
    Number(couponDoc.maxDiscountAmount) > 0
      ? Math.round(Number(couponDoc.maxDiscountAmount))
      : null;

  let rawDiscount =
    couponDoc.discountType === 'percentage'
      ? Math.round((eligibleSubtotal * discountValue) / 100)
      : Math.round(discountValue);

  if (maxCapValue !== null) {
    const maxCapAmount =
      maxCapValue <= 100
        ? Math.round((eligibleSubtotal * maxCapValue) / 100)
        : maxCapValue;
    rawDiscount = Math.min(rawDiscount, maxCapAmount);
  }

  const discountAmount = Math.min(eligibleSubtotal, Math.max(0, rawDiscount));
  const finalSubtotal = Math.max(0, cartSubtotal - discountAmount);

  const discountRateText =
    couponDoc.discountType === 'percentage'
      ? `${discountValue}%`
      : `₹${Math.round(discountValue).toLocaleString('en-IN')}`;

  let label = '';
  if (couponType === 'category') {
    label = `Category Discount – ${targetCategoryName} – ${discountRateText}`;
  } else if (couponType === 'product') {
    label = `Product Discount – ${targetProductTitle} – ${discountRateText}`;
  } else if (couponType === 'custom') {
    label = customOfferTitle
      ? `${customOfferTitle} – ${discountRateText}`
      : `Custom Offer – ${discountRateText}`;
  } else {
    label = `Cart Value Discount – Minimum ₹${minOrderValue.toLocaleString('en-IN')} – ${discountRateText}`;
  }

  return {
    valid: true,
    code,
    couponType,
    customOfferTitle: couponType === 'custom' ? customOfferTitle : '',
    customOfferDescription: couponType === 'custom' ? customOfferDescription : '',
    discountType: couponDoc.discountType,
    discountValue,
    minOrderValue,
    maxDiscountAmount: maxCapValue,
    targetMainCategory: couponDoc.targetMainCategory || '',
    targetCategoryId: couponDoc.targetCategoryId || '',
    targetCategorySlug:
      liveSubcategory ? extractSubcategorySlug(liveSubcategory) : couponDoc.targetCategorySlug || '',
    targetCategoryName,
    targetProductId: couponDoc.targetProductId ? String(couponDoc.targetProductId) : '',
    targetProductHandle: liveTargetProduct?.handle || couponDoc.targetProductHandle || '',
    targetProductTitle,
    eligibleSubtotal,
    cartSubtotal,
    discountAmount,
    finalSubtotal,
    label,
    message: `Coupon "${code}" applied! You save ₹${discountAmount.toLocaleString('en-IN')}.`,
  };
}

/**
 * Backward-compatible convenience helper when evaluating simple cart-value coupons
 */
export function evaluateCouponForSubtotal(couponDoc, subtotal, now = new Date()) {
  return evaluateCouponAgainstVerifiedItems(couponDoc, [], {
    fallbackSubtotal: subtotal,
    now,
  });
}

const Coupon = mongoose.models.Coupon || mongoose.model('Coupon', couponSchema);

export default Coupon;
