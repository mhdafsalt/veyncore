import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import Order, { computeOrderDeleteAt } from '../models/order.model.js';
import Product, {
  isProductPubliclyVisible,
  publishDueScheduledProducts,
} from '../models/product.model.js';
import LaunchSale from '../models/launchSale.model.js';
import SiteContent from '../models/content.model.js';
import { getSafeErrorMessage } from '../utils/securityUtils.js';
import {
  evaluateCouponCodeFromDB,
  evaluateCartPromotionsFromDB,
} from './coupon.controller.js';
import { doesPromotionGrantFreeShipping } from '../services/promotionEngine.js';
import {
  reserveCouponUsageAtomic,
  linkCouponUsageToOrder,
  rollbackCouponReservationDoc,
  consumeOrderCouponUsage,
  releaseOrderCouponUsage,
} from '../services/couponUsage.service.js';
import {
  computeInventorySummary,
  getSizeInventoryStatus,
  getVariantInventoryStatus,
  normalizeSizeName,
  normalizeSku,
} from '../utils/inventoryUtils.js';
import { resolveSelectedAccessoriesForProduct } from '../utils/shadesAccessories.js';
import { invalidateProductRelatedCaches } from '../utils/responseCache.js';

const SUPPORTED_CHECKOUT_PAYMENT_METHODS = ['whatsapp_upi', 'whatsapp_cod'];
const COD_SERVICE_FEE = 50;

/**
 * Clean Indian phone number to 10 digits
 */
const cleanPhone = (phoneStr) => {
  if (!phoneStr) return '';
  const digits = String(phoneStr).replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
};

/**
 * Check if Indian pincode is Kerala (Prefixes 67, 68, 69)
 */
const isKeralaPincode = (pincode) => {
  const clean = String(pincode || '').replace(/\s/g, '');
  return /^(67|68|69)/.test(clean);
};

/**
 * Validate discount code against database Coupon records with full verified cart item matching
 */
export const evaluateDiscount = async (code, resolvedItems, subtotal) => {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode || subtotal <= 0) {
    return { valid: false, code: '', amount: 0, details: null };
  }

  const evaluation = await evaluateCouponCodeFromDB(cleanCode, resolvedItems, {
    fallbackSubtotal: subtotal,
    itemsAlreadyResolved: resolvedItems.length > 0,
  });

  return {
    valid: Boolean(evaluation.valid),
    code: evaluation.valid ? evaluation.code : '',
    amount: evaluation.valid ? evaluation.discountAmount : 0,
    details: evaluation.valid ? evaluation : null,
  };
};

/**
 * Strict format pattern for valid VEYNCORE order references: VC-YYYYMMDD-XXXX (4 numeric digits)
 */
const VC_ORDER_FORMAT = /^VC-\d{8}-\d{4}$/;

/**
 * Generate a guaranteed unique order reference.
 */
export const generateUniqueOrderNumber = async (requestedRef = '') => {
  const cleanRequested = String(requestedRef || '').trim().toUpperCase();
  if (cleanRequested && VC_ORDER_FORMAT.test(cleanRequested)) {
    const exists = await Order.exists({ orderNumber: cleanRequested });
    if (!exists) return cleanRequested;
  }

  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  for (let attempt = 0; attempt < 10; attempt++) {
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const candidate = `VC-${dateStr}-${randomSuffix}`;
    const exists = await Order.exists({ orderNumber: candidate });
    if (!exists) return candidate;
  }
  const timeSuffix = String(Date.now() % 10000).padStart(4, '0');
  return `VC-${dateStr}-${timeSuffix}`;
};

/**
 * Keep top-level Product inventory summary fields synchronized after atomic variant/legacy $inc updates.
 */
const syncProductSummaryFields = async (productDoc) => {
  if (!productDoc?._id) return null;
  const result = await Product.updateOne(
    { _id: productDoc._id },
    {
      $set: (() => {
        const summary = computeInventorySummary(productDoc);
        return {
          stock: summary.totalPhysicalStock,
          reservedStock: summary.totalReservedStock,
          availableStock: summary.totalAvailableStock,
          inStock: summary.inStock,
        };
      })(),
    }
  );
  invalidateProductRelatedCaches();
  return result;
};

/**
 * Atomically reserves requested quantity for a single product + color + size in MongoDB.
 * Uses conditional $expr so stock - reservedStock >= qty must hold at write time.
 */
export const atomicReserveStock = async ({ productId, colorId = '', variantId = '', size, quantity, inventoryMode }) => {
  const normalizedSize = normalizeSizeName(size) || 'ONE SIZE';
  const qty = Math.floor(Number(quantity) || 0);
  if (qty <= 0) return null;

  if (inventoryMode === 'color_size') {
    const cleanColorId = String(colorId || '').trim();
    const cleanVariantId = String(variantId || '').trim();
    if (!cleanColorId) return null;

    const svMatchCond = cleanVariantId
      ? [
          { $eq: ['$$sv.variantId', cleanVariantId] },
          { $eq: ['$$sv.size', normalizedSize] },
          { $ne: ['$$sv.isActive', false] },
          {
            $gte: [
              { $subtract: ['$$sv.stock', { $ifNull: ['$$sv.reservedStock', 0] }] },
              qty,
            ],
          },
        ]
      : [
          { $eq: ['$$sv.size', normalizedSize] },
          { $ne: ['$$sv.isActive', false] },
          {
            $gte: [
              { $subtract: ['$$sv.stock', { $ifNull: ['$$sv.reservedStock', 0] }] },
              qty,
            ],
          },
        ];

    const updated = await Product.findOneAndUpdate(
      {
        _id: productId,
        isDeleted: { $ne: true },
        isActive: { $ne: false },
        inventoryMode: 'color_size',
        $expr: {
          $gt: [
            {
              $size: {
                $filter: {
                  input: { $ifNull: ['$colorVariants', []] },
                  as: 'col',
                  cond: {
                    $and: [
                      { $eq: ['$$col.colorId', cleanColorId] },
                      { $ne: ['$$col.isActive', false] },
                      {
                        $gt: [
                          {
                            $size: {
                              $filter: {
                                input: { $ifNull: ['$$col.sizeVariants', []] },
                                as: 'sv',
                                cond: { $and: svMatchCond },
                              },
                            },
                          },
                          0,
                        ],
                      },
                    ],
                  },
                },
              },
            },
            0,
          ],
        },
      },
      { $inc: { 'colorVariants.$[col].sizeVariants.$[sv].reservedStock': qty } },
      {
        arrayFilters: [
          { 'col.colorId': cleanColorId, 'col.isActive': { $ne: false } },
          cleanVariantId
            ? { 'sv.variantId': cleanVariantId, 'sv.size': normalizedSize, 'sv.isActive': { $ne: false } }
            : { 'sv.size': normalizedSize, 'sv.isActive': { $ne: false } },
        ],
        new: true,
      }
    ).lean();

    if (updated) {
      await syncProductSummaryFields(updated);
    }
    return updated;
  }

  if (inventoryMode === 'size') {
    const updated = await Product.findOneAndUpdate(
      {
        _id: productId,
        isDeleted: { $ne: true },
        isActive: { $ne: false },
        inventoryMode: 'size',
        $expr: {
          $gt: [
            {
              $size: {
                $filter: {
                  input: { $ifNull: ['$sizeVariants', []] },
                  as: 'sv',
                  cond: {
                    $and: [
                      { $eq: ['$$sv.size', normalizedSize] },
                      {
                        $gte: [
                          { $subtract: ['$$sv.stock', { $ifNull: ['$$sv.reservedStock', 0] }] },
                          qty,
                        ],
                      },
                    ],
                  },
                },
              },
            },
            0,
          ],
        },
      },
      { $inc: { 'sizeVariants.$[elem].reservedStock': qty } },
      { arrayFilters: [{ 'elem.size': normalizedSize }], new: true }
    ).lean();

    if (updated) {
      await syncProductSummaryFields(updated);
    }
    return updated;
  }

  // Legacy mode atomic reservation
  const updated = await Product.findOneAndUpdate(
    {
      _id: productId,
      isDeleted: { $ne: true },
      isActive: { $ne: false },
      inventoryMode: { $nin: ['size', 'color_size'] },
      inStock: { $ne: false },
      $expr: {
        $gte: [
          { $subtract: [{ $ifNull: ['$stock', 50] }, { $ifNull: ['$reservedStock', 0] }] },
          qty,
        ],
      },
    },
    { $inc: { reservedStock: qty } },
    { new: true }
  ).lean();

  if (updated) {
    await syncProductSummaryFields(updated);
  }
  return updated;
};

