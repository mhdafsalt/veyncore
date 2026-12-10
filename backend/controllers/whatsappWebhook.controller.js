import crypto from 'node:crypto';
import connectDB from '../config/db.js';
import logger from '../utils/logger.js';
import { WhatsappWebhookEvent } from '../modules/whatsapp/models/whatsappSession.model.js';
import {
  verifyMetaWebhookSignature,
  normalizeWhatsappPhone,
} from '../modules/whatsapp/utils/whatsapp-signature.js';

const maskPhone = (rawPhone = '') => {
  const { phone10 } = normalizeWhatsappPhone(rawPhone);
  if (!phone10) return 'unknown';
  return `****${phone10.slice(-4)}`;
};

const timingSafeStringEqual = (a = '', b = '') => {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};

/**
 * Safely splits incoming Meta WhatsApp Cloud API payload into messages and status updates.
 */
const parseWebhookPayload = (body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, message: 'Malformed payload: JSON object expected.' };
  }
  if (body.object !== 'whatsapp_business_account') {
    return {
      valid: false,
      message: 'Malformed payload: expected object "whatsapp_business_account".',
    };
  }
  if (!Array.isArray(body.entry)) {
    return { valid: false, message: 'Malformed payload: entry array is required.' };
  }

  const incomingMessages = [];
  const statusUpdates = [];

  for (const entry of body.entry) {
    if (!entry || typeof entry !== 'object' || !Array.isArray(entry.changes)) {
      return { valid: false, message: 'Malformed payload: entry.changes must be an array.' };
    }
    for (const change of entry.changes) {
      const value = change?.value;
      if (!value || typeof value !== 'object') continue;

      if (Array.isArray(value.messages)) {
        for (const msg of value.messages) {
          const messageId = String(msg?.id || '').trim();
          const from = String(msg?.from || '').trim();
          if (!messageId || !from) continue;
          incomingMessages.push({
            messageId,
            maskedFrom: maskPhone(from),
            type: String(msg?.type || 'unknown').toLowerCase(),
            timestamp: String(msg?.timestamp || ''),
          });
        }
      }

      if (Array.isArray(value.statuses)) {
        for (const st of value.statuses) {
          const msgId = String(st?.id || '').trim();
          const status = String(st?.status || '').toLowerCase().trim();
          if (!msgId || !status) continue;
          const ts = String(st?.timestamp || '');
          const firstErr = Array.isArray(st?.errors) && st.errors[0] ? st.errors[0] : null;
          statusUpdates.push({
            eventKey: `status:${msgId}:${status}:${ts}`,
            messageId: msgId,
            status,
            maskedRecipient: maskPhone(st?.recipient_id || ''),
            errorCode: firstErr?.code ? String(firstErr.code) : '',
          });
        }
      }
    }
  }

  return { valid: true, incomingMessages, statusUpdates };
};

/**
 * GET /api/webhooks/whatsapp
 * Meta WhatsApp Cloud API verification challenge endpoint.
 */
export const verifyWhatsappCloudWebhook = (req, res) => {
  const mode = String(req.query?.['hub.mode'] || '').trim();
  const verifyToken = String(req.query?.['hub.verify_token'] || '');
  const challenge = String(req.query?.['hub.challenge'] || '');
  const expectedToken = String(process.env.WHATSAPP_VERIFY_TOKEN || '').trim();

  if (!expectedToken) {
    logger.warn('WhatsApp webhook verification attempted without WHATSAPP_VERIFY_TOKEN configured.');
    return res.status(403).json({
      success: false,
      message: 'Webhook verification token is not configured.',
    });
  }

  if (mode === 'subscribe' && timingSafeStringEqual(verifyToken, expectedToken)) {
    logger.info('Meta WhatsApp webhook verification succeeded.');
    return res.status(200).type('text/plain').send(challenge);
  }

  logger.warn('Meta WhatsApp webhook verification failed.', { mode });
  return res.status(403).json({
    success: false,
    message: 'Webhook verification failed.',
  });
};

/**
 * POST /api/webhooks/whatsapp
 * Receives Meta WhatsApp Cloud API messages and delivery/read/failure status events.
 * Verifies X-Hub-Signature-256 against raw request body; records events idempotently without
 * sending automatic replies or generating payment links/QR codes.
 */
export const handleWhatsappCloudWebhook = async (req, res) => {
  try {
    const appSecret = String(process.env.WHATSAPP_APP_SECRET || '').trim();
    if (!appSecret) {
      logger.warn('WhatsApp webhook POST rejected: WHATSAPP_APP_SECRET missing.');
      return res.status(503).json({
        success: false,
        message: 'WhatsApp webhook signature secret is not configured.',
      });
    }

    const signature = req.get('x-hub-signature-256') || '';
    const rawBody = req.rawBody;

    if (!verifyMetaWebhookSignature(rawBody, signature, appSecret)) {
      logger.warn('Meta WhatsApp webhook rejected: invalid X-Hub-Signature-256.');
      return res.status(401).json({
        success: false,
        message: 'Invalid webhook signature.',
      });
    }

    const parsed = parseWebhookPayload(req.body);
    if (!parsed.valid) {
      return res.status(400).json({
        success: false,
        message: parsed.message,
      });
    }

    const { incomingMessages, statusUpdates } = parsed;
    let recordedMessages = 0;
    let recordedStatuses = 0;
    let duplicates = 0;

    if (incomingMessages.length > 0 || statusUpdates.length > 0) {
      await connectDB();

      for (const item of incomingMessages) {
        try {
          await WhatsappWebhookEvent.create({
            messageId: item.messageId,
            fromPhone: item.maskedFrom,
            messageType: item.type,
            status: 'received',
            processedAt: new Date(),
          });
          recordedMessages += 1;
        } catch (err) {
          if (err?.code === 11000) {
            duplicates += 1;
          } else {
            throw err;
          }
        }
      }

      for (const st of statusUpdates) {
        try {
          await WhatsappWebhookEvent.create({
            messageId: st.eventKey,
            fromPhone: st.maskedRecipient,
            messageType: `status:${st.status}`,
            status: st.status === 'failed' ? 'failed' : 'processed',
            errorMessage: st.errorCode ? `Meta delivery error code ${st.errorCode}` : '',
            processedAt: new Date(),
          });
          recordedStatuses += 1;
        } catch (err) {
          if (err?.code === 11000) {
            duplicates += 1;
          } else {
            throw err;
          }
        }
      }
    }

    logger.info('Meta WhatsApp webhook event acknowledged.', {
      messagesReceived: incomingMessages.length,
      statusesReceived: statusUpdates.length,
      recordedMessages,
      recordedStatuses,
      duplicates,
    });

    return res.status(200).json({
      success: true,
      status: 'EVENT_RECEIVED',
      messagesReceived: incomingMessages.length,
      statusesReceived: statusUpdates.length,
      duplicates,
    });
  } catch (error) {
    logger.error('Meta WhatsApp webhook processing error.', { message: error.message });
    return res.status(500).json({
      success: false,
      message: 'Failed to process WhatsApp webhook.',
    });
  }
};

export default {
  verifyWhatsappCloudWebhook,
  handleWhatsappCloudWebhook,
};
