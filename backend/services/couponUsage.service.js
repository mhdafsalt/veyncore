import mongoose from 'mongoose';
import Coupon from '../models/coupon.model.js';
import CouponUsage from '../models/couponUsage.model.js';
import Order from '../models/order.model.js';
import { normalizePhoneDigits } from './promotionEngine.js';

const RESERVATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Queries DB for live usage counts and first-order status for a coupon & customer.
 */
export async function buildUsageContextForCoupon(
  couponDoc,
  { customerPhone = '', userId = null, now = new Date() } = {}
) {
  if (!couponDoc) return null;
  const cleanPhone = normalizePhoneDigits(customerPhone);
  const couponId = couponDoc._id;

  const needsCustomerCount =
    Boolean(couponDoc.perCustomerLimit && Number(couponDoc.perCustomerLimit) > 0) &&
    Boolean(cleanPhone || (userId && mongoose.Types.ObjectId.isValid(userId)));

  const needsFirstOrderCheck = Boolean(
    couponDoc.firstOrderOnly || couponDoc.couponType === 'first_order'
  ) && Boolean(cleanPhone || (userId && mongoose.Types.ObjectId.isValid(userId)));

  const activeReserveFilter = {
    couponId,
    status: 'reserved',
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  };

  let activeReservedCount = couponDoc.reservedUsageCount || 0;
  let customerUsageCount = 0;
  let hasPriorNonCancelledOrder = false;

  const promises = [];

  if (couponDoc.usageLimit && Number(couponDoc.usageLimit) > 0) {
    promises.push(
      CouponUsage.countDocuments(activeReserveFilter)
        .then((cnt) => {
          activeReservedCount = cnt;
        })
        .catch(() => {})
    );
  }

  if (needsCustomerCount) {
    const custOr = [];
    if (cleanPhone) custOr.push({ customerPhone: cleanPhone });
    if (userId && mongoose.Types.ObjectId.isValid(userId)) {
      custOr.push({ userId });
    }
    if (custOr.length > 0) {
      promises.push(
        CouponUsage.countDocuments({
          couponId,
          status: { $in: ['reserved', 'consumed'] },
          $or: custOr,
        })
          .then((cnt) => {
            customerUsageCount = cnt;
          })
          .catch(() => {})
      );
    }
  }

  if (needsFirstOrderCheck) {
    const orderOr = [];
    if (cleanPhone) orderOr.push({ 'customer.phone': cleanPhone });
    if (userId && mongoose.Types.ObjectId.isValid(userId)) {
      orderOr.push({ 'customer.userId': userId });
    }
    if (orderOr.length > 0) {
      promises.push(
        Order.exists({
          status: { $ne: 'cancelled' },
          $or: orderOr,
        })
          .then((found) => {
            hasPriorNonCancelledOrder = Boolean(found);
          })
          .catch(() => {})
      );
    }
  }

  if (promises.length > 0) {
    await Promise.all(promises);
  }

  return {
    customerPhone: cleanPhone,
    userId: userId || null,
    activeReservedCount,
    customerUsageCount,
    hasPriorNonCancelledOrder,
  };
}

/**
 * Atomically reserves one usage slot for a coupon during checkout order creation.
 * Prevents concurrent race conditions when global usageLimit or perCustomerLimit is tight.
 */
