import { v2 as cloudinary } from 'cloudinary';

/**
 * Check if all required Cloudinary environment variables are configured
 */
export const isCloudinaryConfigured = () => {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
  );
};

/**
 * Initialize Cloudinary configuration if credentials exist
 */
if (isCloudinaryConfigured()) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

export const FALLBACK_CLOUDINARY_MEDIA_LIMITS = {
  imageMaxBytes: 10 * 1024 * 1024, // 10 MiB (10,485,760 B)
  gifMaxBytes: 10 * 1024 * 1024, // GIF is uploaded as Cloudinary image resource
  videoMaxBytes: 100 * 1024 * 1024, // 100 MiB (104,857,600 B)
  imageMaxPx: 25000000,
  assetMaxTotalPx: 50000000,
  standardUploadMaxBytes: 100 * 1024 * 1024,
};

let cachedLimitsEntry = null;
let inFlightLimitsPromise = null;
const LIMITS_CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Queries authenticated Cloudinary Admin API usage (`cloudinary.api.usage()`)
 * to inspect actual account media_limits without exposing any credentials.
 * Safely caches results and falls back to documented Free-tier ceilings if unreachable.
 */
export const getLiveCloudinaryMediaLimits = async ({ forceRefresh = false } = {}) => {
  if (!isCloudinaryConfigured()) {
    return {
      source: 'fallback',
      plan: 'Unconfigured',
      ...FALLBACK_CLOUDINARY_MEDIA_LIMITS,
    };
  }

  if (!forceRefresh && cachedLimitsEntry && Date.now() - cachedLimitsEntry.fetchedAt < LIMITS_CACHE_TTL_MS) {
    return cachedLimitsEntry.data;
  }

  if (inFlightLimitsPromise) {
    return inFlightLimitsPromise;
  }

  inFlightLimitsPromise = (async () => {
    try {
      const usage = await cloudinary.api.usage();
      const ml = usage?.media_limits || {};
      const imageMaxBytes =
        Number(ml.image_max_size_bytes) > 0
          ? Number(ml.image_max_size_bytes)
          : FALLBACK_CLOUDINARY_MEDIA_LIMITS.imageMaxBytes;
      const videoMaxBytes =
        Number(ml.video_max_size_bytes) > 0
          ? Number(ml.video_max_size_bytes)
          : FALLBACK_CLOUDINARY_MEDIA_LIMITS.videoMaxBytes;

      const data = {
        source: 'cloudinary-usage-api',
        plan: String(usage?.plan || 'Unknown'),
        imageMaxBytes,
        gifMaxBytes: imageMaxBytes, // GIF is classified as an image resource on Cloudinary
        videoMaxBytes,
        imageMaxPx:
          Number(ml.image_max_px) > 0
            ? Number(ml.image_max_px)
            : FALLBACK_CLOUDINARY_MEDIA_LIMITS.imageMaxPx,
        assetMaxTotalPx:
          Number(ml.asset_max_total_px) > 0
            ? Number(ml.asset_max_total_px)
            : FALLBACK_CLOUDINARY_MEDIA_LIMITS.assetMaxTotalPx,
        standardUploadMaxBytes: FALLBACK_CLOUDINARY_MEDIA_LIMITS.standardUploadMaxBytes,
      };
      cachedLimitsEntry = { fetchedAt: Date.now(), data };
      return data;
    } catch {
      if (cachedLimitsEntry) return cachedLimitsEntry.data;
      return {
        source: 'fallback',
        plan: 'Fallback',
        ...FALLBACK_CLOUDINARY_MEDIA_LIMITS,
      };
    } finally {
      inFlightLimitsPromise = null;
    }
  })();

  return inFlightLimitsPromise;
};

/**
 * Upload a file buffer directly to Cloudinary using upload_stream (or chunked upload if >100MB video).
 * Avoids writing any temporary files to disk, making it 100% serverless-safe.
 * @param {Buffer} buffer File buffer from multer memoryStorage
 * @param {Object} options Cloudinary upload options
 * @returns {Promise<Object>} Cloudinary upload result
 */
export const uploadBufferToCloudinary = (buffer, options = {}) => {
  return new Promise((resolve, reject) => {
    if (!isCloudinaryConfigured()) {
      return reject(new Error('Cloudinary credentials are not configured in environment variables.'));
    }

    const useChunkedVideo =
      options.resourceType === 'video' &&
      Buffer.isBuffer(buffer) &&
      buffer.length > FALLBACK_CLOUDINARY_MEDIA_LIMITS.standardUploadMaxBytes;

    const uploadOptions = {
      folder: options.folder || 'veyncore_uploads',
      resource_type: options.resourceType || 'auto',
      public_id: options.publicId,
      overwrite: options.overwrite !== false,
      use_filename: true,
      ...(useChunkedVideo ? { chunk_size: 20 * 1024 * 1024 } : {}),
      ...(options.format ? { format: options.format } : {}),
      ...(options.angle ? { angle: options.angle } : {}),
      ...(options.quality ? { quality: options.quality } : {}),
      ...(options.transformation ? { transformation: options.transformation } : {}),
    };

    const callback = (error, result) => {
      if (error) {
        return reject(error);
      }
      resolve(result);
    };

    const stream = useChunkedVideo
      ? cloudinary.uploader.upload_chunked_stream(uploadOptions, callback)
      : cloudinary.uploader.upload_stream(uploadOptions, callback);

    stream.end(buffer);
  });
};

/**
 * Generates signed upload parameters for direct browser-to-Cloudinary uploads
 * (bypasses serverless body limits for large iPhone photos/videos).
 */
export const createCloudinarySignedUploadParams = (options = {}) => {
  if (!isCloudinaryConfigured()) {
    return null;
  }

  const timestamp = Math.round(Date.now() / 1000);
  const resourceType = options.resourceType === 'video' ? 'video' : 'image';
  const buildInput = {
    folder: options.folder || 'veyncore_uploads',
    public_id: options.publicId,
    overwrite: true,
    use_filename: true,
    timestamp,
    ...(options.format ? { format: options.format } : {}),
    ...(options.angle ? { angle: options.angle } : {}),
    ...(options.quality ? { quality: options.quality } : {}),
    ...(options.transformation ? { transformation: options.transformation } : {}),
  };

  const uploadParams = cloudinary.utils.build_upload_params(buildInput);
  const signedFields = cloudinary.utils.sign_request(uploadParams);

  const rawFields = {};
  for (const [k, v] of Object.entries(signedFields)) {
    if (v !== undefined && v !== null && v !== '') {
      rawFields[k] = String(v);
    }
  }

  return {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    uploadUrl: `https://api.cloudinary.com/v1_1/${process.env.CLOUDINARY_CLOUD_NAME}/${resourceType}/upload`,
    resourceType,
    fields: rawFields,
  };
};

/**
 * Verifies Cloudinary upload response signature cleanly.
 */
export const verifyCloudinaryResponseSignature = ({ publicId, version, signature }) => {
  if (!isCloudinaryConfigured() || !publicId || !version || !signature) return false;
  try {
    return cloudinary.utils.verify_api_response_signature(
      String(publicId),
      String(version),
      String(signature)
    );
  } catch {
    return false;
  }
};

/**
 * Delete an asset from Cloudinary by public ID
 * @param {string} publicId Cloudinary public_id
 * @returns {Promise<Object>} Deletion result
 */
export const deleteFromCloudinary = async (publicId, resourceType = 'image') => {
  if (!isCloudinaryConfigured() || !publicId) return null;
  return await cloudinary.uploader.destroy(publicId, {
    resource_type: resourceType || 'image',
  });
};

export default cloudinary;
