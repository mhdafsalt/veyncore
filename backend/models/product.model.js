import mongoose from 'mongoose';

export const DEFAULT_PRODUCT_DETAILS = [];

export const DEFAULT_PRODUCT_SHIPPING = [
  'DELIVERY IN 2–5 WORKING DAYS',
  'FREE SHIPPING IN SELECTED LOCATIONS',
  'RETURNS ACCEPTED ONLY FOR DAMAGED OR DEFECTIVE ITEMS',
  'COMPLETE UNBOXING VIDEO REQUIRED AS PROOF FOR DAMAGE OR DEFECT CLAIMS',
  'SIZE EXCHANGE AVAILABLE AT ₹150 (EXCHANGE DELIVERY CHARGES INCLUDED)',
  'ITEM MUST BE RETURNED IN ITS ORIGINAL CONDITION FOR EXCHANGE',
  'CHECK THE SIZE CHART AND CONFIRM YOUR SIZE BEFORE PURCHASING.',
];

export const DEFAULT_SELECT_STORY =
  'VEYN SELECTS is an exclusive collection of carefully curated fashion pieces, handpicked to match VEYNCORE’s distinctive style and vision. Each piece is thoughtfully sourced and quality-checked, bringing together unique designs, premium appeal, and everyday comfort. A collection made for those who value individuality, detail, and effortless style.';

export const DEFAULT_OBJECTS_STORY =
  'VEYN OBJECTS: A curated selection of accessories and everyday essentials, chosen to complement your style and complete your identity. From subtle details to statement pieces, each object brings its own character, adding another dimension to the way you express yourself.';

const colorSizeVariantSchema = new mongoose.Schema(
  {
    variantId: {
      type: String,
      required: true,
      trim: true,
    },
    size: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    sku: {
      type: String,
      default: '',
      trim: true,
      uppercase: true,
    },
    stock: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    reservedStock: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { _id: false }
);

const colorMediaItemSchema = new mongoose.Schema(
  {
    url: {
      type: String,
      required: true,
      trim: true,
    },
    type: {
      type: String,
      enum: ['image', 'gif', 'video'],
      default: 'image',
    },
    format: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },
    publicId: {
      type: String,
      trim: true,
      default: '',
    },
    resourceType: {
      type: String,
      enum: ['image', 'video'],
      default: 'image',
    },
    isPrimary: {
      type: Boolean,
      default: false,
    },
    order: {
      type: Number,
      default: 0,
    },
  },
  { _id: false }
);