export async function reserveCouponUsageAtomic({
  couponDoc,
  customerPhone = '',
  userId = null,
  orderId = null,
  orderNumber = '',
  discountAmount = 0,
  now = new Date(),
}) {
  if (!couponDoc?._id) {
    return { ok: true, usageDoc: null };
  }

  const cleanPhone = normalizePhoneDigits(customerPhone);
  const usageLimit =
    couponDoc.usageLimit !== null &&
    couponDoc.usageLimit !== undefined &&
    Number(couponDoc.usageLimit) > 0
      ? Number(couponDoc.usageLimit)
      : null;

  const perCustomerLimit =
    couponDoc.perCustomerLimit !== null &&
    couponDoc.perCustomerLimit !== undefined &&
    Number(couponDoc.perCustomerLimit) > 0
      ? Number(couponDoc.perCustomerLimit)
      : null;

  // Check per-customer restriction before incrementing global reservation counter
  if (perCustomerLimit !== null) {
    const custOr = [];
    if (cleanPhone) custOr.push({ customerPhone: cleanPhone });
    if (userId && mongoose.Types.ObjectId.isValid(userId)) custOr.push({ userId });
    if (custOr.length > 0) {
      const usedByCust = await CouponUsage.countDocuments({
        couponId: couponDoc._id,
        status: { $in: ['reserved', 'consumed'] },
        $or: custOr,
      });
      if (usedByCust >= perCustomerLimit) {
        return {
          ok: false,
          reason: 'customer_limit_reached',
          message: `You have already used coupon "${couponDoc.code}" the maximum allowed number of times.`,
        };
      }
    }
  }

  // Atomic conditional increment on Coupon to guarantee usageLimit is never exceeded concurrently
  const filter = {
    _id: couponDoc._id,
    status: 'active',
  };
  if (usageLimit !== null) {
    filter.$expr = {
      $lt: [
        {
          $add: [
            { $ifNull: ['$usageCount', 0] },
            { $ifNull: ['$reservedUsageCount', 0] },
          ],
        },
        usageLimit,
      ],
    };
  }

  const updatedCoupon = await Coupon.findOneAndUpdate(
    filter,
    { $inc: { reservedUsageCount: 1 } },
    { new: true }
  );

  if (!updatedCoupon) {
    return {
      ok: false,
      reason: 'usage_limit_reached',
      message: `Coupon "${couponDoc.code}" has reached its maximum usage limit or is no longer active.`,
    };
  }

  try {
    const usageDoc = await CouponUsage.create({
      couponId: couponDoc._id,
      couponCode: String(couponDoc.code || '').toUpperCase(),
      orderId: orderId || null,
      orderNumber: String(orderNumber || ''),
      customerPhone: cleanPhone,
      userId: userId && mongoose.Types.ObjectId.isValid(userId) ? userId : null,
      status: 'reserved',
      discountAmount: Math.max(0, Math.round(Number(discountAmount) || 0)),
      expiresAt: new Date(now.getTime() + RESERVATION_TTL_MS),
      reservedAt: now,
    });
    return { ok: true, usageDoc };
  } catch (err) {
    // Compensating rollback of reservedUsageCount if ledger creation failed
    await Coupon.updateOne(
      { _id: couponDoc._id, reservedUsageCount: { $gt: 0 } },
      { $inc: { reservedUsageCount: -1 } }
    ).catch(() => {});
    throw err;
  }
}

export async function linkCouponUsageToOrder(usageDocId, orderId, orderNumber) {
  if (!usageDocId || !orderId) return;
  await CouponUsage.updateOne(
    { _id: usageDocId },
    { $set: { orderId, orderNumber: String(orderNumber || '') } }
  ).catch(() => {});
}

export async function rollbackCouponReservationDoc(usageDoc) {
  if (!usageDoc?._id) return;
  const claimed = await CouponUsage.findOneAndUpdate(
    { _id: usageDoc._id, status: 'reserved' },
    { $set: { status: 'released', releasedAt: new Date() } },
    { new: true }
  );
  if (claimed) {
    await Coupon.updateOne(
      { _id: claimed.couponId, reservedUsageCount: { $gt: 0 } },
      { $inc: { reservedUsageCount: -1 } }
    ).catch(() => {});
  }
}

/**
 * Transitions reserved coupon usage rows for an order into consumed (when order confirmed or paid).
 */
export async function consumeOrderCouponUsage(orderId, now = new Date()) {
  if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) return;
  const pending = await CouponUsage.find({ orderId, status: 'reserved' }).lean();
  for (const row of pending) {
    const claimed = await CouponUsage.findOneAndUpdate(
      { _id: row._id, status: 'reserved' },
      { $set: { status: 'consumed', consumedAt: now } },
      { new: true }
    );
    if (!claimed) continue;
    await Coupon.updateOne(
      { _id: row.couponId },
      [
        {
          $set: {
            reservedUsageCount: {
              $max: [0, { $subtract: [{ $ifNull: ['$reservedUsageCount', 0] }, 1] }],
            },
            usageCount: {
              $add: [{ $ifNull: ['$usageCount', 0] }, 1],
            },
          },
        },
      ]
    ).catch(async () => {
      // Fallback for servers without aggregation-pipeline update support
      await Coupon.updateOne(
        { _id: row.couponId, reservedUsageCount: { $gt: 0 } },
        { $inc: { reservedUsageCount: -1, usageCount: 1 } }
      ).catch(() => {});
    });
  }
}

/**
 * Releases reserved or consumed coupon usage rows when an order is cancelled.
 */
export async function releaseOrderCouponUsage(orderId, now = new Date()) {
  if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) return;
  const activeRows = await CouponUsage.find({
    orderId,
    status: { $in: ['reserved', 'consumed'] },
  }).lean();

  for (const row of activeRows) {
    const claimed = await CouponUsage.findOneAndUpdate(
      { _id: row._id, status: row.status },
      { $set: { status: 'released', releasedAt: now } },
      { new: true }
    );
    if (!claimed) continue;

    if (row.status === 'reserved') {
      await Coupon.updateOne(
        { _id: row.couponId, reservedUsageCount: { $gt: 0 } },
        { $inc: { reservedUsageCount: -1 } }
      ).catch(() => {});
    } else if (row.status === 'consumed') {
      await Coupon.updateOne(
        { _id: row.couponId, usageCount: { $gt: 0 } },
        { $inc: { usageCount: -1 } }
      ).catch(() => {});
    }
  }
}
