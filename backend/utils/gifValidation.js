import dns from 'node:dns/promises';
import net from 'node:net';
import Media from '../models/media.model.js';
import cloudinary, { isCloudinaryConfigured } from '../config/cloudinary.js';

const NON_GIF_EXTENSION_RE = /\.(mp4|webm|mov|m4v|avi|mkv|ogv|jpg|jpeg|png|webp|svg|avif|bmp|ico|heic|heif)$/i;
const UNSUPPORTED_PRODUCT_MEDIA_EXT_RE = /\.(webm|mov|m4v|avi|mkv|ogv|jpg|jpeg|png|webp|svg|avif|bmp|ico|heic|heif)$/i;
const CLOUDINARY_NON_GIF_FORMAT_RE = /(?:^|[\/,])f_(?:mp4|webm|mov|jpg|jpeg|png|webp|avif|svg|auto)(?:$|[\/,])/i;
const CLOUDINARY_GIF_FORMAT_RE = /(?:^|[\/,])f_gif(?:$|[\/,])/i;
const CLOUDINARY_MP4_FORMAT_RE = /(?:^|[\/,])f_mp4(?:$|[\/,])/i;

const MP4_COMPATIBLE_BRANDS = new Set([
  'isom',
  'iso2',
  'iso3',
  'iso4',
  'iso5',
  'iso6',
  'mp41',
  'mp42',
  'avc1',
  'hvc1',
  'hev1',
  'm4v ',
  'f4v ',
  'msnv',
  'ndas',
  'ndsc',
  'dash',
]);

const HEIC_COMPATIBLE_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'hevm',
  'hevs',
  'mif1',
  'msf1',
]);

const QUICKTIME_CONTAINER_ATOMS = new Set(['ftyp', 'wide', 'free', 'skip', 'mdat', 'moov', 'pnot']);

const GENERIC_BINARY_MIMES = new Set(['', 'application/octet-stream', 'binary/octet-stream']);