/**
 * Releases previously reserved stock cleanly (never lets reservedStock go negative).
 */
export const atomicReleaseReservedStock = async ({ productId, colorId = '', variantId = '', size, quantity, inventoryMode }) => {
  const normalizedSize = normalizeSizeName(size) || 'ONE SIZE';
  const qty = Math.floor(Number(quantity) || 0);
  if (qty <= 0 || !productId) return null;

  if (inventoryMode === 'color_size') {
    const cleanColorId = String(colorId || '').trim();
    const cleanVariantId = String(variantId || '').trim();
    if (!cleanColorId) return null;

    const svMatchCond = cleanVariantId
      ? [
          { $eq: ['$$sv.variantId', cleanVariantId] },
          { $eq: ['$$sv.size', normalizedSize] },
          { $gte: [{ $ifNull: ['$$sv.reservedStock', 0] }, qty] },
        ]
      : [
          { $eq: ['$$sv.size', normalizedSize] },
          { $gte: [{ $ifNull: ['$$sv.reservedStock', 0] }, qty] },
        ];

    const updated = await Product.findOneAndUpdate(
      {
        _id: productId,
        inventoryMode: 'color_size',
        $expr: {
          $gt: [
            {
              $size: {
                $filter: {
                  input: { $ifNull: ['$colorVariants', []] },
                  as: 'col',
                  cond: {
                    $and: [
                      { $eq: ['$$col.colorId', cleanColorId] },
                      {
                        $gt: [
                          {
                            $size: {
                              $filter: {
                                input: { $ifNull: ['$$col.sizeVariants', []] },
                                as: 'sv',
                                cond: { $and: svMatchCond },
                              },
                            },
                          },
                          0,
                        ],
                      },
                    ],
                  },
                },
              },
            },
            0,
          ],
        },
      },
      { $inc: { 'colorVariants.$[col].sizeVariants.$[sv].reservedStock': -qty } },
      {
        arrayFilters: [
          { 'col.colorId': cleanColorId },
          cleanVariantId
            ? { 'sv.variantId': cleanVariantId, 'sv.size': normalizedSize }
            : { 'sv.size': normalizedSize },
        ],
        new: true,
      }
    ).lean();

    if (updated) {
      await syncProductSummaryFields(updated);
    }
    return updated;
  }

  if (inventoryMode === 'size') {
    const updated = await Product.findOneAndUpdate(
      {
        _id: productId,
        inventoryMode: 'size',
        $expr: {
          $gt: [
            {
              $size: {
                $filter: {
                  input: { $ifNull: ['$sizeVariants', []] },
                  as: 'sv',
                  cond: {
                    $and: [
                      { $eq: ['$$sv.size', normalizedSize] },
                      { $gte: [{ $ifNull: ['$$sv.reservedStock', 0] }, qty] },
                    ],
                  },
                },
              },
            },
            0,
          ],
        },
      },
      { $inc: { 'sizeVariants.$[elem].reservedStock': -qty } },
      { arrayFilters: [{ 'elem.size': normalizedSize }], new: true }
    ).lean();

    if (updated) {
      await syncProductSummaryFields(updated);
    }
    return updated;
  }

  const updated = await Product.findOneAndUpdate(
    {
      _id: productId,
      inventoryMode: { $nin: ['size', 'color_size'] },
      reservedStock: { $gte: qty },
    },
    { $inc: { reservedStock: -qty } },
    { new: true }
  ).lean();

  if (updated) {
    await syncProductSummaryFields(updated);
  }
  return updated;
};

/**
 * Commits a reservation on order confirmation/processing (deducts physical stock & clears reservation).
 */
