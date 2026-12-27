import fs from 'fs';
import path from 'path';
import os from 'os';
import Media from '../models/media.model.js';
import Product from '../models/product.model.js';
import Coupon from '../models/coupon.model.js';
import SiteContent from '../models/content.model.js';
import {
  isCloudinaryConfigured,
  uploadBufferToCloudinary,
  deleteFromCloudinary,
  createCloudinarySignedUploadParams,
  verifyCloudinaryResponseSignature,
  getLiveCloudinaryMediaLimits,
} from '../config/cloudinary.js';
import {
  isValidGifSignature,
  isValidMp4Signature,
  inspectUnifiedMediaBuffer,
  verifyRemoteGifResource,
  verifyRemoteMediaResource,
  resolveUploadLimits,
  MAX_IMAGE_OR_GIF_BYTES,
  MAX_MP4_BYTES,
} from '../utils/gifValidation.js';
import {
  PROMO_IMAGE_FOLDER,
  isValidPromoPublicId,
  inspectPromoImageBuffer,
} from '../utils/promoImageValidation.js';
import {
  getSafeErrorMessage,
  inspectDefaultImageBuffer,
  logSecurityEvent,
} from '../utils/securityUtils.js';

export const HERO_IMAGE_MAX_BYTES = 10 * 1024 * 1024; // 10 MB (10,485,760 bytes) exclusively for Hero Section images

const verifyRemoteUrlResponse = async (req, res, { allowMp4 = false } = {}) => {
  try {
    const rawUrl = req.body?.url;
    const section = String(req.body?.section || '').trim().toLowerCase();
    const allowImages = Boolean(allowMp4 && req.body?.allowImages);
    if (rawUrl === undefined || rawUrl === null || String(rawUrl).trim() === '') {
      return res.status(200).json({
        success: true,
        valid: true,
        url: '',
        mediaType: '',
      });
    }

    const result = allowMp4
      ? section === 'image'
        ? await verifyRemoteMediaResource(rawUrl, {
            allowImages: true,
            allowGif: false,
            allowMp4: false,
            allowMov: false,
          })
        : section === 'media'
        ? await verifyRemoteMediaResource(rawUrl, {
            allowImages: false,
            allowGif: true,
            allowMp4: true,
            allowMov: true,
          })
        : await verifyRemoteMediaResource(rawUrl, { allowMp4: true, allowImages, allowGif: true, allowMov: allowImages })
      : await verifyRemoteGifResource(rawUrl);

    if (!result.valid) {
      return res.status(400).json({
        success: false,
        valid: false,
        message: result.message || (allowMp4 ? 'Invalid Product Media URL.' : 'Invalid GIF URL.'),
      });
    }

    return res.status(200).json({
      success: true,
      valid: true,
      url: result.url,
      format: result.format || 'gif',
      mediaType: result.mediaType || result.format || 'gif',
      source: result.source || 'verified',
    });
  } catch (error) {
    console.error('[Upload Controller] Media URL verification error:', error);
    return res.status(500).json({
      success: false,
      valid: false,
      message: 'Failed to verify media URL.',
    });
  }
};

/**
 * POST /api/upload/verify-gif-url
 * Admin only: safely validates a remote/Cloudinary GIF URL without exposing credentials or SSRF vectors
 */
export const handleVerifyGifUrl = async (req, res) =>
  verifyRemoteUrlResponse(req, res, { allowMp4: false });

/**
 * POST /api/upload/verify-media-url
 * Admin only: safely validates a remote/Cloudinary GIF or MP4 URL without exposing credentials or SSRF vectors
 */
export const handleVerifyMediaUrl = async (req, res) =>
  verifyRemoteUrlResponse(req, res, { allowMp4: true });

