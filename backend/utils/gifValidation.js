import dns from 'node:dns/promises';
import net from 'node:net';
import Media from '../models/media.model.js';
import cloudinary, { isCloudinaryConfigured } from '../config/cloudinary.js';

const NON_GIF_EXTENSION_RE = /\.(mp4|webm|mov|m4v|avi|mkv|ogv|jpg|jpeg|png|webp|svg|avif|bmp|ico|heic|heif)$/i;
const CLOUDINARY_NON_GIF_FORMAT_RE = /(?:^|[\/,])f_(?:mp4|webm|mov|jpg|jpeg|png|webp|avif|svg|auto)(?:$|[\/,])/i;
const CLOUDINARY_GIF_FORMAT_RE = /(?:^|[\/,])f_gif(?:$|[\/,])/i;

export const isValidGifSignature = (buf) => {
  if (!Buffer.isBuffer(buf) || buf.length < 6) return false;
  const header = buf.subarray(0, 6).toString('ascii');
  return header === 'GIF87a' || header === 'GIF89a';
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

export const parseCloudinaryAssetUrl = (rawUrl = '') => {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (!/(^|\.)cloudinary\.com$/i.test(u.hostname)) return null;

    const parts = u.pathname.split('/').filter(Boolean);
    // Expected: /<cloud_name>/<resource_type>/<type>/...
    const uploadIdx = parts.findIndex((seg) => seg === 'upload' || seg === 'authenticated' || seg === 'private');
    if (uploadIdx < 2) return null;

    const cloudName = parts[0];
    const resourceType = parts[1];
    const afterUpload = parts.slice(uploadIdx + 1);
    if (afterUpload.length === 0) return null;

    // Last segment holds filename (+ optional extension), preceding non-version/non-transform segments belong to public_id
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
  if (a === 100 && b >= 64 && b <= 127) return true; // Carrier-grade NAT
  if (a >= 224) return true; // Multicast & reserved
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
    return { safe: false, message: 'Invalid URL format. Please enter a complete https:// GIF URL.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { safe: false, message: 'Only HTTP/HTTPS GIF URLs are supported.' };
  }

  if (parsed.username || parsed.password) {
    return { safe: false, message: 'URLs containing embedded credentials are not allowed.' };
  }

  const host = (parsed.hostname || '').toLowerCase();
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
      return { safe: false, message: 'Could not resolve remote GIF host.' };
    }
    if (records.some((r) => isPrivateIp(r.address))) {
      return { safe: false, message: 'Remote GIF host resolves to a restricted private network.' };
    }
  } catch {
    return { safe: false, message: 'Could not resolve remote GIF host. Please verify the URL.' };
  }

  return { safe: true, url: parsed.toString() };
};

const lookupMediaGifRecord = async (cleanUrl) => {
  if (!cleanUrl || typeof Media?.findOne !== 'function') return null;
  try {
    const media = await Media.findOne({
      $or: [{ url: cleanUrl }, { fullUrl: cleanUrl }],
    });
    if (!media) return null;
    const isGifMime = String(media.mimetype || '').toLowerCase() === 'image/gif';
    const isGifExt = /\.gif$/i.test(String(media.filename || ''));
    return isGifMime || isGifExt ? media : null;
  } catch {
    return null;
  }
};