export const atomicCommitReservedStock = async ({ productId, colorId = '', variantId = '', size, quantity, inventoryMode }) => {
  const normalizedSize = normalizeSizeName(size) || 'ONE SIZE';
  const qty = Math.floor(Number(quantity) || 0);
  if (qty <= 0 || !productId) return null;

  if (inventoryMode === 'color_size') {
    const cleanColorId = String(colorId || '').trim();
    const cleanVariantId = String(variantId || '').trim();
    if (!cleanColorId) return null;

    const svMatchCond = cleanVariantId
      ? [
          { $eq: ['$$sv.variantId', cleanVariantId] },
          { $eq: ['$$sv.size', normalizedSize] },
          { $gte: ['$$sv.stock', qty] },
          { $gte: [{ $ifNull: ['$$sv.reservedStock', 0] }, qty] },
        ]
      : [
          { $eq: ['$$sv.size', normalizedSize] },
          { $gte: ['$$sv.stock', qty] },
          { $gte: [{ $ifNull: ['$$sv.reservedStock', 0] }, qty] },
        ];

    const updated = await Product.findOneAndUpdate(
      {
        _id: productId,
        inventoryMode: 'color_size',
        $expr: {
          $gt: [
            {
              $size: {
                $filter: {
                  input: { $ifNull: ['$colorVariants', []] },
                  as: 'col',
                  cond: {
                    $and: [
                      { $eq: ['$$col.colorId', cleanColorId] },
                      {
                        $gt: [
                          {
                            $size: {
                              $filter: {
                                input: { $ifNull: ['$$col.sizeVariants', []] },
                                as: 'sv',
                                cond: { $and: svMatchCond },
                              },
                            },
                          },
                          0,
                        ],
                      },
                    ],
                  },
                },
              },
            },
            0,
          ],
        },
      },
      {
        $inc: {
          'colorVariants.$[col].sizeVariants.$[sv].stock': -qty,
          'colorVariants.$[col].sizeVariants.$[sv].reservedStock': -qty,
        },
      },
      {
        arrayFilters: [
          { 'col.colorId': cleanColorId },
          cleanVariantId
            ? { 'sv.variantId': cleanVariantId, 'sv.size': normalizedSize }
            : { 'sv.size': normalizedSize },
        ],
        new: true,
      }
    ).lean();

    if (updated) {
      await syncProductSummaryFields(updated);
    }
    return updated;
  }

  if (inventoryMode === 'size') {
    const updated = await Product.findOneAndUpdate(
      {
        _id: productId,
        inventoryMode: 'size',
        $expr: {
          $gt: [
            {
              $size: {
                $filter: {
                  input: { $ifNull: ['$sizeVariants', []] },
                  as: 'sv',
                  cond: {
                    $and: [
                      { $eq: ['$$sv.size', normalizedSize] },
                      { $gte: ['$$sv.stock', qty] },
                      { $gte: [{ $ifNull: ['$$sv.reservedStock', 0] }, qty] },
                    ],
                  },
                },
              },
            },
            0,
          ],
        },
      },
      {
        $inc: {
          'sizeVariants.$[elem].stock': -qty,
          'sizeVariants.$[elem].reservedStock': -qty,
        },
      },
      { arrayFilters: [{ 'elem.size': normalizedSize }], new: true }
    ).lean();

    if (updated) {
      await syncProductSummaryFields(updated);
    }
    return updated;
  }

  const updated = await Product.findOneAndUpdate(
    {
      _id: productId,
      inventoryMode: { $nin: ['size', 'color_size'] },
      stock: { $gte: qty },
      reservedStock: { $gte: qty },
    },
    { $inc: { stock: -qty, reservedStock: -qty } },
    { new: true }
  ).lean();

  if (updated) {
    await syncProductSummaryFields(updated);
  }
  return updated;
};

/**
 * Restores physical stock when an already-committed order is cancelled later.
 */
const atomicRestoreCommittedStock = async ({ productId, colorId = '', variantId = '', size, quantity, inventoryMode }) => {
  const normalizedSize = normalizeSizeName(size) || 'ONE SIZE';
  const qty = Math.floor(Number(quantity) || 0);
  if (qty <= 0 || !productId) return null;

  if (inventoryMode === 'color_size') {
    const cleanColorId = String(colorId || '').trim();
    const cleanVariantId = String(variantId || '').trim();
    if (!cleanColorId) return null;

    const updated = await Product.findOneAndUpdate(
      {
        _id: productId,
        inventoryMode: 'color_size',
        'colorVariants.colorId': cleanColorId,
      },
      { $inc: { 'colorVariants.$[col].sizeVariants.$[sv].stock': qty } },
      {
        arrayFilters: [
          { 'col.colorId': cleanColorId },
          cleanVariantId
            ? { 'sv.variantId': cleanVariantId, 'sv.size': normalizedSize }
            : { 'sv.size': normalizedSize },
        ],
        new: true,
      }
    ).lean();

    if (updated) {
      await syncProductSummaryFields(updated);
    }
    return updated;
  }

  if (inventoryMode === 'size') {
    const updated = await Product.findOneAndUpdate(
      {
        _id: productId,
        inventoryMode: 'size',
        'sizeVariants.size': normalizedSize,
      },
      { $inc: { 'sizeVariants.$[elem].stock': qty } },
      { arrayFilters: [{ 'elem.size': normalizedSize }], new: true }
    ).lean();

    if (updated) {
      await syncProductSummaryFields(updated);
    }
    return updated;
  }

  const updated = await Product.findOneAndUpdate(
    { _id: productId, inventoryMode: { $nin: ['size', 'color_size'] } },
    { $inc: { stock: qty } },
    { new: true }
  ).lean();

  if (updated) {
    await syncProductSummaryFields(updated);
  }
  return updated;
};

const rollbackReservedEntries = async (reservedEntries = []) => {
  for (let i = reservedEntries.length - 1; i >= 0; i -= 1) {
    const entry = reservedEntries[i];
    try {
      await atomicReleaseReservedStock(entry);
    } catch (rollbackErr) {
      console.error(
        '[Order Controller] Failed to rollback stock reservation:',
        entry,
        rollbackErr.message
      );
    }
  }
};

/**
 * POST /api/orders
 * Creates and persists a customer order prior to WhatsApp redirection.
 * Validates real product inventory, atomically reserves stock per size, and prevents overselling.
 */