const colorVariantSchema = new mongoose.Schema(
  {
    colorId: {
      type: String,
      required: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    hex: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      default: '#111827',
    },
    skuPrefix: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    images: {
      type: [String],
      default: [],
    },
    media: {
      type: [colorMediaItemSchema],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    sizeVariants: {
      type: [colorSizeVariantSchema],
      default: [],
    },
  },
  { _id: false }
);

const productSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Product title is required'],
      trim: true,
    },
    handle: {
      type: String,
      required: [true, 'Product handle is required'],
      unique: true,
      trim: true,
      lowercase: true,
    },
    category: {
      type: String,
      enum: ['VEYN-SELECTS', 'VEYN-OBJECTS'],
      default: 'VEYN-SELECTS',
      required: true,
    },
    subCategory: {
      type: String,
      trim: true,
      default: 'BAGGY',
    },
    fit: {
      type: String,
      trim: true,
      default: '',
    },
    price: {
      type: Number,
      required: [true, 'Price is required'],
      min: [0, 'Price must be positive'],
    },
    comparePrice: {
      type: Number,
      default: null,
    },
    salePrice: {
      type: String,
      default: '',
    },
    regularPrice: {
      type: String,
      default: '',
    },
    badge: {
      type: String,
      trim: true,
      default: '',
    },
    images: {
      type: [String],
      default: ['/images/products/artic-blue-wide.jpg'],
    },
    thumbnail: {
      type: String,
      default: '',
    },
    productGif: {
      type: String,
      trim: true,
      default: '',
    },
    productMediaType: {
      type: String,
      enum: ['', 'gif', 'mp4'],
      default: '',
    },
    productMedia: [
      {
        url: {
          type: String,
          trim: true,
          required: true,
        },
        mediaType: {
          type: String,
          enum: ['gif', 'mp4'],
          default: 'gif',
        },
      },
    ],
    availableSizes: {
      type: [String],
      default: ['28', '30', '32', '34'],
    },
    description: {
      type: String,
      default: '',
    },
    details: {
      type: [String],
      default: () => [],
    },
    specs: [
      {
        label: { type: String, default: '' },
        value: { type: String, default: '' },
      },
    ],
    shipping: {
      type: [String],
      default: () => [...DEFAULT_PRODUCT_SHIPPING],
    },
    selectStory: {
      type: String,
      default() {
        return this.isObject || this.category === 'VEYN-OBJECTS'
          ? DEFAULT_OBJECTS_STORY
          : DEFAULT_SELECT_STORY;
      },
    },
    isObject: {
      type: Boolean,
      default: false,
    },
    optionalAccessories: {
      zipper: {
        enabled: {
          type: Boolean,
          default: false,
        },
        price: {
          type: Number,
          default: 50,
          min: 0,
        },
      },
      ogKit: {
        enabled: {
          type: Boolean,
          default: false,
        },
        price: {
          type: Number,
          default: 200,
          min: 0,
        },
      },
    },
    inventoryMode: {
      type: String,
      enum: ['legacy', 'size', 'color_size'],
      default: 'legacy',
    },
    hasColorVariants: {
      type: Boolean,
      default: false,
    },
    stock: {
      type: Number,
      default: 50,
      min: 0,
    },
    reservedStock: {
      type: Number,
      default: 0,
      min: 0,
    },
    availableStock: {
      type: Number,
      default: 50,
      min: 0,
    },
    sizeVariants: {
      type: [
        new mongoose.Schema(
          {
            size: {
              type: String,
              required: true,
              trim: true,
              uppercase: true,
            },
            stock: {
              type: Number,
              required: true,
              min: 0,
              default: 0,
            },
            reservedStock: {
              type: Number,
              required: true,
              min: 0,
              default: 0,
            },
            sku: {
              type: String,
              default: '',
              trim: true,
            },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    colorVariants: {
      type: [colorVariantSchema],
      default: [],
    },
    inStock: {
      type: Boolean,
      default: true,
    },
    publishStatus: {
      type: String,
      enum: ['published', 'scheduled', 'draft'],
      default: 'published',
    },
    scheduledPublishAt: {
      type: Date,
      default: null,
    },
    publishedAt: {
      type: Date,
      default: null,
    },
    featured: {
      type: Boolean,
      default: false,
    },
    newArrival: {
      type: Boolean,
      default: false,
    },
    measurements: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    sizeChartImage: {
      type: String,
      default: '',
    },
    swipeCategory: {
      type: String,
      default: '',
      trim: true,
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

// Format helper before saving
productSchema.pre('save', function (next) {
  if (this.price && !this.salePrice) {
    this.salePrice = `Rs. ${this.price.toLocaleString('en-IN')}.00`;
  }
  if (this.comparePrice && !this.regularPrice) {
    this.regularPrice = `Rs. ${this.comparePrice.toLocaleString('en-IN')}.00`;
  }
  if (this.images && this.images.length > 0 && !this.thumbnail) {
    this.thumbnail = this.images[0];
  }
  if (this.category === 'VEYN-OBJECTS') {
    this.isObject = true;
  }
  if (this.inventoryMode === 'color_size' || (this.hasColorVariants && Array.isArray(this.colorVariants) && this.colorVariants.length > 0)) {
    this.inventoryMode = 'color_size';
    this.hasColorVariants = true;
    const colors = Array.isArray(this.colorVariants) ? this.colorVariants : [];
    const normalizedSizes = [];
    const seenSizes = new Set();
    let totalStock = 0;
    let totalReserved = 0;
    let totalAvailable = 0;

    for (const color of colors) {
      if (!color) continue;
      color.name = String(color.name || '').trim();
      color.hex = String(color.hex || '#111827').trim().toUpperCase();
      color.isActive = color.isActive !== false;
      color.images = Array.isArray(color.images)
        ? color.images.map((img) => String(img || '').trim()).filter(Boolean)
        : [];
      const sizeRows = Array.isArray(color.sizeVariants) ? color.sizeVariants : [];

      for (const sv of sizeRows) {
        if (!sv) continue;
        sv.size = String(sv.size || '').trim().toUpperCase();
        sv.sku = String(sv.sku || '').trim().toUpperCase();
        sv.stock = Math.max(0, Math.floor(Number(sv.stock) || 0));
        sv.reservedStock = Math.max(0, Math.min(sv.stock, Math.floor(Number(sv.reservedStock) || 0)));
        sv.isActive = sv.isActive !== false;
        const avail = Math.max(0, sv.stock - sv.reservedStock);

        totalStock += sv.stock;
        totalReserved += sv.reservedStock;
        if (color.isActive && sv.isActive) {
          totalAvailable += avail;
          if (sv.size && !seenSizes.has(sv.size)) {
            seenSizes.add(sv.size);
            normalizedSizes.push(sv.size);
          }
        }
      }
    }

    if (normalizedSizes.length > 0) {
      this.availableSizes = normalizedSizes;
    }
    this.stock = totalStock;
    this.reservedStock = totalReserved;
    this.availableStock = totalAvailable;
    this.inStock = totalAvailable > 0;
  } else if (this.inventoryMode === 'size') {
    this.hasColorVariants = false;
    const variants = Array.isArray(this.sizeVariants) ? this.sizeVariants : [];
    const normalizedSizes = [];
    let totalStock = 0;
    let totalReserved = 0;
    let totalAvailable = 0;
    for (const v of variants) {
      if (!v) continue;
      v.size = String(v.size || '').trim().toUpperCase();
      v.stock = Math.max(0, Math.floor(Number(v.stock) || 0));
      v.reservedStock = Math.max(0, Math.min(v.stock, Math.floor(Number(v.reservedStock) || 0)));
      const avail = Math.max(0, v.stock - v.reservedStock);
      totalStock += v.stock;
      totalReserved += v.reservedStock;
      totalAvailable += avail;
      if (v.size) normalizedSizes.push(v.size);
    }
    if (normalizedSizes.length > 0) {
      this.availableSizes = normalizedSizes;
    }
    this.stock = totalStock;
    this.reservedStock = totalReserved;
    this.availableStock = totalAvailable;
    this.inStock = totalAvailable > 0;
  } else {
    this.hasColorVariants = false;
    const physical =
      this.stock !== undefined && this.stock !== null
        ? Math.max(0, Math.floor(Number(this.stock) || 0))
        : 50;
    const reserved = Math.max(0, Math.min(physical, Math.floor(Number(this.reservedStock) || 0)));
    this.stock = physical;
    this.reservedStock = reserved;
    const avail = Math.max(0, physical - reserved);
    this.availableStock = avail;
    this.inStock = avail > 0;
  }
  if (!this.shipping || this.shipping.length === 0) {
    this.shipping = [...DEFAULT_PRODUCT_SHIPPING];
  }
  const isObjectProduct = Boolean(this.isObject || this.category === 'VEYN-OBJECTS');
  if (!this.selectStory || (isObjectProduct && this.selectStory === DEFAULT_SELECT_STORY)) {
    this.selectStory = isObjectProduct ? DEFAULT_OBJECTS_STORY : DEFAULT_SELECT_STORY;
  }
  next();
});

// Compound indexes for collection drop listings and multi-attribute filters
productSchema.index({ sortOrder: 1, createdAt: -1, _id: -1 });
productSchema.index({ category: 1, isObject: 1, sortOrder: 1, createdAt: -1, _id: -1 });
productSchema.index({ category: 1, sortOrder: 1, createdAt: -1 });
productSchema.index({ category: 1, subCategory: 1, createdAt: -1 });
productSchema.index({ category: 1, fit: 1, createdAt: -1 });
productSchema.index({ category: 1, price: 1, _id: -1 });
productSchema.index({ category: 1, isObject: 1 });

// Storefront highlight filters
productSchema.index({ featured: 1, createdAt: -1 });
productSchema.index({ isObject: 1, createdAt: -1 });
productSchema.index({ inStock: 1 });
productSchema.index({ publishStatus: 1, scheduledPublishAt: 1 });
productSchema.index({ publishStatus: 1, publishedAt: -1, createdAt: -1 });
productSchema.index({ swipeCategory: 1 });

// Standalone price and timestamp sorting
productSchema.index({ price: 1, _id: -1 });
productSchema.index({ createdAt: -1, _id: -1 });
productSchema.index({ category: 1, createdAt: -1, _id: -1 });

const Product = mongoose.models.Product || mongoose.model('Product', productSchema);

/**
 * MongoDB query filter ensuring only publicly eligible products appear on the storefront.
 * Backward compatible: legacy docs missing publishStatus are treated as published.
 */
export const buildPublicProductVisibilityFilter = (now = new Date()) => ({
  isDeleted: { $ne: true },
  isActive: { $ne: false },
  $or: [
    { publishStatus: { $exists: false } },
    { publishStatus: 'published' },
    {
      publishStatus: 'scheduled',
      scheduledPublishAt: { $ne: null, $lte: now },
    },
  ],
});

/**
 * Authoritative runtime visibility check for populated or fetched Product objects.
 */
export const isProductPubliclyVisible = (product, now = new Date()) => {
  if (!product) return false;
  if (product.isDeleted === true || product.isActive === false) return false;
  const status = product.publishStatus || 'published';
  if (status === 'published') return true;
  if (status === 'scheduled' && product.scheduledPublishAt) {
    const publishDate = new Date(product.scheduledPublishAt);
    return !isNaN(publishDate.getTime()) && publishDate.getTime() <= now.getTime();
  }
  return false;
};

/**
 * Converts explicit IST (Asia/Kolkata, +05:30) date/time strings or ISO string into UTC Date.
 */
export const parseScheduledPublishTimestamp = ({
  scheduledPublishAt,
  scheduledDate,
  scheduledTime,
} = {}) => {
  if (scheduledDate && scheduledTime) {
    const cleanDate = String(scheduledDate).trim();
    const cleanTime = String(scheduledTime).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(cleanDate) && /^\d{2}:\d{2}(:\d{2})?$/.test(cleanTime)) {
      const normalizedTime = cleanTime.length === 5 ? `${cleanTime}:00` : cleanTime;
      const parsed = new Date(`${cleanDate}T${normalizedTime}+05:30`);
      return isNaN(parsed.getTime()) ? null : parsed;
    }
    return null;
  }

  if (scheduledPublishAt) {
    const raw = String(scheduledPublishAt).trim();
    const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw);
    const parsed = new Date(hasOffset ? raw : `${raw}+05:30`);
    return isNaN(parsed.getTime()) ? null : parsed;
  }

  return null;
};

let lastPublishSweepAt = 0;
const PUBLISH_SWEEP_COOLDOWN_MS = 30 * 1000;

/**
 * Atomic, race-safe transition promoting due scheduled products to published.
 * Safe across concurrent requests, serverless cold starts, restarts, and cron sweeps.
 */
export const publishDueScheduledProducts = async (now = new Date(), { force = false } = {}) => {
  try {
    if (typeof Product.updateMany !== 'function') {
      return { modifiedCount: 0 };
    }
    if (Product.updateMany === mongoose.Model.updateMany && !mongoose.connection?.db) {
      return { modifiedCount: 0 };
    }
    const nowMs = now instanceof Date ? now.getTime() : Date.now();
    if (!force && nowMs - lastPublishSweepAt < PUBLISH_SWEEP_COOLDOWN_MS) {
      return { modifiedCount: 0 };
    }
    lastPublishSweepAt = nowMs;

    const scheduledFilter = {
      publishStatus: 'scheduled',
      scheduledPublishAt: { $ne: null, $lte: now },
      isDeleted: { $ne: true },
    };
    const result = await Product.updateMany(
      scheduledFilter,
      {
        $set: {
          publishStatus: 'published',
          publishedAt: now,
          scheduledPublishAt: null,
        },
      }
    );
    return result;
  } catch (err) {
    console.warn('[Product Scheduler] Atomic publish sweep warning:', err.message);
    return { modifiedCount: 0 };
  }
};

export default Product;
