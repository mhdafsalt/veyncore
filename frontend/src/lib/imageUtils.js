/**
 * Image Optimization Utilities for VEYNCORE
 * Optimizes Cloudinary and external image URLs on-the-fly with auto-format (WebP/AVIF),
 * perceptual quality compression, and size capping for ultra-fast loading.
 */

const NON_GIF_EXTENSION_RE = /\.(mp4|webm|mov|m4v|avi|mkv|ogv|jpg|jpeg|png|webp|svg|avif|bmp|ico|heic|heif)$/i;
const UNSUPPORTED_MEDIA_EXTENSION_RE = /\.(webm|mov|m4v|avi|mkv|ogv|jpg|jpeg|png|webp|svg|avif|bmp|ico|heic|heif)$/i;
const CLOUDINARY_NON_GIF_FORMAT_RE = /(?:^|[\/,])f_(?:mp4|webm|mov|jpg|jpeg|png|webp|avif|svg|auto)(?:$|[\/,])/i;
const CLOUDINARY_GIF_FORMAT_RE = /(?:^|[\/,])f_gif(?:$|[\/,])/i;
const CLOUDINARY_MP4_FORMAT_RE = /(?:^|[\/,])f_mp4(?:$|[\/,])/i;

/**
 * Returns true if the URL explicitly references a non-GIF asset (e.g., MP4, WebM, JPG, PNG, WEBP).
 */
