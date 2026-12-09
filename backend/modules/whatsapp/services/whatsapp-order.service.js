import mongoose from 'mongoose';
import Order, { computeOrderDeleteAt } from '../../../models/order.model.js';
import Product, {
  isProductPubliclyVisible,
  publishDueScheduledProducts,
} from '../../../models/product.model.js';
import LaunchSale from '../../../models/launchSale.model.js';
import {
  atomicReserveStock,
  atomicReleaseReservedStock,
  generateUniqueOrderNumber,
} from '../../../controllers/order.controller.js';
import {
  computeInventorySummary,
  getColorVariants,
  getProductDisplaySizes,
  getSizeInventoryStatus,
  getVariantInventoryStatus,
  normalizeSizeName,
} from '../../../utils/inventoryUtils.js';
import { createOrReusePaymentLinkForOrder } from '../../razorpay/services/razorpay-payment.service.js';
import { createOrReuseQrCodeForOrder } from '../../razorpay/services/razorpay-qr.service.js';
import { isValidIndianMobile10, isValidIndianPincode } from '../validators/whatsapp.validator.js';

const escapeRegex = (s = '') => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const isKeralaPincode = (pincode) => /^(67|68|69)/.test(String(pincode || '').replace(/\s/g, ''));

/**
 * Resolves live effective INR price (base price or active Launch Sale discounted price) from DB.
 */
export const resolveEffectiveProductPrice = async (productDoc, now = new Date()) => {
  let unitPrice = Number(productDoc?.price) || 0;
  const activeSale = await LaunchSale.findOne({
    productId: productDoc._id,
    status: { $nin: ['paused', 'expired'] },
    startDateTime: { $lte: now },
    endDateTime: { $gt: now },
  }).lean();

  if (activeSale && Number(activeSale.discountPercentage) > 0) {
    unitPrice = Math.round(unitPrice * (1 - Number(activeSale.discountPercentage) / 100));
  }
  return Math.max(0, Number.isFinite(unitPrice) ? unitPrice : 0);
};

/**
 * Lists top publicly visible VEYNCORE catalog items or searches by name / /products/<handle> link.
 */
export const findPublicCatalogProducts = async (queryText = '', limit = 5) => {
  const now = new Date();
  await publishDueScheduledProducts(now);

  const clean = String(queryText || '').trim();
  let handleMatch = '';
  const urlMatch = clean.match(/\/products\/([a-z0-9-_]+)/i);
  if (urlMatch?.[1]) {
    handleMatch = urlMatch[1].toLowerCase();
  }

  const baseFilter = {
    isDeleted: { $ne: true },
    isActive: { $ne: false },
    $or: [
      { publishStatus: 'published' },
      { publishStatus: { $exists: false } },
      { publishStatus: null },
    ],
  };

  let docs = [];
  if (handleMatch) {
    docs = await Product.find({ ...baseFilter, handle: handleMatch }).limit(limit).lean();
  }
  if (docs.length === 0 && clean) {
    const rx = new RegExp(escapeRegex(clean), 'i');
    docs = await Product.find({
      ...baseFilter,
      $and: [{ $or: [{ title: rx }, { handle: rx }, { subCategory: rx }] }],
    })
      .sort({ featured: -1, createdAt: -1 })
      .limit(limit)
      .lean();
  }
  if (docs.length === 0 && !clean) {
    docs = await Product.find(baseFilter)
      .sort({ featured: -1, createdAt: -1 })
      .limit(limit)
      .lean();
  }

  const visible = docs.filter((d) => isProductPubliclyVisible(d, now));
  const enriched = [];

  for (const prod of visible) {
    const effectivePrice = await resolveEffectiveProductPrice(prod, now);
    const invSummary = computeInventorySummary(prod);
    const colors = getColorVariants(prod);
    enriched.push({
      _id: prod._id,
      handle: prod.handle,
      title: prod.title,
      price: effectivePrice,
      availableStock: invSummary.totalAvailableStock,
      inStock: invSummary.inStock,
      hasColorVariants: colors.length > 0,
      colors: colors.map((c) => ({
        colorId: c.colorId,
        name: c.name,
        sizes: (c.sizeVariants || [])
          .filter((sv) => sv && sv.isActive !== false && (Number(sv.stock || 0) - Number(sv.reservedStock || 0)) > 0)
          .map((sv) => sv.size),
      })),
      sizes: colors.length > 0 ? [] : getProductDisplaySizes(prod),
      thumbnail: prod.thumbnail || prod.images?.[0] || '',
    });
  }

  return enriched;
};

