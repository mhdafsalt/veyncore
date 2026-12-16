import { Router } from 'express';
import authRoutes from './auth.routes.js';
import adminRoutes from './admin.routes.js';
import productRoutes from './product.routes.js';
import contentRoutes from './content.routes.js';
import uploadRoutes from './upload.routes.js';
import healthRoutes from './health.routes.js';
import analyticsRoutes from './analytics.routes.js';
import launchSaleRoutes from './launchSale.routes.js';
import orderRoutes from './order.routes.js';
import couponRoutes from './coupon.routes.js';
import subscriberRoutes from './subscriber.routes.js';
import whatsappRoutes from '../modules/whatsapp/routes/whatsapp.routes.js';
import razorpayRoutes from '../modules/razorpay/routes/razorpay.routes.js';
import whatsappWebhookRoutes from './whatsappWebhook.routes.js';

const router = Router();

// Mount sub-routes
router.use('/auth', authRoutes);
router.use('/admin', adminRoutes);
router.use('/products', productRoutes);
router.use('/orders', orderRoutes);
router.use('/content', contentRoutes);
router.use('/upload', uploadRoutes);
router.use('/health', healthRoutes);
router.use('/analytics', analyticsRoutes);
router.use('/launch-sales', launchSaleRoutes);
router.use('/coupons', couponRoutes);
router.use('/subscribers', subscriberRoutes);
router.use('/whatsapp', whatsappRoutes);
router.use('/webhooks/whatsapp', whatsappWebhookRoutes);
router.use('/webhooks', razorpayRoutes);

export default router;