const persistMediaBuffer = async (file, req, options = {}) => {
  const originalName = file.originalname || 'media.jpg';
  const rawExt = path.extname(originalName).toLowerCase();
  const ext = options.ext || rawExt || '.jpg';
  const detectedMediaType = options.detectedMediaType || '';
  const needsHeicConversion = Boolean(options.needsHeicConversion);
  const needsMovConversion = Boolean(options.needsMovConversion);
  const detectedCategory =
    options.mediaCategory ||
    (detectedMediaType === 'mp4' ? 'mp4' : detectedMediaType === 'gif' ? 'gif' : 'image');

  const finalExt = needsHeicConversion ? '.jpg' : needsMovConversion ? '.mp4' : ext;
  const cleanBase = path
    .basename(originalName, rawExt || ext)
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 32);
  const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e4)}`;
  const filename = `${cleanBase}-${uniqueSuffix}${finalExt}`;

  let savedUrl = '';
  let savedFullUrl = '';
  let publicId = null;
  let storageType = 'cloudinary';
  let resolvedFormat = needsHeicConversion
    ? 'jpg'
    : needsMovConversion
    ? 'mp4'
    : detectedMediaType || options.format || finalExt.replace('.', '');
  let resolvedResourceType =
    detectedMediaType === 'mp4' || needsMovConversion ? 'video' : 'image';
  let resolvedPages = null;

  if (isCloudinaryConfigured()) {
    const cloudinaryOptions = {
      folder: 'veyncore_uploads',
      publicId: `${cleanBase}-${uniqueSuffix}`,
      resourceType: resolvedResourceType,
    };

    if (needsHeicConversion) {
      // Convert HEIC/HEIF to EXIF-oriented JPG cleanly without distorting orientation
      cloudinaryOptions.format = 'jpg';
      cloudinaryOptions.angle = 'exif';
      cloudinaryOptions.quality = 'auto:good';
    } else if (needsMovConversion || detectedMediaType === 'mp4') {
      // Transcode QuickTime MOV (and MP4) cleanly to universal MP4
      cloudinaryOptions.format = 'mp4';
    } else if (detectedMediaType === 'gif') {
      cloudinaryOptions.format = 'gif';
    }

    let cloudinaryResult;
    try {
      cloudinaryResult = await uploadBufferToCloudinary(file.buffer, cloudinaryOptions);
    } catch (cloudErr) {
      const rawErrMsg = String(cloudErr?.message || '');
      if (/file size too large/i.test(rawErrMsg) && /10485760/.test(rawErrMsg)) {
        const sizeMb = (Number(file.size || 0) / (1024 * 1024)).toFixed(1);
        throw new Error(
          `${originalName}: ${sizeMb} MB exceeds the Cloudinary account's 10 MB image/GIF plan limit. Choose a GIF up to 10 MB or upgrade your Cloudinary plan to allow up to 15 MB.`
        );
      }
      throw cloudErr;
    }

    savedUrl = cloudinaryResult.secure_url;
    savedFullUrl = cloudinaryResult.secure_url;
    publicId = cloudinaryResult.public_id;
    resolvedFormat = cloudinaryResult.format || resolvedFormat;
    resolvedResourceType = cloudinaryResult.resource_type || resolvedResourceType;
    resolvedPages = cloudinaryResult.pages ?? null;
    storageType = 'cloudinary';
  } else {
    if (needsHeicConversion) {
      throw new Error(
        `${originalName}: Server-side HEIC/HEIF conversion requires Cloudinary storage configuration.`
      );
    }
    if (needsMovConversion) {
      throw new Error(
        `${originalName}: Server-side MOV-to-MP4 conversion requires Cloudinary storage configuration.`
      );
    }

    const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
    const targetDir = isServerless
      ? path.join(os.tmpdir(), 'uploads')
      : path.resolve(process.cwd(), 'uploads');

    try {
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }
      fs.writeFileSync(path.join(targetDir, filename), file.buffer);
    } catch (writeErr) {
      console.warn('[Upload Controller] Local fallback write warning:', writeErr.message);
    }

    const baseUrl = process.env.API_URL || `${req.protocol}://${req.get('host')}`;
    savedUrl = `/uploads/${filename}`;
    savedFullUrl = `${baseUrl}/uploads/${filename}`;
    storageType = isServerless ? 'tmp' : 'local';

    if (!isServerless) {
      try {
        const frontendPublicUploads = path.resolve(process.cwd(), '../frontend/public/uploads');
        const frontendPublic = path.resolve(process.cwd(), '../frontend/public');
        if (fs.existsSync(frontendPublic)) {
          if (!fs.existsSync(frontendPublicUploads)) {
            fs.mkdirSync(frontendPublicUploads, { recursive: true });
          }
          fs.writeFileSync(path.join(frontendPublicUploads, filename), file.buffer);
        }
      } catch {
        // Non-fatal
      }
    }
  }

  const storedMime = needsHeicConversion
    ? 'image/jpeg'
    : needsMovConversion || detectedMediaType === 'mp4'
    ? 'video/mp4'
    : detectedMediaType === 'gif'
    ? 'image/gif'
    : options.storedMime || file.mimetype || 'image/jpeg';

  let mediaRecord = null;
  try {
    mediaRecord = await Media.findOne(
      publicId ? { $or: [{ publicId }, { url: savedUrl }] } : { url: savedUrl }
    );
    if (!mediaRecord) {
      mediaRecord = await Media.create({
        filename,
        url: savedUrl,
        fullUrl: savedFullUrl,
        publicId,
        size: file.size,
        mimetype: storedMime,
        resourceType: resolvedResourceType,
        format: resolvedFormat,
        storage: storageType,
      });
    }
  } catch (dbErr) {
    console.warn('[Upload Controller] MongoDB Media recording warning:', dbErr.message);
  }

  return {
    id: mediaRecord?._id || null,
    originalName,
    filename,
    url: savedUrl,
    fullUrl: savedFullUrl,
    publicId,
    size: file.size,
    mimetype: storedMime,
    format: resolvedFormat,
    resourceType: resolvedResourceType,
    mediaCategory: detectedCategory,
    mediaType:
      detectedMediaType ||
      (resolvedFormat === 'mp4' ? 'mp4' : resolvedFormat === 'gif' ? 'gif' : ''),
    convertedFrom: needsHeicConversion ? options.sourceFormat || 'heic' : needsMovConversion ? 'mov' : undefined,
    pages: resolvedPages,
    storage: storageType,
  };
};

/**
 * POST /api/upload
 * Handles single image/media file upload:
 * - Supports gifOnly, productMediaOnly, and unified=true modes
 * - Persistent Cloudinary cloud upload if configured (Production Vercel)
 * - Safe /tmp fallback on serverless or uploads folder in local dev if Cloudinary is not yet set
 * - Stores file record in MongoDB Media collection
 */
