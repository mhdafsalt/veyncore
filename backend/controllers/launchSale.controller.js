import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import LaunchSale from '../models/launchSale.model.js';
import Product, {
  isProductPubliclyVisible,
  publishDueScheduledProducts,
} from '../models/product.model.js';
import { sanitizePublicProductInventory } from '../utils/inventoryUtils.js';
import {
  getCachedResponse,
  setCachedResponse,
  invalidateProductRelatedCaches,
} from '../utils/responseCache.js';
import { getSafeErrorMessage } from '../utils/securityUtils.js';

const LAUNCH_SALE_PRODUCT_FIELDS =
  '_id title handle category subCategory fit badge price images thumbnail availableSizes isObject inventoryMode hasColorVariants sizeVariants colorVariants stock reservedStock availableStock inStock isDeleted isActive publishStatus scheduledPublishAt optionalAccessories';

let priorityMutationChain = Promise.resolve();

/**
 * Serializes Launch Sale priority writes in-process so rapid edits do not interleave.
 */
const runSerializedPriorityMutation = (task) => {
  const next = priorityMutationChain.then(task, task);
  priorityMutationChain = next.catch(() => {});
  return next;
};

const isTransactionUnsupportedError = (err) => {
  const code = err?.code;
  const msg = String(err?.message || '');
  return (
    code === 20 ||
    code === 263 ||
    /Transaction numbers are only allowed on a replica set member|does not support transactions/i.test(
      msg
    )
  );
};

/**
 * Executes priority-mutating reads/writes inside a MongoDB transaction when supported (Atlas),
 * falling back cleanly to a session-less write when running against standalone MongoDB.
 */
const executeWithOptionalTransaction = async (work) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (err) {
    if (isTransactionUnsupportedError(err)) {
      return work(null);
    }
    throw err;
  } finally {
    await session.endSession();
  }
};

/**
 * Canonical comparator: positive integer priorities (1, 2, 3...) first in ascending order,
 * followed deterministically by any legacy unranked (<= 0) items newest-first.
 */
const compareLaunchSalesByPriority = (a, b) => {
  const aRaw = Number(a?.displayPriority);
  const bRaw = Number(b?.displayPriority);
  const aValid = Number.isFinite(aRaw) && aRaw >= 1;
  const bValid = Number.isFinite(bRaw) && bRaw >= 1;

  if (aValid && bValid && aRaw !== bRaw) {
    return aRaw - bRaw;
  }
  if (aValid !== bValid) {
    return aValid ? -1 : 1;
  }

  const aCreated = a?.createdAt ? new Date(a.createdAt).getTime() : 0;
  const bCreated = b?.createdAt ? new Date(b.createdAt).getTime() : 0;
  if (aCreated !== bCreated) {
    return bCreated - aCreated;
  }

  return String(a?._id || '').localeCompare(String(b?._id || ''));
};

/**
 * Validates requested displayPriority input.
 * Rejects 0, negatives, decimals, NaN/Infinity, and non-numeric strings.
 */
const parsePositivePriority = (rawValue, { allowEmpty = false } = {}) => {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    if (allowEmpty) {
      return { valid: true, value: null };
    }
    return {
      valid: false,
      message: 'Display priority must be a positive whole number (1 or higher).',
    };
  }

  const trimmed = String(rawValue).trim();
  if (!/^\d+$/.test(trimmed)) {
    return {
      valid: false,
      message: 'Display priority must be a positive whole number (1 or higher).',
    };
  }

  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return {
      valid: false,
      message: 'Display priority must be a positive whole number (1 or higher).',
    };
  }

  return { valid: true, value: parsed };
};

/**
 * Rebuilds strict sequential priorities (1..N) across all LaunchSale documents.
 * Inserts/moves targetId to desiredPriority (clamped safely within 1..N) and writes only changed rows.
 */