/**
 * Looks up customer order status securely matching customer 10-digit phone or explicit orderNumber.
 */
export const lookupCustomerOrderStatus = async (phone10, explicitOrderNumber = '') => {
  const cleanNum = String(explicitOrderNumber || '').trim().toUpperCase();
  const cleanPhone10 = String(phone10 || '').replace(/\D/g, '').slice(-10);

  if (cleanNum) {
    const order = await Order.findOne({ orderNumber: cleanNum }).lean();
    if (!order) return null;
    if (cleanPhone10 && order.customer?.phone && order.customer.phone !== cleanPhone10) {
      return null;
    }
    return order;
  }

  if (!cleanPhone10) return null;
  return Order.findOne({ 'customer.phone': cleanPhone10 }).sort({ createdAt: -1 }).lean();
};

/**
 * Validates product availability, variant/size stock, server-side pricing, shipping fee,
 * atomically reserves inventory, and creates a standard VEYNCORE Order in `orders`.
 */
export const createWhatsappOrderFromSession = async ({
  productId,
  colorName = '',
  size = '',
  quantity = 1,
  customerName,
  phone10,
  addressLine,
  pincode,
  whatsappMessageId = '',
}) => {
  if (!isValidIndianMobile10(phone10)) {
    throw new Error('A valid 10-digit Indian mobile number is required.');
  }
  if (!customerName || String(customerName).trim().length < 2) {
    throw new Error('Customer name (at least 2 characters) is required.');
  }
  if (!addressLine || String(addressLine).trim().length < 5) {
    throw new Error('Complete delivery address is required.');
  }
  if (!isValidIndianPincode(pincode)) {
    throw new Error('A valid 6-digit Indian pincode is required.');
  }

  // Idempotency guard against duplicate messageId creating a duplicate order
  if (whatsappMessageId) {
    const existingByNote = await Order.findOne({
      notes: { $regex: escapeRegex(`wa_msg:${whatsappMessageId}`), $options: 'i' },
    }).lean();
    if (existingByNote) {
      return { order: existingByNote, duplicate: true };
    }
  }

  if (!productId || !mongoose.Types.ObjectId.isValid(productId)) {
    throw new Error('Please choose a valid product first.');
  }

  const now = new Date();
  await publishDueScheduledProducts(now);

  const prod = await Product.findOne({ _id: productId, isDeleted: { $ne: true } }).lean();
  if (!prod || !isProductPubliclyVisible(prod, now)) {
    throw new Error('Selected product is currently unavailable.');
  }

  const qty = Math.max(1, Math.floor(Number(quantity) || 1));
  const isColorMode =
    prod.inventoryMode === 'color_size' ||
    (prod.hasColorVariants && Array.isArray(prod.colorVariants) && prod.colorVariants.length > 0);
  const fallbackSize =
    prod.isObject || prod.category === 'VEYN-OBJECTS'
      ? 'ONE SIZE'
      : prod.availableSizes?.[0] || 'ONE SIZE';
  const normalizedSize = normalizeSizeName(size || fallbackSize);

  const variantStatus = isColorMode
    ? getVariantInventoryStatus(prod, { colorName, size: normalizedSize })
    : getSizeInventoryStatus(prod, normalizedSize);

  if (isColorMode && !variantStatus.colorFound) {
    throw new Error(`Selected color "${colorName}" is not available for ${prod.title}.`);
  }
  if (!variantStatus.found) {
    throw new Error(`Size "${normalizedSize}" is not valid for ${prod.title}.`);
  }
  if (variantStatus.availableStock < qty) {
    throw new Error(
      variantStatus.availableStock === 0
        ? `"${prod.title}" (${variantStatus.size}) is currently sold out.`
        : `Only ${variantStatus.availableStock} unit(s) remaining for "${prod.title}" (${variantStatus.size}).`
    );
  }

  const unitPrice = await resolveEffectiveProductPrice(prod, now);
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    throw new Error('Unable to verify product price for checkout.');
  }

  const subtotal = unitPrice * qty;
  const cleanPincode = String(pincode).replace(/\s/g, '');
  const isKerala = isKeralaPincode(cleanPincode);
  const shippingFee = isKerala ? 0 : 50;
  const totalAmount = Math.max(0, subtotal + shippingFee);

  const planEntry = {
    productId: prod._id,
    productHandle: prod.handle || '',
    title: prod.title,
    colorId: variantStatus.colorId || '',
    colorName: variantStatus.colorName || '',
    colorHex: variantStatus.colorHex || '',
    variantId: variantStatus.variantId || '',
    size: variantStatus.size,
    quantity: qty,
    inventoryMode: variantStatus.inventoryMode,
    sku: variantStatus.sku || '',
  };

  const reservedDoc = await atomicReserveStock(planEntry);
  if (!reservedDoc) {
    throw new Error(`Sorry, "${prod.title}" (${variantStatus.size}) just went out of stock.`);
  }

  try {
    const orderNumber = await generateUniqueOrderNumber('');
    const deleteAt = computeOrderDeleteAt(now);
    const resolvedThumbnail =
      (isColorMode && variantStatus.colorImages?.[0]) || prod.thumbnail || prod.images?.[0] || '';

    const order = await Order.create({
      orderNumber,
      customer: {
        name: String(customerName).trim(),
        phone: String(phone10).trim(),
        email: '',
        userId: null,
      },
      shippingAddress: {
        addressLine: String(addressLine).trim(),
        pincode: cleanPincode,
        isKerala,
      },
      items: [
        {
          productId: prod._id,
          productHandle: prod.handle || '',
          title: prod.title,
          color: variantStatus.colorName || colorName || 'Standard',
          colorName: variantStatus.colorName || colorName || '',
          colorHex: variantStatus.colorHex || '',
          colorId: variantStatus.colorId || '',
          variantId: variantStatus.variantId || '',
          size: variantStatus.size,
          quantity: qty,
          unitPrice,
          basePrice: unitPrice,
          accessoriesTotal: 0,
          selectedAccessories: [],
          itemTotal: subtotal,
          thumbnail: resolvedThumbnail,
          sku: variantStatus.sku || '',
        },
      ],
      subtotal,
      discountCode: '',
      discountAmount: 0,
      shippingFee,
      totalAmount,
      currency: 'INR',
      status: 'pending',
      paymentStatus: 'unpaid',
      paymentMethod: 'razorpay_link',
      whatsappHandoffAt: now,
      createdAt: now,
      deleteAt,
      inventoryStatus: 'reserved',
      inventoryReservations: [
        {
          ...planEntry,
          state: 'reserved',
          reservedAt: now,
          committedAt: null,
          releasedAt: null,
        },
      ],
      source: 'whatsapp_automation',
      notes: whatsappMessageId ? `wa_msg:${whatsappMessageId}` : 'Created via WhatsApp automation',
    });

    return { order, duplicate: false };
  } catch (createErr) {
    await atomicReleaseReservedStock(planEntry).catch(() => {});
    throw createErr;
  }
};

