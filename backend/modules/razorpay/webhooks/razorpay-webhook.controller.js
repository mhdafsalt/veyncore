import crypto from 'node:crypto';
import mongoose from 'mongoose';
import connectDB from '../../../config/db.js';
import Order from '../../../models/order.model.js';
import { atomicCommitReservedStock } from '../../../controllers/order.controller.js';
import { consumeOrderCouponUsage } from '../../../services/couponUsage.service.js';
import { RazorpayPayment, RazorpayWebhookEvent } from '../models/razorpayPayment.model.js';
import { verifyRazorpayWebhookSignature } from '../services/razorpay-payment.service.js';
import {
  isWhatsappAutomationEnabled,
  sendWhatsappTextMessage,
} from '../../whatsapp/services/whatsapp.service.js';

const buildDeterministicEventId = (headerEventId, body, rawBuf) => {
  const cleanHeader = String(headerEventId || '').trim();
  if (cleanHeader) return cleanHeader;
  const eventType = String(body?.event || 'unknown');
  const paymentId = String(body?.payload?.payment?.entity?.id || '');
  const linkId = String(body?.payload?.payment_link?.entity?.id || '');
  const qrId = String(body?.payload?.qr_code?.entity?.id || '');
  if (paymentId || linkId || qrId) {
    return `${eventType}:${paymentId}:${linkId}:${qrId}`;
  }
  return crypto
    .createHash('sha256')
    .update(rawBuf || Buffer.from(JSON.stringify(body || {})))
    .digest('hex');
};

const findOrderAndPaymentRecord = async (body = {}) => {
  const paymentEntity = body?.payload?.payment?.entity || null;
  const linkEntity = body?.payload?.payment_link?.entity || null;
  const qrEntity = body?.payload?.qr_code?.entity || null;

  const notes = {
    ...(linkEntity?.notes || {}),
    ...(qrEntity?.notes || {}),
    ...(paymentEntity?.notes || {}),
  };

  const paymentLinkId = String(
    linkEntity?.id || paymentEntity?.payment_link_id || ''
  ).trim();
  const qrId = String(qrEntity?.id || paymentEntity?.qr_code_id || '').trim();
  const rzpOrderId = String(paymentEntity?.order_id || linkEntity?.order_id || '').trim();

  let paymentRecord = null;
  const ledgerOr = [];
  if (paymentLinkId) ledgerOr.push({ razorpayPaymentLinkId: paymentLinkId });
  if (qrId) ledgerOr.push({ razorpayQrId: qrId });
  if (rzpOrderId) ledgerOr.push({ razorpayOrderId: rzpOrderId });
  if (ledgerOr.length > 0) {
    paymentRecord = await RazorpayPayment.findOne({ $or: ledgerOr }).sort({ createdAt: -1 });
  }

  let order = null;
  if (notes.orderId && mongoose.Types.ObjectId.isValid(notes.orderId)) {
    order = await Order.findById(notes.orderId);
  }
  if (!order && notes.orderNumber) {
    order = await Order.findOne({
      orderNumber: String(notes.orderNumber).trim().toUpperCase(),
    });
  }
  if (!order && paymentRecord?.orderId) {
    order = await Order.findById(paymentRecord.orderId);
  }
  if (!order && rzpOrderId) {
    order = await Order.findOne({ 'paymentDetails.razorpayOrderId': rzpOrderId });
  }

  return { order, paymentRecord, paymentEntity, linkEntity, qrEntity, paymentLinkId, qrId, rzpOrderId };
};

/**
 * POST /api/webhooks/razorpay
 * Authoritative Razorpay Webhook Processor:
 * 1. Verifies X-Razorpay-Signature against raw payload bytes using RAZORPAY_WEBHOOK_SECRET.
 * 2. Persists incoming event idempotently before acknowledging.
 * 3. Only `payment.captured` with matching INR currency & exact paise amount updates `paymentStatus = 'paid'`.
 * 4. Atomically commits reserved inventory at most once; never alters `order.status` automatically.
 */
