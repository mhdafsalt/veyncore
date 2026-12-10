import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  verifyWhatsappCloudWebhook,
  handleWhatsappCloudWebhook,
} from '../controllers/whatsappWebhook.controller.js';

const router = Router();

const webhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.WHATSAPP_WEBHOOK_RATE_LIMIT_MAX || 180),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many webhook requests.',
  },
});

router.get('/', webhookLimiter, verifyWhatsappCloudWebhook);
router.post('/', webhookLimiter, handleWhatsappCloudWebhook);

export default router;
