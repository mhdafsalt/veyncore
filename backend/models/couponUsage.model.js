import mongoose from 'mongoose';

const couponUsageSchema = new mongoose.Schema(
  {
    couponId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Coupon',
      required: true,
      index: true,
    },
    couponCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      index: true,
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      default: null,
      index: true,
    },
    orderNumber: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    customerPhone: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    status: {
      type: String,
      enum: ['reserved', 'consumed', 'released', 'expired'],
      default: 'reserved',
      index: true,
    },
    discountAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    expiresAt: {
      type: Date,
      default: null,
      index: true,
    },
    reservedAt: {
      type: Date,
      default: Date.now,
    },
    consumedAt: {
      type: Date,
      default: null,
    },
    releasedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

couponUsageSchema.index({ couponId: 1, customerPhone: 1, status: 1 });
couponUsageSchema.index({ couponId: 1, userId: 1, status: 1 });
couponUsageSchema.index(
  { couponId: 1, orderId: 1 },
  {
    unique: true,
    partialFilterExpression: { orderId: { $type: 'objectId' } },
  }
);

const CouponUsage =
  mongoose.models.CouponUsage || mongoose.model('CouponUsage', couponUsageSchema);

export default CouponUsage;
