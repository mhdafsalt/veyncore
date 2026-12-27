import { Router } from 'express';
import {
  getProducts,
  getAdminProducts,
  getProductByHandleOrId,
  getRelatedProducts,
  createProduct,
  updateProduct,
  publishProductNow,
  publishScheduledProductsCron,
  deleteProduct,
  seedProducts,
} from '../controllers/product.controller.js';
import { authenticate, optionalAuthenticate, requireAdmin } from '../middleware/auth.middleware.js';
import { cronEndpointLimiter } from '../utils/rateLimiters.js';

const router = Router();

// Admin product listing (includes published, scheduled, and draft products)
router.get('/admin/list', authenticate, requireAdmin, getAdminProducts);

// Idempotent cron/scheduler trigger for publishing due scheduled products (strictly requires CRON_SECRET or Admin JWT)
router.all('/cron/publish-scheduled', cronEndpointLimiter, optionalAuthenticate, publishScheduledProductsCron);

// Public routes (used by storefront & catalog — enforces publishStatus eligibility)
router.get('/', getProducts);
router.get('/:handleOrId/related', getRelatedProducts);
router.get('/:handleOrId', getProductByHandleOrId);

// Admin-protected mutation routes
router.post('/', authenticate, requireAdmin, createProduct);
router.put('/:id', authenticate, requireAdmin, updateProduct);
router.patch('/:id/publish-now', authenticate, requireAdmin, publishProductNow);
router.delete('/:id', authenticate, requireAdmin, deleteProduct);
router.post('/admin/seed', authenticate, requireAdmin, seedProducts);

export default router;