export const handleSingleUpload = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No file was uploaded. Please attach a file.',
      });
    }

    const gifOnly = String(req.query?.gifOnly || '').toLowerCase() === 'true';
    const productMediaOnly = String(req.query?.productMediaOnly || '').toLowerCase() === 'true';
    const unified = String(req.query?.unified || '').toLowerCase() === 'true';
    const originalName = req.file.originalname || 'image.jpg';
    const ext = path.extname(originalName).toLowerCase() || '.jpg';
    const mime = String(req.file.mimetype || '').toLowerCase();

    let detectedMediaType = '';
    let mediaCategory = 'image';
    let storedMimeOverride = '';
    let resolvedExt = ext;
    let resolvedFormatHint = ext.replace('.', '');
    let sourceFormat = '';
    let needsHeicConversion = false;
    let needsMovConversion = false;

    if (unified) {
      const limitProfile = String(req.query?.limitProfile || req.body?.limitProfile || 'color').toLowerCase();
      const rawSectionCat = String(req.query?.sectionCategory || req.body?.sectionCategory || '').trim().toLowerCase();
      const allowedCategories =
        rawSectionCat === 'media'
          ? ['gif', 'mp4']
          : ['image', 'gif', 'mp4', 'video'].includes(rawSectionCat)
          ? [rawSectionCat === 'video' ? 'mp4' : rawSectionCat]
          : null;
      const liveLimits = await getLiveCloudinaryMediaLimits();
      const check = inspectUnifiedMediaBuffer(req.file, { limitProfile, allowedCategories, liveLimits });
      if (!check.valid) {
        return res.status(400).json({
          success: false,
          message: check.message,
        });
      }
      mediaCategory = check.mediaCategory;
      detectedMediaType = check.mediaType;
      storedMimeOverride = check.storedMime;
      resolvedExt = check.ext;
      resolvedFormatHint = check.format;
      sourceFormat = check.sourceFormat || '';
      needsHeicConversion = Boolean(check.needsHeicConversion);
      needsMovConversion = Boolean(check.needsMovConversion);
    } else if (gifOnly) {
      if (ext !== '.gif' || (mime && mime !== 'image/gif') || !isValidGifSignature(req.file.buffer)) {
        return res.status(400).json({
          success: false,
          message:
            'Invalid file format. Please upload a valid animated GIF file (.gif). Static images cannot be used in the Product GIF field.',
        });
      }
      if (req.file.size > MAX_IMAGE_OR_GIF_BYTES) {
        const mb = (req.file.size / (1024 * 1024)).toFixed(2).replace(/\.?0+$/, '');
        return res.status(400).json({
          success: false,
          message: `${req.file.originalname || 'GIF'} (${mb} MB): GIF size exceeds the 10 MB upload limit. Please choose a smaller GIF.`,
        });
      }
      detectedMediaType = 'gif';
      mediaCategory = 'gif';
    } else if (productMediaOnly) {
      const isGifFile = ext === '.gif' && (!mime || mime === 'image/gif') && isValidGifSignature(req.file.buffer);
      const isMp4File =
        ext === '.mp4' &&
        (!mime || mime === 'video/mp4' || mime === 'application/mp4') &&
        isValidMp4Signature(req.file.buffer);

      if (!isGifFile && !isMp4File) {
        return res.status(400).json({
          success: false,
          message:
            'Invalid file format. Please upload a valid animated GIF (.gif) or MP4 video (.mp4). Static images and WebM/other video formats are not accepted.',
        });
      }
      if (isGifFile && req.file.size > MAX_IMAGE_OR_GIF_BYTES) {
        const mb = (req.file.size / (1024 * 1024)).toFixed(2).replace(/\.?0+$/, '');
        return res.status(400).json({
          success: false,
          message: `${req.file.originalname || 'GIF'} (${mb} MB): GIF size exceeds the 10 MB upload limit. Please choose a smaller GIF.`,
        });
      }
      if (isMp4File && req.file.size > MAX_MP4_BYTES) {
        const mb = (req.file.size / (1024 * 1024)).toFixed(2).replace(/\.?0+$/, '');
        return res.status(400).json({
          success: false,
          message: `${req.file.originalname || 'Video'} (${mb} MB): Video size exceeds the 15 MB upload limit. Please choose a smaller video.`,
        });
      }
      detectedMediaType = isMp4File ? 'mp4' : 'gif';
      mediaCategory = detectedMediaType;
    } else {
      // Strict magic-byte + SVG active-content inspection for default single-image uploads
      const imgCheck = inspectDefaultImageBuffer(req.file);
      if (!imgCheck.valid) {
        if (imgCheck.suspicious) {
          logSecurityEvent('warn', 'SUSPICIOUS_UPLOAD_REJECTED', req, {
            adminId: String(req.user?._id || ''),
            filename: originalName,
            mime,
          });
        }
        return res.status(400).json({
          success: false,
          message: imgCheck.message || 'Invalid or unsafe image file.',
        });
      }
      if (imgCheck.detectedType === 'gif') {
        detectedMediaType = 'gif';
        mediaCategory = 'gif';
      }
    }

    let data;
    try {
      data = await persistMediaBuffer(req.file, req, {
        ext: resolvedExt,
        detectedMediaType,
        mediaCategory,
        storedMime: storedMimeOverride,
        format: resolvedFormatHint,
        sourceFormat,
        needsHeicConversion,
        needsMovConversion,
      });
    } catch (cloudErr) {
      console.error('[Upload Controller] Media upload failed:', cloudErr.message);
      return res.status(500).json({
        success: false,
        message: 'Failed to upload media to cloud storage.',
        error: getSafeErrorMessage(cloudErr, 'CLOUD_UPLOAD_ERROR'),
      });
    }

    return res.status(200).json({
      success: true,
      message: isCloudinaryConfigured()
        ? `${detectedMediaType === 'mp4' ? 'MP4 video' : detectedMediaType === 'gif' ? 'GIF' : 'Media'} uploaded successfully to Cloudinary.`
        : `${detectedMediaType === 'mp4' ? 'MP4 video' : detectedMediaType === 'gif' ? 'GIF' : 'Media'} uploaded successfully.`,
      data,
    });
  } catch (error) {
    console.error('[Upload Controller] Upload error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to process file upload.',
      error: getSafeErrorMessage(error, 'UPLOAD_ERROR'),
    });
  }
};

/**
 * POST /api/upload/unified
 * Unified batch upload & automatic media classification for Product Media (JPG, JPEG, PNG, WEBP, GIF, MP4)
 */
