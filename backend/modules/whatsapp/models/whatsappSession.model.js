import mongoose from 'mongoose';

const whatsappSessionSchema = new mongoose.Schema(
  {
    phone: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    whatsappId: {
      type: String,
      trim: true,
      default: '',
    },
    step: {
      type: String,
      enum: [
        'idle',
        'awaiting_product',
        'awaiting_variant',
        'awaiting_name',
        'awaiting_address',
        'awaiting_pincode',
        'awaiting_confirm',
      ],
      default: 'idle',
    },
    selectedProductId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      default: null,
    },
    selectedProductHandle: {
      type: String,
      trim: true,
      default: '',
    },
    selectedTitle: {
      type: String,
      trim: true,
      default: '',
    },
    selectedColorName: {
      type: String,
      trim: true,
      default: '',
    },
    selectedSize: {
      type: String,
      trim: true,
      default: '',
    },
    selectedQuantity: {
      type: Number,
      default: 1,
      min: 1,
    },
    customerName: {
      type: String,
      trim: true,
      default: '',
    },
    addressLine: {
      type: String,
      trim: true,
      default: '',
    },
    pincode: {
      type: String,
      trim: true,
      default: '',
    },
    lastOrderNumber: {
      type: String,
      trim: true,
      default: '',
    },
    lastCustomerMessageAt: {
      type: Date,
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 24 * 60 * 60 * 1000),
      index: { expireAfterSeconds: 0 },
    },
  },
  {
    timestamps: true,
    collection: 'whatsapp_sessions',
  }
);

export const WhatsappSession =
  mongoose.models.WhatsappSession || mongoose.model('WhatsappSession', whatsappSessionSchema);

const whatsappWebhookEventSchema = new mongoose.Schema(
  {
    messageId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    fromPhone: {
      type: String,
      trim: true,
      default: '',
    },
    messageType: {
      type: String,
      trim: true,
      default: 'text',
    },
    status: {
      type: String,
      enum: ['received', 'processed', 'ignored', 'failed'],
      default: 'received',
    },
    errorMessage: {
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
    collection: 'whatsapp_webhook_events',
  }
);

export const WhatsappWebhookEvent =
  mongoose.models.WhatsappWebhookEvent ||
  mongoose.model('WhatsappWebhookEvent', whatsappWebhookEventSchema);

export default { WhatsappSession, WhatsappWebhookEvent };
