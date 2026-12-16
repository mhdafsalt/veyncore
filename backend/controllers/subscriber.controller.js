import mongoose from 'mongoose';
import Subscriber from '../models/subscriber.model.js';

const INDIAN_NATIONAL_MOBILE_REGEX = /^[6-9]\d{9}$/;

/**
 * Normalize and validate an Indian WhatsApp mobile number (+91 + 10 digits).
 * Rejects alphabetic characters, unsupported country codes, or malformed numbers.
 */
export function normalizeIndianWhatsAppNumber(rawInput, rawCountryCode = '+91') {
  const country = String(rawCountryCode || '+91').trim() || '+91';
  if (country !== '+91' && country !== '91') {
    return { valid: false, message: 'Only +91 mobile numbers are currently supported.' };
  }

  const rawStr = String(rawInput ?? '').trim();
  if (!rawStr) {
    return { valid: false, message: 'Please enter your 10-digit WhatsApp mobile number.' };
  }

  // Explicitly reject alphabetic characters
  if (/[a-zA-Z]/.test(rawStr)) {
    return { valid: false, message: 'Phone number must contain digits only.' };
  }

  // Allow only digits, spaces, hyphens, parentheses, or a single leading '+'
  if (!/^\+?[\d\s()-]+$/.test(rawStr)) {
    return { valid: false, message: 'Please enter a valid 10-digit mobile number.' };
  }

  let digits = rawStr.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  if (!INDIAN_NATIONAL_MOBILE_REGEX.test(digits)) {
    return { valid: false, message: 'Please enter a valid 10-digit Indian mobile number.' };
  }

  return {
    valid: true,
    countryCode: '+91',
    nationalNumber: digits,
    phoneNumber: `+91${digits}`,
  };
}

const setNoStoreHeaders = (res) => {
  res.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
};

/**
 * POST /api/subscribers
 * Public endpoint to subscribe a customer's WhatsApp mobile number.
 */
export const createSubscriber = async (req, res) => {
  setNoStoreHeaders(res);

  try {
    const { phoneNumber, countryCode = '+91', consent } = req.body || {};

    const normalized = normalizeIndianWhatsAppNumber(phoneNumber, countryCode);
    if (!normalized.valid) {
      return res.status(400).json({
        success: false,
        message: normalized.message,
      });
    }

    const existing = await Subscriber.findOne({ phoneNumber: normalized.phoneNumber })
      .select('_id')
      .lean();

    if (existing) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_SUBSCRIBER',
        message: 'This number is already subscribed.',
      });
    }

    await Subscriber.create({
      phoneNumber: normalized.phoneNumber,
      countryCode: normalized.countryCode,
      consent: typeof consent === 'boolean' ? consent : true,
      subscribedAt: new Date(),
      status: 'active',
    });

    return res.status(201).json({
      success: true,
      message: "You're on the list! Stay tuned for exclusive VEYNCORE updates.",
    });
  } catch (error) {
    if (error && (error.code === 11000 || error?.cause?.code === 11000)) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_SUBSCRIBER',
        message: 'This number is already subscribed.',
      });
    }

    console.error('[Subscriber Controller] Error creating subscriber:', error?.message || 'Unknown error');
    return res.status(500).json({
      success: false,
      message: 'Something went wrong. Please try again.',
    });
  }
};

/**
 * GET /api/subscribers
 * Protected Admin endpoint with pagination, search, status filter, and sorting.
 */
export const getSubscribers = async (req, res) => {
  setNoStoreHeaders(res);

  try {
    const rawPage = parseInt(String(req.query.page || '1'), 10);
    const rawLimit = parseInt(String(req.query.limit || '20'), 10);
    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 50) : 20;

    const statusParam = String(req.query.status || 'all').trim().toLowerCase();
    const sortParam = String(req.query.sort || 'newest').trim().toLowerCase();
    const searchDigits = String(req.query.search || '').replace(/[^\d+]/g, '').slice(0, 15);

    const filter = {};
    if (statusParam === 'active' || statusParam === 'unsubscribed') {
      filter.status = statusParam;
    }
    if (searchDigits) {
      const escaped = searchDigits.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.phoneNumber = { $regex: escaped };
    }

    const sortSpec =
      sortParam === 'oldest'
        ? { subscribedAt: 1, _id: 1 }
        : { subscribedAt: -1, _id: -1 };

    const skip = (page - 1) * limit;

    const [subscribers, totalFiltered, totalCount, activeCount, unsubscribedCount] =
      await Promise.all([
        Subscriber.find(filter)
          .sort(sortSpec)
          .skip(skip)
          .limit(limit)
          .select('_id phoneNumber countryCode consent subscribedAt status createdAt')
          .lean(),
        Subscriber.countDocuments(filter),
        Subscriber.countDocuments({}),
        Subscriber.countDocuments({ status: 'active' }),
        Subscriber.countDocuments({ status: 'unsubscribed' }),
      ]);

    const totalPages = Math.max(1, Math.ceil(totalFiltered / limit));

    return res.status(200).json({
      success: true,
      subscribers,
      summary: {
        total: totalCount,
        active: activeCount,
        unsubscribed: unsubscribedCount,
      },
      pagination: {
        page,
        limit,
        totalFiltered,
        totalPages,
      },
    });
  } catch (error) {
    console.error('[Subscriber Controller] Error listing subscribers:', error?.message || 'Unknown error');
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve subscribers.',
    });
  }
};

/**
 * PATCH /api/subscribers/:id/status
 * Protected Admin endpoint to update subscriber status ('active' | 'unsubscribed').
 */
export const updateSubscriberStatus = async (req, res) => {
  setNoStoreHeaders(res);

  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid subscriber ID.',
      });
    }

    const nextStatus = String(req.body?.status || '').trim().toLowerCase();
    if (nextStatus !== 'active' && nextStatus !== 'unsubscribed') {
      return res.status(400).json({
        success: false,
        message: 'Status must be either "active" or "unsubscribed".',
      });
    }

    const updated = await Subscriber.findByIdAndUpdate(
      id,
      { $set: { status: nextStatus } },
      { new: true, runValidators: true }
    )
      .select('_id phoneNumber countryCode consent subscribedAt status createdAt')
      .lean();

    if (!updated) {
      return res.status(404).json({
        success: false,
        message: 'Subscriber not found.',
      });
    }

    return res.status(200).json({
      success: true,
      message: `Subscriber status updated to ${nextStatus}.`,
      subscriber: updated,
    });
  } catch (error) {
    console.error('[Subscriber Controller] Error updating status:', error?.message || 'Unknown error');
    return res.status(500).json({
      success: false,
      message: 'Failed to update subscriber status.',
    });
  }
};

/**
 * DELETE /api/subscribers/:id
 * Protected Admin endpoint to permanently delete a subscriber record.
 */
export const deleteSubscriber = async (req, res) => {
  setNoStoreHeaders(res);

  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid subscriber ID.',
      });
    }

    const deleted = await Subscriber.findByIdAndDelete(id).select('_id').lean();
    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: 'Subscriber not found.',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Subscriber deleted successfully.',
    });
  } catch (error) {
    console.error('[Subscriber Controller] Error deleting subscriber:', error?.message || 'Unknown error');
    return res.status(500).json({
      success: false,
      message: 'Failed to delete subscriber.',
    });
  }
};