export const handleUnifiedMultiUpload = async (req, res) => {
  try {
    const files = Array.isArray(req.files) ? req.files : [];
    if (files.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No files were attached for upload.',
      });
    }

    const uploaded = [];
    const failed = [];
    const classifiedImages = [];
    const classifiedGifAndMp4 = [];
    let gifCount = 0;
    let mp4Count = 0;
    const limitProfile = String(req.query?.limitProfile || req.body?.limitProfile || 'color').toLowerCase();
    const rawSectionCat = String(req.query?.sectionCategory || req.body?.sectionCategory || '').trim().toLowerCase();
    const allowedCategories =
      rawSectionCat === 'media'
        ? ['gif', 'mp4']
        : ['image', 'gif', 'mp4', 'video'].includes(rawSectionCat)
        ? [rawSectionCat === 'video' ? 'mp4' : rawSectionCat]
        : null;
    const liveLimits = await getLiveCloudinaryMediaLimits();

    for (const file of files) {
      const check = inspectUnifiedMediaBuffer(file, { limitProfile, allowedCategories, liveLimits });
      if (!check.valid) {
        failed.push({
          filename: file.originalname || 'unknown',
          message: check.message,
        });
        continue;
      }

      try {
        const stored = await persistMediaBuffer(file, req, {
          ext: check.ext,
          detectedMediaType: check.mediaType,
          mediaCategory: check.mediaCategory,
          storedMime: check.storedMime,
          format: check.format,
          sourceFormat: check.sourceFormat,
          needsHeicConversion: check.needsHeicConversion,
          needsMovConversion: check.needsMovConversion,
        });
        uploaded.push(stored);

        if (check.mediaCategory === 'image') {
          classifiedImages.push(stored.url);
        } else if (check.mediaCategory === 'gif') {
          gifCount += 1;
          classifiedGifAndMp4.push({ url: stored.url, mediaType: 'gif' });
        } else if (check.mediaCategory === 'mp4') {
          mp4Count += 1;
          classifiedGifAndMp4.push({ url: stored.url, mediaType: 'mp4' });
        }
      } catch (err) {
        failed.push({
          filename: file.originalname || 'file',
          message: err.message || 'Storage upload failed.',
        });
      }
    }

    if (uploaded.length === 0) {
      return res.status(400).json({
        success: false,
        partialFailure: false,
        message: failed[0]?.message || 'All selected files failed validation or upload.',
        uploaded: [],
        failed,
        counts: { total: 0, images: 0, gif: 0, mp4: 0 },
      });
    }

    const primaryMedia = classifiedGifAndMp4[0] || null;
    const extraMedia = classifiedGifAndMp4.slice(1);
    const partialFailure = failed.length > 0;

    return res.status(200).json({
      success: !partialFailure,
      partialFailure,
      message: partialFailure
        ? `${uploaded.length} file(s) uploaded cleanly, ${failed.length} file(s) failed.`
        : `${uploaded.length} file(s) uploaded and classified successfully.`,
      uploaded,
      failed,
      counts: {
        total: uploaded.length,
        images: classifiedImages.length,
        gif: gifCount,
        mp4: mp4Count,
      },
      classified: {
        images: classifiedImages,
        thumbnail: classifiedImages[0] || '',
        productGif: primaryMedia ? primaryMedia.url : '',
        productMediaType: primaryMedia ? primaryMedia.mediaType : '',
        productMedia: extraMedia,
      },
    });
  } catch (error) {
    console.error('[Upload Controller] Unified batch upload error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to process unified media upload.',
      error: getSafeErrorMessage(error, 'UNIFIED_UPLOAD_ERROR'),
    });
  }
};

/**
 * POST /api/upload/cloudinary-signature
 * Admin only: issues short-lived signed parameters for direct browser-to-Cloudinary upload
 * (essential for large >4MB iPhone MOV/MP4 videos and HEIC/JPEG photos on serverless hosts).
 */
