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

/**
 * Upload a file buffer directly to Cloudinary using upload_stream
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

    const uploadOptions = {
      folder: options.folder || 'veyncore_uploads',
      resource_type: options.resourceType || 'auto',
      public_id: options.publicId,
      overwrite: options.overwrite !== false,
      use_filename: true,
      ...(options.format ? { format: options.format } : {}),
      ...(options.angle ? { angle: options.angle } : {}),
      ...(options.quality ? { quality: options.quality } : {}),
      ...(options.transformation ? { transformation: options.transformation } : {}),
    };

    const stream = cloudinary.uploader.upload_stream(uploadOptions, (error, result) => {
      if (error) {
        return reject(error);
      }
      resolve(result);
    });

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
