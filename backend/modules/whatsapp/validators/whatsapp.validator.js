import { normalizeWhatsappPhone } from '../utils/whatsapp-signature.js';

/**
 * Validates and extracts normalized incoming message payloads from Meta WhatsApp Cloud API webhooks.
 */
export const extractIncomingWhatsappMessages = (payload = {}) => {
  if (!payload || typeof payload !== 'object') {
    return { valid: false, reason: 'Empty webhook payload.', messages: [] };
  }

  if (payload.object && payload.object !== 'whatsapp_business_account') {
    return { valid: true, messages: [], reason: `Ignored non-whatsapp object: ${payload.object}` };
  }

  const entries = Array.isArray(payload.entry) ? payload.entry : [];
  const extracted = [];

  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const value = change?.value || {};
      const contacts = Array.isArray(value.contacts) ? value.contacts : [];
      const msgs = Array.isArray(value.messages) ? value.messages : [];

      for (const msg of msgs) {
        const messageId = String(msg?.id || '').trim();
        const fromRaw = String(msg?.from || '').trim();
        if (!messageId || !fromRaw) continue;

        const { phone10, whatsappTo } = normalizeWhatsappPhone(fromRaw);
        const contact = contacts.find((c) => c?.wa_id === fromRaw) || contacts[0] || {};
        const profileName = String(contact?.profile?.name || '').trim();
        const msgType = String(msg?.type || 'unknown').toLowerCase();

        let text = '';
        let interactiveId = '';

        if (msgType === 'text') {
          text = String(msg?.text?.body || '').trim();
        } else if (msgType === 'interactive') {
          const inter = msg?.interactive || {};
          if (inter.type === 'button_reply' && inter.button_reply) {
            interactiveId = String(inter.button_reply.id || '').trim();
            text = String(inter.button_reply.title || inter.button_reply.id || '').trim();
          } else if (inter.type === 'list_reply' && inter.list_reply) {
            interactiveId = String(inter.list_reply.id || '').trim();
            text = String(inter.list_reply.title || inter.list_reply.id || '').trim();
          }
        } else if (msgType === 'button') {
          text = String(msg?.button?.text || msg?.button?.payload || '').trim();
          interactiveId = String(msg?.button?.payload || '').trim();
        }

        const timestampMs = msg?.timestamp ? Number(msg.timestamp) * 1000 : Date.now();

        extracted.push({
          messageId,
          fromRaw,
          phone10,
          whatsappTo,
          profileName,
          type: msgType,
          text: text.slice(0, 1000),
          interactiveId,
          receivedAt: Number.isFinite(timestampMs) ? new Date(timestampMs) : new Date(),
        });
      }
    }
  }

  return { valid: true, messages: extracted };
};

export const isValidIndianMobile10 = (phone10 = '') => /^[6-9]\d{9}$/.test(String(phone10 || '').trim());

export const isValidIndianPincode = (pincode = '') => /^[1-9][0-9]{5}$/.test(String(pincode || '').replace(/\s/g, ''));

export default {
  extractIncomingWhatsappMessages,
  isValidIndianMobile10,
  isValidIndianPincode,
};
