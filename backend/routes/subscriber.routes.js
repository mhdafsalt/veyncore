import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  createSubscriber,
  getSubscribers,
  updateSubscriberStatus,
  deleteSubscriber,
} from '../controllers/subscriber.controller.js';
import { authenticate, requireAdmin } from '../middleware/auth.middleware.js';

const router = Router();

// Rate-limit public WhatsApp subscription requests to prevent spam/abuse
const subscribeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many subscription attempts. Please try again later.',
  },
});

// Public subscription endpoint
router.post('/', subscribeLimiter, createSubscriber);

// Protected Admin subscriber management endpoints
router.get('/', authenticate, requireAdmin, getSubscribers);
router.patch('/:id/status', authenticate, requireAdmin, updateSubscriberStatus);
router.delete('/:id', authenticate, requireAdmin, deleteSubscriber);

export default router;