const checkCloudinaryResourceIsGif = async (cloudInfo) => {
  if (!cloudInfo || !isCloudinaryConfigured()) return null;
  const configuredCloud = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  if (!configuredCloud || cloudInfo.cloudName !== configuredCloud) return null;

  try {
    const resource = await cloudinary.api.resource(cloudInfo.publicId, {
      resource_type: 'image',
    });
    return {
      verified: String(resource?.format || '').toLowerCase() === 'gif',
      format: resource?.format || '',
      secureUrl: resource?.secure_url || '',
    };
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

export const verifyRemoteGifResource = async (rawUrl) => {
  const s = String(rawUrl || '').trim();
  if (!s) return { valid: true, url: '' };

  if (s.startsWith('data:')) {
    return isValidGifDataUri(s)
      ? { valid: true, url: s, format: 'gif', source: 'data-uri' }
      : { valid: false, message: 'Invalid GIF data URI. Only valid image/gif data URIs are allowed.' };
  }

  if (isExplicitNonGifUrl(s)) {
    return {
      valid: false,
      message:
        'Only GIF images (.gif) are accepted in the Product GIF field. Video formats (MP4/WebM) and static images (JPG/PNG/WEBP) are not supported.',
    };
  }

  // Relative app path (/uploads/... or /images/...)
  if (s.startsWith('/')) {
    const mediaDoc = await lookupMediaGifRecord(s);
    if (mediaDoc) {
      return { valid: true, url: s, format: 'gif', source: 'media-db' };
    }
    if (/\.gif(\?|#|$)/i.test(s)) {
      return { valid: true, url: s, format: 'gif', source: 'local-path' };
    }
    return { valid: false, message: 'Invalid local GIF path. Only .gif files are accepted.' };
  }

  const safetyCheck = await assertSafePublicHttpUrl(s);
  if (!safetyCheck.safe) {
    return { valid: false, message: safetyCheck.message };
  }

  // 1. Check trusted Media collection metadata first
  const mediaDoc = await lookupMediaGifRecord(safetyCheck.url);
  if (mediaDoc) {
    return { valid: true, url: safetyCheck.url, format: 'gif', source: 'media-db' };
  }

  // 2. Check Cloudinary Admin API metadata if it belongs to our configured Cloudinary cloud
  const cloudInfo = parseCloudinaryAssetUrl(safetyCheck.url);
  if (cloudInfo) {
    const cloudMeta = await checkCloudinaryResourceIsGif(cloudInfo);
    if (cloudMeta) {
      if (!cloudMeta.verified) {
        return {
          valid: false,
          message: `The Cloudinary resource is "${cloudMeta.format || 'unknown'}" format, not an animated or static GIF.`,
        };
      }
      return { valid: true, url: safetyCheck.url, format: 'gif', source: 'cloudinary-api' };
    }
  }

  // 3. Inspect remote HTTP resource headers & GIF magic bytes (with manual SSRF redirect validation)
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
          return { valid: false, message: 'Could not follow redirect to verify remote GIF resource.' };
        }
        const nextUrl = new URL(location, currentUrl).toString();
        if (isExplicitNonGifUrl(nextUrl)) {
          return {
            valid: false,
            message: 'GIF URL redirected to a non-GIF file (video or static image). Only GIF resources are allowed.',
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
          message: `GIF URL returned HTTP ${response.status} and could not be loaded.`,
        };
      }

      const contentType = String(response.headers.get('content-type') || '').toLowerCase();
      if (contentType && !contentType.includes('image/gif')) {
        try {
          await response.body?.cancel();
        } catch {}
        return {
          valid: false,
          message: `URL returned "${contentType.split(';')[0]}" instead of a GIF image (image/gif).`,
        };
      }

      if (!response.body) {
        return { valid: false, message: 'Remote GIF response contained no image data.' };
      }

      const headerBuf = await readHeaderBytes(response.body.getReader(), 64);
      if (!isValidGifSignature(headerBuf)) {
        return {
          valid: false,
          message: 'Remote file is not a genuine GIF (invalid GIF87a/GIF89a header).',
        };
      }

      return {
        valid: true,
        url: safetyCheck.url,
        format: 'gif',
        source: 'remote-probe',
      };
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { valid: false, message: 'Timed out while verifying remote GIF URL.' };
      }
      return { valid: false, message: 'Unable to reach or verify the GIF URL. Please verify the link is public.' };
    } finally {
      clearTimeout(timeout);
    }
  }

  return { valid: false, message: 'Unable to verify remote GIF URL.' };
};

/**
 * Authoritative validation used during Product create & update.
 * Accepts empty string, verified Media DB GIFs, verified Cloudinary GIFs, valid GIF data URIs,
 * valid .gif/format=gif URLs, and verifies ambiguous remote URLs safely.
 */
export const validateProductGifForSave = async (rawVal) => {
  if (rawVal === undefined || rawVal === null) return { valid: true, url: '' };
  const s = String(rawVal).trim();
  if (!s) return { valid: true, url: '' };

  if (s.startsWith('data:')) {
    return isValidGifDataUri(s)
      ? { valid: true, url: s }
      : { valid: false, message: 'Invalid Product GIF data URI. Only valid GIF images are allowed.' };
  }

  if (isExplicitNonGifUrl(s)) {
    return {
      valid: false,
      message: 'Invalid Product GIF format. Video files and static images (JPG/PNG/WEBP) are not allowed.',
    };
  }

  // Relative paths must either be in Media DB as GIF or end cleanly in .gif
  if (s.startsWith('/')) {
    const mediaDoc = await lookupMediaGifRecord(s);
    if (mediaDoc || /\.gif(\?|#|$)/i.test(s)) {
      return { valid: true, url: s };
    }
    return { valid: false, message: 'Invalid Product GIF format. Only valid GIF files or GIF URLs (.gif) are allowed.' };
  }

  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    return { valid: false, message: 'Invalid Product GIF URL. Please enter a valid https:// GIF URL.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, message: 'Invalid Product GIF URL protocol. Only HTTP/HTTPS URLs are allowed.' };
  }

  // Trust verified upload records in Media DB
  const mediaDoc = await lookupMediaGifRecord(s);
  if (mediaDoc) {
    return { valid: true, url: s };
  }

  // Check Cloudinary metadata when configured for our own cloud
  const cloudInfo = parseCloudinaryAssetUrl(s);
  if (cloudInfo) {
    const cloudMeta = await checkCloudinaryResourceIsGif(cloudInfo);
    if (cloudMeta) {
      return cloudMeta.verified
        ? { valid: true, url: s }
        : { valid: false, message: `Cloudinary asset is "${cloudMeta.format || 'non-gif'}", not a GIF.` };
    }
    if (hasGifUrlIndicator(s)) {
      return { valid: true, url: s };
    }
  }

  // Clear syntactic GIF URL (.gif or format=gif)
  if (hasGifUrlIndicator(s)) {
    return { valid: true, url: s };
  }

  // Ambiguous extensionless remote URL -> verify resource format safely on the backend
  const remoteCheck = await verifyRemoteGifResource(s);
  return remoteCheck.valid
    ? { valid: true, url: s }
    : { valid: false, message: remoteCheck.message || 'URL could not be verified as a valid GIF.' };
};
