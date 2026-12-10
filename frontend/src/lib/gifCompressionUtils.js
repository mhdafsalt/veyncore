'use client';

const MIN_GIF_COMPRESSION_INPUT_LIMIT = 100 * 1024 * 1024; // Safety cap to avoid exhausting mobile browser RAM

export const formatGifBytes = (bytes = 0) => {
  const num = Number(bytes || 0);
  if (!Number.isFinite(num) || num <= 0) return '0 B';
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1).replace(/\.0$/, '')} KB`;
  return `${(num / (1024 * 1024)).toFixed(2).replace(/\.?0+$/, '')} MB`;
};

const formatGifLimitMb = (bytes = 0) => {
  const mb = Number(bytes || 0) / (1024 * 1024);
  if (!Number.isFinite(mb) || mb <= 0) return '10';
  return mb % 1 === 0 ? String(mb) : mb.toFixed(1).replace(/\.0$/, '');
};

/**
 * Computes safe post-compression target ceiling with safety headroom below Cloudinary's hard limit.
 */
export const computeSafeGifTargetBytes = (maxGifBytes) => {
  const limit = Math.max(256 * 1024, Number(maxGifBytes || 10 * 1024 * 1024));
  // Aim for 256 KB (or 2.5%) headroom below Cloudinary's hard byte limit
  const safetyMargin = Math.min(256 * 1024, Math.max(32 * 1024, Math.floor(limit * 0.025)));
  return Math.max(64 * 1024, limit - safetyMargin);
};

const computeHardSafetyFloorBytes = (maxGifBytes) => {
  const limit = Math.max(256 * 1024, Number(maxGifBytes || 10 * 1024 * 1024));
  return Math.max(64 * 1024, limit - Math.min(32 * 1024, Math.floor(limit * 0.005)));
};

/**
 * Lightweight GIF87a/GIF89a binary parser extracting dimensions, frame count, and GCE transparency.
 */
export const inspectGifMetadata = (bytes) => {
  const fallback = { validGif: false, width: 0, height: 0, frameCount: 0, hasTransparency: false };
  if (!(bytes instanceof Uint8Array) || bytes.length < 14) return fallback;

  const sig = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5]);
  if (sig !== 'GIF87a' && sig !== 'GIF89a') return fallback;

  const width = bytes[6] | (bytes[7] << 8);
  const height = bytes[8] | (bytes[9] << 8);
  const packedGct = bytes[10];
  let pos = 13;

  if ((packedGct & 0x80) !== 0) {
    const gctSize = 3 * (1 << ((packedGct & 0x07) + 1));
    pos += gctSize;
  }

  let frameCount = 0;
  let hasTransparency = false;

  const skipSubBlocks = () => {
    while (pos < bytes.length) {
      const len = bytes[pos++];
      if (len === 0) break;
      pos += len;
    }
  };

  while (pos < bytes.length) {
    const block = bytes[pos++];
    if (block === 0x3b) break; // GIF Trailer

    if (block === 0x21) {
      // Extension block
      if (pos >= bytes.length) break;
      const label = bytes[pos++];
      if (label === 0xf9 && pos + 5 < bytes.length) {
        const extLen = bytes[pos];
        if (extLen === 4) {
          const gcePacked = bytes[pos + 1];
          if ((gcePacked & 0x01) !== 0) {
            hasTransparency = true;
          }
        }
      }
      skipSubBlocks();
    } else if (block === 0x2c) {
      // Image Descriptor
      if (pos + 9 > bytes.length) break;
      frameCount += 1;
      const imgPacked = bytes[pos + 8];
      pos += 9;
      if ((imgPacked & 0x80) !== 0) {
        const lctSize = 3 * (1 << ((imgPacked & 0x07) + 1));
        pos += lctSize;
      }
      if (pos >= bytes.length) break;
      pos += 1; // LZW minimum code size
      skipSubBlocks();
    } else {
      break;
    }
  }

  return {
    validGif: width > 0 && height > 0 && frameCount > 0,
    width,
    height,
    frameCount,
    hasTransparency,
  };
};

const inspectGifFileMetadata = async (file) => {
  try {
    const buf = await file.arrayBuffer();
    return { buf, meta: inspectGifMetadata(new Uint8Array(buf)) };
  } catch {
    return { buf: null, meta: { validGif: false, width: 0, height: 0, frameCount: 0, hasTransparency: false } };
  }
};

const buildCompressionPasses = (origMeta, ratioOverLimit) => {
  const passes = [
    { label: 'Lossless GIF optimization', cmd: '-O2 input.gif -o /out/output.gif', scaled: false },
    { label: 'Light GIF optimization', cmd: '-O2 --lossy=25 input.gif -o /out/output.gif', scaled: false },
    { label: 'Balanced GIF optimization', cmd: '-O2 --lossy=50 input.gif -o /out/output.gif', scaled: false },
    { label: 'Palette GIF optimization', cmd: '-O1 --lossy=75 --colors=192 input.gif -o /out/output.gif', scaled: false },
    { label: 'Compact palette optimization', cmd: '-O1 --lossy=105 --colors=128 input.gif -o /out/output.gif', scaled: false },
  ];

  // Preserve original dimensions first; only scale slightly as a last resort if dimensions allow
  const canScaleMild = origMeta.width >= 260 && origMeta.height >= 160;
  if (canScaleMild) {
    passes.push({
      label: 'Adaptive resize optimization (85%)',
      cmd: '-U -O1 --scale 0.85 --lossy=85 --colors=160 input.gif -o /out/output.gif',
      scaled: true,
    });
    passes.push({
      label: 'Compact resize optimization (72%)',
      cmd: '-U -O1 --scale 0.72 --lossy=115 --colors=128 input.gif -o /out/output.gif',
      scaled: true,
    });
  }
  if (origMeta.width >= 380 && origMeta.height >= 220 && ratioOverLimit >= 1.35) {
    passes.push({
      label: 'High-ratio optimization (58%)',
      cmd: '-U -O1 --scale 0.58 --lossy=135 --colors=96 input.gif -o /out/output.gif',
      scaled: true,
    });
  }

  return passes;
};

/**
 * Automatically optimizes an oversized animated GIF in the browser using Gifsicle WASM
 * before upload whenever file.size > maxGifBytes, preserving animation and transparency.
 */
export async function compressGifIfNeeded(
  file,
  {
    maxGifBytes = 10 * 1024 * 1024,
    onProgress = null,
    onStatus = null,
  } = {}
) {
  const originalSize = Number(file?.size || 0);
  const name = String(file?.name || 'animation.gif');
  const limitBytes = Math.max(256 * 1024, Number(maxGifBytes || 10 * 1024 * 1024));
  const limitMbLabel = formatGifLimitMb(limitBytes);

  if (originalSize <= limitBytes) {
    return {
      ok: true,
      compressed: false,
      file,
      originalSize,
      finalSize: originalSize,
    };
  }

  if (originalSize > MIN_GIF_COMPRESSION_INPUT_LIMIT) {
    return {
      ok: false,
      compressed: false,
      originalSize,
      finalSize: originalSize,
      message: `${name} (${formatGifBytes(originalSize)}): File is too large to optimize safely in browser for the ${limitMbLabel} MB GIF limit. Please select a smaller GIF.`,
    };
  }

  if (typeof window === 'undefined' || typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') {
    return {
      ok: false,
      compressed: false,
      originalSize,
      finalSize: originalSize,
      message: `${name} (${formatGifBytes(originalSize)}): Exceeds the ${limitMbLabel} MB GIF upload limit and automatic compression is unavailable in this environment. Please select a smaller GIF.`,
    };
  }

  const safeTargetBytes = computeSafeGifTargetBytes(limitBytes);
  if (typeof onStatus === 'function') {
    onStatus(`Optimizing ${name} (${formatGifBytes(originalSize)}) for ${limitMbLabel} MB limit...`);
  }
  if (typeof onProgress === 'function') {
    onProgress(8);
  }

  const { buf: inputBuffer, meta: origMeta } = await inspectGifFileMetadata(file);
  if (!inputBuffer || !origMeta.validGif) {
    return {
      ok: false,
      compressed: false,
      originalSize,
      finalSize: originalSize,
      message: `${name}: Could not read valid GIF frames for compression. Please try another GIF file.`,
    };
  }

  let gifsicle;
  try {
    const mod = await import('gifsicle-wasm-browser');
    gifsicle = mod?.default || mod;
  } catch {
    return {
      ok: false,
      compressed: false,
      originalSize,
      finalSize: originalSize,
      message: `${name} (${formatGifBytes(originalSize)}): GIF optimizer failed to load. Please select a GIF under ${limitMbLabel} MB.`,
    };
  }

  const ratioOverLimit = originalSize / limitBytes;
  const passes = buildCompressionPasses(origMeta, ratioOverLimit);
  let bestCandidate = null;

  for (let i = 0; i < passes.length; i += 1) {
    const pass = passes[i];
    if (typeof onStatus === 'function') {
      onStatus(`${pass.label} (${i + 1}/${passes.length})...`);
    }
    if (typeof onProgress === 'function') {
      onProgress(Math.min(92, Math.round(12 + ((i + 1) / passes.length) * 76)));
    }

    try {
      const outputs = await gifsicle.run({
        input: [{ file: inputBuffer, name: 'input.gif' }],
        command: [pass.cmd],
      });

      const outFile = Array.isArray(outputs) && outputs[0] ? outputs[0] : null;
      if (!outFile || outFile.size <= 0) continue;

      const { meta: outMeta } = await inspectGifFileMetadata(outFile);
      if (!outMeta.validGif) continue;
      if (origMeta.frameCount > 1 && outMeta.frameCount <= 1) continue;

      // Track best valid candidate (preferring preserved transparency when animated original has alpha)
      const losesRequiredAlpha = origMeta.hasTransparency && !outMeta.hasTransparency;
      if (!bestCandidate) {
        bestCandidate = { outFile, outMeta, pass, losesAlpha: losesRequiredAlpha };
      } else if (
        (bestCandidate.losesAlpha && !losesRequiredAlpha && outFile.size <= safeTargetBytes) ||
        (bestCandidate.losesAlpha === losesRequiredAlpha && outFile.size < bestCandidate.outFile.size)
      ) {
        bestCandidate = { outFile, outMeta, pass, losesAlpha: losesRequiredAlpha };
      }

      if (outFile.size <= safeTargetBytes && (!losesRequiredAlpha || i >= passes.length - 2)) {
        const finalFileName = /\.gif$/i.test(name) ? name : `${name}.gif`;
        const wrappedFile = new File([outFile], finalFileName, {
          type: 'image/gif',
          lastModified: file.lastModified || Date.now(),
        });
        if (typeof onProgress === 'function') onProgress(100);
        return {
          ok: true,
          compressed: true,
          file: wrappedFile,
          originalSize,
          finalSize: wrappedFile.size,
          passLabel: pass.label,
          scaled: pass.scaled,
          origMeta,
          compressedMeta: outMeta,
        };
      }
    } catch {
      // Continue trying remaining optimization passes cleanly
    }
  }

  const hardSafetyCeilingBytes = computeHardSafetyFloorBytes(limitBytes);
  // Fallback check: accept best candidate if it sits below Cloudinary's hard limit with minimum headroom
  if (bestCandidate && bestCandidate.outFile.size <= hardSafetyCeilingBytes) {
    const finalFileName = /\.gif$/i.test(name) ? name : `${name}.gif`;
    const wrappedFile = new File([bestCandidate.outFile], finalFileName, {
      type: 'image/gif',
      lastModified: file.lastModified || Date.now(),
    });
    if (typeof onProgress === 'function') onProgress(100);
    return {
      ok: true,
      compressed: true,
      file: wrappedFile,
      originalSize,
      finalSize: wrappedFile.size,
      passLabel: bestCandidate.pass.label,
      scaled: bestCandidate.pass.scaled,
      origMeta,
      compressedMeta: bestCandidate.outMeta,
    };
  }

  const finalAttemptSize = bestCandidate ? bestCandidate.outFile.size : originalSize;
  const reductionNote =
    bestCandidate && bestCandidate.outFile.size < originalSize
      ? `${formatGifBytes(originalSize)} → ${formatGifBytes(finalAttemptSize)} after optimization`
      : formatGifBytes(originalSize);

  return {
    ok: false,
    compressed: Boolean(bestCandidate),
    originalSize,
    finalSize: finalAttemptSize,
    message: `${name} (${reductionNote}): Still exceeds the ${limitMbLabel} MB Cloudinary GIF limit after automatic optimization. Please select a smaller GIF.`,
  };
}
