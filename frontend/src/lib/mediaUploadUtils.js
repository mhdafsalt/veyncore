'use client';

import { API_BASE_URL } from '@/lib/constants';
import { compressGifIfNeeded } from '@/lib/gifCompressionUtils';

export const MAX_IMAGE_OR_GIF_BYTES = 10 * 1024 * 1024;
export const MAX_MP4_BYTES = 15 * 1024 * 1024;
export const MAX_UNIFIED_IMAGE_OR_GIF_BYTES = 10 * 1024 * 1024;
export const MAX_UNIFIED_VIDEO_BYTES = 100 * 1024 * 1024;
export const CLOUDINARY_STANDARD_UPLOAD_MAX_BYTES = 100 * 1024 * 1024;
const CLOUDINARY_CHUNK_BYTES = 20 * 1024 * 1024;

export const FALLBACK_UPLOAD_LIMITS = {
  imageMaxBytes: MAX_IMAGE_OR_GIF_BYTES,
  gifMaxBytes: MAX_IMAGE_OR_GIF_BYTES,
  videoMaxBytes: MAX_UNIFIED_VIDEO_BYTES,
  standardUploadMaxBytes: CLOUDINARY_STANDARD_UPLOAD_MAX_BYTES,
};

export const formatLimitMbLabel = (bytes = 0) => {
  const mb = Number(bytes || 0) / (1024 * 1024);
  if (!Number.isFinite(mb) || mb <= 0) return '10';
  return mb % 1 === 0 ? String(mb) : mb.toFixed(1).replace(/\.0$/, '');
};

