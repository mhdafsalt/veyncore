'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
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
  const [uploadingColorId, setUploadingColorId] = useState('');
  const [uploadProgressMap, setUploadProgressMap] = useState({});
  const [uploadLabelMap, setUploadLabelMap] = useState({});
  const [colorUploadErrors, setColorUploadErrors] = useState({});
  const [colorUploadNotices, setColorUploadNotices] = useState({});
  const [pendingColorRemove, setPendingColorRemove] = useState(null);
  const [pendingSizeRemove, setPendingSizeRemove] = useState(null);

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

  const handleUploadColorImages = async (colorId, pickedFiles) => {
    if (!pickedFiles || pickedFiles.length === 0) return;
    if (activeUploadLockRef.current) return;

    activeUploadLockRef.current = true;
    setUploadingColorId(colorId);
    setUploadProgressMap((prev) => ({ ...prev, [colorId]: 5 }));
    setUploadLabelMap((prev) => ({ ...prev, [colorId]: 'Checking selected images...' }));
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
        allowGif: false,
        allowVideo: false,
        isDuplicateFingerprint: (fp) => fpSet.has(fp),
        onProgress: (pct) =>
          setUploadProgressMap((prev) => ({ ...prev, [colorId]: Math.max(5, pct) })),
        onStatusLabel: (label) =>
          setUploadLabelMap((prev) => ({ ...prev, [colorId]: label })),
        onRegisterXhr: (xhr) => {
          activeXhrRef.current = xhr;
        },
      });

      const uploadedUrls = [];
      for (const item of uploadedEntries) {
        const assetUrl = String(item?.asset?.url || '').trim();
        if (!assetUrl) continue;
        uploadedUrls.push(assetUrl);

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

      if (uploadedUrls.length > 0) {
        syncFormColorVariants((curr) =>
          curr.map((c) => {
            if (c.colorId !== colorId) return c;
            const existing = Array.isArray(c.images) ? c.images : [];
            const nextImgs = [...existing];
            uploadedUrls.forEach((u) => {
              if (!nextImgs.includes(u)) nextImgs.push(u);
            });
            return { ...c, images: nextImgs };
          })
        );
      }

      setColorUploadErrors((prev) => ({ ...prev, [colorId]: errors }));
      if (errors.length > 0 && uploadedUrls.length > 0) {
        setColorUploadNotices((prev) => ({
          ...prev,
          [colorId]: {
            type: 'warning',
            text: `${uploadedUrls.length} uploaded, ${errors.length} could not be added.`,
          },
        }));
      } else if (errors.length > 0) {
        setColorUploadNotices((prev) => ({
          ...prev,
          [colorId]: {
            type: 'error',
            text: 'Image upload failed. Please check the message below.',
          },
        }));
      } else if (uploadedUrls.length > 0) {
        setColorUploadNotices((prev) => ({
          ...prev,
          [colorId]: {
            type: 'success',
            text: `✓ ${uploadedUrls.length} image${uploadedUrls.length > 1 ? 's' : ''} uploaded`,
          },
        }));
      }
    } catch (err) {
      const msg = err?.message || 'Failed to upload color images.';
      setColorUploadErrors((prev) => ({ ...prev, [colorId]: [msg] }));
      setColorUploadNotices((prev) => ({
        ...prev,
        [colorId]: { type: 'error', text: msg },
      }));
      if (onInventoryError) onInventoryError(msg);
    } finally {
      activeUploadLockRef.current = false;
      activeXhrRef.current = null;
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

  const handleAddColorImageUrl = (colorId) => {
    const rawUrl = String(urlDrafts[colorId] || '').trim();
    if (!rawUrl) return;
    if (onInventoryError) onInventoryError('');
    syncFormColorVariants((curr) =>
      curr.map((c) => {
        if (c.colorId !== colorId) return c;
        const existing = Array.isArray(c.images) ? c.images : [];
        if (existing.includes(rawUrl)) return c;
        return { ...c, images: [...existing, rawUrl] };
      })
    );
    setUrlDrafts((prev) => ({ ...prev, [colorId]: '' }));
    setUrlInputOpenMap((prev) => ({ ...prev, [colorId]: false }));
  };

  const handleMoveColorImage = (colorId, fromIndex, toIndex) => {
    syncFormColorVariants((curr) =>
      curr.map((c) => {
        if (c.colorId !== colorId) return c;
        const existing = Array.isArray(c.images) ? [...c.images] : [];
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
        return { ...c, images: existing };
      })
    );
  };

  const handlePromoteColorImage = (colorId, imgUrl) => {
    syncFormColorVariants((curr) =>
      curr.map((c) => {
        if (c.colorId !== colorId) return c;
        const existing = Array.isArray(c.images) ? c.images : [];
        return {
          ...c,
          images: [imgUrl, ...existing.filter((u) => u !== imgUrl)],
        };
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
        return {
          ...c,
          images: (c.images || []).filter((u) => u !== imgUrl),
        };
      });

      const stillUsedAnywhere = nextColors.some(
        (c) => Array.isArray(c.images) && c.images.includes(imgUrl)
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
          const colorImages = Array.isArray(color.images) ? color.images : [];
          const sizeRows = Array.isArray(color.sizeVariants) ? color.sizeVariants : [];
          const isColorUploading = uploadingColorId === color.colorId;
          const colorPct = uploadProgressMap[color.colorId] || 0;
          const colorUploadLabel = uploadLabelMap[color.colorId] || 'Uploading images...';
          const perColorErrors = colorUploadErrors[color.colorId] || [];
          const perColorNotice = colorUploadNotices[color.colorId] || null;
          const inputId = `color-image-input-${color.colorId}`;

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

              {/* Dedicated Color-Specific Image Upload & Gallery Order */}
              <div className="color-variant-card__images-box">
                <div className="color-variant-card__images-header">
                  <div className="color-variant-card__images-title-row">
                    <span className="color-variant-card__section-label">
                      UPLOAD {colorLabel.toUpperCase()} IMAGES
                    </span>
                    <span className="color-variant-card__count-pill">
                      {colorImages.length} {colorImages.length === 1 ? 'image' : 'images'}
                    </span>
                  </div>

                  <div className="color-variant-card__images-actions">
                    <label
                      htmlFor={inputId}
                      className={`color-variant-card__upload-btn ${
                        isColorUploading ? 'color-variant-card__upload-btn--busy' : ''
                      }`}
                    >
                      <input
                        id={inputId}
                        type="file"
                        accept="image/*,.jpg,.jpeg,.png,.webp,.heic,.heif"
                        multiple
                        className="color-variant-card__file-input"
                        disabled={Boolean(uploadingColorId)}
                        onChange={(e) => {
                          const picked = e.target.files ? Array.from(e.target.files) : [];
                          try {
                            e.target.value = '';
                          } catch {}
                          if (picked.length > 0) {
                            handleUploadColorImages(color.colorId, picked);
                          }
                        }}
                      />
                      {isColorUploading
                        ? `Uploading (${colorPct}%)...`
                        : `Upload ${colorLabel} Images`}
                    </label>

                    <button
                      type="button"
                      className="color-variant-card__url-toggle-btn"
                      onClick={() =>
                        setUrlInputOpenMap((prev) => ({
                          ...prev,
                          [color.colorId]: !prev[color.colorId],
                        }))
                      }
                    >
                      {urlInputOpenMap[color.colorId] ? 'Hide Link Input' : '+ Add Image Link'}
                    </button>
                  </div>
                </div>

                <p className="color-variant-card__helper-text">
                  Upload images that show this product in <strong>{colorLabel}</strong>. These images will appear when customers select <strong>{colorLabel}</strong> on your website.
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
                  <div className="color-variant-card__url-add">
                    <input
                      type="text"
                      className="admin-form-input color-variant-card__url-input"
                      placeholder={`Paste image URL for ${colorLabel}...`}
                      value={urlDrafts[color.colorId] || ''}
                      onChange={(e) =>
                        setUrlDrafts((prev) => ({ ...prev, [color.colorId]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddColorImageUrl(color.colorId);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="product-modal__variant-action-btn"
                      onClick={() => handleAddColorImageUrl(color.colorId)}
                    >
                      Add
                    </button>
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

                {colorImages.length > 0 ? (
                  <div className="color-variant-card__thumb-strip">
                    {colorImages.map((imgUrl, idx) => {
                      const previewSrc =
                        localPreviewUrlsRef.current.get(imgUrl) || optimizeImageUrl(imgUrl, 240);
                      return (
                        <div key={`${color.colorId}-${imgUrl}`} className="color-variant-card__thumb-item">
                          <img
                            src={previewSrc}
                            alt={`${colorLabel} photo ${idx + 1}`}
                            className="color-variant-card__thumb-img"
                          />
                          <div className="color-variant-card__thumb-actions">
                            {idx === 0 ? (
                              <span className="color-variant-card__primary-tag">#1 Main</span>
                            ) : (
                              <button
                                type="button"
                                className="color-variant-card__mini-btn"
                                onClick={() => handlePromoteColorImage(color.colorId, imgUrl)}
                                title={`Make this the main image for ${colorLabel}`}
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
                                title="Move image left"
                                aria-label="Move image left"
                              >
                                ←
                              </button>
                              <button
                                type="button"
                                className="color-variant-card__mini-btn"
                                disabled={idx === colorImages.length - 1}
                                onClick={() => handleMoveColorImage(color.colorId, idx, idx + 1)}
                                title="Move image right"
                                aria-label="Move image right"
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
                    No photos added for {colorLabel} yet. Tap &ldquo;Upload {colorLabel} Images&rdquo; to select photos from your Photos library or Files.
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
