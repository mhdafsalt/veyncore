import { Router } from 'express';
import {
  validateCoupon,
  evaluateCartPromotions,
  getFloatingOfferCoupon,
  previewCouponMarketing,
  getAllCoupons,
  createCoupon,
  updateCoupon,
  toggleCouponStatus,
  deleteCoupon,
} from '../controllers/coupon.controller.js';
import { authenticate, requireAdmin } from '../middleware/auth.middleware.js';
import { couponValidateLimiter } from '../utils/rateLimiters.js';

const router = Router();

// Public storefront routes
router.get('/floating-offer', getFloatingOfferCoupon);
router.post('/validate', couponValidateLimiter, validateCoupon);
router.post('/evaluate-cart', couponValidateLimiter, evaluateCartPromotions);

// Protected Admin Coupon Management routes
router.get('/', authenticate, requireAdmin, getAllCoupons);
router.post('/preview-marketing', authenticate, requireAdmin, previewCouponMarketing);
router.post('/', authenticate, requireAdmin, createCoupon);
router.put('/:id', authenticate, requireAdmin, updateCoupon);
router.patch('/:id/status', authenticate, requireAdmin, toggleCouponStatus);
router.delete('/:id', authenticate, requireAdmin, deleteCoupon);

export default router;
