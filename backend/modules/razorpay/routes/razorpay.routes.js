import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { handleRazorpayWebhook } from '../webhooks/razorpay-webhook.controller.js';

const router = Router();

const razorpayWebhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.RAZORPAY_WEBHOOK_RATE_LIMIT_MAX || 180),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many webhook requests.',
  },
});

router.post('/razorpay', razorpayWebhookLimiter, handleRazorpayWebhook);

export default router;