export async function fetchLiveUploadLimits(token = '') {
  const authToken =
    token || (typeof window !== 'undefined' ? localStorage.getItem('veyncore_token') || '' : '');
  try {
    const resp = await fetch(`${API_BASE_URL}/api/upload/limits`, {
      method: 'GET',
      headers: {
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      cache: 'no-store',
    });
    const json = await resp.json().catch(() => ({}));
    if (resp.ok && json?.success && json?.limits) {
      return {
        source: json.source || 'cloudinary-usage-api',
        plan: json.plan || 'Unknown',
        limits: {
          imageMaxBytes: Number(json.limits.imageMaxBytes) || FALLBACK_UPLOAD_LIMITS.imageMaxBytes,
          gifMaxBytes: Number(json.limits.gifMaxBytes) || FALLBACK_UPLOAD_LIMITS.gifMaxBytes,
          videoMaxBytes: Number(json.limits.videoMaxBytes) || FALLBACK_UPLOAD_LIMITS.videoMaxBytes,
          standardUploadMaxBytes:
            Number(json.limits.standardUploadMaxBytes) || FALLBACK_UPLOAD_LIMITS.standardUploadMaxBytes,
        },
      };
    }
  } catch {
    // Fallback cleanly below
  }
  return {
    source: 'fallback',
    plan: 'Fallback',
    limits: { ...FALLBACK_UPLOAD_LIMITS },
  };
}
export const SINGLE_REQUEST_BATCH_LIMIT = 3.5 * 1024 * 1024; // Serverless-safe batch ceiling
const MAX_CLIENT_CANVAS_SIDE = 2048; // Safe below iOS Safari's ~16MP canvas memory cap

export const formatFileSizeLabel = (bytes = 0) => {
  const num = Number(bytes || 0);
  if (!Number.isFinite(num) || num <= 0) return '0 B';
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1).replace(/\.0$/, '')} KB`;
  return `${(num / (1024 * 1024)).toFixed(2).replace(/\.?0+$/, '')} MB`;
};

const MP4_BRANDS = new Set([
  'isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6',
  'mp41', 'mp42', 'avc1', 'hvc1', 'hev1', 'm4v ',
  'f4v ', 'msnv', 'ndas', 'ndsc', 'dash',
]);

const HEIC_BRANDS = new Set([
  'heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1',
]);

const QUICKTIME_ATOMS = new Set(['ftyp', 'wide', 'free', 'skip', 'mdat', 'moov', 'pnot']);
const GENERIC_BINARY_MIMES = new Set(['', 'application/octet-stream', 'binary/octet-stream']);

const readFileSliceBytes = async (file, length) => {
  if (!file || typeof file.slice !== 'function') return null;
  try {
    const buf = await file.slice(0, length).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
};

const readFtypBrandsFromBytes = (bytes) => {
  if (!bytes || bytes.length < 12) return null;
  const boxSize = ((bytes[0] << 24) >>> 0) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3];
  const boxType = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
  if (boxType !== 'ftyp' || boxSize < 12) return null;

  const inspectLimit = Math.min(bytes.length, Math.max(16, boxSize));
  const major = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
  const brands = new Set([major]);

  for (let i = 16; i + 4 <= inspectLimit; i += 4) {
    brands.add(String.fromCharCode(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]).toLowerCase());
  }
  return { major, brands };
};

export const detectClientSignature = async (file) => {
  const bytes = await readFileSliceBytes(file, 128);
  if (!bytes || bytes.length === 0) return { readable: false, sig: '' };

  if (
    bytes.length >= 6 &&
    (String.fromCharCode(...bytes.slice(0, 6)) === 'GIF87a' ||
      String.fromCharCode(...bytes.slice(0, 6)) === 'GIF89a')
  ) {
    return { readable: true, sig: 'gif' };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { readable: true, sig: 'jpg' };
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { readable: true, sig: 'png' };
  }
  if (
    bytes.length >= 12 &&
    String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === 'RIFF' &&
    String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === 'WEBP'
  ) {
    return { readable: true, sig: 'webp' };
  }

  const ftyp = readFtypBrandsFromBytes(bytes);
  if (ftyp) {
    for (const brand of ftyp.brands) {
      if (HEIC_BRANDS.has(brand)) return { readable: true, sig: 'heic' };
    }
    if (ftyp.brands.has('qt  ')) return { readable: true, sig: 'mov' };
    for (const brand of ftyp.brands) {
      if (MP4_BRANDS.has(brand)) return { readable: true, sig: 'mp4' };
    }
    return { readable: true, sig: '' };
  }

  if (bytes.length >= 8) {
    const atomSize = ((bytes[0] << 24) >>> 0) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3];
    const atomType = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
    if (atomSize >= 8 && QUICKTIME_ATOMS.has(atomType)) {
      return { readable: true, sig: 'mov' };
    }
  }

  return { readable: true, sig: '' };
};

export const validateMediaFileClient = async (
  file,
  {
    allowImages = true,
    allowGif = true,
    allowVideo = true,
    allowGifCompression = true,
    limitProfile = 'color',
    maxImageBytes = null,
    maxGifBytes = null,
    maxVideoBytes = null,
  } = {}
) => {
  const isUnifiedProfile =
    String(limitProfile || '').toLowerCase() === 'unified' ||
    String(limitProfile || '').toLowerCase() === 'live';
  const effectiveImageLimit =
    maxImageBytes || (isUnifiedProfile ? MAX_UNIFIED_IMAGE_OR_GIF_BYTES : MAX_IMAGE_OR_GIF_BYTES);
  const effectiveGifLimit =
    maxGifBytes || (isUnifiedProfile ? MAX_UNIFIED_IMAGE_OR_GIF_BYTES : MAX_IMAGE_OR_GIF_BYTES);
  const effectiveVideoLimit =
    maxVideoBytes || (isUnifiedProfile ? MAX_UNIFIED_VIDEO_BYTES : MAX_MP4_BYTES);
  const imageLimitMb = formatLimitMbLabel(effectiveImageLimit);
  const gifLimitMb = formatLimitMbLabel(effectiveGifLimit);
  const videoLimitMb = formatLimitMbLabel(effectiveVideoLimit);

  const name = String(file?.name || '').trim() || 'media-file';
  const dotIdx = name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? name.slice(dotIdx + 1).toLowerCase() : '';
  const mime = String(file?.type || '').toLowerCase().split(';')[0].trim();
  const size = Number(file?.size || 0);
  const sizeLabel = formatFileSizeLabel(size);

  if (size <= 0) {
    return {
      valid: false,
      message: `${name}: File is empty or still downloading from iCloud/device storage. Wait a moment and try again.`,
    };
  }

  const { readable, sig } = await detectClientSignature(file);
  if (!readable) {
    return {
      valid: false,
      message: `${name}: Could not read file from device storage. If this photo is stored in iCloud, let it finish downloading and retry.`,
    };
  }

  const allowedParts = [];
  if (allowImages) allowedParts.push('JPG, JPEG, PNG, WebP, HEIC, HEIF');
  if (allowGif) allowedParts.push('GIF');
  if (allowVideo) allowedParts.push('MP4, MOV');
  const allowedSummary = allowedParts.join(', ') || 'JPG, JPEG, PNG, WebP, HEIC, HEIF, GIF, MP4, MOV';

  if (!sig) {
    return {
      valid: false,
      message: `${name}: Unsupported or invalid media file. Allowed: ${allowedSummary}.`,
    };
  }

  const isGenericMime = GENERIC_BINARY_MIMES.has(mime);
  if (!isGenericMime && !mime.startsWith('image/') && !mime.startsWith('video/')) {
    return { valid: false, message: `${name}: Unsupported MIME type "${mime}".` };
  }

  const expectsGif = ext === 'gif' || mime === 'image/gif' || mime === 'image/x-gif';
  const expectsVideo = ext === 'mp4' || ext === 'mov' || mime.startsWith('video/');
  const expectsStaticImage =
    ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'].includes(ext) ||
    (!isGenericMime && mime.startsWith('image/') && mime !== 'image/gif' && mime !== 'image/x-gif');

  if (expectsGif && sig !== 'gif') {
    return { valid: false, message: `${name}: Invalid GIF file signature.` };
  }
  if (expectsVideo && sig !== 'mp4' && sig !== 'mov') {
    return { valid: false, message: `${name}: Invalid or corrupted video container.` };
  }
  if (expectsStaticImage && (sig === 'gif' || sig === 'mp4' || sig === 'mov')) {
    return { valid: false, message: `${name}: File content does not match a static image format.` };
  }

  if (sig === 'gif') {
    if (!allowGif) {
      return {
        valid: false,
        message: `${name}: GIF files cannot be added in this section. Allowed: ${allowedSummary}.`,
      };
    }
    if (!isGenericMime && mime !== 'image/gif' && mime !== 'image/x-gif') {
      return { valid: false, message: `${name}: Invalid MIME type for GIF.` };
    }
    if (size > effectiveGifLimit) {
      if (allowGifCompression) {
        return {
          valid: true,
          needsCompression: true,
          mediaCategory: 'gif',
          sourceFormat: 'gif',
          canLocalPreview: true,
          maxTargetBytes: effectiveGifLimit,
        };
      }
      return {
        valid: false,
        message: `${name} (${sizeLabel}): Exceeds the ${gifLimitMb} MB GIF upload limit.`,
      };
    }
    return {
      valid: true,
      needsCompression: false,
      mediaCategory: 'gif',
      sourceFormat: 'gif',
      canLocalPreview: true,
    };
  }

  if (sig === 'mp4' || sig === 'mov') {
    if (!allowVideo) {
      return {
        valid: false,
        message: `${name}: Video files (MP4/MOV) cannot be added in this section. Allowed: ${allowedSummary}.`,
      };
    }
    const isMov = sig === 'mov' || ext === 'mov' || mime === 'video/quicktime' || mime === 'video/x-quicktime';
    if (
      !isGenericMime &&
      !['video/mp4', 'application/mp4', 'video/quicktime', 'video/x-quicktime'].includes(mime)
    ) {
      return { valid: false, message: `${name}: Unsupported video MIME "${mime}". Allowed: MP4, MOV.` };
    }
    if (size > effectiveVideoLimit) {
      return {
        valid: false,
        message: `${name} (${sizeLabel}): Exceeds the ${videoLimitMb} MB video upload limit.`,
      };
    }
    return {
      valid: true,
      mediaCategory: 'mp4',
      sourceFormat: isMov ? 'mov' : 'mp4',
      canLocalPreview: false,
    };
  }

  if (!allowImages) {
    return {
      valid: false,
      message: `${name}: Static images cannot be added in this section. Allowed: ${allowedSummary}.`,
    };
  }

  if (!isGenericMime && mime.startsWith('video/')) {
    return { valid: false, message: `${name}: MIME "${mime}" does not match image content.` };
  }
  if (size > effectiveImageLimit) {
    return {
      valid: false,
      message: `${name} (${sizeLabel}): Exceeds the ${imageLimitMb} MB image upload limit.`,
    };
  }

  if (sig === 'heic') {
    const isHeif = ext === 'heif' || mime.includes('heif');
    return {
      valid: true,
      mediaCategory: 'image',
      sourceFormat: isHeif ? 'heif' : 'heic',
      canLocalPreview: false,
    };
  }

  return {
    valid: true,
    mediaCategory: 'image',
    sourceFormat: sig,
    canLocalPreview: true,
  };
};

/**
 * Renders an image File/Blob via createImageBitmap (EXIF-oriented) or <img> into a bounded canvas JPEG.
 * Used strictly when converting HEIC on Safari/iOS or downscaling an oversized fallback raster.
 */
const transcodeImageToCanvasJpg = async (file, { maxSide = MAX_CLIENT_CANVAS_SIDE, quality = 0.9 } = {}) => {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  let drawable = null;
  let srcWidth = 0;
  let srcHeight = 0;
  let bitmapToClose = null;
  let objectUrlToRevoke = '';

  try {
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        if (bitmap && bitmap.width > 0 && bitmap.height > 0) {
          drawable = bitmap;
          bitmapToClose = bitmap;
          srcWidth = bitmap.width;
          srcHeight = bitmap.height;
        }
      } catch {
        // Fallback to HTMLImageElement below
      }
    }

    if (!drawable) {
      objectUrlToRevoke = URL.createObjectURL(file);
      const img = await new Promise((resolve, reject) => {
        const el = new window.Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode unsupported in this browser.'));
        el.src = objectUrlToRevoke;
      });
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        drawable = img;
        srcWidth = img.naturalWidth;
        srcHeight = img.naturalHeight;
      }
    }

    if (!drawable || !srcWidth || !srcHeight) return null;

    const scale = Math.min(1, maxSide / Math.max(srcWidth, srcHeight));
    const targetW = Math.max(1, Math.round(srcWidth * scale));
    const targetH = Math.max(1, Math.round(srcHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(drawable, 0, 0, targetW, targetH);

    const blob = await new Promise((resolve) =>
      canvas.toBlob((result) => resolve(result), 'image/jpeg', quality)
    );
    // Free mobile Safari canvas memory immediately
    canvas.width = 0;
    canvas.height = 0;

    if (!blob || blob.size <= 0) return null;

    const baseName = String(file.name || 'photo').replace(/\.(heic|heif|jpg|jpeg|png|webp)$/i, '');
    const outFile = new File([blob], `${baseName || 'photo'}.jpg`, {
      type: 'image/jpeg',
      lastModified: file.lastModified || Date.now(),
    });
    return outFile;
  } catch {
    return null;
  } finally {
    if (bitmapToClose && typeof bitmapToClose.close === 'function') {
      try {
        bitmapToClose.close();
      } catch {}
    }
    if (objectUrlToRevoke) {
      try {
        URL.revokeObjectURL(objectUrlToRevoke);
      } catch {}
    }
  }
};

export const prepareUploadEntry = async (file, validationCheck) => {
  if (validationCheck.sourceFormat === 'heic' || validationCheck.sourceFormat === 'heif') {
    const convertedJpg = await transcodeImageToCanvasJpg(file, {
      maxSide: MAX_CLIENT_CANVAS_SIDE,
      quality: 0.9,
    });
    if (convertedJpg) {
      return {
        file: convertedJpg,
        mediaCategory: 'image',
        sourceFormat: 'jpg',
        canLocalPreview: true,
        wasClientConverted: true,
      };
    }
  }

  return {
    file,
    mediaCategory: validationCheck.mediaCategory,
    sourceFormat: validationCheck.sourceFormat,
    canLocalPreview: Boolean(validationCheck.canLocalPreview),
    wasClientConverted: false,
  };
};

export const sendFormDataWithProgress = (
  url,
  formData,
  token,
  onProgress,
  registerXhr,
  timeoutMs = 120000
) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    if (registerXhr) registerXhr(xhr);
    xhr.open('POST', url, true);
    xhr.timeout = timeoutMs;
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }
    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && typeof onProgress === 'function') {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };
    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText || '{}');
        resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, json });
      } catch {
        reject(new Error(`Invalid server response (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error('Network error while uploading media.'));
    xhr.ontimeout = () => reject(new Error('Upload timed out. Check your connection and retry.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    xhr.send(formData);
  });

