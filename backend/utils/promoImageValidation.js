import path from 'node:path';

export const PROMO_IMAGE_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const PROMO_IMAGE_MIN_DIM = 100;
export const PROMO_IMAGE_MAX_DIM = 6000;
export const PROMO_IMAGE_FOLDER = 'veyncore/promotions';

const PROMO_PUBLIC_ID_RE = /^veyncore\/promotions\/[a-zA-Z0-9_.-]+$/;
const ALLOWED_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp']);
const ALLOWED_MIMES = new Set(['', 'image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'image/x-png', 'image/webp']);

export const isValidPromoPublicId = (publicId = '') => {
  const clean = String(publicId || '').trim();
  return Boolean(clean && !clean.includes('..') && PROMO_PUBLIC_ID_RE.test(clean));
};

const formatSizeMb = (bytes) => {
  const num = Number(bytes || 0);
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1).replace(/\.0$/, '')} KB`;
  return `${(num / (1024 * 1024)).toFixed(2).replace(/\.?0+$/, '')} MB`;
};

function parsePngDimensions(buf) {
  // Signature (8) + IHDR length (4) + "IHDR" (4) + width (4) + height (4) + rest (5) + CRC (4) = 33 bytes min
  if (buf.length < 33) return { error: 'Corrupted PNG file (truncated header).' };
  const sigMatch =
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a;
  if (!sigMatch) return { error: 'Invalid PNG signature.' };
  if (buf.subarray(12, 16).toString('ascii') !== 'IHDR') {
    return { error: 'Corrupted PNG header (missing IHDR chunk).' };
  }
  const ihdrLen = buf.readUInt32BE(8);
  if (ihdrLen !== 13) return { error: 'Corrupted PNG IHDR chunk length.' };

  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);

  // Walk PNG chunks to verify structural integrity (at least one IDAT and valid chunk boundaries)
  let offset = 8;
  let sawIdat = false;
  let sawIend = false;
  while (offset + 12 <= buf.length) {
    const chunkLen = buf.readUInt32BE(offset);
    const chunkType = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const nextOffset = offset + 12 + chunkLen;
    if (chunkLen > 0x7fffffff || nextOffset > buf.length) {
      return { error: `Corrupted PNG file (truncated or malformed "${chunkType}" chunk).` };
    }
    if (chunkType === 'IDAT') sawIdat = true;
    if (chunkType === 'IEND') {
      sawIend = true;
      break;
    }
    offset = nextOffset;
  }
  if (!sawIdat || !sawIend) {
    return { error: 'Corrupted or incomplete PNG image data.' };
  }

  return { width, height, format: 'png', mime: 'image/png', ext: '.png' };
}

function parseJpegDimensions(buf) {
  if (buf.length < 32) return { error: 'Corrupted JPEG file (truncated header).' };
  if (buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
    return { error: 'Invalid JPEG signature.' };
  }

  let offset = 2;
  let width = 0;
  let height = 0;
  let sawSos = false;

  while (offset + 1 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < buf.length && buf[offset] === 0xff) offset += 1;
    if (offset >= buf.length) break;

    const marker = buf[offset];
    offset += 1;

    // Standalone markers without length
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9) break; // EOI
    if (marker === 0xda) {
      sawSos = true;
      break; // Start of Scan: image payload follows
    }

    if (offset + 2 > buf.length) {
      return { error: 'Corrupted JPEG marker segment.' };
    }
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) {
      return { error: 'Corrupted or truncated JPEG metadata segment.' };
    }

    // Start of Frame markers (SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15)
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof) {
      if (segLen < 7) return { error: 'Corrupted JPEG frame header.' };
      height = buf.readUInt16BE(offset + 3);
      width = buf.readUInt16BE(offset + 5);
    }
    offset += segLen;
  }

  if (!width || !height || !sawSos) {
    return { error: 'Corrupted or incomplete JPEG image (missing frame or scan data).' };
  }

  // Verify compressed scan payload is present after SOS
  if (offset >= buf.length - 2) {
    return { error: 'Corrupted JPEG image (empty pixel stream).' };
  }

  return { width, height, format: 'jpg', mime: 'image/jpeg', ext: '.jpg' };
}

function parseWebpDimensions(buf) {
  if (buf.length < 30) return { error: 'Corrupted WebP file (truncated header).' };
  if (
    buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buf.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    return { error: 'Invalid WebP RIFF signature.' };
  }

  const riffSize = buf.readUInt32LE(4);
  if (riffSize < 18 || buf.length < Math.min(riffSize + 8, 30) || riffSize + 8 > buf.length + 1) {
    return { error: 'Corrupted or truncated WebP container.' };
  }

  const chunkHeader = buf.subarray(12, 16).toString('ascii');
  let width = 0;
  let height = 0;

  if (chunkHeader === 'VP8 ') {
    // Lossy VP8 keyframe starts at offset 20: 3-byte frame tag + 0x9D 0x01 0x2A
    if (buf.length < 30) return { error: 'Corrupted VP8 WebP chunk.' };
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) {
      return { error: 'Corrupted VP8 WebP bitstream signature.' };
    }
    width = buf.readUInt16LE(26) & 0x3fff;
    height = buf.readUInt16LE(28) & 0x3fff;
  } else if (chunkHeader === 'VP8L') {
    if (buf.length < 25 || buf[20] !== 0x2f) {
      return { error: 'Corrupted VP8L lossless WebP header.' };
    }
    const b1 = buf[21];
    const b2 = buf[22];
    const b3 = buf[23];
    const b4 = buf[24];
    width = 1 + (((b2 & 0x3f) << 8) | b1);
    height = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
  } else if (chunkHeader === 'VP8X') {
    if (buf.length < 30) return { error: 'Corrupted extended VP8X WebP header.' };
    width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
  } else {
    return { error: 'Unsupported or corrupted WebP chunk format.' };
  }

  if (!width || !height) {
    return { error: 'Invalid WebP image dimensions.' };
  }

  return { width, height, format: 'webp', mime: 'image/webp', ext: '.webp' };
}

/**
 * Strictly validates an uploaded promotional image file buffer for:
 * - Non-empty payload & <= 5 MB
 * - Supported extensions/MIMEs (JPG, JPEG, PNG, WEBP only)
 * - Magic-byte + full structural header validation (rejects corrupted/spoofed files)
 * - Image dimensions within [100..6000] px
 */
export function inspectPromoImageBuffer(file) {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    return { valid: false, message: 'Uploaded image file is empty.' };
  }

  const originalName = String(file.originalname || 'promo-image.jpg').trim();
  const size = Number(file.size ?? file.buffer.length ?? 0);

  if (size <= 0) {
    return { valid: false, message: `${originalName}: File is empty.` };
  }

  if (size > PROMO_IMAGE_MAX_BYTES) {
    return {
      valid: false,
      message: `${originalName} (${formatSizeMb(size)}): File exceeds the 5 MB promotional image limit.`,
    };
  }

  const ext = path.extname(originalName).toLowerCase().replace('.', '');
  const mime = String(file.mimetype || '').toLowerCase().split(';')[0].trim();

  if (ext && !ALLOWED_EXTS.has(ext)) {
    return {
      valid: false,
      message: `${originalName}: Unsupported format ".${ext}". Allowed formats: JPG, JPEG, PNG, WEBP.`,
    };
  }
  if (!ALLOWED_MIMES.has(mime)) {
    return {
      valid: false,
      message: `${originalName}: Unsupported MIME type "${mime}". Allowed formats: JPG, JPEG, PNG, WEBP.`,
    };
  }

  const buf = file.buffer;
  let parsed = null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    parsed = parseJpegDimensions(buf);
  } else if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    parsed = parsePngDimensions(buf);
  } else if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    parsed = parseWebpDimensions(buf);
  } else {
    return {
      valid: false,
      message: `${originalName}: Corrupted or unsupported image file. Allowed formats: JPG, JPEG, PNG, WEBP.`,
    };
  }

  if (parsed?.error) {
    return {
      valid: false,
      message: `${originalName}: ${parsed.error}`,
    };
  }

  // Ensure file extension matches detected image signature
  if (ext) {
    const extNorm = ext === 'jpeg' ? 'jpg' : ext;
    if (extNorm !== parsed.format) {
      return {
        valid: false,
        message: `${originalName}: File extension (.${ext}) does not match actual ${parsed.format.toUpperCase()} content.`,
      };
    }
  }

  if (parsed.width < PROMO_IMAGE_MIN_DIM || parsed.height < PROMO_IMAGE_MIN_DIM) {
    return {
      valid: false,
      message: `${originalName} (${parsed.width}×${parsed.height}px): Image dimensions are too small. Minimum size is ${PROMO_IMAGE_MIN_DIM}×${PROMO_IMAGE_MIN_DIM}px.`,
    };
  }

  if (parsed.width > PROMO_IMAGE_MAX_DIM || parsed.height > PROMO_IMAGE_MAX_DIM) {
    return {
      valid: false,
      message: `${originalName} (${parsed.width}×${parsed.height}px): Image dimensions exceed the ${PROMO_IMAGE_MAX_DIM}×${PROMO_IMAGE_MAX_DIM}px maximum limit.`,
    };
  }

  return {
    valid: true,
    originalName,
    size,
    width: parsed.width,
    height: parsed.height,
    format: parsed.format,
    mime: parsed.mime,
    ext: ext === 'jpeg' && parsed.format === 'jpg' ? '.jpeg' : parsed.ext,
  };
}