/**
 * Generates Razorpay dynamic payment link (and optional QR code) for a validated Order.
 */
export const generatePaymentArtifactsForOrder = async (order) => {
  const mode = String(process.env.WHATSAPP_PAYMENT_METHOD_MODE || 'link').toLowerCase();
  const wantsQr = mode === 'qr' || mode === 'both';
  const wantsLink = mode !== 'qr';

  let paymentLink = null;
  let qrCode = null;
  let lastErr = null;

  if (wantsLink) {
    try {
      paymentLink = await createOrReusePaymentLinkForOrder(order);
    } catch (err) {
      lastErr = err;
    }
  }

  if (wantsQr) {
    try {
      qrCode = await createOrReuseQrCodeForOrder(order);
    } catch (err) {
      if (!paymentLink) lastErr = err;
    }
  }

  if (!paymentLink && !qrCode) {
    throw lastErr || new Error('Payment gateway could not generate a payment request right now.');
  }

  if (paymentLink?.paymentLinkId || qrCode?.qrId) {
    await Order.updateOne(
      { _id: order._id },
      {
        $set: {
          paymentMethod: qrCode && !paymentLink ? 'razorpay_qr' : 'razorpay_link',
          ...(paymentLink?.paymentLinkId
            ? { 'paymentDetails.razorpayPaymentLinkId': paymentLink.paymentLinkId }
            : {}),
          ...(qrCode?.qrId ? { 'paymentDetails.razorpayQrId': qrCode.qrId } : {}),
        },
      }
    ).catch(() => {});
  }

  return { paymentLink, qrCode };
};

export default {
  resolveEffectiveProductPrice,
  findPublicCatalogProducts,
  lookupCustomerOrderStatus,
  createWhatsappOrderFromSession,
  generatePaymentArtifactsForOrder,
};