export const createOrder = async (req, res) => {
  const reservedEntries = [];

  try {
    await connectDB();

    const {
      customer = {},
      shippingAddress = {},
      items = [],
      discountCode = '',
      paymentMethod,
      source = 'whatsapp_checkout',
      notes = '',
    } = req.body || {};

    // Reject explicitly supplied unsupported payment methods; default omitted legacy payloads to whatsapp_upi
    const resolvedPaymentMethod =
      paymentMethod === undefined
        ? 'whatsapp_upi'
        : String(paymentMethod || '').trim().toLowerCase();

    if (!SUPPORTED_CHECKOUT_PAYMENT_METHODS.includes(resolvedPaymentMethod)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_PAYMENT_METHOD',
        message: 'Unsupported payment method. Select UPI / Prepaid or Cash on Delivery (COD).',
      });
    }

    // 1. Validate Customer
    const name = String(customer.name || '').trim();
    const phone = cleanPhone(customer.phone);
    const email = String(customer.email || '').trim().toLowerCase();

    if (!name || name.length < 2) {
      return res.status(400).json({
        success: false,
        message: 'A valid customer name (at least 2 characters) is required.',
      });
    }

    if (!phone || !/^[6-9]\d{9}$/.test(phone)) {
      return res.status(400).json({
        success: false,
        message: 'A valid 10-digit Indian mobile number is required.',
      });
    }

    // 2. Validate Address & Pincode
    const addressLine = String(shippingAddress.addressLine || shippingAddress.address || '').trim();
    const pincode = String(shippingAddress.pincode || '').replace(/\s/g, '').trim();

    if (!addressLine || addressLine.length < 5) {
      return res.status(400).json({
        success: false,
        message: 'A complete delivery address is required.',
      });
    }

    if (!pincode || !/^[1-9][0-9]{5}$/.test(pincode)) {
      return res.status(400).json({
        success: false,
        message: 'A valid 6-digit postal pincode is required.',
      });
    }

    // 3. Validate Items Array
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Your order must contain at least one product item.',
      });
    }

    // 4. Authoritative Server-Side Product, Size, Price & Inventory Verification
    const verifiedItems = [];
    const resolvedCouponItems = [];
    const reservationPlan = [];
    let calculatedSubtotal = 0;

    const now = new Date();
    await publishDueScheduledProducts(now);

    // Pre-batch all unique products & active LaunchSales across all cart items (eliminates N+1 sequential awaits)
    const batchObjectIds = [];
    const batchHandles = [];
    for (const it of items) {
      const rid = String(it?.productId || it?._id || '').trim();
      const rhandle = String(it?.handle || it?.productHandle || '').trim().toLowerCase();
      if (rid && mongoose.Types.ObjectId.isValid(rid)) batchObjectIds.push(rid);
      if (rhandle) batchHandles.push(rhandle);
    }
    const batchOr = [];
    if (batchObjectIds.length > 0) batchOr.push({ _id: { $in: batchObjectIds } });
    if (batchHandles.length > 0) batchOr.push({ handle: { $in: batchHandles } });

    const prefetchedProducts = batchOr.length > 0
      ? await Product.find({ $or: batchOr, isDeleted: { $ne: true } }).lean()
      : [];
    const productByIdMap = new Map();
    const productByHandleMap = new Map();
    const prefetchedIds = [];
    for (const p of prefetchedProducts) {
      productByIdMap.set(String(p._id), p);
      if (p.handle) productByHandleMap.set(String(p.handle).toLowerCase(), p);
      prefetchedIds.push(p._id);
    }

    const activeSalesList = prefetchedIds.length > 0
      ? await LaunchSale.find({
          productId: { $in: prefetchedIds },
          status: { $nin: ['paused', 'expired'] },
          startDateTime: { $lte: now },
          endDateTime: { $gt: now },
        }).lean()
      : [];
    const activeSaleByProdMap = new Map();
    for (const s of activeSalesList) {
      if (!activeSaleByProdMap.has(String(s.productId))) {
        activeSaleByProdMap.set(String(s.productId), s);
      }
    }

    for (const item of items) {
      const rawQty = Number(item?.quantity);
      if (!Number.isFinite(rawQty) || !Number.isInteger(rawQty) || rawQty < 1) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_QUANTITY',
          message: `Invalid quantity for "${item?.title || 'product'}". Quantity must be a whole number of at least 1.`,
        });
      }
      const qty = rawQty;
      const requestedTitle = String(item.title || 'Product').trim();
      const rawColorId = String(item.colorId || '').trim();
      const rawColorName = String(item.colorName || item.color || '').trim();
      const rawVariantId = String(item.variantId || '').trim();
      const requestedSku = normalizeSku(item.sku || '');
      const color = rawColorName;
      const handle = String(item.handle || item.productHandle || '').trim();
      const rawId = String(item.productId || item._id || '').trim();

      const matchedDbProduct =
        (rawId && productByIdMap.get(rawId)) ||
        (handle && productByHandleMap.get(handle.toLowerCase())) ||
        null;

      if (!matchedDbProduct) {
        return res.status(404).json({
          success: false,
          code: 'PRODUCT_NOT_FOUND',
          productTitle: requestedTitle,
          message: `"${requestedTitle}" is no longer available in our catalog.`,
        });
      }

      if (!isProductPubliclyVisible(matchedDbProduct, now)) {
        return res.status(400).json({
          success: false,
          code: 'PRODUCT_UNAVAILABLE',
          productId: matchedDbProduct._id,
          productHandle: matchedDbProduct.handle,
          productTitle: matchedDbProduct.title,
          message: `"${matchedDbProduct.title}" is not currently available for ordering.`,
        });
      }

      const defaultFallbackSize =
        matchedDbProduct.isObject || matchedDbProduct.category === 'VEYN-OBJECTS'
          ? 'ONE SIZE'
          : matchedDbProduct.availableSizes?.[0] || 'ONE SIZE';
      const normalizedSize = normalizeSizeName(item.size || defaultFallbackSize);
      const isColorVariantMode =
        matchedDbProduct.inventoryMode === 'color_size' ||
        (matchedDbProduct.hasColorVariants &&
          Array.isArray(matchedDbProduct.colorVariants) &&
          matchedDbProduct.colorVariants.length > 0);

      if (isColorVariantMode && !rawColorId && !rawColorName && !rawVariantId) {
        return res.status(400).json({
          success: false,
          code: 'COLOR_REQUIRED',
          productId: matchedDbProduct._id,
          productHandle: matchedDbProduct.handle,
          productTitle: matchedDbProduct.title,
          message: `Please select a color option for "${matchedDbProduct.title}" before ordering.`,
        });
      }

      const variantStatus = isColorVariantMode
        ? getVariantInventoryStatus(matchedDbProduct, {
            colorId: rawColorId,
            colorName: rawColorName,
            variantId: rawVariantId,
            size: normalizedSize,
          })
        : getSizeInventoryStatus(matchedDbProduct, normalizedSize);

      if (isColorVariantMode && !variantStatus.colorFound) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_COLOR',
          productId: matchedDbProduct._id,
          productHandle: matchedDbProduct.handle,
          productTitle: matchedDbProduct.title,
          color: rawColorName || rawColorId,
          message: `Selected color "${rawColorName || rawColorId}" is not available for "${matchedDbProduct.title}".`,
        });
      }

      if (!variantStatus.found) {
        const variantLabel = isColorVariantMode
          ? `${variantStatus.colorName} / ${normalizedSize}`
          : `Size ${normalizedSize}`;
        return res.status(400).json({
          success: false,
          code: 'INVALID_SIZE',
          productId: matchedDbProduct._id,
          productHandle: matchedDbProduct.handle,
          productTitle: matchedDbProduct.title,
          color: variantStatus.colorName || color,
          size: normalizedSize,
          message: `${variantLabel} is not valid for "${matchedDbProduct.title}". Please reselect an available option.`,
        });
      }

      if (
        isColorVariantMode &&
        requestedSku &&
        variantStatus.sku &&
        requestedSku !== normalizeSku(variantStatus.sku)
      ) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_SKU',
          productId: matchedDbProduct._id,
          productHandle: matchedDbProduct.handle,
          productTitle: matchedDbProduct.title,
          sku: requestedSku,
          message: `Variant SKU "${requestedSku}" does not match "${matchedDbProduct.title}" (${variantStatus.colorName} / ${variantStatus.size}).`,
        });
      }

      if (variantStatus.availableStock < qty) {
        const label = isColorVariantMode
          ? `${variantStatus.colorName} / Size ${variantStatus.size}`
          : `Size ${variantStatus.size}`;
        return res.status(409).json({
          success: false,
          code: variantStatus.availableStock === 0 ? 'OUT_OF_STOCK' : 'INSUFFICIENT_STOCK',
          productId: matchedDbProduct._id,
          productHandle: matchedDbProduct.handle,
          productTitle: matchedDbProduct.title,
          colorId: variantStatus.colorId || '',
          color: variantStatus.colorName || color,
          size: variantStatus.size,
          availableStock: variantStatus.availableStock,
          requestedQuantity: qty,
          message:
            variantStatus.availableStock === 0
              ? `"${matchedDbProduct.title}" (${label}) is currently sold out.`
              : `Only ${variantStatus.availableStock} unit(s) available for "${matchedDbProduct.title}" (${label}).`,
        });
      }

      // Compute canonical price (including active launch sale)
      let unitPrice = Number(matchedDbProduct.price) || 0;
      const activeSale = activeSaleByProdMap.get(String(matchedDbProduct._id)) || null;

      if (activeSale && Number(activeSale.discountPercentage) > 0) {
        unitPrice = Math.round(
          matchedDbProduct.price * (1 - Number(activeSale.discountPercentage) / 100)
        );
      }

      if (isNaN(unitPrice) || unitPrice < 0) {
        unitPrice = 0;
      }

      const basePrice = Math.max(0, Number(unitPrice) || 0);
      const accessoryCheck = resolveSelectedAccessoriesForProduct(
        matchedDbProduct,
        item.selectedAccessories || item.accessories || [],
        { strict: true, maxQuantity: qty }
      );
      if (!accessoryCheck.ok) {
        return res.status(400).json({
          success: false,
          code: accessoryCheck.code,
          productId: matchedDbProduct._id,
          productHandle: matchedDbProduct.handle,
          productTitle: matchedDbProduct.title,
          accessoryKey: accessoryCheck.accessoryKey,
          message: accessoryCheck.message,
        });
      }
      const selectedAccessories = accessoryCheck.selectedAccessories;
      const accessoriesTotal = accessoryCheck.accessoriesTotal;
      const itemTotal = basePrice * qty + accessoriesTotal;
      unitPrice = qty > 0 ? Math.round(itemTotal / qty) : basePrice;
      calculatedSubtotal += itemTotal;

      resolvedCouponItems.push({
        product: matchedDbProduct,
        quantity: qty,
        basePrice,
        accessoriesTotal,
        unitPrice,
        itemTotal,
        colorName: variantStatus.colorName || '',
        size: variantStatus.size,
        title: matchedDbProduct.title || requestedTitle,
      });

      const resolvedColorName = isColorVariantMode ? variantStatus.colorName : '';
      const resolvedThumbnail =
        (isColorVariantMode && variantStatus.colorImages?.[0]) ||
        item.thumbnail ||
        item.image ||
        matchedDbProduct.thumbnail ||
        matchedDbProduct.images?.[0] ||
        '';

      reservationPlan.push({
        productId: matchedDbProduct._id,
        productHandle: matchedDbProduct.handle,
        title: matchedDbProduct.title,
        colorId: variantStatus.colorId || '',
        colorName: variantStatus.colorName || '',
        colorHex: variantStatus.colorHex || '',
        variantId: variantStatus.variantId || '',
        size: variantStatus.size,
        quantity: qty,
        inventoryMode: variantStatus.inventoryMode,
        sku: variantStatus.sku || '',
      });

      verifiedItems.push({
        productId: matchedDbProduct._id,
        productHandle: matchedDbProduct.handle || handle,
        title: matchedDbProduct.title || requestedTitle,
        color: resolvedColorName,
        colorName: variantStatus.colorName || resolvedColorName,
        colorHex: variantStatus.colorHex || '',
        colorId: variantStatus.colorId || '',
        variantId: variantStatus.variantId || '',
        size: variantStatus.size,
        quantity: qty,
        unitPrice,
        basePrice,
        accessoriesTotal,
        selectedAccessories,
        itemTotal,
        url: item.url || '',
        thumbnail: resolvedThumbnail,
        sku: variantStatus.sku || '',
      });
    }

    // 5. Calculate Shipping & Authoritative Payment/COD Fee (never trust frontend fees/totals)
    const isKerala = isKeralaPincode(pincode);
    const baseShippingFee = isKerala ? 0 : 50;
    const codFee = resolvedPaymentMethod === 'whatsapp_cod' ? COD_SERVICE_FEE : 0;
    const initialPaymentStatus = resolvedPaymentMethod === 'whatsapp_cod' ? 'cod_pending' : 'unpaid';

    // 6. Calculate Authoritative Promotions & Discounts (manual code + automatic promos + stacking + usage limits)
    // Only trust authenticated req.user._id for user attribution — never client-supplied customer.userId
    const userId = req.user?._id || null;
    const promoEval = await evaluateCartPromotionsFromDB({
      code: discountCode,
      items: resolvedCouponItems,
      subtotal: calculatedSubtotal,
      itemsAlreadyResolved: true,
      customerPhone: phone,
      userId,
      pincode,
      isKerala,
      replaceAutoWithCode: Boolean(req.body.replaceAutoWithCode),
    });

    const trimmedInputCode = String(discountCode || '').trim().toUpperCase();
    if (trimmedInputCode && (!promoEval.manualCoupon || !promoEval.manualCoupon.valid)) {
      return res.status(400).json({
        success: false,
        couponError: true,
        reason: promoEval.manualCoupon?.reason || 'invalid_coupon',
        message: promoEval.manualCoupon?.message || `Coupon "${trimmedInputCode}" is invalid.`,
      });
    }

    const activeManual = promoEval.manualCoupon?.valid ? promoEval.manualCoupon : null;
    const activeAuto = promoEval.automaticPromotion?.valid ? promoEval.automaticPromotion : null;
    const primaryPromo = activeManual || activeAuto || null;

    const freeShippingGranted =
      doesPromotionGrantFreeShipping(activeManual, { isKerala, pincode }) ||
      doesPromotionGrantFreeShipping(activeAuto, { isKerala, pincode });
    const shippingFee = freeShippingGranted ? 0 : baseShippingFee;
    const shippingDiscount = Math.max(0, baseShippingFee - shippingFee);

    const roundedSubtotal = Math.max(0, Math.round(calculatedSubtotal));
    const discountAmount = Math.max(0, Math.round(promoEval.totalDiscountAmount || 0));
    const validatedDiscountCode = primaryPromo ? primaryPromo.code : '';

    // 7. Calculate Grand Total
    const totalAmount = Math.max(0, roundedSubtotal - discountAmount + shippingFee + codFee);

    // 8. Atomically Reserve Inventory for Every Item (with full compensating rollback on any conflict)
    // Deterministic ordering by productId+colorId+variantId+size avoids starvation across multi-item carts
    const orderedPlan = [...reservationPlan].sort((a, b) =>
      `${a.productId}-${a.colorId || ''}-${a.variantId || a.size}`.localeCompare(
        `${b.productId}-${b.colorId || ''}-${b.variantId || b.size}`
      )
    );

    for (const planItem of orderedPlan) {
      const reservedProduct = await atomicReserveStock(planItem);
      if (!reservedProduct) {
        await rollbackReservedEntries(reservedEntries);
        reservedEntries.length = 0;

        // Re-read current available stock to produce an accurate user-facing error
        const latestProduct = await Product.findById(planItem.productId).lean();
        const latestStatus = latestProduct
          ? planItem.inventoryMode === 'color_size'
            ? getVariantInventoryStatus(latestProduct, {
                colorId: planItem.colorId,
                colorName: planItem.colorName,
                variantId: planItem.variantId,
                size: planItem.size,
              })
            : getSizeInventoryStatus(latestProduct, planItem.size)
          : { availableStock: 0 };
        const label =
          planItem.inventoryMode === 'color_size' && planItem.colorName
            ? `${planItem.colorName} / Size ${planItem.size}`
            : `Size ${planItem.size}`;

        return res.status(409).json({
          success: false,
          code: latestStatus.availableStock === 0 ? 'OUT_OF_STOCK' : 'INSUFFICIENT_STOCK',
          productId: planItem.productId,
          productHandle: planItem.productHandle,
          productTitle: planItem.title,
          colorId: planItem.colorId || '',
          color: planItem.colorName || '',
          size: planItem.size,
          availableStock: latestStatus.availableStock,
          requestedQuantity: planItem.quantity,
          message:
            latestStatus.availableStock === 0
              ? `"${planItem.title}" (${label}) just sold out. Please update your cart.`
              : `Only ${latestStatus.availableStock} unit(s) remaining for "${planItem.title}" (${label}).`,
        });
      }

      reservedEntries.push({
        ...planItem,
        state: 'reserved',
        reservedAt: now,
        committedAt: null,
        releasedAt: null,
      });
    }

    // 8b. Atomically Reserve Coupon Usage Slots (prevents concurrent race over usageLimit / perCustomerLimit)
    const reservedCouponUsages = [];
    const promosToReserve = [
      activeManual?._couponDoc
        ? { doc: activeManual._couponDoc, savings: activeManual.discountAmount || 0 }
        : null,
      activeAuto?._couponDoc && String(activeAuto._couponDoc._id) !== String(activeManual?._couponDoc?._id)
        ? { doc: activeAuto._couponDoc, savings: activeAuto.discountAmount || 0 }
        : null,
    ].filter(Boolean);

    for (const pEntry of promosToReserve) {
      const couponReserve = await reserveCouponUsageAtomic({
        couponDoc: pEntry.doc,
        customerPhone: phone,
        userId,
        discountAmount: pEntry.savings,
        now,
      });
      if (!couponReserve.ok) {
        for (const u of reservedCouponUsages) {
          await rollbackCouponReservationDoc(u);
        }
        await rollbackReservedEntries(reservedEntries);
        reservedEntries.length = 0;
        return res.status(409).json({
          success: false,
          couponError: true,
          reason: couponReserve.reason,
          message: couponReserve.message,
        });
      }
      if (couponReserve.usageDoc) {
        reservedCouponUsages.push(couponReserve.usageDoc);
      }
    }

    // 9. Generate Guaranteed Unique Order Number & Persist Order
    const requestedRef = req.body.orderNumber || req.body.orderRef || '';
    const orderNumber = await generateUniqueOrderNumber(requestedRef);

    const deleteAt = computeOrderDeleteAt(now);

    const promotionBreakdown = primaryPromo
      ? {
          promotionId: activeManual?._couponDoc?._id || primaryPromo?._couponDoc?._id || null,
          automaticPromotionId: activeAuto?._couponDoc?._id || null,
          code: activeManual?.code || '',
          automaticPromotionCode: activeAuto?.code || '',
          promotionType:
            activeManual && activeAuto ? 'mixed' : primaryPromo.couponType || '',
          promotionCategory: primaryPromo.promotionCategory || '',
          automaticPromotionTitle: activeAuto?.customOfferTitle || activeAuto?.rulesSummary || '',
          manualDiscountAmount: activeManual ? activeManual.discountAmount : 0,
          automaticDiscountAmount: activeAuto ? activeAuto.discountAmount : 0,
          discountAmount,
          freeShipping: freeShippingGranted,
          shippingDiscount,
          eligibleSubtotal: primaryPromo.eligibleSubtotal || roundedSubtotal,
          freeQuantity:
            (activeManual?.freeQuantity || 0) + (activeAuto?.freeQuantity || 0),
          eligibleItems: primaryPromo.eligibleItems || [],
          rewardItems: [
            ...(activeAuto?.rewardItems || []),
            ...(activeManual?.rewardItems || []),
          ],
          rulesSummary: [activeAuto?.rulesSummary, activeManual?.rulesSummary]
            .filter(Boolean)
            .join(' + '),
        }
      : undefined;

    let newOrder;
    try {
      newOrder = await Order.create({
        orderNumber,
        customer: {
          name,
          phone,
          email,
          userId,
        },
        shippingAddress: {
          addressLine,
          pincode,
          isKerala,
        },
        items: verifiedItems,
        subtotal: roundedSubtotal,
        discountCode: validatedDiscountCode,
        discountAmount,
        ...(promotionBreakdown ? { promotionBreakdown } : {}),
        shippingFee,
        codFee,
        totalAmount,
        currency: 'INR',
        status: 'pending',
        paymentStatus: initialPaymentStatus,
        paymentMethod: resolvedPaymentMethod,
        whatsappHandoffAt: now,
        createdAt: now,
        deleteAt,
        inventoryStatus: reservedEntries.length > 0 ? 'reserved' : 'none',
        inventoryReservations: reservedEntries,
        source,
        notes: String(notes || '').trim(),
        ip: req.ip || '',
        userAgent: req.get('user-agent') || '',
      });
    } catch (createErr) {
      for (const u of reservedCouponUsages) {
        await rollbackCouponReservationDoc(u);
      }
      throw createErr;
    }

    for (const u of reservedCouponUsages) {
      await linkCouponUsageToOrder(u._id, newOrder._id, newOrder.orderNumber);
    }
    invalidateProductRelatedCaches();

    return res.status(201).json({
      success: true,
      message: 'Order created successfully.',
      orderNumber: newOrder.orderNumber,
      order: {
        id: newOrder._id,
        orderNumber: newOrder.orderNumber,
        subtotal: newOrder.subtotal,
        discountCode: newOrder.discountCode,
        discountAmount: newOrder.discountAmount,
        customOfferTitle: primaryPromo?.customOfferTitle || '',
        couponType: primaryPromo?.couponType || '',
        targetCategoryName: primaryPromo?.targetCategoryName || '',
        targetProductTitle: primaryPromo?.targetProductTitle || '',
        minOrderValue: primaryPromo?.minOrderValue || 0,
        eligibleSubtotal: primaryPromo?.eligibleSubtotal || 0,
        promotionBreakdown: newOrder.promotionBreakdown || null,
        shippingFee: newOrder.shippingFee,
        codFee: newOrder.codFee,
        totalAmount: newOrder.totalAmount,
        paymentMethod: newOrder.paymentMethod,
        paymentStatus: newOrder.paymentStatus,
        items: newOrder.items,
        status: newOrder.status,
        inventoryStatus: newOrder.inventoryStatus,
        createdAt: newOrder.createdAt,
        deleteAt: newOrder.deleteAt,
      },
    });
  } catch (error) {
    if (reservedEntries.length > 0) {
      await rollbackReservedEntries(reservedEntries);
    }
    console.error('[Order Controller] Create order failed:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to create order. Please try again.',
      error: getSafeErrorMessage(error, 'ORDER_CREATE_ERROR'),
    });
  }
};

