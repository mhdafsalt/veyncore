import { normalizeWhatsappPhone } from '../utils/whatsapp-signature.js';

const DEFAULT_API_VERSION = 'v21.0';
const DEFAULT_TIMEOUT_MS = 5000;
const CUSTOMER_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

export const isWhatsappAutomationEnabled = () =>
  String(process.env.WHATSAPP_AUTOMATION_ENABLED || '').toLowerCase() === 'true';

export const isWhatsappCloudConfigured = () =>
  Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);

export const isWithinServiceWindow = (lastCustomerMessageAt) => {
  if (!lastCustomerMessageAt) return true;
  const ts = new Date(lastCustomerMessageAt).getTime();
  if (Number.isNaN(ts)) return false;
  return Date.now() - ts < CUSTOMER_SERVICE_WINDOW_MS;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const callWhatsappGraphApi = async (payload, { timeoutMs = DEFAULT_TIMEOUT_MS, maxRetries = 2 } = {}) => {
  const token = String(process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const phoneNumberId = String(process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const version = String(process.env.WHATSAPP_API_VERSION || DEFAULT_API_VERSION).trim();

  if (!token || !phoneNumberId) {
    throw new Error('Meta WhatsApp Cloud API credentials are not configured.');
  }

  const url = `https://graph.facebook.com/${version}/${phoneNumberId}/messages`;
  let lastError = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        return { success: true, data };
      }

      const errMsg = data?.error?.message || `Meta Cloud API HTTP ${response.status}`;
      const isTransient = response.status === 429 || response.status >= 500;
      if (!isTransient || attempt === maxRetries) {
        const err = new Error(errMsg);
        err.statusCode = response.status;
        throw err;
      }
      lastError = new Error(errMsg);
    } catch (err) {
      if (err?.statusCode && err.statusCode >= 400 && err.statusCode < 500 && err.statusCode !== 429) {
        throw err;
      }
      lastError = err?.name === 'AbortError' ? new Error('WhatsApp API request timed out.') : err;
      if (attempt === maxRetries) {
        throw lastError;
      }
    } finally {
      clearTimeout(timer);
    }

    await sleep(200 * Math.pow(2, attempt));
  }

  throw lastError || new Error('WhatsApp API delivery failed.');
};

export const sendWhatsappTextMessage = async (toPhone, bodyText, options = {}) => {
  const { whatsappTo } = normalizeWhatsappPhone(toPhone);
  if (!whatsappTo) throw new Error('Invalid recipient phone number.');

  if (options.lastCustomerMessageAt && !isWithinServiceWindow(options.lastCustomerMessageAt)) {
    const templateName = String(process.env.WHATSAPP_PAYMENT_TEMPLATE_NAME || '').trim();
    if (templateName) {
      return sendWhatsappTemplateMessage(whatsappTo, templateName, 'en_US', options.templateComponents || []);
    }
    throw new Error('Outside 24-hour Meta customer service window and no approved template is configured.');
  }

  return callWhatsappGraphApi({
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: whatsappTo,
    type: 'text',
    text: {
      preview_url: Boolean(options.previewUrl),
      body: String(bodyText || '').slice(0, 4096),
    },
  });
};

export const sendWhatsappInteractiveButtons = async (toPhone, bodyText, buttons = []) => {
  const { whatsappTo } = normalizeWhatsappPhone(toPhone);
  if (!whatsappTo) throw new Error('Invalid recipient phone number.');

  const cleanButtons = (Array.isArray(buttons) ? buttons : []).slice(0, 3).map((b) => ({
    type: 'reply',
    reply: {
      id: String(b.id || b.title).slice(0, 256),
      title: String(b.title || b.id).slice(0, 20),
    },
  }));

  if (cleanButtons.length === 0) {
    return sendWhatsappTextMessage(whatsappTo, bodyText);
  }

  return callWhatsappGraphApi({
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: whatsappTo,
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: String(bodyText || '').slice(0, 1024) },
      action: { buttons: cleanButtons },
    },
  });
};

export const sendWhatsappImageMessage = async (toPhone, imageUrl, caption = '') => {
  const { whatsappTo } = normalizeWhatsappPhone(toPhone);
  if (!whatsappTo || !imageUrl) throw new Error('Recipient and image URL are required.');

  return callWhatsappGraphApi({
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: whatsappTo,
    type: 'image',
    image: {
      link: String(imageUrl).trim(),
      ...(caption ? { caption: String(caption).slice(0, 1024) } : {}),
    },
  });
};

export const sendWhatsappTemplateMessage = async (
  toPhone,
  templateName,
  languageCode = 'en_US',
  components = []
) => {
  const { whatsappTo } = normalizeWhatsappPhone(toPhone);
  if (!whatsappTo || !templateName) {
    throw new Error('Recipient and template name are required.');
  }

  return callWhatsappGraphApi({
    messaging_product: 'whatsapp',
    to: whatsappTo,
    type: 'template',
    template: {
      name: String(templateName).trim(),
      language: { code: String(languageCode || 'en_US').trim() },
      ...(Array.isArray(components) && components.length > 0 ? { components } : {}),
    },
  });
};

export default {
  isWhatsappAutomationEnabled,
  isWhatsappCloudConfigured,
  isWithinServiceWindow,
  sendWhatsappTextMessage,
  sendWhatsappInteractiveButtons,
  sendWhatsappImageMessage,
  sendWhatsappTemplateMessage,
};