const reorderLaunchSaleCollection = async ({
  targetId = null,
  desiredPriority = null,
  session = null,
} = {}) => {
  const query = LaunchSale.find()
    .select('_id displayPriority createdAt')
    .sort({ displayPriority: 1, createdAt: -1 });
  if (session) query.session(session);
  const allDocs = await query.lean();

  const ordered = [...allDocs].sort(compareLaunchSalesByPriority);

  if (targetId) {
    const targetStr = String(targetId);
    const targetIdx = ordered.findIndex((doc) => String(doc._id) === targetStr);
    if (targetIdx !== -1) {
      const [targetDoc] = ordered.splice(targetIdx, 1);
      const fallbackPos = ordered.length + 1;
      const requestedPos =
        Number.isInteger(desiredPriority) && desiredPriority >= 1 ? desiredPriority : fallbackPos;
      const insertIndex = Math.max(0, Math.min(ordered.length, requestedPos - 1));
      ordered.splice(insertIndex, 0, targetDoc);
    }
  }

  const bulkOps = [];
  for (let i = 0; i < ordered.length; i += 1) {
    const nextPriority = i + 1;
    const doc = ordered[i];
    if (Number(doc.displayPriority) !== nextPriority) {
      bulkOps.push({
        updateOne: {
          filter: { _id: doc._id },
          update: { $set: { displayPriority: nextPriority } },
        },
      });
    }
  }

  if (bulkOps.length > 0) {
    await LaunchSale.bulkWrite(bulkOps, {
      ordered: true,
      ...(session ? { session } : {}),
    });
  }
};

/**
 * Helper to compute discounted price
 */
export const calculateDiscountedPrice = (originalPrice, discountPercentage) => {
  const numPrice = Number(originalPrice) || 0;
  const numDiscount = Number(discountPercentage) || 0;
  if (numPrice <= 0 || numDiscount <= 0) return numPrice;
  const discounted = numPrice * (1 - numDiscount / 100);
  return Math.round(discounted);
};

/**
 * GET /api/launch-sales
 * Protected admin route: retrieves all configured launch sales with populated products
 */
export const getAllLaunchSales = async (req, res) => {
  try {
    await connectDB();
    const rawSales = await LaunchSale.find()
      .populate('productId', LAUNCH_SALE_PRODUCT_FIELDS)
      .sort({ displayPriority: 1, createdAt: -1 })
      .lean();
    const sales = [...rawSales].sort(compareLaunchSalesByPriority);

    const now = new Date();

    // Map sales with calculated dynamic status and formatted prices
    const formatted = sales.map((sale) => {
      let currentStatus = sale.status;
      if (currentStatus !== 'paused') {
        const start = new Date(sale.startDateTime);
        const end = new Date(sale.endDateTime);
        if (now < start) {
          currentStatus = 'scheduled';
        } else if (now > end) {
          currentStatus = 'expired';
        } else {
          currentStatus = 'active';
        }
      }

      const product = sale.productId || null;
      const originalPrice = product ? Number(product.price) || 0 : 0;
      const discountedPrice = calculateDiscountedPrice(originalPrice, sale.discountPercentage);

      return {
        ...sale,
        status: currentStatus,
        product,
        originalPrice,
        discountedPrice,
      };
    });

    return res.status(200).json({
      success: true,
      count: formatted.length,
      data: formatted,
    });
  } catch (error) {
    console.error('[LaunchSale Controller] Error fetching launch sales:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve launch sales.',
      error: getSafeErrorMessage(error, 'LAUNCH_SALE_FETCH_ERROR'),
    });
  }
};

/**
 * GET /api/launch-sales/active
 * Public route for storefront: retrieves only currently active and unpaused launch sales
 */