const sendChunkToCloudinary = ({ uploadUrl, fields, chunkBlob, start, end, total, uploadId, onChunkProgress, registerXhr }) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    if (registerXhr) registerXhr(xhr);
    xhr.open('POST', uploadUrl, true);
    xhr.timeout = 240000;
    xhr.setRequestHeader('X-Unique-Upload-Id', uploadId);
    xhr.setRequestHeader('Content-Range', `bytes ${start}-${end - 1}/${total}`);
    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && typeof onChunkProgress === 'function') {
        const overallPct = Math.round(((start + evt.loaded) / total) * 100);
        onChunkProgress(Math.min(99, overallPct));
      }
    };
    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText || '{}');
        resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, json });
      } catch {
        reject(new Error(`Invalid chunk upload response (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error('Network error during chunked video upload.'));
    xhr.ontimeout = () => reject(new Error('Chunked video upload timed out.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));

    const fd = new FormData();
    Object.entries(fields || {}).forEach(([k, v]) => fd.append(k, String(v)));
    fd.append('file', chunkBlob);
    xhr.send(fd);
  });

const tryDirectCloudinaryUpload = async (
  entry,
  token,
  onProgress,
  registerXhr,
  { limitProfile = 'color', sectionCategory = '' } = {}
) => {
  const sigResp = await fetch(`${API_BASE_URL}/api/upload/cloudinary-signature`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      originalName: entry.file.name || 'media',
      mediaCategory: entry.mediaCategory,
      sourceFormat: entry.sourceFormat,
      size: entry.file.size,
      limitProfile,
      sectionCategory,
    }),
  });
  const sigJson = await sigResp.json().catch(() => ({}));
  if (!sigResp.ok) {
    throw new Error(sigJson?.message || 'Failed to prepare direct upload.');
  }
  if (!sigJson?.directUploadSupported) {
    return { supported: false };
  }

  let cloudResp;
  if (entry.mediaCategory === 'mp4' && entry.file.size > CLOUDINARY_STANDARD_UPLOAD_MAX_BYTES) {
    // Chunked Content-Range upload ONLY for >100MB videos when permitted by account
    const uploadId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const total = entry.file.size;
    for (let start = 0; start < total; start += CLOUDINARY_CHUNK_BYTES) {
      const end = Math.min(total, start + CLOUDINARY_CHUNK_BYTES);
      const chunkBlob = entry.file.slice(start, end);
      cloudResp = await sendChunkToCloudinary({
        uploadUrl: sigJson.uploadUrl,
        fields: sigJson.fields,
        chunkBlob,
        start,
        end,
        total,
        uploadId,
        onChunkProgress: onProgress,
        registerXhr,
      });
      if (!cloudResp.ok) break;
    }
  } else {
    const cloudForm = new FormData();
    Object.entries(sigJson.fields || {}).forEach(([k, v]) => {
      cloudForm.append(k, String(v));
    });
    cloudForm.append('file', entry.file);

    cloudResp = await sendFormDataWithProgress(
      sigJson.uploadUrl,
      cloudForm,
      '',
      onProgress,
      registerXhr,
      entry.mediaCategory === 'mp4' || entry.mediaCategory === 'gif' ? 240000 : 120000
    );
  }

  if (!cloudResp?.ok || !cloudResp?.json?.secure_url) {
    const rawCloudErr = String(cloudResp?.json?.error?.message || '');
    if (/file size too large/i.test(rawCloudErr) && /10485760/.test(rawCloudErr)) {
      const sizeMb = (Number(entry.file.size || 0) / (1024 * 1024)).toFixed(2).replace(/\.?0+$/, '');
      throw new Error(
        `${entry.file.name} (${sizeMb} MB): Exceeds the Cloudinary account's 10 MB image/GIF plan limit.`
      );
    }
    throw new Error(rawCloudErr || `${entry.file.name}: Cloud media upload failed.`);
  }

  const regResp = await fetch(`${API_BASE_URL}/api/upload/register-cloudinary`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      public_id: cloudResp.json.public_id,
      version: cloudResp.json.version,
      signature: cloudResp.json.signature,
      secure_url: cloudResp.json.secure_url,
      format: cloudResp.json.format,
      resource_type: cloudResp.json.resource_type,
      bytes: cloudResp.json.bytes,
      pages: cloudResp.json.pages,
      originalName: entry.originalName || entry.file.name || 'media',
      mediaCategory: entry.mediaCategory,
      limitProfile,
      sectionCategory,
    }),
  });
  const regJson = await regResp.json().catch(() => ({}));
  if (!regResp.ok || !regJson?.success || !regJson?.data?.url) {
    throw new Error(regJson?.message || `${entry.file.name}: Could not verify uploaded asset.`);
  }

  return { supported: true, data: regJson.data };
};

