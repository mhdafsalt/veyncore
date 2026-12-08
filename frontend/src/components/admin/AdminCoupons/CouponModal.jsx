'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { computeInventorySummary } from '@/lib/inventoryUtils';
import {
  PROMOTIONAL_TEMPLATES,
  FONT_STYLE_OPTIONS,
  LAYOUT_STYLE_OPTIONS,
  getTemplateById,
  buildOfferDisplayProps,
  normalizeHex,
} from '@/lib/couponTemplates';
import { uploadMediaFilesBatch } from '@/lib/mediaUploadUtils';
import PromotionalOfferCard from '@/components/FloatingOffer/PromotionalOfferCard';

export const CUSTOM_OFFER_TEMPLATES = PROMOTIONAL_TEMPLATES.filter((t) => t.id !== 'custom').map((t) => ({
  id: t.id,
  label: t.name,
  title: t.defaultTitle,
  description: t.defaultDescription,
}));

const toDateTimeLocalString = (dateInput) => {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const toSlug = (str = '') =>
  String(str || '')
    .replace(/⚡|⚡️/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const extractSlugFromSub = (sub) => {
  if (!sub) return '';
  if (sub.slug) {
    const s = toSlug(sub.slug);
    if (s) return s;
  }
  if (sub.href && typeof sub.href === 'string') {
    const m = sub.href.match(/[?&]category=([^&#]+)/i);
    if (m && m[1]) {
      try {
        const d = toSlug(decodeURIComponent(m[1]));
        if (d && d !== 'all') return d;
      } catch (e) {}
    }
  }
  if (sub.label) {
    const labelSlug = toSlug(sub.label);
    if (labelSlug) return labelSlug;
  }
  if (sub.id) {
    const idS = toSlug(sub.id);
    if (idS) return idS;
  }
  return '';
};

const EXCLUDED_NAV_CATS = new Set(['home', 'alldrops', 'allobjects', 'launchsale', 'flashsale', 'newdrops']);

export default function CouponModal({
  isOpen,
  onClose,
  isEdit = false,
  couponData = null,
  activeFloatingCoupon = null,
  subcategories = [],
  products = [],
  onSubmit,
  isSaving = false,
}) {
  const [code, setCode] = useState('');
  const [couponType, setCouponType] = useState('category');
  const [discountType, setDiscountType] = useState('percentage');
  const [discountValue, setDiscountValue] = useState('10');

  // Category-Based state
  const [targetMainCategory, setTargetMainCategory] = useState('VEYN-SELECTS');
  const [selectedCategoryKey, setSelectedCategoryKey] = useState('');

  // Product-Based state
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [productSearch, setProductSearch] = useState('');
  const [isProductDropdownOpen, setIsProductDropdownOpen] = useState(false);

  // Custom / Occasion-Based & Visual Design Studio state
  const [customOfferTemplate, setCustomOfferTemplate] = useState('onam');
  const [customOfferTitle, setCustomOfferTitle] = useState('ONAM SPECIAL OFFER');
  const [customOfferDescription, setCustomOfferDescription] = useState(
    'Celebrate the spirit of Onam with exclusive offers from VEYNCORE.'
  );
  const [designBgColor, setDesignBgColor] = useState('');
  const [designAccentColor, setDesignAccentColor] = useState('');
  const [designTextColor, setDesignTextColor] = useState('');
  const [designFontStyle, setDesignFontStyle] = useState('');
  const [designLayoutStyle, setDesignLayoutStyle] = useState('');
  const [designPromoImage, setDesignPromoImage] = useState('');
  const [showDesignCustomizer, setShowDesignCustomizer] = useState(false);
  const [isUploadingPromoImg, setIsUploadingPromoImg] = useState(false);
  const [promoUploadStatus, setPromoUploadStatus] = useState('');
  const [promoUploadError, setPromoUploadError] = useState('');
  const [previewViewport, setPreviewViewport] = useState('desktop');
  const promoFileInputRef = useRef(null);
  const lastInitKeyRef = useRef('');

  // Common & Cart Value fields
  const [minOrderValue, setMinOrderValue] = useState('');
  const [maxDiscountAmount, setMaxDiscountAmount] = useState('');
  const [startDate, setStartDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [status, setStatus] = useState('active');
  const [showAsFloatingOffer, setShowAsFloatingOffer] = useState(false);
  const [validationError, setValidationError] = useState('');

  // Dynamic live categories grouped with mainCategory independence
  const dynamicCategories = useMemo(() => {
    const list = [];
    const seen = new Set();

    (subcategories || []).forEach((sub) => {
      const cleanLabel = String(sub.label || '').replace(/⚡|⚡️/g, '').trim();
      const slug = extractSlugFromSub(sub);
      if (!slug || EXCLUDED_NAV_CATS.has(slug)) return;
      if (sub.active === false) return;

      const mainCat = String(sub.mainCategory || 'VEYN-SELECTS').toUpperCase().includes('OBJECT')
        ? 'VEYN-OBJECTS'
        : 'VEYN-SELECTS';
      const stableId = String(sub._id || sub.id || `${mainCat.toLowerCase()}-${slug}`);
      const uniqueKey = `${mainCat}::${stableId}`;

      if (!seen.has(uniqueKey)) {
        seen.add(uniqueKey);
        list.push({
          key: uniqueKey,
          id: stableId,
          slug,
          label: cleanLabel || slug.toUpperCase(),
          mainCategory: mainCat,
        });
      }
    });

    // Also include any product subCategory not yet represented in Subcategories collection
    (products || []).forEach((p) => {
      if (p.isDeleted === true || p.isActive === false) return;
      const mainCat =
        p.isObject || String(p.category || '').toUpperCase().includes('OBJECT')
          ? 'VEYN-OBJECTS'
          : 'VEYN-SELECTS';
      const rawSub = String(p.subCategory || '').trim();
      const slug = toSlug(rawSub);
      if (!slug || EXCLUDED_NAV_CATS.has(slug)) return;
      const alreadyHasSlug = list.some((c) => c.mainCategory === mainCat && c.slug === slug);
      if (!alreadyHasSlug) {
        const key = `${mainCat}::prod-${slug}`;
        if (!seen.has(key)) {
          seen.add(key);
          list.push({
            key,
            id: slug,
            slug,
            label: rawSub.toUpperCase(),
            mainCategory: mainCat,
          });
        }
      }
    });

    return list;
  }, [subcategories, products]);

  const categoriesForSelectedMain = useMemo(() => {
    return dynamicCategories.filter((c) => c.mainCategory === targetMainCategory);
  }, [dynamicCategories, targetMainCategory]);

  // Live non-deleted products for searchable Product selector
  const liveProducts = useMemo(() => {
    return (products || []).filter((p) => p && p.isDeleted !== true && p.isActive !== false);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.toLowerCase().trim();
    if (!q) return liveProducts;
    return liveProducts.filter((p) => {
      const t = (p.title || '').toLowerCase();
      const h = (p.handle || '').toLowerCase();
      const sc = (p.subCategory || p.category || '').toLowerCase();
      return t.includes(q) || h.includes(q) || sc.includes(q);
    });
  }, [liveProducts, productSearch]);

  // Initialize form state ONLY when modal opens or editing target changes (never wipe active typing)
  useEffect(() => {
    if (!isOpen) {
      lastInitKeyRef.current = '';
      return;
    }

    const initKey = isEdit && couponData?._id ? `edit:${couponData._id}` : 'add';
    if (lastInitKeyRef.current === initKey) {
      return;
    }
    lastInitKeyRef.current = initKey;

    setValidationError('');
    setIsProductDropdownOpen(false);

    if (isEdit && couponData) {
      const cType = ['category', 'product', 'cart_value', 'custom'].includes(couponData.couponType)
        ? couponData.couponType
        : 'cart_value';

      setCode(couponData.code || '');
      setCouponType(cType);
      setDiscountType(couponData.discountType || 'percentage');
      setDiscountValue(
        couponData.discountValue !== undefined && couponData.discountValue !== null
          ? String(couponData.discountValue)
          : ''
      );

      if (cType === 'category') {
        const main = couponData.targetMainCategory || 'VEYN-SELECTS';
        setTargetMainCategory(main);
        const matchedCat =
          dynamicCategories.find(
            (c) =>
              c.mainCategory === main &&
              (c.id === String(couponData.targetCategoryId || '') ||
                c.slug === toSlug(couponData.targetCategorySlug || couponData.targetCategoryName))
          ) || null;
        setSelectedCategoryKey(matchedCat ? matchedCat.key : '');
        setSelectedProduct(null);
        setProductSearch('');
        setCustomOfferTemplate('onam');
        setCustomOfferTitle('');
        setCustomOfferDescription('');
        setDesignBgColor('');
        setDesignAccentColor('');
        setDesignTextColor('');
        setDesignFontStyle('');
        setDesignLayoutStyle('');
        setDesignPromoImage('');
        setShowDesignCustomizer(false);
      } else if (cType === 'product') {
        const targetId = String(couponData.targetProductId?._id || couponData.targetProductId || '');
        const matchedProd =
          liveProducts.find((p) => String(p._id || p.id) === targetId) ||
          couponData.targetProduct ||
          null;
        setSelectedProduct(matchedProd);
        setProductSearch(matchedProd ? matchedProd.title : couponData.targetProductTitle || '');
        setTargetMainCategory('VEYN-SELECTS');
        setSelectedCategoryKey('');
        setCustomOfferTemplate('onam');
        setCustomOfferTitle('');
        setCustomOfferDescription('');
        setDesignBgColor('');
        setDesignAccentColor('');
        setDesignTextColor('');
        setDesignFontStyle('');
        setDesignLayoutStyle('');
        setDesignPromoImage('');
        setShowDesignCustomizer(false);
      } else if (cType === 'custom') {
        const loadedTitle = String(couponData.customOfferTitle || '');
        const loadedDesc = String(couponData.customOfferDescription || '');
        const rawDesign = couponData.customOfferDesign || {};
        const storedTpl = String(rawDesign.templateId || couponData.customOfferTemplate || '').trim();
        const resolvedTpl =
          getTemplateById(storedTpl)?.id ||
          PROMOTIONAL_TEMPLATES.find(
            (t) => t.defaultTitle.toUpperCase() === loadedTitle.trim().toUpperCase()
          )?.id ||
          'custom';
        const loadedBg = normalizeHex(rawDesign.bgColor, '');
        const loadedAccent = normalizeHex(rawDesign.accentColor, '');
        const loadedText = normalizeHex(rawDesign.textColor, '');
        const loadedFont = String(rawDesign.fontStyle || '');
        const loadedLayout = String(rawDesign.layoutStyle || '');
        const loadedImg = String(rawDesign.promoImage || '').trim();

        setCustomOfferTemplate(resolvedTpl);
        setCustomOfferTitle(loadedTitle);
        setCustomOfferDescription(loadedDesc);
        setDesignBgColor(loadedBg);
        setDesignAccentColor(loadedAccent);
        setDesignTextColor(loadedText);
        setDesignFontStyle(loadedFont);
        setDesignLayoutStyle(loadedLayout);
        setDesignPromoImage(loadedImg);
        setShowDesignCustomizer(
          resolvedTpl === 'custom' ||
            Boolean(loadedBg || loadedAccent || loadedText || loadedFont || loadedLayout || loadedImg)
        );
        setTargetMainCategory('VEYN-SELECTS');
        setSelectedCategoryKey('');
        setSelectedProduct(null);
        setProductSearch('');
      } else {
        setTargetMainCategory('VEYN-SELECTS');
        setSelectedCategoryKey('');
        setSelectedProduct(null);
        setProductSearch('');
        setCustomOfferTemplate('onam');
        setCustomOfferTitle('');
        setCustomOfferDescription('');
        setDesignBgColor('');
        setDesignAccentColor('');
        setDesignTextColor('');
        setDesignFontStyle('');
        setDesignLayoutStyle('');
        setDesignPromoImage('');
        setShowDesignCustomizer(false);
      }
      setPromoUploadStatus('');
      setPromoUploadError('');

      setMinOrderValue(
        couponData.minOrderValue && Number(couponData.minOrderValue) > 0
          ? String(couponData.minOrderValue)
          : ''
      );
      setMaxDiscountAmount(
        couponData.maxDiscountAmount && Number(couponData.maxDiscountAmount) > 0
          ? String(couponData.maxDiscountAmount)
          : ''
      );
      setStartDate(toDateTimeLocalString(couponData.startDate));
      setExpiryDate(toDateTimeLocalString(couponData.expiryDate));
      setStatus(couponData.status === 'paused' ? 'paused' : 'active');
      setShowAsFloatingOffer(Boolean(couponData.showAsFloatingOffer));
    } else {
      setCode('');
      setCouponType('category');
      setDiscountType('percentage');
      setDiscountValue('10');
      setTargetMainCategory('VEYN-SELECTS');
      setSelectedCategoryKey('');
      setSelectedProduct(null);
      setProductSearch('');
      const defaultOnam = getTemplateById('onam');
      setCustomOfferTemplate('onam');
      setCustomOfferTitle(defaultOnam.defaultTitle);
      setCustomOfferDescription(defaultOnam.defaultDescription);
      setDesignBgColor('');
      setDesignAccentColor('');
      setDesignTextColor('');
      setDesignFontStyle('');
      setDesignLayoutStyle('');
      setDesignPromoImage('');
      setShowDesignCustomizer(false);
      setPromoUploadStatus('');
      setPromoUploadError('');
      setMinOrderValue('');
      setMaxDiscountAmount('');
      setStartDate('');
      setExpiryDate('');
      setStatus('active');
      setShowAsFloatingOffer(false);
    }
  }, [isOpen, isEdit, couponData, dynamicCategories, liveProducts]);

  // Clear irrelevant targets immediately when switching Coupon Type
  const handleCouponTypeChange = (nextType) => {
    setCouponType(nextType);
    setValidationError('');
    setIsProductDropdownOpen(false);
    if (nextType !== 'category') {
      setSelectedCategoryKey('');
    }
    if (nextType !== 'product') {
      setSelectedProduct(null);
      setProductSearch('');
    }
    if (nextType !== 'custom') {
      setCustomOfferTemplate('onam');
      setCustomOfferTitle('');
      setCustomOfferDescription('');
      setDesignBgColor('');
      setDesignAccentColor('');
      setDesignTextColor('');
      setDesignFontStyle('');
      setDesignLayoutStyle('');
      setDesignPromoImage('');
      setShowDesignCustomizer(false);
    } else if (!customOfferTitle.trim()) {
      const activeTpl = getTemplateById(customOfferTemplate) || getTemplateById('onam');
      setCustomOfferTemplate(activeTpl.id);
      setCustomOfferTitle(activeTpl.defaultTitle);
      setCustomOfferDescription(activeTpl.defaultDescription);
    }
  };

  const handleSelectOfferTemplate = (templateId) => {
    setValidationError('');
    const tpl = getTemplateById(templateId) || getTemplateById('custom');
    if (!tpl) return;

    const prevWasPreset = customOfferTemplate && customOfferTemplate !== 'custom';
    setCustomOfferTemplate(tpl.id);

    // Reset token overrides when switching occasion templates so each template's complete identity shines immediately
    setDesignBgColor('');
    setDesignAccentColor('');
    setDesignTextColor('');
    setDesignFontStyle('');
    setDesignLayoutStyle('');

    if (tpl.id === 'custom') {
      setShowDesignCustomizer(true);
      const matchesAnyPreset = PROMOTIONAL_TEMPLATES.some(
        (t) =>
          t.id !== 'custom' &&
          t.defaultTitle === customOfferTitle.trim() &&
          t.defaultDescription === customOfferDescription.trim()
      );
      if (!customOfferTitle.trim() || matchesAnyPreset || prevWasPreset) {
        setCustomOfferTitle(tpl.defaultTitle);
        setCustomOfferDescription(tpl.defaultDescription);
      }
      return;
    }

    setShowDesignCustomizer(Boolean(designPromoImage));
    setCustomOfferTitle(tpl.defaultTitle);
    setCustomOfferDescription(tpl.defaultDescription);
  };

  const handleResetDesignOverrides = () => {
    setDesignBgColor('');
    setDesignAccentColor('');
    setDesignTextColor('');
    setDesignFontStyle('');
    setDesignLayoutStyle('');
  };

  const handlePromoImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = '';
    if (!file) return;

    setPromoUploadError('');
    setPromoUploadStatus('Preparing image...');
    setIsUploadingPromoImg(true);

    try {
      const res = await uploadMediaFilesBatch({
        files: [file],
        allowGif: false,
        allowVideo: false,
        onStatusLabel: (label) => setPromoUploadStatus(label),
      });

      if (res.uploadedEntries?.[0]?.asset?.url) {
        setDesignPromoImage(res.uploadedEntries[0].asset.url);
        setPromoUploadStatus('Promotional image uploaded.');
      } else {
        setPromoUploadError(
          res.errors?.[0] || 'Could not upload image. Please use PNG, JPG, WebP, or HEIC photo.'
        );
        setPromoUploadStatus('');
      }
    } catch (err) {
      setPromoUploadError(err?.message || 'Image upload failed.');
      setPromoUploadStatus('');
    } finally {
      setIsUploadingPromoImg(false);
    }
  };

  // Build synchronized live preview coupon object matching backend & storefront structure
  const activeTemplateObj = getTemplateById(customOfferTemplate) || getTemplateById('custom');
  const livePreviewCoupon = useMemo(() => {
    const cleanNum = Number(discountValue);
    return {
      _id: couponData?._id || 'preview',
      code: String(code || 'VEYNCORE20').trim().toUpperCase() || 'VEYNCORE20',
      couponType: 'custom',
      customOfferTitle: String(customOfferTitle || '').trim() || activeTemplateObj.defaultTitle,
      customOfferDescription:
        String(customOfferDescription || '').trim() || activeTemplateObj.defaultDescription,
      customOfferTemplate: activeTemplateObj.id,
      customOfferDesign: {
        templateId: activeTemplateObj.id,
        bgColor: normalizeHex(designBgColor, ''),
        accentColor: normalizeHex(designAccentColor, ''),
        textColor: normalizeHex(designTextColor, ''),
        fontStyle: designFontStyle || '',
        layoutStyle: designLayoutStyle || '',
        promoImage: String(designPromoImage || '').trim(),
      },
      discountType,
      discountValue: !isNaN(cleanNum) && cleanNum > 0 ? cleanNum : 20,
      minOrderValue: Number(minOrderValue) > 0 ? Number(minOrderValue) : 0,
      maxDiscountAmount: Number(maxDiscountAmount) > 0 ? Number(maxDiscountAmount) : null,
      expiryDate: expiryDate ? new Date(expiryDate).toISOString() : null,
    };
  }, [
    couponData?._id,
    code,
    customOfferTitle,
    customOfferDescription,
    activeTemplateObj,
    designBgColor,
    designAccentColor,
    designTextColor,
    designFontStyle,
    designLayoutStyle,
    designPromoImage,
    discountType,
    discountValue,
    minOrderValue,
    maxDiscountAmount,
    expiryDate,
  ]);
  const livePreviewDisplayProps = useMemo(
    () => buildOfferDisplayProps(livePreviewCoupon, null),
    [livePreviewCoupon]
  );

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setValidationError('');

    const cleanCode = String(code || '').trim().toUpperCase();
    if (!cleanCode) {
      setValidationError('Coupon code is required.');
      return;
    }
    if (/\s/.test(cleanCode)) {
      setValidationError('Coupon code cannot contain spaces.');
      return;
    }
    if (!/^[A-Z0-9_-]{2,32}$/.test(cleanCode)) {
      setValidationError('Coupon code must be 2–32 characters (letters, numbers, hyphen, or underscore).');
      return;
    }

    const numVal = Number(discountValue);
    if (!discountValue || isNaN(numVal) || numVal <= 0) {
      setValidationError('Discount value must be greater than 0.');
      return;
    }
    if (discountType === 'percentage' && numVal > 100) {
      setValidationError('Percentage discount cannot exceed 100%.');
      return;
    }

    let payload = {
      code: cleanCode,
      couponType,
      discountType,
      discountValue: discountType === 'fixed' ? Math.round(numVal) : numVal,
      targetMainCategory: '',
      targetCategoryId: '',
      targetCategorySlug: '',
      targetCategoryName: '',
      targetProductId: null,
      targetProductHandle: '',
      targetProductTitle: '',
      customOfferTitle: '',
      customOfferDescription: '',
      customOfferTemplate: '',
      customOfferDesign: {
        templateId: '',
        bgColor: '',
        accentColor: '',
        textColor: '',
        fontStyle: '',
        layoutStyle: '',
        promoImage: '',
      },
      minOrderValue: 0,
      maxDiscountAmount: null,
      startDate: startDate ? new Date(startDate).toISOString() : null,
      expiryDate: expiryDate ? new Date(expiryDate).toISOString() : null,
      status,
      showAsFloatingOffer: Boolean(showAsFloatingOffer),
    };

    if (couponType === 'category') {
      const catObj = dynamicCategories.find((c) => c.key === selectedCategoryKey);
      if (!catObj) {
        setValidationError('Please select a target category.');
        return;
      }
      payload.targetMainCategory = catObj.mainCategory;
      payload.targetCategoryId = catObj.id;
      payload.targetCategorySlug = catObj.slug;
      payload.targetCategoryName = catObj.label;
    } else if (couponType === 'product') {
      if (!selectedProduct || !(selectedProduct._id || selectedProduct.id)) {
        setValidationError('Please search and select a target product.');
        return;
      }
      payload.targetProductId = String(selectedProduct._id || selectedProduct.id);
      payload.targetProductHandle = selectedProduct.handle || '';
      payload.targetProductTitle = selectedProduct.title || '';
    } else if (couponType === 'custom') {
      const cleanCustomTitle = String(customOfferTitle || '').trim();
      const cleanCustomDesc = String(customOfferDescription || '').trim();
      if (!cleanCustomTitle) {
        setValidationError('Offer Title is required for Custom / Occasion-Based coupons.');
        return;
      }
      if (cleanCustomTitle.length < 2) {
        setValidationError('Offer Title must be at least 2 characters.');
        return;
      }
      if (cleanCustomTitle.length > 80) {
        setValidationError('Offer Title cannot exceed 80 characters.');
        return;
      }
      if (cleanCustomDesc.length > 240) {
        setValidationError('Promotional Description cannot exceed 240 characters.');
        return;
      }
      payload.customOfferTitle = cleanCustomTitle;
      payload.customOfferDescription = cleanCustomDesc;
      payload.customOfferTemplate = String(customOfferTemplate || 'custom');
      payload.customOfferDesign = {
        templateId: String(customOfferTemplate || 'custom'),
        bgColor: normalizeHex(designBgColor, ''),
        accentColor: normalizeHex(designAccentColor, ''),
        textColor: normalizeHex(designTextColor, ''),
        fontStyle: designFontStyle || '',
        layoutStyle: designLayoutStyle || '',
        promoImage: String(designPromoImage || '').trim(),
      };
    }

    // Min Order Value: required > 0 for cart_value, optional >= 0 for category/product
    if (couponType === 'cart_value') {
      const minNum = Number(minOrderValue);
      if (!minOrderValue || isNaN(minNum) || minNum <= 0) {
        setValidationError('Minimum cart subtotal is required and must be greater than ₹0.');
        return;
      }
      payload.minOrderValue = Math.round(minNum);
    } else if (minOrderValue !== '') {
      const minNum = Number(minOrderValue);
      if (isNaN(minNum) || minNum < 0) {
        setValidationError('Minimum eligible amount cannot be negative.');
        return;
      }
      payload.minOrderValue = Math.round(minNum);
    }

    if (maxDiscountAmount !== '') {
      const maxNum = Number(maxDiscountAmount);
      if (isNaN(maxNum) || maxNum <= 0 || maxNum > 100) {
        setValidationError('Upto discount percentage must be between 1% and 100%.');
        return;
      }
      payload.maxDiscountAmount = Math.round(maxNum);
    }

    if (payload.startDate && payload.expiryDate && new Date(payload.expiryDate) <= new Date(payload.startDate)) {
      setValidationError('Expiry date/time must be later than Start date/time.');
      return;
    }

    const result = await onSubmit(payload);
    if (result && result.success === false) {
      setValidationError(result.message || 'Failed to save coupon.');
    }
  };

  return (
    <div className="admin-modal-backdrop" onClick={onClose}>
      <div
        className={`admin-modal admin-modal--lg admin-coupon-modal ${
          couponType === 'custom' ? 'admin-coupon-modal--designer' : ''
        }`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="coupon-modal-title"
      >
        <div className="admin-modal__header">
          <div className="admin-coupon-modal__header-copy">
            <h3 id="coupon-modal-title" className="admin-modal__title">
              {isEdit ? 'EDIT COUPON' : 'ADD COUPON'}
            </h3>
            <p className="admin-modal__subtitle admin-coupon-modal__subtitle">
              Configure a Category-Based, Product-Based, Cart Value-Based, or Custom / Occasion-Based campaign.
            </p>
          </div>
          <button
            type="button"
            className="admin-modal__close"
            onClick={onClose}
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="admin-coupon-modal-form" noValidate>
          <div
            className={`admin-coupon-modal-body ${
              couponType === 'custom' ? 'admin-coupon-modal-body--designer' : ''
            }`}
          >
            <div className="admin-coupon-form-column">
              {validationError && (
                <div className="admin-coupon-error-banner" role="alert">
                  <span>{validationError}</span>
                </div>
              )}

            {/* Code + Status + Coupon Type */}
            <div className="admin-form-grid">
              <div className="admin-form-group">
                <label className="admin-form-label" htmlFor="coupon-code-input">
                  Coupon Code *
                </label>
                <input
                  id="coupon-code-input"
                  type="text"
                  className="admin-form-input admin-coupon-code-input"
                  placeholder="e.g. WIDE10 / BLACKWIDE10 / SAVE10K"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s+/g, ''))}
                  required
                  autoComplete="off"
                />
              </div>

              <div className="admin-form-group">
                <label className="admin-form-label" htmlFor="coupon-status-select">
                  Status
                </label>
                <select
                  id="coupon-status-select"
                  className="admin-form-select"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="active">Active</option>
                  <option value="paused">Paused</option>
                </select>
              </div>
            </div>

            <div className="admin-form-group">
              <label className="admin-form-label" htmlFor="coupon-kind-select">
                Coupon Type *
              </label>
              <select
                id="coupon-kind-select"
                className="admin-form-select"
                value={couponType}
                onChange={(e) => handleCouponTypeChange(e.target.value)}
              >
                <option value="category">Category-Based (Applies to one Admin-selected category)</option>
                <option value="product">Product-Based (Applies to one specific product)</option>
                <option value="cart_value">Cart Value-Based (Applies when cart subtotal reaches minimum)</option>
                <option value="custom">Custom / Occasion-Based (Admin-defined offer title)</option>
              </select>
            </div>

            {/* DYNAMIC TYPE 1: CATEGORY-BASED */}
            {couponType === 'category' && (
              <div className="admin-coupon-target-box">
                <div className="admin-form-grid">
                  <div className="admin-form-group">
                    <label className="admin-form-label" htmlFor="coupon-main-cat-select">
                      Main Category *
                    </label>
                    <select
                      id="coupon-main-cat-select"
                      className="admin-form-select"
                      value={targetMainCategory}
                      onChange={(e) => {
                        setTargetMainCategory(e.target.value);
                        setSelectedCategoryKey('');
                      }}
                    >
                      <option value="VEYN-SELECTS">VEYN-SELECTS</option>
                      <option value="VEYN-OBJECTS">VEYN-OBJECTS</option>
                    </select>
                  </div>

                  <div className="admin-form-group">
                    <label className="admin-form-label" htmlFor="coupon-target-cat-select">
                      Target Category ({targetMainCategory}) *
                    </label>
                    <select
                      id="coupon-target-cat-select"
                      className="admin-form-select"
                      value={selectedCategoryKey}
                      onChange={(e) => setSelectedCategoryKey(e.target.value)}
                      required
                    >
                      <option value="">Select Category...</option>
                      {categoriesForSelectedMain.map((cat) => (
                        <option key={cat.key} value={cat.key}>
                          {cat.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* DYNAMIC TYPE 2: PRODUCT-BASED (Searchable Selector) */}
            {couponType === 'product' && (
              <div className="admin-coupon-target-box">
                <label className="admin-form-label" htmlFor="coupon-product-search">
                  Target Product (Select 1 Product) *
                </label>

                {selectedProduct ? (
                  <div className="admin-coupon-selected-product">
                    <div className="admin-coupon-selected-product__left">
                      <img
                        src={
                          selectedProduct.thumbnail ||
                          selectedProduct.images?.[0] ||
                          '/images/products/artic-blue-wide.jpg'
                        }
                        alt={selectedProduct.title}
                        className="admin-coupon-selected-product__thumb"
                      />
                      <div>
                        <div className="admin-coupon-selected-product__title">
                          {selectedProduct.title}
                        </div>
                        <div className="admin-coupon-selected-product__meta">
                          {selectedProduct.category} &bull; {selectedProduct.subCategory || 'General'} &bull; ₹
                          {Number(selectedProduct.price || 0).toLocaleString('en-IN')}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="admin-btn admin-btn--outline admin-btn--sm"
                      onClick={() => {
                        setSelectedProduct(null);
                        setProductSearch('');
                        setIsProductDropdownOpen(true);
                      }}
                    >
                      Change
                    </button>
                  </div>
                ) : (
                  <div className="admin-coupon-product-picker">
                    <input
                      id="coupon-product-search"
                      type="text"
                      className="admin-form-input"
                      placeholder="Search product by name, handle, or category..."
                      value={productSearch}
                      onFocus={() => setIsProductDropdownOpen(true)}
                      onChange={(e) => {
                        setProductSearch(e.target.value);
                        setIsProductDropdownOpen(true);
                      }}
                      autoComplete="off"
                    />
                    {isProductDropdownOpen && (
                      <ul className="admin-coupon-product-dropdown" role="listbox">
                        {filteredProducts.length > 0 ? (
                          filteredProducts.slice(0, 40).map((p) => {
                            const inStock = computeInventorySummary(p).inStock;
                            return (
                              <li
                                key={p._id || p.id}
                                role="option"
                                aria-selected={false}
                                className="admin-coupon-product-option"
                                onClick={() => {
                                  setSelectedProduct(p);
                                  setProductSearch(p.title);
                                  setIsProductDropdownOpen(false);
                                }}
                              >
                                <img
                                  src={p.thumbnail || p.images?.[0] || '/images/products/artic-blue-wide.jpg'}
                                  alt={p.title}
                                  className="admin-coupon-selected-product__thumb"
                                />
                                <div className="admin-coupon-product-option__info">
                                  <span className="admin-coupon-product-option__title">{p.title}</span>
                                  <span className="admin-coupon-product-option__meta">
                                    {p.category} &bull; {p.subCategory || 'General'} &bull; ₹
                                    {Number(p.price || 0).toLocaleString('en-IN')}
                                  </span>
                                </div>
                                <span
                                  className={`admin-badge ${
                                    inStock ? 'admin-badge--in-stock' : 'admin-badge--out-stock'
                                  }`}
                                >
                                  {inStock ? 'IN STOCK' : 'SOLD OUT'}
                                </span>
                              </li>
                            );
                          })
                        ) : (
                          <li className="admin-coupon-product-empty">
                            No matching products found.
                          </li>
                        )}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* DYNAMIC TYPE 4: CUSTOM / OCCASION-BASED DESIGN STUDIO */}
            {couponType === 'custom' && (
              <div className="admin-coupon-target-box" data-testid="custom-coupon-section">
                <div className="admin-form-group" style={{ marginBottom: 0 }}>
                  <label className="admin-form-label">Choose a Promotional Design</label>
                  <p className="admin-coupon-template-hint">
                    Select a festive or editorial visual identity. Its colors, typography, artwork, and layout apply directly to the Homepage Floating Coupon.
                  </p>
                  <div
                    className="admin-coupon-design-grid"
                    role="radiogroup"
                    aria-label="Choose a Promotional Design"
                  >
                    {PROMOTIONAL_TEMPLATES.map((tpl) => {
                      const active = customOfferTemplate === tpl.id;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          data-template-id={tpl.id}
                          className={`admin-coupon-design-card ${
                            active ? 'admin-coupon-design-card--active' : ''
                          }`}
                          onClick={() => handleSelectOfferTemplate(tpl.id)}
                        >
                          <div
                            className="admin-coupon-design-card__swatch-preview"
                            style={{
                              background: `linear-gradient(135deg, ${tpl.bgColor} 0%, ${tpl.bgSecondary} 100%)`,
                              color: tpl.textColor,
                              borderColor: tpl.accentColor,
                            }}
                          >
                            <span
                              className="admin-coupon-design-card__cat-pill"
                              style={{
                                backgroundColor: tpl.accentColor,
                                color: tpl.buttonText,
                              }}
                            >
                              {tpl.category}
                            </span>
                            <span
                              className="admin-coupon-design-card__mini-hero"
                              style={{ color: tpl.accentColor }}
                            >
                              % OFF
                            </span>
                          </div>
                          <div className="admin-coupon-design-card__body">
                            <span className="admin-coupon-design-card__name">{tpl.name}</span>
                            <span className="admin-coupon-design-card__tagline">{tpl.tagline}</span>
                            <div className="admin-coupon-design-card__dots">
                              {tpl.swatches.map((sw, idx) => (
                                <span
                                  key={`${tpl.id}-sw-${idx}`}
                                  className="admin-coupon-design-card__dot"
                                  style={{ backgroundColor: sw }}
                                />
                              ))}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="admin-form-group" style={{ marginBottom: 0 }}>
                  <label className="admin-form-label" htmlFor="coupon-custom-title-input">
                    Offer Title *
                  </label>
                  <input
                    id="coupon-custom-title-input"
                    type="text"
                    maxLength={80}
                    className="admin-form-input"
                    placeholder="Enter offer title (e.g. ONAM SPECIAL OFFER)"
                    value={customOfferTitle}
                    onChange={(e) => setCustomOfferTitle(e.target.value)}
                    required
                    autoComplete="off"
                  />
                </div>

                <div className="admin-form-group" style={{ marginBottom: 0 }}>
                  <div className="admin-coupon-desc-label-row">
                    <label
                      className="admin-form-label"
                      htmlFor="coupon-custom-description-input"
                      style={{ marginBottom: 0 }}
                    >
                      Promotional Description
                    </label>
                    <span className="admin-coupon-char-count">
                      {customOfferDescription.length}/240
                    </span>
                  </div>
                  <textarea
                    id="coupon-custom-description-input"
                    rows={2}
                    maxLength={240}
                    className="admin-form-input admin-coupon-description-textarea"
                    placeholder="e.g. Celebrate the spirit of Onam with exclusive offers from VEYNCORE."
                    value={customOfferDescription}
                    onChange={(e) => setCustomOfferDescription(e.target.value)}
                  />
                </div>

                {/* Customization Studio: Colors, Typography, Layout & Promotional Image */}
                <div className="admin-coupon-customizer-wrap">
                  <div className="admin-coupon-customizer-header">
                    <button
                      type="button"
                      className="admin-coupon-customizer-toggle"
                      data-testid="toggle-design-customizer"
                      onClick={() => setShowDesignCustomizer((prev) => !prev)}
                      aria-expanded={showDesignCustomizer}
                    >
                      <span>
                        {customOfferTemplate === 'custom'
                          ? 'Custom Brand Design Settings'
                          : 'Customize Colors, Typography & Image'}
                      </span>
                      <span className="admin-coupon-customizer-chevron">
                        {showDesignCustomizer ? '▲' : '▼'}
                      </span>
                    </button>
                    {(designBgColor ||
                      designAccentColor ||
                      designTextColor ||
                      designFontStyle ||
                      designLayoutStyle) && (
                      <button
                        type="button"
                        className="admin-coupon-reset-design-btn"
                        onClick={handleResetDesignOverrides}
                      >
                        Reset Theme
                      </button>
                    )}
                  </div>

                  {showDesignCustomizer && (
                    <div
                      className="admin-coupon-customizer-panel"
                      data-testid="coupon-design-customizer-panel"
                    >
                      <div className="admin-coupon-color-grid">
                        <div className="admin-coupon-color-field">
                          <label className="admin-form-label" htmlFor="coupon-bg-color-input">
                            Background Color
                          </label>
                          <div className="admin-coupon-color-input-row">
                            <input
                              id="coupon-bg-color-input"
                              type="color"
                              className="admin-coupon-color-swatch-input"
                              value={normalizeHex(designBgColor, activeTemplateObj.bgColor)}
                              onChange={(e) => setDesignBgColor(e.target.value.toUpperCase())}
                            />
                            <span className="admin-coupon-color-hex">
                              {normalizeHex(designBgColor, activeTemplateObj.bgColor)}
                            </span>
                          </div>
                        </div>

                        <div className="admin-coupon-color-field">
                          <label className="admin-form-label" htmlFor="coupon-accent-color-input">
                            Accent Color
                          </label>
                          <div className="admin-coupon-color-input-row">
                            <input
                              id="coupon-accent-color-input"
                              type="color"
                              className="admin-coupon-color-swatch-input"
                              value={normalizeHex(designAccentColor, activeTemplateObj.accentColor)}
                              onChange={(e) => setDesignAccentColor(e.target.value.toUpperCase())}
                            />
                            <span className="admin-coupon-color-hex">
                              {normalizeHex(designAccentColor, activeTemplateObj.accentColor)}
                            </span>
                          </div>
                        </div>

                        <div className="admin-coupon-color-field">
                          <label className="admin-form-label" htmlFor="coupon-text-color-input">
                            Text Color
                          </label>
                          <div className="admin-coupon-color-input-row">
                            <input
                              id="coupon-text-color-input"
                              type="color"
                              className="admin-coupon-color-swatch-input"
                              value={normalizeHex(designTextColor, activeTemplateObj.textColor)}
                              onChange={(e) => setDesignTextColor(e.target.value.toUpperCase())}
                            />
                            <span className="admin-coupon-color-hex">
                              {normalizeHex(designTextColor, activeTemplateObj.textColor)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="admin-form-grid">
                        <div className="admin-form-group" style={{ marginBottom: 0 }}>
                          <label className="admin-form-label" htmlFor="coupon-font-preset-select">
                            Typography Preset
                          </label>
                          <select
                            id="coupon-font-preset-select"
                            className="admin-form-select"
                            value={designFontStyle || activeTemplateObj.fontStyle}
                            onChange={(e) => setDesignFontStyle(e.target.value)}
                          >
                            {FONT_STYLE_OPTIONS.map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.label} — {f.description}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="admin-form-group" style={{ marginBottom: 0 }}>
                          <label className="admin-form-label" htmlFor="coupon-layout-preset-select">
                            Discount Presentation Style
                          </label>
                          <select
                            id="coupon-layout-preset-select"
                            className="admin-form-select"
                            value={designLayoutStyle || activeTemplateObj.layoutStyle}
                            onChange={(e) => setDesignLayoutStyle(e.target.value)}
                          >
                            {LAYOUT_STYLE_OPTIONS.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.label} — {l.description}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Optional Promotional Image Upload (Desktop, Android & iPhone Photo Library compatible) */}
                      <div className="admin-form-group" style={{ marginBottom: 0 }}>
                        <label className="admin-form-label">
                          Optional Promotional Background Image
                        </label>
                        <input
                          ref={promoFileInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/heic,image/heif,image/*"
                          className="admin-coupon-hidden-file-input"
                          data-testid="promo-image-file-input"
                          onChange={handlePromoImageUpload}
                        />
                        {designPromoImage ? (
                          <div className="admin-coupon-promo-img-card">
                            <img
                              src={designPromoImage}
                              alt="Uploaded promotional backdrop"
                              className="admin-coupon-promo-img-thumb"
                            />
                            <div className="admin-coupon-promo-img-actions">
                              <span className="admin-coupon-promo-img-status">
                                Promotional image applied cleanly behind card
                              </span>
                              <div className="admin-coupon-promo-img-btns">
                                <button
                                  type="button"
                                  className="admin-btn admin-btn--outline admin-btn--sm"
                                  onClick={() => promoFileInputRef.current?.click()}
                                  disabled={isUploadingPromoImg}
                                >
                                  Replace Image
                                </button>
                                <button
                                  type="button"
                                  className="admin-btn admin-btn--outline admin-btn--sm admin-coupon-remove-img-btn"
                                  data-testid="remove-promo-image-btn"
                                  onClick={() => {
                                    setDesignPromoImage('');
                                    setPromoUploadStatus('');
                                    setPromoUploadError('');
                                  }}
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="admin-coupon-promo-upload-row">
                            <button
                              type="button"
                              className="admin-btn admin-btn--outline admin-btn--sm"
                              data-testid="upload-promo-image-btn"
                              disabled={isUploadingPromoImg}
                              onClick={() => promoFileInputRef.current?.click()}
                            >
                              {isUploadingPromoImg ? 'Uploading Image...' : '+ Upload Promotional Image'}
                            </button>
                            <span className="admin-coupon-field-help" style={{ marginTop: 0 }}>
                              PNG, JPG, WebP, or iPhone HEIC/HEIF.
                            </span>
                          </div>
                        )}
                        {promoUploadStatus && !promoUploadError && (
                          <small className="admin-coupon-field-help">{promoUploadStatus}</small>
                        )}
                        {promoUploadError && (
                          <small className="admin-coupon-upload-error" role="alert">
                            {promoUploadError}
                          </small>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Discount Configuration */}
            <div className="admin-form-grid">
              <div className="admin-form-group">
                <label className="admin-form-label" htmlFor="coupon-type-select">
                  Discount Type *
                </label>
                <select
                  id="coupon-type-select"
                  className="admin-form-select"
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value)}
                >
                  <option value="percentage">Percentage (%)</option>
                  <option value="fixed">Fixed Amount (₹)</option>
                </select>
              </div>

              <div className="admin-form-group">
                <label className="admin-form-label" htmlFor="coupon-value-input">
                  {discountType === 'percentage' ? 'Discount Percentage (%) *' : 'Discount Amount (₹) *'}
                </label>
                <input
                  id="coupon-value-input"
                  type="number"
                  min="1"
                  max={discountType === 'percentage' ? '100' : undefined}
                  step="any"
                  className="admin-form-input"
                  placeholder={discountType === 'percentage' ? 'e.g. 10' : 'e.g. 100'}
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  required
                />
              </div>

              <div className="admin-form-group">
                <label className="admin-form-label" htmlFor="coupon-min-order-input">
                  {couponType === 'cart_value'
                    ? 'Minimum Cart Subtotal (₹) *'
                    : couponType === 'custom'
                    ? 'Minimum Order Amount (₹)'
                    : 'Minimum Eligible Amount (₹)'}
                </label>
                <input
                  id="coupon-min-order-input"
                  type="number"
                  min={couponType === 'cart_value' ? '1' : '0'}
                  step="1"
                  className="admin-form-input"
                  placeholder={
                    couponType === 'cart_value'
                      ? 'Required (e.g. 9999)'
                      : 'Optional (e.g. 999)'
                  }
                  value={minOrderValue}
                  onChange={(e) => setMinOrderValue(e.target.value)}
                  required={couponType === 'cart_value'}
                />
              </div>

              <div className="admin-form-group">
                <label className="admin-form-label" htmlFor="coupon-max-discount-input">
                  Upto (%)
                </label>
                <input
                  id="coupon-max-discount-input"
                  type="number"
                  min="1"
                  max="100"
                  step="1"
                  className="admin-form-input"
                  placeholder="Optional cap % (e.g. 50)"
                  value={maxDiscountAmount}
                  onChange={(e) => setMaxDiscountAmount(e.target.value)}
                />
              </div>

              <div className="admin-form-group">
                <label className="admin-form-label" htmlFor="coupon-start-input">
                  Start Date &amp; Time
                </label>
                <input
                  id="coupon-start-input"
                  type="datetime-local"
                  className="admin-form-input"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </div>

              <div className="admin-form-group">
                <label className="admin-form-label" htmlFor="coupon-expiry-input">
                  Expiry Date &amp; Time
                </label>
                <input
                  id="coupon-expiry-input"
                  type="datetime-local"
                  className="admin-form-input"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                />
              </div>
            </div>

            {/* FLOATING COUPON DISPLAY (Single-Selection Option) */}
            <div className="admin-coupon-floating-box">
              <div className="admin-coupon-floating-box__header">
                <span className="admin-form-label" style={{ marginBottom: 0 }}>
                  FLOATING COUPON DISPLAY
                </span>
                <span className="admin-coupon-floating-box__badge">
                  SINGLE SELECTION
                </span>
              </div>

              <label className="admin-coupon-floating-check" htmlFor="coupon-floating-offer-checkbox">
                <input
                  id="coupon-floating-offer-checkbox"
                  type="checkbox"
                  checked={showAsFloatingOffer}
                  disabled={isSaving}
                  onChange={(e) => setShowAsFloatingOffer(e.target.checked)}
                />
                <span>Show this coupon on the Homepage Floating Coupon</span>
              </label>

              {(() => {
                const otherActive =
                  activeFloatingCoupon &&
                  String(activeFloatingCoupon._id || '') !== String(couponData?._id || '')
                    ? activeFloatingCoupon
                    : null;

                if (otherActive && showAsFloatingOffer) {
                  return (
                    <p className="admin-coupon-floating-note admin-coupon-floating-note--warn">
                      Saving will make <strong>{code || 'this coupon'}</strong> the only active Floating Offer and automatically turn OFF <strong>{otherActive.code}</strong>.
                    </p>
                  );
                }
                if (otherActive && !showAsFloatingOffer) {
                  return (
                    <p className="admin-coupon-floating-note">
                      Currently <strong>{otherActive.code}</strong> is set as the Floating Offer. Enabling this will replace it.
                    </p>
                  );
                }
                return (
                  <p className="admin-coupon-floating-note">
                    Only one coupon can be shown as the storefront Floating Offer at any given time.
                  </p>
                );
              })()}
            </div>
            </div>

            {/* LIVE STOREFRONT PREVIEW STUDIO (Custom / Occasion-Based) */}
            {couponType === 'custom' && (
              <aside
                className="admin-coupon-preview-column"
                data-testid="admin-coupon-live-preview"
                aria-label="Homepage Floating Coupon Live Preview"
              >
                <div className="admin-coupon-preview-header">
                  <div>
                    <span className="admin-coupon-preview-kicker">LIVE STOREFRONT PREVIEW</span>
                    <h4 className="admin-coupon-preview-title">
                      {activeTemplateObj.name}
                    </h4>
                  </div>
                  <div className="admin-coupon-preview-viewport-tabs" role="tablist">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={previewViewport === 'desktop'}
                      data-testid="coupon-preview-desktop-btn"
                      className={`admin-coupon-preview-tab ${
                        previewViewport === 'desktop' ? 'is-active' : ''
                      }`}
                      onClick={() => setPreviewViewport('desktop')}
                    >
                      Desktop
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={previewViewport === 'mobile'}
                      data-testid="coupon-preview-mobile-btn"
                      className={`admin-coupon-preview-tab ${
                        previewViewport === 'mobile' ? 'is-active' : ''
                      }`}
                      onClick={() => setPreviewViewport('mobile')}
                    >
                      Mobile
                    </button>
                  </div>
                </div>

                <div
                  className={`admin-coupon-preview-stage admin-coupon-preview-stage--${previewViewport}`}
                >
                  <PromotionalOfferCard
                    coupon={livePreviewCoupon}
                    previewMode={previewViewport}
                    eyebrowText={livePreviewDisplayProps.eyebrowText}
                    heroMainText={livePreviewDisplayProps.heroMainText}
                    heroUnitText={livePreviewDisplayProps.heroUnitText}
                    descriptionText={livePreviewDisplayProps.descriptionText}
                    conditionPills={livePreviewDisplayProps.conditionPills}
                    expiryLabel={livePreviewDisplayProps.expiryLabel}
                  />
                </div>
                <p className="admin-coupon-preview-caption">
                  Exact component shown on the customer Homepage when Floating Offer is enabled.
                </p>
              </aside>
            )}
          </div>

          <div className="admin-modal__footer">
            <button
              type="button"
              className="admin-btn admin-btn--outline"
              onClick={onClose}
              disabled={isSaving || isUploadingPromoImg}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="admin-btn admin-btn--black"
              disabled={isSaving || isUploadingPromoImg}
            >
              {isSaving ? 'Saving...' : isEdit ? 'Update Coupon' : 'Save Coupon'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