export const getActiveLaunchSales = async (req, res) => {
  try {
    await connectDB();
    const now = new Date();
    const cached = getCachedResponse('launchSales:active');
    let activeValid;
    if (cached) {
      // Recompute fresh remainingMs cleanly against current wall clock
      activeValid = cached
        .filter((item) => new Date(item.endDateTime).getTime() > now.getTime())
        .map((item) => ({
          ...item,
          remainingMs: Math.max(0, new Date(item.endDateTime).getTime() - now.getTime()),
        }));
    } else {
      publishDueScheduledProducts(now).catch(() => {});

      const rawSales = await LaunchSale.find({
        status: { $nin: ['paused', 'expired'] },
        startDateTime: { $lte: now },
        endDateTime: { $gt: now },
      })
        .populate('productId', LAUNCH_SALE_PRODUCT_FIELDS)
        .sort({ displayPriority: 1, createdAt: -1 })
        .lean();
      const sales = [...rawSales].sort(compareLaunchSalesByPriority);

      const seenProductIds = new Set();
      activeValid = [];

      for (const sale of sales) {
        const product = sale.productId;
        if (!product || !product._id) continue;
        if (!isProductPubliclyVisible(product, now)) continue;

        const productKey = String(product._id);
        if (seenProductIds.has(productKey)) continue;
        seenProductIds.add(productKey);

        const originalPrice = Number(product.price) || 0;
        const discountedPrice = calculateDiscountedPrice(originalPrice, sale.discountPercentage);
        const sanitizedProd = sanitizePublicProductInventory(product);

        activeValid.push({
          _id: sale._id,
          saleId: sale._id,
          productId: product._id,
          title: product.title,
          handle: product.handle,
          category: product.category,
          subCategory: product.subCategory,
          fit: product.fit,
          badge: product.badge || 'LAUNCH SALE',
          images: product.images || [],
          thumbnail: product.thumbnail || product.images?.[0] || '',
          availableSizes: product.availableSizes || [],
          isObject: Boolean(product.isObject),
          inventoryMode: sanitizedProd.inventoryMode,
          hasColorVariants: Boolean(sanitizedProd.hasColorVariants),
          sizeVariants: Array.isArray(sanitizedProd.sizeVariants) ? sanitizedProd.sizeVariants : [],
          colorVariants: Array.isArray(sanitizedProd.colorVariants) ? sanitizedProd.colorVariants : [],
          inStock: sanitizedProd.inStock,
          availableStock: sanitizedProd.availableStock,
          originalPrice,
          price: discountedPrice,
          salePrice: `Rs. ${discountedPrice.toLocaleString('en-IN')}.00`,
          regularPrice: `Rs. ${originalPrice.toLocaleString('en-IN')}.00`,
          discountPercentage: sale.discountPercentage,
          startDateTime: sale.startDateTime,
          endDateTime: sale.endDateTime,
          remainingMs: Math.max(0, new Date(sale.endDateTime).getTime() - now.getTime()),
          status: 'active',
          displayPriority: sale.displayPriority || 0,
        });
      }
      setCachedResponse('launchSales:active', activeValid, 15 * 1000);
    }

    res.set('Cache-Control', 'public, max-age=0, must-revalidate');
    return res.status(200).json({
      success: true,
      count: activeValid.length,
      data: activeValid,
    });
  } catch (error) {
    console.error('[LaunchSale Controller] Error fetching active launch sales:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve active launch sales.',
      error: getSafeErrorMessage(error, 'LAUNCH_SALE_ACTIVE_ERROR'),
    });
  }
};

/**
 * Lightweight shared lookup of active/upcoming LaunchSales for single-product PDP calls.
 * Cached for 15s and automatically cleared via invalidateProductRelatedCaches().
 */
export const getActiveLaunchSalesRaw = async (now = new Date()) => {
  const cached = getCachedResponse('launchSales:active:raw');
  let sales = Array.isArray(cached) ? cached : null;
  if (!sales) {
    sales = await LaunchSale.find({
      status: { $ne: 'paused' },
      endDateTime: { $gt: now },
    })
      .select('productId discountPercentage startDateTime endDateTime')
      .lean();
    setCachedResponse('launchSales:active:raw', sales, 15 * 1000);
  }
  const nowMs = now.getTime();
  return sales.filter(
    (s) => new Date(s.startDateTime).getTime() <= nowMs && new Date(s.endDateTime).getTime() > nowMs
  );
};

/**
 * GET /api/launch-sales/product/:productIdOrHandle
 * Public route: checks if a product has an active launch sale and returns discounted pricing
 */
