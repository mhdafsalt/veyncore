import mongoose from 'mongoose';

/**
 * Order Schema for VEYNCORE
 * Persists orders generated via WhatsApp checkout modal and other checkout channels.
 * Maintains transactional consistency, address ledgers, and fulfillment tracking.
 */
const orderItemSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      default: null,
    },
    productHandle: {
      type: String,
      trim: true,
      default: '',
    },
    title: {
      type: String,
      required: [true, 'Product title is required'],
      trim: true,
    },
    color: {
      type: String,
      trim: true,
      default: 'Standard',
    },
    colorName: {
      type: String,
      trim: true,
      default: '',
    },
    colorHex: {
      type: String,
      trim: true,
      default: '',
    },
    colorId: {
      type: String,
      trim: true,
      default: '',
    },
    variantId: {
      type: String,
      trim: true,
      default: '',
    },
    size: {
      type: String,
      trim: true,
      default: 'ONE SIZE',
    },
    quantity: {
      type: Number,
      required: true,
      min: [1, 'Quantity must be at least 1'],
      default: 1,
    },
    unitPrice: {
      type: Number,
      required: true,
      min: [0, 'Unit price must be positive'],
    },
    basePrice: {
      type: Number,
      min: [0, 'Base price must be non-negative'],
      default: null,
    },
    accessoriesTotal: {
      type: Number,
      min: [0, 'Accessories total must be non-negative'],
      default: 0,
    },
    selectedAccessories: {
      type: [
        {
          key: {
            type: String,
            trim: true,
            enum: ['zipper', 'ogKit'],
          },
          label: {
            type: String,
            trim: true,
            default: '',
          },
          price: {
            type: Number,
            min: [0, 'Accessory price must be non-negative'],
            default: 0,
          },
          quantity: {
            type: Number,
            min: [0, 'Accessory quantity cannot be negative'],
            default: 1,
          },
        },
      ],
      default: [],
    },
    itemTotal: {
      type: Number,
      required: true,
      min: [0, 'Item total must be positive'],
    },
    url: {
      type: String,
      trim: true,
      default: '',
    },
    thumbnail: {
      type: String,
      trim: true,
      default: '',
    },
    sku: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { _id: false }
);

const inventoryReservationSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    productHandle: {
      type: String,
      trim: true,
      default: '',
    },
    title: {
      type: String,
      trim: true,
      default: '',
    },
    size: {
      type: String,
      trim: true,
      uppercase: true,
      default: 'ONE SIZE',
    },
    colorId: {
      type: String,
      trim: true,
      default: '',
    },
    colorName: {
      type: String,
      trim: true,
      default: '',
    },
    colorHex: {
      type: String,
      trim: true,
      default: '',
    },
    variantId: {
      type: String,
      trim: true,
      default: '',
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
    },
    inventoryMode: {
      type: String,
      enum: ['legacy', 'size', 'color_size'],
      default: 'legacy',
    },
    sku: {
      type: String,
      trim: true,
      default: '',
    },
    state: {
      type: String,
      enum: ['reserved', 'committed', 'released'],
      default: 'reserved',
    },
    reservedAt: {
      type: Date,
      default: Date.now,
    },
    committedAt: {
      type: Date,
      default: null,
    },
    releasedAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      required: [true, 'Order number is required'],
      unique: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    customer: {
      name: {
        type: String,
        required: [true, 'Customer name is required'],
        trim: true,
      },
      phone: {
        type: String,
        required: [true, 'Customer phone is required'],
        trim: true,
        index: true,
      },
      email: {
        type: String,
        trim: true,
        lowercase: true,
        default: '',
      },
      userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
      },
    },
    shippingAddress: {
      addressLine: {
        type: String,
        required: [true, 'Delivery address is required'],
        trim: true,
      },
      pincode: {
        type: String,
        required: [true, 'Pincode is required'],
        trim: true,
      },
      isKerala: {
        type: Boolean,
        default: false,
      },
    },
    items: {
      type: [orderItemSchema],
      validate: {
        validator: function (items) {
          return Array.isArray(items) && items.length > 0;
        },
        message: 'Order must contain at least one product item',
      },
    },
    subtotal: {
      type: Number,
      required: true,
      min: [0, 'Subtotal must be positive'],
    },
    discountCode: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    discountAmount: {
      type: Number,
      default: 0,
      min: [0, 'Discount amount cannot be negative'],
    },
    promotionBreakdown: {
      promotionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Coupon', default: null },
      automaticPromotionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Coupon', default: null },
      code: { type: String, trim: true, uppercase: true, default: '' },
      automaticPromotionCode: { type: String, trim: true, uppercase: true, default: '' },
      promotionType: { type: String, trim: true, default: '' },
      promotionCategory: { type: String, trim: true, default: '' },
      automaticPromotionTitle: { type: String, trim: true, default: '' },
      manualDiscountAmount: { type: Number, default: 0, min: 0 },
      automaticDiscountAmount: { type: Number, default: 0, min: 0 },
      discountAmount: { type: Number, default: 0, min: 0 },
      freeShipping: { type: Boolean, default: false },
      shippingDiscount: { type: Number, default: 0, min: 0 },
      eligibleSubtotal: { type: Number, default: 0, min: 0 },
      freeQuantity: { type: Number, default: 0, min: 0 },
      eligibleItems: [
        {
          _id: false,
          productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
          title: { type: String, default: '' },
          handle: { type: String, default: '' },
          quantity: { type: Number, default: 1 },
          unitPrice: { type: Number, default: 0 },
          lineTotal: { type: Number, default: 0 },
        },
      ],
      rewardItems: [
        {
          _id: false,
          productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
          title: { type: String, default: '' },
          handle: { type: String, default: '' },
          colorName: { type: String, default: '' },
          size: { type: String, default: '' },
          quantity: { type: Number, default: 1 },
          unitPrice: { type: Number, default: 0 },
          discountPerUnit: { type: Number, default: 0 },
          totalSavings: { type: Number, default: 0 },
        },
      ],
      rulesSummary: { type: String, trim: true, default: '' },
    },
    shippingFee: {
      type: Number,
      default: 0,
      min: [0, 'Shipping fee cannot be negative'],
    },
    codFee: {
      type: Number,
      default: 0,
      min: [0, 'COD fee cannot be negative'],
    },
    totalAmount: {
      type: Number,
      required: true,
      min: [0, 'Total amount must be positive'],
    },
    currency: {
      type: String,
      default: 'INR',
    },
    status: {
      type: String,
      enum: [
        'pending',
        'whatsapp_opened',
        'contacted',
        'confirmed',
        'processing',
        'shipped',
        'delivered',
        'cancelled',
      ],
      default: 'pending',
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: ['unpaid', 'paid', 'cod_pending', 'refunded'],
      default: 'unpaid',
      index: true,
    },
    paymentMethod: {
      type: String,
      enum: ['whatsapp_cod', 'whatsapp_upi', 'manual', 'razorpay', 'razorpay_link', 'razorpay_qr'],
      default: 'whatsapp_cod',
    },
    paymentDetails: {
      razorpayOrderId: { type: String, trim: true, default: '' },
      razorpayPaymentId: { type: String, trim: true, default: '' },
      razorpayPaymentLinkId: { type: String, trim: true, default: '' },
      razorpayQrId: { type: String, trim: true, default: '' },
      paidAt: { type: Date, default: null },
    },
    whatsappHandoffAt: {
      type: Date,
      default: null,
    },
    inventoryStatus: {
      type: String,
      enum: ['none', 'reserved', 'committed', 'released'],
      default: 'none',
      index: true,
    },
    inventoryReservations: {
      type: [inventoryReservationSchema],
      default: [],
    },
    source: {
      type: String,
      trim: true,
      default: 'whatsapp_checkout',
    },
    deleteAt: {
      type: Date,
      immutable: true,
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
    ip: {
      type: String,
      default: '',
    },
    userAgent: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

export const ORDER_RETENTION_DAYS = 7;
export const ORDER_RETENTION_MS = ORDER_RETENTION_DAYS * 24 * 60 * 60 * 1000;
export const ORDER_TTL_INDEX_NAME = 'order_deleteAt_ttl_idx';

/**
 * Computes exact TTL expiry timestamp (createdAt + 7 days).
 * Returns null if no valid Date is provided.
 */
export const computeOrderDeleteAt = (createdAt = new Date()) => {
  const baseDate = createdAt instanceof Date ? createdAt : new Date(createdAt);
  if (Number.isNaN(baseDate.getTime())) return null;
  return new Date(baseDate.getTime() + ORDER_RETENTION_MS);
};

// Ensure newly created orders always receive an immutable deleteAt = createdAt + 7 days
orderSchema.pre('validate', function applyInitialDeleteAt(next) {
  if (this.isNew) {
    if (!(this.createdAt instanceof Date) || Number.isNaN(this.createdAt.getTime())) {
      this.createdAt = new Date();
    }
    if (!(this.deleteAt instanceof Date) || Number.isNaN(this.deleteAt.getTime())) {
      this.deleteAt = computeOrderDeleteAt(this.createdAt);
    }
  }
  next();
});

// Compound indexes for querying and admin filtering
orderSchema.index({ createdAt: -1 });
orderSchema.index({ 'customer.phone': 1, createdAt: -1 });
orderSchema.index({ 'customer.userId': 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ paymentStatus: 1, createdAt: -1 });
orderSchema.index({ status: 1, totalAmount: 1 });
orderSchema.index({ 'paymentDetails.razorpayOrderId': 1 }, { sparse: true });
// Single-field TTL index targeting ONLY WhatsApp customer orders in `orders`
orderSchema.index(
  { deleteAt: 1 },
  { expireAfterSeconds: 0, name: ORDER_TTL_INDEX_NAME }
);

const Order = mongoose.models.Order || mongoose.model('Order', orderSchema);

/**
 * Idempotently creates the `deleteAt` TTL index and backfills `deleteAt = createdAt + 7 days`
 * for existing orders that do not yet have `deleteAt` without modifying timestamps or order data.
 */
export const ensureOrderRetentionSetup = async () => {
  const existingIndexes = await Order.collection.indexes();
  const matchingTtlIndex = existingIndexes.find(
    (idx) =>
      idx.key &&
      idx.key.deleteAt === 1 &&
      Object.keys(idx.key).length === 1 &&
      idx.expireAfterSeconds === 0
  );

  let indexCreated = false;
  let indexName = matchingTtlIndex?.name || ORDER_TTL_INDEX_NAME;

  if (!matchingTtlIndex) {
    indexName = await Order.collection.createIndex(
      { deleteAt: 1 },
      { expireAfterSeconds: 0, name: ORDER_TTL_INDEX_NAME }
    );
    indexCreated = true;
  }

  const migrationResult = await Order.collection.updateMany(
    {
      $or: [{ deleteAt: { $exists: false } }, { deleteAt: null }],
      createdAt: { $type: 'date' },
    },
    [
      {
        $set: {
          deleteAt: { $add: ['$createdAt', ORDER_RETENTION_MS] },
        },
      },
    ]
  );

  const missingCreatedAtCount = await Order.collection.countDocuments({
    $or: [{ deleteAt: { $exists: false } }, { deleteAt: null }],
    createdAt: { $not: { $type: 'date' } },
  });

  return {
    collectionName: Order.collection.collectionName,
    indexName,
    indexCreated,
    matchedCount: migrationResult.matchedCount || 0,
    modifiedCount: migrationResult.modifiedCount || 0,
    missingCreatedAtCount,
  };
};

export default Order;