/**
 * GET /api/orders/:orderNumber
 * Public order reference lookup (sanitized)
 */
export const getOrderByNumber = async (req, res) => {
  try {
    await connectDB();
    const { orderNumber } = req.params;

    if (!orderNumber) {
      return res.status(400).json({
        success: false,
        message: 'Order number is required.',
      });
    }

    const order = await Order.findOne({
      orderNumber: String(orderNumber).trim().toUpperCase(),
    })
      .select('orderNumber status paymentStatus paymentMethod shippingFee codFee createdAt totalAmount items')
      .lean();

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'No order found with this reference number.',
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        orderNumber: order.orderNumber,
        status: order.status,
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        shippingFee: Number(order.shippingFee || 0),
        codFee: Number(order.codFee || 0),
        createdAt: order.createdAt,
        totalAmount: order.totalAmount,
        itemCount: order.items?.length || 0,
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Error looking up order.',
    });
  }
};

/**
 * GET /api/orders
 * Admin route to list orders with filters and pagination
 */
export const getAllOrders = async (req, res) => {
  try {
    await connectDB();
    const { status, search, page = 1, limit = 50 } = req.query;

    const query = {};
    if (status) {
      const cleanStatus = String(status).trim();
      if (cleanStatus) {
        query.status = cleanStatus;
      }
    }
    if (search) {
      const safeSearch = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { orderNumber: new RegExp(safeSearch, 'i') },
        { 'customer.phone': new RegExp(safeSearch, 'i') },
        { 'customer.name': new RegExp(safeSearch, 'i') },
      ];
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
    const skip = (pageNum - 1) * limitNum;
    const [orders, total] = await Promise.all([
      Order.find(query)
        .select('-inventoryReservations -userAgent -ip')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      Order.countDocuments(query),
    ]);

    return res.status(200).json({
      success: true,
      data: orders,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        pages: Math.ceil(total / limitNum),
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve orders.',
    });
  }
};

