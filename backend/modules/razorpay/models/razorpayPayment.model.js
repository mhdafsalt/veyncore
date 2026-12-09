import mongoose from 'mongoose';

const razorpayPaymentSchema = new mongoose.Schema(
  {
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      index: true,
    },
    orderNumber: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    customerPhone: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    kind: {
      type: String,
      enum: ['payment_link', 'qr_code'],
      required: true,
    },
    amountPaise: {
      type: Number,
      required: true,
      min: 1,
    },
    currency: {
      type: String,
      default: 'INR',
      uppercase: true,
    },
    razorpayPaymentLinkId: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    razorpayQrId: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    razorpayOrderId: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    razorpayPaymentId: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    paymentUrl: {
      type: String,
      trim: true,
      default: '',
    },
    qrImageUrl: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: ['created', 'captured', 'failed', 'expired'],
      default: 'created',
      index: true,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    failureReason: {
      type: String,
      trim: true,
      default: '',
    },
    lastWebhookEvent: {
      type: String,
      trim: true,
      default: '',
    },
  },
  {
    timestamps: true,
    collection: 'razorpay_payments',
  }
);

razorpayPaymentSchema.index({ orderId: 1, kind: 1, status: 1 });

export const RazorpayPayment =
  mongoose.models.RazorpayPayment || mongoose.model('RazorpayPayment', razorpayPaymentSchema);

const razorpayWebhookEventSchema = new mongoose.Schema(
  {
    eventId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    eventType: {
      type: String,
      required: true,
      trim: true,
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      default: null,
    },
    orderNumber: {
      type: String,
      trim: true,
      default: '',
    },
    razorpayPaymentId: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: ['received', 'processing', 'processed', 'ignored', 'failed'],
      default: 'received',
    },
    reason: {
      type: String,
      trim: true,
      default: '',
    },
    processedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'razorpay_webhook_events',
  }
);

export const RazorpayWebhookEvent =
  mongoose.models.RazorpayWebhookEvent ||
  mongoose.model('RazorpayWebhookEvent', razorpayWebhookEventSchema);

export default { RazorpayPayment, RazorpayWebhookEvent };