export const getLaunchSaleByProductId = async (req, res) => {
  try {
    await connectDB();
    const now = new Date();
    await publishDueScheduledProducts(now);

    const { productIdOrHandle } = req.params;
    let product = null;
    const rawParam = String(productIdOrHandle).trim();
    let decodedParam = rawParam;
    try {
      decodedParam = decodeURIComponent(rawParam).trim();
    } catch (e) {}

    if (mongoose.Types.ObjectId.isValid(rawParam)) {
      product = await Product.findOne({ _id: rawParam, isDeleted: { $ne: true } }).lean();
    } else if (mongoose.Types.ObjectId.isValid(decodedParam)) {
      product = await Product.findOne({ _id: decodedParam, isDeleted: { $ne: true } }).lean();
    }

    if (!product) {
      product = await Product.findOne({
        $or: [
          { handle: rawParam.toLowerCase() },
          { handle: decodedParam.toLowerCase() },
          { handle: new RegExp(`^${String(rawParam).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
          { handle: new RegExp(`^${String(decodedParam).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
        ],
        isDeleted: { $ne: true },
      }).lean();
    }

    if (!product || !isProductPubliclyVisible(product, now)) {
      return res.status(404).json({
        success: false,
        message: 'Product not found.',
      });
    }

    const activeSale = await LaunchSale.findOne({
      productId: product._id,
      status: { $ne: 'paused' },
      startDateTime: { $lte: now },
      endDateTime: { $gte: now },
    }).lean();

    if (!activeSale) {
      res.set('Cache-Control', 'public, max-age=0, s-maxage=10, stale-while-revalidate=30');
      return res.status(200).json({
        success: true,
        hasActiveSale: false,
        data: null,
      });
    }

    const originalPrice = Number(product.price) || 0;
    const discountedPrice = calculateDiscountedPrice(originalPrice, activeSale.discountPercentage);

    res.set('Cache-Control', 'public, max-age=0, s-maxage=10, stale-while-revalidate=30');
    return res.status(200).json({
      success: true,
      hasActiveSale: true,
      data: {
        _id: activeSale._id,
        productId: product._id,
        discountPercentage: activeSale.discountPercentage,
        startDateTime: activeSale.startDateTime,
        endDateTime: activeSale.endDateTime,
        originalPrice,
        discountedPrice,
        remainingMs: Math.max(0, new Date(activeSale.endDateTime).getTime() - now.getTime()),
        status: 'active',
      },
    });
  } catch (error) {
    console.error('[LaunchSale Controller] Error checking product sale:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to check product launch sale status.',
      error: getSafeErrorMessage(error, 'LAUNCH_SALE_PRODUCT_ERROR'),
    });
  }
};

/**
 * POST /api/launch-sales
 * Protected admin route: creates a new launch sale entry
 */
export const createLaunchSale = async (req, res) => {
  try {
    await connectDB();
    const {
      productId,
      discountPercentage,
      startDateTime,
      endDateTime,
      status = 'scheduled',
      displayPriority,
    } = req.body;

    // 1. Validation
    if (!productId || typeof productId !== 'string' || !mongoose.Types.ObjectId.isValid(productId)) {
      return res.status(400).json({
        success: false,
        message: 'A valid product ID is required.',
      });
    }

    const parsedPriority = parsePositivePriority(displayPriority, { allowEmpty: true });
    if (!parsedPriority.valid) {
      return res.status(400).json({
        success: false,
        message: parsedPriority.message,
      });
    }

    const discountNum = Number(discountPercentage);
    if (isNaN(discountNum) || discountNum < 1 || discountNum > 99) {
      return res.status(400).json({
        success: false,
        message: 'Discount percentage must be a number between 1% and 99%.',
      });
    }

    if (!startDateTime || !endDateTime) {
      return res.status(400).json({
        success: false,
        message: 'Start date/time and End date/time are required.',
      });
    }

    const startDate = new Date(startDateTime);
    const endDate = new Date(endDateTime);

    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: 'Invalid start or end date format.',
      });
    }

    if (endDate <= startDate) {
      return res.status(400).json({
        success: false,
        message: 'End date and time must be later than Start date and time.',
      });
    }

    const mutationResult = await runSerializedPriorityMutation(() =>
      executeWithOptionalTransaction(async (session) => {
        const productQuery = Product.findById(productId);
        if (session) productQuery.session(session);
        const product = await productQuery;
        if (!product) {
          return { statusCode: 404, message: 'Selected product does not exist in the catalog.' };
        }

        const now = new Date();
        const conflictQuery = LaunchSale.findOne({
          productId,
          status: { $ne: 'expired' },
          endDateTime: { $gt: now },
        });
        if (session) conflictQuery.session(session);
        const existingConflict = await conflictQuery;

        if (existingConflict) {
          return {
            statusCode: 400,
            message: `Product "${product.title}" is already assigned to an ongoing or scheduled Launch Sale campaign.`,
          };
        }

        let initialStatus = status === 'paused' ? 'paused' : 'scheduled';
        if (status !== 'paused') {
          if (now >= startDate && now <= endDate) {
            initialStatus = 'active';
          } else if (now > endDate) {
            initialStatus = 'expired';
          }
        }

        const countQuery = LaunchSale.countDocuments();
        if (session) countQuery.session(session);
        const existingCount = await countQuery;
        const requestedPosition = parsedPriority.value ?? existingCount + 1;

        // Place new record after existing priorities transiently before atomic sequence normalization
        const newSale = new LaunchSale({
          productId,
          discountPercentage: discountNum,
          startDateTime: startDate,
          endDateTime: endDate,
          status: initialStatus,
          displayPriority: existingCount + 1000,
        });
        await newSale.save(session ? { session } : {});

        await reorderLaunchSaleCollection({
          targetId: newSale._id,
          desiredPriority: requestedPosition,
          session,
        });

        const popQuery = LaunchSale.findById(newSale._id).populate(
          'productId',
          LAUNCH_SALE_PRODUCT_FIELDS
        );
        if (session) popQuery.session(session);
        const populated = await popQuery.lean();
        return { statusCode: 201, data: populated };
      })
    );

    if (mutationResult.statusCode !== 201) {
      return res.status(mutationResult.statusCode).json({
        success: false,
        message: mutationResult.message,
      });
    }

    invalidateProductRelatedCaches();

    return res.status(201).json({
      success: true,
      message: 'Launch sale created successfully.',
      data: mutationResult.data,
    });
  } catch (error) {
    console.error('[LaunchSale Controller] Create error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to create launch sale.',
      error: getSafeErrorMessage(error, 'LAUNCH_SALE_CREATE_ERROR'),
    });
  }
};

