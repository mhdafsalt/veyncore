'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import UnifiedProductMediaUploader from './UnifiedProductMediaUploader';
import {
  parseSizes,
  isTopCategory,
  generateDynamicMeasurements,
  buildCompleteMeasurements,
} from '@/lib/sizeChartUtils';
import {
  getCurrentIstDateTimeInputs,
  istDateTimeToUtcDate,
  isFutureIstDateTime,
  formatIstDisplay,
} from '@/lib/istDateUtils';
import { getProductMediaType } from '@/lib/imageUtils';
import {
  normalizeSizeName,
  normalizeSizeList,
  parseCommaSeparatedSizes,
  reconcileSizeVariantsWithSizes,
  computeInventorySummary,
  generateStableVariantId,
  generateVariantSku,
  validateColorVariantsForAdmin,
  deriveProductImagesFromColors,
} from '@/lib/inventoryUtils';
import ColorVariantInventoryEditor from './ColorVariantInventoryEditor';
import {
  isShadesProduct,
  normalizeOptionalAccessories,
  SHADES_ACCESSORY_CATALOG,
  SHADES_ACCESSORY_DEFAULTS,
} from '@/lib/shadesAccessories';
import { getEffectiveProductBadge, getRemainingNewTagDuration } from '@/lib/newTagUtils';
import './ProductModal.css';