export const handleRazorpayWebhook = async (req, res) => {
  let webhookEventDoc = null;

  try {
    const secret = String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
    if (!secret) {
      return res.status(503).json({
        success: false,
        message: 'Razorpay webhook verification is not configured.',
      });
    }

    const signature = req.get('x-razorpay-signature') || '';
    if (!Buffer.isBuffer(req.rawBody)) {
      return res.status(400).json({
        success: false,
        message: 'Raw request body is required for webhook signature verification.',
      });
    }
    const rawBody = req.rawBody;

    if (!verifyRazorpayWebhookSignature(rawBody, signature, secret)) {
      console.warn('[SECURITY] INVALID_RAZORPAY_WEBHOOK_SIGNATURE');
      return res.status(401).json({
        success: false,
        message: 'Invalid Razorpay webhook signature.',
      });
    }

    await connectDB();

    const body = req.body || {};
    const eventType = String(body.event || '').trim();
    const eventId = buildDeterministicEventId(req.get('x-razorpay-event-id'), body, rawBody);
    const paymentId = String(body?.payload?.payment?.entity?.id || '').trim();

    // Persist webhook event immediately before processing for serverless-safe idempotency
    try {
      webhookEventDoc = await RazorpayWebhookEvent.create({
        eventId,
        eventType: eventType || 'unknown',
        razorpayPaymentId: paymentId,
        status: 'received',
      });
    } catch (dupErr) {
      if (dupErr?.code === 11000) {
        return res.status(200).json({
          success: true,
          duplicate: true,
          eventId,
          message: 'Webhook event already received.',
        });
      }
      throw dupErr;
    }

    const {
      order,
      paymentRecord,
      paymentEntity,
      paymentLinkId,
      qrId,
      rzpOrderId,
    } = await findOrderAndPaymentRecord(body);

    if (order) {
      webhookEventDoc.orderId = order._id;
      webhookEventDoc.orderNumber = order.orderNumber;
    }

    // Only `payment.captured` is authoritative for marking an order as paid
    if (eventType === 'payment.captured') {
      if (!order || !paymentEntity) {
        webhookEventDoc.status = 'ignored';
        webhookEventDoc.reason = 'Matching order or payment entity not found.';
        webhookEventDoc.processedAt = new Date();
        await webhookEventDoc.save();
        return res.status(200).json({ success: true, ignored: true, reason: webhookEventDoc.reason });
      }

      const paidCurrency = String(paymentEntity.currency || '').toUpperCase();
      const orderCurrency = String(order.currency || 'INR').toUpperCase();
      const expectedPaise = Math.round(Number(order.totalAmount) * 100);
      const actualPaise = Number(paymentEntity.amount);

      if (paidCurrency !== orderCurrency || paidCurrency !== 'INR') {
        webhookEventDoc.status = 'failed';
        webhookEventDoc.reason = `Currency mismatch: got ${paidCurrency}, expected ${orderCurrency}.`;
        webhookEventDoc.processedAt = new Date();
        await webhookEventDoc.save();
        return res.status(400).json({ success: false, message: webhookEventDoc.reason });
      }

      if (!Number.isFinite(actualPaise) || actualPaise !== expectedPaise) {
        webhookEventDoc.status = 'failed';
        webhookEventDoc.reason = `Amount mismatch: captured ${actualPaise} paise, expected ${expectedPaise} paise.`;
        webhookEventDoc.processedAt = new Date();
        await webhookEventDoc.save();
        return res.status(400).json({ success: false, message: webhookEventDoc.reason });
      }

      if (order.status === 'cancelled') {
        webhookEventDoc.status = 'ignored';
        webhookEventDoc.reason = `Order ${order.orderNumber} is already cancelled.`;
        webhookEventDoc.processedAt = new Date();
        await webhookEventDoc.save();
        return res.status(200).json({ success: true, ignored: true, reason: webhookEventDoc.reason });
      }

      const now = new Date();
      // Atomic idempotent paymentStatus update (marks paid without altering order.status)
      await Order.updateOne(
        { _id: order._id, paymentStatus: { $ne: 'paid' } },
        {
          $set: {
            paymentStatus: 'paid',
            paymentMethod: paymentRecord?.kind === 'qr_code' ? 'razorpay_qr' : 'razorpay_link',
            'paymentDetails.razorpayPaymentId': paymentId,
            'paymentDetails.razorpayOrderId': rzpOrderId || order.paymentDetails?.razorpayOrderId || '',
            'paymentDetails.razorpayPaymentLinkId':
              paymentLinkId || order.paymentDetails?.razorpayPaymentLinkId || '',
            'paymentDetails.razorpayQrId': qrId || order.paymentDetails?.razorpayQrId || '',
            'paymentDetails.paidAt': now,
          },
        }
      );

      // Atomically claim and commit reserved stock at most once across Admin confirm & payment webhook
      const reservations = Array.isArray(order.inventoryReservations)
        ? order.inventoryReservations
        : [];
      if (reservations.length > 0) {
        const claimedForCommit = await Order.findOneAndUpdate(
          { _id: order._id, inventoryStatus: 'reserved' },
          { $set: { inventoryStatus: 'committed' } },
          { new: true }
        );

        if (claimedForCommit) {
          for (const entry of claimedForCommit.inventoryReservations) {
            if (entry.state === 'reserved') {
              await atomicCommitReservedStock(entry);
              entry.state = 'committed';
              entry.committedAt = now;
            }
          }
          await claimedForCommit.save();
        }
      }

      // Transition any pending coupon usage reservation to consumed upon verified payment capture
      await consumeOrderCouponUsage(order._id, now);

      if (paymentRecord) {
        paymentRecord.status = 'captured';
        paymentRecord.razorpayPaymentId = paymentId;
        if (rzpOrderId) paymentRecord.razorpayOrderId = rzpOrderId;
        paymentRecord.paidAt = now;
        paymentRecord.lastWebhookEvent = eventType;
        await paymentRecord.save();
      } else {
        await RazorpayPayment.create({
          orderId: order._id,
          orderNumber: order.orderNumber,
          customerPhone: String(order.customer?.phone || ''),
          kind: qrId ? 'qr_code' : 'payment_link',
          amountPaise: expectedPaise,
          currency: 'INR',
          razorpayPaymentLinkId: paymentLinkId,
          razorpayQrId: qrId,
          razorpayOrderId: rzpOrderId,
          razorpayPaymentId: paymentId,
          status: 'captured',
          paidAt: now,
          lastWebhookEvent: eventType,
        });
      }

      // Send non-blocking WhatsApp receipt confirmation ONLY if automation flag is enabled
      if (isWhatsappAutomationEnabled() && order.customer?.phone) {
        try {
          await sendWhatsappTextMessage(
            order.customer.phone,
            `Payment received for your VEYNCORE order *${order.orderNumber}* (₹${Number(
              order.totalAmount
            ).toLocaleString('en-IN')}).\n\nPayment ID: ${paymentId}\nOur team will confirm and dispatch your order shortly.`
          );
        } catch (notifyErr) {
          console.warn(
            '[Razorpay Webhook] Non-fatal WhatsApp confirmation notify error:',
            notifyErr.message
          );
        }
      }

      webhookEventDoc.status = 'processed';
      webhookEventDoc.processedAt = new Date();
      await webhookEventDoc.save();

      return res.status(200).json({
        success: true,
        orderNumber: order.orderNumber,
        paymentStatus: 'paid',
      });
    }

    if (eventType === 'payment.failed' && paymentRecord) {
      if (paymentRecord.status !== 'captured') {
        paymentRecord.status = 'failed';
        paymentRecord.razorpayPaymentId = paymentId || paymentRecord.razorpayPaymentId;
        paymentRecord.failureReason = String(
          paymentEntity?.error_description || paymentEntity?.error_reason || 'Payment failed'
        );
        paymentRecord.lastWebhookEvent = eventType;
        await paymentRecord.save();
      }
      webhookEventDoc.status = 'processed';
      webhookEventDoc.processedAt = new Date();
      await webhookEventDoc.save();
      return res.status(200).json({ success: true, eventType });
    }

    if ((eventType === 'payment_link.expired' || eventType === 'qr_code.closed') && paymentRecord) {
      if (paymentRecord.status !== 'captured') {
        paymentRecord.status = 'expired';
        paymentRecord.lastWebhookEvent = eventType;
        await paymentRecord.save();
      }
      webhookEventDoc.status = 'processed';
      webhookEventDoc.processedAt = new Date();
      await webhookEventDoc.save();
      return res.status(200).json({ success: true, eventType });
    }

    webhookEventDoc.status = 'ignored';
    webhookEventDoc.reason = `Unhandled or informational event type: ${eventType}`;
    webhookEventDoc.processedAt = new Date();
    await webhookEventDoc.save();

    return res.status(200).json({ success: true, ignored: true, eventType });
  } catch (error) {
    console.error('[Razorpay Webhook] Processing error:', error.message);
    if (webhookEventDoc) {
      try {
        webhookEventDoc.status = 'failed';
        webhookEventDoc.reason = error.message;
        webhookEventDoc.processedAt = new Date();
        await webhookEventDoc.save();
      } catch {}
    }
    return res.status(500).json({
      success: false,
      message: 'Failed to process Razorpay webhook event.',
    });
  }
};

export default { handleRazorpayWebhook };