export const handleCloudinarySignature = async (req, res) => {
  try {
    if (!isCloudinaryConfigured()) {
      return res.status(200).json({
        success: true,
        directUploadSupported: false,
      });
    }

    const originalName = String(req.body?.originalName || 'media').trim();
    const rawCategory = String(req.body?.mediaCategory || 'image').toLowerCase();
    const uploadContext = String(req.body?.uploadContext || '').trim().toLowerCase();
    const isHeroContext = uploadContext === 'hero';
    const sourceFormat = String(req.body?.sourceFormat || '').toLowerCase();
    const limitProfile = String(req.body?.limitProfile || 'color').toLowerCase();
    const rawSectionCat = String(req.body?.sectionCategory || '').trim().toLowerCase();
    const size = Number(req.body?.size || 0);

    if (isHeroContext) {
      if (!['image', 'gif'].includes(rawCategory)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid file type for Hero Section image. Only image formats (JPG, PNG, WEBP, GIF, SVG, AVIF) are permitted.',
        });
      }
    } else if (!['image', 'gif', 'mp4'].includes(rawCategory)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid media category for signed upload.',
      });
    }

    if (
      (rawSectionCat === 'image' && rawCategory !== 'image') ||
      (rawSectionCat === 'media' && rawCategory === 'image')
    ) {
      return res.status(400).json({
        success: false,
        message: `${originalName}: This media type is not permitted in the selected upload section.`,
      });
    }

    if (!Number.isFinite(size) || size <= 0) {
      return res.status(400).json({
        success: false,
        message: `${originalName}: Invalid file size.`,
      });
    }

    const liveLimits = await getLiveCloudinaryMediaLimits();
    if (isHeroContext) {
      const heroMaxBytes = Math.min(
        HERO_IMAGE_MAX_BYTES,
        Number(liveLimits?.imageMaxBytes) > 0 ? Number(liveLimits.imageMaxBytes) : HERO_IMAGE_MAX_BYTES
      );
      if (size > heroMaxBytes) {
        return res.status(413).json({
          success: false,
          code: 'FILE_TOO_LARGE',
          message: 'Image size must not exceed 10 MB.',
        });
      }
    } else {
      const limits = resolveUploadLimits(limitProfile, liveLimits);
      const maxBytes =
        rawCategory === 'mp4'
          ? limits.maxVideoBytes
          : rawCategory === 'gif'
          ? limits.maxGifBytes
          : limits.maxImageBytes;
      if (size > maxBytes) {
        const sizeMb = (size / (1024 * 1024)).toFixed(2).replace(/\.?0+$/, '');
        const limitLabel =
          rawCategory === 'mp4'
            ? limits.videoLimitLabel
            : rawCategory === 'gif'
            ? limits.gifLimitLabel
            : limits.imageLimitLabel;
        return res.status(400).json({
          success: false,
          message: `${originalName} (${sizeMb} MB): Exceeds the ${limitLabel} Cloudinary account limit.`,
        });
      }
    }

    const rawExt = path.extname(originalName).toLowerCase();
    const cleanBase = path
      .basename(originalName, rawExt || undefined)
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 32) || 'media';
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e4)}`;

    const isHeic = sourceFormat === 'heic' || sourceFormat === 'heif';
    const isGif = rawCategory === 'gif';
    const isVideo = rawCategory === 'mp4';

    const signed = createCloudinarySignedUploadParams({
      folder: 'veyncore_uploads',
      publicId: `${cleanBase}-${uniqueSuffix}`,
      resourceType: isVideo ? 'video' : 'image',
      ...(isHeic
        ? { format: 'jpg', angle: 'exif', quality: 'auto:good' }
        : isGif
        ? { format: 'gif' }
        : isVideo
        ? { format: 'mp4' }
        : {}),
    });

    if (!signed) {
      return res.status(200).json({
        success: true,
        directUploadSupported: false,
      });
    }

    return res.status(200).json({
      success: true,
      directUploadSupported: true,
      mediaCategory: rawCategory,
      convertedFrom: isHeic ? sourceFormat : sourceFormat === 'mov' ? 'mov' : undefined,
      ...signed,
    });
  } catch (error) {
    console.error('[Upload Controller] Signature generation error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to prepare direct media upload.',
    });
  }
};

/**
 * GET /api/upload/limits
 * Admin only: returns live Cloudinary account upload limits (image/GIF/video caps) without exposing credentials.
 */
export const handleGetUploadLimits = async (req, res) => {
  try {
    const forceRefresh = String(req.query?.refresh || '').toLowerCase() === 'true';
    const live = await getLiveCloudinaryMediaLimits({ forceRefresh });
    return res.status(200).json({
      success: true,
      source: live.source,
      plan: live.plan,
      limits: {
        imageMaxBytes: live.imageMaxBytes,
        gifMaxBytes: live.gifMaxBytes,
        videoMaxBytes: live.videoMaxBytes,
        imageMaxPx: live.imageMaxPx,
        assetMaxTotalPx: live.assetMaxTotalPx,
        standardUploadMaxBytes: live.standardUploadMaxBytes,
      },
    });
  } catch {
    return res.status(200).json({
      success: true,
      source: 'fallback',
      plan: 'Fallback',
      limits: {
        imageMaxBytes: 10 * 1024 * 1024,
        gifMaxBytes: 10 * 1024 * 1024,
        videoMaxBytes: 100 * 1024 * 1024,
        imageMaxPx: 25000000,
        assetMaxTotalPx: 50000000,
        standardUploadMaxBytes: 100 * 1024 * 1024,
      },
    });
  }
};

/**
 * POST /api/upload/register-cloudinary
 * Admin only: verifies Cloudinary's cryptographic response signature and records the asset in Media.
 */
export const handleRegisterCloudinaryUpload = async (req, res) => {
  try {
    const publicId = String(req.body?.public_id || '').trim();
    const version = String(req.body?.version ?? '').trim();
    const signature = String(req.body?.signature || '').trim();
    const secureUrl = String(req.body?.secure_url || '').trim();
    const originalName = String(req.body?.originalName || path.basename(secureUrl || 'media')).trim();
    const mediaCategory = ['image', 'gif', 'mp4'].includes(req.body?.mediaCategory)
      ? req.body.mediaCategory
      : 'image';

    if (!verifyCloudinaryResponseSignature({ publicId, version, signature })) {
      return res.status(400).json({
        success: false,
        message: 'Invalid Cloudinary upload signature.',
      });
    }

    if (
      !secureUrl ||
      !secureUrl.startsWith(`https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/`)
    ) {
      return res.status(400).json({
        success: false,
        message: 'Invalid Cloudinary asset URL.',
      });
    }

    const format = String(req.body?.format || (mediaCategory === 'mp4' ? 'mp4' : mediaCategory === 'gif' ? 'gif' : 'jpg')).toLowerCase();
    const resourceType = req.body?.resource_type === 'video' ? 'video' : 'image';
    const bytes = Number(req.body?.bytes || 0);
    const pages = req.body?.pages ?? null;
    const limitProfile = String(req.body?.limitProfile || 'live').toLowerCase();
    const uploadContext = String(req.body?.uploadContext || '').trim().toLowerCase();
    const isHeroContext = uploadContext === 'hero';
    const rawSectionCat = String(req.body?.sectionCategory || '').trim().toLowerCase();

    if (isHeroContext && (!['image', 'gif'].includes(mediaCategory) || resourceType !== 'image')) {
      await deleteFromCloudinary(publicId, resourceType).catch(() => {});
      return res.status(400).json({
        success: false,
        message: `${originalName}: Invalid Hero Section image asset.`,
      });
    }

    if (
      (rawSectionCat === 'image' && mediaCategory !== 'image') ||
      (rawSectionCat === 'media' && mediaCategory === 'image') ||
      (mediaCategory === 'gif' && (format !== 'gif' || resourceType !== 'image')) ||
      (mediaCategory === 'mp4' && resourceType !== 'video')
    ) {
      await deleteFromCloudinary(publicId, resourceType).catch(() => {});
      return res.status(400).json({
        success: false,
        message: `${originalName}: Uploaded asset format (${format || resourceType}) does not match expected ${mediaCategory.toUpperCase()} media type.`,
      });
    }

    const liveLimits = await getLiveCloudinaryMediaLimits();
    if (isHeroContext) {
      const heroMaxBytes = Math.min(
        HERO_IMAGE_MAX_BYTES,
        Number(liveLimits?.imageMaxBytes) > 0 ? Number(liveLimits.imageMaxBytes) : HERO_IMAGE_MAX_BYTES
      );
      if (bytes > heroMaxBytes) {
        await deleteFromCloudinary(publicId, resourceType).catch(() => {});
        return res.status(413).json({
          success: false,
          code: 'FILE_TOO_LARGE',
          message: 'Image size must not exceed 10 MB.',
        });
      }
    } else {
      const limits = resolveUploadLimits(limitProfile, liveLimits);
      const maxAllowedBytes =
        mediaCategory === 'mp4'
          ? limits.maxVideoBytes
          : mediaCategory === 'gif'
          ? limits.maxGifBytes
          : limits.maxImageBytes;

      if (bytes > maxAllowedBytes) {
        await deleteFromCloudinary(publicId, resourceType).catch(() => {});
        const sizeMb = (bytes / (1024 * 1024)).toFixed(2).replace(/\.?0+$/, '');
        const limitLabel =
          mediaCategory === 'mp4'
            ? limits.videoLimitLabel
            : mediaCategory === 'gif'
            ? limits.gifLimitLabel
            : limits.imageLimitLabel;
        return res.status(400).json({
          success: false,
          message: `${originalName} (${sizeMb} MB): Exceeds the verified ${limitLabel} Cloudinary upload limit.`,
        });
      }
    }

    const filename = path.basename(secureUrl.split('?')[0]) || `${path.basename(publicId)}.${format}`;
    const storedMime =
      resourceType === 'video' || format === 'mp4'
        ? 'video/mp4'
        : format === 'gif'
        ? 'image/gif'
        : `image/${format === 'jpg' ? 'jpeg' : format}`;

    let mediaRecord = null;
    let duplicatePrevented = false;
    try {
      mediaRecord = await Media.findOne({ $or: [{ publicId }, { url: secureUrl }] });
      if (mediaRecord) {
        duplicatePrevented = true;
      } else {
        mediaRecord = await Media.create({
          filename,
          url: secureUrl,
          fullUrl: secureUrl,
          publicId,
          size: bytes,
          mimetype: storedMime,
          resourceType,
          format,
          storage: 'cloudinary',
        });
      }
    } catch (dbErr) {
      console.warn('[Upload Controller] MongoDB Media recording warning:', dbErr.message);
    }

    return res.status(200).json({
      success: true,
      duplicatePrevented,
      data: {
        id: mediaRecord?._id || null,
        originalName,
        filename,
        url: secureUrl,
        fullUrl: secureUrl,
        publicId,
        size: bytes,
        mimetype: storedMime,
        format,
        resourceType,
        mediaCategory,
        mediaType: format === 'mp4' ? 'mp4' : format === 'gif' ? 'gif' : '',
        pages,
        storage: 'cloudinary',
      },
    });
  } catch (error) {
    console.error('[Upload Controller] Register Cloudinary asset error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to register uploaded Cloudinary asset.',
    });
  }
};

/**
 * POST /api/upload/cleanup-orphans
 * Safely deletes uploaded session assets only when not referenced by any saved product.
 */
export const handleCleanupOrphanedUploads = async (req, res) => {
  try {
    const rawUrls = Array.isArray(req.body?.urls) ? req.body.urls : [];
    const cleaned = [...new Set(rawUrls.map((u) => (typeof u === 'string' ? u.trim() : '')).filter(Boolean))];
    let removedCount = 0;

    for (const targetUrl of cleaned) {
      const refCount = await Product.countDocuments({
        $or: [
          { images: targetUrl },
          { thumbnail: targetUrl },
          { productGif: targetUrl },
          { 'productMedia.url': targetUrl },
          { 'colorVariants.images': targetUrl },
          { 'colorVariants.media.url': targetUrl },
        ],
      });
      const couponRefCount = refCount > 0
        ? 0
        : await Coupon.countDocuments({ 'customOfferDesign.promoImage': targetUrl });
      const contentRefCount = (refCount > 0 || couponRefCount > 0)
        ? 0
        : await SiteContent.countDocuments({
            $or: [
              { 'heroSlides.image': targetUrl },
              { 'heroSlides.desktopImage': targetUrl },
              { 'heroSlides.mobileImage': targetUrl },
              { 'subcategories.image': targetUrl },
              { 'swipeCategories.image': targetUrl },
              { 'bottomBanner.imageDesktop': targetUrl },
              { 'bottomBanner.imageMobile': targetUrl },
              { 'bottomBanner.galleryImages.image': targetUrl },
              { 'bottomBannerObjects.imageDesktop': targetUrl },
              { 'bottomBannerObjects.imageMobile': targetUrl },
              { 'bottomBannerObjects.galleryImages.image': targetUrl },
              { 'promotionalBanners.desktopImage': targetUrl },
              { 'promotionalBanners.mobileImage': targetUrl },
            ],
          });
      if (refCount > 0 || couponRefCount > 0 || contentRefCount > 0) continue;

      const media = await Media.findOne({ $or: [{ url: targetUrl }, { fullUrl: targetUrl }] });
      if (media) {
        if (media.publicId) {
          await deleteFromCloudinary(media.publicId, media.resourceType || 'image').catch(() => {});
        }
        await Media.deleteOne({ _id: media._id }).catch(() => {});
        const safeName = path.basename(media.filename || '');
        if (safeName) {
          for (const dir of [
            path.resolve(process.cwd(), 'uploads'),
            path.join(os.tmpdir(), 'uploads'),
            path.resolve(process.cwd(), '../frontend/public/uploads'),
          ]) {
            const fp = path.join(dir, safeName);
            if (fs.existsSync(fp)) fs.unlinkSync(fp);
          }
        }
        removedCount += 1;
      }
    }

    return res.status(200).json({
      success: true,
      removedCount,
    });
  } catch (error) {
    console.error('[Upload Controller] Orphan cleanup warning:', error.message);
    return res.status(200).json({
      success: true,
      removedCount: 0,
    });
  }
};

/**
 * GET /api/upload
 * List all uploaded media files in media library
 * Prioritizes MongoDB Media collection, with safe fallback to local files
 */
export const getUploadedFiles = async (req, res) => {
  try {
    const baseUrl = process.env.API_URL || `${req.protocol}://${req.get('host')}`;

    // 1. Fetch from MongoDB Media collection
    try {
      const mediaDocs = await Media.find().sort({ createdAt: -1 }).lean();
      if (mediaDocs && mediaDocs.length > 0) {
        const data = mediaDocs.map((item) => ({
          id: item._id,
          filename: item.filename,
          url: item.url,
          fullUrl: item.fullUrl.startsWith('http') ? item.fullUrl : `${baseUrl}${item.url}`,
          publicId: item.publicId,
          size: item.size,
          createdAt: item.createdAt,
        }));

        return res.status(200).json({
          success: true,
          count: data.length,
          data,
        });
      }
    } catch (dbErr) {
      console.warn('[Upload Controller] DB fetch failed, falling back to disk:', dbErr.message);
    }

    // 2. Fallback: local uploads folder if available
    const uploadDir = path.resolve(process.cwd(), 'uploads');
    if (!fs.existsSync(uploadDir)) {
      return res.status(200).json({ success: true, count: 0, data: [] });
    }

    const files = fs.readdirSync(uploadDir);
    const fileList = files
      .filter((file) => !file.startsWith('.') && /\.(jpg|jpeg|png|webp|gif|svg|avif|mp4)$/i.test(file))
      .map((file) => {
        try {
          const filePath = path.join(uploadDir, file);
          const stats = fs.statSync(filePath);
          return {
            filename: file,
            url: `/uploads/${file}`,
            fullUrl: `${baseUrl}/uploads/${file}`,
            size: stats.size,
            createdAt: stats.birthtime || stats.mtime,
          };
        } catch (e) {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    return res.status(200).json({
      success: true,
      count: fileList.length,
      data: fileList,
    });
  } catch (error) {
    console.error('[Upload Controller] List error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve media library.',
      error: getSafeErrorMessage(error, 'MEDIA_LIST_ERROR'),
    });
  }
};

