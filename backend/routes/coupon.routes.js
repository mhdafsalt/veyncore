import { Router } from 'express';
import {
  validateCoupon,
  getAllCoupons,
  createCoupon,
  updateCoupon,
  toggleCouponStatus,
  deleteCoupon,
} from '../controllers/coupon.controller.js';
import { authenticate, requireAdmin } from '../middleware/auth.middleware.js';

const router = Router();

// Public storefront coupon validation endpoint
router.post('/validate', validateCoupon);

// Protected Admin Coupon Management routes
router.get('/', authenticate, requireAdmin, getAllCoupons);
router.post('/', authenticate, requireAdmin, createCoupon);
router.put('/:id', authenticate, requireAdmin, updateCoupon);
router.patch('/:id/status', authenticate, requireAdmin, toggleCouponStatus);
router.delete('/:id', authenticate, requireAdmin, deleteCoupon);

export default router;
