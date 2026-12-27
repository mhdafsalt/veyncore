import connectDB from '../../../config/db.js';
import { WhatsappWebhookEvent } from '../models/whatsappSession.model.js';
import { isWhatsappAutomationEnabled } from '../services/whatsapp.service.js';
import { processIncomingWhatsappMessage } from '../services/whatsapp-message.service.js';
import { verifyMetaWebhookSignature } from '../utils/whatsapp-signature.js';
import { extractIncomingWhatsappMessages } from '../validators/whatsapp.validator.js';
import { logSecurityEvent, timingSafeStringEqual } from '../../../utils/securityUtils.js';

/**
 * GET /api/whatsapp/webhook
 * Meta WhatsApp Cloud API verification challenge handler.
 */
export const verifyWhatsappWebhook = (req, res) => {
  const mode = String(req.query?.['hub.mode'] || '').trim();
  const token = String(req.query?.['hub.verify_token'] || '').trim();
  const challenge = String(req.query?.['hub.challenge'] || '');
  const expectedToken = String(process.env.WHATSAPP_VERIFY_TOKEN || '').trim();

  if (!expectedToken) {
    return res.status(503).json({
      success: false,
      message: 'WhatsApp webhook verification token is not configured.',
    });
  }

  if (mode === 'subscribe' && timingSafeStringEqual(token, expectedToken)) {
    return res.status(200).type('text/plain').send(challenge);
  }

  logSecurityEvent('warn', 'WHATSAPP_VERIFY_TOKEN_INVALID', req);
  return res.status(403).json({
    success: false,
    message: 'Invalid Meta webhook verification token.',
  });
};

/**
 * POST /api/whatsapp/webhook
 * Incoming Meta WhatsApp Cloud API message handler:
 * - Gated safely by WHATSAPP_AUTOMATION_ENABLED feature flag (default false).
 * - Verifies Meta X-Hub-Signature-256 against exact raw bytes using WHATSAPP_APP_SECRET.
 * - Persists incoming events idempotently BEFORE acknowledging/processing.
 */
export const handleWhatsappWebhook = async (req, res) => {
  try {
    if (!isWhatsappAutomationEnabled()) {
      return res.status(200).json({
        success: true,
        ignored: true,
        reason: 'WHATSAPP_AUTOMATION_DISABLED',
      });
    }

    const appSecret = String(process.env.WHATSAPP_APP_SECRET || '').trim();
    if (!appSecret) {
      return res.status(503).json({
        success: false,
        message: 'WhatsApp App Secret is not configured.',
      });
    }

    const signature = req.get('x-hub-signature-256') || '';
    if (!Buffer.isBuffer(req.rawBody)) {
      logSecurityEvent('warn', 'WHATSAPP_WEBHOOK_MISSING_RAW_BODY', req);
      return res.status(400).json({
        success: false,
        message: 'Raw request body is required for webhook signature verification.',
      });
    }

    if (!verifyMetaWebhookSignature(req.rawBody, signature, appSecret)) {
      logSecurityEvent('warn', 'WHATSAPP_WEBHOOK_INVALID_SIGNATURE', req);
      return res.status(401).json({
        success: false,
        message: 'Invalid Meta WhatsApp webhook signature.',
      });
    }

    const parsed = extractIncomingWhatsappMessages(req.body);
    if (!parsed.valid) {
      return res.status(400).json({ success: false, message: parsed.reason });
    }

    if (parsed.messages.length === 0) {
      // Status delivery receipts / read notifications cleanly acknowledged
      return res.status(200).send('EVENT_RECEIVED');
    }

    await connectDB();

    const summary = { processed: 0, duplicates: 0, failed: 0 };

    for (const msg of parsed.messages) {
      let eventDoc = null;
      try {
        eventDoc = await WhatsappWebhookEvent.create({
          messageId: msg.messageId,
          fromPhone: msg.phone10 || msg.fromRaw,
          messageType: msg.type,
          status: 'received',
        });
      } catch (dupErr) {
        if (dupErr?.code === 11000) {
          // Allow safe recovery only if an earlier attempt failed transiently; never reprocess received/processed events
          eventDoc = await WhatsappWebhookEvent.findOneAndUpdate(
            { messageId: msg.messageId, status: 'failed' },
            { $set: { status: 'received', errorMessage: '' } },
            { new: true }
          );
          if (!eventDoc) {
            summary.duplicates += 1;
            continue;
          }
        } else {
          throw dupErr;
        }
      }

      try {
        await processIncomingWhatsappMessage(msg);
        eventDoc.status = 'processed';
        eventDoc.processedAt = new Date();
        await eventDoc.save();
        summary.processed += 1;
      } catch (procErr) {
        console.error('[WhatsApp Webhook] Message processing failed:', procErr.message);
        eventDoc.status = 'failed';
        eventDoc.errorMessage = procErr.message;
        eventDoc.processedAt = new Date();
        await eventDoc.save();
        summary.failed += 1;
      }
    }

    return res.status(200).json({
      success: true,
      received: parsed.messages.length,
      ...summary,
    });
  } catch (error) {
    console.error('[WhatsApp Webhook] Handler error:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Failed to handle incoming WhatsApp webhook.',
    });
  }
};

export default { verifyWhatsappWebhook, handleWhatsappWebhook };