/**
 * DELETE /api/upload/:filename
 * Remove uploaded file by filename, publicId, or MongoDB ID
 */
export const deleteUploadedFile = async (req, res) => {
  try {
    const { filename } = req.params;
    if (!filename) {
      return res.status(400).json({ success: false, message: 'Filename is required.' });
    }

    // 1. Look up in MongoDB
    let media = null;
    try {
      media = await Media.findOne({
        $or: [
          { filename },
          { publicId: filename },
          ...(filename.match(/^[0-9a-fA-F]{24}$/) ? [{ _id: filename }] : []),
        ],
      });
    } catch (findErr) {
      // Continue to local cleanup
    }

    // 2. If it has a Cloudinary publicId, delete from Cloudinary
    if (media?.publicId) {
      try {
        await deleteFromCloudinary(media.publicId, media.resourceType || 'image');
      } catch (cloudDelErr) {
        console.warn('[Upload Controller] Cloudinary delete warning:', cloudDelErr.message);
      }
    }

    // 3. Delete from MongoDB
    if (media) {
      try {
        await Media.deleteOne({ _id: media._id });
      } catch (dbDelErr) {
        console.warn('[Upload Controller] MongoDB delete warning:', dbDelErr.message);
      }
    }

    // 4. Safely clean up local files if present
    try {
      const safeName = path.basename(filename);
      const uploadDir = path.resolve(process.cwd(), 'uploads');
      const targetPath = path.join(uploadDir, safeName);
      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }
      const tmpPath = path.join(os.tmpdir(), 'uploads', safeName);
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
      const frontendFile = path.resolve(process.cwd(), '../frontend/public/uploads', safeName);
      if (fs.existsSync(frontendFile)) {
        fs.unlinkSync(frontendFile);
      }
    } catch (e) {
      // Non-fatal
    }

    return res.status(200).json({
      success: true,
      message: 'File removed from media storage.',
    });
  } catch (error) {
    console.error('[Upload Controller] Delete error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete file.',
      error: getSafeErrorMessage(error, 'DELETE_MEDIA_ERROR'),
    });
  }
};