/**
 * Valid order status values and allowed state transitions
 */
const VALID_ORDER_STATUSES = [
  'pending',
  'whatsapp_opened',
  'contacted',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
];

const VALID_PAYMENT_STATUSES = ['unpaid', 'paid', 'cod_pending', 'refunded'];

const ALLOWED_ORDER_TRANSITIONS = {
  pending: ['whatsapp_opened', 'contacted', 'confirmed', 'cancelled'],
  whatsapp_opened: ['pending', 'contacted', 'confirmed', 'cancelled'],
  contacted: ['pending', 'confirmed', 'cancelled'],
  confirmed: ['pending', 'processing', 'shipped', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered', 'cancelled'],
  delivered: ['cancelled'],
  cancelled: ['pending', 'confirmed'], // Reopening cancelled orders validates and re-reserves stock safely
};

const COMMIT_ORDER_STATUSES = new Set(['confirmed', 'processing', 'shipped', 'delivered']);
const REOPEN_ORDER_STATUSES = new Set(['pending', 'whatsapp_opened', 'contacted', 'confirmed']);

/**
 * PATCH /api/orders/:id/status
 * Admin route to update order status or payment status with state machine validation
 * and atomic, idempotent inventory reservation commit / release / reopen handling.
 */
export const updateOrderStatus = async (req, res) => {
  try {
    await connectDB();
    const { id } = req.params;
    const { status, paymentStatus, notes } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID format.' });
    }

    const order = await Order.findById(id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    let cleanStatus = order.status;
    let statusChanged = false;

    // 1. Validate Status Transition BEFORE mutating any inventory
    if (status !== undefined) {
      cleanStatus = String(status).toLowerCase().trim();
      if (!VALID_ORDER_STATUSES.includes(cleanStatus)) {
        return res.status(400).json({
          success: false,
          message: `Invalid status "${status}". Allowed values: ${VALID_ORDER_STATUSES.join(', ')}`,
        });
      }

      if (cleanStatus !== order.status) {
        const allowedNext = ALLOWED_ORDER_TRANSITIONS[order.status] || [];
        if (!allowedNext.includes(cleanStatus)) {
          return res.status(400).json({
            success: false,
            message: `Invalid status transition: Cannot move order from "${order.status}" to "${cleanStatus}". Allowed transitions: ${allowedNext.join(', ') || 'None'}.`,
          });
        }
        statusChanged = true;
      }
    }

    // 2. Validate Payment Status if paymentStatus update requested
    let nextPaymentStatus = order.paymentStatus;
    if (paymentStatus !== undefined) {
      const cleanPayment = String(paymentStatus).toLowerCase().trim();
      if (!VALID_PAYMENT_STATUSES.includes(cleanPayment)) {
        return res.status(400).json({
          success: false,
          message: `Invalid payment status "${paymentStatus}". Allowed values: ${VALID_PAYMENT_STATUSES.join(', ')}`,
        });
      }
      nextPaymentStatus = cleanPayment;
    }

    // 3. Atomically transition inventory reservation state (at most once)
    const now = new Date();
    const reservations = Array.isArray(order.inventoryReservations) ? order.inventoryReservations : [];

    if (statusChanged && reservations.length > 0) {
      if (cleanStatus === 'cancelled') {
        // Claim either 'reserved' -> 'released' or 'committed' -> 'released'
        const claimedReserved = await Order.findOneAndUpdate(
          { _id: order._id, inventoryStatus: 'reserved' },
          { $set: { inventoryStatus: 'released' } },
          { new: true }
        );

        if (claimedReserved) {
          for (const entry of reservations) {
            if (entry.state === 'reserved') {
              await atomicReleaseReservedStock(entry);
              entry.state = 'released';
              entry.releasedAt = now;
            }
          }
          order.inventoryStatus = 'released';
        } else {
          const claimedCommitted = await Order.findOneAndUpdate(
            { _id: order._id, inventoryStatus: 'committed' },
            { $set: { inventoryStatus: 'released' } },
            { new: true }
          );
          if (claimedCommitted) {
            for (const entry of reservations) {
              if (entry.state === 'committed') {
                await atomicRestoreCommittedStock(entry);
                entry.state = 'released';
                entry.releasedAt = now;
              }
            }
            order.inventoryStatus = 'released';
          }
        }
      } else if (order.status === 'cancelled' && REOPEN_ORDER_STATUSES.has(cleanStatus)) {
        // Reopening a cancelled order: re-validate stock availability and reserve atomically before reopening
        if (order.inventoryStatus === 'released') {
          const claimedReopen = await Order.findOneAndUpdate(
            { _id: order._id, status: 'cancelled', inventoryStatus: 'released' },
            { $set: { inventoryStatus: 'reserved' } },
            { new: true }
          );

          if (!claimedReopen) {
            return res.status(409).json({
              success: false,
              code: 'CONCURRENT_UPDATE',
              message: 'Order status was updated concurrently. Please refresh and try again.',
            });
          }

          const releasedEntries = reservations.filter((entry) => entry.state === 'released');
          const orderedReopenEntries = [...releasedEntries].sort((a, b) =>
            `${a.productId}-${a.colorId || ''}-${a.variantId || a.size}`.localeCompare(
              `${b.productId}-${b.colorId || ''}-${b.variantId || b.size}`
            )
          );

          const newlyReserved = [];
          for (const entry of orderedReopenEntries) {
            const reservedProduct = await atomicReserveStock(entry);
            if (!reservedProduct) {
              await rollbackReservedEntries(newlyReserved);
              await Order.updateOne(
                { _id: order._id },
                { $set: { inventoryStatus: 'released' } }
              );
              const label =
                entry.inventoryMode === 'color_size' && entry.colorName
                  ? `${entry.colorName} / Size ${entry.size}`
                  : `Size ${entry.size}`;
              return res.status(409).json({
                success: false,
                code: 'INSUFFICIENT_STOCK',
                message: `Cannot reopen order #${order.orderNumber}: "${entry.title || 'Product'}" (${label}) no longer has sufficient available stock.`,
              });
            }
            newlyReserved.push(entry);
          }

          if (COMMIT_ORDER_STATUSES.has(cleanStatus)) {
            await Order.updateOne(
              { _id: order._id },
              { $set: { inventoryStatus: 'committed' } }
            );
            for (const entry of orderedReopenEntries) {
              await atomicCommitReservedStock(entry);
              entry.state = 'committed';
              entry.committedAt = now;
              entry.releasedAt = null;
            }
            order.inventoryStatus = 'committed';
          } else {
            for (const entry of orderedReopenEntries) {
              entry.state = 'reserved';
              entry.reservedAt = now;
              entry.releasedAt = null;
            }
            order.inventoryStatus = 'reserved';
          }
        }
      } else if (COMMIT_ORDER_STATUSES.has(cleanStatus)) {
        const claimedForCommit = await Order.findOneAndUpdate(
          { _id: order._id, inventoryStatus: 'reserved' },
          { $set: { inventoryStatus: 'committed' } },
          { new: true }
        );

        if (claimedForCommit) {
          for (const entry of reservations) {
            if (entry.state === 'reserved') {
              await atomicCommitReservedStock(entry);
              entry.state = 'committed';
              entry.committedAt = now;
            }
          }
          order.inventoryStatus = 'committed';
        }
      }
    }

    // 4. Persist Order Status, Payment Status, Notes & Updated Reservation Array
    order.status = cleanStatus;
    order.paymentStatus = nextPaymentStatus;
    if (typeof notes === 'string') {
      order.notes = notes.trim();
    }

    await order.save();

    // Update coupon usage ledger cleanly based on order confirmation/cancellation lifecycle
    if (cleanStatus === 'cancelled') {
      await releaseOrderCouponUsage(order._id, now);
    } else if (COMMIT_ORDER_STATUSES.has(cleanStatus) || nextPaymentStatus === 'paid') {
      await consumeOrderCouponUsage(order._id, now);
    }

    invalidateProductRelatedCaches();

    return res.status(200).json({
      success: true,
      message: 'Order status updated successfully.',
      data: order,
    });
  } catch (error) {
    console.error('[Order Controller] Status update error:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Failed to update order status.',
      error: getSafeErrorMessage(error, 'ORDER_STATUS_ERROR'),
    });
  }
};

