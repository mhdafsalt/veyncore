import { Router } from 'express';
import {
  createOrder,
  getOrderByNumber,
  getAllOrders,
  updateOrderStatus,
  getSenderSettings,
  updateSenderSettings,
} from '../controllers/order.controller.js';
import { authenticate, optionalAuthenticate, requireAdmin } from '../middleware/auth.middleware.js';
import { orderCreateLimiter, orderLookupLimiter } from '../utils/rateLimiters.js';

const router = Router();

// Protected admin sender-details settings for shipping labels (must precede /:orderNumber)
router.get('/sender-settings', authenticate, requireAdmin, getSenderSettings);
router.put('/sender-settings', authenticate, requireAdmin, updateSenderSettings);

// Public routes: create order before WhatsApp handoff, or check order status (rate-limited; optionalAuthenticate attaches verified userId)
router.post('/', orderCreateLimiter, optionalAuthenticate, createOrder);
router.get('/:orderNumber', orderLookupLimiter, getOrderByNumber);

// Protected admin routes: order management
router.get('/', authenticate, requireAdmin, getAllOrders);
router.patch('/:id/status', authenticate, requireAdmin, updateOrderStatus);

export default router;
