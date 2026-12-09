import crypto from 'node:crypto';
import { RazorpayPayment } from '../models/razorpayPayment.model.js';

const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1';
const DEFAULT_TIMEOUT_MS = 5000;
const PAYMENT_LINK_TTL_MINUTES = 30;

export const isRazorpayConfigured = () =>
  Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);

export const getRazorpayAuthHeader = () => {
  const keyId = String(process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (!keyId || !keySecret) {
    throw new Error('Razorpay API credentials are not configured.');
  }
  const encoded = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  return `Basic ${encoded}`;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Bounded, retry-safe Razorpay REST client with strict request timeouts.
 * Retries only transient network errors, 429, or 5xx responses with exponential backoff.
 */
export const callRazorpayApi = async (
  endpointPath,
  { method = 'POST', body = null, timeoutMs = DEFAULT_TIMEOUT_MS, maxRetries = 2 } = {}
) => {
  const authHeader = getRazorpayAuthHeader();
  const url = `${RAZORPAY_API_BASE}${endpointPath}`;
  let lastError = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        method,
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        return data;
      }

      const errMsg =
        data?.error?.description ||
        data?.error?.reason ||
        `Razorpay API error (HTTP ${response.status})`;
      const isTransient = response.status === 429 || response.status >= 500;

      if (!isTransient || attempt === maxRetries) {
        const err = new Error(errMsg);
        err.statusCode = response.status;
        err.code = data?.error?.code || 'RAZORPAY_API_ERROR';
        throw err;
      }
      lastError = new Error(errMsg);
    } catch (err) {
      if (err?.statusCode && err.statusCode >= 400 && err.statusCode < 500 && err.statusCode !== 429) {
        throw err;
      }
      lastError = err?.name === 'AbortError' ? new Error('Razorpay API request timed out.') : err;
      if (attempt === maxRetries) {
        throw lastError;
      }
    } finally {
      clearTimeout(timer);
    }

    await sleep(200 * Math.pow(2, attempt));
  }

  throw lastError || new Error('Razorpay API request failed.');
};

/**
 * Timing-safe HMAC-SHA256 verification for Razorpay webhook signatures.
 */
export const verifyRazorpayWebhookSignature = (
  rawBody,
  signatureHeader,
  webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET
) => {
  const secret = String(webhookSecret || '').trim();
  const provided = String(signatureHeader || '').trim();
  if (!secret || !provided || !rawBody) {
    return false;
  }

  try {
    const payloadBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
    const expectedHex = crypto.createHmac('sha256', secret).update(payloadBuf).digest('hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const providedBuf = Buffer.from(provided, 'hex');
    if (expectedBuf.length !== providedBuf.length || expectedBuf.length === 0) {
      return false;
    }
    return crypto.timingSafeEqual(expectedBuf, providedBuf);
  } catch {
    return false;
  }
};

/**
 * Generates or reuses a valid dynamic Razorpay Payment Link for a persisted Order.
 * Uses server-side verified INR totalAmount only; guards against duplicate links.
 */
export const createOrReusePaymentLinkForOrder = async (order, { expireMinutes = PAYMENT_LINK_TTL_MINUTES } = {}) => {
  if (!order?._id || !order?.orderNumber) {
    throw new Error('Valid persisted order is required to create a payment link.');
  }
  if (order.paymentStatus === 'paid') {
    throw new Error(`Order ${order.orderNumber} is already paid.`);
  }
  if (order.status === 'cancelled') {
    throw new Error(`Order ${order.orderNumber} has been cancelled.`);
  }
  if (String(order.currency || 'INR').toUpperCase() !== 'INR') {
    throw new Error('Only INR currency is supported for Razorpay payment links.');
  }

  const amountPaise = Math.round(Number(order.totalAmount) * 100);
  if (!Number.isFinite(amountPaise) || amountPaise < 100) {
    throw new Error('Order total must be at least ₹1.00 (100 paise) for Razorpay payment.');
  }

  const now = new Date();
  // Expire any stale previously created link records for this order cleanly
  await RazorpayPayment.updateMany(
    {
      orderId: order._id,
      kind: 'payment_link',
      status: 'created',
      expiresAt: { $lte: now },
    },
    { $set: { status: 'expired' } }
  );

  // Reuse active un-expired payment link if amount matches
  const existing = await RazorpayPayment.findOne({
    orderId: order._id,
    kind: 'payment_link',
    status: { $in: ['created', 'captured'] },
    amountPaise,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  }).lean();

  if (existing && existing.paymentUrl) {
    return {
      reused: true,
      paymentRecord: existing,
      paymentUrl: existing.paymentUrl,
      paymentLinkId: existing.razorpayPaymentLinkId,
      expiresAt: existing.expiresAt,
      amountPaise: existing.amountPaise,
    };
  }

  if (!isRazorpayConfigured()) {
    throw new Error('Razorpay payment gateway is not configured on the server.');
  }

  const expireUnix = Math.floor((now.getTime() + expireMinutes * 60 * 1000) / 1000);
  const expiresAt = new Date(expireUnix * 1000);
  const rawPhone = String(order.customer?.phone || '').replace(/\D/g, '');
  const formattedPhone = rawPhone.length === 10 ? `+91${rawPhone}` : `+${rawPhone}`;

  const payload = {
    amount: amountPaise,
    currency: 'INR',
    accept_partial: false,
    reference_id: `${order.orderNumber}-${Date.now().toString(36)}`,
    description: `VEYNCORE Order ${order.orderNumber}`,
    expire_by: expireUnix,
    customer: {
      name: String(order.customer?.name || 'VEYNCORE Customer').trim(),
      contact: formattedPhone || undefined,
      ...(order.customer?.email ? { email: order.customer.email } : {}),
    },
    notify: {
      sms: false,
      email: false,
    },
    reminder_enable: false,
    notes: {
      orderId: String(order._id),
      orderNumber: order.orderNumber,
      source: 'whatsapp_automation',
    },
  };

  const linkResp = await callRazorpayApi('/payment_links', {
    method: 'POST',
    body: payload,
  });

  const paymentRecord = await RazorpayPayment.create({
    orderId: order._id,
    orderNumber: order.orderNumber,
    customerPhone: rawPhone.slice(-10),
    kind: 'payment_link',
    amountPaise,
    currency: 'INR',
    razorpayPaymentLinkId: String(linkResp.id || ''),
    razorpayOrderId: String(linkResp.order_id || ''),
    paymentUrl: String(linkResp.short_url || ''),
    status: 'created',
    expiresAt,
  });

  return {
    reused: false,
    paymentRecord,
    paymentUrl: paymentRecord.paymentUrl,
    paymentLinkId: paymentRecord.razorpayPaymentLinkId,
    expiresAt: paymentRecord.expiresAt,
    amountPaise,
  };
};

export default {
  isRazorpayConfigured,
  callRazorpayApi,
  verifyRazorpayWebhookSignature,
  createOrReusePaymentLinkForOrder,
};
