'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
import { API_BASE_URL } from '@/lib/constants';
import { optimizeImageUrl } from '@/lib/imageUtils';
import { uploadMediaFilesBatch } from '@/lib/mediaUploadUtils';
import {
  normalizeSizeName,
  normalizeSizeList,
  normalizeColorName,
  normalizeHexColor,
  normalizeSku,
  generateStableVariantId,
  generateVariantSku,
  computeInventorySummary,
  deriveProductImagesFromColors,
  getColorVariantMedia,
  buildColorMediaItem,
  isColorVideoUrl,
  isColorGifUrl,
  getColorVideoPosterUrl,
} from '@/lib/inventoryUtils';

const QUICK_COLOR_PRESETS = [
  { name: 'Black', hex: '#111827' },
  { name: 'White', hex: '#F9FAFB' },
  { name: 'Red', hex: '#DC2626' },
  { name: 'Blue', hex: '#2563EB' },
  { name: 'Grey', hex: '#6B7280' },
  { name: 'Beige', hex: '#D6C7B2' },
];

export default function ColorVariantInventoryEditor({
  formData,
  setFormData,
  isObjectCategory = false,
  onInventoryError,
  onUploadStateChange = null,
  onTrackSessionUpload = null,
  onRemoveSessionUpload = null,
}) {
  const colorVariants = Array.isArray(formData?.colorVariants) ? formData.colorVariants : [];

  const [sizeDrafts, setSizeDrafts] = useState({});
  const [urlDrafts, setUrlDrafts] = useState({});
  const [urlInputOpenMap, setUrlInputOpenMap] = useState({});
  const [urlVerifyingColorId, setUrlVerifyingColorId] = useState('');
  const [urlPreviewFailedMap, setUrlPreviewFailedMap] = useState({});
  const [uploadingColorId, setUploadingColorId] = useState('');
  const [uploadProgressMap, setUploadProgressMap] = useState({});
  const [uploadLabelMap, setUploadLabelMap] = useState({});
  const [colorUploadErrors, setColorUploadErrors] = useState({});
  const [colorUploadNotices, setColorUploadNotices] = useState({});
  const [pendingColorRemove, setPendingColorRemove] = useState(null);
  const [pendingSizeRemove, setPendingSizeRemove] = useState(null);
  const [dragMediaState, setDragMediaState] = useState(null);
  const [dragOverTarget, setDragOverTarget] = useState(null);
  const [dropZoneActiveColorId, setDropZoneActiveColorId] = useState('');

  const fileInputRefsMap = useRef(new Map());
  const localPreviewUrlsRef = useRef(new Map());
  const fingerprintByColorUrlRef = useRef(new Map());
  const uploadedFingerprintsByColorRef = useRef(new Map());
  const activeUploadLockRef = useRef(false);
  const activeXhrRef = useRef(null);

  useEffect(() => {
    if (typeof onUploadStateChange === 'function') {
      onUploadStateChange({ isUploading: Boolean(uploadingColorId) });
    }
  }, [uploadingColorId, onUploadStateChange]);

  useEffect(() => {
    const localPreviewMap = localPreviewUrlsRef.current;
    return () => {
      if (typeof onUploadStateChange === 'function') {
        onUploadStateChange({ isUploading: false });
      }
      if (activeXhrRef.current) {
        try {
          activeXhrRef.current.abort();
        } catch {}
      }
      localPreviewMap.forEach((blobUrl) => {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {}
      });
      localPreviewMap.clear();
    };
  }, [onUploadStateChange]);

  const summary = useMemo(
    () =>
      computeInventorySummary({
        inventoryMode: 'color_size',
        hasColorVariants: true,
        colorVariants,
      }),
    [colorVariants]
  );

  const duplicateSkuSet = useMemo(() => {
    const counts = new Map();
    for (const c of colorVariants) {
      for (const sv of c?.sizeVariants || []) {
        const sku = normalizeSku(sv?.sku);
        if (!sku) continue;
        counts.set(sku, (counts.get(sku) || 0) + 1);
      }
    }
    const dups = new Set();
    counts.forEach((count, sku) => {
      if (count > 1) dups.add(sku);
    });
    return dups;
  }, [colorVariants]);

  const duplicateColorNameSet = useMemo(() => {
    const counts = new Map();
    for (const c of colorVariants) {
      const k = normalizeColorName(c?.name).toLowerCase();
      if (!k) continue;
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const dups = new Set();
    counts.forEach((count, k) => {
      if (count > 1) dups.add(k);
    });
    return dups;
  }, [colorVariants]);

  const syncFormColorVariants = (updater) => {
    setFormData((prev) => {
      const current = Array.isArray(prev.colorVariants) ? prev.colorVariants : [];
      const nextColors = typeof updater === 'function' ? updater(current, prev) : updater;
      const calc = computeInventorySummary({
        inventoryMode: 'color_size',
        hasColorVariants: true,
        colorVariants: nextColors,
      });
      const derivedSizes = normalizeSizeList(
        nextColors
          .filter((c) => c?.isActive !== false)
          .flatMap((c) =>
            (c?.sizeVariants || [])
              .filter((sv) => sv?.isActive !== false)
              .map((sv) => sv?.size)
          )
      );
      const derivedMedia = deriveProductImagesFromColors(nextColors);
      const hadAnyColorImg = derivedMedia.images.length > 0;

      return {
        ...prev,
        inventoryMode: 'color_size',
        hasColorVariants: true,
        colorVariants: nextColors,
        images: hadAnyColorImg ? derivedMedia.images : [],
        thumbnail: hadAnyColorImg ? derivedMedia.thumbnail : '',
        availableSizes: derivedSizes.length > 0 ? derivedSizes.join(', ') : prev.availableSizes,
        stock: calc.totalPhysicalStock,
        reservedStock: calc.totalReservedStock,
        inStock: calc.inStock,
      };
    });
  };

  const getUniqueDefaultSizesForNewColor = () => {
    if (isObjectCategory) return ['ONE SIZE'];
    const base = normalizeSizeList(
      String(formData?.availableSizes || '')
        .split(',')
        .map((s) => s.trim())
    );
    return base.length > 0 ? base : ['S', 'M', 'L', 'XL'];
  };

  const handleAddColor = (preset = null) => {
    if (onInventoryError) onInventoryError('');
    setPendingColorRemove(null);

    const existingNames = new Set(
      colorVariants.map((c) => normalizeColorName(c?.name).toLowerCase()).filter(Boolean)
    );
    let chosenName = preset?.name || '';
    let chosenHex = preset?.hex || '#111827';

    if (!chosenName) {
      const unusedPreset = QUICK_COLOR_PRESETS.find(
        (p) => !existingNames.has(p.name.toLowerCase())
      );
      if (unusedPreset) {
        chosenName = unusedPreset.name;
        chosenHex = unusedPreset.hex;
      } else {
        let idx = colorVariants.length + 1;
        while (existingNames.has(`color ${idx}`)) idx += 1;
        chosenName = `Color ${idx}`;
      }
    } else if (existingNames.has(chosenName.toLowerCase())) {
      if (onInventoryError) onInventoryError(`Color "${chosenName}" already exists on this product.`);
      return;
    }

    const colorId = generateStableVariantId('col');
    const sizesForNewColor = getUniqueDefaultSizesForNewColor();
    const existingSkus = new Set(
      colorVariants.flatMap((c) =>
        (c?.sizeVariants || []).map((sv) => normalizeSku(sv?.sku)).filter(Boolean)
      )
    );

    const newSizeVariants = sizesForNewColor.map((size) => {
      const baseSku = generateVariantSku({
        productHandle: formData?.handle,
        productTitle: formData?.title,
        colorName: chosenName,
        size,
      });
      let sku = baseSku;
      let suffix = 2;
      while (existingSkus.has(sku)) {
        sku = `${baseSku}-${suffix}`;
        suffix += 1;
      }
      existingSkus.add(sku);
      return {
        variantId: generateStableVariantId('var'),
        size,
        sku,
        stock: 0,
        reservedStock: 0,
        isActive: true,
      };
    });

    syncFormColorVariants((curr) => [
      ...curr,
      {
        colorId,
        name: chosenName,
        hex: chosenHex,
        skuPrefix: '',
        images: [],
        isActive: true,
        sizeVariants: newSizeVariants,
      },
    ]);
  };

  const handleMoveColorOrder = (fromIndex, toIndex) => {
    if (toIndex < 0 || toIndex >= colorVariants.length || fromIndex === toIndex) return;
    if (onInventoryError) onInventoryError('');
    syncFormColorVariants((curr) => {
      const next = [...curr];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const handleUpdateColorField = (colorId, patch) => {
    if (onInventoryError) onInventoryError('');
    syncFormColorVariants((curr) =>
      curr.map((c) => (c.colorId === colorId ? { ...c, ...patch } : c))
    );
  };

  const handleRequestRemoveColor = (color) => {
    if (colorVariants.length <= 1) {
      if (onInventoryError) {
        onInventoryError('At least one color is required when using Product Colors.');
      }
      return;
    }
    const colorReserved = (color.sizeVariants || []).reduce(
      (sum, sv) => sum + Math.max(0, Math.floor(Number(sv?.reservedStock) || 0)),
      0
    );
    if (colorReserved > 0) {
      if (onInventoryError) {
        onInventoryError(
          `Cannot remove "${color.name}" because ${colorReserved} unit(s) are currently reserved by open orders.`
        );
      }
      return;
    }
    const colorStock = (color.sizeVariants || []).reduce(
      (sum, sv) => sum + Math.max(0, Math.floor(Number(sv?.stock) || 0)),
      0
    );
    if (colorStock > 0) {
      setPendingColorRemove({
        colorId: color.colorId,
        name: color.name,
        stock: colorStock,
      });
      return;
    }
    syncFormColorVariants((curr) => curr.filter((c) => c.colorId !== color.colorId));
  };

  const handleConfirmRemoveColor = () => {
    if (!pendingColorRemove) return;
    syncFormColorVariants((curr) => curr.filter((c) => c.colorId !== pendingColorRemove.colorId));
    setPendingColorRemove(null);
    if (onInventoryError) onInventoryError('');
  };

  const handleColorSizeStockChange = (colorId, variantId, rawValue) => {
    if (onInventoryError) onInventoryError('');
    const color = colorVariants.find((c) => c.colorId === colorId);
    const targetSv = color?.sizeVariants?.find((sv) => sv.variantId === variantId);
    if (!targetSv) return;

    if (rawValue === '') {
      syncFormColorVariants((curr) =>
        curr.map((c) =>
          c.colorId !== colorId
            ? c
            : {
                ...c,
                sizeVariants: c.sizeVariants.map((sv) =>
                  sv.variantId === variantId ? { ...sv, stock: '' } : sv
                ),
              }
        )
      );
      return;
    }

    if (!/^\d+$/.test(String(rawValue).trim())) {
      if (onInventoryError) {
        onInventoryError(
          `Stock for ${color.name} / ${targetSv.size} must be a whole number (0 or higher).`
        );
      }
      return;
    }

    const parsed = parseInt(rawValue, 10);
    const reserved = Math.max(0, Number(targetSv.reservedStock) || 0);
    if (parsed < reserved && onInventoryError) {
      onInventoryError(
        `Stock for ${color.name} / ${targetSv.size} cannot be less than ${reserved} reserved unit(s).`
      );
    }

    syncFormColorVariants((curr) =>
      curr.map((c) =>
        c.colorId !== colorId
          ? c
          : {
              ...c,
              sizeVariants: c.sizeVariants.map((sv) =>
                sv.variantId === variantId ? { ...sv, stock: parsed } : sv
              ),
            }
      )
    );
  };

  const handleStepColorSizeStock = (colorId, variantId, delta) => {
    const color = colorVariants.find((c) => c.colorId === colorId);
    const sv = color?.sizeVariants?.find((row) => row.variantId === variantId);
    if (!sv) return;
    const current = Math.max(0, Math.floor(Number(sv.stock) || 0));
    const reserved = Math.max(0, Math.floor(Number(sv.reservedStock) || 0));
    if (delta < 0 && current <= reserved && reserved > 0) {
      if (onInventoryError) {
        onInventoryError(
          `${color.name} / ${sv.size} has ${reserved} unit(s) reserved and cannot go lower.`
        );
      }
      return;
    }
    handleColorSizeStockChange(colorId, variantId, String(Math.max(reserved, current + delta)));
  };

  const handleColorSizeSkuChange = (colorId, variantId, value) => {
    if (onInventoryError) onInventoryError('');
    syncFormColorVariants((curr) =>
      curr.map((c) =>
        c.colorId !== colorId
          ? c
          : {
              ...c,
              sizeVariants: c.sizeVariants.map((sv) =>
                sv.variantId === variantId ? { ...sv, sku: value.toUpperCase() } : sv
              ),
            }
      )
    );
  };

  const handleRegenerateColorSkus = (colorId) => {
    if (onInventoryError) onInventoryError('');
    syncFormColorVariants((curr) => {
      const taken = new Set();
      curr.forEach((c) => {
        if (c.colorId === colorId) return;
        (c.sizeVariants || []).forEach((sv) => {
          const s = normalizeSku(sv.sku);
          if (s) taken.add(s);
        });
      });

      return curr.map((c) => {
        if (c.colorId !== colorId) return c;
        return {
          ...c,
          sizeVariants: (c.sizeVariants || []).map((sv) => {
            const base = generateVariantSku({
              productHandle: formData?.handle,
              productTitle: formData?.title,
              colorName: c.name,
              colorSkuPrefix: c.skuPrefix,
              size: sv.size,
            });
            let cand = base;
            let suffix = 2;
            while (taken.has(cand)) {
              cand = `${base}-${suffix}`;
              suffix += 1;
            }
            taken.add(cand);
            return { ...sv, sku: cand };
          }),
        };
      });
    });
  };

  const handleFillColorStock = (colorId, qty) => {
    if (onInventoryError) onInventoryError('');
    syncFormColorVariants((curr) =>
      curr.map((c) =>
        c.colorId !== colorId
          ? c
          : {
              ...c,
              sizeVariants: (c.sizeVariants || []).map((sv) => ({
                ...sv,
                stock: Math.max(Math.max(0, Math.floor(Number(sv.reservedStock) || 0)), qty),
              })),
            }
      )
    );
  };

  const handleAddSizeToColor = (colorId, explicitSize = null) => {
    const rawDraft = explicitSize !== null ? explicitSize : sizeDrafts[colorId] || '';
    const cleanSize = normalizeSizeName(rawDraft);
    if (!cleanSize) return;

    const color = colorVariants.find((c) => c.colorId === colorId);
    if (!color) return;

    if ((color.sizeVariants || []).some((sv) => normalizeSizeName(sv.size) === cleanSize)) {
      if (onInventoryError) {
        onInventoryError(`Size "${cleanSize}" already exists in color "${color.name}".`);
      }
      return;
    }

    const existingSkus = new Set(
      colorVariants.flatMap((c) =>
        (c?.sizeVariants || []).map((sv) => normalizeSku(sv?.sku)).filter(Boolean)
      )
    );
    const baseSku = generateVariantSku({
      productHandle: formData?.handle,
      productTitle: formData?.title,
      colorName: color.name,
      colorSkuPrefix: color.skuPrefix,
      size: cleanSize,
    });
    let sku = baseSku;
    let suffix = 2;
    while (existingSkus.has(sku)) {
      sku = `${baseSku}-${suffix}`;
      suffix += 1;
    }

    syncFormColorVariants((curr) =>
      curr.map((c) =>
        c.colorId !== colorId
          ? c
          : {
              ...c,
              sizeVariants: [
                ...(c.sizeVariants || []),
                {
                  variantId: generateStableVariantId('var'),
                  size: cleanSize,
                  sku,
                  stock: 0,
                  reservedStock: 0,
                  isActive: true,
                },
              ],
            }
      )
    );

    if (explicitSize === null) {
      setSizeDrafts((prev) => ({ ...prev, [colorId]: '' }));
    }
    if (onInventoryError) onInventoryError('');
  };

  const handleApplySizePresetToColor = (colorId, presetSizes) => {
    const color = colorVariants.find((c) => c.colorId === colorId);
    if (!color) return;
    const hasReserved = (color.sizeVariants || []).some(
      (sv) => Number(sv?.reservedStock || 0) > 0
    );
    if (hasReserved) {
      if (onInventoryError) {
        onInventoryError(
          `Cannot replace sizes in "${color.name}" while sizes hold active order reservations. Add individual sizes instead.`
        );
      }
      return;
    }

    const existingSkus = new Set(
      colorVariants
        .filter((c) => c.colorId !== colorId)
        .flatMap((c) => (c?.sizeVariants || []).map((sv) => normalizeSku(sv?.sku)).filter(Boolean))
    );
    const prevBySize = new Map(
      (color.sizeVariants || []).map((sv) => [normalizeSizeName(sv.size), sv])
    );

    const nextRows = normalizeSizeList(presetSizes).map((sz) => {
      const prevRow = prevBySize.get(sz);
      if (prevRow) {
        if (prevRow.sku) existingSkus.add(normalizeSku(prevRow.sku));
        return prevRow;
      }
      const base = generateVariantSku({
        productHandle: formData?.handle,
        productTitle: formData?.title,
        colorName: color.name,
        colorSkuPrefix: color.skuPrefix,
        size: sz,
      });
      let sku = base;
      let n = 2;
      while (existingSkus.has(sku)) {
        sku = `${base}-${n}`;
        n += 1;
      }
      existingSkus.add(sku);
      return {
        variantId: generateStableVariantId('var'),
        size: sz,
        sku,
        stock: 0,
        reservedStock: 0,
        isActive: true,
      };
    });

    syncFormColorVariants((curr) =>
      curr.map((c) => (c.colorId === colorId ? { ...c, sizeVariants: nextRows } : c))
    );
    if (onInventoryError) onInventoryError('');
  };

  const handleRequestRemoveSizeFromColor = (color, sv) => {
    if ((color.sizeVariants || []).length <= 1) {
      if (onInventoryError) {
        onInventoryError(`Color "${color.name}" must keep at least one size.`);
      }
      return;
    }
    const reserved = Math.max(0, Math.floor(Number(sv.reservedStock) || 0));
    if (reserved > 0) {
      if (onInventoryError) {
        onInventoryError(
          `Cannot remove ${color.name} / ${sv.size} because ${reserved} unit(s) are reserved by open orders.`
        );
      }
      return;
    }
    const stock = Math.max(0, Math.floor(Number(sv.stock) || 0));
    if (stock > 0) {
      setPendingSizeRemove({
        colorId: color.colorId,
        colorName: color.name,
        variantId: sv.variantId,
        size: sv.size,
        stock,
      });
      return;
    }
    syncFormColorVariants((curr) =>
      curr.map((c) =>
        c.colorId !== color.colorId
          ? c
          : {
              ...c,
              sizeVariants: c.sizeVariants.filter((row) => row.variantId !== sv.variantId),
            }
      )
    );
  };

  const handleConfirmRemoveSize = () => {
    if (!pendingSizeRemove) return;
    syncFormColorVariants((curr) =>
      curr.map((c) =>
        c.colorId !== pendingSizeRemove.colorId
          ? c
          : {
              ...c,
              sizeVariants: c.sizeVariants.filter(
                (row) => row.variantId !== pendingSizeRemove.variantId
              ),
            }
      )
    );
    setPendingSizeRemove(null);
    if (onInventoryError) onInventoryError('');
  };

  const syncColorMediaArray = (color, nextMediaList) => {
    const clean = (Array.isArray(nextMediaList) ? nextMediaList : []).map((item, idx) => ({
      ...item,
      isPrimary: idx === 0,
      order: idx,
    }));
    return {
      ...color,
      media: clean,
      images: clean.map((m) => m.url),
    };
  };

  const handleUploadColorImages = async (
    colorId,
    pickedFiles,
    { allowGif = true, allowVideo = true } = {}
  ) => {
    if (!pickedFiles || pickedFiles.length === 0) return;
    if (activeUploadLockRef.current) return;

    activeUploadLockRef.current = true;
    setUploadingColorId(colorId);
    setUploadProgressMap((prev) => ({ ...prev, [colorId]: 5 }));
    setUploadLabelMap((prev) => ({ ...prev, [colorId]: 'Checking selected media...' }));
    setColorUploadErrors((prev) => ({ ...prev, [colorId]: [] }));
    setColorUploadNotices((prev) => ({ ...prev, [colorId]: null }));
    if (onInventoryError) onInventoryError('');

    const getColorFpSet = () => {
      if (!uploadedFingerprintsByColorRef.current.has(colorId)) {
        uploadedFingerprintsByColorRef.current.set(colorId, new Set());
      }
      return uploadedFingerprintsByColorRef.current.get(colorId);
    };

    try {
      const fpSet = getColorFpSet();
      const { uploadedEntries, errors } = await uploadMediaFilesBatch({
        files: pickedFiles,
        allowGif,
        allowVideo,
        isDuplicateFingerprint: (fp) => fpSet.has(fp),
        onProgress: (pct) =>
          setUploadProgressMap((prev) => ({ ...prev, [colorId]: Math.max(5, pct) })),
        onStatusLabel: (label) =>
          setUploadLabelMap((prev) => ({ ...prev, [colorId]: label })),
        onRegisterXhr: (xhr) => {
          activeXhrRef.current = xhr;
        },
      });

      const uploadedMediaItems = [];
      for (const item of uploadedEntries) {
        const asset = item?.asset || {};
        const assetUrl = String(asset.url || '').trim();
        if (!assetUrl) continue;

        const mediaItem = buildColorMediaItem(
          {
            url: assetUrl,
            mediaType: asset.mediaType || asset.mediaCategory || '',
            format: asset.format || '',
            publicId: asset.publicId || '',
            resourceType: asset.resourceType || '',
          },
          0
        );
        if (mediaItem) uploadedMediaItems.push(mediaItem);

        if (item.fingerprint) {
          fpSet.add(item.fingerprint);
          fingerprintByColorUrlRef.current.set(`${colorId}::${assetUrl}`, item.fingerprint);
        }
        if (item.canLocalPreview && item.localFile && !localPreviewUrlsRef.current.has(assetUrl)) {
          try {
            localPreviewUrlsRef.current.set(assetUrl, URL.createObjectURL(item.localFile));
          } catch {}
        }
        if (typeof onTrackSessionUpload === 'function') {
          onTrackSessionUpload(assetUrl);
        }
      }

      if (uploadedMediaItems.length > 0) {
        syncFormColorVariants((curr) =>
          curr.map((c) => {
            if (c.colorId !== colorId) return c;
            const existingMedia = getColorVariantMedia(c);
            const seenUrls = new Set(existingMedia.map((m) => m.url));
            const mergedMedia = [...existingMedia];
            uploadedMediaItems.forEach((mItem) => {
              if (!seenUrls.has(mItem.url)) {
                seenUrls.add(mItem.url);
                mergedMedia.push(mItem);
              }
            });
            return syncColorMediaArray(c, mergedMedia);
          })
        );
      }

      setColorUploadErrors((prev) => ({ ...prev, [colorId]: errors }));
      if (errors.length > 0 && uploadedMediaItems.length > 0) {
        setColorUploadNotices((prev) => ({
          ...prev,
          [colorId]: {
            type: 'warning',
            text: `${uploadedMediaItems.length} uploaded, ${errors.length} could not be added.`,
          },
        }));
      } else if (errors.length > 0) {
        setColorUploadNotices((prev) => ({
          ...prev,
          [colorId]: {
            type: 'error',
            text: 'Media upload failed. Please check the message below.',
          },
        }));
      } else if (uploadedMediaItems.length > 0) {
        setColorUploadNotices((prev) => ({
          ...prev,
          [colorId]: {
            type: 'success',
            text: `✓ ${uploadedMediaItems.length} media file${uploadedMediaItems.length > 1 ? 's' : ''} uploaded`,
          },
        }));
      }
    } catch (err) {
      const msg = err?.message || 'Failed to upload color media.';
      setColorUploadErrors((prev) => ({ ...prev, [colorId]: [msg] }));
      setColorUploadNotices((prev) => ({
        ...prev,
        [colorId]: { type: 'error', text: msg },
      }));
      if (onInventoryError) onInventoryError(msg);
    } finally {
      activeUploadLockRef.current = false;
      activeXhrRef.current = null;
      const inputEl = fileInputRefsMap.current.get(colorId);
      if (inputEl) {
        try {
          inputEl.value = '';
        } catch {}
      }
      setUploadingColorId('');
      setUploadProgressMap((prev) => {
        const next = { ...prev };
        delete next[colorId];
        return next;
      });
      setUploadLabelMap((prev) => {
        const next = { ...prev };
        delete next[colorId];
        return next;
      });
    }
  };

  const handleAddColorImageUrl = async (colorId) => {
    const rawUrl = String(urlDrafts[colorId] || '').trim();
    if (!rawUrl || urlVerifyingColorId) return;
    if (onInventoryError) onInventoryError('');
    setColorUploadErrors((prev) => ({ ...prev, [colorId]: [] }));
    setColorUploadNotices((prev) => ({ ...prev, [colorId]: null }));

    if (/^(javascript|vbscript|data:text):/i.test(rawUrl)) {
      const errMsg = 'Unsafe URL scheme is not allowed.';
      setColorUploadErrors((prev) => ({ ...prev, [colorId]: [errMsg] }));
      return;
    }

    if (!rawUrl.startsWith('/') && !/^https?:\/\/\S+/i.test(rawUrl) && !/^data:(?:image|video)\//i.test(rawUrl)) {
      const errMsg = 'Enter a valid https:// media URL or /uploads/ path pointing directly to an image, GIF, or MP4/MOV video.';
      setColorUploadErrors((prev) => ({ ...prev, [colorId]: [errMsg] }));
      return;
    }

    if (/\.(?:webm|avi|mkv|wmv|flv|ogv|m4v|svg|pdf|html?|php|aspx?)(?:\?|#|$)/i.test(rawUrl.split(/[?#]/)[0])) {
      const errMsg = 'Unsupported URL format. Paste a direct JPG, PNG, WebP, GIF, MP4, or MOV media link (not a webpage or unsupported file).';
      setColorUploadErrors((prev) => ({ ...prev, [colorId]: [errMsg] }));
      return;
    }

    setUrlVerifyingColorId(colorId);
    let verifiedEntry = null;
    try {
      const token =
        typeof window !== 'undefined' ? localStorage.getItem('veyncore_token') || '' : '';
      const res = await fetch(`${API_BASE_URL}/api/upload/verify-media-url`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ url: rawUrl, allowImages: true }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.valid) {
        const msg =
          json?.message ||
          'This URL does not point to a valid, reachable image (JPG/PNG/WebP), GIF, or video (MP4/MOV).';
        setColorUploadErrors((prev) => ({ ...prev, [colorId]: [msg] }));
        setColorUploadNotices((prev) => ({
          ...prev,
          [colorId]: { type: 'error', text: msg },
        }));
        return;
      }
      verifiedEntry = {
        url: json.url || rawUrl,
        mediaType:
          json.mediaType === 'mp4'
            ? 'video'
            : json.mediaType === 'gif'
            ? 'gif'
            : json.mediaType === 'image'
            ? 'image'
            : '',
        format: json.format || '',
      };
    } catch {
      const errMsg = 'Unable to verify that media URL right now. Please check the link and try again.';
      setColorUploadErrors((prev) => ({ ...prev, [colorId]: [errMsg] }));
      return;
    } finally {
      setUrlVerifyingColorId('');
    }

    const newItem = buildColorMediaItem(verifiedEntry || rawUrl, 0);
    if (!newItem) return;

    let added = false;
    syncFormColorVariants((curr) =>
      curr.map((c) => {
        if (c.colorId !== colorId) return c;
        const existingMedia = getColorVariantMedia(c);
        if (existingMedia.some((m) => m.url === newItem.url)) return c;
        added = true;
        return syncColorMediaArray(c, [...existingMedia, newItem]);
      })
    );
    if (added) {
      setColorUploadNotices((prev) => ({
        ...prev,
        [colorId]: {
          type: 'success',
          text: `✓ Added ${newItem.type === 'video' ? 'video' : newItem.type === 'gif' ? 'GIF' : 'image'} URL`,
        },
      }));
    }
    setUrlDrafts((prev) => ({ ...prev, [colorId]: '' }));
    setUrlPreviewFailedMap((prev) => {
      const next = { ...prev };
      delete next[colorId];
      return next;
    });
    setUrlInputOpenMap((prev) => ({ ...prev, [colorId]: false }));
  };

  const handleMoveColorImage = (colorId, fromIndex, toIndex) => {
    syncFormColorVariants((curr) =>
      curr.map((c) => {
        if (c.colorId !== colorId) return c;
        const existing = [...getColorVariantMedia(c)];
        if (
          fromIndex < 0 ||
          fromIndex >= existing.length ||
          toIndex < 0 ||
          toIndex >= existing.length ||
          fromIndex === toIndex
        ) {
          return c;
        }
        const [moved] = existing.splice(fromIndex, 1);
        existing.splice(toIndex, 0, moved);
        return syncColorMediaArray(c, existing);
      })
    );
  };

  const handlePromoteColorImage = (colorId, imgUrl) => {
    syncFormColorVariants((curr) =>
      curr.map((c) => {
        if (c.colorId !== colorId) return c;
        const existing = getColorVariantMedia(c);
        const promoted = existing.find((m) => m.url === imgUrl);
        if (!promoted) return c;
        return syncColorMediaArray(c, [promoted, ...existing.filter((m) => m.url !== imgUrl)]);
      })
    );
  };

  const handleRemoveColorImage = (colorId, imgUrl) => {
    const fpKey = `${colorId}::${imgUrl}`;
    const fp = fingerprintByColorUrlRef.current.get(fpKey);
    if (fp) {
      fingerprintByColorUrlRef.current.delete(fpKey);
      uploadedFingerprintsByColorRef.current.get(colorId)?.delete(fp);
    }

    syncFormColorVariants((curr) => {
      const nextColors = curr.map((c) => {
        if (c.colorId !== colorId) return c;
        const existing = getColorVariantMedia(c);
        return syncColorMediaArray(
          c,
          existing.filter((m) => m.url !== imgUrl)
        );
      });

      const stillUsedAnywhere = nextColors.some(
        (c) => getColorVariantMedia(c).some((m) => m.url === imgUrl)
      );
      if (!stillUsedAnywhere) {
        const localUrl = localPreviewUrlsRef.current.get(imgUrl);
        if (localUrl) {
          try {
            URL.revokeObjectURL(localUrl);
          } catch {}
          localPreviewUrlsRef.current.delete(imgUrl);
        }
        if (typeof onRemoveSessionUpload === 'function') {
          onRemoveSessionUpload(imgUrl);
        }
      }
      return nextColors;
    });
  };

  return (
    <div className="color-variants-editor" data-testid="color-variants-editor">
      <p className="color-variants-editor__intro">
        Add each color you sell below. Upload photos, choose a color swatch, and set sizes and stock for every color.
      </p>

      {/* Top Action & Quick Color Presets */}
      <div className="color-variants-editor__toolbar">
        <div className="product-modal__inventory-presets">
          <span className="product-modal__inventory-presets-label">Quick colors:</span>
          {QUICK_COLOR_PRESETS.map((preset) => {
            const exists = colorVariants.some(
              (c) => normalizeColorName(c?.name).toLowerCase() === preset.name.toLowerCase()
            );
            return (
              <button
                key={preset.name}
                type="button"
                className="color-variant-preset-chip"
                disabled={exists}
                onClick={() => handleAddColor(preset)}
                title={exists ? `${preset.name} already added` : `Add ${preset.name}`}
              >
                <span
                  className="color-variant-preset-chip__dot"
                  style={{ backgroundColor: preset.hex }}
                  aria-hidden="true"
                />
                <span>{preset.name}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className="product-modal__inventory-add-btn"
          onClick={() => handleAddColor(null)}
        >
          + Add Color
        </button>
      </div>

      {/* Confirmation Banner for Color Deletion */}
      {pendingColorRemove && (
        <div className="product-modal__removal-confirm" role="alertdialog" aria-label="Confirm color removal">
          <div className="product-modal__removal-confirm-text">
            <strong>Confirm removing color &ldquo;{pendingColorRemove.name}&rdquo;</strong>
            <span>
              This color currently has {pendingColorRemove.stock} unit(s) in stock.
            </span>
          </div>
          <div className="product-modal__removal-confirm-actions">
            <button
              type="button"
              className="product-modal__removal-btn product-modal__removal-btn--cancel"
              onClick={() => setPendingColorRemove(null)}
            >
              Keep Color
            </button>
            <button
              type="button"
              className="product-modal__removal-btn product-modal__removal-btn--danger"
              onClick={handleConfirmRemoveColor}
            >
              Confirm Remove Color
            </button>
          </div>
        </div>
      )}

      {/* Confirmation Banner for Size Deletion Inside a Color */}
      {pendingSizeRemove && (
        <div className="product-modal__removal-confirm" role="alertdialog" aria-label="Confirm size removal">
          <div className="product-modal__removal-confirm-text">
            <strong>
              Confirm removing {pendingSizeRemove.colorName} / {pendingSizeRemove.size}
            </strong>
            <span>This size currently has {pendingSizeRemove.stock} unit(s) in stock.</span>
          </div>
          <div className="product-modal__removal-confirm-actions">
            <button
              type="button"
              className="product-modal__removal-btn product-modal__removal-btn--cancel"
              onClick={() => setPendingSizeRemove(null)}
            >
              Keep Size
            </button>
            <button
              type="button"
              className="product-modal__removal-btn product-modal__removal-btn--danger"
              onClick={handleConfirmRemoveSize}
            >
              Confirm Remove
            </button>
          </div>
        </div>
      )}

      {/* Individual Color Variant Cards */}
      <div className="color-variants-editor__list">
        {colorVariants.map((color, colorIndex) => {
          const cSummary = summary.colorVariants.find((s) => s.colorId === color.colorId) || {
            totalPhysicalStock: 0,
            totalReservedStock: 0,
            totalAvailableStock: 0,
          };
          const colorLabel = color.name?.trim() || `Color #${colorIndex + 1}`;
          const cleanNameKey = normalizeColorName(color.name).toLowerCase();
          const hasDupName = cleanNameKey && duplicateColorNameSet.has(cleanNameKey);
          const hexValid = Boolean(normalizeHexColor(color.hex));
          const colorReserved = cSummary.totalReservedStock;
          const colorMedia = getColorVariantMedia(color);
          const colorImgCount = colorMedia.filter((m) => m.type === 'image').length;
          const colorGifCount = colorMedia.filter((m) => m.type === 'gif').length;
          const colorVideoCount = colorMedia.filter((m) => m.type === 'video').length;
          const sizeRows = Array.isArray(color.sizeVariants) ? color.sizeVariants : [];
          const isColorUploading = uploadingColorId === color.colorId;
          const colorPct = uploadProgressMap[color.colorId] || 0;
          const colorUploadLabel = uploadLabelMap[color.colorId] || 'Uploading media...';
          const perColorErrors = colorUploadErrors[color.colorId] || [];
          const perColorNotice = colorUploadNotices[color.colorId] || null;
          const mediaInputId = `color-unified-media-input-${color.colorId}`;
          const draftUrl = String(urlDrafts[color.colorId] || '').trim();
          const showDraftUrlPreview =
            Boolean(urlInputOpenMap[color.colorId]) &&
            Boolean(draftUrl) &&
            (/^https?:\/\/\S+/i.test(draftUrl) || draftUrl.startsWith('/')) &&
            !/\.(?:html?|php|aspx?|pdf)(?:\?|#|$)/i.test(draftUrl.split(/[?#]/)[0]) &&
            !urlPreviewFailedMap[color.colorId];
          const draftUrlIsVideo = showDraftUrlPreview && isColorVideoUrl(draftUrl);

          return (
            <section
              key={color.colorId}
              className={`color-variant-card ${color.isActive === false ? 'color-variant-card--inactive' : ''}`}
              data-color-id={color.colorId}
            >
              {/* Color Header Controls */}
              <div className="color-variant-card__header">
                <div className="color-variant-card__top-bar">
                  <div className="color-variant-card__top-left">
                    <span className="color-variant-card__index">
                      {colorIndex === 0 ? '#1 DEFAULT' : `COLOR #${colorIndex + 1}`}
                    </span>
                    <span
                      className={`product-modal__inventory-status-pill ${
                        cSummary.totalAvailableStock > 0 && color.isActive !== false
                          ? 'product-modal__inventory-status-pill--ok'
                          : 'product-modal__inventory-status-pill--out'
                      }`}
                    >
                      {cSummary.totalAvailableStock} in stock
                    </span>
                  </div>

                  <div className="color-variant-card__header-actions">
                    {colorVariants.length > 1 && (
                      <div className="color-variant-card__order-btns">
                        <button
                          type="button"
                          className="product-modal__variant-action-btn"
                          disabled={colorIndex === 0}
                          onClick={() => handleMoveColorOrder(colorIndex, colorIndex - 1)}
                          title="Move this color up"
                          aria-label={`Move ${colorLabel} up`}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="product-modal__variant-action-btn"
                          disabled={colorIndex === colorVariants.length - 1}
                          onClick={() => handleMoveColorOrder(colorIndex, colorIndex + 1)}
                          title="Move this color down"
                          aria-label={`Move ${colorLabel} down`}
                        >
                          ↓
                        </button>
                      </div>
                    )}

                    <label className="color-variant-card__active-toggle">
                      <input
                        type="checkbox"
                        checked={color.isActive !== false}
                        onChange={(e) => {
                          if (!e.target.checked && colorReserved > 0) {
                            if (onInventoryError) {
                              onInventoryError(
                                `Color "${color.name}" has ${colorReserved} reserved unit(s); confirm or release open orders before hiding.`
                              );
                            }
                            return;
                          }
                          handleUpdateColorField(color.colorId, { isActive: e.target.checked });
                        }}
                      />
                      <span>{color.isActive !== false ? 'Visible' : 'Hidden'}</span>
                    </label>

                    <button
                      type="button"
                      className="product-modal__variant-action-btn product-modal__variant-action-btn--remove"
                      onClick={() => handleRequestRemoveColor(color)}
                      disabled={colorVariants.length <= 1 || colorReserved > 0}
                      title={
                        colorReserved > 0
                          ? `Cannot remove color with ${colorReserved} reserved unit(s)`
                          : colorVariants.length <= 1
                          ? 'At least one color is required'
                          : `Remove ${colorLabel}`
                      }
                    >
                      Remove Color
                    </button>
                  </div>
                </div>

                <div className="color-variant-card__identity">
                  <div className="color-variant-card__field-group color-variant-card__field-group--swatch">
                    <label className="color-variant-card__mini-label">Color</label>
                    <input
                      type="color"
                      className="color-variant-card__color-picker"
                      value={normalizeHexColor(color.hex) || '#111827'}
                      onChange={(e) =>
                        handleUpdateColorField(color.colorId, {
                          hex: e.target.value.toUpperCase(),
                        })
                      }
                      aria-label={`Color swatch for ${colorLabel}`}
                    />
                  </div>
                  <div className="color-variant-card__field-group color-variant-card__field-group--name">
                    <label className="color-variant-card__mini-label">Color Name</label>
                    <input
                      type="text"
                      className={`admin-form-input color-variant-card__name-input ${
                        hasDupName ? 'color-variant-card__input--error' : ''
                      }`}
                      value={color.name || ''}
                      onChange={(e) =>
                        handleUpdateColorField(color.colorId, { name: e.target.value })
                      }
                      placeholder="e.g. Red"
                      aria-label={`Color name #${colorIndex + 1}`}
                    />
                  </div>
                  <div className="color-variant-card__field-group color-variant-card__field-group--hex">
                    <label className="color-variant-card__mini-label">Code</label>
                    <input
                      type="text"
                      className={`admin-form-input color-variant-card__hex-input ${
                        !hexValid ? 'color-variant-card__input--error' : ''
                      }`}
                      value={color.hex || ''}
                      onChange={(e) =>
                        handleUpdateColorField(color.colorId, { hex: e.target.value.toUpperCase() })
                      }
                      placeholder="#111827"
                      maxLength={7}
                      aria-label={`HEX code for ${colorLabel}`}
                    />
                  </div>
                </div>
              </div>

              {/* Dedicated Color-Specific Media Gallery (Images + Animated GIF + MP4 Video) */}
              <div
                className={`color-variant-card__images-box ${
                  dropZoneActiveColorId === color.colorId ? 'color-variant-card__images-box--drop-active' : ''
                }`}
                onDragOver={(e) => {
                  if (e.dataTransfer?.types?.includes('Files')) {
                    e.preventDefault();
                    setDropZoneActiveColorId(color.colorId);
                  }
                }}
                onDragLeave={() => {
                  if (dropZoneActiveColorId === color.colorId) {
                    setDropZoneActiveColorId('');
                  }
                }}
                onDrop={(e) => {
                  if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
                    e.preventDefault();
                    setDropZoneActiveColorId('');
                    handleUploadColorImages(color.colorId, Array.from(e.dataTransfer.files), {
                      allowGif: true,
                      allowVideo: true,
                    });
                  }
                }}
              >
                <div className="color-variant-card__images-header">
                  <div className="color-variant-card__images-title-row">
                    <span className="color-variant-card__section-label">
                      {colorLabel.toUpperCase()} MEDIA GALLERY
                    </span>
                    <span className="color-variant-card__count-pill">
                      {colorMedia.length === 0
                        ? '0 items'
                        : [
                            colorImgCount > 0 ? `${colorImgCount} img` : '',
                            colorGifCount > 0 ? `${colorGifCount} GIF` : '',
                            colorVideoCount > 0 ? `${colorVideoCount} MP4` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                    </span>
                  </div>

                  <div className="color-variant-card__images-actions">
                    <label
                      htmlFor={mediaInputId}
                      data-testid={`color-upload-media-btn-${color.colorId}`}
                      className={`color-variant-card__upload-btn ${
                        isColorUploading ? 'color-variant-card__upload-btn--busy' : ''
                      }`}
                    >
                      <input
                        id={mediaInputId}
                        ref={(el) => {
                          if (el) fileInputRefsMap.current.set(color.colorId, el);
                          else fileInputRefsMap.current.delete(color.colorId);
                        }}
                        type="file"
                        accept="image/*,video/*,.jpg,.jpeg,.png,.webp,.heic,.heif,.gif,.mp4,.mov"
                        multiple
                        className="color-variant-card__file-input"
                        disabled={Boolean(uploadingColorId)}
                        onChange={(e) => {
                          const picked = e.target.files ? Array.from(e.target.files) : [];
                          if (picked.length > 0) {
                            handleUploadColorImages(color.colorId, picked, {
                              allowGif: true,
                              allowVideo: true,
                            });
                          }
                        }}
                      />
                      {isColorUploading ? `Uploading (${colorPct}%)...` : '+ Upload Media'}
                    </label>

                    <button
                      type="button"
                      data-testid={`color-add-url-btn-${color.colorId}`}
                      className="color-variant-card__url-toggle-btn"
                      onClick={() =>
                        setUrlInputOpenMap((prev) => ({
                          ...prev,
                          [color.colorId]: !prev[color.colorId],
                        }))
                      }
                    >
                      {urlInputOpenMap[color.colorId] ? 'Cancel URL' : '+ Add Media URL'}
                    </button>
                  </div>
                </div>

                <p className="color-variant-card__helper-text">
                  Upload photos (JPG, PNG, WebP, HEIC/HEIF), animated GIFs, or MP4/MOV videos for <strong>{colorLabel}</strong>. Drag thumbnails or use arrows to reorder. Only this color&apos;s media appears when customers choose <strong>{colorLabel}</strong>.
                </p>

                {isColorUploading && (
                  <div className="color-variant-card__progress-wrap" role="status">
                    <span className="color-variant-card__progress-label">{colorUploadLabel}</span>
                    <div className="unified-media-progress" aria-label={`Upload progress for ${colorLabel}`}>
                      <div
                        className="unified-media-progress__bar"
                        style={{ width: `${Math.min(100, Math.max(5, colorPct))}%` }}
                      />
                    </div>
                  </div>
                )}

                {urlInputOpenMap[color.colorId] && (
                  <div className="color-variant-card__url-add-wrap">
                    <div className="color-variant-card__url-add">
                      <input
                        type="url"
                        inputMode="url"
                        className="admin-form-input color-variant-card__url-input"
                        placeholder={`Paste direct image, GIF, MP4, or MOV URL for ${colorLabel}...`}
                        value={urlDrafts[color.colorId] || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setUrlDrafts((prev) => ({ ...prev, [color.colorId]: val }));
                          setUrlPreviewFailedMap((prev) => {
                            if (!prev[color.colorId]) return prev;
                            const next = { ...prev };
                            delete next[color.colorId];
                            return next;
                          });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddColorImageUrl(color.colorId);
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="product-modal__variant-action-btn color-variant-card__url-submit-btn"
                        disabled={!draftUrl || urlVerifyingColorId === color.colorId}
                        onClick={() => handleAddColorImageUrl(color.colorId)}
                      >
                        {urlVerifyingColorId === color.colorId ? 'Checking...' : 'Add'}
                      </button>
                    </div>
                    {showDraftUrlPreview && (
                      <div className="color-variant-card__url-preview">
                        {draftUrlIsVideo ? (
                          <video
                            src={draftUrl}
                            muted
                            playsInline
                            controls
                            preload="metadata"
                            className="color-variant-card__url-preview-media"
                            onError={() =>
                              setUrlPreviewFailedMap((prev) => ({ ...prev, [color.colorId]: true }))
                            }
                          />
                        ) : (
                          <img
                            src={draftUrl}
                            alt={`Preview for ${colorLabel}`}
                            className="color-variant-card__url-preview-media"
                            onError={() =>
                              setUrlPreviewFailedMap((prev) => ({ ...prev, [color.colorId]: true }))
                            }
                          />
                        )}
                        <span className="color-variant-card__url-preview-hint">
                          Preview ({draftUrlIsVideo ? 'Video' : isColorGifUrl(draftUrl) ? 'GIF' : 'Image'}) — tap Add to attach to {colorLabel}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {perColorNotice && (
                  <div
                    className={`color-variant-card__upload-notice color-variant-card__upload-notice--${perColorNotice.type}`}
                    role="status"
                  >
                    {perColorNotice.text}
                  </div>
                )}

                {perColorErrors.length > 0 && (
                  <div className="unified-media-errors" role="alert">
                    {perColorErrors.map((errMsg, errIdx) => (
                      <div key={errIdx} className="unified-media-errors__line">
                        ⚠️ {errMsg}
                      </div>
                    ))}
                  </div>
                )}

                {colorMedia.length > 0 ? (
                  <div className="color-variant-card__thumb-strip">
                    {colorMedia.map((mediaItem, idx) => {
                      const imgUrl = mediaItem.url;
                      const isVideoItem = mediaItem.type === 'video' || isColorVideoUrl(imgUrl);
                      const isGifItem = !isVideoItem && (mediaItem.type === 'gif' || isColorGifUrl(imgUrl));
                      const localBlob = localPreviewUrlsRef.current.get(imgUrl);
                      const previewSrc =
                        localBlob || (isVideoItem || isGifItem ? imgUrl : optimizeImageUrl(imgUrl, 240));
                      const posterSrc = isVideoItem ? getColorVideoPosterUrl(imgUrl) : '';
                      const isDragOver =
                        dragOverTarget?.colorId === color.colorId && dragOverTarget?.index === idx;

                      return (
                        <div
                          key={`${color.colorId}-${imgUrl}`}
                          draggable
                          onDragStart={() => setDragMediaState({ colorId: color.colorId, index: idx })}
                          onDragOver={(e) => {
                            if (dragMediaState && dragMediaState.colorId === color.colorId) {
                              e.preventDefault();
                              if (
                                dragOverTarget?.colorId !== color.colorId ||
                                dragOverTarget?.index !== idx
                              ) {
                                setDragOverTarget({ colorId: color.colorId, index: idx });
                              }
                            }
                          }}
                          onDrop={(e) => {
                            if (dragMediaState && dragMediaState.colorId === color.colorId) {
                              e.preventDefault();
                              e.stopPropagation();
                              if (dragMediaState.index !== idx) {
                                handleMoveColorImage(color.colorId, dragMediaState.index, idx);
                              }
                              setDragMediaState(null);
                              setDragOverTarget(null);
                            }
                          }}
                          onDragEnd={() => {
                            setDragMediaState(null);
                            setDragOverTarget(null);
                          }}
                          className={`color-variant-card__thumb-item ${
                            isDragOver ? 'color-variant-card__thumb-item--drag-over' : ''
                          }`}
                          data-color-media-type={mediaItem.type}
                        >
                          <div className="color-variant-card__thumb-preview-wrap">
                            {isVideoItem ? (
                              <video
                                src={previewSrc}
                                poster={posterSrc || undefined}
                                muted
                                loop
                                playsInline
                                preload="metadata"
                                className="color-variant-card__thumb-img"
                                aria-label={`${colorLabel} video ${idx + 1}`}
                              />
                            ) : (
                              <img
                                src={previewSrc}
                                alt={`${colorLabel} ${isGifItem ? 'GIF' : 'photo'} ${idx + 1}`}
                                className="color-variant-card__thumb-img"
                              />
                            )}
                            <span
                              className={`color-variant-card__media-type-badge color-variant-card__media-type-badge--${
                                isVideoItem ? 'video' : isGifItem ? 'gif' : 'image'
                              }`}
                            >
                              {isVideoItem ? 'MP4' : isGifItem ? 'GIF' : 'IMG'}
                            </span>
                          </div>
                          <div className="color-variant-card__thumb-actions">
                            {idx === 0 ? (
                              <span className="color-variant-card__primary-tag">#1 Main</span>
                            ) : (
                              <button
                                type="button"
                                className="color-variant-card__mini-btn"
                                onClick={() => handlePromoteColorImage(color.colorId, imgUrl)}
                                title={`Make this the main item for ${colorLabel}`}
                              >
                                #1
                              </button>
                            )}
                            <div className="color-variant-card__thumb-move">
                              <button
                                type="button"
                                className="color-variant-card__mini-btn"
                                disabled={idx === 0}
                                onClick={() => handleMoveColorImage(color.colorId, idx, idx - 1)}
                                title="Move item left"
                                aria-label="Move item left"
                              >
                                ←
                              </button>
                              <button
                                type="button"
                                className="color-variant-card__mini-btn"
                                disabled={idx === colorMedia.length - 1}
                                onClick={() => handleMoveColorImage(color.colorId, idx, idx + 1)}
                                title="Move item right"
                                aria-label="Move item right"
                              >
                                →
                              </button>
                              <button
                                type="button"
                                className="color-variant-card__mini-btn color-variant-card__mini-btn--del"
                                onClick={() => handleRemoveColorImage(color.colorId, imgUrl)}
                                aria-label={`Remove ${colorLabel} ${isVideoItem ? 'video' : isGifItem ? 'GIF' : 'image'} #${idx + 1}`}
                                title="Remove media"
                              >
                                ×
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="color-variant-card__fallback-hint">
                    No media added for {colorLabel} yet. Tap + Upload Media or + Add Media URL to add photos, GIFs, or videos.
                  </p>
                )}
              </div>

              {/* Per-Color Size & Stock Section */}
              <div className="color-variant-card__size-toolbar">
                <div className="product-modal__inventory-presets">
                  <span className="product-modal__inventory-presets-label">
                    {colorLabel} Size &amp; Stock:
                  </span>
                  {[0, 5, 10, 25].map((qty) => (
                    <button
                      key={qty}
                      type="button"
                      className="product-modal__inventory-preset-btn"
                      onClick={() => handleFillColorStock(color.colorId, qty)}
                    >
                      {qty === 0 ? 'All 0' : qty}
                    </button>
                  ))}
                  {!isObjectCategory ? (
                    <>
                      <button
                        type="button"
                        className="product-modal__inventory-preset-btn"
                        onClick={() => handleApplySizePresetToColor(color.colorId, ['S', 'M', 'L', 'XL'])}
                      >
                        S–XL
                      </button>
                      <button
                        type="button"
                        className="product-modal__inventory-preset-btn"
                        onClick={() =>
                          handleApplySizePresetToColor(color.colorId, ['28', '30', '32', '34', '36'])
                        }
                      >
                        28–36
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="product-modal__inventory-preset-btn"
                      onClick={() => handleApplySizePresetToColor(color.colorId, ['ONE SIZE'])}
                    >
                      ONE SIZE
                    </button>
                  )}
                  <button
                    type="button"
                    className="product-modal__inventory-preset-btn"
                    onClick={() => handleRegenerateColorSkus(color.colorId)}
                    title="Auto-generate item codes for all sizes in this color"
                  >
                    Auto Codes
                  </button>
                </div>

                <div className="product-modal__inventory-add-size">
                  <input
                    type="text"
                    className="admin-form-input product-modal__inventory-add-input"
                    value={sizeDrafts[color.colorId] || ''}
                    onChange={(e) =>
                      setSizeDrafts((prev) => ({
                        ...prev,
                        [color.colorId]: e.target.value.toUpperCase(),
                      }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddSizeToColor(color.colorId);
                      }
                    }}
                    placeholder={isObjectCategory ? 'New size (e.g. 55 CM)' : 'New size (e.g. XXL)'}
                  />
                  <button
                    type="button"
                    className="product-modal__inventory-add-btn"
                    onClick={() => handleAddSizeToColor(color.colorId)}
                  >
                    + Add Size
                  </button>
                </div>
              </div>

              {/* Independent Per-Color Sizes Table */}
              <div className="product-modal__variants-table-wrap">
                <table className="product-modal__variants-table">
                  <thead>
                    <tr>
                      <th>SIZE</th>
                      <th>ITEM CODE (SKU) *</th>
                      <th>STOCK</th>
                      <th>RESERVED</th>
                      <th>AVAILABLE</th>
                      <th>STATUS</th>
                      <th style={{ textAlign: 'right' }}>ACTION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sizeRows.map((sv) => {
                      const numericStock =
                        sv.stock === '' ? 0 : Math.max(0, Math.floor(Number(sv.stock) || 0));
                      const reserved = Math.max(0, Math.floor(Number(sv.reservedStock) || 0));
                      const available = Math.max(0, numericStock - reserved);
                      const isOut = available <= 0 || color.isActive === false || sv.isActive === false;
                      const cleanSku = normalizeSku(sv.sku);
                      const isDupSku = cleanSku && duplicateSkuSet.has(cleanSku);

                      return (
                        <tr
                          key={sv.variantId}
                          className={isOut ? 'product-modal__variant-row--out' : ''}
                          data-color-size-row={`${color.name}:${sv.size}`}
                        >
                          <td className="product-modal__cell--size" data-label="Size">
                            <span className="product-modal__variant-size-pill">{sv.size}</span>
                          </td>
                          <td className="product-modal__cell--sku" data-label="SKU">
                            <input
                              type="text"
                              className={`admin-form-input product-modal__variant-sku-input ${
                                isDupSku ? 'color-variant-card__input--error' : ''
                              }`}
                              value={sv.sku || ''}
                              placeholder="SKU"
                              onChange={(e) =>
                                handleColorSizeSkuChange(color.colorId, sv.variantId, e.target.value)
                              }
                            />
                          </td>
                          <td className="product-modal__cell--stock" data-label="Stock">
                            <div className="product-modal__variant-qty-control">
                              <button
                                type="button"
                                className="product-modal__variant-step-btn"
                                aria-label={`Decrease stock for ${colorLabel} ${sv.size}`}
                                onClick={() =>
                                  handleStepColorSizeStock(color.colorId, sv.variantId, -1)
                                }
                                disabled={numericStock <= reserved}
                              >
                                −
                              </button>
                              <input
                                type="number"
                                min={reserved}
                                step="1"
                                className="admin-form-input product-modal__variant-qty-input"
                                aria-label={`Stock for ${colorLabel} ${sv.size}`}
                                value={sv.stock === '' ? '' : sv.stock}
                                onChange={(e) =>
                                  handleColorSizeStockChange(
                                    color.colorId,
                                    sv.variantId,
                                    e.target.value
                                  )
                                }
                              />
                              <button
                                type="button"
                                className="product-modal__variant-step-btn"
                                aria-label={`Increase stock for ${colorLabel} ${sv.size}`}
                                onClick={() =>
                                  handleStepColorSizeStock(color.colorId, sv.variantId, 1)
                                }
                              >
                                +
                              </button>
                            </div>
                          </td>
                          <td className="product-modal__cell--reserved" data-label="Reserved">
                            <span
                              className={`product-modal__variant-reserved ${
                                reserved > 0 ? 'product-modal__variant-reserved--active' : ''
                              }`}
                            >
                              {reserved}
                            </span>
                          </td>
                          <td className="product-modal__cell--avail" data-label="Available">
                            <span
                              className={`product-modal__variant-avail ${
                                isOut
                                  ? 'product-modal__variant-avail--out'
                                  : 'product-modal__variant-avail--ok'
                              }`}
                            >
                              {available}
                            </span>
                          </td>
                          <td className="product-modal__cell--status" data-label="Status">
                            <span
                              className={`product-modal__variant-status ${
                                isOut
                                  ? 'product-modal__variant-status--out'
                                  : 'product-modal__variant-status--ok'
                              }`}
                            >
                              {isOut ? 'SOLD OUT' : 'IN STOCK'}
                            </span>
                          </td>
                          <td className="product-modal__cell--action" style={{ textAlign: 'right' }}>
                            <div className="product-modal__variant-actions">
                              <button
                                type="button"
                                className="product-modal__variant-action-btn"
                                onClick={() =>
                                  handleColorSizeStockChange(
                                    color.colorId,
                                    sv.variantId,
                                    String(reserved)
                                  )
                                }
                                disabled={numericStock === reserved}
                              >
                                Zero
                              </button>
                              {sizeRows.length > 1 && (
                                <button
                                  type="button"
                                  className="product-modal__variant-action-btn product-modal__variant-action-btn--remove"
                                  onClick={() => handleRequestRemoveSizeFromColor(color, sv)}
                                  disabled={reserved > 0}
                                  title={
                                    reserved > 0
                                      ? 'Reserved size cannot be removed'
                                      : `Remove size ${sv.size}`
                                  }
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
      </div>

      {/* Bottom Add Another Color Action */}
      <div className="color-variants-editor__bottom-bar">
        <button
          type="button"
          className="product-modal__inventory-add-btn"
          onClick={() => handleAddColor(null)}
        >
          + Add Another Color
        </button>
      </div>

      {/* Clean Total Stock Summary */}
      <div className="product-modal__inventory-summary-strip">
        <span>
          <strong>Total Stock:</strong> {summary.totalPhysicalStock}
        </span>
        <span>
          <strong>Reserved:</strong> {summary.totalReservedStock}
        </span>
        <span>
          <strong>Available:</strong> {summary.totalAvailableStock}
        </span>
        <span>
          <strong>Colors:</strong> {summary.activeColorsCount}/{colorVariants.length}
        </span>
      </div>
    </div>
  );
}
