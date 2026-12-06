import mongoose from 'mongoose';

/**
 * WhatsApp Click / Order Tracking Schema
 * Tracks every time a user clicks the "Direct WhatsApp Order" button
 * across the product page, cart drawer, and quick-buy drawer.
 */
const whatsappClickSchema = new mongoose.Schema(
  {
    productHandle: {
      type: String,
      default: '',
      trim: true,
    },
    productTitle: {
      type: String,
      default: 'Product',
      trim: true,
    },
    size: {
      type: String,
      default: '',
      trim: true,
    },
    price: {
      type: Number,
      default: 0,
    },
    quantity: {
      type: Number,
      default: 1,
    },
    source: {
      type: String,
      enum: ['product_detail', 'cart_drawer', 'quick_buy', 'other'],
      default: 'product_detail',
    },
    userEmail: {
      type: String,
      default: '',
      trim: true,
    },
    userPhone: {
      type: String,
      default: '',
      trim: true,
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

export const WHATSAPP_CLICK_RETENTION_DAYS = 7;
export const WHATSAPP_CLICK_RETENTION_SECONDS = WHATSAPP_CLICK_RETENTION_DAYS * 24 * 60 * 60;
export const WHATSAPP_CLICK_TTL_INDEX_NAME = 'whatsappclick_createdAt_ttl_idx';

// Single-field TTL index on server-side createdAt:
// 1. Automatically purges click interactions after 7 days (604800s) in MongoDB background monitor
// 2. Supports reverse chronological sorting (.sort({ createdAt: -1 })) cleanly without duplicate indexes
// 3. Safely ignores documents without a valid Date createdAt
whatsappClickSchema.index(
  { createdAt: 1 },
  {
    expireAfterSeconds: WHATSAPP_CLICK_RETENTION_SECONDS,
    name: WHATSAPP_CLICK_TTL_INDEX_NAME,
  }
);

const WhatsAppClick =
  mongoose.models.WhatsAppClick ||
  mongoose.model('WhatsAppClick', whatsappClickSchema);

let ensureTtlPromise = null;

/**
 * Idempotently guarantees the 7-day TTL index on `whatsappclicks.createdAt` exists
 * even when Mongoose autoIndex is disabled in production, and drops any legacy
 * non-TTL index on `createdAt` to prevent duplicate indexes.
 */
export const ensureWhatsAppClickTtlIndex = async () => {
  if (ensureTtlPromise) {
    return ensureTtlPromise;
  }

  ensureTtlPromise = (async () => {
    const existingIndexes = await WhatsAppClick.collection.indexes().catch(() => []);
    const hasExactTtlIndex = existingIndexes.some(
      (idx) =>
        idx.key &&
        idx.key.createdAt === 1 &&
        Object.keys(idx.key).length === 1 &&
        idx.expireAfterSeconds === WHATSAPP_CLICK_RETENTION_SECONDS
    );

    // Drop legacy/non-TTL single-field createdAt indexes so there are zero duplicates
    for (const idx of existingIndexes) {
      const keys = idx.key ? Object.keys(idx.key) : [];
      const isSingleCreatedAt = keys.length === 1 && keys[0] === 'createdAt';
      if (isSingleCreatedAt && idx.expireAfterSeconds !== WHATSAPP_CLICK_RETENTION_SECONDS) {
        await WhatsAppClick.collection.dropIndex(idx.name).catch(() => {});
      }
    }

    if (!hasExactTtlIndex) {
      await WhatsAppClick.collection.createIndex(
        { createdAt: 1 },
        {
          expireAfterSeconds: WHATSAPP_CLICK_RETENTION_SECONDS,
          name: WHATSAPP_CLICK_TTL_INDEX_NAME,
        }
      );
    }

    return {
      collectionName: WhatsAppClick.collection.collectionName,
      indexName: WHATSAPP_CLICK_TTL_INDEX_NAME,
      expireAfterSeconds: WHATSAPP_CLICK_RETENTION_SECONDS,
    };
  })().catch((err) => {
    ensureTtlPromise = null;
    throw err;
  });

  return ensureTtlPromise;
};

export default WhatsAppClick;