export function isExplicitNonGifUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const s = url.trim();
  if (!s) return false;
  if (s.startsWith('data:')) {
    return !/^data:image\/gif\b/i.test(s);
  }

  try {
    const u = new URL(s, 'http://localhost');
    const cleanPath = (u.pathname || '').toLowerCase();

    if (/(^|\.)cloudinary\.com$/i.test(u.hostname)) {
      if (/\/(video|raw)\/upload\//i.test(cleanPath)) return true;
      const hasGifTransform = CLOUDINARY_GIF_FORMAT_RE.test(cleanPath);
      if (CLOUDINARY_NON_GIF_FORMAT_RE.test(cleanPath) && !hasGifTransform) return true;
      if (NON_GIF_EXTENSION_RE.test(cleanPath) && !hasGifTransform) return true;
    } else if (NON_GIF_EXTENSION_RE.test(cleanPath)) {
      return true;
    }

    const qFmt = (u.searchParams.get('format') || u.searchParams.get('f') || '').toLowerCase();
    if (qFmt && qFmt !== 'gif') return true;
  } catch {
    const base = s.split(/[?#]/)[0];
    if (NON_GIF_EXTENSION_RE.test(base)) return true;
  }

  return false;
}

/**
 * Returns true if the URL points to an MP4 video.
 */
export function isMp4Url(url) {
  if (!url || typeof url !== 'string') return false;
  const s = url.trim();
  if (!s) return false;
  if (/^data:video\/mp4;/i.test(s)) return true;

  try {
    const u = new URL(s, 'http://localhost');
    const cleanPath = (u.pathname || '').toLowerCase();
    if (cleanPath.endsWith('.mp4')) return true;

    const qFmt = (u.searchParams.get('format') || u.searchParams.get('f') || '').toLowerCase();
    if (qFmt === 'mp4') return true;

    if (/(^|\.)cloudinary\.com$/i.test(u.hostname)) {
      if (CLOUDINARY_MP4_FORMAT_RE.test(cleanPath)) return true;
      if (
        /\/video\/upload\//i.test(cleanPath) &&
        !CLOUDINARY_GIF_FORMAT_RE.test(cleanPath) &&
        !UNSUPPORTED_MEDIA_EXTENSION_RE.test(cleanPath) &&
        (!qFmt || qFmt === 'mp4')
      ) {
        return true;
      }
    }
  } catch {
    return /(\.mp4(\?|#|$)|[?&](?:format|f)=mp4\b|^data:video\/mp4;)/i.test(s);
  }

  return false;
}

/**
 * Returns true if the URL explicitly points to an unsupported Product Media format (JPG, PNG, WEBP, WebM, MOV, etc.).
 */
export function isUnsupportedProductMediaUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const s = url.trim();
  if (!s) return false;
  if (s.startsWith('data:')) {
    return !/^data:(?:image\/gif|video\/mp4)\b/i.test(s);
  }

  try {
    const u = new URL(s, 'http://localhost');
    const cleanPath = (u.pathname || '').toLowerCase();

    if (/(^|\.)cloudinary\.com$/i.test(u.hostname)) {
      if (/\/raw\/upload\//i.test(cleanPath)) return true;
      const hasGifTransform = CLOUDINARY_GIF_FORMAT_RE.test(cleanPath);
      const hasMp4Transform = CLOUDINARY_MP4_FORMAT_RE.test(cleanPath);
      if (
        /(?:^|[\/,])f_(?:webm|mov|jpg|jpeg|png|webp|avif|svg)(?:$|[\/,])/i.test(cleanPath) &&
        !hasGifTransform &&
        !hasMp4Transform
      ) {
        return true;
      }
      if (UNSUPPORTED_MEDIA_EXTENSION_RE.test(cleanPath) && !hasGifTransform && !hasMp4Transform) {
        return true;
      }
    } else if (UNSUPPORTED_MEDIA_EXTENSION_RE.test(cleanPath)) {
      return true;
    }

    const qFmt = (u.searchParams.get('format') || u.searchParams.get('f') || '').toLowerCase();
    if (qFmt && qFmt !== 'gif' && qFmt !== 'mp4') return true;
  } catch {
    const base = s.split(/[?#]/)[0];
    if (UNSUPPORTED_MEDIA_EXTENSION_RE.test(base)) return true;
  }

  return false;
}

/**
 * Resolves the Product Media type ('gif' | 'mp4' | '') from explicit metadata or URL inspection.
 */
export function getProductMediaType(url, explicitType = '') {
  const cleanUrl = typeof url === 'string' ? url.trim() : '';
  if (!cleanUrl) return '';
  if (isMp4Url(cleanUrl)) return 'mp4';
  if (isGifUrl(cleanUrl)) return 'gif';
  const norm = String(explicitType || '').trim().toLowerCase();
  if (norm === 'mp4' || norm === 'gif') return norm;
  return 'gif';
}

/**
 * Returns true if the media URL points to a GIF image (by extension, query format, Cloudinary transform, or data URI).
 * Animated GIFs must bypass lossy/static CDN format transformations to preserve animation frames.
 */
export function isGifUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const s = url.trim();
  if (!s) return false;
  if (/^data:image\/gif;/i.test(s)) return true;
  if (isExplicitNonGifUrl(s)) return false;

  try {
    const u = new URL(s, 'http://localhost');
    const cleanPath = (u.pathname || '').toLowerCase();
    if (cleanPath.endsWith('.gif')) return true;

    const qFmt = (u.searchParams.get('format') || u.searchParams.get('f') || '').toLowerCase();
    if (qFmt === 'gif') return true;

    if (/(^|\.)cloudinary\.com$/i.test(u.hostname) && CLOUDINARY_GIF_FORMAT_RE.test(cleanPath)) {
      return true;
    }
  } catch {
    return /(\.gif(\?|#|$)|[?&](?:format|f)=gif\b|^data:image\/gif;)/i.test(s);
  }

  return false;
}

export function optimizeImageUrl(url, width = 800) {
  if (!url || typeof url !== 'string') return url;

  // Preserve original animated GIF & MP4 URL without f_auto / q_auto image transformation
  if (isGifUrl(url) || isMp4Url(url)) {
    return url;
  }

  // Cloudinary URL transformation
  if (url.includes('res.cloudinary.com') && url.includes('/upload/')) {
    // If URL already has f_auto,q_auto, replace or update width
    if (url.includes('/f_auto,q_auto')) {
      return url.replace(/\/upload\/f_auto,q_auto(?:,w_\d+)?(?:,c_limit)?\//, `/upload/f_auto,q_auto,w_${width},c_limit/`);
    }
    return url.replace('/upload/', `/upload/f_auto,q_auto,w_${width},c_limit/`);
  }

  return url;
}

const MISSING_LEGACY_BANNER_PATHS = new Set([
  '/images/imagebanner.png',
  '/images/imagebanner-mob.png',
]);

export function getBannerFallbackImage(isObjects = false) {
  return isObjects ? '/images/hero/ObjectHero03.jpg' : '/images/hero/heroimg01.jpg';
}

/**
 * Strips legacy placeholder paths that are absent from /public/images so components never trigger 404 requests.
 */
export function sanitizeBannerImageUrl(url, fallbackUrl = '') {
  if (!url || typeof url !== 'string') return fallbackUrl;
  const trimmed = url.trim();
  if (!trimmed) return fallbackUrl;
  const basePath = trimmed.split(/[?#]/)[0].trim().toLowerCase();
  const normalizedPath = basePath.startsWith('/') ? basePath : `/${basePath}`;
  if (MISSING_LEGACY_BANNER_PATHS.has(normalizedPath)) {
    return fallbackUrl;
  }
  return trimmed;
}

export default optimizeImageUrl;