const formatBytesLabel = (bytes = 0) => {
  const num = Number(bytes || 0);
  if (!Number.isFinite(num) || num <= 0) return '0 B';
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1).replace(/\.0$/, '')} KB`;
  return `${(num / (1024 * 1024)).toFixed(2).replace(/\.?0+$/, '')} MB`;
};

export const MAX_IMAGE_OR_GIF_BYTES = 10 * 1024 * 1024;
export const MAX_MP4_BYTES = 15 * 1024 * 1024;
export const MAX_UNIFIED_IMAGE_OR_GIF_BYTES = 10 * 1024 * 1024;
export const MAX_UNIFIED_VIDEO_BYTES = 100 * 1024 * 1024;

export const resolveUploadLimits = (limitProfile = 'color', liveLimits = null) => {
  const mode = String(limitProfile || 'color').toLowerCase();
  const isLiveOrUnified = mode === 'unified' || mode === 'live';
  const liveImageMax =
    Number(liveLimits?.imageMaxBytes) > 0 ? Number(liveLimits.imageMaxBytes) : MAX_IMAGE_OR_GIF_BYTES;
  const liveGifMax =
    Number(liveLimits?.gifMaxBytes) > 0 ? Number(liveLimits.gifMaxBytes) : liveImageMax;
  const liveVideoMax =
    Number(liveLimits?.videoMaxBytes) > 0 ? Number(liveLimits.videoMaxBytes) : MAX_UNIFIED_VIDEO_BYTES;

  const maxImageBytes = isLiveOrUnified ? liveImageMax : Math.min(MAX_IMAGE_OR_GIF_BYTES, liveImageMax);
  const maxGifBytes = isLiveOrUnified ? liveGifMax : Math.min(MAX_IMAGE_OR_GIF_BYTES, liveGifMax);
  const maxVideoBytes = isLiveOrUnified ? liveVideoMax : Math.min(MAX_MP4_BYTES, liveVideoMax);

  return {
    isUnified: isLiveOrUnified,
    maxImageBytes,
    maxGifBytes,
    maxVideoBytes,
    imageLimitLabel: formatBytesLabel(maxImageBytes),
    gifLimitLabel: formatBytesLabel(maxGifBytes),
    videoLimitLabel: formatBytesLabel(maxVideoBytes),
  };
};

export const isValidJpgSignature = (buf) => {
  if (!Buffer.isBuffer(buf) || buf.length < 3) return false;
  return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
};

export const isValidPngSignature = (buf) => {
  if (!Buffer.isBuffer(buf) || buf.length < 8) return false;
  return (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  );
};

export const isValidWebpSignature = (buf) => {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return false;
  return (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  );
};

export const isValidGifSignature = (buf) => {
  if (!Buffer.isBuffer(buf) || buf.length < 6) return false;
  const header = buf.subarray(0, 6).toString('ascii');
  return header === 'GIF87a' || header === 'GIF89a';
};

const readFtypBrands = (buf) => {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  const boxSize = buf.readUInt32BE(0);
  const boxType = buf.subarray(4, 8).toString('ascii');
  if (boxType !== 'ftyp' || boxSize < 12) return null;

  const inspectLimit = Math.min(buf.length, Math.max(16, boxSize));
  const majorBrand = buf.subarray(8, 12).toString('ascii').toLowerCase();
  const brands = new Set([majorBrand]);

  for (let offset = 16; offset + 4 <= inspectLimit; offset += 4) {
    brands.add(buf.subarray(offset, offset + 4).toString('ascii').toLowerCase());
  }
  return { majorBrand, brands };
};

export const isValidHeicSignature = (buf) => {
  const ftyp = readFtypBrands(buf);
  if (!ftyp) return false;
  for (const brand of ftyp.brands) {
    if (HEIC_COMPATIBLE_BRANDS.has(brand)) return true;
  }
  return false;
};

export const isValidMp4Signature = (buf) => {
  const ftyp = readFtypBrands(buf);
  if (!ftyp) return false;
  for (const brand of ftyp.brands) {
    if (MP4_COMPATIBLE_BRANDS.has(brand)) return true;
  }
  return false;
};

export const isValidMovSignature = (buf) => {
  if (!Buffer.isBuffer(buf) || buf.length < 8) return false;
  const ftyp = readFtypBrands(buf);
  if (ftyp) {
    if (ftyp.brands.has('qt  ')) return true;
    for (const brand of ftyp.brands) {
      if (MP4_COMPATIBLE_BRANDS.has(brand)) return true;
    }
    return false;
  }
  const boxSize = buf.readUInt32BE(0);
  const atomType = buf.subarray(4, 8).toString('ascii');
  return boxSize >= 8 && QUICKTIME_CONTAINER_ATOMS.has(atomType);
};

export const detectUnifiedSignatureFromBuffer = (buf) => {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return '';
  if (isValidGifSignature(buf)) return 'gif';
  if (isValidJpgSignature(buf)) return 'jpg';
  if (isValidPngSignature(buf)) return 'png';
  if (isValidWebpSignature(buf)) return 'webp';
  if (isValidHeicSignature(buf)) return 'heic';
  const ftyp = readFtypBrands(buf);
  if (ftyp?.brands.has('qt  ')) return 'mov';
  if (isValidMp4Signature(buf)) return 'mp4';
  if (isValidMovSignature(buf)) return 'mov';
  return '';
};

/**
 * Validates and classifies an uploaded product media buffer using magic bytes, extension, MIME, and size.
 * Supports JPG, JPEG, PNG, WEBP, HEIC, HEIF (15MB max), GIF (15MB max), and MP4, MOV (50MB max).
 */
export const inspectUnifiedMediaBuffer = (
  file,
  { limitProfile = 'color', allowedCategories = null, liveLimits = null } = {}
) => {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    return { valid: false, message: 'Empty or unreadable file.' };
  }

  const limits = resolveUploadLimits(limitProfile, liveLimits);
  const allowedSet =
    Array.isArray(allowedCategories) && allowedCategories.length > 0
      ? new Set(allowedCategories.map((c) => String(c || '').toLowerCase()))
      : null;

  const originalName = String(file.originalname || 'file');
  const dotIdx = originalName.lastIndexOf('.');
  const rawExt = dotIdx >= 0 ? originalName.slice(dotIdx + 1).toLowerCase() : '';
  const mime = String(file.mimetype || '').toLowerCase().split(';')[0].trim();
  const size = Number(file.size ?? file.buffer.length ?? 0);

  const detectedSig = detectUnifiedSignatureFromBuffer(file.buffer);
  if (!detectedSig) {
    return {
      valid: false,
      message: `${originalName}: Unsupported or invalid media content. Allowed: JPG, JPEG, PNG, WEBP, HEIC, HEIF, GIF, MP4, MOV.`,
    };
  }

  // Reject explicit non-generic MIME spoofing (e.g. text/html or application/pdf pretending to be media)
  const isGenericMime = GENERIC_BINARY_MIMES.has(mime);
  if (
    !isGenericMime &&
    !mime.startsWith('image/') &&
    !mime.startsWith('video/')
  ) {
    return {
      valid: false,
      message: `${originalName}: Unsupported MIME type "${mime}".`,
    };
  }

  // Enforce strict category boundary so PNG/JPG cannot masquerade as .gif and images cannot masquerade as .mp4/.mov
  const expectsGif = rawExt === 'gif' || mime === 'image/gif' || mime === 'image/x-gif';
  const expectsVideo = rawExt === 'mp4' || rawExt === 'mov' || mime.startsWith('video/');
  const expectsStaticImage =
    ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'].includes(rawExt) ||
    (!isGenericMime && mime.startsWith('image/') && mime !== 'image/gif' && mime !== 'image/x-gif');

  if (expectsGif && detectedSig !== 'gif') {
    return {
      valid: false,
      message: `${originalName}: File content is not a valid GIF image (invalid signature).`,
    };
  }
  if (expectsVideo && detectedSig !== 'mp4' && detectedSig !== 'mov') {
    return {
      valid: false,
      message: `${originalName}: File content is not a valid MP4 or MOV video.`,
    };
  }
  if (expectsStaticImage && (detectedSig === 'gif' || detectedSig === 'mp4' || detectedSig === 'mov')) {
    return {
      valid: false,
      message: `${originalName}: File content does not match a static image format.`,
    };
  }

  if (detectedSig === 'gif') {
    if (allowedSet && !allowedSet.has('gif')) {
      return {
        valid: false,
        message: `${originalName}: GIF files are not accepted in this upload section.`,
      };
    }
    if (!isGenericMime && mime !== 'image/gif' && mime !== 'image/x-gif') {
      return {
        valid: false,
        message: `${originalName}: Invalid MIME type "${mime}" for GIF file.`,
      };
    }
    if (size > limits.maxGifBytes) {
      return {
        valid: false,
        message: `${originalName} (${formatBytesLabel(size)}): GIF size exceeds the ${limits.gifLimitLabel} limit.`,
      };
    }
    return {
      valid: true,
      mediaCategory: 'gif',
      mediaType: 'gif',
      sourceFormat: 'gif',
      format: 'gif',
      ext: '.gif',
      storedMime: 'image/gif',
      resourceType: 'image',
      needsHeicConversion: false,
      needsMovConversion: false,
    };
  }

  const isVideoContainer = detectedSig === 'mp4' || detectedSig === 'mov';
  if (isVideoContainer) {
    if (allowedSet && !allowedSet.has('mp4') && !allowedSet.has('video')) {
      return {
        valid: false,
        message: `${originalName}: Video files (MP4/MOV) are not accepted in this upload section.`,
      };
    }
    const wantsMov =
      detectedSig === 'mov' ||
      rawExt === 'mov' ||
      mime === 'video/quicktime' ||
      mime === 'video/x-quicktime';

    if (
      !isGenericMime &&
      !new Set(['video/mp4', 'application/mp4', 'video/quicktime', 'video/x-quicktime']).has(mime)
    ) {
      return {
        valid: false,
        message: `${originalName}: Unsupported video MIME type "${mime}". Allowed: MP4, MOV.`,
      };
    }
    if (size > limits.maxVideoBytes) {
      return {
        valid: false,
        message: `${originalName} (${formatBytesLabel(size)}): Video size exceeds the ${limits.videoLimitLabel} limit.`,
      };
    }
    return {
      valid: true,
      mediaCategory: 'mp4',
      mediaType: 'mp4',
      sourceFormat: wantsMov ? 'mov' : 'mp4',
      format: 'mp4',
      ext: wantsMov ? '.mov' : '.mp4',
      storedMime: wantsMov ? 'video/quicktime' : 'video/mp4',
      resourceType: 'video',
      needsHeicConversion: false,
      needsMovConversion: wantsMov,
    };
  }

  // Static images (JPG, JPEG, PNG, WEBP, HEIC, HEIF)
  if (allowedSet && !allowedSet.has('image')) {
    return {
      valid: false,
      message: `${originalName}: Static image files are not accepted in this upload section.`,
    };
  }
  if (!isGenericMime && mime.startsWith('video/')) {
    return {
      valid: false,
      message: `${originalName}: Video MIME "${mime}" does not match image content.`,
    };
  }

  if (size > limits.maxImageBytes) {
    return {
      valid: false,
      message: `${originalName} (${formatBytesLabel(size)}): Image size exceeds the ${limits.imageLimitLabel} limit.`,
    };
  }

  if (detectedSig === 'heic') {
    const isHeif = rawExt === 'heif' || mime.includes('heif');
    return {
      valid: true,
      mediaCategory: 'image',
      mediaType: '',
      sourceFormat: isHeif ? 'heif' : 'heic',
      format: 'jpg',
      ext: isHeif ? '.heif' : '.heic',
      storedMime: isHeif ? 'image/heif' : 'image/heic',
      resourceType: 'image',
      needsHeicConversion: true,
      needsMovConversion: false,
    };
  }

  const staticFormat = detectedSig === 'png' ? 'png' : detectedSig === 'webp' ? 'webp' : 'jpg';
  const staticExt = staticFormat === 'jpg' && rawExt === 'jpeg' ? '.jpeg' : `.${staticFormat}`;
  const staticMime =
    staticFormat === 'png'
      ? 'image/png'
      : staticFormat === 'webp'
      ? 'image/webp'
      : 'image/jpeg';

  return {
    valid: true,
    mediaCategory: 'image',
    mediaType: '',
    sourceFormat: staticFormat,
    format: staticFormat,
    ext: staticExt,
    storedMime: staticMime,
    resourceType: 'image',
    needsHeicConversion: false,
    needsMovConversion: false,
  };
};

/**
 * Splits any mixed product media URL arrays safely into existing product schema fields
 * without duplicates, keeping static images in `images`/`thumbnail` and GIF/MP4 in `productGif`/`productMedia`.
 */
export const normalizeProductMediaClassification = ({
  images = [],
  thumbnail = '',
  productGif = '',
  productMediaType = '',
  productMedia = [],
} = {}) => {
  const staticImages = [];
  const seenStatic = new Set();
  const extraMedia = [];
  const seenMedia = new Set();

  const pushStatic = (url) => {
    const clean = typeof url === 'string' ? url.trim() : '';
    if (!clean || seenStatic.has(clean)) return;
    seenStatic.add(clean);
    staticImages.push(clean);
  };

  const pushDynamic = (url, explicitType = '') => {
    const clean = typeof url === 'string' ? url.trim() : '';
    if (!clean || seenMedia.has(clean)) return;
    const detectedType = isMp4UrlIndicator(clean)
      ? 'mp4'
      : hasGifUrlIndicator(clean)
      ? 'gif'
      : explicitType === 'mp4'
      ? 'mp4'
      : 'gif';
    seenMedia.add(clean);
    extraMedia.push({ url: clean, mediaType: detectedType });
  };

  const routeAnyUrl = (url, explicitType = '') => {
    const clean = typeof url === 'string' ? url.trim() : '';
    if (!clean) return;
    if (isMp4UrlIndicator(clean)) {
      pushDynamic(clean, 'mp4');
    } else if (hasGifUrlIndicator(clean)) {
      pushDynamic(clean, 'gif');
    } else {
      pushStatic(clean);
    }
  };

  if (typeof thumbnail === 'string' && thumbnail.trim()) {
    routeAnyUrl(thumbnail.trim());
  }
  if (Array.isArray(images)) {
    for (const img of images) {
      routeAnyUrl(img);
    }
  }
  if (typeof productGif === 'string' && productGif.trim()) {
    pushDynamic(productGif.trim(), productMediaType);
  }
  if (Array.isArray(productMedia)) {
    for (const entry of productMedia) {
      const u = typeof entry === 'string' ? entry : entry?.url;
      const t = typeof entry === 'object' && entry ? entry.mediaType : '';
      if (u && typeof u === 'string' && u.trim()) {
        pushDynamic(u.trim(), t);
      }
    }
  }

  const primaryMedia = extraMedia[0] || null;
  const remainingMedia = extraMedia.slice(1);

  return {
    images: staticImages,
    thumbnail: staticImages[0] || '',
    productGif: primaryMedia ? primaryMedia.url : '',
    productMediaType: primaryMedia ? primaryMedia.mediaType : '',
    productMedia: remainingMedia,
  };
};

export const isValidGifDataUri = (value = '') => {
  const s = String(value || '').trim();
  const match = s.match(/^data:image\/gif(?:;charset=[^;,]+)?;base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return false;
  try {
    const sampleB64 = match[1].slice(0, 24);
    const decoded = Buffer.from(sampleB64, 'base64');
    return isValidGifSignature(decoded);
  } catch {
    return false;
  }
};

export const isValidMp4DataUri = (value = '') => {
  const s = String(value || '').trim();
  const match = s.match(/^data:video\/mp4(?:;charset=[^;,]+)?;base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return false;
  try {
    const sampleB64 = match[1].slice(0, 96);
    const decoded = Buffer.from(sampleB64, 'base64');
    return isValidMp4Signature(decoded);
  } catch {
    return false;
  }
};

export const parseCloudinaryAssetUrl = (rawUrl = '') => {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (!/(^|\.)cloudinary\.com$/i.test(u.hostname)) return null;

    const parts = u.pathname.split('/').filter(Boolean);
    const uploadIdx = parts.findIndex((seg) => seg === 'upload' || seg === 'authenticated' || seg === 'private');
    if (uploadIdx < 2) return null;

    const cloudName = parts[0];
    const resourceType = parts[1];
    const afterUpload = parts.slice(uploadIdx + 1);
    if (afterUpload.length === 0) return null;

    const versionIdx = afterUpload.findIndex((seg) => /^v\d+$/.test(seg));
    const transformSegs = versionIdx > 0 ? afterUpload.slice(0, versionIdx) : [];
    const assetSegs = versionIdx >= 0 ? afterUpload.slice(versionIdx + 1) : afterUpload;
    if (assetSegs.length === 0) return null;

    const lastSeg = assetSegs[assetSegs.length - 1];
    const dotIdx = lastSeg.lastIndexOf('.');
    const ext = dotIdx > 0 ? lastSeg.slice(dotIdx + 1).toLowerCase() : '';
    const lastWithoutExt = dotIdx > 0 ? lastSeg.slice(0, dotIdx) : lastSeg;
    const publicId = [...assetSegs.slice(0, -1), lastWithoutExt].join('/');

    return {
      cloudName,
      resourceType,
      transformString: transformSegs.join('/'),
      ext,
      publicId,
      queryFormat: (u.searchParams.get('format') || u.searchParams.get('f') || '').toLowerCase(),
    };
  } catch {
    return null;
  }
};

export const isExplicitNonGifUrl = (rawUrl = '') => {
  const s = String(rawUrl || '').trim();
  if (!s || s.startsWith('data:image/gif;')) return false;
  if (/^data:(?!image\/gif\b)/i.test(s)) return true;

  const cloudInfo = parseCloudinaryAssetUrl(s);
  if (cloudInfo) {
    if (cloudInfo.resourceType === 'video' || cloudInfo.resourceType === 'raw') {
      return true;
    }
    if (cloudInfo.ext && cloudInfo.ext !== 'gif') {
      if (!CLOUDINARY_GIF_FORMAT_RE.test(cloudInfo.transformString)) {
        return true;
      }
    }
    if (CLOUDINARY_NON_GIF_FORMAT_RE.test(cloudInfo.transformString)) {
      return true;
    }
  }

  try {
    const u = new URL(s, 'http://localhost');
    const cleanPath = (u.pathname || '').toLowerCase();
    if (NON_GIF_EXTENSION_RE.test(cleanPath)) {
      if (!cloudInfo || !CLOUDINARY_GIF_FORMAT_RE.test(cloudInfo.transformString)) {
        return true;
      }
    }
    const qFmt = (u.searchParams.get('format') || u.searchParams.get('f') || '').toLowerCase();
    if (qFmt && qFmt !== 'gif') {
      return true;
    }
  } catch {
    if (NON_GIF_EXTENSION_RE.test(s.split(/[?#]/)[0])) return true;
  }

  return false;
};

export const isMp4UrlIndicator = (rawUrl = '') => {
  const s = String(rawUrl || '').trim();
  if (!s) return false;
  if (s.startsWith('data:video/mp4;')) return true;

  const cloudInfo = parseCloudinaryAssetUrl(s);
  if (cloudInfo) {
    if (cloudInfo.resourceType === 'video') {
      if (cloudInfo.ext === 'mp4' || CLOUDINARY_MP4_FORMAT_RE.test(cloudInfo.transformString) || cloudInfo.queryFormat === 'mp4') {
        return true;
      }
    }
    if (CLOUDINARY_MP4_FORMAT_RE.test(cloudInfo.transformString)) {
      return true;
    }
  }

  try {
    const u = new URL(s, 'http://localhost');
    const cleanPath = (u.pathname || '').toLowerCase();
    if (cleanPath.endsWith('.mp4')) return true;
    const qFmt = (u.searchParams.get('format') || u.searchParams.get('f') || '').toLowerCase();
    if (qFmt === 'mp4') return true;
  } catch {
    return /(\.mp4(\?|#|$)|[?&](?:format|f)=mp4\b)/i.test(s);
  }

  return false;
};

export const isUnsupportedProductMediaUrl = (rawUrl = '') => {
  const s = String(rawUrl || '').trim();
  if (!s) return false;
  if (s.startsWith('data:')) {
    return !/^data:(?:image\/gif|video\/mp4)\b/i.test(s);
  }

  const cloudInfo = parseCloudinaryAssetUrl(s);
  if (cloudInfo) {
    if (cloudInfo.resourceType === 'raw') return true;
    const hasGifTransform = CLOUDINARY_GIF_FORMAT_RE.test(cloudInfo.transformString);
    const hasMp4Transform = CLOUDINARY_MP4_FORMAT_RE.test(cloudInfo.transformString);
    if (cloudInfo.ext && cloudInfo.ext !== 'gif' && cloudInfo.ext !== 'mp4' && !hasGifTransform && !hasMp4Transform) {
      return true;
    }
    if (
      /(?:^|[\/,])f_(?:webm|mov|jpg|jpeg|png|webp|avif|svg)(?:$|[\/,])/i.test(cloudInfo.transformString) &&
      !hasGifTransform &&
      !hasMp4Transform
    ) {
      return true;
    }
  }

  try {
    const u = new URL(s, 'http://localhost');
    const cleanPath = (u.pathname || '').toLowerCase();
    if (UNSUPPORTED_PRODUCT_MEDIA_EXT_RE.test(cleanPath)) {
      if (!cloudInfo || (!CLOUDINARY_GIF_FORMAT_RE.test(cloudInfo.transformString) && !CLOUDINARY_MP4_FORMAT_RE.test(cloudInfo.transformString))) {
        return true;
      }
    }
    const qFmt = (u.searchParams.get('format') || u.searchParams.get('f') || '').toLowerCase();
    if (qFmt && qFmt !== 'gif' && qFmt !== 'mp4') {
      return true;
    }
  } catch {
    if (UNSUPPORTED_PRODUCT_MEDIA_EXT_RE.test(s.split(/[?#]/)[0])) return true;
  }

  return false;
};

export const hasGifUrlIndicator = (rawUrl = '') => {
  const s = String(rawUrl || '').trim();
  if (!s) return false;
  if (isValidGifDataUri(s)) return true;
  if (isExplicitNonGifUrl(s)) return false;

  const cloudInfo = parseCloudinaryAssetUrl(s);
  if (cloudInfo) {
    if (cloudInfo.resourceType === 'image') {
      if (cloudInfo.ext === 'gif') return true;
      if (CLOUDINARY_GIF_FORMAT_RE.test(cloudInfo.transformString)) return true;
      if (cloudInfo.queryFormat === 'gif') return true;
    }
    return false;
  }

  try {
    const u = new URL(s, 'http://localhost');
    const cleanPath = (u.pathname || '').toLowerCase();
    if (cleanPath.endsWith('.gif')) return true;
    const qFmt = (u.searchParams.get('format') || u.searchParams.get('f') || '').toLowerCase();
    if (qFmt === 'gif') return true;
  } catch {
    return /(\.gif(\?|#|$)|[?&](?:format|f)=gif\b)/i.test(s);
  }

  return false;
};

const isPrivateIpv4 = (ip) => {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
};

const isPrivateIp = (ipRaw = '') => {
  const ip = String(ipRaw).trim().toLowerCase();
  if (!ip) return true;
  const ver = net.isIP(ip);
  if (ver === 4) return isPrivateIpv4(ip);
  if (ver === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('::ffff:')) {
      return isPrivateIpv4(ip.slice(7));
    }
    if (ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80')) return true;
    return false;
  }
  return true;
};

export const assertSafePublicHttpUrl = async (rawUrl) => {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { safe: false, message: 'Invalid URL format. Please enter a complete https:// media URL.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { safe: false, message: 'Only HTTP/HTTPS media URLs are supported.' };
  }

  if (parsed.username || parsed.password) {
    return { safe: false, message: 'URLs containing embedded credentials are not allowed.' };
  }

  const host = String(parsed.hostname || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return { safe: false, message: 'Private or local network URLs are not permitted.' };
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      return { safe: false, message: 'Private IP addresses are not permitted.' };
    }
    return { safe: true, url: parsed.toString() };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records || records.length === 0) {
      return { safe: false, message: 'Could not resolve remote media host.' };
    }
    if (records.some((r) => isPrivateIp(r.address))) {
      return { safe: false, message: 'Remote media host resolves to a restricted private network.' };
    }
  } catch {
    return { safe: false, message: 'Could not resolve remote media host. Please verify the URL.' };
  }

  return { safe: true, url: parsed.toString() };
};

const lookupMediaRecord = async (cleanUrl, { allowMp4 = false, allowImages = false, allowGif = true, allowMov = false } = {}) => {
  if (!cleanUrl || typeof Media?.findOne !== 'function') return null;
  try {
    const media = await Media.findOne({
      $or: [{ url: cleanUrl }, { fullUrl: cleanUrl }],
    });
    if (!media) return null;
    const mime = String(media.mimetype || '').toLowerCase();
    const fname = String(media.filename || '');
    const fmt = String(media.format || '').toLowerCase();

    if (allowGif && (mime === 'image/gif' || fmt === 'gif' || /\.gif$/i.test(fname))) {
      return { media, mediaType: 'gif' };
    }
    if (allowMp4 && (mime === 'video/mp4' || fmt === 'mp4' || /\.mp4$/i.test(fname) || ((allowImages || allowMov) && (mime === 'video/quicktime' || mime === 'video/x-quicktime' || fmt === 'mov' || /\.mov$/i.test(fname))))) {
      return { media, mediaType: 'mp4', format: fmt === 'mov' ? 'mov' : 'mp4' };
    }
    if (allowImages && (['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(mime) || ['jpg', 'jpeg', 'png', 'webp'].includes(fmt))) {
      return { media, mediaType: 'image', format: fmt || 'jpg' };
    }
    return null;
  } catch {
    return null;
  }
};

const checkCloudinaryResourceMedia = async (cloudInfo, { allowMp4 = false, allowImages = false, allowGif = true, allowMov = false } = {}) => {
  if (!cloudInfo || !isCloudinaryConfigured()) return null;
  const configuredCloud = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  if (!configuredCloud || cloudInfo.cloudName !== configuredCloud) return null;

  const resourceType = cloudInfo.resourceType === 'video' ? 'video' : 'image';
  if (resourceType === 'video' && !allowMp4) {
    return { verified: false, format: 'video', mediaType: '' };
  }

  try {
    const resource = await cloudinary.api.resource(cloudInfo.publicId, {
      resource_type: resourceType,
    });
    const fmt = String(resource?.format || '').toLowerCase();
    if (allowGif && fmt === 'gif') {
      return { verified: true, format: 'gif', mediaType: 'gif' };
    }
    if (allowMp4 && (fmt === 'mp4' || ((allowImages || allowMov) && fmt === 'mov'))) {
      return { verified: true, format: fmt, mediaType: 'mp4' };
    }
    if (allowImages && ['jpg', 'jpeg', 'png', 'webp'].includes(fmt)) {
      return { verified: true, format: fmt, mediaType: 'image' };
    }
    return { verified: false, format: fmt || resourceType, mediaType: '' };
  } catch {
    return null;
  }
};

const readHeaderBytes = async (streamReader, maxBytes = 64) => {
  const chunks = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await streamReader.read();
      if (done || !value) break;
      chunks.push(Buffer.from(value));
      total += value.length;
    }
  } finally {
    try {
      await streamReader.cancel();
    } catch {}
  }
  return Buffer.concat(chunks).subarray(0, maxBytes);
};

const UNSUPPORTED_COLOR_URL_EXT_RE = /\.(webm|avi|mkv|wmv|flv|ogv|m4v|svg|pdf|html?|php|aspx?)(?:\?|#|$)/i;

const isExplicitlyUnsupportedColorUrl = (rawUrl = '') => {
  const s = String(rawUrl || '').trim();
  if (!s) return false;
  if (/^(javascript|vbscript|data:text):/i.test(s)) return true;
  if (s.startsWith('data:')) {
    return !/^data:(?:image\/(?:jpeg|jpg|png|webp|gif)|video\/(?:mp4|quicktime))\b/i.test(s);
  }
  if (UNSUPPORTED_COLOR_URL_EXT_RE.test(s.split(/[?#]/)[0])) return true;
  return false;
};

export const verifyRemoteMediaResource = async (
  rawUrl,
  { allowMp4 = true, allowImages = false, allowGif = true, allowMov = false } = {}
) => {
  const s = String(rawUrl || '').trim();
  if (!s) return { valid: true, url: '', mediaType: '' };
  const supportsMov = Boolean(allowMp4 && (allowImages || allowMov));

  const getSectionUnsupportedMsg = () => {
    if (allowImages && !allowGif && !allowMp4) {
      return 'Only direct image URLs (JPG, JPEG, PNG, WebP) are accepted in Product Image Gallery.';
    }
    if (!allowImages && allowGif && allowMp4) {
      return 'Only direct GIF, MP4, or MOV URLs are accepted in GIF & Video Gallery (static images and webpages are not allowed).';
    }
    if (allowImages) {
      return 'Unsupported URL format. Paste a direct JPG, PNG, WebP, GIF, MP4, or MOV media link (not a webpage or unsupported file).';
    }
    return allowMp4
      ? 'Only GIF (.gif) or MP4 (.mp4) media are accepted in Product Media. JPG, PNG, WEBP, WebM, and other formats are not supported.'
      : 'Only GIF images (.gif) are accepted in the Product GIF field. Video formats (MP4/WebM) and static images (JPG/PNG/WEBP) are not supported.';
  };

  if (s.startsWith('data:')) {
    if (allowGif && isValidGifDataUri(s)) {
      return { valid: true, url: s, format: 'gif', mediaType: 'gif', source: 'data-uri' };
    }
    if (allowMp4 && isValidMp4DataUri(s)) {
      return { valid: true, url: s, format: 'mp4', mediaType: 'mp4', source: 'data-uri' };
    }
    if (allowImages && /^data:image\/(?:jpeg|jpg|png|webp);base64,/i.test(s)) {
      const m = s.match(/^data:image\/(jpeg|jpg|png|webp);/i);
      const fmt = m?.[1]?.toLowerCase() === 'jpeg' ? 'jpg' : m?.[1]?.toLowerCase() || 'jpg';
      return { valid: true, url: s, format: fmt, mediaType: 'image', source: 'data-uri' };
    }
    return {
      valid: false,
      message: getSectionUnsupportedMsg(),
    };
  }

  if (allowImages || supportsMov) {
    if (isExplicitlyUnsupportedColorUrl(s)) {
      return {
        valid: false,
        message: getSectionUnsupportedMsg(),
      };
    }
    if (!allowImages && /\.(?:jpe?g|png|webp|heic|heif|avif)(?:\?|#|$)/i.test(s.split(/[?#]/)[0])) {
      return { valid: false, message: getSectionUnsupportedMsg() };
    }
    if (allowImages && !allowGif && /\.gif(?:\?|#|$)/i.test(s.split(/[?#]/)[0])) {
      return { valid: false, message: getSectionUnsupportedMsg() };
    }
    if (allowImages && !allowMp4 && /\.(?:mp4|mov)(?:\?|#|$)/i.test(s.split(/[?#]/)[0])) {
      return { valid: false, message: getSectionUnsupportedMsg() };
    }
  } else if (allowMp4 ? isUnsupportedProductMediaUrl(s) : isExplicitNonGifUrl(s)) {
    return {
      valid: false,
      message: getSectionUnsupportedMsg(),
    };
  }

  const filterOpts = { allowMp4, allowImages, allowGif, allowMov };

  if (s.startsWith('/')) {
    const dbRec = await lookupMediaRecord(s, filterOpts);
    if (dbRec) {
      return { valid: true, url: s, format: dbRec.format || dbRec.mediaType, mediaType: dbRec.mediaType, source: 'media-db' };
    }
    if (allowGif && /\.gif(\?|#|$)/i.test(s)) {
      return { valid: true, url: s, format: 'gif', mediaType: 'gif', source: 'local-path' };
    }
    if (allowMp4 && /\.(?:mp4|mov)(\?|#|$)/i.test(s)) {
      const fmt = /\.mov(\?|#|$)/i.test(s) ? 'mov' : 'mp4';
      if (fmt === 'mov' && !supportsMov) {
        return { valid: false, message: getSectionUnsupportedMsg() };
      }
      return { valid: true, url: s, format: fmt, mediaType: 'mp4', source: 'local-path' };
    }
    if (allowImages && /\.(?:jpe?g|png|webp)(\?|#|$)/i.test(s)) {
      const m = s.match(/\.(jpe?g|png|webp)(\?|#|$)/i);
      return { valid: true, url: s, format: m?.[1]?.toLowerCase() || 'jpg', mediaType: 'image', source: 'local-path' };
    }
    return {
      valid: false,
      message: getSectionUnsupportedMsg(),
    };
  }

  const safetyCheck = await assertSafePublicHttpUrl(s);
  if (!safetyCheck.safe) {
    return { valid: false, message: safetyCheck.message };
  }

  // 1. Check Media collection metadata first
  const dbRec = await lookupMediaRecord(safetyCheck.url, filterOpts);
  if (dbRec) {
    return { valid: true, url: safetyCheck.url, format: dbRec.format || dbRec.mediaType, mediaType: dbRec.mediaType, source: 'media-db' };
  }

  // 2. Check Cloudinary API metadata if configured for our own cloud
  const cloudInfo = parseCloudinaryAssetUrl(safetyCheck.url);
  if (cloudInfo) {
    const cloudMeta = await checkCloudinaryResourceMedia(cloudInfo, filterOpts);
    if (cloudMeta) {
      if (!cloudMeta.verified) {
        return {
          valid: false,
          message: `The Cloudinary resource is "${cloudMeta.format || 'unknown'}" format. ${getSectionUnsupportedMsg()}`,
        };
      }
      return {
        valid: true,
        url: safetyCheck.url,
        format: cloudMeta.format,
        mediaType: cloudMeta.mediaType,
        source: 'cloudinary-api',
      };
    }
  }

  // 3. Inspect remote HTTP headers & binary file signature safely
  let currentUrl = safetyCheck.url;
  const maxRedirects = 3;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    try {
      const response = await fetch(currentUrl, {
        method: 'GET',
        headers: { Range: 'bytes=0-63' },
        redirect: 'manual',
        signal: controller.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || hop === maxRedirects) {
          return { valid: false, message: 'Could not follow redirect to verify remote media resource.' };
        }
        const nextUrl = new URL(location, currentUrl).toString();
        if (isExplicitlyUnsupportedColorUrl(nextUrl) || (!allowImages && allowMp4 ? isUnsupportedProductMediaUrl(nextUrl) && !supportsMov : !allowImages && !allowMp4 && isExplicitNonGifUrl(nextUrl))) {
          return {
            valid: false,
            message: getSectionUnsupportedMsg(),
          };
        }
        const hopSafety = await assertSafePublicHttpUrl(nextUrl);
        if (!hopSafety.safe) {
          return { valid: false, message: hopSafety.message };
        }
        currentUrl = hopSafety.url;
        continue;
      }

      if (!response.ok) {
        return {
          valid: false,
          message: `Media URL returned HTTP ${response.status} and could not be loaded.`,
        };
      }

      const contentType = String(response.headers.get('content-type') || '').toLowerCase();
      const shortMime = contentType.split(';')[0].trim();
      const isHtmlPage = shortMime.includes('text/html') || shortMime.includes('application/xhtml');
      const isGifMime = allowGif && shortMime.includes('image/gif');
      const isMp4Mime =
        allowMp4 &&
        (shortMime.includes('video/mp4') ||
          shortMime.includes('application/mp4') ||
          (supportsMov && (shortMime.includes('video/quicktime') || shortMime.includes('video/x-quicktime'))));
      const isStaticImageMime =
        allowImages &&
        ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(shortMime);

      if (isHtmlPage) {
        try {
          await response.body?.cancel();
        } catch {}
        return {
          valid: false,
          message: 'This link points to a webpage (HTML), not a direct image, GIF, or video file URL.',
        };
      }

      if (shortMime && !isGifMime && !isMp4Mime && !isStaticImageMime) {
        try {
          await response.body?.cancel();
        } catch {}
        return {
          valid: false,
          message: `URL returned "${shortMime}". ${getSectionUnsupportedMsg()}`,
        };
      }

      if (!response.body) {
        return { valid: false, message: 'Remote media response contained no data.' };
      }

      const headerBuf = await readHeaderBytes(response.body.getReader(), 64);
      if (allowGif && isValidGifSignature(headerBuf)) {
        return { valid: true, url: safetyCheck.url, format: 'gif', mediaType: 'gif', source: 'remote-probe' };
      }
      if (allowMp4 && isValidMp4Signature(headerBuf)) {
        return { valid: true, url: safetyCheck.url, format: 'mp4', mediaType: 'mp4', source: 'remote-probe' };
      }
      if (supportsMov && isValidMovSignature(headerBuf)) {
        return { valid: true, url: safetyCheck.url, format: 'mov', mediaType: 'mp4', source: 'remote-probe' };
      }
      if (allowImages) {
        if (isValidJpgSignature(headerBuf)) {
          return { valid: true, url: safetyCheck.url, format: 'jpg', mediaType: 'image', source: 'remote-probe' };
        }
        if (isValidPngSignature(headerBuf)) {
          return { valid: true, url: safetyCheck.url, format: 'png', mediaType: 'image', source: 'remote-probe' };
        }
        if (isValidWebpSignature(headerBuf)) {
          return { valid: true, url: safetyCheck.url, format: 'webp', mediaType: 'image', source: 'remote-probe' };
        }
      }

      return {
        valid: false,
        message: getSectionUnsupportedMsg(),
      };
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { valid: false, message: 'Timed out while verifying remote media URL.' };
      }
      return { valid: false, message: 'Unable to reach or verify the media URL. Please ensure the link is public.' };
    } finally {
      clearTimeout(timeout);
    }
  }

  return { valid: false, message: 'Unable to verify remote media URL.' };
};

export const verifyRemoteGifResource = (rawUrl) =>
  verifyRemoteMediaResource(rawUrl, { allowMp4: false });

export const validateProductMediaForSave = async (rawVal, { allowMp4 = true } = {}) => {
  if (rawVal === undefined || rawVal === null) return { valid: true, url: '', mediaType: '' };
  const s = String(rawVal).trim();
  if (!s) return { valid: true, url: '', mediaType: '' };

  if (s.startsWith('data:')) {
    if (isValidGifDataUri(s)) return { valid: true, url: s, mediaType: 'gif' };
    if (allowMp4 && isValidMp4DataUri(s)) return { valid: true, url: s, mediaType: 'mp4' };
    return {
      valid: false,
      message: allowMp4
        ? 'Invalid Product Media data URI. Only GIF or MP4 data URIs are allowed.'
        : 'Invalid Product GIF data URI. Only valid GIF images are allowed.',
    };
  }

  if (allowMp4 ? isUnsupportedProductMediaUrl(s) : isExplicitNonGifUrl(s)) {
    return {
      valid: false,
      message: allowMp4
        ? 'Unsupported Product Media format. Only GIF (.gif) or MP4 (.mp4) files/URLs are allowed.'
        : 'Invalid Product GIF format. Video files and static images (JPG/PNG/WEBP) are not allowed.',
    };
  }

  if (s.startsWith('/')) {
    const dbRec = await lookupMediaRecord(s, { allowMp4 });
    if (dbRec) return { valid: true, url: s, mediaType: dbRec.mediaType };
    if (/\.gif(\?|#|$)/i.test(s)) return { valid: true, url: s, mediaType: 'gif' };
    if (allowMp4 && /\.mp4(\?|#|$)/i.test(s)) return { valid: true, url: s, mediaType: 'mp4' };
    return {
      valid: false,
      message: allowMp4
        ? 'Invalid Product Media path. Only .gif or .mp4 files are allowed.'
        : 'Invalid Product GIF format. Only valid GIF files or GIF URLs (.gif) are allowed.',
    };
  }

  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    return { valid: false, message: 'Invalid Product Media URL. Please enter a valid https:// GIF or MP4 URL.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, message: 'Invalid Product Media URL protocol. Only HTTP/HTTPS URLs are allowed.' };
  }

  const dbRec = await lookupMediaRecord(s, { allowMp4 });
  if (dbRec) {
    return { valid: true, url: s, mediaType: dbRec.mediaType };
  }

  const cloudInfo = parseCloudinaryAssetUrl(s);
  if (cloudInfo) {
    const cloudMeta = await checkCloudinaryResourceMedia(cloudInfo, { allowMp4 });
    if (cloudMeta) {
      return cloudMeta.verified
        ? { valid: true, url: s, mediaType: cloudMeta.mediaType }
        : { valid: false, message: `Cloudinary asset is "${cloudMeta.format || 'unsupported'}", not GIF or MP4.` };
    }
    if (hasGifUrlIndicator(s)) return { valid: true, url: s, mediaType: 'gif' };
    if (allowMp4 && isMp4UrlIndicator(s)) return { valid: true, url: s, mediaType: 'mp4' };
  }

  if (hasGifUrlIndicator(s)) return { valid: true, url: s, mediaType: 'gif' };
  if (allowMp4 && isMp4UrlIndicator(s)) return { valid: true, url: s, mediaType: 'mp4' };

  const remoteCheck = await verifyRemoteMediaResource(s, { allowMp4 });
  return remoteCheck.valid
    ? { valid: true, url: s, mediaType: remoteCheck.mediaType || 'gif' }
    : { valid: false, message: remoteCheck.message || 'URL could not be verified as a GIF or MP4.' };
};

export const validateProductGifForSave = (rawVal) =>
  validateProductMediaForSave(rawVal, { allowMp4: false });