/**
 * POST /api/upload/hero-image
 * Validates and uploads a Hero Section image (up to 10 MB, original resolution & quality preserved).
 */
export const handleHeroImageUpload = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        code: 'NO_FILE',
        message: 'No hero image file was uploaded.',
      });
    }

    if (Number(req.file.size || 0) > HERO_IMAGE_MAX_BYTES) {
      return res.status(413).json({
        success: false,
        code: 'FILE_TOO_LARGE',
        message: 'Image size must not exceed 10 MB.',
      });
    }

    const originalName = req.file.originalname || 'hero-image.jpg';
    const ext = path.extname(originalName).toLowerCase() || '.jpg';
    const mime = String(req.file.mimetype || '').toLowerCase();

    const imgCheck = inspectDefaultImageBuffer(req.file);
    if (!imgCheck.valid) {
      if (imgCheck.suspicious) {
        logSecurityEvent('warn', 'SUSPICIOUS_UPLOAD_REJECTED', req, {
          adminId: String(req.user?._id || ''),
          filename: originalName,
          mime,
        });
      }
      return res.status(400).json({
        success: false,
        code: 'INVALID_HERO_IMAGE',
        message: imgCheck.message || 'Invalid or unsafe hero image file.',
      });
    }

    const detectedMediaType = imgCheck.detectedType === 'gif' ? 'gif' : '';
    const mediaCategory = detectedMediaType === 'gif' ? 'gif' : 'image';

    const data = await persistMediaBuffer(req.file, req, {
      ext,
      detectedMediaType,
      mediaCategory,
      format: ext.replace('.', ''),
    });

    return res.status(200).json({
      success: true,
      message: isCloudinaryConfigured()
        ? 'Hero image uploaded successfully to Cloudinary.'
        : 'Hero image uploaded successfully.',
      data,
    });
  } catch (error) {
    console.error('[Upload Controller] Hero image upload error:', error);
    return res.status(500).json({
      success: false,
      code: 'HERO_IMAGE_UPLOAD_ERROR',
      message: 'Failed to process hero image upload.',
      error: getSafeErrorMessage(error, 'HERO_IMAGE_UPLOAD_ERROR'),
    });
  }
};