export default function ProductModal({
  isOpen,
  onClose,
  editingProduct,
  formData,
  setFormData,
  onSubmit,
  isSaving = false,
  submitError = '',
  onClearSubmitError = null,
  siteContent = null,
  products = [],
  onTrackSessionUpload = null,
  onRemoveSessionUpload = null,
}) {
  const [isCustomSlug, setIsCustomSlug] = useState(false);
  const [sizeChartUnit, setSizeChartUnit] = useState('inches'); // 'inches' | 'cm'
  const [isCustomizingSizeChart, setIsCustomizingSizeChart] = useState(false);
  const [scheduleError, setScheduleError] = useState('');
  const [isMediaUploading, setIsMediaUploading] = useState(false);
  const [mediaSubmitError, setMediaSubmitError] = useState('');
  const [inventoryError, setInventoryError] = useState('');
  const [formValidationError, setFormValidationError] = useState('');
  const [invalidFieldKey, setInvalidFieldKey] = useState('');
  const [pendingRemovalConfirm, setPendingRemovalConfirm] = useState(null);
  const [pendingColorConversion, setPendingColorConversion] = useState(null);
  const [customSizeDraft, setCustomSizeDraft] = useState('');
  const formBodyRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setIsCustomSlug(Boolean(editingProduct && editingProduct.handle));
      setIsCustomizingSizeChart(false);
      setScheduleError('');
      setIsMediaUploading(false);
      setMediaSubmitError('');
      setInventoryError('');
      setFormValidationError('');
      setInvalidFieldKey('');
      setPendingRemovalConfirm(null);
      setPendingColorConversion(null);
      setCustomSizeDraft('');
    }
  }, [isOpen, editingProduct]);

  useEffect(() => {
    if (!submitError || !isOpen) return;
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        const el = document.getElementById('product-modal-submit-error');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
    }
  }, [submitError, isOpen]);

  const handleUploadStateChange = useCallback((state) => {
    setIsMediaUploading(Boolean(state?.isUploading));
  }, []);

  const handleClearMediaError = useCallback(() => {
    setMediaSubmitError('');
  }, []);

  const inventoryMode =
    formData?.inventoryMode === 'color_size'
      ? 'color_size'
      : formData?.inventoryMode === 'size'
      ? 'size'
      : 'legacy';
  const sizeVariants = Array.isArray(formData?.sizeVariants) ? formData.sizeVariants : [];
  const colorVariants = Array.isArray(formData?.colorVariants) ? formData.colorVariants : [];

  const inventoryTotals = useMemo(() => {
    if (inventoryMode === 'color_size') {
      const s = computeInventorySummary({
        inventoryMode: 'color_size',
        hasColorVariants: true,
        colorVariants,
      });
      return {
        physical: s.totalPhysicalStock,
        reserved: s.totalReservedStock,
        available: s.totalAvailableStock,
        inStockCount: s.availableVariantsCount,
        soldOutCount: s.soldOutVariantsCount,
      };
    }
    if (inventoryMode === 'size') {
      const physical = sizeVariants.reduce(
        (sum, v) => sum + Math.max(0, Math.floor(Number(v?.stock) || 0)),
        0
      );
      const reserved = sizeVariants.reduce(
        (sum, v) => sum + Math.max(0, Math.floor(Number(v?.reservedStock) || 0)),
        0
      );
      const available = sizeVariants.reduce((sum, v) => {
        const s = Math.max(0, Math.floor(Number(v?.stock) || 0));
        const r = Math.max(0, Math.min(s, Math.floor(Number(v?.reservedStock) || 0)));
        return sum + Math.max(0, s - r);
      }, 0);
      const inStockCount = sizeVariants.filter((v) => {
        const s = Math.max(0, Math.floor(Number(v?.stock) || 0));
        const r = Math.max(0, Math.floor(Number(v?.reservedStock) || 0));
        return s - r > 0;
      }).length;
      return {
        physical,
        reserved,
        available,
        inStockCount,
        soldOutCount: Math.max(0, sizeVariants.length - inStockCount),
      };
    }
    const physical =
      formData?.stock !== undefined && formData?.stock !== ''
        ? Math.max(0, Math.floor(Number(formData.stock) || 0))
        : formData?.inStock !== false
        ? 50
        : 0;
    const reserved = Math.max(0, Math.floor(Number(formData?.reservedStock) || 0));
    const available = Math.max(0, physical - reserved);
    return { physical, reserved, available, inStockCount: available > 0 ? 1 : 0, soldOutCount: 0 };
  }, [inventoryMode, sizeVariants, colorVariants, formData?.stock, formData?.reservedStock, formData?.inStock]);

  const applySizesListSafely = (nextSizesInput, { requireConfirmOnLoss = true, nextAvailableSizesText } = {}) => {
    const cleanNextSizes = normalizeSizeList(nextSizesInput);
    const nextText =
      typeof nextAvailableSizesText === 'string'
        ? nextAvailableSizesText
        : cleanNextSizes.join(', ');

    if (inventoryMode !== 'size') {
      setFormData((prev) => ({
        ...prev,
        availableSizes: nextText,
      }));
      return true;
    }

    const { nextVariants, removedWithInventory } = reconcileSizeVariantsWithSizes(
      cleanNextSizes,
      sizeVariants
    );

    if (requireConfirmOnLoss && removedWithInventory.length > 0) {
      setPendingRemovalConfirm({
        nextSizesText: nextText,
        nextSizesList: cleanNextSizes,
        removedWithInventory,
        nextVariants,
      });
      return false;
    }

    setPendingRemovalConfirm(null);
    const totalPhysical = nextVariants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0);
    const totalAvailable = nextVariants.reduce((sum, v) => {
      const s = Math.max(0, Number(v.stock) || 0);
      const r = Math.max(0, Number(v.reservedStock) || 0);
      return sum + Math.max(0, s - r);
    }, 0);

    setFormData((prev) => ({
      ...prev,
      availableSizes: nextText,
      sizeVariants: nextVariants,
      stock: totalPhysical,
      inStock: totalAvailable > 0,
    }));
    return true;
  };

  const handleConfirmPendingSizeRemoval = () => {
    if (!pendingRemovalConfirm) return;
    const blockedReserved = pendingRemovalConfirm.removedWithInventory.filter(
      (item) => item.reservedStock > 0
    );
    if (blockedReserved.length > 0) {
      setInventoryError(
        `Cannot remove ${blockedReserved.map((b) => b.size).join(', ')} because units are currently reserved by open orders.`
      );
      return;
    }

    const totalPhysical = pendingRemovalConfirm.nextVariants.reduce(
      (sum, v) => sum + Math.max(0, Number(v.stock) || 0),
      0
    );
    const totalAvailable = pendingRemovalConfirm.nextVariants.reduce((sum, v) => {
      const s = Math.max(0, Number(v.stock) || 0);
      const r = Math.max(0, Number(v.reservedStock) || 0);
      return sum + Math.max(0, s - r);
    }, 0);

    setInventoryError('');
    setFormData((prev) => ({
      ...prev,
      availableSizes: pendingRemovalConfirm.nextSizesList.join(', '),
      sizeVariants: pendingRemovalConfirm.nextVariants,
      stock: totalPhysical,
      inStock: totalAvailable > 0,
    }));
    setPendingRemovalConfirm(null);
  };

  const handleCancelPendingSizeRemoval = () => {
    setPendingRemovalConfirm(null);
    setInventoryError('');
    if (inventoryMode === 'size' && sizeVariants.length > 0) {
      setFormData((prev) => ({
        ...prev,
        availableSizes: sizeVariants.map((v) => v.size).join(', '),
      }));
    }
  };

  const handleAvailableSizesInputChange = (e) => {
    const rawText = e.target.value;
    setInventoryError('');
    setPendingRemovalConfirm(null);

    if (inventoryMode !== 'size') {
      setFormData((prev) => ({ ...prev, availableSizes: rawText }));
      return;
    }

    const parsed = parseCommaSeparatedSizes(rawText);
    const existingMap = new Map(sizeVariants.map((v) => [normalizeSizeName(v.size), v]));
    const { nextVariants, removedWithInventory } = reconcileSizeVariantsWithSizes(
      parsed,
      sizeVariants
    );

    // While typing, never silently discard stocked/reserved variants if a size is half-edited
    if (removedWithInventory.length > 0) {
      const preserved = [...nextVariants];
      for (const kept of removedWithInventory) {
        if (!preserved.some((v) => v.size === kept.size)) {
          preserved.push(existingMap.get(kept.size) || kept);
        }
      }
      setFormData((prev) => ({
        ...prev,
        availableSizes: rawText,
        sizeVariants: preserved,
      }));
      return;
    }

    // Wait until a complete comma-separated token or non-zero length to replace rows smoothly
    const nextList = parsed.length > 0 ? nextVariants : sizeVariants;
    const totalPhysical = nextList.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0);
    const totalAvailable = nextList.reduce((sum, v) => {
      const s = Math.max(0, Number(v.stock) || 0);
      const r = Math.max(0, Number(v.reservedStock) || 0);
      return sum + Math.max(0, s - r);
    }, 0);

    setFormData((prev) => ({
      ...prev,
      availableSizes: rawText,
      sizeVariants: parsed.length > 0 ? nextVariants : prev.sizeVariants,
      stock: parsed.length > 0 ? totalPhysical : prev.stock,
      inStock: parsed.length > 0 ? totalAvailable > 0 : prev.inStock,
    }));
  };

  const handleAvailableSizesBlur = () => {
    if (inventoryMode !== 'size') return;
    const parsed = parseCommaSeparatedSizes(formData.availableSizes || '');
    if (parsed.length === 0) {
      setInventoryError('At least one size is required.');
      return;
    }
    const { removedWithInventory, nextVariants } = reconcileSizeVariantsWithSizes(
      parsed,
      sizeVariants
    );
    if (removedWithInventory.length > 0) {
      setPendingRemovalConfirm({
        nextSizesText: parsed.join(', '),
        nextSizesList: parsed,
        removedWithInventory,
        nextVariants,
      });
    } else {
      const totalPhysical = nextVariants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0);
      const totalAvailable = nextVariants.reduce((sum, v) => {
        const s = Math.max(0, Number(v.stock) || 0);
        const r = Math.max(0, Number(v.reservedStock) || 0);
        return sum + Math.max(0, s - r);
      }, 0);
      setFormData((prev) => ({
        ...prev,
        availableSizes: parsed.join(', '),
        sizeVariants: nextVariants,
        stock: totalPhysical,
        inStock: totalAvailable > 0,
      }));
    }
  };

  const handleVariantStockChange = (sizeKey, rawValue) => {
    setInventoryError('');
    if (rawValue === '') {
      setFormData((prev) => ({
        ...prev,
        sizeVariants: (prev.sizeVariants || []).map((v) =>
          v.size === sizeKey ? { ...v, stock: '' } : v
        ),
      }));
      return;
    }

    if (!/^\d+$/.test(String(rawValue).trim())) {
      setInventoryError(
        `Stock for size ${sizeKey} must be a whole non-negative integer (no decimals or negatives).`
      );
      return;
    }

    const parsed = parseInt(rawValue, 10);
    const targetVariant = sizeVariants.find((v) => v.size === sizeKey);
    const reserved = Math.max(0, Number(targetVariant?.reservedStock) || 0);
    if (parsed < reserved) {
      setInventoryError(
        `Stock for size ${sizeKey} cannot be less than ${reserved} currently reserved unit(s).`
      );
    }

    setFormData((prev) => {
      const updated = (prev.sizeVariants || []).map((v) =>
        v.size === sizeKey ? { ...v, stock: parsed } : v
      );
      const totalPhysical = updated.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0);
      const totalAvailable = updated.reduce((sum, v) => {
        const s = Math.max(0, Number(v.stock) || 0);
        const r = Math.max(0, Number(v.reservedStock) || 0);
        return sum + Math.max(0, s - r);
      }, 0);
      return {
        ...prev,
        sizeVariants: updated,
        stock: totalPhysical,
        inStock: totalAvailable > 0,
      };
    });
  };

  const handleVariantSkuChange = (sizeKey, skuValue) => {
    setFormData((prev) => ({
      ...prev,
      sizeVariants: (prev.sizeVariants || []).map((v) =>
        v.size === sizeKey ? { ...v, sku: skuValue } : v
      ),
    }));
  };

  const handleStepVariantStock = (sizeKey, delta) => {
    const target = sizeVariants.find((v) => v.size === sizeKey);
    if (!target) return;
    const current = Math.max(0, Math.floor(Number(target.stock) || 0));
    const reserved = Math.max(0, Math.floor(Number(target.reservedStock) || 0));
    const next = Math.max(reserved, current + delta);
    if (delta < 0 && current <= reserved && reserved > 0) {
      setInventoryError(
        `Size ${sizeKey} has ${reserved} unit(s) reserved by open orders and cannot drop lower.`
      );
      return;
    }
    handleVariantStockChange(sizeKey, String(next));
  };

  const handleAddCustomSizeVariant = () => {
    const clean = normalizeSizeName(customSizeDraft);
    if (!clean) return;
    if (sizeVariants.some((v) => v.size === clean)) {
      setInventoryError(`Size "${clean}" already exists.`);
      return;
    }
    const nextSizes = [...sizeVariants.map((v) => v.size), clean];
    applySizesListSafely(nextSizes, { requireConfirmOnLoss: false });
    setCustomSizeDraft('');
    setInventoryError('');
  };

  const handleRemoveSizeVariantRow = (sizeKey) => {
    if (sizeVariants.length <= 1) {
      setInventoryError('At least one size variant is required.');
      return;
    }
    const target = sizeVariants.find((v) => v.size === sizeKey);
    if (!target) return;
    if (Number(target.reservedStock || 0) > 0) {
      setInventoryError(
        `Cannot remove size ${sizeKey} because ${target.reservedStock} unit(s) are reserved by open orders.`
      );
      return;
    }
    const remainingSizes = sizeVariants.filter((v) => v.size !== sizeKey).map((v) => v.size);
    applySizesListSafely(remainingSizes, { requireConfirmOnLoss: true });
  };

  const activateColorVariantsMode = ({ confirmed = false } = {}) => {
    setInventoryError('');
    setPendingRemovalConfirm(null);
    setPendingColorConversion(null);

    const isObj = String(formData?.category || '').toUpperCase().includes('OBJECT');
    const seedSizes = isObj
      ? ['ONE SIZE']
      : inventoryMode === 'size' && sizeVariants.length > 0
      ? sizeVariants.map((sv) => sv.size)
      : normalizeSizeList(parseCommaSeparatedSizes(formData?.availableSizes || ''));
    const effectiveSizes = seedSizes.length > 0 ? seedSizes : ['S', 'M', 'L', 'XL'];

    setFormData((prev) => {
      const existingColors = Array.isArray(prev.colorVariants) ? prev.colorVariants : [];
      const existingMainImages = (Array.isArray(prev.images) ? prev.images : [])
        .map((u) => (typeof u === 'string' ? u.trim() : ''))
        .filter(Boolean);
      const nextColors = existingColors.length > 0 ? existingColors : [];

      const summary = computeInventorySummary({
        inventoryMode: 'color_size',
        hasColorVariants: true,
        colorVariants: nextColors,
      });
      const derivedMedia = deriveProductImagesFromColors(nextColors, existingMainImages);

      return {
        ...prev,
        inventoryMode: 'color_size',
        hasColorVariants: true,
        confirmColorConversion: confirmed || Boolean(prev.confirmColorConversion),
        availableSizes: String(prev.availableSizes || '').trim() || effectiveSizes.join(', '),
        colorVariants: nextColors,
        images: derivedMedia.images,
        thumbnail: derivedMedia.thumbnail,
        stock: summary.totalPhysicalStock,
        reservedStock: summary.totalReservedStock,
        inStock: summary.inStock,
      };
    });
  };

  const handleRequestEnableColorVariants = () => {
    setInventoryError('');
    if (inventoryTotals.reserved > 0) {
      setInventoryError(
        `Cannot switch to Color Variants while ${inventoryTotals.reserved} unit(s) are currently reserved by open orders.`
      );
      return;
    }

    const wasAlreadyColor =
      editingProduct?.inventoryMode === 'color_size' || Boolean(editingProduct?.hasColorVariants);

    if (editingProduct && !wasAlreadyColor && inventoryTotals.physical > 0) {
      setPendingColorConversion({
        previousMode: inventoryMode,
        physicalStock: inventoryTotals.physical,
        reservedStock: inventoryTotals.reserved,
      });
      return;
    }

    activateColorVariantsMode({ confirmed: true });
  };

  const handleDisableColorVariants = () => {
    setInventoryError('');
    if (inventoryTotals.reserved > 0) {
      setInventoryError(
        `Cannot disable Color Variants while ${inventoryTotals.reserved} unit(s) are currently reserved by open orders.`
      );
      return;
    }
    const baseSizes = normalizeSizeList(
      colorVariants.flatMap((c) => (c?.sizeVariants || []).map((sv) => sv.size))
    );
    const effectiveSizes =
      baseSizes.length > 0 ? baseSizes : isObjectCategory ? ['ONE SIZE'] : ['28', '30', '32', '34', '36'];
    setFormData((prev) => {
      const derivedMedia = deriveProductImagesFromColors(prev.colorVariants, prev.images);
      return {
        ...prev,
        inventoryMode: 'size',
        hasColorVariants: false,
        confirmColorConversion: false,
        images: derivedMedia.images,
        thumbnail: derivedMedia.thumbnail,
        availableSizes: effectiveSizes.join(', '),
        sizeVariants: effectiveSizes.map((size) => ({
          size,
          stock: 0,
          reservedStock: 0,
          sku: '',
        })),
        stock: 0,
        reservedStock: 0,
        inStock: false,
      };
    });
  };

  const handleEnableSizeWiseInventory = () => {
    const baseSizes = isObjectCategory
      ? ['ONE SIZE']
      : normalizeSizeList(
          parseCommaSeparatedSizes(formData?.availableSizes || '')
        );
    const effectiveSizes = baseSizes.length > 0 ? baseSizes : ['28', '30', '32', '34', '36'];
    setInventoryError('');
    setPendingRemovalConfirm(null);
    setFormData((prev) => ({
      ...prev,
      inventoryMode: 'size',
      availableSizes: effectiveSizes.join(', '),
      sizeVariants: effectiveSizes.map((size) => ({
        size,
        stock: 0,
        reservedStock: 0,
        sku: '',
      })),
      stock: 0,
      inStock: false,
    }));
  };

  const handleFillAllVariantStock = (qty) => {
    setInventoryError('');
    setFormData((prev) => {
      const updated = (prev.sizeVariants || []).map((v) => {
        const reserved = Math.max(0, Math.floor(Number(v.reservedStock) || 0));
        return { ...v, stock: Math.max(reserved, qty) };
      });
      const totalPhysical = updated.reduce((sum, v) => sum + Number(v.stock || 0), 0);
      const totalAvailable = updated.reduce(
        (sum, v) => sum + Math.max(0, Number(v.stock || 0) - Number(v.reservedStock || 0)),
        0
      );
      return {
        ...prev,
        sizeVariants: updated,
        stock: totalPhysical,
        inStock: totalAvailable > 0,
      };
    });
  };

  // Derive active sizes
  const activeSizes = useMemo(() => {
    return parseSizes(formData?.availableSizes);
  }, [formData?.availableSizes]);

  const isTop = useMemo(() => {
    return isTopCategory(formData?.subCategory);
  }, [formData?.subCategory]);

  // If formData.measurements exists, use it; otherwise compute dynamically
  const activeMeasurements = useMemo(() => {
    const unitRows = formData?.measurements?.[sizeChartUnit];
    if (Array.isArray(unitRows) && unitRows.length > 0) {
      const validRows = unitRows.filter((row) => row && typeof row === 'object');
      if (validRows.length > 0) {
        return validRows;
      }
    }
    return generateDynamicMeasurements(
      activeSizes,
      sizeChartUnit,
      formData?.subCategory,
      formData?.category
    );
  }, [
    formData?.measurements,
    sizeChartUnit,
    activeSizes,
    formData?.subCategory,
    formData?.category,
  ]);

  const handleAutoGenerateSizeChart = (presetType = 'auto') => {
    let sizes = activeSizes;
    let subCat = formData.subCategory;
    if (presetType === 'denim') {
      sizes = ['28', '30', '32', '34', '36'];
      subCat = 'BAGGY';
      const ok = applySizesListSafely(sizes, {
        requireConfirmOnLoss: true,
        nextAvailableSizesText: '28, 30, 32, 34, 36',
      });
      setFormData((prev) => ({
        ...prev,
        subCategory: 'BAGGY',
        ...(ok ? { availableSizes: '28, 30, 32, 34, 36' } : {}),
      }));
    } else if (presetType === 'tops') {
      sizes = ['S', 'M', 'L', 'XL', 'XXL'];
      subCat = 'TOPS';
      const ok = applySizesListSafely(sizes, {
        requireConfirmOnLoss: true,
        nextAvailableSizesText: 'S, M, L, XL, XXL',
      });
      setFormData((prev) => ({
        ...prev,
        subCategory: 'TOPS',
        ...(ok ? { availableSizes: 'S, M, L, XL, XXL' } : {}),
      }));
    }
    const full = buildCompleteMeasurements(sizes, subCat, formData.category);
    setFormData((prev) => ({
      ...prev,
      measurements: full,
    }));
  };

  const handleResetSizeChart = () => {
    setFormData((prev) => ({
      ...prev,
      measurements: null,
    }));
    setIsCustomizingSizeChart(false);
  };

  const handleUpdateMeasurementCell = (idx, field, value) => {
    setFormData((prev) => {
      const currentUnitRows = [
        ...(prev.measurements?.[sizeChartUnit] ||
          generateDynamicMeasurements(activeSizes, sizeChartUnit, prev.subCategory, prev.category)),
      ];
      currentUnitRows[idx] = {
        ...currentUnitRows[idx],
        [field]: value,
      };

      const otherUnit = sizeChartUnit === 'inches' ? 'cm' : 'inches';
      const factor = sizeChartUnit === 'inches' ? 2.54 : 1 / 2.54;
      const otherUnitRows = [
        ...(prev.measurements?.[otherUnit] ||
          generateDynamicMeasurements(activeSizes, otherUnit, prev.subCategory, prev.category)),
      ];
      if (otherUnitRows[idx]) {
        const numVal = parseFloat(value);
        if (!isNaN(numVal) && field !== 'size') {
          otherUnitRows[idx] = {
            ...otherUnitRows[idx],
            [field]: (numVal * factor).toFixed(1),
          };
        } else if (field === 'size') {
          otherUnitRows[idx] = {
            ...otherUnitRows[idx],
            size: value,
          };
        }
      }

      return {
        ...prev,
        measurements: {
          [sizeChartUnit]: currentUnitRows,
          [otherUnit]: otherUnitRows,
        },
      };
    });
  };

  const handleAddSizeRow = () => {
    setFormData((prev) => {
      const current = [
        ...(prev.measurements?.[sizeChartUnit] ||
          generateDynamicMeasurements(activeSizes, sizeChartUnit, prev.subCategory, prev.category)),
      ];
      const otherUnit = sizeChartUnit === 'inches' ? 'cm' : 'inches';
      const other = [
        ...(prev.measurements?.[otherUnit] ||
          generateDynamicMeasurements(activeSizes, otherUnit, prev.subCategory, prev.category)),
      ];

      const lastSize = current.length > 0 ? parseInt(current[current.length - 1].size, 10) : 0;
      const newSizeName = String(lastSize ? lastSize + 2 : '36');
      const newRow = isTop
        ? { size: newSizeName, chest: '44', length: '30', shoulder: '21', sleeve: '10' }
        : { size: newSizeName, waist: newSizeName, rise: '13.5', thighs: '28', length: '43', legOpening: '23.5' };
      const newOtherRow = isTop
        ? { size: newSizeName, chest: '111.8', length: '76.2', shoulder: '53.3', sleeve: '25.4' }
        : { size: newSizeName, waist: (parseInt(newSizeName, 10) * 2.54).toFixed(1), rise: '34.3', thighs: '71.1', length: '109.2', legOpening: '59.7' };

      return {
        ...prev,
        measurements: {
          [sizeChartUnit]: [...current, newRow],
          [otherUnit]: [...other, newOtherRow],
        },
      };
    });
  };

  const handleRemoveSizeRow = (idx) => {
    setFormData((prev) => {
      const current = [
        ...(prev.measurements?.[sizeChartUnit] ||
          generateDynamicMeasurements(activeSizes, sizeChartUnit, prev.subCategory, prev.category)),
      ];
      const otherUnit = sizeChartUnit === 'inches' ? 'cm' : 'inches';
      const other = [
        ...(prev.measurements?.[otherUnit] ||
          generateDynamicMeasurements(activeSizes, otherUnit, prev.subCategory, prev.category)),
      ];
      current.splice(idx, 1);
      other.splice(idx, 1);
      return {
        ...prev,
        measurements: {
          [sizeChartUnit]: current,
          [otherUnit]: other,
        },
      };
    });
  };

  // Helper to generate clean URL slug
  const generateSlug = (val) =>
    String(val || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)+/g, '');

  const handleTitleChange = (e) => {
    const titleVal = e.target.value.toUpperCase();
    const newSlug = generateSlug(titleVal);
    setFormData((prev) => {
      // Auto-sync handle if handle is empty, or if it matched previous title slug, or not customized
      const prevTitleSlug = generateSlug(prev.title);
      const shouldSync = !isCustomSlug || !prev.handle || prev.handle === prevTitleSlug;
      return {
        ...prev,
        title: titleVal,
        handle: shouldSync ? newSlug : prev.handle,
      };
    });
  };

  const handleSlugChange = (e) => {
    const customVal = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '');
    setIsCustomSlug(Boolean(customVal && customVal !== generateSlug(formData.title)));
    setFormData((prev) => ({
      ...prev,
      handle: customVal,
    }));
  };

  const handleAutoGenerateSlug = () => {
    setIsCustomSlug(false);
    const newSlug = generateSlug(formData.title);
    setFormData((prev) => ({
      ...prev,
      handle: newSlug,
    }));
  };

  const currentCategory = formData?.category || 'VEYN-SELECTS';
  const isObjectCategory = useMemo(() => {
    return String(formData?.category || '').toUpperCase().includes('OBJECT');
  }, [formData?.category]);

  const isShadesCategory = useMemo(
    () => isShadesProduct(formData),
    [formData?.category, formData?.subCategory, formData?.fit, formData?.swipeCategory, formData?.isObject]
  );

  const normalizedAccessories = useMemo(
    () => normalizeOptionalAccessories(formData?.optionalAccessories, { isShades: true }),
    [formData?.optionalAccessories]
  );

  const handleToggleOptionalAccessory = (key) => {
    setFormData((prev) => {
      const current = normalizeOptionalAccessories(prev?.optionalAccessories, { isShades: true });
      const currentEntry = current[key] || SHADES_ACCESSORY_DEFAULTS[key];
      return {
        ...prev,
        optionalAccessories: {
          ...current,
          [key]: {
            ...currentEntry,
            enabled: !currentEntry.enabled,
          },
        },
      };
    });
  };

  const handleAccessoryPriceChange = (key, rawValue) => {
    setFormData((prev) => {
      const current = normalizeOptionalAccessories(prev?.optionalAccessories, { isShades: true });
      const currentEntry = current[key] || SHADES_ACCESSORY_DEFAULTS[key];
      const nextPrice =
        rawValue === ''
          ? ''
          : Math.max(0, Math.round(Number(rawValue) || 0));
      return {
        ...prev,
        optionalAccessories: {
          ...current,
          [key]: {
            ...currentEntry,
            price: nextPrice,
          },
        },
      };
    });
  };

  const handleAccessoryPriceBlur = (key) => {
    setFormData((prev) => {
      const rawAcc = prev?.optionalAccessories?.[key];
      if (rawAcc && rawAcc.price !== '' && rawAcc.price !== undefined && rawAcc.price !== null) {
        return prev;
      }
      const current = normalizeOptionalAccessories(prev?.optionalAccessories, { isShades: true });
      return {
        ...prev,
        optionalAccessories: {
          ...current,
          [key]: {
            ...current[key],
            price: SHADES_ACCESSORY_DEFAULTS[key].price,
          },
        },
      };
    });
  };

  // Dynamically extract available subcategories for the selected main category
  const availableSubcategories = useMemo(() => {
    const list = [];
    const seen = new Set();
    const isCurrentCategoryObject = String(currentCategory).toUpperCase().includes('OBJECT');

    // 1. From dynamic subcategories configured in backend
    if (siteContent?.subcategories && Array.isArray(siteContent.subcategories)) {
      siteContent.subcategories
        .filter((s) => s && typeof s === 'object')
        .filter((s) => {
          const isSubObject = String(s.mainCategory || '').toUpperCase().includes('OBJECT');
          return isCurrentCategoryObject ? isSubObject : !isSubObject;
        })
        .filter((s) => s.active !== false)
        .forEach((s) => {
          const raw = String(s.label || '').replace(/⚡|⚡️/g, '').trim().toUpperCase();
          if (
            raw &&
            !seen.has(raw) &&
            !['HOME', 'FLASH SALE', 'NEW DROPS', 'ALL DROPS', 'ALL OBJECTS'].includes(raw)
          ) {
            seen.add(raw);
            list.push(raw);
          }
        });
    }

    // 2. From real products in catalog
    if (products && Array.isArray(products)) {
      products
        .filter((p) => p && typeof p === 'object')
        .filter((p) => {
          const isProdObject = String(p.category || '').toUpperCase().includes('OBJECT');
          return isCurrentCategoryObject ? isProdObject : !isProdObject;
        })
        .forEach((p) => {
          const cat = String(p.subCategory || p.fit || p.swipeCategory || '').trim().toUpperCase();
          if (cat && !seen.has(cat)) {
            seen.add(cat);
            list.push(cat);
          }
        });
    }

    // Standard defaults if none exists
    if (list.length === 0) {
      if (isCurrentCategoryObject) {
        ['BAGS', 'CHAINS', 'CAPS', 'SHADES', 'BRACELETS', 'WATCHES', 'BELTS'].forEach(c => list.push(c));
      } else {
        ['WIDE LEG', 'BAGGY', 'BOOTCUT', 'STRAIGHT', 'CARGO', 'DENIMS', 'TOPS'].forEach(c => list.push(c));
      }
    }

    return list;
  }, [siteContent, products, currentCategory]);

  const handleSelectSubCategory = (catName) => {
    const upper = String(catName || '').toUpperCase().trim();
    setFormData((prev) => ({
      ...prev,
      subCategory: upper,
      fit: upper.toLowerCase(),
      swipeCategory: upper.toLowerCase(),
    }));
  };

  const publishStatus = formData?.publishStatus || 'published';
  const minIstDate = getCurrentIstDateTimeInputs().date;

  const scheduledUtcPreview = useMemo(() => {
    if (publishStatus !== 'scheduled') return null;
    if (!formData?.scheduledDate || !formData?.scheduledTime) return null;
    return istDateTimeToUtcDate(formData.scheduledDate, formData.scheduledTime);
  }, [publishStatus, formData?.scheduledDate, formData?.scheduledTime]);

  if (!isOpen || !formData) return null;

  const handlePublishStatusSelect = (nextStatus) => {
    setScheduleError('');
    setFormData((prev) => ({
      ...prev,
      publishStatus: nextStatus,
    }));
  };

  const scrollToFormElement = (elementId, { focus = false } = {}) => {
    if (typeof document === 'undefined') return;
    const el = document.getElementById(elementId);
    if (!el) return;
    try {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch {
      el.scrollIntoView();
    }
    if (focus && typeof el.focus === 'function') {
      try {
        el.focus({ preventScroll: true });
      } catch {
        try {
          el.focus();
        } catch {}
      }
    }
  };

  const failValidation = (e, message, { fieldKey = '', scrollToId = '', focus = false } = {}) => {
    e.preventDefault();
    setFormValidationError(message);
    setInvalidFieldKey(fieldKey);
    if (scrollToId) {
      scrollToFormElement(scrollToId, { focus });
    }
  };

  const handleFormSubmit = (e) => {
    if (isSaving) {
      e.preventDefault();
      return;
    }

    setFormValidationError('');
    setInvalidFieldKey('');
    if (typeof onClearSubmitError === 'function') onClearSubmitError();

    if (!String(formData.title || '').trim()) {
      failValidation(e, 'Please enter a Product Title.', {
        fieldKey: 'title',
        scrollToId: 'product-title-input',
        focus: true,
      });
      return;
    }

    if (!String(formData.handle || '').trim()) {
      failValidation(e, 'Please enter a URL Handle / Slug (or tap Dynamic Auto-Generate).', {
        fieldKey: 'handle',
        scrollToId: 'product-handle-input',
        focus: true,
      });
      return;
    }

    if (!String(formData.subCategory || '').trim()) {
      failValidation(e, 'Please select a Subcategory / Fit.', {
        fieldKey: 'subCategory',
        scrollToId: 'product-subcategory-select',
        focus: true,
      });
      return;
    }

    const parsedPrice = Number(String(formData.price ?? '').replace(/,/g, '').trim());
    if (formData.price === '' || formData.price === null || formData.price === undefined || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
      failValidation(e, 'Please enter a valid Sale Price (0 or higher).', {
        fieldKey: 'price',
        scrollToId: 'product-price-input',
        focus: true,
      });
      return;
    }

    if (
      formData.comparePrice !== '' &&
      formData.comparePrice !== null &&
      formData.comparePrice !== undefined
    ) {
      const parsedCompare = Number(String(formData.comparePrice).replace(/,/g, '').trim());
      if (!Number.isFinite(parsedCompare) || parsedCompare < 0) {
        failValidation(e, 'Compare / Regular Price must be a valid non-negative number.', {
          fieldKey: 'comparePrice',
          scrollToId: 'product-compare-price-input',
          focus: true,
        });
        return;
      }
    }

    if (isMediaUploading) {
      const msg = 'Please wait while media files finish uploading.';
      setMediaSubmitError(msg);
      setInventoryError(msg);
      failValidation(e, msg, {
        scrollToId: inventoryMode === 'color_size' ? 'product-inventory-section' : 'unified-product-media-section',
      });
      return;
    }

    if (inventoryMode !== 'color_size') {
      const validStaticImages = (Array.isArray(formData.images) ? formData.images : [])
        .map((img) => (typeof img === 'string' ? img.trim() : ''))
        .filter(Boolean);
      if (validStaticImages.length === 0) {
        const msg =
          'Please upload at least one product image (JPG, JPEG, PNG, or WEBP) for the main product thumbnail.';
        setMediaSubmitError(msg);
        failValidation(e, msg, { scrollToId: 'unified-product-media-section' });
        return;
      }
    }
    setMediaSubmitError('');

    if ((formData.publishStatus || 'published') === 'scheduled') {
      if (!formData.scheduledDate || !formData.scheduledTime) {
        const msg = 'Please select both Scheduled Publish Date and Scheduled Publish Time (IST).';
        setScheduleError(msg);
        failValidation(e, msg, { fieldKey: 'schedule', scrollToId: 'product-scheduling-section' });
        return;
      }
      if (!isFutureIstDateTime(formData.scheduledDate, formData.scheduledTime)) {
        const msg = 'Scheduled Publish Date & Time must be in the future (IST / Asia/Kolkata).';
        setScheduleError(msg);
        failValidation(e, msg, { fieldKey: 'schedule', scrollToId: 'product-scheduling-section' });
        return;
      }
    }
    setScheduleError('');

    if (pendingRemovalConfirm) {
      const msg = 'Please confirm or cancel the pending size removal before saving.';
      setInventoryError(msg);
      failValidation(e, msg, { scrollToId: 'product-inventory-section' });
      return;
    }

    if (pendingColorConversion) {
      const msg = 'Please confirm or cancel the pending Color Variants conversion before saving.';
      setInventoryError(msg);
      failValidation(e, msg, { scrollToId: 'product-inventory-section' });
      return;
    }

    if (inventoryMode === 'color_size') {
      const colorValidation = validateColorVariantsForAdmin(colorVariants);
      if (!colorValidation.ok) {
        const msg = colorValidation.errors[0] || 'Please fix errors in Product Colors before saving.';
        setInventoryError(msg);
        failValidation(e, msg, { scrollToId: 'product-inventory-section' });
        return;
      }
      const derivedColorMedia = deriveProductImagesFromColors(colorVariants, formData.images);
      if (derivedColorMedia.images.length === 0) {
        const msg = 'Please upload at least one image, GIF, or video inside one of your product colors.';
        setInventoryError(msg);
        failValidation(e, msg, { scrollToId: 'product-inventory-section' });
        return;
      }
    } else if (inventoryMode === 'size') {
      if (!isObjectCategory) {
        const parsedSizes = parseCommaSeparatedSizes(formData.availableSizes || '');
        if (parsedSizes.length === 0) {
          const msg = 'At least one size is required.';
          setInventoryError(msg);
          failValidation(e, msg, { scrollToId: 'product-inventory-section' });
          return;
        }
        const { removedWithInventory } = reconcileSizeVariantsWithSizes(parsedSizes, sizeVariants);
        if (removedWithInventory.length > 0) {
          const msg = 'Please confirm removing size(s) that still have stock or reservations.';
          setPendingRemovalConfirm({
            nextSizesText: parsedSizes.join(', '),
            nextSizesList: parsedSizes,
            removedWithInventory,
            nextVariants: reconcileSizeVariantsWithSizes(parsedSizes, sizeVariants).nextVariants,
          });
          setInventoryError(msg);
          failValidation(e, msg, { scrollToId: 'product-inventory-section' });
          return;
        }
      }

      if (sizeVariants.length === 0) {
        const msg = 'Configure at least one size inventory row before saving.';
        setInventoryError(msg);
        failValidation(e, msg, { scrollToId: 'product-inventory-section' });
        return;
      }

      for (const v of sizeVariants) {
        if (v.stock === '' || v.stock === null || v.stock === undefined) {
          const msg = `Enter a valid whole stock number (0 or higher) for size ${v.size}.`;
          setInventoryError(msg);
          failValidation(e, msg, { scrollToId: 'product-inventory-section' });
          return;
        }
        const numStock = Number(v.stock);
        if (!Number.isInteger(numStock) || numStock < 0) {
          const msg = `Stock for size ${v.size} must be a non-negative integer.`;
          setInventoryError(msg);
          failValidation(e, msg, { scrollToId: 'product-inventory-section' });
          return;
        }
        const reserved = Math.max(0, Number(v.reservedStock) || 0);
        if (numStock < reserved) {
          const msg = `Stock for size ${v.size} (${numStock}) cannot be less than reserved units (${reserved}).`;
          setInventoryError(msg);
          failValidation(e, msg, { scrollToId: 'product-inventory-section' });
          return;
        }
      }
    } else {
      const legacyStockNum = Number(formData.stock);
      const legacyReserved = Math.max(0, Number(formData.reservedStock) || 0);
      if (
        formData.stock === '' ||
        !Number.isFinite(legacyStockNum) ||
        !Number.isInteger(legacyStockNum) ||
        legacyStockNum < 0
      ) {
        const msg = 'Legacy stock quantity must be a non-negative whole number.';
        setInventoryError(msg);
        failValidation(e, msg, { scrollToId: 'product-inventory-section' });
        return;
      }
      if (legacyStockNum < legacyReserved) {
        const msg = `Stock (${legacyStockNum}) cannot be less than reserved units (${legacyReserved}).`;
        setInventoryError(msg);
        failValidation(e, msg, { scrollToId: 'product-inventory-section' });
        return;
      }
    }

    setInventoryError('');
    setFormValidationError('');
    onSubmit(e);
  };

  const activeBannerError = formValidationError || submitError || '';

  return (
    <div className="admin-modal-backdrop" onClick={onClose}>
      <div className="admin-modal admin-modal--lg product-modal" onClick={(e) => e.stopPropagation()}>
        <div className="admin-modal__header">
          <h3 className="admin-modal__title">
            {editingProduct ? 'EDIT PRODUCT' : 'CREATE NEW PRODUCT'}
          </h3>
          <button
            type="button"
            className="admin-modal__close"
            onClick={onClose}
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="product-modal__form-shell" noValidate>
          <div className="admin-modal__form" ref={formBodyRef}>
            {/* Main Info */}
            <div className="admin-form-grid">
              <div className="admin-form-group">
                <label className="admin-form-label" htmlFor="product-title-input">PRODUCT TITLE *</label>
                <input
                  id="product-title-input"
                  type="text"
                  className={`admin-form-input ${
                    invalidFieldKey === 'title' ? 'product-modal__field-error-highlight' : ''
                  }`}
                  value={formData.title ?? ''}
                  onChange={(e) => {
                    if (invalidFieldKey === 'title') {
                      setInvalidFieldKey('');
                      setFormValidationError('');
                    }
                    handleTitleChange(e);
                  }}
                  placeholder="e.g. VEXO BLUE BAGGY"
                  style={{ textTransform: 'uppercase' }}
                />
              </div>

              <div className="admin-form-group">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '4px',
                  }}
                >
                  <label className="admin-form-label" htmlFor="product-handle-input" style={{ marginBottom: 0 }}>
                    URL HANDLE / SLUG *
                  </label>
                  <button
                    type="button"
                    onClick={handleAutoGenerateSlug}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#0284c7',
                      fontSize: '11px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      padding: 0,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '3px',
                    }}
                    title="Auto-generate slug from current title"
                  >
                    ⚡ Dynamic Auto-Generate
                  </button>
                </div>
                <input
                  id="product-handle-input"
                  type="text"
                  className={`admin-form-input ${
                    invalidFieldKey === 'handle' ? 'product-modal__field-error-highlight' : ''
                  }`}
                  value={formData.handle || ''}
                  onChange={(e) => {
                    if (invalidFieldKey === 'handle') {
                      setInvalidFieldKey('');
                      setFormValidationError('');
                    }
                    handleSlugChange(e);
                  }}
                  placeholder="e.g. vexo-blue-baggy"
                />
              </div>
            </div>

          {/* Category & Subcategory */}
          <div className="admin-form-grid">
            <div className="admin-form-group">
              <label className="admin-form-label">MAIN CATEGORY *</label>
              <select
                className="admin-form-select"
                value={formData.category}
                onChange={(e) => {
                  const newCat = e.target.value;
                  const isObj = String(newCat).toUpperCase().includes('OBJECT');
                  const defaultSub = isObj ? 'BAGS' : 'BAGGY';
                  const nextSizesText = isObj
                    ? 'ONE SIZE'
                    : formData.availableSizes === 'ONE SIZE'
                    ? '28, 30, 32, 34, 36'
                    : formData.availableSizes || '28, 30, 32, 34, 36';
                  const nextSizesArr = parseCommaSeparatedSizes(nextSizesText);
                  setFormData((prev) => {
                    const nextVariants =
                      prev.inventoryMode === 'size'
                        ? reconcileSizeVariantsWithSizes(nextSizesArr, prev.sizeVariants).nextVariants
                        : prev.sizeVariants;
                    return {
                      ...prev,
                      category: newCat,
                      subCategory: defaultSub,
                      fit: defaultSub.toLowerCase(),
                      swipeCategory: defaultSub.toLowerCase(),
                      availableSizes: nextSizesText,
                      ...(prev.inventoryMode === 'size' ? { sizeVariants: nextVariants } : {}),
                      measurements: isObj ? null : prev.measurements,
                      sizeChartImage: isObj ? '' : prev.sizeChartImage,
                    };
                  });
                }}
              >
                <option value="VEYN-SELECTS">VEYN-SELECTS</option>
                <option value="VEYN-OBJECTS">VEYN-OBJECTS </option>
              </select>
            </div>

            <div className="admin-form-group">
              <label className="admin-form-label" htmlFor="product-subcategory-select">SUBCATEGORY / FIT *</label>
              <select
                id="product-subcategory-select"
                className={`admin-form-select ${
                  invalidFieldKey === 'subCategory' ? 'product-modal__field-error-highlight' : ''
                }`}
                value={(formData.subCategory || '').toUpperCase()}
                onChange={(e) => {
                  if (invalidFieldKey === 'subCategory') {
                    setInvalidFieldKey('');
                    setFormValidationError('');
                  }
                  handleSelectSubCategory(e.target.value);
                }}
              >
                <option value="">SELECT SUBCATEGORY / FIT</option>
                {formData.subCategory &&
                  !availableSubcategories.includes((formData.subCategory || '').toUpperCase()) && (
                    <option value={(formData.subCategory || '').toUpperCase()}>
                      {(formData.subCategory || '').toUpperCase()}
                    </option>
                  )}
                {availableSubcategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Pricing */}
          <div className="admin-form-grid">
            <div className="admin-form-group">
              <label className="admin-form-label" htmlFor="product-price-input">SALE PRICE (INR ₹) *</label>
              <input
                id="product-price-input"
                type="number"
                inputMode="decimal"
                className={`admin-form-input ${
                  invalidFieldKey === 'price' ? 'product-modal__field-error-highlight' : ''
                }`}
                value={formData.price ?? ''}
                onChange={(e) => {
                  if (invalidFieldKey === 'price') {
                    setInvalidFieldKey('');
                    setFormValidationError('');
                  }
                  setFormData((prev) => ({ ...prev, price: e.target.value }));
                }}
                placeholder="1499"
                min="0"
              />
            </div>

            <div className="admin-form-group">
              <label className="admin-form-label" htmlFor="product-compare-price-input">REGULAR / COMPARE PRICE (INR ₹)</label>
              <input
                id="product-compare-price-input"
                type="number"
                inputMode="decimal"
                className={`admin-form-input ${
                  invalidFieldKey === 'comparePrice' ? 'product-modal__field-error-highlight' : ''
                }`}
                value={formData.comparePrice ?? ''}
                onChange={(e) => {
                  if (invalidFieldKey === 'comparePrice') {
                    setInvalidFieldKey('');
                    setFormValidationError('');
                  }
                  setFormData((prev) => ({ ...prev, comparePrice: e.target.value }));
                }}
                placeholder="1799"
                min="0"
              />
            </div>
          </div>

          {/* Badge & Sizes */}
          <div className="admin-form-grid">
            <div className="admin-form-group">
              <label className="admin-form-label">BADGE (OPTIONAL)</label>
              <select
                className="admin-form-select"
                value={formData.badge ?? ''}
                onChange={(e) =>
                  setFormData((prev) => ({ ...prev, badge: e.target.value }))
                }
              >
                <option value="">None</option>
                <option value="NEW">NEW</option>
                <option value="SALE">SALE</option>
                <option value="BESTSELLER">BESTSELLER</option>
                <option value="HOT">HOT</option>
                <option value="RESTOCKED">RESTOCKED</option>
                <option value="OBJECT">OBJECT</option>
              </select>
              {String(formData.badge || '').toUpperCase() === 'NEW' && (() => {
                if (!editingProduct) {
                  return (
                    <span style={{ display: 'block', marginTop: '4px', fontSize: '11px', color: '#64748b' }}>
                      Automatically shows NEW for 7 days from publication, then becomes None.
                    </span>
                  );
                }
                if (editingProduct.publishStatus === 'draft') {
                  return (
                    <span style={{ display: 'block', marginTop: '4px', fontSize: '11px', color: '#64748b' }}>
                      Draft product — 7-day NEW window begins once published.
                    </span>
                  );
                }
                if (editingProduct.publishStatus === 'scheduled') {
                  return (
                    <span style={{ display: 'block', marginTop: '4px', fontSize: '11px', color: '#64748b' }}>
                      Scheduled — 7-day NEW window begins at scheduled publish time.
                    </span>
                  );
                }
                const remMs = getRemainingNewTagDuration(editingProduct);
                const eff = getEffectiveProductBadge(editingProduct);
                if (eff === 'NEW' && remMs > 0) {
                  const daysLeft = Math.floor(remMs / (24 * 60 * 60 * 1000));
                  const hrsLeft = Math.floor((remMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
                  return (
                    <span style={{ display: 'block', marginTop: '4px', fontSize: '11px', color: '#0369a1' }}>
                      Active NEW badge ({daysLeft}d {hrsLeft}h left — editing does not reset timer).
                    </span>
                  );
                }
                return (
                  <span style={{ display: 'block', marginTop: '4px', fontSize: '11px', color: '#64748b' }}>
                    7-day NEW window expired — currently displays None on storefront (editing preserves original publish date).
                  </span>
                );
              })()}
            </div>

            {!isObjectCategory && inventoryMode !== 'color_size' && (
              <div className="admin-form-group">
                <label className="admin-form-label" htmlFor="product-available-sizes-input">
                  AVAILABLE SIZES (COMMA SEPARATED)
                </label>
                <input
                  id="product-available-sizes-input"
                  type="text"
                  className="admin-form-input"
                  value={formData.availableSizes ?? ''}
                  onChange={handleAvailableSizesInputChange}
                  onBlur={handleAvailableSizesBlur}
                  placeholder="S, M, L, XL, XXL or 28, 30, 32, 34"
                />
              </div>
            )}
            {!isObjectCategory && inventoryMode === 'color_size' && (
              <div className="admin-form-group">
                <label className="admin-form-label">AVAILABLE SIZES (DERIVED PER COLOR)</label>
                <div className="admin-form-input" style={{ background: '#f8fafc', color: '#475569', display: 'flex', alignItems: 'center', fontSize: '12px' }}>
                  {formData.availableSizes || 'Configured individually per color below'}
                </div>
              </div>
            )}
          </div>

          {/* Dynamic Size Chart & Measurements (Only for VEYN-SELECTS / Apparel) */}
          {!isObjectCategory && (
            <div className="admin-sizechart-box">
            <div className="admin-sizechart-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <label className="admin-form-label" style={{ marginBottom: 0, fontWeight: 700 }}>
                  DYNAMIC SIZE CHART &amp; MEASUREMENTS
                </label>
                <span
                  style={{
                    fontSize: '10.5px',
                    fontWeight: 700,
                    padding: '2px 7px',
                    borderRadius: '4px',
                    background: formData.measurements ? '#fef3c7' : '#e0f2fe',
                    color: formData.measurements ? '#b45309' : '#0369a1',
                  }}
                >
                  {formData.measurements
                    ? 'CUSTOMIZED CHART'
                    : `⚡ AUTO-SYNCED (${activeSizes.length || 5} SIZES)`}
                </span>
              </div>

              {/* Unit Switcher & Actions */}
              <div className="admin-sizechart-header-actions">
                <div className="size-modal__unit-toggle" style={{ margin: 0 }}>
                  <button
                    type="button"
                    className={`size-modal__unit-btn ${sizeChartUnit === 'inches' ? 'size-modal__unit-btn--active' : ''}`}
                    onClick={() => setSizeChartUnit('inches')}
                    style={{ padding: '3px 8px', fontSize: '11px' }}
                  >
                    IN
                  </button>
                  <button
                    type="button"
                    className={`size-modal__unit-btn ${sizeChartUnit === 'cm' ? 'size-modal__unit-btn--active' : ''}`}
                    onClick={() => setSizeChartUnit('cm')}
                    style={{ padding: '3px 8px', fontSize: '11px' }}
                  >
                    CM
                  </button>
                </div>

                <button
                  type="button"
                  className="admin-btn admin-btn--xs admin-btn--outline"
                  onClick={() => setIsCustomizingSizeChart((prev) => !prev)}
                  style={{ fontSize: '11px', padding: '4px 8px' }}
                >
                  {isCustomizingSizeChart ? '✓ Done Customizing' : '✏️ Edit Measurements'}
                </button>
              </div>
            </div>

            {/* Quick Presets */}
            <div className="admin-sizechart-presets">
              <button
                type="button"
                className="admin-route-pill"
                onClick={() => handleAutoGenerateSizeChart('auto')}
                title="Auto-generate complete chart based on current available sizes"
              >
                ⚡ Sync with Sizes
              </button>
              <button
                type="button"
                className="admin-route-pill"
                onClick={() => handleAutoGenerateSizeChart('denim')}
                title="Fill with standard 28, 30, 32, 34, 36 denim chart"
              >
                👖 Standard Denim (28-36)
              </button>
              <button
                type="button"
                className="admin-route-pill"
                onClick={() => handleAutoGenerateSizeChart('tops')}
                title="Fill with standard S, M, L, XL, XXL tops chart"
              >
                👕 Tops / T-Shirts (S-XXL)
              </button>
              {formData.measurements && (
                <button
                  type="button"
                  className="admin-route-pill"
                  onClick={handleResetSizeChart}
                  style={{ color: '#ef4444', borderColor: '#fca5a5' }}
                  title="Reset to dynamic auto-generated sizing"
                >
                  ↺ Reset to Auto
                </button>
              )}
            </div>

            {/* Dynamic Table Preview / Editor */}
            <div className="admin-sizechart-table-wrap">
              <table className="admin-sizechart-table">
                <thead>
                  {isTop ? (
                    <tr>
                      <th className="admin-sizechart-th-size">SIZE</th>
                      <th>CHEST ({sizeChartUnit})</th>
                      <th>LENGTH ({sizeChartUnit})</th>
                      <th>SHOULDER ({sizeChartUnit})</th>
                      <th>SLEEVE ({sizeChartUnit})</th>
                      {isCustomizingSizeChart && <th className="admin-sizechart-th-action">ACTION</th>}
                    </tr>
                  ) : (
                    <tr>
                      <th className="admin-sizechart-th-size">SIZE</th>
                      <th>WAIST ({sizeChartUnit})</th>
                      <th>RISE ({sizeChartUnit})</th>
                      <th>THIGHS ({sizeChartUnit})</th>
                      <th>LENGTH ({sizeChartUnit})</th>
                      <th>LEG OPENING ({sizeChartUnit})</th>
                      {isCustomizingSizeChart && <th className="admin-sizechart-th-action">ACTION</th>}
                    </tr>
                  )}
                </thead>
                <tbody>
                  {activeMeasurements.map((row, idx) => (
                    <tr key={`${row.size}-${idx}`}>
                      <td style={{ fontWeight: 700 }}>
                        {isCustomizingSizeChart ? (
                          <input
                            type="text"
                            className="admin-sizechart-input"
                            value={row.size}
                            onChange={(e) => handleUpdateMeasurementCell(idx, 'size', e.target.value)}
                          />
                        ) : (
                          row.size
                        )}
                      </td>
                      {isTop ? (
                        <>
                          <td>
                            {isCustomizingSizeChart ? (
                              <input
                                type="text"
                                className="admin-sizechart-input"
                                value={row.chest || ''}
                                onChange={(e) => handleUpdateMeasurementCell(idx, 'chest', e.target.value)}
                              />
                            ) : (
                              row.chest
                            )}
                          </td>
                          <td>
                            {isCustomizingSizeChart ? (
                              <input
                                type="text"
                                className="admin-sizechart-input"
                                value={row.length || ''}
                                onChange={(e) => handleUpdateMeasurementCell(idx, 'length', e.target.value)}
                              />
                            ) : (
                              row.length
                            )}
                          </td>
                          <td>
                            {isCustomizingSizeChart ? (
                              <input
                                type="text"
                                className="admin-sizechart-input"
                                value={row.shoulder || ''}
                                onChange={(e) => handleUpdateMeasurementCell(idx, 'shoulder', e.target.value)}
                              />
                            ) : (
                              row.shoulder
                            )}
                          </td>
                          <td>
                            {isCustomizingSizeChart ? (
                              <input
                                type="text"
                                className="admin-sizechart-input"
                                value={row.sleeve || ''}
                                onChange={(e) => handleUpdateMeasurementCell(idx, 'sleeve', e.target.value)}
                              />
                            ) : (
                              row.sleeve
                            )}
                          </td>
                        </>
                      ) : (
                        <>
                          <td>
                            {isCustomizingSizeChart ? (
                              <input
                                type="text"
                                className="admin-sizechart-input"
                                value={row.waist || ''}
                                onChange={(e) => handleUpdateMeasurementCell(idx, 'waist', e.target.value)}
                              />
                            ) : (
                              row.waist
                            )}
                          </td>
                          <td>
                            {isCustomizingSizeChart ? (
                              <input
                                type="text"
                                className="admin-sizechart-input"
                                value={row.rise || ''}
                                onChange={(e) => handleUpdateMeasurementCell(idx, 'rise', e.target.value)}
                              />
                            ) : (
                              row.rise
                            )}
                          </td>
                          <td>
                            {isCustomizingSizeChart ? (
                              <input
                                type="text"
                                className="admin-sizechart-input"
                                value={row.thighs || ''}
                                onChange={(e) => handleUpdateMeasurementCell(idx, 'thighs', e.target.value)}
                              />
                            ) : (
                              row.thighs
                            )}
                          </td>
                          <td>
                            {isCustomizingSizeChart ? (
                              <input
                                type="text"
                                className="admin-sizechart-input"
                                value={row.length || ''}
                                onChange={(e) => handleUpdateMeasurementCell(idx, 'length', e.target.value)}
                              />
                            ) : (
                              row.length
                            )}
                          </td>
                          <td>
                            {isCustomizingSizeChart ? (
                              <input
                                type="text"
                                className="admin-sizechart-input"
                                value={row.legOpening || ''}
                                onChange={(e) => handleUpdateMeasurementCell(idx, 'legOpening', e.target.value)}
                              />
                            ) : (
                              row.legOpening
                            )}
                          </td>
                        </>
                      )}
                      {isCustomizingSizeChart && (
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            onClick={() => handleRemoveSizeRow(idx)}
                            style={{
                              background: 'none',
                              border: 'none',
                              color: '#ef4444',
                              cursor: 'pointer',
                              fontWeight: 'bold',
                              fontSize: '14px',
                            }}
                            title="Delete row"
                          >
                            ✕
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {isCustomizingSizeChart && (
              <div>
                <button
                  type="button"
                  className="admin-btn admin-btn--xs admin-btn--outline"
                  onClick={handleAddSizeRow}
                  style={{ fontSize: '11px' }}
                >
                  + Add Custom Size Row
                </button>
              </div>
            )}

            {/* Optional Custom Size Chart Image */}
            <div style={{ marginTop: '4px' }}>
              <label className="admin-form-label" style={{ fontSize: '11px', color: '#64748b' }}>
                CUSTOM SIZE CHART IMAGE (OPTIONAL DIAGRAM OR INFOGRAPHIC)
              </label>
              <input
                type="text"
                className="admin-form-input"
                value={formData.sizeChartImage || ''}
                onChange={(e) => setFormData((prev) => ({ ...prev, sizeChartImage: e.target.value }))}
                placeholder="e.g. /images/size-guides/denim-fit-chart.jpg or paste image URL"
                style={{ fontSize: '12px' }}
              />
            </div>
          </div>
          )}

          {/* Single-Color Media Uploader (hidden when Product Colors manages images directly per color) */}
          {inventoryMode !== 'color_size' && (
            <>
              <div className="product-modal__color-switch-tip">
                <span>Selling this product in multiple colors with different photos?</span>
                <button
                  type="button"
                  className="product-modal__legacy-upgrade-btn"
                  onClick={handleRequestEnableColorVariants}
                >
                  + Manage Product Colors
                </button>
              </div>
              <UnifiedProductMediaUploader
                formData={formData}
                setFormData={setFormData}
                onUploadStateChange={handleUploadStateChange}
                onTrackSessionUpload={onTrackSessionUpload}
                onRemoveSessionUpload={onRemoveSessionUpload}
                submitError={mediaSubmitError}
                onClearSubmitError={handleClearMediaError}
              />
            </>
          )}

          {/* Description */}
          <div className="admin-form-group">
            <label className="admin-form-label">EDITORIAL DESCRIPTION</label>
            <textarea
              className="admin-form-textarea"
              value={formData.description ?? ''}
              onChange={(e) =>
                setFormData((prev) => ({ ...prev, description: e.target.value }))
              }
              placeholder="Crafted from 100% heavy raw twill denim. Relaxed ergonomic drape..."
              rows={3}
            />
          </div>

          {/* Checkbox Toggles & Stock Inventory */}
          <div className="product-modal__checkboxes">
            <label className="admin-checkbox-label">
              <input
                type="checkbox"
                checked={Boolean(formData.featured)}
                onChange={(e) =>
                  setFormData((prev) => ({ ...prev, featured: e.target.checked }))
                }
              />
              <span>Highlight as Featured Product</span>
            </label>

            {/* Dedicated Variant / Size-Wise / Legacy Inventory Box */}
            <div className="product-modal__inventory-box" id="product-inventory-section">
              <div className="product-modal__inventory-header">
                <div className="product-modal__inventory-title-group">
                  <label className="admin-form-label product-modal__inventory-heading">
                    {inventoryMode === 'color_size'
                      ? 'PRODUCT COLORS & IMAGES *'
                      : inventoryMode === 'size'
                      ? 'SIZE & STOCK INVENTORY *'
                      : 'INVENTORY STOCK *'}
                  </label>
                  <span
                    className={`product-modal__inventory-mode-badge ${
                      inventoryMode === 'color_size'
                        ? 'product-modal__inventory-mode-badge--color'
                        : inventoryMode === 'size'
                        ? 'product-modal__inventory-mode-badge--size'
                        : 'product-modal__inventory-mode-badge--legacy'
                    }`}
                  >
                    {inventoryMode === 'color_size'
                      ? 'COLORS • IMAGES • SIZES'
                      : inventoryMode === 'size'
                      ? 'SINGLE COLOR • PER SIZE'
                      : 'SIMPLE STOCK'}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  {inventoryMode === 'color_size' ? (
                    <button
                      type="button"
                      className="product-modal__inventory-preset-btn"
                      onClick={handleDisableColorVariants}
                      disabled={inventoryTotals.reserved > 0}
                      title={
                        inventoryTotals.reserved > 0
                          ? 'Cannot switch to single color while orders hold active reservations'
                          : 'Switch back to a single product without multiple colors'
                      }
                    >
                      Use Single Color
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="product-modal__legacy-upgrade-btn"
                      onClick={handleRequestEnableColorVariants}
                    >
                      + Add Product Colors
                    </button>
                  )}

                  <span
                    className={`product-modal__inventory-status-pill ${
                      inventoryTotals.available > 0
                        ? 'product-modal__inventory-status-pill--ok'
                        : 'product-modal__inventory-status-pill--out'
                    }`}
                  >
                    {inventoryTotals.available > 0
                      ? `✓ AVAIL ${inventoryTotals.available} / ${inventoryTotals.physical} UNITS`
                      : `✕ SOLD OUT (${inventoryTotals.physical} PHYSICAL${
                          inventoryTotals.reserved > 0
                            ? `, ${inventoryTotals.reserved} RESERVED`
                            : ''
                        })`}
                  </span>
                </div>
              </div>

              {/* Explicit Conversion Summary Prompt (prevents silent stock loss or ambiguous split) */}
              {pendingColorConversion && (
                <div className="product-modal__removal-confirm" role="alertdialog" aria-label="Confirm color variant conversion">
                  <div className="product-modal__removal-confirm-text">
                    <strong>Convert existing product to Color Variants</strong>
                    <span>
                      Current stock: {pendingColorConversion.physicalStock} physical unit(s),{' '}
                      {pendingColorConversion.reservedStock} reserved. Existing stock will not be
                      auto-split across colors — you will explicitly set quantities per color and size.
                    </span>
                  </div>
                  <div className="product-modal__removal-confirm-actions">
                    <button
                      type="button"
                      className="product-modal__removal-btn product-modal__removal-btn--cancel"
                      onClick={() => setPendingColorConversion(null)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="product-modal__removal-btn product-modal__removal-btn--danger"
                      onClick={() => activateColorVariantsMode({ confirmed: true })}
                    >
                      Confirm &amp; Configure Colors
                    </button>
                  </div>
                </div>
              )}

              {inventoryMode === 'color_size' ? (
                <ColorVariantInventoryEditor
                  formData={formData}
                  setFormData={setFormData}
                  isObjectCategory={isObjectCategory}
                  onInventoryError={setInventoryError}
                  onUploadStateChange={handleUploadStateChange}
                  onTrackSessionUpload={onTrackSessionUpload}
                  onRemoveSessionUpload={onRemoveSessionUpload}
                />
              ) : inventoryMode === 'size' ? (
                <>
                  {/* Quick Stock Fill & Custom Size Controls */}
                  <div className="product-modal__inventory-toolbar">
                    <div className="product-modal__inventory-presets">
                      <span className="product-modal__inventory-presets-label">Quick fill all:</span>
                      {[0, 10, 25, 50].map((qty) => (
                        <button
                          key={qty}
                          type="button"
                          className="product-modal__inventory-preset-btn"
                          onClick={() => handleFillAllVariantStock(qty)}
                        >
                          {qty === 0 ? 'All 0' : `${qty}`}
                        </button>
                      ))}
                    </div>

                    {!isObjectCategory && (
                      <div className="product-modal__inventory-add-size">
                        <input
                          type="text"
                          className="admin-form-input product-modal__inventory-add-input"
                          value={customSizeDraft}
                          onChange={(e) => setCustomSizeDraft(e.target.value.toUpperCase())}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddCustomSizeVariant();
                            }
                          }}
                          placeholder="Add size (e.g. XXL)"
                        />
                        <button
                          type="button"
                          className="product-modal__inventory-add-btn"
                          onClick={handleAddCustomSizeVariant}
                        >
                          + Add Size
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Pending Size Removal Confirmation Prompt */}
                  {pendingRemovalConfirm && (
                    <div
                      className="product-modal__removal-confirm"
                      role="alertdialog"
                      aria-label="Confirm size removal"
                    >
                      <div className="product-modal__removal-confirm-text">
                        <strong>Confirm size removal</strong>
                        <span>
                          Removing:{' '}
                          {pendingRemovalConfirm.removedWithInventory
                            .map(
                              (r) =>
                                `${r.size} (${r.stock} stock${
                                  r.reservedStock > 0 ? `, ${r.reservedStock} reserved` : ''
                                })`
                            )
                            .join(', ')}
                        </span>
                      </div>
                      <div className="product-modal__removal-confirm-actions">
                        <button
                          type="button"
                          className="product-modal__removal-btn product-modal__removal-btn--cancel"
                          onClick={handleCancelPendingSizeRemoval}
                        >
                          Keep Size(s)
                        </button>
                        {pendingRemovalConfirm.removedWithInventory.every(
                          (r) => r.reservedStock === 0
                        ) && (
                          <button
                            type="button"
                            className="product-modal__removal-btn product-modal__removal-btn--danger"
                            onClick={handleConfirmPendingSizeRemoval}
                          >
                            Confirm Remove
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Per-Size Stock Rows Table */}
                  <div className="product-modal__variants-table-wrap">
                    <table className="product-modal__variants-table">
                      <thead>
                        <tr>
                          <th>SIZE</th>
                          <th>PHYSICAL STOCK</th>
                          <th>RESERVED</th>
                          <th>AVAILABLE</th>
                          <th>SKU (OPT)</th>
                          <th>STATUS</th>
                          <th style={{ textAlign: 'right' }}>ACTION</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sizeVariants.map((variant) => {
                          const numericStock =
                            variant.stock === ''
                              ? 0
                              : Math.max(0, Math.floor(Number(variant.stock) || 0));
                          const reserved = Math.max(
                            0,
                            Math.floor(Number(variant.reservedStock) || 0)
                          );
                          const available = Math.max(0, numericStock - reserved);
                          const isOut = available <= 0;

                          return (
                            <tr
                              key={variant.size}
                              className={isOut ? 'product-modal__variant-row--out' : ''}
                              data-size-row={variant.size}
                            >
                              <td className="product-modal__cell--size" data-label="Size">
                                <span className="product-modal__variant-size-pill">
                                  {variant.size}
                                </span>
                              </td>
                              <td className="product-modal__cell--stock" data-label="Physical Stock">
                                <div className="product-modal__variant-qty-control">
                                  <button
                                    type="button"
                                    className="product-modal__variant-step-btn"
                                    aria-label={`Decrease stock for ${variant.size}`}
                                    onClick={() => handleStepVariantStock(variant.size, -1)}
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
                                    aria-label={`Stock quantity for size ${variant.size}`}
                                    value={variant.stock === '' ? '' : variant.stock}
                                    onChange={(e) =>
                                      handleVariantStockChange(variant.size, e.target.value)
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === '.' || e.key === '-' || e.key === 'e') {
                                        e.preventDefault();
                                        setInventoryError(
                                          `Stock for size ${variant.size} must be a non-negative whole number.`
                                        );
                                      }
                                    }}
                                  />
                                  <button
                                    type="button"
                                    className="product-modal__variant-step-btn"
                                    aria-label={`Increase stock for ${variant.size}`}
                                    onClick={() => handleStepVariantStock(variant.size, 1)}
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
                              <td className="product-modal__cell--sku" data-label="SKU">
                                <input
                                  type="text"
                                  className="admin-form-input product-modal__variant-sku-input"
                                  placeholder="Optional SKU"
                                  value={variant.sku || ''}
                                  onChange={(e) =>
                                    handleVariantSkuChange(variant.size, e.target.value)
                                  }
                                />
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
                                      handleVariantStockChange(variant.size, String(reserved))
                                    }
                                    disabled={numericStock === reserved}
                                    title={
                                      reserved > 0
                                        ? `Cannot go below ${reserved} reserved units`
                                        : 'Set stock to 0 (Sold Out)'
                                    }
                                  >
                                    Zero
                                  </button>
                                  {!isObjectCategory && sizeVariants.length > 1 && (
                                    <button
                                      type="button"
                                      className="product-modal__variant-action-btn product-modal__variant-action-btn--remove"
                                      onClick={() => handleRemoveSizeVariantRow(variant.size)}
                                      disabled={reserved > 0}
                                      title={
                                        reserved > 0
                                          ? 'Reserved size cannot be removed'
                                          : `Remove size ${variant.size}`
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

                  {/* Inventory Totals Summary Strip */}
                  <div className="product-modal__inventory-summary-strip">
                    <span>
                      <strong>Total Physical:</strong> {inventoryTotals.physical}
                    </span>
                    <span>
                      <strong>Total Reserved:</strong> {inventoryTotals.reserved}
                    </span>
                    <span>
                      <strong>Total Available:</strong> {inventoryTotals.available}
                    </span>
                    <span>
                      <strong>Sizes In Stock:</strong> {inventoryTotals.inStockCount}/
                      {sizeVariants.length}
                    </span>
                  </div>
                </>
              ) : (
                /* Legacy Global Inventory Editor (Existing Products Not Yet Converted) */
                <div className="product-modal__legacy-inventory-wrap">
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <input
                      type="number"
                      inputMode="numeric"
                      className="admin-form-input"
                      min={inventoryTotals.reserved}
                      step="1"
                      value={
                        formData.stock !== undefined
                          ? formData.stock
                          : formData.inStock !== false
                          ? 50
                          : 0
                      }
                      onChange={(e) => {
                        setInventoryError('');
                        const rawVal = e.target.value;
                        const val =
                          rawVal === '' ? '' : Math.max(0, parseInt(rawVal, 10) || 0);
                        setFormData((prev) => ({
                          ...prev,
                          stock: val,
                          inStock: val === '' || Number(val) > Number(prev.reservedStock || 0),
                        }));
                      }}
                      placeholder="e.g. 50"
                      style={{
                        height: '38px',
                        fontWeight: 600,
                        fontSize: '13px',
                        flex: '1 1 120px',
                        minWidth: 0,
                      }}
                    />

                    <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                      {[0, 10, 50, 100].map((val) => {
                        const currentStock = Number(
                          formData.stock !== undefined
                            ? formData.stock
                            : formData.inStock !== false
                            ? 50
                            : 0
                        );
                        const isSelected = currentStock === val;
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() =>
                              setFormData((prev) => ({
                                ...prev,
                                stock: Math.max(Number(prev.reservedStock || 0), val),
                                inStock: val > Number(prev.reservedStock || 0),
                              }))
                            }
                            className={`product-modal__inventory-preset-btn ${
                              isSelected ? 'product-modal__inventory-preset-btn--active' : ''
                            }`}
                          >
                            {val === 0 ? 'Out of Stock' : val}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="product-modal__legacy-upgrade-banner">
                    <div className="product-modal__legacy-upgrade-text">
                      <strong>Legacy global stock active ({inventoryTotals.physical} units)</strong>
                      <span>
                        Legacy stock applies globally until you configure exact per-size quantities.
                        Converting does not auto-split legacy stock.
                      </span>
                    </div>
                    <button
                      type="button"
                      className="product-modal__legacy-upgrade-btn"
                      onClick={handleEnableSizeWiseInventory}
                    >
                      Configure Size-Wise Inventory
                    </button>
                  </div>
                </div>
              )}

              {inventoryError && (
                <div className="product-modal__inventory-error" role="alert">
                  {inventoryError}
                </div>
              )}
            </div>
          </div>

          {/* SHADES CATEGORY ONLY: OPTIONAL ACCESSORIES */}
          {isShadesCategory && (
            <div className="product-modal__accessories-box" id="product-optional-accessories-section">
              <div className="product-modal__accessories-header">
                <div className="product-modal__accessories-title-group">
                  <label className="admin-form-label" style={{ marginBottom: 0 }}>
                    OPTIONAL ACCESSORIES
                  </label>
                  <span className="product-modal__accessories-badge">SHADES ONLY</span>
                </div>
                <span className="product-modal__accessories-status">
                  {SHADES_ACCESSORY_CATALOG.filter((c) => normalizedAccessories[c.key]?.enabled).length > 0
                    ? `${SHADES_ACCESSORY_CATALOG.filter((c) => normalizedAccessories[c.key]?.enabled).length} enabled`
                    : 'All disabled (default)'}
                </span>
              </div>

              <p className="product-modal__accessories-hint">
                Configure optional paid add-ons for sunglasses. Customers are never forced to choose an accessory; enabled options appear under &ldquo;COMPLETE YOUR LOOK&rdquo; on the product page.
              </p>

              <div className="product-modal__accessories-grid">
                {SHADES_ACCESSORY_CATALOG.map((acc) => {
                  const rawEntry = formData?.optionalAccessories?.[acc.key];
                  const isEnabled = Boolean(normalizedAccessories[acc.key]?.enabled);
                  const displayPrice =
                    rawEntry && rawEntry.price === ''
                      ? ''
                      : normalizedAccessories[acc.key]?.price ?? acc.defaultPrice;

                  return (
                    <div
                      key={acc.key}
                      className={`product-modal__accessory-card ${
                        isEnabled ? 'product-modal__accessory-card--enabled' : ''
                      }`}
                      data-accessory-card={acc.key}
                    >
                      <label className="product-modal__accessory-toggle-row">
                        <input
                          type="checkbox"
                          checked={isEnabled}
                          onChange={() => handleToggleOptionalAccessory(acc.key)}
                          data-accessory-toggle={acc.key}
                        />
                        <div className="product-modal__accessory-toggle-text">
                          <strong>{acc.label}</strong>
                          <span>
                            {isEnabled
                              ? `Visible to customers (+₹${Number(displayPrice || 0).toLocaleString('en-IN')})`
                              : `Disabled (Default price ₹${acc.defaultPrice})`}
                          </span>
                        </div>
                      </label>

                      <div className="product-modal__accessory-price-row">
                        <label
                          htmlFor={`accessory-price-${acc.key}`}
                          className="product-modal__accessory-price-label"
                        >
                          Additional Price (₹)
                        </label>
                        <div className="product-modal__accessory-price-input-wrap">
                          <span className="product-modal__accessory-currency">₹</span>
                          <input
                            id={`accessory-price-${acc.key}`}
                            type="number"
                            inputMode="numeric"
                            min="0"
                            step="1"
                            className="admin-form-input product-modal__accessory-price-input"
                            value={displayPrice}
                            onChange={(e) => handleAccessoryPriceChange(acc.key, e.target.value)}
                            onBlur={() => handleAccessoryPriceBlur(acc.key)}
                            placeholder={String(acc.defaultPrice)}
                            data-accessory-price={acc.key}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* PRODUCT SCHEDULING (OPTIONAL) */}
          <div className="product-modal__scheduling-box" id="product-scheduling-section">
            <div className="product-modal__schedule-header">
              <label className="admin-form-label" style={{ marginBottom: 0 }}>
                PRODUCT SCHEDULING (OPTIONAL)
              </label>
              <span className="product-modal__schedule-badge">
                TIMEZONE: IST (ASIA/KOLKATA)
              </span>
            </div>

            <div className="product-modal__schedule-options" role="radiogroup" aria-label="Publishing option">
              <button
                type="button"
                role="radio"
                aria-checked={publishStatus === 'published'}
                className={`product-modal__schedule-btn ${
                  publishStatus === 'published' ? 'product-modal__schedule-btn--active' : ''
                }`}
                onClick={() => handlePublishStatusSelect('published')}
                data-schedule-option="published"
              >
                Publish Immediately (Default)
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={publishStatus === 'scheduled'}
                className={`product-modal__schedule-btn ${
                  publishStatus === 'scheduled' ? 'product-modal__schedule-btn--active' : ''
                }`}
                onClick={() => handlePublishStatusSelect('scheduled')}
                data-schedule-option="scheduled"
              >
                Schedule for Later
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={publishStatus === 'draft'}
                className={`product-modal__schedule-btn ${
                  publishStatus === 'draft' ? 'product-modal__schedule-btn--active' : ''
                }`}
                onClick={() => handlePublishStatusSelect('draft')}
                data-schedule-option="draft"
              >
                Save as Draft (Unpublished)
              </button>
            </div>

            {publishStatus === 'published' && (
              <p className="product-modal__schedule-hint">
                Product will be published and visible on the public storefront right away after saving.
              </p>
            )}

            {publishStatus === 'draft' && (
              <p className="product-modal__schedule-hint" data-testid="product-draft-hint">
                The product will be saved as an unpublished draft. It will remain available in your Admin Dashboard and will not appear on the public storefront until published.
              </p>
            )}

            {publishStatus === 'scheduled' && (
              <>
                <div className="product-modal__schedule-grid">
                  <div className="admin-form-group" style={{ marginBottom: 0 }}>
                    <label
                      htmlFor="product-schedule-date"
                      className="admin-form-label"
                    >
                      SCHEDULED PUBLISH DATE (IST) *
                    </label>
                    <input
                      id="product-schedule-date"
                      type="date"
                      className="admin-form-input"
                      min={minIstDate}
                      value={formData.scheduledDate || ''}
                      onChange={(e) => {
                        setScheduleError('');
                        setFormData((prev) => ({
                          ...prev,
                          scheduledDate: e.target.value,
                        }));
                      }}
                    />
                  </div>

                  <div className="admin-form-group" style={{ marginBottom: 0 }}>
                    <label
                      htmlFor="product-schedule-time"
                      className="admin-form-label"
                    >
                      SCHEDULED PUBLISH TIME (IST) *
                    </label>
                    <input
                      id="product-schedule-time"
                      type="time"
                      className="admin-form-input"
                      value={formData.scheduledTime || ''}
                      onChange={(e) => {
                        setScheduleError('');
                        const normalizedTime = String(e.target.value || '').slice(0, 5);
                        setFormData((prev) => ({
                          ...prev,
                          scheduledTime: normalizedTime,
                        }));
                      }}
                    />
                  </div>
                </div>

                {scheduledUtcPreview && !scheduleError && isFutureIstDateTime(formData.scheduledDate, formData.scheduledTime) && (
                  <div className="product-modal__schedule-preview" id="product-schedule-preview">
                    Scheduled to auto-publish on: {formatIstDisplay(scheduledUtcPreview)}
                  </div>
                )}

                {scheduleError && (
                  <div className="product-modal__schedule-error" role="alert" id="product-schedule-error">
                    {scheduleError}
                  </div>
                )}

                <p className="product-modal__schedule-hint">
                  Product remains hidden from all public storefront sections, search, categories, Swipe Area, and Launch Sale until this exact IST time arrives, then publishes automatically without requiring you to stay signed in.
                </p>
              </>
            )}
          </div>
          </div>

          {activeBannerError && (
            <div className="product-modal__submit-error-bar" role="alert" id="product-modal-submit-error">
              ⚠️ {activeBannerError}
            </div>
          )}

          <div className="admin-modal__footer product-modal__footer">
            <button
              type="button"
              className="admin-btn admin-btn--outline"
              onClick={onClose}
              disabled={isSaving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="admin-btn admin-btn--black"
              disabled={isSaving || isMediaUploading}
              data-testid="product-modal-submit-btn"
            >
              {isSaving
                ? 'Saving...'
                : isMediaUploading
                ? 'Uploading Media...'
                : publishStatus === 'draft'
                ? 'Save Draft'
                : publishStatus === 'scheduled'
                ? editingProduct
                  ? 'Save Schedule'
                  : 'Schedule Product'
                : editingProduct
                ? 'Save Changes'
                : 'Save Product'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
