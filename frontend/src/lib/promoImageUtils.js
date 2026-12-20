'use client';

import { API_BASE_URL } from '@/lib/constants';

export const PROMO_IMAGE_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const PROMO_IMAGE_MIN_DIM = 100;
export const PROMO_IMAGE_MAX_DIM = 6000;
export const PROMO_IMAGE_FOLDER = 'veyncore/promotions';

const ALLOWED_EXT_REGEX = /\.(jpe?g|png|webp)$/i;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const PUBLIC_ID_REGEX = /^veyncore\/promotions\/[a-zA-Z0-9_.-]+$/;

export function isValidPromoImagePublicId(publicId) {
  if (typeof publicId !== 'string') return false;
  return PUBLIC_ID_REGEX.test(publicId.trim());
}

export function formatPromoImageSize(bytes) {
  const num = Number(bytes) || 0;
  if (num <= 0) return '';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${Math.round(num / 1024)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

function getAuthToken(explicitToken = '') {
  if (explicitToken) return String(explicitToken).trim();
  if (typeof window !== 'undefined') {
    try {
      return localStorage.getItem('veyncore_token') || '';
    } catch {
      return '';
    }
  }
  return '';
}

function detectImageSignatureFromBytes(bytes) {
  if (!bytes || bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }

  // WEBP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }

  return null;
}

function readImageDimensions(file) {
  return new Promise((resolve, reject) => {
    if (typeof URL === 'undefined' || typeof Image === 'undefined') {
      resolve({ width: 0, height: 0 });
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    let settled = false;

    const finish = (err, dims) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(objectUrl);
      if (err) reject(err);
      else resolve(dims);
    };

    img.onload = async () => {
      try {
        if (typeof img.decode === 'function') {
          await img.decode().catch(() => {});
        }
        const width = Number(img.naturalWidth) || 0;
        const height = Number(img.naturalHeight) || 0;
        if (width <= 0 || height <= 0) {
          finish(new Error('Image has invalid dimensions.'));
          return;
        }
        finish(null, { width, height });
      } catch (err) {
        finish(err);
      }
    };

    img.onerror = () => {
      finish(new Error('The selected file appears corrupted or cannot be decoded as an image.'));
    };

    img.src = objectUrl;
  });
}

/**
 * Validates promotional image on client before upload:
 * - non-empty
 * - JPG/JPEG/PNG/WEBP MIME & extension
 * - <= 5 MB
 * - authentic binary header
 * - readable image dimensions within 100..6000 px
 */
export async function inspectClientPromoImageFile(file) {
  if (!file) {
    return { valid: false, message: 'No image file selected.' };
  }

  if (Number(file.size) <= 0) {
    return { valid: false, message: 'Selected image file is empty (0 bytes).' };
  }

  if (Number(file.size) > PROMO_IMAGE_MAX_BYTES) {
    return {
      valid: false,
      message: `Image exceeds the 5 MB limit (${formatPromoImageSize(file.size)} selected).`,
    };
  }

  const mime = String(file.type || '').toLowerCase().trim();
  const name = String(file.name || '').trim();
  if ((mime && !ALLOWED_MIME_TYPES.has(mime)) || (name && !ALLOWED_EXT_REGEX.test(name))) {
    return {
      valid: false,
      message: 'Unsupported format. Please upload a JPG, JPEG, PNG, or WEBP image.',
    };
  }

  try {
    const headerBuffer = await file.slice(0, 16).arrayBuffer();
    const sig = detectImageSignatureFromBytes(new Uint8Array(headerBuffer));
    if (!sig) {
      return {
        valid: false,
        message: 'Invalid or corrupted image file header. Upload an authentic JPG, PNG, or WEBP.',
      };
    }

    const dims = await readImageDimensions(file);
    if (
      dims.width < PROMO_IMAGE_MIN_DIM ||
      dims.height < PROMO_IMAGE_MIN_DIM ||
      dims.width > PROMO_IMAGE_MAX_DIM ||
      dims.height > PROMO_IMAGE_MAX_DIM
    ) {
      return {
        valid: false,
        message: `Image dimensions (${dims.width}×${dims.height}px) must be between ${PROMO_IMAGE_MIN_DIM}px and ${PROMO_IMAGE_MAX_DIM}px.`,
      };
    }

    return {
      valid: true,
      format: sig,
      width: dims.width,
      height: dims.height,
      size: file.size,
      filename: name || `promo-image.${sig}`,
    };
  } catch (err) {
    return {
      valid: false,
      message: err?.message || 'Unable to decode selected image file.',
    };
  }
}

/**
 * Uploads validated promotional image to POST /api/upload/promotion-image.
 */
export function uploadPromoImageToServer(file, { token = '', onProgress = null } = {}) {
  return new Promise((resolve) => {
    if (!file) {
      resolve({ success: false, message: 'No image file provided.' });
      return;
    }

    const authToken = getAuthToken(token);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE_URL}/api/upload/promotion-image`, true);
    xhr.withCredentials = true;
    xhr.timeout = 90000;

    if (authToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${authToken}`);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && typeof onProgress === 'function') {
        const pct = Math.min(99, Math.max(1, Math.round((evt.loaded / evt.total) * 100)));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      let json = null;
      try {
        json = JSON.parse(xhr.responseText || '{}');
      } catch {
        json = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && json?.success && json?.data?.url) {
        if (typeof onProgress === 'function') onProgress(100);
        resolve({
          success: true,
          data: json.data,
        });
        return;
      }

      resolve({
        success: false,
        status: xhr.status,
        code: json?.code || 'PROMO_IMAGE_UPLOAD_FAILED',
        message:
          json?.message ||
          (xhr.status === 401 || xhr.status === 403
            ? 'Admin session expired. Please sign in again to upload promotional images.'
            : xhr.status === 503
            ? 'Cloudinary storage is not configured on the server.'
            : 'Failed to upload promotional image.'),
      });
    };

    xhr.onerror = () => {
      resolve({
        success: false,
        code: 'NETWORK_ERROR',
        message: 'Network error while uploading image. Check your connection and retry.',
      });
    };

    xhr.ontimeout = () => {
      resolve({
        success: false,
        code: 'UPLOAD_TIMEOUT',
        message: 'Image upload timed out. Please try again with a smaller file.',
      });
    };

    const formData = new FormData();
    formData.append('image', file);
    xhr.send(formData);
  });
}

/**
 * Best-effort cleanup of an unsaved/orphan promotional image via DELETE /api/upload/promotion-image.
 */
export async function cleanupUnusedPromoImage(publicId, { couponId = '', token = '' } = {}) {
  const cleanId = String(publicId || '').trim();
  if (!isValidPromoImagePublicId(cleanId)) {
    return { success: false, skipped: true };
  }

  const authToken = getAuthToken(token);
  try {
    const resp = await fetch(`${API_BASE_URL}/api/upload/promotion-image`, {
      method: 'DELETE',
      credentials: 'include',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({
        publicId: cleanId,
        couponId: couponId ? String(couponId) : '',
      }),
    });
    const json = await resp.json().catch(() => ({}));
    return { success: resp.ok && json?.success !== false, ...json };
  } catch {
    return { success: false };
  }
}
