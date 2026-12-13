import { Router } from 'express';
import {
  createOrder,
  getOrderByNumber,
  getAllOrders,
  updateOrderStatus,
  getSenderSettings,
  updateSenderSettings,
} from '../controllers/order.controller.js';
import { authenticate, requireAdmin } from '../middleware/auth.middleware.js';

const router = Router();

// Protected admin sender-details settings for shipping labels (must precede /:orderNumber)
router.get('/sender-settings', authenticate, requireAdmin, getSenderSettings);
router.put('/sender-settings', authenticate, requireAdmin, updateSenderSettings);

// Public routes: create order before WhatsApp handoff, or check order status
router.post('/', createOrder);
router.get('/:orderNumber', getOrderByNumber);

// Protected admin routes: order management
router.get('/', authenticate, requireAdmin, getAllOrders);
router.patch('/:id/status', authenticate, requireAdmin, updateOrderStatus);

export default router;
