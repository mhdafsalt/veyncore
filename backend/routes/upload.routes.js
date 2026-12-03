import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import { authenticate, requireAdmin } from '../middleware/auth.middleware.js';
import {
  handleSingleUpload,
  getUploadedFiles,
  deleteUploadedFile,
  handleVerifyGifUrl,
} from '../controllers/upload.controller.js';

const router = Router();

// Memory Storage: buffers files directly in memory (req.file.buffer)
// Completely avoids writing to read-only filesystems like Vercel (/var/task)
const storage = multer.memoryStorage();

// File filter restricting uploads to valid image formats (or GIF-only when ?gifOnly=true)
const fileFilter = (req, file, cb) => {
  const gifOnly = String(req.query?.gifOnly || '').toLowerCase() === 'true';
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

  const allowedExts = /jpeg|jpg|png|webp|gif|svg|avif/;
  if (allowedExts.test(ext) && (mime.startsWith('image/') || mime === 'image/svg+xml')) {
    cb(null, true);
  } else {
    cb(new Error('Invalid file type. Only JPG, PNG, WEBP, GIF, SVG, and AVIF images are permitted.'));
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 15 * 1024 * 1024, // 15MB limit
  },
});

// Convert Multer size/type errors into clean JSON 400 responses
const handleSingleImageUpload = (req, res, next) => {
  upload.single('image')(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        success: false,
        message:
          err.code === 'LIMIT_FILE_SIZE'
            ? 'File size exceeds the 15MB upload limit. Please choose a smaller file.'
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
 * DELETE /api/upload/:filename
 * Delete single file from media library (Admin only)
 */
router.delete('/:filename', authenticate, requireAdmin, deleteUploadedFile);

export default router;
