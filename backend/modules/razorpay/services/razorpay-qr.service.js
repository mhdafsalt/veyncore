import { RazorpayPayment } from '../models/razorpayPayment.model.js';
import { callRazorpayApi, isRazorpayConfigured } from './razorpay-payment.service.js';

const QR_TTL_MINUTES = 30;

/**
 * Generates or reuses a single-use fixed-amount Razorpay UPI QR code for a persisted Order.
 */
export const createOrReuseQrCodeForOrder = async (order, { expireMinutes = QR_TTL_MINUTES } = {}) => {
  if (!order?._id || !order?.orderNumber) {
    throw new Error('Valid persisted order is required to generate a QR code.');
  }
  if (order.paymentStatus === 'paid') {
    throw new Error(`Order ${order.orderNumber} is already paid.`);
  }
  if (order.status === 'cancelled') {
    throw new Error(`Order ${order.orderNumber} has been cancelled.`);
  }
  if (String(order.currency || 'INR').toUpperCase() !== 'INR') {
    throw new Error('Only INR currency is supported for Razorpay QR codes.');
  }

  const amountPaise = Math.round(Number(order.totalAmount) * 100);
  if (!Number.isFinite(amountPaise) || amountPaise < 100) {
    throw new Error('Order total must be at least ₹1.00 (100 paise) for QR payment.');
  }

  const now = new Date();
  await RazorpayPayment.updateMany(
    {
      orderId: order._id,
      kind: 'qr_code',
      status: 'created',
      expiresAt: { $lte: now },
    },
    { $set: { status: 'expired' } }
  );

  const existing = await RazorpayPayment.findOne({
    orderId: order._id,
    kind: 'qr_code',
    status: { $in: ['created', 'captured'] },
    amountPaise,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  }).lean();

  if (existing && existing.qrImageUrl) {
    return {
      reused: true,
      paymentRecord: existing,
      qrId: existing.razorpayQrId,
      qrImageUrl: existing.qrImageUrl,
      expiresAt: existing.expiresAt,
      amountPaise: existing.amountPaise,
    };
  }

  if (!isRazorpayConfigured()) {
    throw new Error('Razorpay payment gateway is not configured on the server.');
  }

  const closeByUnix = Math.floor((now.getTime() + expireMinutes * 60 * 1000) / 1000);
  const expiresAt = new Date(closeByUnix * 1000);

  const payload = {
    type: 'upi_qr',
    name: `VEYNCORE ${order.orderNumber}`,
    usage: 'single_use',
    fixed_amount: true,
    payment_amount: amountPaise,
    description: `Order ${order.orderNumber}`,
    close_by: closeByUnix,
    notes: {
      orderId: String(order._id),
      orderNumber: order.orderNumber,
      source: 'whatsapp_automation',
    },
  };

  const qrResp = await callRazorpayApi('/payments/qr_codes', {
    method: 'POST',
    body: payload,
  });

  const paymentRecord = await RazorpayPayment.create({
    orderId: order._id,
    orderNumber: order.orderNumber,
    customerPhone: String(order.customer?.phone || '').replace(/\D/g, '').slice(-10),
    kind: 'qr_code',
    amountPaise,
    currency: 'INR',
    razorpayQrId: String(qrResp.id || ''),
    qrImageUrl: String(qrResp.image_url || ''),
    status: 'created',
    expiresAt,
  });

  return {
    reused: false,
    paymentRecord,
    qrId: paymentRecord.razorpayQrId,
    qrImageUrl: paymentRecord.qrImageUrl,
    expiresAt: paymentRecord.expiresAt,
    amountPaise,
  };
};

export default { createOrReuseQrCodeForOrder };
