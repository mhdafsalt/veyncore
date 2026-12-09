import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  verifyWhatsappWebhook,
  handleWhatsappWebhook,
} from '../controllers/whatsapp.controller.js';

const router = Router();

const whatsappWebhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.WHATSAPP_WEBHOOK_RATE_LIMIT_MAX || 120),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many WhatsApp webhook requests.',
  },
});

router.get('/webhook', whatsappWebhookLimiter, verifyWhatsappWebhook);
router.post('/webhook', whatsappWebhookLimiter, handleWhatsappWebhook);

export default router;
