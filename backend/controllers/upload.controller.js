import fs from 'fs';
import path from 'path';
import os from 'os';
import Media from '../models/media.model.js';
import {
  isCloudinaryConfigured,
  uploadBufferToCloudinary,
  deleteFromCloudinary,
} from '../config/cloudinary.js';
import {
  isValidGifSignature,
  isValidMp4Signature,
  verifyRemoteGifResource,
  verifyRemoteMediaResource,
} from '../utils/gifValidation.js';

const verifyRemoteUrlResponse = async (req, res, { allowMp4 = false } = {}) => {
  try {
    const rawUrl = req.body?.url;
    if (rawUrl === undefined || rawUrl === null || String(rawUrl).trim() === '') {
      return res.status(200).json({
        success: true,
        valid: true,
        url: '',
        mediaType: '',
      });
    }

    const result = allowMp4
      ? await verifyRemoteMediaResource(rawUrl, { allowMp4: true })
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

/**
 * POST /api/upload
 * Handles single image file upload:
 * - Persistent Cloudinary cloud upload if configured (Production Vercel)
 * - Safe /tmp fallback on serverless or uploads folder in local dev if Cloudinary is not yet set
 * - Stores file record in MongoDB Media collection
 */
export const handleSingleUpload = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No file was uploaded. Please attach an image file.',
      });
    }

    const gifOnly = String(req.query?.gifOnly || '').toLowerCase() === 'true';
    const productMediaOnly = String(req.query?.productMediaOnly || '').toLowerCase() === 'true';
    const originalName = req.file.originalname || 'image.jpg';
    const ext = path.extname(originalName).toLowerCase() || '.jpg';
    const mime = String(req.file.mimetype || '').toLowerCase();

    let detectedMediaType = '';
    if (gifOnly) {
      if (ext !== '.gif' || (mime && mime !== 'image/gif') || !isValidGifSignature(req.file.buffer)) {
        return res.status(400).json({
          success: false,
          message:
            'Invalid file format. Please upload a valid animated GIF file (.gif). Static images cannot be used in the Product GIF field.',
        });
      }
      if (req.file.size > 15 * 1024 * 1024) {
        return res.status(400).json({
          success: false,
          message: 'GIF size exceeds the 15MB upload limit. Please choose a smaller GIF.',
        });
      }
      detectedMediaType = 'gif';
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
      if (isGifFile && req.file.size > 15 * 1024 * 1024) {
        return res.status(400).json({
          success: false,
          message: 'GIF size exceeds the 15MB upload limit. Please choose a smaller GIF.',
        });
      }
      if (isMp4File && req.file.size > 50 * 1024 * 1024) {
        return res.status(400).json({
          success: false,
          message: 'MP4 video size exceeds the 50MB upload limit. Please choose a smaller video.',
        });
      }
      detectedMediaType = isMp4File ? 'mp4' : 'gif';
    }

    const cleanBase = path
      .basename(originalName, ext)
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 32);
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e4)}`;
    const filename = `${cleanBase}-${uniqueSuffix}${ext}`;

    let savedUrl = '';
    let savedFullUrl = '';
    let publicId = null;
    let storageType = 'cloudinary';
    let resolvedFormat = detectedMediaType || ext.replace('.', '');
    let resolvedResourceType = detectedMediaType === 'mp4' ? 'video' : 'image';
    let resolvedPages = null;

    if (isCloudinaryConfigured()) {
      // 1. Production Persistent Storage: Cloudinary
      try {
        const cloudinaryResult = await uploadBufferToCloudinary(req.file.buffer, {
          folder: 'veyncore_uploads',
          publicId: `${cleanBase}-${uniqueSuffix}`,
          resourceType: detectedMediaType === 'mp4' ? 'video' : detectedMediaType === 'gif' ? 'image' : 'auto',
          format: detectedMediaType || undefined,
        });

        savedUrl = cloudinaryResult.secure_url;
        savedFullUrl = cloudinaryResult.secure_url;
        publicId = cloudinaryResult.public_id;
        resolvedFormat = cloudinaryResult.format || resolvedFormat;
        resolvedResourceType = cloudinaryResult.resource_type || resolvedResourceType;
        resolvedPages = cloudinaryResult.pages ?? null;
        storageType = 'cloudinary';
      } catch (cloudErr) {
        console.error('[Upload Controller] Cloudinary upload failed:', cloudErr.message);
        return res.status(500).json({
          success: false,
          message: 'Failed to upload media to cloud storage.',
          error: cloudErr.message,
        });
      }
    } else {
      // 2. Cloudinary is not configured: safe fallback (/tmp in serverless, uploads in local dev)
      const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
      const targetDir = isServerless
        ? path.join(os.tmpdir(), 'uploads')
        : path.resolve(process.cwd(), 'uploads');

      try {
        if (!fs.existsSync(targetDir)) {
          fs.mkdirSync(targetDir, { recursive: true });
        }
        fs.writeFileSync(path.join(targetDir, filename), req.file.buffer);
      } catch (writeErr) {
        console.warn('[Upload Controller] Local fallback write warning:', writeErr.message);
      }

      const baseUrl = process.env.API_URL || `${req.protocol}://${req.get('host')}`;
      savedUrl = `/uploads/${filename}`;
      savedFullUrl = `${baseUrl}/uploads/${filename}`;
      storageType = isServerless ? 'tmp' : 'local';

      // Mirror to frontend/public/uploads if accessible in local dev (non-fatal)
      if (!isServerless) {
        try {
          const frontendPublicUploads = path.resolve(process.cwd(), '../frontend/public/uploads');
          const frontendPublic = path.resolve(process.cwd(), '../frontend/public');
          if (fs.existsSync(frontendPublic)) {
            if (!fs.existsSync(frontendPublicUploads)) {
              fs.mkdirSync(frontendPublicUploads, { recursive: true });
            }
            fs.writeFileSync(path.join(frontendPublicUploads, filename), req.file.buffer);
          }
        } catch (copyErr) {
          // Non-fatal
        }
      }
    }

    const storedMime =
      detectedMediaType === 'mp4'
        ? 'video/mp4'
        : detectedMediaType === 'gif'
        ? 'image/gif'
        : req.file.mimetype;

    // 3. Persist media record in MongoDB
    let mediaRecord = null;
    try {
      mediaRecord = await Media.create({
        filename,
        url: savedUrl,
        fullUrl: savedFullUrl,
        publicId,
        size: req.file.size,
        mimetype: storedMime,
        resourceType: resolvedResourceType,
        format: resolvedFormat,
        storage: storageType,
      });
    } catch (dbErr) {
      console.warn('[Upload Controller] MongoDB Media recording warning:', dbErr.message);
    }

    return res.status(200).json({
      success: true,
      message: isCloudinaryConfigured()
        ? `${detectedMediaType === 'mp4' ? 'MP4 video' : 'Media'} uploaded successfully to Cloudinary.`
        : `${detectedMediaType === 'mp4' ? 'MP4 video' : 'Media'} uploaded successfully.`,
      data: {
        id: mediaRecord?._id || null,
        filename,
        url: savedUrl,
        fullUrl: savedFullUrl,
        publicId,
        size: req.file.size,
        mimetype: storedMime,
        format: resolvedFormat,
        resourceType: resolvedResourceType,
        mediaType: detectedMediaType || (resolvedFormat === 'mp4' ? 'mp4' : resolvedFormat === 'gif' ? 'gif' : ''),
        pages: resolvedPages,
        storage: storageType,
      },
    });
  } catch (error) {
    console.error('[Upload Controller] Upload error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to process file upload.',
      error: error.message,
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
      error: error.message,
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
      error: error.message,
    });
  }
};
