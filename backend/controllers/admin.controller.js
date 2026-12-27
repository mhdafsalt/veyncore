import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import User from '../models/user.model.js';
import Product, { publishDueScheduledProducts } from '../models/product.model.js';
import WhatsAppClick from '../models/whatsappClick.model.js';
import LaunchSale from '../models/launchSale.model.js';
import Order from '../models/order.model.js';
import Coupon from '../models/coupon.model.js';

/**
 * GET /api/admin/overview
 * Protected route for admin overview metrics
 */
export const getAdminOverview = async (req, res) => {
  try {
    await connectDB();
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        success: false,
        message: 'Database connection is temporarily unavailable. Please try again shortly.',
        error: 'DATABASE_DISCONNECTED',
      });
    }

    await publishDueScheduledProducts().catch(() => {});

    const [
      userStats,
      productStats,
      launchSalesCount,
      couponsCount,
      orderStats,
      whatsappClicks,
      recentWhatsAppClicks,
      recentUsers,
    ] = await Promise.all([
      User.aggregate([
        {
          $group: {
            _id: null,
            totalUsers: { $sum: 1 },
            vipUsers: { $sum: { $cond: [{ $eq: ['$vipNotifications', true] }, 1, 0] } },
            adminCount: { $sum: { $cond: [{ $eq: ['$role', 'admin'] }, 1, 0] } },
          },
        },
      ]).catch(() => []),
      Product.aggregate([
        {
          $group: {
            _id: null,
            totalProducts: { $sum: 1 },
            selectsCount: { $sum: { $cond: [{ $eq: ['$category', 'VEYN-SELECTS'] }, 1, 0] } },
            objectsCount: { $sum: { $cond: [{ $eq: ['$category', 'VEYN-OBJECTS'] }, 1, 0] } },
          },
        },
      ]).catch(() => []),
      LaunchSale.countDocuments().catch(() => 0),
      Coupon.countDocuments().catch(() => 0),
      Order.aggregate([
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            pendingOrders: {
              $sum: { $cond: [{ $in: ['$status', ['pending', 'whatsapp_opened']] }, 1, 0] },
            },
            confirmedOrders: {
              $sum: {
                $cond: [
                  { $in: ['$status', ['confirmed', 'processing', 'shipped', 'delivered']] },
                  1,
                  0,
                ],
              },
            },
            totalRevenue: {
              $sum: {
                $cond: [
                  { $in: ['$status', ['confirmed', 'processing', 'shipped', 'delivered']] },
                  { $ifNull: ['$totalAmount', 0] },
                  0,
                ],
              },
            },
          },
        },
      ]).catch(() => []),
      WhatsAppClick.countDocuments().catch(() => 0),
      WhatsAppClick.find().sort({ createdAt: -1 }).limit(10).lean().catch(() => []),
      User.find().select('-password').sort({ createdAt: -1 }).limit(10).lean().catch(() => []),
    ]);

    const uRow = userStats[0] || {};
    const pRow = productStats[0] || {};
    const oRow = orderStats[0] || {};

    return res.status(200).json({
      success: true,
      message: 'Admin metrics retrieved successfully.',
      data: {
        totalUsers: uRow.totalUsers || 0,
        vipUsers: uRow.vipUsers || 0,
        adminCount: uRow.adminCount || 0,
        totalProducts: pRow.totalProducts || 0,
        selectsCount: pRow.selectsCount || 0,
        objectsCount: pRow.objectsCount || 0,
        launchSalesCount,
        couponsCount,
        totalOrders: oRow.totalOrders || 0,
        pendingOrders: oRow.pendingOrders || 0,
        confirmedOrders: oRow.confirmedOrders || 0,
        totalRevenue: oRow.totalRevenue || 0,
        whatsappClicks,
        recentWhatsAppClicks,
        recentUsers,
      },
    });
  } catch (error) {
    console.error('[Admin Error] Overview error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve admin overview.',
    });
  }
};

/**
 * GET /api/admin/users
 * Returns list of all registered users
 */
export const getAllUsers = async (req, res) => {
  try {
    await connectDB();
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        success: false,
        message: 'Database connection is temporarily unavailable. Please try again shortly.',
        error: 'DATABASE_DISCONNECTED',
      });
    }
    const limitNum = Math.min(500, Math.max(1, parseInt(req.query?.limit, 10) || 200));
    const users = await User.find()
      .select('-password')
      .sort({ createdAt: -1 })
      .limit(limitNum)
      .lean();

    return res.status(200).json({
      success: true,
      data: users,
    });
  } catch (error) {
    console.error('[Admin Error] Users error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve users.',
    });
  }
};

export default {
  getAdminOverview,
  getAllUsers,
};
