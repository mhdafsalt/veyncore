import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import Order, { computeOrderDeleteAt } from '../models/order.model.js';
import Product, {
  isProductPubliclyVisible,
  publishDueScheduledProducts,
} from '../models/product.model.js';
import LaunchSale from '../models/launchSale.model.js';
import { evaluateCouponCodeFromDB } from './coupon.controller.js';
import {
  computeInventorySummary,
  getSizeInventoryStatus,
  normalizeSizeName,
} from '../utils/inventoryUtils.js';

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
const evaluateDiscount = async (code, resolvedItems, subtotal) => {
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
const generateUniqueOrderNumber = async (requestedRef = '') => {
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
  const summary = computeInventorySummary(productDoc);
  return Product.updateOne(
    { _id: productDoc._id },
    {
      $set: {
        stock: summary.totalPhysicalStock,
        reservedStock: summary.totalReservedStock,
        availableStock: summary.totalAvailableStock,
        inStock: summary.inStock,
      },
    }
  );
};

/**
 * Atomically reserves requested quantity for a single product + size in MongoDB.
 * Uses conditional $expr so stock - reservedStock >= qty must hold at write time.
 */
const atomicReserveStock = async ({ productId, size, quantity, inventoryMode }) => {
  const normalizedSize = normalizeSizeName(size) || 'ONE SIZE';
  const qty = Math.floor(Number(quantity) || 0);
  if (qty <= 0) return null;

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
      inventoryMode: { $ne: 'size' },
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
const atomicReleaseReservedStock = async ({ productId, size, quantity, inventoryMode }) => {
  const normalizedSize = normalizeSizeName(size) || 'ONE SIZE';
  const qty = Math.floor(Number(quantity) || 0);
  if (qty <= 0 || !productId) return null;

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
      inventoryMode: { $ne: 'size' },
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
const atomicCommitReservedStock = async ({ productId, size, quantity, inventoryMode }) => {
  const normalizedSize = normalizeSizeName(size) || 'ONE SIZE';
  const qty = Math.floor(Number(quantity) || 0);
  if (qty <= 0 || !productId) return null;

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
      inventoryMode: { $ne: 'size' },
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
const atomicRestoreCommittedStock = async ({ productId, size, quantity, inventoryMode }) => {
  const normalizedSize = normalizeSizeName(size) || 'ONE SIZE';
  const qty = Math.floor(Number(quantity) || 0);
  if (qty <= 0 || !productId) return null;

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
    { _id: productId, inventoryMode: { $ne: 'size' } },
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
      source = 'whatsapp_checkout',
      notes = '',
    } = req.body || {};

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
      const color = String(item.color || item.variant || item.fit || 'Standard').trim();
      const handle = String(item.handle || item.productHandle || '').trim();
      const rawId = String(item.productId || item._id || '').trim();

      let matchedDbProduct = null;
      if (rawId && mongoose.Types.ObjectId.isValid(rawId)) {
        matchedDbProduct = await Product.findOne({ _id: rawId, isDeleted: { $ne: true } }).lean();
      }
      if (!matchedDbProduct && handle) {
        matchedDbProduct = await Product.findOne({
          handle: handle.toLowerCase(),
          isDeleted: { $ne: true },
        }).lean();
      }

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
      const sizeStatus = getSizeInventoryStatus(matchedDbProduct, normalizedSize);

      if (!sizeStatus.found) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_SIZE',
          productId: matchedDbProduct._id,
          productHandle: matchedDbProduct.handle,
          productTitle: matchedDbProduct.title,
          size: normalizedSize,
          message: `Size "${normalizedSize}" is not valid for "${matchedDbProduct.title}". Please reselect an available size.`,
        });
      }

      if (sizeStatus.availableStock < qty) {
        return res.status(409).json({
          success: false,
          code: sizeStatus.availableStock === 0 ? 'OUT_OF_STOCK' : 'INSUFFICIENT_STOCK',
          productId: matchedDbProduct._id,
          productHandle: matchedDbProduct.handle,
          productTitle: matchedDbProduct.title,
          size: sizeStatus.size,
          availableStock: sizeStatus.availableStock,
          requestedQuantity: qty,
          message:
            sizeStatus.availableStock === 0
              ? `"${matchedDbProduct.title}" (Size ${sizeStatus.size}) is currently sold out.`
              : `Only ${sizeStatus.availableStock} unit(s) available for "${matchedDbProduct.title}" (Size ${sizeStatus.size}).`,
        });
      }

      // Compute canonical price (including active launch sale)
      let unitPrice = Number(matchedDbProduct.price) || 0;
      const activeSale = await LaunchSale.findOne({
        productId: matchedDbProduct._id,
        status: { $nin: ['paused', 'expired'] },
        startDateTime: { $lte: now },
        endDateTime: { $gt: now },
      }).lean();

      if (activeSale && Number(activeSale.discountPercentage) > 0) {
        unitPrice = Math.round(
          matchedDbProduct.price * (1 - Number(activeSale.discountPercentage) / 100)
        );
      }

      if (isNaN(unitPrice) || unitPrice < 0) {
        unitPrice = 0;
      }

      const itemTotal = unitPrice * qty;
      calculatedSubtotal += itemTotal;

      resolvedCouponItems.push({
        product: matchedDbProduct,
        quantity: qty,
        unitPrice,
        itemTotal,
      });

      reservationPlan.push({
        productId: matchedDbProduct._id,
        productHandle: matchedDbProduct.handle,
        title: matchedDbProduct.title,
        size: sizeStatus.size,
        quantity: qty,
        inventoryMode: sizeStatus.inventoryMode,
        sku: sizeStatus.sku || '',
      });

      verifiedItems.push({
        productId: matchedDbProduct._id,
        productHandle: matchedDbProduct.handle || handle,
        title: matchedDbProduct.title || requestedTitle,
        color,
        size: sizeStatus.size,
        quantity: qty,
        unitPrice,
        itemTotal,
        url: item.url || '',
        thumbnail: item.thumbnail || item.image || matchedDbProduct.thumbnail || '',
        sku: sizeStatus.sku || '',
      });
    }

    // 5. Calculate Shipping (Kerala = Free, Outside Kerala = ₹50)
    const isKerala = isKeralaPincode(pincode);
    const shippingFee = isKerala ? 0 : 50;

    // 6. Calculate Discounts (authoritative DB coupon validation)
    const discountEvaluation = await evaluateDiscount(
      discountCode,
      resolvedCouponItems,
      calculatedSubtotal
    );
    const discountAmount = discountEvaluation.amount;
    const validatedDiscountCode = discountEvaluation.valid ? discountEvaluation.code : '';

    // 7. Calculate Grand Total
    const totalAmount = Math.max(0, calculatedSubtotal - discountAmount + shippingFee);

    // 8. Atomically Reserve Inventory for Every Item (with full compensating rollback on any conflict)
    // Deterministic ordering by productId+size avoids starvation patterns across multi-item carts
    const orderedPlan = [...reservationPlan].sort((a, b) =>
      `${a.productId}-${a.size}`.localeCompare(`${b.productId}-${b.size}`)
    );

    for (const planItem of orderedPlan) {
      const reservedProduct = await atomicReserveStock(planItem);
      if (!reservedProduct) {
        await rollbackReservedEntries(reservedEntries);
        reservedEntries.length = 0;

        // Re-read current available stock to produce an accurate user-facing error
        const latestProduct = await Product.findById(planItem.productId).lean();
        const latestStatus = latestProduct
          ? getSizeInventoryStatus(latestProduct, planItem.size)
          : { availableStock: 0 };

        return res.status(409).json({
          success: false,
          code: latestStatus.availableStock === 0 ? 'OUT_OF_STOCK' : 'INSUFFICIENT_STOCK',
          productId: planItem.productId,
          productHandle: planItem.productHandle,
          productTitle: planItem.title,
          size: planItem.size,
          availableStock: latestStatus.availableStock,
          requestedQuantity: planItem.quantity,
          message:
            latestStatus.availableStock === 0
              ? `"${planItem.title}" (Size ${planItem.size}) just sold out. Please update your cart.`
              : `Only ${latestStatus.availableStock} unit(s) remaining for "${planItem.title}" (Size ${planItem.size}).`,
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

    // 9. Generate Guaranteed Unique Order Number & Persist Order
    const requestedRef = req.body.orderNumber || req.body.orderRef || '';
    const orderNumber = await generateUniqueOrderNumber(requestedRef);

    const deleteAt = computeOrderDeleteAt(now);

    const newOrder = await Order.create({
      orderNumber,
      customer: {
        name,
        phone,
        email,
        userId: req.user?._id || customer.userId || null,
      },
      shippingAddress: {
        addressLine,
        pincode,
        isKerala,
      },
      items: verifiedItems,
      subtotal: calculatedSubtotal,
      discountCode: validatedDiscountCode,
      discountAmount,
      shippingFee,
      totalAmount,
      currency: 'INR',
      status: 'pending',
      paymentStatus: 'unpaid',
      paymentMethod: 'whatsapp_cod',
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
        couponType: discountEvaluation.details?.couponType || '',
        targetCategoryName: discountEvaluation.details?.targetCategoryName || '',
        targetProductTitle: discountEvaluation.details?.targetProductTitle || '',
        minOrderValue: discountEvaluation.details?.minOrderValue || 0,
        eligibleSubtotal: discountEvaluation.details?.eligibleSubtotal || 0,
        shippingFee: newOrder.shippingFee,
        totalAmount: newOrder.totalAmount,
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
      error: error.message,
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
    }).lean();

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
      query.status = status;
    }
    if (search) {
      const safeSearch = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { orderNumber: new RegExp(safeSearch, 'i') },
        { 'customer.phone': new RegExp(safeSearch, 'i') },
        { 'customer.name': new RegExp(safeSearch, 'i') },
      ];
    }

    const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    const [orders, total] = await Promise.all([
      Order.find(query).sort({ createdAt: -1 }).skip(skip).limit(parseInt(limit, 10)).lean(),
      Order.countDocuments(query),
    ]);

    return res.status(200).json({
      success: true,
      data: orders,
      pagination: {
        total,
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        pages: Math.ceil(total / parseInt(limit, 10)),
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
  whatsapp_opened: ['contacted', 'confirmed', 'cancelled'],
  contacted: ['confirmed', 'cancelled'],
  confirmed: ['processing', 'shipped', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered', 'cancelled'],
  delivered: ['cancelled'],
  cancelled: [], // Terminal state
};

const COMMIT_ORDER_STATUSES = new Set(['confirmed', 'processing', 'shipped', 'delivered']);

/**
 * PATCH /api/orders/:id/status
 * Admin route to update order status or payment status with state machine validation
 * and atomic, idempotent inventory reservation commit / release handling.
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
            message: `Invalid status transition: Cannot move order from "${order.status}" to "${cleanStatus}". Allowed transitions: ${allowedNext.join(', ') || 'None (terminal)'}.`,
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
      error: error.message,
    });
  }
};