export async function uploadMediaFilesBatch({
  files,
  allowImages = true,
  allowGif = true,
  allowVideo = true,
  limitProfile = 'color',
  sectionCategory = '',
  maxImageBytes = null,
  maxGifBytes = null,
  maxVideoBytes = null,
  preferPerFileProgress = false,
  isDuplicateFingerprint = null,
  onProgress = null,
  onFileProgress = null,
  onStatusLabel = null,
  onRegisterXhr = null,
}) {
  const selectedFiles = Array.from(files || []);
  const rejectedErrors = [];
  const validEntries = [];
  const batchFingerprints = new Set();

  let effectiveImageLimit = maxImageBytes;
  let effectiveGifLimit = maxGifBytes;
  let effectiveVideoLimit = maxVideoBytes;
  if (
    String(limitProfile || '').toLowerCase() === 'live' &&
    (!effectiveImageLimit || !effectiveGifLimit || !effectiveVideoLimit)
  ) {
    const liveData = await fetchLiveUploadLimits();
    effectiveImageLimit = effectiveImageLimit || liveData.limits.imageMaxBytes;
    effectiveGifLimit = effectiveGifLimit || liveData.limits.gifMaxBytes;
    effectiveVideoLimit = effectiveVideoLimit || liveData.limits.videoMaxBytes;
  }

  const emitRawFileStatus = (fileState) => {
    if (typeof onFileProgress === 'function') {
      onFileProgress(fileState);
    }
  };

  const preValidated = [];
  for (let i = 0; i < selectedFiles.length; i += 1) {
    const rawFile = selectedFiles[i];
    const check = await validateMediaFileClient(rawFile, {
      allowImages,
      allowGif,
      allowVideo,
      limitProfile,
      maxImageBytes: effectiveImageLimit,
      maxGifBytes: effectiveGifLimit,
      maxVideoBytes: effectiveVideoLimit,
    });
    const trackId = `${Date.now()}-${i}-${rawFile.name || 'media'}`;
    if (!check.valid) {
      rejectedErrors.push(check.message);
      emitRawFileStatus({
        id: trackId,
        name: rawFile.name || 'media',
        size: Number(rawFile.size || 0),
        mediaCategory: rawFile.type?.startsWith('video/') ? 'mp4' : 'gif',
        pct: 0,
        status: 'error',
        statusText: check.message,
      });
      continue;
    }

    const fp = `${rawFile.name}:${rawFile.size}:${rawFile.lastModified}`;
    if (
      batchFingerprints.has(fp) ||
      (typeof isDuplicateFingerprint === 'function' && isDuplicateFingerprint(fp))
    ) {
      const dupMsg = `${rawFile.name}: Duplicate file skipped.`;
      rejectedErrors.push(dupMsg);
      emitRawFileStatus({
        id: trackId,
        name: rawFile.name || 'media',
        size: Number(rawFile.size || 0),
        mediaCategory: check.mediaCategory,
        pct: 0,
        status: 'error',
        statusText: dupMsg,
      });
      continue;
    }
    batchFingerprints.add(fp);
    preValidated.push({ rawFile, check, fp, trackId });
  }

  // Register initial per-file state before heavy work starts
  preValidated.forEach(({ rawFile, check, trackId }) => {
    emitRawFileStatus({
      id: trackId,
      name: rawFile.name || 'media',
      size: Number(rawFile.size || 0),
      mediaCategory: check.mediaCategory,
      pct: check.needsCompression ? 5 : 0,
      status: check.needsCompression ? 'compressing' : 'queued',
      statusText: check.needsCompression ? 'Preparing GIF compression...' : 'Queued for upload',
    });
  });

  for (const candidate of preValidated) {
    const { rawFile, check, fp, trackId } = candidate;
    let prepared;

    if (check.needsCompression && check.mediaCategory === 'gif') {
      const targetGifLimit = check.maxTargetBytes || effectiveGifLimit || MAX_UNIFIED_IMAGE_OR_GIF_BYTES;
      if (onStatusLabel) {
        onStatusLabel(`Optimizing ${rawFile.name} (${formatFileSizeLabel(rawFile.size)})...`);
      }

      const compResult = await compressGifIfNeeded(rawFile, {
        maxGifBytes: targetGifLimit,
        onStatus: (label) => {
          if (onStatusLabel) onStatusLabel(label);
          emitRawFileStatus({
            id: trackId,
            name: rawFile.name || 'animation.gif',
            size: Number(rawFile.size || 0),
            originalSize: Number(rawFile.size || 0),
            mediaCategory: 'gif',
            pct: 40,
            status: 'compressing',
            statusText: label,
          });
        },
        onProgress: (compPct) => {
          emitRawFileStatus({
            id: trackId,
            name: rawFile.name || 'animation.gif',
            size: Number(rawFile.size || 0),
            originalSize: Number(rawFile.size || 0),
            mediaCategory: 'gif',
            pct: compPct,
            status: 'compressing',
            statusText: `Compressing GIF (${compPct}%)...`,
          });
        },
      });

      if (!compResult.ok || !compResult.file) {
        const failMsg =
          compResult.message ||
          `${rawFile.name}: GIF remains larger than the allowed upload limit after optimization. Please select a smaller GIF.`;
        rejectedErrors.push(failMsg);
        emitRawFileStatus({
          id: trackId,
          name: rawFile.name || 'animation.gif',
          size: compResult.finalSize || Number(rawFile.size || 0),
          originalSize: Number(rawFile.size || 0),
          mediaCategory: 'gif',
          pct: 0,
          status: 'error',
          statusText: failMsg,
        });
        continue;
      }

      const verifiedCheck = await validateMediaFileClient(compResult.file, {
        allowImages: false,
        allowGif: true,
        allowVideo: false,
        allowGifCompression: false,
        limitProfile,
        maxGifBytes: targetGifLimit,
      });
      if (!verifiedCheck.valid) {
        const failMsg =
          verifiedCheck.message ||
          `${rawFile.name}: Compressed GIF still failed validation. Please select a smaller GIF.`;
        rejectedErrors.push(failMsg);
        emitRawFileStatus({
          id: trackId,
          name: rawFile.name || 'animation.gif',
          size: compResult.file.size,
          originalSize: Number(rawFile.size || 0),
          mediaCategory: 'gif',
          pct: 0,
          status: 'error',
          statusText: failMsg,
        });
        continue;
      }

      prepared = {
        file: compResult.file,
        mediaCategory: 'gif',
        sourceFormat: 'gif',
        canLocalPreview: true,
        wasClientConverted: false,
        wasCompressed: true,
        originalSize: rawFile.size,
        compressedSize: compResult.file.size,
        compressionPassLabel: compResult.passLabel || '',
      };

      emitRawFileStatus({
        id: trackId,
        name: rawFile.name || compResult.file.name || 'animation.gif',
        size: compResult.file.size,
        originalSize: rawFile.size,
        compressedSize: compResult.file.size,
        wasCompressed: true,
        mediaCategory: 'gif',
        pct: 100,
        status: 'uploading',
        statusText: `Compressed ${formatFileSizeLabel(rawFile.size)} → ${formatFileSizeLabel(compResult.file.size)} · Ready`,
      });
    } else {
      prepared = await prepareUploadEntry(rawFile, check);
    }

    validEntries.push({
      ...prepared,
      trackId,
      fingerprint: fp,
      originalName: rawFile.name || prepared.file.name || 'media',
    });
  }

  if (validEntries.length === 0) {
    return {
      uploadedEntries: [],
      errors: rejectedErrors,
      hasUploadFailure: false,
    };
  }

  const emitFileProgress = (entry, pct, status = 'uploading', customStatusText = '') => {
    if (typeof onFileProgress === 'function') {
      const compressedPrefix = entry.wasCompressed
        ? `Compressed ${formatFileSizeLabel(entry.originalSize)} → ${formatFileSizeLabel(entry.file.size)} · `
        : '';
      const defaultStatusText =
        status === 'done'
          ? `${compressedPrefix}Uploaded`
          : status === 'error'
          ? customStatusText || 'Upload failed'
          : `${compressedPrefix}${pct}%`;
      onFileProgress({
        id: entry.trackId,
        name: entry.originalName,
        size: entry.file.size,
        originalSize: entry.originalSize || entry.file.size,
        compressedSize: entry.compressedSize || entry.file.size,
        wasCompressed: Boolean(entry.wasCompressed),
        mediaCategory: entry.mediaCategory,
        pct,
        status,
        statusText: customStatusText || defaultStatusText,
      });
    }
  };
  validEntries.forEach((entry) =>
    emitFileProgress(
      entry,
      entry.wasCompressed ? 10 : 0,
      entry.wasCompressed ? 'uploading' : 'queued'
    )
  );

  const token =
    typeof window !== 'undefined' ? localStorage.getItem('veyncore_token') || '' : '';
  const totalBatchBytes = validEntries.reduce((sum, item) => sum + Number(item.file.size || 0), 0);

  const uploadedEntries = [];
  const errors = [...rejectedErrors];

  const uploadQuery = new URLSearchParams();
  if (limitProfile) uploadQuery.set('limitProfile', limitProfile);
  if (sectionCategory) uploadQuery.set('sectionCategory', sectionCategory);
  const querySuffix = uploadQuery.toString() ? `?${uploadQuery.toString()}` : '';

  const useBatchEndpoint = !preferPerFileProgress && totalBatchBytes <= SINGLE_REQUEST_BATCH_LIMIT;

  if (useBatchEndpoint) {
    if (onStatusLabel) onStatusLabel(`Uploading ${validEntries.length} file(s)...`);
    const batchForm = new FormData();
    validEntries.forEach((entry) => batchForm.append('files', entry.file));

    try {
      const resp = await sendFormDataWithProgress(
        `${API_BASE_URL}/api/upload/unified${querySuffix}`,
        batchForm,
        token,
        (batchPct) => {
          if (typeof onProgress === 'function') onProgress(batchPct);
          validEntries.forEach((entry) => emitFileProgress(entry, batchPct, 'uploading'));
        },
        onRegisterXhr
      );

      if (resp.status === 413) {
        // Retry individually via direct signed Cloudinary upload if proxy rejected batch payload
        for (let i = 0; i < validEntries.length; i += 1) {
          const entry = validEntries[i];
          emitFileProgress(entry, 5, 'uploading');
          try {
            const directResult = await tryDirectCloudinaryUpload(
              entry,
              token,
              (p) => emitFileProgress(entry, p, 'uploading'),
              onRegisterXhr,
              { limitProfile, sectionCategory }
            );
            if (directResult.supported && directResult.data?.url) {
              emitFileProgress(entry, 100, 'done');
              uploadedEntries.push({
                asset: directResult.data,
                fingerprint: entry.fingerprint,
                localFile: entry.file,
                canLocalPreview: entry.canLocalPreview,
                wasCompressed: Boolean(entry.wasCompressed),
                originalSize: entry.originalSize || entry.file.size,
                compressedSize: entry.file.size,
              });
            } else {
              const limitErr = `${entry.originalName}: Exceeds server upload size limit.`;
              emitFileProgress(entry, 0, 'error', limitErr);
              errors.push(limitErr);
            }
          } catch (fallbackErr) {
            const fbErr = `${entry.originalName}: ${fallbackErr?.message || 'Upload failed.'}`;
            emitFileProgress(entry, 0, 'error', fbErr);
            errors.push(fbErr);
          }
        }
      } else {
        const assets = Array.isArray(resp.json?.uploaded) ? resp.json.uploaded : [];
        if (Array.isArray(resp.json?.failed)) {
          for (const failItem of resp.json.failed) {
            errors.push(failItem.message || `${failItem.filename}: Upload failed.`);
          }
        }
        if (!resp.ok && assets.length === 0) {
          validEntries.forEach((entry) => emitFileProgress(entry, 0, 'error'));
          throw new Error(resp.json?.message || 'Batch media upload failed.');
        }

        const matched = new Set();
        for (const asset of assets) {
          let matchIdx = validEntries.findIndex(
            (v, idx) =>
              !matched.has(idx) &&
              (asset.originalName === v.file.name || asset.originalName === v.originalName)
          );
          if (matchIdx < 0) {
            matchIdx = validEntries.findIndex((_, idx) => !matched.has(idx));
          }
          const entry = matchIdx >= 0 ? validEntries[matchIdx] : null;
          if (matchIdx >= 0) matched.add(matchIdx);
          if (entry) emitFileProgress(entry, 100, 'done');

          if (asset?.url) {
            uploadedEntries.push({
              asset,
              fingerprint: entry?.fingerprint || '',
              localFile: entry?.file || null,
              canLocalPreview: Boolean(entry?.canLocalPreview),
              wasCompressed: Boolean(entry?.wasCompressed),
              originalSize: entry?.originalSize || entry?.file?.size || 0,
              compressedSize: entry?.file?.size || 0,
            });
          }
        }
      }
    } catch (batchErr) {
      validEntries.forEach((entry) => emitFileProgress(entry, 0, 'error'));
      errors.push(batchErr?.message || 'Upload failed.');
    }
  } else {
    for (let i = 0; i < validEntries.length; i += 1) {
      const entry = validEntries[i];
      if (onStatusLabel) {
        onStatusLabel(`Uploading ${i + 1} of ${validEntries.length}: ${entry.originalName}`);
      }
      emitFileProgress(entry, 5, 'uploading');
      const onFilePct = (filePct) => {
        emitFileProgress(entry, Math.max(5, filePct), 'uploading');
        if (typeof onProgress === 'function') {
          onProgress(Math.round(((i + filePct / 100) / validEntries.length) * 100));
        }
      };

      try {
        let assetData = null;

        if (entry.file.size > SINGLE_REQUEST_BATCH_LIMIT) {
          const directResult = await tryDirectCloudinaryUpload(
            entry,
            token,
            onFilePct,
            onRegisterXhr,
            { limitProfile, sectionCategory }
          );
          if (directResult.supported && directResult.data?.url) {
            assetData = directResult.data;
          }
        }

        if (!assetData) {
          // If no direct Cloudinary and static raster > 3.5MB, safely compress fallback so serverless proxies never 413
          let fileToSend = entry.file;
          if (
            fileToSend.size > SINGLE_REQUEST_BATCH_LIMIT &&
            entry.mediaCategory === 'image' &&
            entry.sourceFormat !== 'heic' &&
            entry.sourceFormat !== 'heif'
          ) {
            const resized = await transcodeImageToCanvasJpg(fileToSend, {
              maxSide: MAX_CLIENT_CANVAS_SIDE,
              quality: 0.88,
            });
            if (resized && resized.size < fileToSend.size) {
              fileToSend = resized;
            }
          }

          const singleForm = new FormData();
          singleForm.append('image', fileToSend);
          const singleQuery = new URLSearchParams({ unified: 'true' });
          if (limitProfile) singleQuery.set('limitProfile', limitProfile);
          if (sectionCategory) singleQuery.set('sectionCategory', sectionCategory);
          const resp = await sendFormDataWithProgress(
            `${API_BASE_URL}/api/upload?${singleQuery.toString()}`,
            singleForm,
            token,
            onFilePct,
            onRegisterXhr,
            entry.mediaCategory === 'mp4' || entry.mediaCategory === 'gif' ? 180000 : 120000
          );

          if (resp.status === 413) {
            const fallbackDirect = await tryDirectCloudinaryUpload(
              entry,
              token,
              onFilePct,
              onRegisterXhr,
              { limitProfile, sectionCategory }
            );
            if (fallbackDirect.supported && fallbackDirect.data?.url) {
              assetData = fallbackDirect.data;
            } else {
              throw new Error(`${entry.originalName}: Exceeds server upload size limit.`);
            }
          } else if (resp.ok && resp.json?.success && resp.json?.data?.url) {
            assetData = resp.json.data;
          } else {
            throw new Error(
              resp.json?.message || `${entry.originalName}: Server rejected file upload.`
            );
          }
        }

        if (assetData?.url) {
          emitFileProgress(entry, 100, 'done');
          uploadedEntries.push({
            asset: assetData,
            fingerprint: entry.fingerprint,
            localFile: entry.file,
            canLocalPreview: entry.canLocalPreview,
            wasCompressed: Boolean(entry.wasCompressed),
            originalSize: entry.originalSize || entry.file.size,
            compressedSize: entry.file.size,
          });
        }
      } catch (singleErr) {
        const rawErrMsg = String(singleErr?.message || 'Upload failed.');
        const hasNamePrefix =
          entry.originalName &&
          rawErrMsg.toLowerCase().startsWith(entry.originalName.toLowerCase());
        const formattedErr = hasNamePrefix ? rawErrMsg : `${entry.originalName}: ${rawErrMsg}`;
        emitFileProgress(entry, 0, 'error', formattedErr);
        errors.push(formattedErr);
      }
    }
  }

  return {
    uploadedEntries,
    errors,
    hasUploadFailure: uploadedEntries.length === 0 && errors.length > rejectedErrors.length,
  };
}
