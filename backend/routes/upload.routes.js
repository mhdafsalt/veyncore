import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import { authenticate, requireAdmin } from '../middleware/auth.middleware.js';
import { uploadAdminLimiter } from '../utils/rateLimiters.js';
import {
  handleSingleUpload,
  handleUnifiedMultiUpload,
  handleHeroImageUpload,
  handlePromoImageUpload,
  handleDeletePromoImage,
  handleCloudinarySignature,
  handleRegisterCloudinaryUpload,
  handleCleanupOrphanedUploads,
  getUploadedFiles,
  deleteUploadedFile,
  handleVerifyGifUrl,
  handleVerifyMediaUrl,
  handleGetUploadLimits,
} from '../controllers/upload.controller.js';

const router = Router();
router.use(uploadAdminLimiter);

// Memory Storage: buffers files directly in memory (req.file.buffer)
// Completely avoids writing to read-only filesystems like Vercel (/var/task)
const storage = multer.memoryStorage();

// File filter restricting uploads to valid image formats (or GIF / GIF+MP4 / Unified product media)
const fileFilter = (req, file, cb) => {
  const gifOnly = String(req.query?.gifOnly || '').toLowerCase() === 'true';
  const productMediaOnly = String(req.query?.productMediaOnly || '').toLowerCase() === 'true';
  const unified = String(req.query?.unified || '').toLowerCase() === 'true';
  const ext = path.extname(file.originalname || '').toLowerCase().replace('.', '');
  const mime = (file.mimetype || '').toLowerCase();

  if (gifOnly) {
    if (ext === 'gif' && (mime === 'image/gif' || !mime)) {
      cb(null, true);
    } else {
      cb(
        new Error(
          'Invalid file format. Only animated or static GIF files (.gif) are accepted in Product GIF.'
        )
      );
    }
    return;
  }

  if (productMediaOnly) {
    const isGif = ext === 'gif' && (mime === 'image/gif' || !mime);
    const isMp4 = ext === 'mp4' && (mime === 'video/mp4' || mime === 'application/mp4' || !mime);
    if (isGif || isMp4) {
      cb(null, true);
    } else {
      cb(
        new Error(
          'Invalid file format. Only animated GIF (.gif) or MP4 video (.mp4) files are accepted in Product Media.'
        )
      );
    }
    return;
  }

  if (unified) {
    const allowedUnifiedExts = /^(jpe?g|png|webp|heic|heif|gif|mp4|mov)$/;
    const allowedUnifiedMime =
      !mime ||
      mime === 'application/octet-stream' ||
      mime === 'binary/octet-stream' ||
      mime.startsWith('image/jpeg') ||
      mime.startsWith('image/jpg') ||
      mime.startsWith('image/pjpeg') ||
      mime.startsWith('image/png') ||
      mime === 'image/x-png' ||
      mime === 'image/webp' ||
      mime === 'image/heic' ||
      mime === 'image/heic-sequence' ||
      mime === 'image/heif' ||
      mime === 'image/heif-sequence' ||
      mime === 'image/gif' ||
      mime === 'image/x-gif' ||
      mime === 'video/mp4' ||
      mime === 'application/mp4' ||
      mime === 'video/quicktime' ||
      mime === 'video/x-quicktime';

    // Allow extensionless iOS files or generic binaries to pass through to buffer magic-byte validation
    const isExtAllowed = !ext || allowedUnifiedExts.test(ext);
    if (isExtAllowed && allowedUnifiedMime) {
      cb(null, true);
    } else {
      cb(
        new Error(
          `${file.originalname || 'File'}: Unsupported format. Allowed types: JPG, JPEG, PNG, WEBP, HEIC, HEIF, GIF, MP4, MOV.`
        )
      );
    }
    return;
  }

  const allowedExts = /^(jpeg|jpg|png|webp|gif|svg|avif)$/i;
  if (allowedExts.test(ext) && (mime.startsWith('image/') || mime === 'image/svg+xml')) {
    cb(null, true);
  } else {
    cb(new Error('Invalid file type. Only JPG, PNG, WEBP, GIF, SVG, and AVIF images are permitted.'));
  }
};

const imageUpload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB Cloudinary Free plan limit for images and GIFs
  },
});

const productMediaUpload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 100 * 1024 * 1024, // Up to 100MB standard video cap (controller enforces live Cloudinary account limits per category)
  },
});

// Unified batch uploader lets per-file validation report mixed valid/invalid files safely
const unifiedBatchUpload = multer({
  storage,
  limits: {
    fileSize: 100 * 1024 * 1024,
    files: 20,
  },
});

// Convert Multer size/type errors into clean JSON 400 responses
const handleSingleImageUpload = (req, res, next) => {
  const productMediaOnly = String(req.query?.productMediaOnly || '').toLowerCase() === 'true';
  const unified = String(req.query?.unified || '').toLowerCase() === 'true';
  const limitProfile = String(req.query?.limitProfile || '').toLowerCase();
  const useLargeLimit = productMediaOnly || unified;
  const uploader = useLargeLimit ? productMediaUpload : imageUpload;
  const limitLabel = productMediaOnly || limitProfile === 'unified' || limitProfile === 'live' ? '100 MB' : unified ? '15 MB' : '10 MB';

  uploader.single('image')(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        success: false,
        message:
          err.code === 'LIMIT_FILE_SIZE'
            ? `File size exceeds the ${limitLabel} upload limit. Please choose a smaller file.`
            : err.message || 'Invalid file upload.',
      });
    }
    next();
  });
};

