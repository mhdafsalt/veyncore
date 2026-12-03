import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import { authenticate, requireAdmin } from '../middleware/auth.middleware.js';
import {
  handleSingleUpload,
  getUploadedFiles,
  deleteUploadedFile,
  handleVerifyGifUrl,
  handleVerifyMediaUrl,
} from '../controllers/upload.controller.js';

const router = Router();

// Memory Storage: buffers files directly in memory (req.file.buffer)
// Completely avoids writing to read-only filesystems like Vercel (/var/task)
const storage = multer.memoryStorage();

// File filter restricting uploads to valid image formats (or GIF / GIF+MP4 when restricted)
const fileFilter = (req, file, cb) => {
  const gifOnly = String(req.query?.gifOnly || '').toLowerCase() === 'true';
  const productMediaOnly = String(req.query?.productMediaOnly || '').toLowerCase() === 'true';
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

  const allowedExts = /jpeg|jpg|png|webp|gif|svg|avif/;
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
    fileSize: 15 * 1024 * 1024, // 15MB limit for images and GIFs
  },
});

const productMediaUpload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB max cap for MP4 videos (15MB still enforced for GIFs in controller)
  },
});

// Convert Multer size/type errors into clean JSON 400 responses
const handleSingleImageUpload = (req, res, next) => {
  const productMediaOnly = String(req.query?.productMediaOnly || '').toLowerCase() === 'true';
  const uploader = productMediaOnly ? productMediaUpload : imageUpload;
  const limitLabel = productMediaOnly ? '50MB' : '15MB';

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

/**
 * GET /api/upload
 * List all uploaded files in media library (Admin only)
 */
router.get('/', authenticate, requireAdmin, getUploadedFiles);

/**
 * POST /api/upload
 * Multipart single image upload (Admin only)
 */
router.post('/', authenticate, requireAdmin, handleSingleImageUpload, handleSingleUpload);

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
 * DELETE /api/upload/:filename
 * Delete single file from media library (Admin only)
 */
router.delete('/:filename', authenticate, requireAdmin, deleteUploadedFile);

export default router;