const DEFAULT_SHIPPING_SENDER = {
  name: 'VEYNCORE',
  phone: '',
  addressLine: '',
  cityDistrict: '',
  state: '',
  pincode: '',
};

const normalizeSenderSettingsPayload = (raw = {}) => ({
  name: String(raw.name || 'VEYNCORE').trim().slice(0, 80) || 'VEYNCORE',
  phone: String(raw.phone || '').trim().slice(0, 24),
  addressLine: String(raw.addressLine || '').trim().slice(0, 300),
  cityDistrict: String(raw.cityDistrict || '').trim().slice(0, 100),
  state: String(raw.state || '').trim().slice(0, 80),
  pincode: String(raw.pincode || '').replace(/\s/g, '').trim().slice(0, 6),
});

/**
 * GET /api/orders/sender-settings
 * Admin route to fetch persisted VEYNCORE sender/dispatch details for shipping labels
 */
export const getSenderSettings = async (req, res) => {
  try {
    await connectDB();
    const doc = await SiteContent.findOne({ key: 'main_site_content' })
      .select('+shippingSender')
      .lean();

    const sender = normalizeSenderSettingsPayload(doc?.shippingSender || DEFAULT_SHIPPING_SENDER);

    return res.status(200).json({
      success: true,
      data: sender,
    });
  } catch (error) {
    console.error('[Order Controller] Fetch sender settings error:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Failed to load sender details.',
    });
  }
};

/**
 * PUT /api/orders/sender-settings
 * Admin route to update VEYNCORE sender/dispatch details stored on SiteContent
 */
export const updateSenderSettings = async (req, res) => {
  try {
    await connectDB();
    const normalized = normalizeSenderSettingsPayload(req.body || {});

    if (normalized.pincode && !/^[1-9][0-9]{5}$/.test(normalized.pincode)) {
      return res.status(400).json({
        success: false,
        message: 'Sender PIN code must be a valid 6-digit Indian postal code.',
      });
    }

    if (normalized.phone) {
      const digits = normalized.phone.replace(/\D/g, '');
      if (digits.length < 10) {
        return res.status(400).json({
          success: false,
          message: 'Sender mobile number must contain at least 10 digits.',
        });
      }
    }

    const updated = await SiteContent.findOneAndUpdate(
      { key: 'main_site_content' },
      { $set: { shippingSender: normalized } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    )
      .select('+shippingSender')
      .lean();

    return res.status(200).json({
      success: true,
      message: 'Shipping sender details saved.',
      data: normalizeSenderSettingsPayload(updated?.shippingSender || normalized),
    });
  } catch (error) {
    console.error('[Order Controller] Update sender settings error:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Failed to save sender details.',
    });
  }
};