const handleBatchMediaMiddleware = (req, res, next) => {
  unifiedBatchUpload.array('files', 20)(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        success: false,
        message:
          err.code === 'LIMIT_FILE_SIZE'
            ? 'One or more files exceed the maximum server upload limit.'
            : err.code === 'LIMIT_FILE_COUNT'
            ? 'Maximum 20 files can be uploaded per batch.'
            : err.message || 'Invalid batch file upload.',
      });
    }
    next();
  });
};

const HERO_IMAGE_MAX_BYTES = 10 * 1024 * 1024; // 10 MB limit exclusively for Hero Section images

const heroImageUpload = multer({
  storage,
  limits: {
    fileSize: HERO_IMAGE_MAX_BYTES,
  },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase().replace('.', '');
    const mime = String(file.mimetype || '').toLowerCase().split(';')[0].trim();
    const okExt = /^(jpeg|jpg|png|webp|gif|svg|avif)$/i.test(ext);
    const okMime = !mime || mime.startsWith('image/') || mime === 'image/svg+xml';
    if (okExt && okMime) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only JPG, PNG, WEBP, GIF, SVG, and AVIF images are permitted.'));
    }
  },
});

const handleHeroImageMiddleware = (req, res, next) => {
  heroImageUpload.single('image')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          success: false,
          code: 'FILE_TOO_LARGE',
          message: 'Image size must not exceed 10 MB.',
        });
      }
      return res.status(400).json({
        success: false,
        code: 'INVALID_HERO_IMAGE',
        message: err.message || 'Invalid hero image upload.',
      });
    }
    next();
  });
};

const promoImageUpload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB limit for promotional campaign artwork/banners
  },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase().replace('.', '');
    const mime = String(file.mimetype || '').toLowerCase().split(';')[0].trim();
    const okExt = /^(jpe?g|png|webp)$/.test(ext);
    const okMime =
      !mime ||
      ['image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'image/x-png', 'image/webp'].includes(
        mime
      );
    if (okExt && okMime) {
      cb(null, true);
    } else {
      cb(new Error(`${file.originalname || 'File'}: Unsupported format. Allowed types: JPG, JPEG, PNG, WEBP.`));
    }
  },
});

const handlePromoImageMiddleware = (req, res, next) => {
  promoImageUpload.single('image')(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        success: false,
        message:
          err.code === 'LIMIT_FILE_SIZE'
            ? 'Image size exceeds the 5 MB promotional upload limit.'
            : err.message || 'Invalid promotional image upload.',
      });
    }
    next();
  });
};

/**
 * GET /api/upload/limits
 * Return actual live Cloudinary account media upload limits (Admin only, never exposes credentials)
 */
router.get('/limits', authenticate, requireAdmin, handleGetUploadLimits);

/**
 * GET /api/upload
 * List all uploaded files in media library (Admin only)
 */
router.get('/', authenticate, requireAdmin, getUploadedFiles);

/**
 * POST /api/upload
 * Multipart single image/media upload (Admin only)
 */
router.post('/', authenticate, requireAdmin, handleSingleImageUpload, handleSingleUpload);

/**
 * POST /api/upload/unified
 * Unified multi-file product media upload & classification (Admin only)
 */
router.post('/unified', authenticate, requireAdmin, handleBatchMediaMiddleware, handleUnifiedMultiUpload);

/**
 * POST /api/upload/cloudinary-signature
 * Issue signed parameters for direct browser-to-Cloudinary upload of large mobile photos/videos (Admin only)
 */
router.post('/cloudinary-signature', authenticate, requireAdmin, handleCloudinarySignature);

/**
 * POST /api/upload/register-cloudinary
 * Verify and record directly uploaded Cloudinary asset in MongoDB Media collection (Admin only)
 */
router.post('/register-cloudinary', authenticate, requireAdmin, handleRegisterCloudinaryUpload);

/**
 * POST /api/upload/cleanup-orphans
 * Safely remove unreferenced session uploads if modal cancelled (Admin only)
 */
router.post('/cleanup-orphans', authenticate, requireAdmin, handleCleanupOrphanedUploads);

/**
 * POST /api/upload/verify-gif-url
 * Safe backend GIF URL format & remote header verification (Admin only)
 */
router.post('/verify-gif-url', authenticate, requireAdmin, handleVerifyGifUrl);

/**
 * POST /api/upload/verify-media-url
 * Safe backend GIF or MP4 URL format & remote header verification (Admin only)
 */
router.post('/verify-media-url', authenticate, requireAdmin, handleVerifyMediaUrl);

/**
 * POST /api/upload/hero-image
 * Validated Hero Section image upload (up to 10 MB, original quality preserved, Admin only)
 */
router.post('/hero-image', authenticate, requireAdmin, handleHeroImageMiddleware, handleHeroImageUpload);

/**
 * POST /api/upload/promotion-image
 * Validated promotional image upload into Cloudinary folder `veyncore/promotions` (Admin only)
 */
router.post('/promotion-image', authenticate, requireAdmin, handlePromoImageMiddleware, handlePromoImageUpload);

/**
 * DELETE /api/upload/promotion-image
 * Safe deletion of unreferenced promotional assets inside `veyncore/promotions` (Admin only)
 */
router.delete('/promotion-image', authenticate, requireAdmin, handleDeletePromoImage);

/**
 * DELETE /api/upload/:filename
 * Delete single file from media library (Admin only)
 */
router.delete('/:filename', authenticate, requireAdmin, deleteUploadedFile);

export default router;
