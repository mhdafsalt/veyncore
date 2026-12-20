import mongoose from 'mongoose';
import {
  VALID_COUPON_TYPES,
  VALID_PROMOTION_CATEGORIES,
  toCategorySlug,
  extractSubcategorySlug,
  doesProductMatchCategoryTarget,
  evaluateCouponAgainstVerifiedItems,
} from '../services/promotionEngine.js';

const categoryTargetSchema = new mongoose.Schema(
  {
    mainCategory: {
      type: String,
      enum: ['', 'VEYN-SELECTS', 'VEYN-OBJECTS'],
      default: '',
    },
    categoryId: { type: String, trim: true, default: '' },
    categorySlug: { type: String, trim: true, lowercase: true, default: '' },
    categoryName: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const tieredLevelSchema = new mongoose.Schema(
  {
    minThreshold: { type: Number, required: true, min: 1 },
    discountType: { type: String, enum: ['percentage', 'fixed'], default: 'percentage' },
    discountValue: { type: Number, required: true, min: 0.01 },
    maxDiscountAmount: { type: Number, default: null, min: 0 },
    label: { type: String, trim: true, default: '', maxlength: 80 },
  },
  { _id: false }
);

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
    promotionCategory: {
      type: String,
      enum: VALID_PROMOTION_CATEGORIES,
      default: '',
    },
    applicationMode: {
      type: String,
      enum: ['code', 'automatic'],
      default: 'code',
      index: true,
    },
    couponType: {
      type: String,
      enum: {
        values: VALID_COUPON_TYPES,
        message: 'Invalid promotion/coupon type',
      },
      required: [true, 'Coupon type is required'],
      default: 'cart_value',
    },
    discountType: {
      type: String,
      enum: {
        values: ['percentage', 'fixed', 'free_shipping', 'none'],
        message: 'Discount type must be percentage, fixed, free_shipping, or none',
      },
      default: 'percentage',
    },
    discountValue: {
      type: Number,
      default: 0,
      min: [0, 'Discount value cannot be negative'],
    },
    // Multi-category & legacy single category targeting
    targetCategories: {
      type: [categoryTargetSchema],
      default: [],
    },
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
    // Multi-product & legacy single product targeting
    targetProductIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
      default: [],
    },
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
    // BOGO / Buy X Get Y configuration
    bogoConfig: {
      preset: {
        type: String,
        enum: ['', 'b1g1', 'b2g1', 'b3g1', 'bxgy_percent', 'bxgy_fixed', 'custom'],
        default: '',
      },
      buyQuantity: { type: Number, default: 1, min: 1 },
      getQuantity: { type: Number, default: 1, min: 1 },
      rewardType: {
        type: String,
        enum: ['free', 'percentage_discount', 'fixed_price', 'fixed_discount'],
        default: 'free',
      },
      rewardValue: { type: Number, default: 100, min: 0 },
      sameProductRequired: { type: Boolean, default: false },
      maxRewardQuantity: { type: Number, default: null, min: 1 },
      qualifyingScope: {
        type: String,
        enum: ['all', 'category', 'products'],
        default: 'all',
      },
      rewardScope: {
        type: String,
        enum: ['same_as_qualifying', 'all', 'category', 'products'],
        default: 'same_as_qualifying',
      },
      rewardCategories: { type: [categoryTargetSchema], default: [] },
      rewardProductIds: {
        type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
        default: [],
      },
    },
    // Tiered Quantity / Subtotal configuration
    tieredConfig: {
      tierBasis: {
        type: String,
        enum: ['quantity', 'subtotal'],
        default: 'quantity',
      },
      tierScope: {
        type: String,
        enum: ['all', 'category', 'products'],
        default: 'all',
      },
      tiers: { type: [tieredLevelSchema], default: [] },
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
      promoImagePublicId: {
        type: String,
        trim: true,
        default: '',
        maxlength: [300, 'Promotional image public ID cannot exceed 300 characters'],
      },
      promoImageDisplayMode: {
        type: String,
        enum: ['', 'template', 'background', 'artwork'],
        default: '',
      },
      promoImageWidth: {
        type: Number,
        default: 0,
        min: 0,
      },
      promoImageHeight: {
        type: Number,
        default: 0,
        min: 0,
      },
      promoImageSize: {
        type: Number,
        default: 0,
        min: 0,
      },
      promoImageFilename: {
        type: String,
        trim: true,
        default: '',
        maxlength: [180, 'Promotional image filename cannot exceed 180 characters'],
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
      min: [0, 'Maximum discount cannot be negative'],
    },
    maxDiscountType: {
      type: String,
      enum: ['', 'percentage', 'fixed'],
      default: '',
    },
    // Usage restrictions & atomic counters
    usageLimit: {
      type: Number,
      default: null,
      min: [1, 'Usage limit must be at least 1'],
    },
    perCustomerLimit: {
      type: Number,
      default: null,
      min: [1, 'Per-customer usage limit must be at least 1'],
    },
    firstOrderOnly: {
      type: Boolean,
      default: false,
    },
    allowedCustomerPhones: {
      type: [String],
      default: [],
    },
    usageCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    reservedUsageCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    // Stacking & priority
    allowStacking: {
      type: Boolean,
      default: false,
    },
    stackableWithAutoPromo: {
      type: Boolean,
      default: false,
    },
    priority: {
      type: Number,
      default: 0,
    },
    shippingConfig: {
      applicableRegions: {
        type: String,
        enum: ['all', 'outside_kerala', 'kerala'],
        default: 'all',
      },
    },
    marketingHeadline: {
      type: String,
      trim: true,
      default: '',
      maxlength: [120, 'Marketing headline cannot exceed 120 characters'],
    },
    marketingEyebrow: {
      type: String,
      trim: true,
      default: '',
      maxlength: [60, 'Campaign eyebrow cannot exceed 60 characters'],
    },
    marketingOffLabel: {
      type: String,
      trim: true,
      default: '',
      maxlength: [24, 'Offer label cannot exceed 24 characters'],
    },
    eligibleCollectionLabel: {
      type: String,
      trim: true,
      default: '',
      maxlength: [80, 'Collection label cannot exceed 80 characters'],
    },
    marketingDisplayStyle: {
      type: String,
      enum: ['auto', 'flat', 'upto'],
      default: 'auto',
    },
    marketingConfig: {
      showMainHeading: { type: Boolean, default: true },
      showSecondaryHeading: { type: Boolean, default: false },
      secondaryHeading: { type: String, trim: true, default: '', maxlength: 80 },
      displayMode: {
        type: String,
        enum: ['', 'off', 'upto', 'custom'],
        default: '',
      },
      showUpTo: { type: Boolean, default: false },
      displayFormat: {
        type: String,
        enum: [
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
        ],
        default: '',
      },
      showDiscountValue: { type: Boolean, default: true },
      customDisplayText: { type: String, trim: true, default: '', maxlength: 80 },
      showSuffix: { type: Boolean, default: true },
      showAdditionalText: { type: Boolean, default: true },
      showDescription: { type: Boolean, default: true },
      showMaxCap: { type: Boolean, default: false },
      showConditionPills: { type: Boolean, default: true },
      showFooterText: { type: Boolean, default: false },
      footerText: { type: String, trim: true, default: '', maxlength: 140 },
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
couponSchema.index({ applicationMode: 1, status: 1, priority: -1 });
couponSchema.index(
  { showAsFloatingOffer: 1 },
  {
    unique: true,
    partialFilterExpression: { showAsFloatingOffer: true },
  }
);

export {
  toCategorySlug,
  extractSubcategorySlug,
  doesProductMatchCategoryTarget,
  evaluateCouponAgainstVerifiedItems,
};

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
