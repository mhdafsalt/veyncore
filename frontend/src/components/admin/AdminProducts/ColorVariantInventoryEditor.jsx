'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
import { API_BASE_URL } from '@/lib/constants';
import { optimizeImageUrl } from '@/lib/imageUtils';
import { uploadMediaFilesBatch, formatFileSizeLabel } from '@/lib/mediaUploadUtils';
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
  const [urlVerifyingChannel, setUrlVerifyingChannel] = useState('');
  const [urlPreviewFailedMap, setUrlPreviewFailedMap] = useState({});
  const [uploadingChannel, setUploadingChannel] = useState('');
  const [uploadProgressMap, setUploadProgressMap] = useState({});
  const [uploadLabelMap, setUploadLabelMap] = useState({});
  const [channelUploadErrors, setChannelUploadErrors] = useState({});
  const [channelUploadNotices, setChannelUploadNotices] = useState({});
  const [pendingColorRemove, setPendingColorRemove] = useState(null);
  const [pendingSizeRemove, setPendingSizeRemove] = useState(null);
  const [dragMediaState, setDragMediaState] = useState(null);
  const [dragOverTarget, setDragOverTarget] = useState(null);
  const [dropZoneActiveChannel, setDropZoneActiveChannel] = useState('');

  const fileInputRefsMap = useRef(new Map());
  const localPreviewUrlsRef = useRef(new Map());
  const fingerprintByColorUrlRef = useRef(new Map());
  const uploadedFingerprintsByColorRef = useRef(new Map());
  const mediaFileInfoByUrlRef = useRef(new Map());
  const activeUploadLockRef = useRef(false);
  const activeXhrRef = useRef(null);

  useEffect(() => {
    if (typeof onUploadStateChange === 'function') {
      onUploadStateChange({ isUploading: Boolean(uploadingChannel) });
    }
  }, [uploadingChannel, onUploadStateChange]);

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

    if (!preset) {
      chosenName = '';
      chosenHex = '#111827';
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

  const syncColorMediaArray = (color, nextMediaList, preferredPrimaryUrl = null) => {
    const rawList = Array.isArray(nextMediaList) ? nextMediaList : [];
    const orderedImages = rawList.filter((m) => m && m.type === 'image');
    const orderedMotion = rawList.filter((m) => m && (m.type === 'gif' || m.type === 'video'));
    const combined = [...orderedImages, ...orderedMotion];

    let resolvedPrimaryUrl =
      preferredPrimaryUrl && combined.some((m) => m.url === preferredPrimaryUrl)
        ? preferredPrimaryUrl
        : combined.find((m) => m.isPrimary && m.type === 'image')?.url ||
          orderedImages[0]?.url ||
          combined.find((m) => m.isPrimary)?.url ||
          combined[0]?.url ||
          '';

    const clean = combined.map((item, idx) => ({
      ...item,
      isPrimary: Boolean(resolvedPrimaryUrl && item.url === resolvedPrimaryUrl),
      order: idx,
    }));
    return {
      ...color,
      media: clean,
      images: clean.map((m) => m.url),
    };
  };

  const handleUploadSectionMedia = async (
    colorId,
    section,
    pickedFiles,
    { allowImages = true, allowGif = true, allowVideo = true, inputRefKey = '' } = {}
  ) => {
    if (!pickedFiles || pickedFiles.length === 0) return;
    if (activeUploadLockRef.current) return;

    const channelKey = `${colorId}:${section}`;
    const refKey = inputRefKey || channelKey;
    activeUploadLockRef.current = true;
    setUploadingChannel(channelKey);
    setUploadProgressMap((prev) => ({ ...prev, [channelKey]: 5 }));
    setUploadLabelMap((prev) => ({
      ...prev,
      [channelKey]: section === 'image' ? 'Checking selected images...' : 'Checking selected GIF/video files...',
    }));
    setChannelUploadErrors((prev) => ({ ...prev, [channelKey]: [] }));
    setChannelUploadNotices((prev) => ({ ...prev, [channelKey]: null }));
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
        allowImages,
        allowGif,
        allowVideo,
        isDuplicateFingerprint: (fp) => fpSet.has(fp),
        onProgress: (pct) =>
          setUploadProgressMap((prev) => ({ ...prev, [channelKey]: Math.max(5, pct) })),
        onStatusLabel: (label) =>
          setUploadLabelMap((prev) => ({ ...prev, [channelKey]: label })),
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
        if (mediaItem) {
          uploadedMediaItems.push(mediaItem);
          const origName = item.localFile?.name || asset.originalName || asset.filename || '';
          const sizeBytes = Number(item.localFile?.size || asset.size || 0);
          if (origName || sizeBytes > 0) {
            mediaFileInfoByUrlRef.current.set(assetUrl, { name: origName, sizeBytes });
          }
        }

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

      setChannelUploadErrors((prev) => ({ ...prev, [channelKey]: errors }));
      if (errors.length > 0 && uploadedMediaItems.length > 0) {
        setChannelUploadNotices((prev) => ({
          ...prev,
          [channelKey]: {
            type: 'warning',
            text: `${uploadedMediaItems.length} uploaded, ${errors.length} could not be added.`,
          },
        }));
      } else if (errors.length > 0) {
        setChannelUploadNotices((prev) => ({
          ...prev,
          [channelKey]:
            errors.length === 1
              ? null
              : {
                  type: 'error',
                  text: `${errors.length} files could not be uploaded:`,
                },
        }));
      } else if (uploadedMediaItems.length > 0) {
        setChannelUploadNotices((prev) => ({
          ...prev,
          [channelKey]: {
            type: 'success',
            text: `✓ ${uploadedMediaItems.length} ${section === 'image' ? 'image' : 'media'} file${uploadedMediaItems.length > 1 ? 's' : ''} uploaded`,
          },
        }));
      }
    } catch (err) {
      const msg = err?.message || 'Failed to upload color media.';
      setChannelUploadErrors((prev) => ({ ...prev, [channelKey]: [msg] }));
      setChannelUploadNotices((prev) => ({
        ...prev,
        [channelKey]: { type: 'error', text: msg },
      }));
      if (onInventoryError) onInventoryError(msg);
    } finally {
      activeUploadLockRef.current = false;
      activeXhrRef.current = null;
      const inputEl = fileInputRefsMap.current.get(refKey);
      if (inputEl) {
        try {
          inputEl.value = '';
        } catch {}
      }
      setUploadingChannel('');
      setUploadProgressMap((prev) => {
        const next = { ...prev };
        delete next[channelKey];
        return next;
      });
      setUploadLabelMap((prev) => {
        const next = { ...prev };
        delete next[channelKey];
        return next;
      });
    }
  };

  const handleAddSectionMediaUrl = async (colorId, section) => {
    const channelKey = `${colorId}:${section}`;
    const rawUrl = String(urlDrafts[channelKey] || '').trim();
    if (!rawUrl || urlVerifyingChannel) return;
    if (onInventoryError) onInventoryError('');
    setChannelUploadErrors((prev) => ({ ...prev, [channelKey]: [] }));
    setChannelUploadNotices((prev) => ({ ...prev, [channelKey]: null }));

    if (/^(javascript|vbscript|data:text):/i.test(rawUrl)) {
      const errMsg = 'Unsafe URL scheme is not allowed.';
      setChannelUploadErrors((prev) => ({ ...prev, [channelKey]: [errMsg] }));
      return;
    }

    if (!rawUrl.startsWith('/') && !/^https?:\/\/\S+/i.test(rawUrl) && !/^data:(?:image|video)\//i.test(rawUrl)) {
      const errMsg =
        section === 'image'
          ? 'Enter a valid https:// image URL or /uploads/ path pointing directly to a JPG, PNG, or WebP image.'
          : 'Enter a valid https:// media URL or /uploads/ path pointing directly to a GIF, MP4, or MOV file.';
      setChannelUploadErrors((prev) => ({ ...prev, [channelKey]: [errMsg] }));
      return;
    }

    const cleanPathUrl = rawUrl.split(/[?#]/)[0];
    if (/\.(?:webm|avi|mkv|wmv|flv|ogv|m4v|svg|pdf|html?|php|aspx?)(?:\?|#|$)/i.test(cleanPathUrl)) {
      const errMsg = 'Unsupported URL format. Paste a direct media asset URL (not a webpage or unsupported document).';
      setChannelUploadErrors((prev) => ({ ...prev, [channelKey]: [errMsg] }));
      return;
    }

    if (section === 'image' && /\.(?:gif|mp4|mov)(?:\?|#|$)/i.test(cleanPathUrl)) {
      const errMsg = 'Use the GIF & Video Gallery below to add GIF, MP4, or MOV URLs.';
      setChannelUploadErrors((prev) => ({ ...prev, [channelKey]: [errMsg] }));
      return;
    }
    if (section === 'media' && /\.(?:jpe?g|png|webp|heic|heif|avif)(?:\?|#|$)/i.test(cleanPathUrl)) {
      const errMsg = 'Use the Product Image Gallery above to add static image URLs (JPG, PNG, WebP).';
      setChannelUploadErrors((prev) => ({ ...prev, [channelKey]: [errMsg] }));
      return;
    }

    setUrlVerifyingChannel(channelKey);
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
        body: JSON.stringify({
          url: rawUrl,
          section: section === 'image' ? 'image' : 'media',
          allowImages: section === 'image',
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.valid) {
        const msg =
          json?.message ||
          (section === 'image'
            ? 'This URL does not point to a valid, reachable JPG, JPEG, PNG, or WebP image.'
            : 'This URL does not point to a valid, reachable GIF, MP4, or MOV media file.');
        setChannelUploadErrors((prev) => ({ ...prev, [channelKey]: [msg] }));
        setChannelUploadNotices((prev) => ({
          ...prev,
          [channelKey]: { type: 'error', text: msg },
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
      setChannelUploadErrors((prev) => ({ ...prev, [channelKey]: [errMsg] }));
      return;
    } finally {
      setUrlVerifyingChannel('');
    }

    const newItem = buildColorMediaItem(verifiedEntry || rawUrl, 0);
    if (!newItem) return;

    if (section === 'image' && newItem.type !== 'image') {
      setChannelUploadErrors((prev) => ({
        ...prev,
        [channelKey]: ['Only JPG, JPEG, PNG, or WebP image URLs belong in Product Image Gallery.'],
      }));
      return;
    }
    if (section === 'media' && newItem.type === 'image') {
      setChannelUploadErrors((prev) => ({
        ...prev,
        [channelKey]: ['Static image URLs belong in Product Image Gallery above.'],
      }));
      return;
    }

    let added = false;
    let duplicateUrl = false;
    syncFormColorVariants((curr) =>
      curr.map((c) => {
        if (c.colorId !== colorId) return c;
        const existingMedia = getColorVariantMedia(c);
        if (existingMedia.some((m) => m.url === newItem.url)) {
          duplicateUrl = true;
          return c;
        }
        added = true;
        return syncColorMediaArray(c, [...existingMedia, newItem]);
      })
    );
    if (duplicateUrl) {
      setChannelUploadNotices((prev) => ({
        ...prev,
        [channelKey]: { type: 'warning', text: 'That media URL is already added for this color.' },
      }));
    } else if (added) {
      setChannelUploadNotices((prev) => ({
        ...prev,
        [channelKey]: {
          type: 'success',
          text: `✓ Added ${newItem.type === 'video' ? 'video' : newItem.type === 'gif' ? 'GIF' : 'image'} URL`,
        },
      }));
    }
    setUrlDrafts((prev) => ({ ...prev, [channelKey]: '' }));
    setUrlPreviewFailedMap((prev) => {
      const next = { ...prev };
      delete next[channelKey];
      return next;
    });
    setUrlInputOpenMap((prev) => ({ ...prev, [channelKey]: false }));
  };

  const handleMoveSectionMedia = (colorId, section, fromIndex, toIndex) => {
    syncFormColorVariants((curr) =>
      curr.map((c) => {
        if (c.colorId !== colorId) return c;
        const allMedia = getColorVariantMedia(c);
        const imageItems = allMedia.filter((m) => m.type === 'image');
        const motionItems = allMedia.filter((m) => m.type === 'gif' || m.type === 'video');
        const targetList = section === 'image' ? [...imageItems] : [...motionItems];
        if (
          fromIndex < 0 ||
          fromIndex >= targetList.length ||
          toIndex < 0 ||
          toIndex >= targetList.length ||
          fromIndex === toIndex
        ) {
          return c;
        }
        const [moved] = targetList.splice(fromIndex, 1);
        targetList.splice(toIndex, 0, moved);
        const nextCombined =
          section === 'image' ? [...targetList, ...motionItems] : [...imageItems, ...targetList];
        return syncColorMediaArray(c, nextCombined);
      })
    );
  };

  const handleSetPrimaryColorImage = (colorId, imgUrl) => {
    syncFormColorVariants((curr) =>
      curr.map((c) => {
        if (c.colorId !== colorId) return c;
        const existing = getColorVariantMedia(c);
        if (!existing.some((m) => m.url === imgUrl)) return c;
        return syncColorMediaArray(c, existing, imgUrl);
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
        {colorVariants.length === 0 && (
          <div className="color-variants-editor__empty" role="status">
            <strong>No colors added yet.</strong> Choose a color from Quick colors above (Black, White, Red, Blue, Grey, Beige) or click{' '}
            <strong>+ Add Color</strong> to enter a custom color. At least one color is required to save in Color Variants mode.
          </div>
        )}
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
          const colorImageItems = colorMedia.filter((m) => m.type === 'image');
          const colorMotionItems = colorMedia.filter((m) => m.type === 'gif' || m.type === 'video');
          const colorGifCount = colorMotionItems.filter((m) => m.type === 'gif').length;
          const colorVideoCount = colorMotionItems.filter((m) => m.type === 'video').length;
          const sizeRows = Array.isArray(color.sizeVariants) ? color.sizeVariants : [];

          const imageChannelKey = `${color.colorId}:image`;
          const motionChannelKey = `${color.colorId}:motion`;
          const gifInputRefKey = `${color.colorId}:gif`;
          const videoInputRefKey = `${color.colorId}:video`;

          const isImageUploading = uploadingChannel === imageChannelKey;
          const isMotionUploading = uploadingChannel === motionChannelKey;
          const imagePct = uploadProgressMap[imageChannelKey] || 0;
          const motionPct = uploadProgressMap[motionChannelKey] || 0;
          const imageUploadLabel = uploadLabelMap[imageChannelKey] || 'Uploading images...';
          const motionUploadLabel = uploadLabelMap[motionChannelKey] || 'Uploading GIF / video...';
          const imageErrors = channelUploadErrors[imageChannelKey] || [];
          const motionErrors = channelUploadErrors[motionChannelKey] || [];
          const imageNotice = channelUploadNotices[imageChannelKey] || null;
          const motionNotice = channelUploadNotices[motionChannelKey] || null;

          const imageInputId = `color-image-input-${color.colorId}`;
          const gifInputId = `color-gif-input-${color.colorId}`;
          const videoInputId = `color-video-input-${color.colorId}`;

          const imageDraftUrl = String(urlDrafts[imageChannelKey] || '').trim();
          const showImageUrlPreview =
            Boolean(urlInputOpenMap[imageChannelKey]) &&
            Boolean(imageDraftUrl) &&
            (/^https?:\/\/\S+/i.test(imageDraftUrl) || imageDraftUrl.startsWith('/')) &&
            !/\.(?:html?|php|aspx?|pdf|gif|mp4|mov)(?:\?|#|$)/i.test(imageDraftUrl.split(/[?#]/)[0]) &&
            !urlPreviewFailedMap[imageChannelKey];

          const motionDraftUrl = String(urlDrafts[motionChannelKey] || '').trim();
          const showMotionUrlPreview =
            Boolean(urlInputOpenMap[motionChannelKey]) &&
            Boolean(motionDraftUrl) &&
            (/^https?:\/\/\S+/i.test(motionDraftUrl) || motionDraftUrl.startsWith('/')) &&
            !/\.(?:html?|php|aspx?|pdf|jpe?g|png|webp|heic|heif)(?:\?|#|$)/i.test(motionDraftUrl.split(/[?#]/)[0]) &&
            !urlPreviewFailedMap[motionChannelKey];
          const motionDraftIsVideo = showMotionUrlPreview && isColorVideoUrl(motionDraftUrl);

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

              {/* Independent Color Media Sections: A. Product Image Gallery + B. GIF & Video Gallery */}
              <div className="color-variant-card__media-stack">
                {/* A. PRODUCT IMAGE GALLERY */}
                <div
                  data-testid={`color-image-section-${color.colorId}`}
                  className={`color-variant-card__images-box ${
                    dropZoneActiveChannel === imageChannelKey
                      ? 'color-variant-card__images-box--drop-active'
                      : ''
                  }`}
                  onDragOver={(e) => {
                    if (e.dataTransfer?.types?.includes('Files')) {
                      e.preventDefault();
                      setDropZoneActiveChannel(imageChannelKey);
                    }
                  }}
                  onDragLeave={() => {
                    if (dropZoneActiveChannel === imageChannelKey) {
                      setDropZoneActiveChannel('');
                    }
                  }}
                  onDrop={(e) => {
                    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
                      e.preventDefault();
                      setDropZoneActiveChannel('');
                      handleUploadSectionMedia(color.colorId, 'image', Array.from(e.dataTransfer.files), {
                        allowImages: true,
                        allowGif: false,
                        allowVideo: false,
                        inputRefKey: imageChannelKey,
                      });
                    }
                  }}
                >
                  <div className="color-variant-card__images-header">
                    <div className="color-variant-card__images-title-row">
                      <span className="color-variant-card__section-label">
                        {colorLabel.toUpperCase()} — PRODUCT IMAGE GALLERY
                      </span>
                      <span className="color-variant-card__count-pill">
                        {colorImageItems.length === 1
                          ? '1 image'
                          : `${colorImageItems.length} images`}
                      </span>
                    </div>

                    <div className="color-variant-card__images-actions">
                      <label
                        htmlFor={imageInputId}
                        data-testid={`color-upload-images-btn-${color.colorId}`}
                        className={`color-variant-card__upload-btn ${
                          isImageUploading ? 'color-variant-card__upload-btn--busy' : ''
                        }`}
                      >
                        <input
                          id={imageInputId}
                          ref={(el) => {
                            if (el) fileInputRefsMap.current.set(imageChannelKey, el);
                            else fileInputRefsMap.current.delete(imageChannelKey);
                          }}
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif"
                          multiple
                          className="color-variant-card__file-input"
                          disabled={Boolean(uploadingChannel)}
                          onChange={(e) => {
                            const picked = e.target.files ? Array.from(e.target.files) : [];
                            if (picked.length > 0) {
                              handleUploadSectionMedia(color.colorId, 'image', picked, {
                                allowImages: true,
                                allowGif: false,
                                allowVideo: false,
                                inputRefKey: imageChannelKey,
                              });
                            }
                          }}
                        />
                        {isImageUploading ? `Uploading (${imagePct}%)...` : 'Upload Images'}
                      </label>

                      <button
                        type="button"
                        data-testid={`color-add-image-url-btn-${color.colorId}`}
                        className="color-variant-card__url-toggle-btn"
                        onClick={() =>
                          setUrlInputOpenMap((prev) => ({
                            ...prev,
                            [imageChannelKey]: !prev[imageChannelKey],
                          }))
                        }
                      >
                        {urlInputOpenMap[imageChannelKey] ? 'Cancel URL' : 'Add Image URL'}
                      </button>
                    </div>
                  </div>

                  <p className="color-variant-card__helper-text">
                    Photos only (JPG, JPEG, PNG, WebP, HEIC, HEIF — max 10 MB per image) for <strong>{colorLabel}</strong>. Drag or use arrows to reorder and mark your Primary image.
                  </p>

                  {isImageUploading && (
                    <div className="color-variant-card__progress-wrap" role="status">
                      <span className="color-variant-card__progress-label">{imageUploadLabel}</span>
                      <div className="unified-media-progress" aria-label={`Image upload progress for ${colorLabel}`}>
                        <div
                          className="unified-media-progress__bar"
                          style={{ width: `${Math.min(100, Math.max(5, imagePct))}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {urlInputOpenMap[imageChannelKey] && (
                    <div className="color-variant-card__url-add-wrap">
                      <div className="color-variant-card__url-add">
                        <input
                          type="url"
                          inputMode="url"
                          data-testid={`color-image-url-input-${color.colorId}`}
                          className="admin-form-input color-variant-card__url-input"
                          placeholder={`Paste direct JPG, PNG, or WebP image URL for ${colorLabel}...`}
                          value={urlDrafts[imageChannelKey] || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setUrlDrafts((prev) => ({ ...prev, [imageChannelKey]: val }));
                            setUrlPreviewFailedMap((prev) => {
                              if (!prev[imageChannelKey]) return prev;
                              const next = { ...prev };
                              delete next[imageChannelKey];
                              return next;
                            });
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddSectionMediaUrl(color.colorId, 'image');
                            }
                          }}
                        />
                        <button
                          type="button"
                          data-testid={`color-image-url-submit-${color.colorId}`}
                          className="product-modal__variant-action-btn color-variant-card__url-submit-btn"
                          disabled={!imageDraftUrl || urlVerifyingChannel === imageChannelKey}
                          onClick={() => handleAddSectionMediaUrl(color.colorId, 'image')}
                        >
                          {urlVerifyingChannel === imageChannelKey ? 'Checking...' : 'Add Image'}
                        </button>
                      </div>
                      {showImageUrlPreview && (
                        <div className="color-variant-card__url-preview">
                          <img
                            src={imageDraftUrl}
                            alt={`Image preview for ${colorLabel}`}
                            className="color-variant-card__url-preview-media"
                            onError={() =>
                              setUrlPreviewFailedMap((prev) => ({ ...prev, [imageChannelKey]: true }))
                            }
                          />
                          <span className="color-variant-card__url-preview-hint">
                            Image preview — tap Add Image to attach to {colorLabel}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {imageNotice && (
                    <div
                      className={`color-variant-card__upload-notice color-variant-card__upload-notice--${imageNotice.type}`}
                      role="status"
                    >
                      {imageNotice.text}
                    </div>
                  )}

                  {imageErrors.length > 0 && (
                    <div className="unified-media-errors" role="alert">
                      {imageErrors.map((errMsg, errIdx) => (
                        <div key={errIdx} className="unified-media-errors__line">
                          ⚠️ {errMsg}
                        </div>
                      ))}
                    </div>
                  )}

                  {colorImageItems.length > 0 ? (
                    <div className="color-variant-card__thumb-strip">
                      {colorImageItems.map((mediaItem, idx) => {
                        const imgUrl = mediaItem.url;
                        const localBlob = localPreviewUrlsRef.current.get(imgUrl);
                        const previewSrc = localBlob || optimizeImageUrl(imgUrl, 240);
                        const fileInfo = mediaFileInfoByUrlRef.current.get(imgUrl);
                        const isDragOver =
                          dragOverTarget?.channel === imageChannelKey && dragOverTarget?.index === idx;

                        return (
                          <div
                            key={`${color.colorId}-img-${imgUrl}`}
                            draggable
                            onDragStart={() =>
                              setDragMediaState({ channel: imageChannelKey, section: 'image', index: idx })
                            }
                            onDragOver={(e) => {
                              if (dragMediaState && dragMediaState.channel === imageChannelKey) {
                                e.preventDefault();
                                if (
                                  dragOverTarget?.channel !== imageChannelKey ||
                                  dragOverTarget?.index !== idx
                                ) {
                                  setDragOverTarget({ channel: imageChannelKey, index: idx });
                                }
                              }
                            }}
                            onDrop={(e) => {
                              if (dragMediaState && dragMediaState.channel === imageChannelKey) {
                                e.preventDefault();
                                e.stopPropagation();
                                if (dragMediaState.index !== idx) {
                                  handleMoveSectionMedia(color.colorId, 'image', dragMediaState.index, idx);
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
                            } ${mediaItem.isPrimary ? 'color-variant-card__thumb-item--primary' : ''}`}
                            data-color-media-type="image"
                            data-primary-media={mediaItem.isPrimary ? 'true' : 'false'}
                          >
                            <div className="color-variant-card__thumb-preview-wrap">
                              <img
                                src={previewSrc}
                                alt={`${colorLabel} photo ${idx + 1}`}
                                className="color-variant-card__thumb-img"
                              />
                              <span className="color-variant-card__media-type-badge">
                                {(mediaItem.format || 'IMG').toUpperCase()}
                              </span>
                            </div>
                            {fileInfo && (
                              <span
                                className="color-variant-card__thumb-meta"
                                title={`${fileInfo.name} (${formatFileSizeLabel(fileInfo.sizeBytes)})`}
                              >
                                {fileInfo.sizeBytes > 0 ? formatFileSizeLabel(fileInfo.sizeBytes) : fileInfo.name}
                              </span>
                            )}
                            <div className="color-variant-card__thumb-actions">
                              {mediaItem.isPrimary ? (
                                <span className="color-variant-card__primary-tag color-variant-card__primary-tag--active">
                                  ★ Primary
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  data-testid={`color-set-primary-${color.colorId}-${idx}`}
                                  className="color-variant-card__mini-btn color-variant-card__mini-btn--primary"
                                  onClick={() => handleSetPrimaryColorImage(color.colorId, imgUrl)}
                                  title={`Mark as Primary image for ${colorLabel}`}
                                >
                                  Set Primary
                                </button>
                              )}
                              <div className="color-variant-card__thumb-move">
                                <button
                                  type="button"
                                  className="color-variant-card__mini-btn"
                                  disabled={idx === 0}
                                  onClick={() => handleMoveSectionMedia(color.colorId, 'image', idx, idx - 1)}
                                  title="Move image left"
                                  aria-label={`Move ${colorLabel} image #${idx + 1} left`}
                                >
                                  ←
                                </button>
                                <button
                                  type="button"
                                  className="color-variant-card__mini-btn"
                                  disabled={idx === colorImageItems.length - 1}
                                  onClick={() => handleMoveSectionMedia(color.colorId, 'image', idx, idx + 1)}
                                  title="Move image right"
                                  aria-label={`Move ${colorLabel} image #${idx + 1} right`}
                                >
                                  →
                                </button>
                                <button
                                  type="button"
                                  className="color-variant-card__mini-btn color-variant-card__mini-btn--del"
                                  onClick={() => handleRemoveColorImage(color.colorId, imgUrl)}
                                  aria-label={`Remove ${colorLabel} image #${idx + 1}`}
                                  title="Remove image"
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
                      No product photos for {colorLabel} yet. Tap Upload Images or Add Image URL.
                    </p>
                  )}
                </div>

                {/* B. GIF & VIDEO GALLERY */}
                <div
                  data-testid={`color-motion-section-${color.colorId}`}
                  className={`color-variant-card__images-box color-variant-card__images-box--motion ${
                    dropZoneActiveChannel === motionChannelKey
                      ? 'color-variant-card__images-box--drop-active'
                      : ''
                  }`}
                  onDragOver={(e) => {
                    if (e.dataTransfer?.types?.includes('Files')) {
                      e.preventDefault();
                      setDropZoneActiveChannel(motionChannelKey);
                    }
                  }}
                  onDragLeave={() => {
                    if (dropZoneActiveChannel === motionChannelKey) {
                      setDropZoneActiveChannel('');
                    }
                  }}
                  onDrop={(e) => {
                    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
                      e.preventDefault();
                      setDropZoneActiveChannel('');
                      handleUploadSectionMedia(color.colorId, 'motion', Array.from(e.dataTransfer.files), {
                        allowImages: false,
                        allowGif: true,
                        allowVideo: true,
                        inputRefKey: gifInputRefKey,
                      });
                    }
                  }}
                >
                  <div className="color-variant-card__images-header">
                    <div className="color-variant-card__images-title-row">
                      <span className="color-variant-card__section-label">
                        {colorLabel.toUpperCase()} — GIF &amp; VIDEO GALLERY
                      </span>
                      <span className="color-variant-card__count-pill">
                        {colorMotionItems.length === 0
                          ? '0 animations / videos'
                          : [
                              colorGifCount > 0 ? `${colorGifCount} GIF` : '',
                              colorVideoCount > 0 ? `${colorVideoCount} Video` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                      </span>
                    </div>

                    <div className="color-variant-card__images-actions color-variant-card__images-actions--motion">
                      <label
                        htmlFor={gifInputId}
                        data-testid={`color-upload-gif-btn-${color.colorId}`}
                        className={`color-variant-card__upload-btn color-variant-card__upload-btn--gif ${
                          isMotionUploading ? 'color-variant-card__upload-btn--busy' : ''
                        }`}
                      >
                        <input
                          id={gifInputId}
                          ref={(el) => {
                            if (el) fileInputRefsMap.current.set(gifInputRefKey, el);
                            else fileInputRefsMap.current.delete(gifInputRefKey);
                          }}
                          type="file"
                          accept="image/gif,.gif"
                          multiple
                          className="color-variant-card__file-input"
                          disabled={Boolean(uploadingChannel)}
                          onChange={(e) => {
                            const picked = e.target.files ? Array.from(e.target.files) : [];
                            if (picked.length > 0) {
                              handleUploadSectionMedia(color.colorId, 'motion', picked, {
                                allowImages: false,
                                allowGif: true,
                                allowVideo: false,
                                inputRefKey: gifInputRefKey,
                              });
                            }
                          }}
                        />
                        {isMotionUploading ? `Uploading (${motionPct}%)...` : 'Upload GIF'}
                      </label>

                      <label
                        htmlFor={videoInputId}
                        data-testid={`color-upload-video-btn-${color.colorId}`}
                        className={`color-variant-card__upload-btn color-variant-card__upload-btn--video ${
                          isMotionUploading ? 'color-variant-card__upload-btn--busy' : ''
                        }`}
                      >
                        <input
                          id={videoInputId}
                          ref={(el) => {
                            if (el) fileInputRefsMap.current.set(videoInputRefKey, el);
                            else fileInputRefsMap.current.delete(videoInputRefKey);
                          }}
                          type="file"
                          accept="video/mp4,video/quicktime,.mp4,.mov"
                          multiple
                          className="color-variant-card__file-input"
                          disabled={Boolean(uploadingChannel)}
                          onChange={(e) => {
                            const picked = e.target.files ? Array.from(e.target.files) : [];
                            if (picked.length > 0) {
                              handleUploadSectionMedia(color.colorId, 'motion', picked, {
                                allowImages: false,
                                allowGif: false,
                                allowVideo: true,
                                inputRefKey: videoInputRefKey,
                              });
                            }
                          }}
                        />
                        {isMotionUploading ? `Uploading (${motionPct}%)...` : 'Upload MP4 / MOV'}
                      </label>

                      <button
                        type="button"
                        data-testid={`color-add-motion-url-btn-${color.colorId}`}
                        className="color-variant-card__url-toggle-btn"
                        onClick={() =>
                          setUrlInputOpenMap((prev) => ({
                            ...prev,
                            [motionChannelKey]: !prev[motionChannelKey],
                          }))
                        }
                      >
                        {urlInputOpenMap[motionChannelKey] ? 'Cancel URL' : 'Add Media URL'}
                      </button>
                    </div>
                  </div>

                  <p className="color-variant-card__helper-text">
                    Animated GIFs (.gif — max 10 MB) or videos (.mp4, .mov — max 15 MB) for <strong>{colorLabel}</strong>. All {colorLabel} photos, GIFs, and videos appear together in the storefront gallery.
                  </p>

                  {isMotionUploading && (
                    <div className="color-variant-card__progress-wrap" role="status">
                      <span className="color-variant-card__progress-label">{motionUploadLabel}</span>
                      <div className="unified-media-progress" aria-label={`GIF/Video upload progress for ${colorLabel}`}>
                        <div
                          className="unified-media-progress__bar"
                          style={{ width: `${Math.min(100, Math.max(5, motionPct))}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {urlInputOpenMap[motionChannelKey] && (
                    <div className="color-variant-card__url-add-wrap">
                      <div className="color-variant-card__url-add">
                        <input
                          type="url"
                          inputMode="url"
                          data-testid={`color-motion-url-input-${color.colorId}`}
                          className="admin-form-input color-variant-card__url-input"
                          placeholder={`Paste direct GIF, MP4, or MOV URL for ${colorLabel}...`}
                          value={urlDrafts[motionChannelKey] || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setUrlDrafts((prev) => ({ ...prev, [motionChannelKey]: val }));
                            setUrlPreviewFailedMap((prev) => {
                              if (!prev[motionChannelKey]) return prev;
                              const next = { ...prev };
                              delete next[motionChannelKey];
                              return next;
                            });
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddSectionMediaUrl(color.colorId, 'motion');
                            }
                          }}
                        />
                        <button
                          type="button"
                          data-testid={`color-motion-url-submit-${color.colorId}`}
                          className="product-modal__variant-action-btn color-variant-card__url-submit-btn"
                          disabled={!motionDraftUrl || urlVerifyingChannel === motionChannelKey}
                          onClick={() => handleAddSectionMediaUrl(color.colorId, 'motion')}
                        >
                          {urlVerifyingChannel === motionChannelKey ? 'Checking...' : 'Add Media'}
                        </button>
                      </div>
                      {showMotionUrlPreview && (
                        <div className="color-variant-card__url-preview">
                          {motionDraftIsVideo ? (
                            <video
                              src={motionDraftUrl}
                              muted
                              playsInline
                              controls
                              preload="metadata"
                              className="color-variant-card__url-preview-media"
                              onError={() =>
                                setUrlPreviewFailedMap((prev) => ({ ...prev, [motionChannelKey]: true }))
                              }
                            />
                          ) : (
                            <img
                              src={motionDraftUrl}
                              alt={`GIF preview for ${colorLabel}`}
                              className="color-variant-card__url-preview-media"
                              onError={() =>
                                setUrlPreviewFailedMap((prev) => ({ ...prev, [motionChannelKey]: true }))
                              }
                            />
                          )}
                          <span className="color-variant-card__url-preview-hint">
                            Preview ({motionDraftIsVideo ? 'Video' : 'Animated GIF'}) — tap Add Media to attach to {colorLabel}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {motionNotice && (
                    <div
                      className={`color-variant-card__upload-notice color-variant-card__upload-notice--${motionNotice.type}`}
                      role="status"
                    >
                      {motionNotice.text}
                    </div>
                  )}

                  {motionErrors.length > 0 && (
                    <div className="unified-media-errors" role="alert">
                      {motionErrors.map((errMsg, errIdx) => (
                        <div key={errIdx} className="unified-media-errors__line">
                          ⚠️ {errMsg}
                        </div>
                      ))}
                    </div>
                  )}

                  {colorMotionItems.length > 0 ? (
                    <div className="color-variant-card__thumb-strip color-variant-card__thumb-strip--motion">
                      {colorMotionItems.map((mediaItem, idx) => {
                        const imgUrl = mediaItem.url;
                        const isVideoItem = mediaItem.type === 'video' || isColorVideoUrl(imgUrl);
                        const localBlob = localPreviewUrlsRef.current.get(imgUrl);
                        const previewSrc = localBlob || imgUrl;
                        const posterSrc = isVideoItem ? getColorVideoPosterUrl(imgUrl) : '';
                        const fileInfo = mediaFileInfoByUrlRef.current.get(imgUrl);
                        const isDragOver =
                          dragOverTarget?.channel === motionChannelKey && dragOverTarget?.index === idx;
                        const typeLabel = isVideoItem
                          ? String(mediaItem.format || 'MP4').toUpperCase()
                          : 'GIF';

                        return (
                          <div
                            key={`${color.colorId}-motion-${imgUrl}`}
                            draggable
                            onDragStart={() =>
                              setDragMediaState({ channel: motionChannelKey, section: 'motion', index: idx })
                            }
                            onDragOver={(e) => {
                              if (dragMediaState && dragMediaState.channel === motionChannelKey) {
                                e.preventDefault();
                                if (
                                  dragOverTarget?.channel !== motionChannelKey ||
                                  dragOverTarget?.index !== idx
                                ) {
                                  setDragOverTarget({ channel: motionChannelKey, index: idx });
                                }
                              }
                            }}
                            onDrop={(e) => {
                              if (dragMediaState && dragMediaState.channel === motionChannelKey) {
                                e.preventDefault();
                                e.stopPropagation();
                                if (dragMediaState.index !== idx) {
                                  handleMoveSectionMedia(color.colorId, 'motion', dragMediaState.index, idx);
                                }
                                setDragMediaState(null);
                                setDragOverTarget(null);
                              }
                            }}
                            onDragEnd={() => {
                              setDragMediaState(null);
                              setDragOverTarget(null);
                            }}
                            className={`color-variant-card__thumb-item color-variant-card__thumb-item--motion ${
                              isDragOver ? 'color-variant-card__thumb-item--drag-over' : ''
                            }`}
                            data-color-media-type={mediaItem.type}
                          >
                            <div className="color-variant-card__thumb-preview-wrap color-variant-card__thumb-preview-wrap--motion">
                              {isVideoItem ? (
                                <video
                                  src={previewSrc}
                                  poster={posterSrc || undefined}
                                  controls
                                  muted
                                  loop
                                  playsInline
                                  preload="metadata"
                                  className="color-variant-card__thumb-img color-variant-card__thumb-img--motion"
                                  aria-label={`${colorLabel} video ${idx + 1}`}
                                />
                              ) : (
                                <img
                                  src={previewSrc}
                                  alt={`${colorLabel} animated GIF ${idx + 1}`}
                                  className="color-variant-card__thumb-img color-variant-card__thumb-img--motion"
                                />
                              )}
                              <span
                                className={`color-variant-card__media-type-badge ${
                                  isVideoItem
                                    ? 'color-variant-card__media-type-badge--video'
                                    : 'color-variant-card__media-type-badge--gif'
                                }`}
                              >
                                {typeLabel}
                              </span>
                            </div>
                            {fileInfo && (
                              <span
                                className="color-variant-card__thumb-meta"
                                title={`${fileInfo.name} (${formatFileSizeLabel(fileInfo.sizeBytes)})`}
                              >
                                {fileInfo.sizeBytes > 0 ? formatFileSizeLabel(fileInfo.sizeBytes) : fileInfo.name}
                              </span>
                            )}
                            <div className="color-variant-card__thumb-actions">
                              <div className="color-variant-card__thumb-move">
                                <button
                                  type="button"
                                  className="color-variant-card__mini-btn"
                                  disabled={idx === 0}
                                  onClick={() => handleMoveSectionMedia(color.colorId, 'motion', idx, idx - 1)}
                                  title="Move left"
                                  aria-label={`Move ${colorLabel} ${typeLabel} #${idx + 1} left`}
                                >
                                  ←
                                </button>
                                <button
                                  type="button"
                                  className="color-variant-card__mini-btn"
                                  disabled={idx === colorMotionItems.length - 1}
                                  onClick={() => handleMoveSectionMedia(color.colorId, 'motion', idx, idx + 1)}
                                  title="Move right"
                                  aria-label={`Move ${colorLabel} ${typeLabel} #${idx + 1} right`}
                                >
                                  →
                                </button>
                                <button
                                  type="button"
                                  className="color-variant-card__mini-btn color-variant-card__mini-btn--del"
                                  onClick={() => handleRemoveColorImage(color.colorId, imgUrl)}
                                  aria-label={`Remove ${colorLabel} ${isVideoItem ? 'video' : 'GIF'} #${idx + 1}`}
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
                      Optional: No GIFs or videos added for {colorLabel}. Upload an animated GIF, MP4/MOV video, or media URL above.
                    </p>
                  )}
                </div>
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
                                inputMode="numeric"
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
      {colorVariants.length > 0 && (
        <div className="color-variants-editor__bottom-bar">
          <button
            type="button"
            className="product-modal__inventory-add-btn"
            onClick={() => handleAddColor(null)}
          >
            + Add Another Color
          </button>
        </div>
      )}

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
