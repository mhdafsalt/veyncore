'use client';

import React, { useState, useMemo } from 'react';
import { API_BASE_URL } from '@/lib/constants';
import { optimizeImageUrl } from '@/lib/imageUtils';
import {
  normalizeSizeName,
  normalizeSizeList,
  normalizeColorName,
  normalizeHexColor,
  normalizeSku,
  generateStableVariantId,
  generateVariantSku,
  computeInventorySummary,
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
  onTrackSessionUpload = null,
}) {
  const colorVariants = Array.isArray(formData?.colorVariants) ? formData.colorVariants : [];
  const mainImages = Array.isArray(formData?.images)
    ? formData.images.map((u) => String(u || '').trim()).filter(Boolean)
    : [];

  const [sizeDrafts, setSizeDrafts] = useState({});
  const [urlDrafts, setUrlDrafts] = useState({});
  const [uploadingColorId, setUploadingColorId] = useState('');
  const [pendingColorRemove, setPendingColorRemove] = useState(null);
  const [pendingSizeRemove, setPendingSizeRemove] = useState(null);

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
      return {
        ...prev,
        inventoryMode: 'color_size',
        hasColorVariants: true,
        colorVariants: nextColors,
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

  const handleUpdateColorField = (colorId, patch) => {
    if (onInventoryError) onInventoryError('');
    syncFormColorVariants((curr) =>
      curr.map((c) => (c.colorId === colorId ? { ...c, ...patch } : c))
    );
  };

  const handleRequestRemoveColor = (color) => {
    if (colorVariants.length <= 1) {
      if (onInventoryError) {
        onInventoryError('At least one color variant is required in Color Variants mode.');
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
          `Cannot remove color "${color.name}" because ${colorReserved} unit(s) are currently reserved by open orders.`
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
          `Stock for ${color.name} / ${targetSv.size} must be a whole non-negative integer.`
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
          `${color.name} / ${sv.size} has ${reserved} unit(s) reserved and cannot drop lower.`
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
        onInventoryError(`Color "${color.name}" must keep at least one size variant.`);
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

  const handleUploadColorImages = async (colorId, fileList) => {
    if (!fileList || fileList.length === 0) return;
    setUploadingColorId(colorId);
    if (onInventoryError) onInventoryError('');
    try {
      const token =
        typeof window !== 'undefined' ? localStorage.getItem('veyncore_token') || '' : '';
      const form = new FormData();
      Array.from(fileList).forEach((f) => form.append('files', f));

      const res = await fetch(`${API_BASE_URL}/api/upload/unified`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
      });
      const json = await res.json().catch(() => ({}));
      const uploadedUrls = Array.isArray(json?.uploaded)
        ? json.uploaded
            .filter((item) => item?.url && (!item.mediaCategory || item.mediaCategory === 'image'))
            .map((item) => String(item.url).trim())
        : [];

      if (uploadedUrls.length === 0) {
        throw new Error(json?.message || 'No valid static images were uploaded for this color.');
      }

      if (typeof onTrackSessionUpload === 'function') {
        uploadedUrls.forEach((u) => onTrackSessionUpload(u));
      }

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
    } catch (err) {
      if (onInventoryError) {
        onInventoryError(err?.message || 'Failed to upload color images.');
      }
    } finally {
      setUploadingColorId('');
    }
  };

  const handleAddColorImageUrl = (colorId) => {
    const rawUrl = String(urlDrafts[colorId] || '').trim();
    if (!rawUrl) return;
    syncFormColorVariants((curr) =>
      curr.map((c) => {
        if (c.colorId !== colorId) return c;
        const existing = Array.isArray(c.images) ? c.images : [];
        if (existing.includes(rawUrl)) return c;
        return { ...c, images: [...existing, rawUrl] };
      })
    );
    setUrlDrafts((prev) => ({ ...prev, [colorId]: '' }));
  };

  const handleToggleMainImageOnColor = (colorId, url) => {
    syncFormColorVariants((curr) =>
      curr.map((c) => {
        if (c.colorId !== colorId) return c;
        const existing = Array.isArray(c.images) ? c.images : [];
        const nextImgs = existing.includes(url)
          ? existing.filter((u) => u !== url)
          : [...existing, url];
        return { ...c, images: nextImgs };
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
    syncFormColorVariants((curr) =>
      curr.map((c) => {
        if (c.colorId !== colorId) return c;
        return {
          ...c,
          images: (c.images || []).filter((u) => u !== imgUrl),
        };
      })
    );
  };

  return (
    <div className="color-variants-editor" data-testid="color-variants-editor">
      {/* Top Action & Quick Color Presets */}
      <div className="color-variants-editor__toolbar">
        <div className="product-modal__inventory-presets">
          <span className="product-modal__inventory-presets-label">Quick add color:</span>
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
              This color still has {pendingColorRemove.stock} physical unit(s) configured.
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
            <span>This size variant holds {pendingSizeRemove.stock} physical unit(s).</span>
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
          const cleanNameKey = normalizeColorName(color.name).toLowerCase();
          const hasDupName = cleanNameKey && duplicateColorNameSet.has(cleanNameKey);
          const hexValid = Boolean(normalizeHexColor(color.hex));
          const colorReserved = cSummary.totalReservedStock;
          const colorImages = Array.isArray(color.images) ? color.images : [];
          const sizeRows = Array.isArray(color.sizeVariants) ? color.sizeVariants : [];

          return (
            <section
              key={color.colorId}
              className={`color-variant-card ${color.isActive === false ? 'color-variant-card--inactive' : ''}`}
              data-color-id={color.colorId}
            >
              {/* Color Header Controls */}
              <div className="color-variant-card__header">
                <div className="color-variant-card__identity">
                  <span className="color-variant-card__index">#{colorIndex + 1}</span>
                  <input
                    type="color"
                    className="color-variant-card__color-picker"
                    value={normalizeHexColor(color.hex) || '#111827'}
                    onChange={(e) =>
                      handleUpdateColorField(color.colorId, {
                        hex: e.target.value.toUpperCase(),
                      })
                    }
                    aria-label={`Color swatch for ${color.name || `color ${colorIndex + 1}`}`}
                  />
                  <input
                    type="text"
                    className={`admin-form-input color-variant-card__name-input ${
                      hasDupName ? 'color-variant-card__input--error' : ''
                    }`}
                    value={color.name || ''}
                    onChange={(e) =>
                      handleUpdateColorField(color.colorId, { name: e.target.value })
                    }
                    placeholder="Color Name (e.g. Red)"
                    aria-label={`Color name #${colorIndex + 1}`}
                  />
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
                    aria-label={`HEX code for ${color.name || `color ${colorIndex + 1}`}`}
                  />
                </div>

                <div className="color-variant-card__header-actions">
                  <span
                    className={`product-modal__inventory-status-pill ${
                      cSummary.totalAvailableStock > 0 && color.isActive !== false
                        ? 'product-modal__inventory-status-pill--ok'
                        : 'product-modal__inventory-status-pill--out'
                    }`}
                  >
                    AVAIL {cSummary.totalAvailableStock} / {cSummary.totalPhysicalStock}
                  </span>

                  <label className="color-variant-card__active-toggle">
                    <input
                      type="checkbox"
                      checked={color.isActive !== false}
                      onChange={(e) => {
                        if (!e.target.checked && colorReserved > 0) {
                          if (onInventoryError) {
                            onInventoryError(
                              `Color "${color.name}" has ${colorReserved} reserved unit(s); confirm or release open orders before deactivating.`
                            );
                          }
                          return;
                        }
                        handleUpdateColorField(color.colorId, { isActive: e.target.checked });
                      }}
                    />
                    <span>{color.isActive !== false ? 'Active' : 'Hidden'}</span>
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
                        : `Remove color ${color.name}`
                    }
                  >
                    Remove Color
                  </button>
                </div>
              </div>

              {/* Color-Specific Images Panel */}
              <div className="color-variant-card__images-box">
                <div className="color-variant-card__images-header">
                  <span className="color-variant-card__section-label">
                    COLOR IMAGES ({colorImages.length})
                  </span>
                  <div className="color-variant-card__images-actions">
                    <label className="color-variant-card__upload-btn">
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif"
                        multiple
                        hidden
                        disabled={uploadingColorId === color.colorId}
                        onChange={(e) => {
                          handleUploadColorImages(color.colorId, e.target.files);
                          e.target.value = '';
                        }}
                      />
                      {uploadingColorId === color.colorId ? 'Uploading...' : '+ Upload Images'}
                    </label>

                    <div className="color-variant-card__url-add">
                      <input
                        type="text"
                        className="admin-form-input color-variant-card__url-input"
                        placeholder="Paste image URL..."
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
                        Add URL
                      </button>
                    </div>
                  </div>
                </div>

                {mainImages.length > 0 && (
                  <div className="color-variant-card__main-picker">
                    <span className="color-variant-card__picker-label">Link from main gallery:</span>
                    {mainImages.map((imgUrl, idx) => {
                      const isLinked = colorImages.includes(imgUrl);
                      return (
                        <button
                          key={imgUrl}
                          type="button"
                          className={`color-variant-card__main-pick-btn ${
                            isLinked ? 'color-variant-card__main-pick-btn--active' : ''
                          }`}
                          onClick={() => handleToggleMainImageOnColor(color.colorId, imgUrl)}
                          title={isLinked ? 'Remove from this color' : 'Assign to this color'}
                        >
                          <img
                            src={optimizeImageUrl(imgUrl, 120)}
                            alt={`Main #${idx + 1}`}
                            className="color-variant-card__main-pick-img"
                          />
                          <span>{isLinked ? `✓ #${idx + 1}` : `#${idx + 1}`}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {colorImages.length > 0 ? (
                  <div className="color-variant-card__thumb-strip">
                    {colorImages.map((imgUrl, idx) => (
                      <div key={imgUrl} className="color-variant-card__thumb-item">
                        <img
                          src={optimizeImageUrl(imgUrl, 180)}
                          alt={`${color.name} #${idx + 1}`}
                          className="color-variant-card__thumb-img"
                        />
                        <div className="color-variant-card__thumb-actions">
                          {idx === 0 ? (
                            <span className="color-variant-card__primary-tag">MAIN</span>
                          ) : (
                            <button
                              type="button"
                              className="color-variant-card__mini-btn"
                              onClick={() => handlePromoteColorImage(color.colorId, imgUrl)}
                              title="Set as primary image for this color"
                            >
                              #1
                            </button>
                          )}
                          <button
                            type="button"
                            className="color-variant-card__mini-btn color-variant-card__mini-btn--del"
                            onClick={() => handleRemoveColorImage(color.colorId, imgUrl)}
                            aria-label="Remove color image"
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="color-variant-card__fallback-hint">
                    No separate color images selected — Product Details gallery will safely fall back to the product&apos;s main gallery.
                  </p>
                )}
              </div>

              {/* Independent Per-Color Size & Stock Toolbar */}
              <div className="color-variant-card__size-toolbar">
                <div className="product-modal__inventory-presets">
                  <span className="product-modal__inventory-presets-label">Fill stock:</span>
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
                    title="Auto-generate unique SKUs for all sizes in this color"
                  >
                    ⚡ Auto SKUs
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
                    placeholder={isObjectCategory ? 'Add size (e.g. 55 CM)' : 'Add size (e.g. XXL)'}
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
                      <th>SKU *</th>
                      <th>PHYSICAL STOCK</th>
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
                          <td className="product-modal__cell--stock" data-label="Physical Stock">
                            <div className="product-modal__variant-qty-control">
                              <button
                                type="button"
                                className="product-modal__variant-step-btn"
                                aria-label={`Decrease stock for ${color.name} ${sv.size}`}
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
                                aria-label={`Stock for ${color.name} ${sv.size}`}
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
                                aria-label={`Increase stock for ${color.name} ${sv.size}`}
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
                                      ? 'Reserved variant cannot be removed'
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

      {/* Calculated Multi-Color Inventory Totals Bar */}
      <div className="product-modal__inventory-summary-strip">
        <span>
          <strong>Total Physical:</strong> {summary.totalPhysicalStock}
        </span>
        <span>
          <strong>Total Reserved:</strong> {summary.totalReservedStock}
        </span>
        <span>
          <strong>Total Available:</strong> {summary.totalAvailableStock}
        </span>
        <span>
          <strong>Active Colors:</strong> {summary.activeColorsCount}/{colorVariants.length}
        </span>
        <span>
          <strong>Available Variants:</strong> {summary.availableVariantsCount}/{summary.totalVariantsCount}
        </span>
        <span>
          <strong>Sold-Out Variants:</strong> {summary.soldOutVariantsCount}
        </span>
      </div>
    </div>
  );
}