/**
 * PUT /api/launch-sales/:id
 * Protected admin route: updates an existing launch sale entry and reorders priorities
 */
export const updateLaunchSale = async (req, res) => {
  try {
    await connectDB();
    const { id } = req.params;
    const {
      productId,
      discountPercentage,
      startDateTime,
      endDateTime,
      status,
      displayPriority,
    } = req.body;

    const hasPriorityInput = Object.prototype.hasOwnProperty.call(req.body || {}, 'displayPriority');
    const parsedPriority = hasPriorityInput
      ? parsePositivePriority(displayPriority, { allowEmpty: true })
      : { valid: true, value: null };

    if (!parsedPriority.valid) {
      return res.status(400).json({
        success: false,
        message: parsedPriority.message,
      });
    }

    if (discountPercentage !== undefined) {
      const discountNum = Number(discountPercentage);
      if (isNaN(discountNum) || discountNum < 1 || discountNum > 99) {
        return res.status(400).json({
          success: false,
          message: 'Discount percentage must be between 1% and 99%.',
        });
      }
    }

    const mutationResult = await runSerializedPriorityMutation(() =>
      executeWithOptionalTransaction(async (session) => {
        const saleQuery = LaunchSale.findById(id);
        if (session) saleQuery.session(session);
        const sale = await saleQuery;
        if (!sale) {
          return { statusCode: 404, message: 'Launch sale record not found.' };
        }

        if (productId && String(productId) !== String(sale.productId)) {
          if (typeof productId !== 'string' || !mongoose.Types.ObjectId.isValid(productId)) {
            return { statusCode: 400, message: 'Invalid product ID format.' };
          }
          const prodQuery = Product.findById(productId);
          if (session) prodQuery.session(session);
          const product = await prodQuery;
          if (!product) {
            return { statusCode: 404, message: 'Selected product does not exist.' };
          }

          const now = new Date();
          const conflictQuery = LaunchSale.findOne({
            _id: { $ne: id },
            productId,
            status: { $ne: 'expired' },
            endDateTime: { $gt: now },
          });
          if (session) conflictQuery.session(session);
          const existingConflict = await conflictQuery;

          if (existingConflict) {
            return {
              statusCode: 400,
              message: `Product "${product.title}" is already assigned to an ongoing or scheduled Launch Sale campaign.`,
            };
          }
          sale.productId = productId;
        }

        if (discountPercentage !== undefined) {
          sale.discountPercentage = Number(discountPercentage);
        }

        const startDate = startDateTime ? new Date(startDateTime) : sale.startDateTime;
        const endDate = endDateTime ? new Date(endDateTime) : sale.endDateTime;

        if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
          return { statusCode: 400, message: 'Invalid start or end date format.' };
        }

        if (endDate <= startDate) {
          return {
            statusCode: 400,
            message: 'End date and time must be later than Start date and time.',
          };
        }

        sale.startDateTime = startDate;
        sale.endDateTime = endDate;

        if (status !== undefined) {
          sale.status = status;
        } else if (sale.status !== 'paused') {
          const now = new Date();
          if (now < startDate) {
            sale.status = 'scheduled';
          } else if (now > endDate) {
            sale.status = 'expired';
          } else {
            sale.status = 'active';
          }
        }

        await sale.save(session ? { session } : {});

        // Preserve current sequential position if priority was omitted/blank, otherwise move to parsedPriority.value
        let desiredPosition = parsedPriority.value;
        if (desiredPosition === null) {
          const allQuery = LaunchSale.find().select('_id displayPriority createdAt').sort({ displayPriority: 1, createdAt: -1 });
          if (session) allQuery.session(session);
          const currentOrdered = [...(await allQuery.lean())].sort(compareLaunchSalesByPriority);
          const idx = currentOrdered.findIndex((doc) => String(doc._id) === String(sale._id));
          desiredPosition = idx !== -1 ? idx + 1 : currentOrdered.length;
        }

        await reorderLaunchSaleCollection({
          targetId: sale._id,
          desiredPriority: desiredPosition,
          session,
        });

        const popQuery = LaunchSale.findById(id).populate('productId', LAUNCH_SALE_PRODUCT_FIELDS);
        if (session) popQuery.session(session);
        const updated = await popQuery.lean();
        return { statusCode: 200, data: updated };
      })
    );

    if (mutationResult.statusCode !== 200) {
      return res.status(mutationResult.statusCode).json({
        success: false,
        message: mutationResult.message,
      });
    }

    invalidateProductRelatedCaches();

    return res.status(200).json({
      success: true,
      message: 'Launch sale updated successfully.',
      data: mutationResult.data,
    });
  } catch (error) {
    console.error('[LaunchSale Controller] Update error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update launch sale.',
      error: getSafeErrorMessage(error, 'LAUNCH_SALE_UPDATE_ERROR'),
    });
  }
};