/**
 * POST /api/upload/promotion-image
 * Validates and uploads an optional promotional image into Cloudinary veyncore/promotions.
 */
export const handlePromoImageUpload = async (req, res) => {
  try {
    if (!isCloudinaryConfigured()) {
      const missingEnvVars = [
        !process.env.CLOUDINARY_CLOUD_NAME && 'CLOUDINARY_CLOUD_NAME',
        !process.env.CLOUDINARY_API_KEY && 'CLOUDINARY_API_KEY',
        !process.env.CLOUDINARY_API_SECRET && 'CLOUDINARY_API_SECRET',
      ].filter(Boolean);

      return res.status(503).json({
        success: false,
        code: 'CLOUDINARY_NOT_CONFIGURED',
        message: 'Image upload service is not configured. Missing Cloudinary environment settings.',
        missingEnvVars,
      });
    }

    if (!req.file || !Buffer.isBuffer(req.file.buffer) || req.file.buffer.length === 0) {
      return res.status(400).json({
        success: false,
        code: 'MISSING_PROMO_IMAGE',
        message: 'Please select a valid promotional image (JPG, JPEG, PNG, or WEBP up to 5 MB).',
      });
    }

    const inspection = inspectPromoImageBuffer(req.file);
    if (!inspection.valid) {
      return res.status(400).json({
        success: false,
        code: inspection.code || 'INVALID_PROMO_IMAGE',
        message: inspection.message || 'Promotional image failed validation.',
      });
    }

    const rawBase = path
      .basename(req.file.originalname || 'promo-image', path.extname(req.file.originalname || ''))
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'promo-image';
    const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const safePublicIdBase = `promo-${rawBase}-${uniqueSuffix}`;

    let uploadResult;
    try {
      uploadResult = await uploadBufferToCloudinary(req.file.buffer, {
        folder: PROMO_IMAGE_FOLDER,
        publicId: safePublicIdBase,
        resourceType: 'image',
        overwrite: false,
      });
    } catch (uploadErr) {
      console.error('[Upload Controller] Promotional image Cloudinary error:', uploadErr?.message || uploadErr);
      return res.status(502).json({
        success: false,
        code: 'CLOUDINARY_UPLOAD_FAILED',
        message: 'Failed to upload promotional image to cloud storage. Please try again.',
      });
    }

    if (!uploadResult?.secure_url || !uploadResult?.public_id) {
      return res.status(502).json({
        success: false,
        code: 'CLOUDINARY_UPLOAD_FAILED',
        message: 'Cloud storage returned an incomplete response for the promotional image.',
      });
    }

    const width = Number(uploadResult.width) || inspection.width || 0;
    const height = Number(uploadResult.height) || inspection.height || 0;
    const format = String(uploadResult.format || inspection.format || '').toLowerCase();
    const resolvedFilename = path.basename(req.file.originalname || `${safePublicIdBase}.${format || 'jpg'}`);

    let mediaDoc = null;
    try {
      mediaDoc = await Media.create({
        filename: resolvedFilename,
        url: uploadResult.secure_url,
        fullUrl: uploadResult.secure_url,
        publicId: uploadResult.public_id,
        size: req.file.size,
        mimetype: req.file.mimetype || `image/${format || 'jpeg'}`,
        resourceType: 'image',
        format,
        storage: 'cloudinary',
      });
    } catch (mediaErr) {
      console.warn('[Upload Controller] Non-fatal Media record creation warning:', mediaErr?.message || mediaErr);
    }

    return res.status(200).json({
      success: true,
      data: {
        id: mediaDoc?._id ? String(mediaDoc._id) : null,
        originalName: req.file.originalname || resolvedFilename,
        filename: resolvedFilename,
        url: uploadResult.secure_url,
        fullUrl: uploadResult.secure_url,
        publicId: uploadResult.public_id,
        width,
        height,
        size: req.file.size,
        format,
        mimetype: req.file.mimetype || `image/${format || 'jpeg'}`,
        folder: PROMO_IMAGE_FOLDER,
        storage: 'cloudinary',
      },
    });
  } catch (error) {
    console.error('[Upload Controller] Unexpected promotional upload error:', error);
    return res.status(500).json({
      success: false,
      code: 'PROMO_IMAGE_UPLOAD_ERROR',
      message: 'Failed to process promotional image upload.',
    });
  }
};

/**
 * DELETE /api/upload/promotion-image
 * Safely removes an unused promotional image from Cloudinary veyncore/promotions.
 */
export const handleDeletePromoImage = async (req, res) => {
  try {
    const publicId = String(req.body?.publicId || req.query?.publicId || '').trim();
    const couponId = String(req.body?.couponId || req.query?.couponId || '').trim();

    if (!isValidPromoPublicId(publicId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_PUBLIC_ID',
        message: 'A valid promotional image publicId is required.',
      });
    }

    const query = { 'customOfferDesign.promoImagePublicId': publicId };
    if (couponId && /^[a-f0-9]{24}$/i.test(couponId)) {
      query._id = { $ne: couponId };
    }

    const otherRefs = await Coupon.countDocuments(query);
    if (otherRefs > 0) {
      return res.status(200).json({
        success: true,
        skipped: true,
        reason: 'REFERENCED_BY_OTHER_COUPON',
        deletedPublicId: null,
      });
    }

    if (isCloudinaryConfigured()) {
      await deleteFromCloudinary(publicId, 'image');
    }
    await Media.deleteOne({ publicId }).catch(() => {});

    return res.status(200).json({
      success: true,
      skipped: false,
      deletedPublicId: publicId,
    });
  } catch (error) {
    console.error('[Upload Controller] Promotional image delete error:', error);
    return res.status(500).json({
      success: false,
      code: 'PROMO_IMAGE_DELETE_ERROR',
      message: 'Failed to delete promotional image.',
    });
  }
};
