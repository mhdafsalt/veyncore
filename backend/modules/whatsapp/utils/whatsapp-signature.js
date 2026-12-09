import crypto from 'node:crypto';

/**
 * Verifies Meta WhatsApp Cloud API `X-Hub-Signature-256` (`sha256=<hex>`) against exact raw payload bytes.
 */
export const verifyMetaWebhookSignature = (
  rawBody,
  signatureHeader,
  appSecret = process.env.WHATSAPP_APP_SECRET
) => {
  const secret = String(appSecret || '').trim();
  const header = String(signatureHeader || '').trim();
  if (!secret || !header || !rawBody) {
    return false;
  }

  const parts = header.split('=');
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'sha256') {
    return false;
  }
  const providedHex = parts[1].trim();
  if (!providedHex) return false;

  try {
    const payloadBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
    const expectedHex = crypto.createHmac('sha256', secret).update(payloadBuf).digest('hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const providedBuf = Buffer.from(providedHex, 'hex');
    if (expectedBuf.length !== providedBuf.length || expectedBuf.length === 0) {
      return false;
    }
    return crypto.timingSafeEqual(expectedBuf, providedBuf);
  } catch {
    return false;
  }
};

/**
 * Extracts normalized 10-digit Indian mobile + E.164 WhatsApp recipient (`91XXXXXXXXXX`).
 */
export const normalizeWhatsappPhone = (rawPhone = '') => {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return { phone10: '', whatsappTo: '' };
  if (digits.length === 12 && digits.startsWith('91')) {
    return { phone10: digits.slice(2), whatsappTo: digits };
  }
  if (digits.length === 10) {
    return { phone10: digits, whatsappTo: `91${digits}` };
  }
  if (digits.length > 10) {
    return { phone10: digits.slice(-10), whatsappTo: digits };
  }
  return { phone10: digits, whatsappTo: digits };
};

export default { verifyMetaWebhookSignature, normalizeWhatsappPhone };