/**
 * PATCH /api/launch-sales/:id/status
 * Protected admin route: toggle pause / activate for a launch sale
 */
export const toggleLaunchSaleStatus = async (req, res) => {
  try {
    await connectDB();
    const { id } = req.params;
    const sale = await LaunchSale.findById(id);

    if (!sale) {
      return res.status(404).json({
        success: false,
        message: 'Launch sale record not found.',
      });
    }

    const now = new Date();

    if (sale.status === 'paused') {
      // Resume / Activate
      if (now < new Date(sale.startDateTime)) {
        sale.status = 'scheduled';
      } else if (now > new Date(sale.endDateTime)) {
        sale.status = 'expired';
      } else {
        sale.status = 'active';
      }
    } else {
      // Pause
      sale.status = 'paused';
    }

    await sale.save();
    const updated = await LaunchSale.findById(id).populate('productId', LAUNCH_SALE_PRODUCT_FIELDS).lean();
    invalidateProductRelatedCaches();

    return res.status(200).json({
      success: true,
      message: `Launch sale status updated to ${sale.status}.`,
      data: updated,
    });
  } catch (error) {
    console.error('[LaunchSale Controller] Toggle status error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to toggle launch sale status.',
      error: getSafeErrorMessage(error, 'LAUNCH_SALE_STATUS_ERROR'),
    });
  }
};

/**
 * DELETE /api/launch-sales/:id
 * Protected admin route: deletes a launch sale entry.
 * STRICT SAFETY RULE: NEVER deletes the underlying product from Catalog.
 */
export const deleteLaunchSale = async (req, res) => {
  try {
    await connectDB();
    const { id } = req.params;

    const mutationResult = await runSerializedPriorityMutation(() =>
      executeWithOptionalTransaction(async (session) => {
        const saleQuery = LaunchSale.findById(id);
        if (session) saleQuery.session(session);
        const sale = await saleQuery;

        if (!sale) {
          return { statusCode: 404, message: 'Launch sale entry not found.' };
        }

        // Delete only the LaunchSale record, never touching the Product collection
        await LaunchSale.findByIdAndDelete(id, session ? { session } : {});
        await reorderLaunchSaleCollection({ session });
        return { statusCode: 200 };
      })
    );

    if (mutationResult.statusCode !== 200) {
      return res.status(mutationResult.statusCode).json({
        success: false,
        message: mutationResult.message,
      });
    }

    invalidateProductRelatedCaches();

    return res.status(200).json({
      success: true,
      message: 'Launch sale entry removed successfully. Product preserved in catalog.',
      deletedId: id,
    });
  } catch (error) {
    console.error('[LaunchSale Controller] Delete error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete launch sale entry.',
      error: getSafeErrorMessage(error, 'LAUNCH_SALE_DELETE_ERROR'),
    });
  }
};
