'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { FiTrash2 } from 'react-icons/fi';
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

export const CUSTOM_OFFER_TEMPLATES = PROMOTIONAL_TEMPLATES.map((t) => ({
  id: t.id,
  label: t.name,
  title: t.defaultTitle,
  description: t.defaultDescription,
}));

const PROMOTION_TYPES = [
  { value: 'percentage', label: 'Percentage Discount (% OFF)', group: 'Standard Coupons' },
  { value: 'category', label: 'Category-Based Discount', group: 'Standard Coupons' },
  { value: 'product', label: 'Product-Specific Discount', group: 'Standard Coupons' },
  { value: 'cart_value', label: 'Cart Value-Based Discount', group: 'Standard Coupons' },
  { value: 'first_order', label: 'First Order / Welcome Discount', group: 'Standard Coupons' },
  { value: 'bogo', label: 'Buy X Get Y (BOGO / BXGY)', group: 'Quantity Promotions' },
  { value: 'tiered', label: 'Tiered Quantity / Spend Discounts', group: 'Quantity Promotions' },
  { value: 'custom', label: 'Custom / Branded Campaign Offer', group: 'Storefront Campaigns' },
];

const BOGO_PRESETS = [
  { id: 'b1g1', label: 'Buy 1 Get 1 Free', buyQuantity: 1, getQuantity: 1, rewardType: 'free', rewardValue: 100 },
  { id: 'b2g1', label: 'Buy 2 Get 1 Free', buyQuantity: 2, getQuantity: 1, rewardType: 'free', rewardValue: 100 },
  { id: 'b3g1', label: 'Buy 3 Get 1 Free', buyQuantity: 3, getQuantity: 1, rewardType: 'free', rewardValue: 100 },
  { id: 'bxgy_percent', label: 'Buy 2 Get 1 @ 50% OFF', buyQuantity: 2, getQuantity: 1, rewardType: 'percentage_discount', rewardValue: 50 },
  { id: 'bxgy_fixed', label: 'Buy 2 Get 1 @ ₹499', buyQuantity: 2, getQuantity: 1, rewardType: 'fixed_price', rewardValue: 499 },
  { id: 'custom', label: 'Custom Rule', buyQuantity: 1, getQuantity: 1, rewardType: 'free', rewardValue: 100 },
];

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

const hasModalNumericClaim = (rawText = '') => {
  const text = String(rawText || '').trim();
  if (!text) return false;
  return (
    /\b\d+(?:\.\d+)?\s*%/i.test(text) ||
    /(?:₹|rs\.?|inr)\s*\d+/i.test(text) ||
    /\bup\s*to\s*\d+/i.test(text) ||
    /\bflat\s+\d+/i.test(text) ||
    /\bsave\s+\d+/i.test(text)
  );
};

export default function CouponModal({
  isOpen,
  onClose,
  isEdit = false,
  couponData = null,
  activeFloatingCoupon = null,
  subcategories = [],
  products = [],
  onSubmit,
  onPreviewMarketing = null,
  isSaving = false,
}) {
  // 1. Basic Info
  const [applicationMode, setApplicationMode] = useState('code');
  const [code, setCode] = useState('');
  const [customOfferTitle, setCustomOfferTitle] = useState('');
  const [customOfferDescription, setCustomOfferDescription] = useState('');
  const [marketingEyebrow, setMarketingEyebrow] = useState('');
  const [eligibleCollectionLabel, setEligibleCollectionLabel] = useState('');
  const [marketingDisplayStyle, setMarketingDisplayStyle] = useState('auto');
  const [serverMarketingPreview, setServerMarketingPreview] = useState(null);
  const [isPreviewSyncing, setIsPreviewSyncing] = useState(false);

  // 2. Promotion & Discount Type
  const [couponType, setCouponType] = useState('percentage');
  const [discountType, setDiscountType] = useState('percentage');
  const [discountValue, setDiscountValue] = useState('15');
  const [maxDiscountType, setMaxDiscountType] = useState('fixed');
  const [maxDiscountAmount, setMaxDiscountAmount] = useState('');

  // 3. Eligibility & Stacking Rules
  const [minOrderValue, setMinOrderValue] = useState('');
  const [firstOrderOnly, setFirstOrderOnly] = useState(false);
  const [allowStacking, setAllowStacking] = useState(false);
  const [stackableWithAutoPromo, setStackableWithAutoPromo] = useState(false);
  const [priority, setPriority] = useState('0');
  const [limitToTargets, setLimitToTargets] = useState(false);

  // 4. Category & Product Selection (multi-target)
  const [targetMainCategory, setTargetMainCategory] = useState('VEYN-SELECTS');
  const [selectedCategories, setSelectedCategories] = useState([]);
  const [selectedProducts, setSelectedProducts] = useState([]);
  const [productSearch, setProductSearch] = useState('');
  const [isProductDropdownOpen, setIsProductDropdownOpen] = useState(false);

  // 5a. BOGO Config
  const [bogoPreset, setBogoPreset] = useState('b1g1');
  const [bogoBuyQty, setBogoBuyQty] = useState('1');
  const [bogoGetQty, setBogoGetQty] = useState('1');
  const [bogoRewardType, setBogoRewardType] = useState('free');
  const [bogoRewardValue, setBogoRewardValue] = useState('100');
  const [bogoSameProduct, setBogoSameProduct] = useState(false);
  const [bogoMaxRewardQty, setBogoMaxRewardQty] = useState('');
  const [bogoQualifyingScope, setBogoQualifyingScope] = useState('all');
  const [bogoRewardScope, setBogoRewardScope] = useState('same_as_qualifying');
  const [bogoRewardCategories, setBogoRewardCategories] = useState([]);
  const [bogoRewardProducts, setBogoRewardProducts] = useState([]);
  const [rewardProductSearch, setRewardProductSearch] = useState('');

  // 5b. Tiered Config
  const [tierBasis, setTierBasis] = useState('quantity');
  const [tierScope, setTierScope] = useState('all');
  const [tiers, setTiers] = useState([
    { minThreshold: '2', discountType: 'percentage', discountValue: '10', maxDiscountAmount: '', label: 'Buy 2 Save 10%' },
    { minThreshold: '3', discountType: 'percentage', discountValue: '15', maxDiscountAmount: '', label: 'Buy 3 Save 15%' },
    { minThreshold: '5', discountType: 'percentage', discountValue: '25', maxDiscountAmount: '', label: 'Buy 5 Save 25%' },
  ]);

  // 6. Usage Restrictions
  const [usageLimit, setUsageLimit] = useState('');
  const [perCustomerLimit, setPerCustomerLimit] = useState('');
  const [allowedCustomerPhonesText, setAllowedCustomerPhonesText] = useState('');

  // 7. Schedule & Validity
  const [status, setStatus] = useState('active');
  const [startDate, setStartDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');

  // 8. Storefront Display & 4-Template Designer
  const [showAsFloatingOffer, setShowAsFloatingOffer] = useState(false);
  const [customOfferTemplate, setCustomOfferTemplate] = useState('veyncore_signature');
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
  const [validationError, setValidationError] = useState('');

  // Live categories from Subcategory / SiteContent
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
      const uniqueKey = `${mainCat}::${slug}`;
      if (!seen.has(uniqueKey)) {
        seen.add(uniqueKey);
        list.push({
          key: uniqueKey,
          categoryId: stableId,
          mainCategory: mainCat,
          categorySlug: slug,
          categoryName: cleanLabel || slug.toUpperCase(),
        });
      }
    });
    return list;
  }, [subcategories]);

  const activeProducts = useMemo(() => {
    return (products || []).filter((p) => {
      if (!p || p.isDeleted || p.isActive === false) return false;
      const summary = computeInventorySummary(p);
      return summary.inStock;
    });
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    const list = !q
      ? activeProducts
      : activeProducts.filter(
          (p) =>
            String(p.title || '').toLowerCase().includes(q) ||
            String(p.handle || '').toLowerCase().includes(q) ||
            String(p.subCategory || '').toLowerCase().includes(q)
        );
    return list.slice(0, 36);
  }, [activeProducts, productSearch]);

  const filteredRewardProducts = useMemo(() => {
    const q = rewardProductSearch.trim().toLowerCase();
    const list = !q
      ? activeProducts
      : activeProducts.filter(
          (p) =>
            String(p.title || '').toLowerCase().includes(q) ||
            String(p.handle || '').toLowerCase().includes(q)
        );
    return list.slice(0, 24);
  }, [activeProducts, rewardProductSearch]);

  // Populate modal on open / coupon switch
  useEffect(() => {
    if (!isOpen) {
      lastInitKeyRef.current = '';
      return;
    }

    const initKey = isEdit && couponData ? `edit:${couponData._id}` : 'create:new';
    const isFirstInit = lastInitKeyRef.current !== initKey;
    if (!isFirstInit) {
      // Handle deferred dynamicCategories load cleanly across single and multi-category coupons
      if (isEdit && couponData && selectedCategories.length === 0 && dynamicCategories.length > 0) {
        const rawTargets =
          Array.isArray(couponData.targetCategories) && couponData.targetCategories.length > 0
            ? couponData.targetCategories
            : couponData.targetCategorySlug
            ? [
                {
                  mainCategory: couponData.targetMainCategory || 'VEYN-SELECTS',
                  categorySlug: couponData.targetCategorySlug,
                },
              ]
            : [];
        if (rawTargets.length > 0) {
          const restored = rawTargets
            .map((tc) => {
              const slug = toSlug(tc.categorySlug || tc.categoryName || '');
              const main = String(tc.mainCategory || '').toUpperCase().trim();
              return (
                dynamicCategories.find(
                  (c) => c.categorySlug === slug && (!main || c.mainCategory === main)
                ) || dynamicCategories.find((c) => c.categorySlug === slug)
              );
            })
            .filter(Boolean);
          if (restored.length > 0) setSelectedCategories(restored);
        }
      }
      return;
    }
    lastInitKeyRef.current = initKey;
    setValidationError('');
    setPromoUploadError('');
    setPromoUploadStatus('');

    if (isEdit && couponData) {
      const cType = PROMOTION_TYPES.some((t) => t.value === couponData.couponType)
        ? couponData.couponType
        : couponData.couponType === 'fixed'
          ? 'percentage'
          : 'cart_value';

      setApplicationMode(couponData.applicationMode === 'automatic' ? 'automatic' : 'code');
      setCode(couponData.code || '');
      setCouponType(cType);
      setDiscountType('percentage');
      setDiscountValue(String(couponData.discountValue ?? '10'));
      setCustomOfferTitle(String(couponData.customOfferTitle || '').trim());
      setCustomOfferDescription(String(couponData.customOfferDescription || '').trim());
      setMarketingEyebrow(String(couponData.marketingEyebrow || '').trim());
      setEligibleCollectionLabel(String(couponData.eligibleCollectionLabel || '').trim());
      setMarketingDisplayStyle(
        ['auto', 'flat', 'upto'].includes(couponData.marketingDisplayStyle)
          ? couponData.marketingDisplayStyle
          : 'auto'
      );
      setServerMarketingPreview(
        couponData.marketingSummary
          ? { marketingSummary: couponData.marketingSummary, eligibleCount: couponData.marketingSummary.eligibleProductCount }
          : null
      );

      const capNum = Number(couponData.maxDiscountAmount) || 0;
      const resolvedCapType = couponData.maxDiscountType || (capNum > 100 ? 'fixed' : capNum > 0 ? 'percentage' : 'fixed');
      setMaxDiscountType(resolvedCapType);
      setMaxDiscountAmount(capNum > 0 ? String(capNum) : '');

      setMinOrderValue(
        couponData.minOrderValue !== undefined && couponData.minOrderValue !== null && Number(couponData.minOrderValue) > 0
          ? String(couponData.minOrderValue)
          : ''
      );
      setFirstOrderOnly(Boolean(couponData.firstOrderOnly || cType === 'first_order'));
      setAllowStacking(Boolean(couponData.allowStacking));
      setStackableWithAutoPromo(Boolean(couponData.stackableWithAutoPromo));
      setPriority(String(couponData.priority ?? 0));

      // Targets
      const initCats = Array.isArray(couponData.targetCategories) && couponData.targetCategories.length > 0
        ? couponData.targetCategories.map((tc) => {
            const normalizedSlug = toSlug(tc.categorySlug || tc.categoryName || '');
            const mainCat = tc.mainCategory || couponData.targetMainCategory || 'VEYN-SELECTS';
            return {
              key: `${mainCat}::${normalizedSlug}`,
              categoryId: tc.categoryId || normalizedSlug,
              mainCategory: mainCat,
              categorySlug: normalizedSlug,
              categoryName: tc.categoryName || normalizedSlug.toUpperCase(),
            };
          })
        : couponData.targetCategorySlug
        ? [
            {
              key: `${couponData.targetMainCategory || 'VEYN-SELECTS'}::${toSlug(couponData.targetCategorySlug)}`,
              categoryId: couponData.targetCategoryId || toSlug(couponData.targetCategorySlug),
              mainCategory: couponData.targetMainCategory || 'VEYN-SELECTS',
              categorySlug: toSlug(couponData.targetCategorySlug),
              categoryName: couponData.targetCategoryName || couponData.targetCategorySlug,
            },
          ]
        : [];
      setTargetMainCategory(initCats[0]?.mainCategory || couponData.targetMainCategory || 'VEYN-SELECTS');
      setSelectedCategories(initCats);

      const prodList = Array.isArray(couponData.targetProducts) && couponData.targetProducts.length > 0
        ? couponData.targetProducts
        : couponData.targetProduct
        ? [couponData.targetProduct]
        : (products || []).filter((p) =>
            (couponData.targetProductIds || []).map(String).includes(String(p._id)) ||
            String(p._id) === String(couponData.targetProductId)
          );
      setSelectedProducts(prodList.filter(Boolean));
      setLimitToTargets(initCats.length > 0 || prodList.length > 0);
      setProductSearch('');
      setIsProductDropdownOpen(false);

      // BOGO
      const bCfg = couponData.bogoConfig || {};
      setBogoPreset(bCfg.preset || 'b1g1');
      setBogoBuyQty(String(bCfg.buyQuantity || 1));
      setBogoGetQty(String(bCfg.getQuantity || 1));
      setBogoRewardType(bCfg.rewardType || 'free');
      setBogoRewardValue(String(bCfg.rewardValue ?? 100));
      setBogoSameProduct(Boolean(bCfg.sameProductRequired));
      setBogoMaxRewardQty(bCfg.maxRewardQuantity ? String(bCfg.maxRewardQuantity) : '');
      setBogoQualifyingScope(bCfg.qualifyingScope || 'all');
      setBogoRewardScope(bCfg.rewardScope || 'same_as_qualifying');
      setBogoRewardCategories(Array.isArray(bCfg.rewardCategories) ? bCfg.rewardCategories : []);
      setBogoRewardProducts(
        (products || []).filter((p) =>
          (bCfg.rewardProductIds || []).map(String).includes(String(p._id))
        )
      );

      // Tiered
      const tCfg = couponData.tieredConfig || {};
      setTierBasis(tCfg.tierBasis === 'subtotal' ? 'subtotal' : 'quantity');
      setTierScope(tCfg.tierScope || 'all');
      if (Array.isArray(tCfg.tiers) && tCfg.tiers.length > 0) {
        setTiers(
          tCfg.tiers.map((t) => ({
            minThreshold: String(t.minThreshold),
            discountType: t.discountType || 'percentage',
            discountValue: String(t.discountValue),
            maxDiscountAmount: t.maxDiscountAmount ? String(t.maxDiscountAmount) : '',
            label: t.label || '',
          }))
        );
      }

      // Usage restrictions
      setUsageLimit(couponData.usageLimit ? String(couponData.usageLimit) : '');
      setPerCustomerLimit(couponData.perCustomerLimit ? String(couponData.perCustomerLimit) : '');
      setAllowedCustomerPhonesText(
        Array.isArray(couponData.allowedCustomerPhones)
          ? couponData.allowedCustomerPhones.join(', ')
          : ''
      );

      setStatus(couponData.status === 'paused' ? 'paused' : 'active');
      setStartDate(toDateTimeLocalString(couponData.startDate));
      setExpiryDate(toDateTimeLocalString(couponData.expiryDate));
      setShowAsFloatingOffer(Boolean(couponData.showAsFloatingOffer));

      // Design tokens
      const rawDesign = couponData.customOfferDesign || {};
      const resolvedTpl =
        getTemplateById(rawDesign.templateId || couponData.customOfferTemplate)?.id ||
        'veyncore_signature';
      setCustomOfferTemplate(resolvedTpl);
      setDesignBgColor(rawDesign.bgColor || '');
      setDesignAccentColor(rawDesign.accentColor || '');
      setDesignTextColor(rawDesign.textColor || '');
      setDesignFontStyle(rawDesign.fontStyle || '');
      setDesignLayoutStyle(rawDesign.layoutStyle || '');
      setDesignPromoImage(rawDesign.promoImage || '');
      setShowDesignCustomizer(
        Boolean(
          rawDesign.bgColor ||
            rawDesign.accentColor ||
            rawDesign.textColor ||
            rawDesign.fontStyle ||
            rawDesign.layoutStyle ||
            rawDesign.promoImage
        )
      );
    } else {
      // Fresh Create Defaults
      setApplicationMode('code');
      setCode('');
      setCouponType('percentage');
      setDiscountType('percentage');
      setDiscountValue('15');
      setMaxDiscountType('fixed');
      setMaxDiscountAmount('');
      setMinOrderValue('');
      setFirstOrderOnly(false);
      setAllowStacking(false);
      setStackableWithAutoPromo(false);
      setPriority('0');
      setLimitToTargets(false);
      setTargetMainCategory('VEYN-SELECTS');
      setSelectedCategories([]);
      setSelectedProducts([]);
      setProductSearch('');
      setIsProductDropdownOpen(false);
      setCustomOfferTitle('');
      setCustomOfferDescription('');
      setMarketingEyebrow('SALE');
      setEligibleCollectionLabel('');
      setMarketingDisplayStyle('auto');
      setServerMarketingPreview(null);
      setBogoPreset('b1g1');
      setBogoBuyQty('1');
      setBogoGetQty('1');
      setBogoRewardType('free');
      setBogoRewardValue('100');
      setBogoSameProduct(false);
      setBogoMaxRewardQty('');
      setBogoQualifyingScope('all');
      setBogoRewardScope('same_as_qualifying');
      setBogoRewardCategories([]);
      setBogoRewardProducts([]);
      setTierBasis('quantity');
      setTierScope('all');
      setTiers([
        { minThreshold: '2', discountType: 'percentage', discountValue: '10', maxDiscountAmount: '', label: 'Buy 2 → 10% OFF' },
        { minThreshold: '3', discountType: 'percentage', discountValue: '15', maxDiscountAmount: '', label: 'Buy 3 → 15% OFF' },
        { minThreshold: '5', discountType: 'percentage', discountValue: '25', maxDiscountAmount: '', label: 'Buy 5 → 25% OFF' },
      ]);
      setUsageLimit('');
      setPerCustomerLimit('');
      setAllowedCustomerPhonesText('');
      setStatus('active');
      setStartDate('');
      setExpiryDate('');
      setShowAsFloatingOffer(false);
      setCustomOfferTemplate('seasonal_premium');
      setDesignBgColor('');
      setDesignAccentColor('');
      setDesignTextColor('');
      setDesignFontStyle('');
      setDesignLayoutStyle('');
      setDesignPromoImage('');
      setShowDesignCustomizer(false);
    }
  }, [isOpen, isEdit, couponData, dynamicCategories, products, selectedCategories.length]);

  // Escape handler (blocked only while saving/uploading)
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !isSaving && !isUploadingPromoImg) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSaving, isUploadingPromoImg, onClose]);

  const handleSelectCouponType = (nextType) => {
    setCouponType(nextType);
    setDiscountType('percentage');
    if (nextType === 'first_order') setFirstOrderOnly(true);
    if (nextType === 'bogo' || nextType === 'tiered') {
      // Automatic default feels natural for quantity promos while keeping manual code option open
      if (!isEdit) setApplicationMode('automatic');
    }
    if (nextType === 'custom' && !customOfferTitle.trim()) {
      const tpl = getTemplateById(customOfferTemplate) || PROMOTIONAL_TEMPLATES[0];
      setCustomOfferTitle(tpl.defaultTitle);
      setCustomOfferDescription(tpl.defaultDescription);
    }
  };

  const handleSelectBogoPreset = (presetId) => {
    setBogoPreset(presetId);
    const p = BOGO_PRESETS.find((x) => x.id === presetId);
    if (p && presetId !== 'custom') {
      setBogoBuyQty(String(p.buyQuantity));
      setBogoGetQty(String(p.getQuantity));
      setBogoRewardType(p.rewardType);
      setBogoRewardValue(String(p.rewardValue));
    }
  };

  const handleSelectTemplate = (tpl) => {
    const prevTpl = getTemplateById(customOfferTemplate);
    const prevTitle = prevTpl?.defaultTitle || '';
    const prevDesc = prevTpl?.defaultDescription || '';

    setCustomOfferTemplate(tpl.id);
    if (!customOfferTitle.trim() || customOfferTitle === prevTitle) {
      setCustomOfferTitle(tpl.defaultTitle);
    }
    if (!customOfferDescription.trim() || customOfferDescription === prevDesc) {
      setCustomOfferDescription(tpl.defaultDescription);
    }
    setDesignBgColor('');
    setDesignAccentColor('');
    setDesignTextColor('');
    setDesignFontStyle('');
    setDesignLayoutStyle('');
  };

  const toggleCategoryTarget = (cat) => {
    setSelectedCategories((prev) => {
      const exists = prev.some((c) => c.categorySlug === cat.categorySlug && c.mainCategory === cat.mainCategory);
      if (exists) {
        return prev.filter((c) => !(c.categorySlug === cat.categorySlug && c.mainCategory === cat.mainCategory));
      }
      return [...prev, cat];
    });
  };

  const toggleRewardCategory = (cat) => {
    setBogoRewardCategories((prev) => {
      const exists = prev.some((c) => c.categorySlug === cat.categorySlug && c.mainCategory === cat.mainCategory);
      if (exists) {
        return prev.filter((c) => !(c.categorySlug === cat.categorySlug && c.mainCategory === cat.mainCategory));
      }
      return [...prev, cat];
    });
  };

  const toggleProductTarget = (prod) => {
    setSelectedProducts((prev) => {
      const exists = prev.some((p) => String(p._id) === String(prod._id));
      if (exists) return prev.filter((p) => String(p._id) !== String(prod._id));
      return [...prev, prod];
    });
  };

  const toggleRewardProduct = (prod) => {
    setBogoRewardProducts((prev) => {
      const exists = prev.some((p) => String(p._id) === String(prod._id));
      if (exists) return prev.filter((p) => String(p._id) !== String(prod._id));
      return [...prev, prod];
    });
  };

  const handlePromoImageFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setPromoUploadError('');
    setIsUploadingPromoImg(true);
    setPromoUploadStatus('Uploading image...');

    try {
      const result = await uploadMediaFilesBatch([file], {
        allowedMode: 'image',
        onProgress: (p) => {
          if (p?.message) setPromoUploadStatus(p.message);
        },
      });
      if (result.urls && result.urls.length > 0) {
        setDesignPromoImage(result.urls[0]);
        setPromoUploadStatus('Uploaded cleanly');
      } else {
        setPromoUploadError(result.errors?.[0] || 'Failed to upload image.');
        setPromoUploadStatus('');
      }
    } catch (err) {
      setPromoUploadError(err.message || 'Image upload failed.');
      setPromoUploadStatus('');
    } finally {
      setIsUploadingPromoImg(false);
    }
  };

  const isQuantityPromo = couponType === 'bogo' || couponType === 'tiered';
  const showCategorySection =
    couponType === 'category' ||
    (couponType === 'bogo' && bogoQualifyingScope === 'category') ||
    (couponType === 'tiered' && tierScope === 'category') ||
    (['percentage', 'fixed', 'first_order', 'custom'].includes(couponType) && limitToTargets);

  const showProductSection =
    couponType === 'product' ||
    (couponType === 'bogo' && bogoQualifyingScope === 'products') ||
    (couponType === 'tiered' && tierScope === 'products') ||
    (['percentage', 'fixed', 'first_order', 'custom'].includes(couponType) && limitToTargets);

  const showDesignStudio =
    couponType === 'custom' || showAsFloatingOffer;

  const activeTemplateObj = useMemo(
    () => getTemplateById(customOfferTemplate) || PROMOTIONAL_TEMPLATES[0],
    [customOfferTemplate]
  );

  // Live Review Summary
  const reviewSummaryLines = useMemo(() => {
    const lines = [];
    if (couponType === 'bogo') {
      lines.push(
        `Offer: Buy ${bogoBuyQty || 1}, Get ${bogoGetQty || 1} ${
          bogoRewardType === 'free'
            ? 'Free'
            : bogoRewardType === 'percentage_discount'
            ? `at ${bogoRewardValue}% OFF`
            : bogoRewardType === 'fixed_price'
            ? `for ₹${bogoRewardValue}`
            : `(₹${bogoRewardValue} OFF)`
        }`
      );
    } else if (couponType === 'tiered') {
      lines.push(
        `Tiers (${tierBasis === 'subtotal' ? 'Subtotal ₹' : 'Item Qty'}): ${tiers
          .map((t) => `${t.minThreshold}+ → ${t.discountValue}${t.discountType === 'fixed' ? '₹' : '%'}`)
          .join(' | ')}`
      );
    } else {
      lines.push(
        `Discount: ${discountValue || 0}${discountType === 'percentage' ? '% OFF' : '₹ OFF'}${
          maxDiscountAmount ? ` (Cap: ${maxDiscountType === 'fixed' ? `₹${maxDiscountAmount}` : `${maxDiscountAmount}%`})` : ''
        }`
      );
    }

    lines.push(
      `Activation: ${applicationMode === 'automatic' ? 'Applied automatically at checkout' : `Customer enters code "${(code || 'CODE').toUpperCase()}"`}`
    );

    const reqs = [];
    if (Number(minOrderValue) > 0) reqs.push(`Min ₹${minOrderValue}`);
    if (firstOrderOnly || couponType === 'first_order') reqs.push('First order only');
    if (usageLimit) reqs.push(`Global cap ${usageLimit}`);
    if (perCustomerLimit) reqs.push(`${perCustomerLimit}/customer`);
    lines.push(`Rules: ${reqs.length > 0 ? reqs.join(' · ') : 'No extra threshold/usage caps'}`);

    return lines;
  }, [
    couponType,
    bogoBuyQty,
    bogoGetQty,
    bogoRewardType,
    bogoRewardValue,
    tierBasis,
    tiers,
    discountValue,
    discountType,
    maxDiscountAmount,
    maxDiscountType,
    applicationMode,
    code,
    minOrderValue,
    firstOrderOnly,
    usageLimit,
    perCustomerLimit,
  ]);

  // Live Preview Coupon Object for FloatingOfferCard
  const previewCoupon = useMemo(() => {
    const cleanNum = Number(discountValue) || 0;
    const hasCustomDesign = showDesignStudio;
    return {
      code: (code || 'VEYN20').toUpperCase(),
      couponType,
      targetCategories: showCategorySection ? selectedCategories : [],
      targetProductIds: showProductSection ? selectedProducts.map((p) => p._id) : [],
      applicationMode,
      marketingEyebrow,
      eligibleCollectionLabel,
      marketingDisplayStyle,
      customOfferTitle,
      customOfferDescription,
      customOfferTemplate: hasCustomDesign ? customOfferTemplate : '',
      customOfferDesign: hasCustomDesign
        ? {
            templateId: customOfferTemplate,
            bgColor: designBgColor,
            accentColor: designAccentColor,
            textColor: designTextColor,
            fontStyle: designFontStyle,
            layoutStyle: designLayoutStyle,
            promoImage: designPromoImage,
          }
        : null,
      discountType,
      discountValue: cleanNum,
      minOrderValue: Number(minOrderValue) || 0,
      maxDiscountAmount: maxDiscountAmount ? Number(maxDiscountAmount) : null,
      maxDiscountType,
      firstOrderOnly: Boolean(firstOrderOnly || couponType === 'first_order'),
      bogoConfig:
        couponType === 'bogo'
          ? {
              buyQuantity: Number(bogoBuyQty) || 1,
              getQuantity: Number(bogoGetQty) || 1,
              rewardType: bogoRewardType,
              rewardValue: Number(bogoRewardValue) || 0,
              qualifyingScope: bogoQualifyingScope,
              rewardScope: bogoRewardScope,
            }
          : null,
      tieredConfig:
        couponType === 'tiered'
          ? {
              tierBasis,
              tierScope,
              tiers: tiers.map((t) => ({
                minThreshold: Number(t.minThreshold) || 1,
                discountType: t.discountType,
                discountValue: Number(t.discountValue) || 0,
              })),
            }
          : null,
      expiryDate: expiryDate || null,
    };
  }, [
    code,
    couponType,
    applicationMode,
    showDesignStudio,
    marketingEyebrow,
    eligibleCollectionLabel,
    marketingDisplayStyle,
    customOfferTitle,
    customOfferDescription,
    customOfferTemplate,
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
    maxDiscountType,
    firstOrderOnly,
    bogoBuyQty,
    bogoGetQty,
    bogoRewardType,
    bogoRewardValue,
    bogoQualifyingScope,
    bogoRewardScope,
    tierBasis,
    tierScope,
    tiers,
    selectedCategories,
    expiryDate,
  ]);

  // Debounced server verification of live preview (avoids keystroke spam & matches storefront 1:1)
  useEffect(() => {
    if (!isOpen || typeof onPreviewMarketing !== 'function') return undefined;
    const controller = new AbortController();
    setIsPreviewSyncing(true);

    const timer = setTimeout(async () => {
      const result = await onPreviewMarketing(
        {
          _id: couponData?._id || null,
          code: (code || 'PREVIEW').toUpperCase(),
          applicationMode,
          couponType,
          discountType:
            couponType === 'percentage' ? 'percentage' : couponType === 'fixed' ? 'fixed' : discountType,
          discountValue: ['bogo', 'tiered'].includes(couponType) ? 0 : Number(discountValue) || 0,
          minOrderValue: minOrderValue !== '' ? Number(minOrderValue) : 0,
          maxDiscountAmount: maxDiscountAmount !== '' ? Number(maxDiscountAmount) : null,
          maxDiscountType: maxDiscountAmount !== '' ? maxDiscountType : '',
          firstOrderOnly: Boolean(firstOrderOnly || couponType === 'first_order'),
          allowStacking: Boolean(allowStacking),
          stackableWithAutoPromo: Boolean(stackableWithAutoPromo),
          marketingEyebrow,
          eligibleCollectionLabel,
          marketingDisplayStyle,
          targetCategories:
            couponType === 'category' || limitToTargets ? selectedCategories : [],
          targetMainCategory:
            (couponType === 'category' || limitToTargets) && selectedCategories[0]
              ? selectedCategories[0].mainCategory
              : '',
          targetCategorySlug:
            (couponType === 'category' || limitToTargets) && selectedCategories[0]
              ? selectedCategories[0].categorySlug
              : '',
          targetCategoryName:
            (couponType === 'category' || limitToTargets) && selectedCategories[0]
              ? selectedCategories[0].categoryName
              : '',
          targetProductIds:
            couponType === 'product' || limitToTargets
              ? selectedProducts.map((p) => p._id)
              : [],
          targetProductId:
            (couponType === 'product' || limitToTargets) && selectedProducts[0]
              ? selectedProducts[0]._id
              : null,
          bogoConfig: previewCoupon.bogoConfig,
          tieredConfig: previewCoupon.tieredConfig,
        },
        controller.signal
      );

      if (!controller.signal.aborted) {
        if (result) {
          setServerMarketingPreview(result);
        }
        setIsPreviewSyncing(false);
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    isOpen,
    onPreviewMarketing,
    couponData?._id,
    code,
    applicationMode,
    couponType,
    discountType,
    discountValue,
    minOrderValue,
    maxDiscountAmount,
    maxDiscountType,
    firstOrderOnly,
    allowStacking,
    stackableWithAutoPromo,
    marketingEyebrow,
    eligibleCollectionLabel,
    marketingDisplayStyle,
    limitToTargets,
    selectedCategories,
    selectedProducts,
    previewCoupon.bogoConfig,
    previewCoupon.tieredConfig,
  ]);

  const previewCategory =
    couponType === 'category' && selectedCategories[0]
      ? {
          mainCategory: selectedCategories[0].mainCategory,
          name: selectedCategories[0].categoryName,
          slug: selectedCategories[0].categorySlug,
          collectionUrl: '/collections/all-drops',
        }
      : null;

  const previewProduct =
    couponType === 'product' && selectedProducts[0]
      ? {
          _id: selectedProducts[0]._id,
          title: selectedProducts[0].title,
          price: selectedProducts[0].price,
          category: selectedProducts[0].category,
          thumbnail: selectedProducts[0].thumbnail || selectedProducts[0].images?.[0] || '',
          url: `/products/${selectedProducts[0].handle}`,
        }
      : null;

  const previewDisplayProps = useMemo(
    () =>
      buildOfferDisplayProps(
        previewCoupon,
        previewCategory,
        serverMarketingPreview?.marketingSummary || null
      ),
    [previewCoupon, previewCategory, serverMarketingPreview]
  );

  if (!isOpen) return null;

  const anotherFloatingActive =
    activeFloatingCoupon &&
    (!isEdit || String(activeFloatingCoupon._id) !== String(couponData?._id));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setValidationError('');

    const cleanCode = code.trim().toUpperCase();
    if (applicationMode === 'code' && !cleanCode) {
      setValidationError('Please enter a promotion code (or switch Activation Mode to Automatic).');
      return;
    }
    if (cleanCode && /\s/.test(cleanCode)) {
      setValidationError('Promotion code cannot contain spaces.');
      return;
    }

    if (!isQuantityPromo) {
      const valNum = Number(discountValue);
      if (isNaN(valNum) || valNum <= 0) {
        setValidationError('Discount value must be greater than 0.');
        return;
      }
      if (discountType === 'percentage' && valNum > 100) {
        setValidationError('Percentage discount cannot exceed 100%.');
        return;
      }
    }

    if (couponType === 'category' && selectedCategories.length === 0) {
      setValidationError('Select at least one target category.');
      return;
    }
    if (couponType === 'product' && selectedProducts.length === 0) {
      setValidationError('Select at least one target product.');
      return;
    }
    if (couponType === 'cart_value' && (!minOrderValue || Number(minOrderValue) <= 0)) {
      setValidationError('Minimum cart subtotal is required for Cart Value-Based coupons.');
      return;
    }
    if (couponType === 'custom' && customOfferTitle.trim().length < 2) {
      setValidationError('Promotional headline/title (min 2 chars) is required for Custom offers.');
      return;
    }
    if (hasModalNumericClaim(customOfferTitle) || hasModalNumericClaim(marketingEyebrow)) {
      setValidationError(
        'Campaign eyebrow / title cannot contain unverified % or ₹ figures. Hero discount numbers are auto-verified from your rules.'
      );
      return;
    }
    if (hasModalNumericClaim(eligibleCollectionLabel)) {
      setValidationError(
        'Eligible collection label cannot contain numeric % or ₹ figures. Describe scope only (e.g. "ON ALL SHADES").'
      );
      return;
    }

    if (startDate && expiryDate && new Date(expiryDate) <= new Date(startDate)) {
      setValidationError('Expiry date/time must be later than Start date/time.');
      return;
    }

    const phonesArr = allowedCustomerPhonesText
      .split(/[\s,]+/)
      .map((s) => s.replace(/\D/g, ''))
      .filter((s) => s.length >= 10);

    const payload = {
      code: cleanCode,
      applicationMode,
      couponType,
      discountType: couponType === 'percentage' ? 'percentage' : couponType === 'fixed' ? 'fixed' : discountType,
      discountValue: isQuantityPromo ? 0 : Number(discountValue),
      minOrderValue: minOrderValue !== '' ? Number(minOrderValue) : 0,
      maxDiscountAmount: maxDiscountAmount !== '' ? Number(maxDiscountAmount) : null,
      maxDiscountType: maxDiscountAmount !== '' ? maxDiscountType : '',
      firstOrderOnly: Boolean(firstOrderOnly || couponType === 'first_order'),
      allowStacking: Boolean(allowStacking),
      stackableWithAutoPromo: Boolean(stackableWithAutoPromo),
      priority: Number(priority) || 0,
      marketingHeadline: '',
      marketingEyebrow: marketingEyebrow.trim(),
      eligibleCollectionLabel: eligibleCollectionLabel.trim(),
      marketingDisplayStyle,
      customOfferTitle: customOfferTitle.trim(),
      customOfferDescription: customOfferDescription.trim(),
      targetCategories:
        showCategorySection ? selectedCategories.map(({ mainCategory, categoryId, categorySlug, categoryName }) => ({
          mainCategory,
          categoryId,
          categorySlug,
          categoryName,
        })) : [],
      targetMainCategory: showCategorySection && selectedCategories[0] ? selectedCategories[0].mainCategory : '',
      targetCategoryId: showCategorySection && selectedCategories[0] ? selectedCategories[0].categoryId : '',
      targetCategorySlug: showCategorySection && selectedCategories[0] ? selectedCategories[0].categorySlug : '',
      targetCategoryName: showCategorySection && selectedCategories[0] ? selectedCategories[0].categoryName : '',
      targetProductIds: showProductSection ? selectedProducts.map((p) => p._id) : [],
      targetProductId: showProductSection && selectedProducts[0] ? selectedProducts[0]._id : null,
      bogoConfig:
        couponType === 'bogo'
          ? {
              preset: bogoPreset,
              buyQuantity: Number(bogoBuyQty) || 1,
              getQuantity: Number(bogoGetQty) || 1,
              rewardType: bogoRewardType,
              rewardValue: bogoRewardType === 'free' ? 100 : Number(bogoRewardValue) || 0,
              sameProductRequired: bogoSameProduct,
              maxRewardQuantity: bogoMaxRewardQty !== '' ? Number(bogoMaxRewardQty) : null,
              qualifyingScope: bogoQualifyingScope,
              rewardScope: bogoRewardScope,
              rewardCategories: bogoRewardScope === 'category' ? bogoRewardCategories : [],
              rewardProductIds:
                bogoRewardScope === 'products' ? bogoRewardProducts.map((p) => p._id) : [],
            }
          : undefined,
      tieredConfig:
        couponType === 'tiered'
          ? {
              tierBasis,
              tierScope,
              tiers: tiers.map((t) => ({
                minThreshold: Number(t.minThreshold) || 1,
                discountType: t.discountType,
                discountValue: Number(t.discountValue) || 0,
                maxDiscountAmount: t.maxDiscountAmount !== '' ? Number(t.maxDiscountAmount) : null,
                label: String(t.label || '').trim(),
              })),
            }
          : undefined,
      usageLimit: usageLimit !== '' ? Number(usageLimit) : null,
      perCustomerLimit: perCustomerLimit !== '' ? Number(perCustomerLimit) : null,
      allowedCustomerPhones: phonesArr,
      startDate: startDate ? new Date(startDate).toISOString() : null,
      expiryDate: expiryDate ? new Date(expiryDate).toISOString() : null,
      status,
      showAsFloatingOffer,
      ...(showDesignStudio
        ? {
            customOfferTemplate,
            customOfferDesign: {
              templateId: customOfferTemplate,
              bgColor: designBgColor,
              accentColor: designAccentColor,
              textColor: designTextColor,
              fontStyle: designFontStyle,
              layoutStyle: designLayoutStyle,
              promoImage: designPromoImage,
            },
          }
        : {}),
    };

    const res = await onSubmit(payload);
    if (res && res.success === false) {
      setValidationError(res.message || 'Failed to save promotion.');
    }
  };

  return (
    <div
      className="admin-modal-backdrop"
      onClick={() => {
        if (!isSaving && !isUploadingPromoImg) onClose?.();
      }}
    >
      <div
        className="admin-modal admin-coupon-modal admin-coupon-modal--designer"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="admin-modal__header">
          <div className="admin-coupon-modal__header-copy">
            <h2 className="admin-modal__title">
              {isEdit ? 'EDIT PROMOTION / COUPON' : 'CREATE PROMOTION / COUPON'}
            </h2>
            <p className="admin-coupon-modal__subtitle">
              Configure discount rules, eligibility, BOGO/tiers, usage limits, and live storefront campaign presentation.
            </p>
          </div>
          <button
            type="button"
            className="admin-modal__close"
            disabled={isSaving || isUploadingPromoImg}
            onClick={onClose}
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>

        <form className="admin-coupon-modal-form" onSubmit={handleSubmit}>
          <div className="admin-coupon-modal-body admin-coupon-modal-body--designer">
            {/* LEFT: 9-Section Structured Form */}
            <div className="admin-coupon-form-column">
              {validationError && <div className="admin-coupon-error">{validationError}</div>}

              {/* SECTION 1: BASIC INFORMATION */}
              <div className="admin-coupon-section-card">
                <div className="admin-coupon-section-head">
                  <span className="admin-coupon-step-num">1</span>
                  <div>
                    <h3 className="admin-coupon-section-title">Basic Information</h3>
                    <p className="admin-coupon-section-sub">How customers trigger and recognize this offer.</p>
                  </div>
                </div>

                <div className="admin-coupon-row">
                  <div className="admin-form-group">
                    <label className="admin-form-label">Activation Method</label>
                    <select
                      className="admin-form-select"
                      value={applicationMode}
                      onChange={(e) => setApplicationMode(e.target.value)}
                    >
                      <option value="code">Coupon Code (Customer enters at checkout)</option>
                      <option value="automatic">Automatic Promotion (Auto-applied in cart)</option>
                    </select>
                  </div>

                  <div className="admin-form-group">
                    <label className="admin-form-label">
                      {applicationMode === 'automatic' ? 'Internal Reference Code' : 'Coupon Code *'}
                    </label>
                    <input
                      type="text"
                      className="admin-form-input"
                      style={{ textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.06em' }}
                      value={code}
                      onChange={(e) => setCode(e.target.value.toUpperCase())}
                      placeholder={applicationMode === 'automatic' ? 'Auto-generated if blank' : 'e.g. VEYN20'}
                      maxLength={32}
                      required={applicationMode === 'code'}
                    />
                  </div>
                </div>

                <div className="admin-coupon-row">
                  <div className="admin-form-group">
                    <label className="admin-form-label">
                      {couponType === 'custom' ? 'Poster Top Headline *' : 'Poster Top Headline'}
                    </label>
                    <input
                      type="text"
                      className="admin-form-input"
                      value={couponType === 'custom' ? customOfferTitle : marketingEyebrow || customOfferTitle}
                      onChange={(e) => {
                        if (couponType === 'custom') {
                          setCustomOfferTitle(e.target.value);
                        } else {
                          setMarketingEyebrow(e.target.value);
                          setCustomOfferTitle('');
                        }
                      }}
                      placeholder="e.g. SALE, DROP, FLASH, ARCHIVE"
                      maxLength={60}
                      required={couponType === 'custom'}
                    />
                    <span className="admin-coupon-field-hint">
                      Text shown at the top of the campaign poster above OFF % (defaults to SALE if blank).
                    </span>
                  </div>
                  <div className="admin-form-group">
                    <label className="admin-form-label">Eligible Collection Label (Optional)</label>
                    <input
                      type="text"
                      className="admin-form-input"
                      value={eligibleCollectionLabel}
                      onChange={(e) => setEligibleCollectionLabel(e.target.value)}
                      placeholder="e.g. ON ALL VEYN-SELECTS DENIM"
                      maxLength={80}
                    />
                  </div>
                </div>

                <div className="admin-form-group" style={{ marginTop: 10 }}>
                  <label className="admin-form-label">Short Supporting Description (Optional)</label>
                  <input
                    type="text"
                    className="admin-form-input"
                    value={customOfferDescription}
                    onChange={(e) => setCustomOfferDescription(e.target.value)}
                    placeholder="e.g. Valid on selected VEYN-SELECTS denim fits"
                    maxLength={240}
                  />
                </div>
              </div>

              {/* SECTION 2: PROMOTION & DISCOUNT TYPE */}
              <div className="admin-coupon-section-card">
                <div className="admin-coupon-section-head">
                  <span className="admin-coupon-step-num">2</span>
                  <div>
                    <h3 className="admin-coupon-section-title">Promotion &amp; Discount Type</h3>
                    <p className="admin-coupon-section-sub">Choose how the benefit is calculated.</p>
                  </div>
                </div>

                <div className="admin-form-group">
                  <label className="admin-form-label">Promotion Type *</label>
                  <select
                    className="admin-form-select"
                    value={couponType}
                    onChange={(e) => handleSelectCouponType(e.target.value)}
                  >
                    {PROMOTION_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                {!isQuantityPromo && (
                  <div className="admin-coupon-row">
                    <div className="admin-form-group">
                      <label className="admin-form-label">Discount Format *</label>
                      <select
                        className="admin-form-select"
                        value="percentage"
                        onChange={() => setDiscountType('percentage')}
                        disabled
                      >
                        <option value="percentage">Percentage (% OFF)</option>
                      </select>
                    </div>

                    <div className="admin-form-group">
                      <label className="admin-form-label">Discount Percentage (%) *</label>
                      <input
                        type="number"
                        className="admin-form-input"
                        value={discountValue}
                        onChange={(e) => setDiscountValue(e.target.value)}
                        min="0.01"
                        max="100"
                        step="any"
                        required
                      />
                    </div>
                  </div>
                )}

                {!isQuantityPromo && discountType === 'percentage' && (
                  <div className="admin-coupon-row">
                    <div className="admin-form-group">
                      <label className="admin-form-label">Max Discount Cap Format</label>
                      <select
                        className="admin-form-select"
                        value={maxDiscountType}
                        onChange={(e) => setMaxDiscountType(e.target.value)}
                      >
                        <option value="fixed">Maximum Rupees Off (₹ Cap)</option>
                        <option value="percentage">Maximum Percentage (% Cap)</option>
                      </select>
                    </div>
                    <div className="admin-form-group">
                      <label className="admin-form-label">
                        Max Cap Value ({maxDiscountType === 'fixed' ? '₹' : '%'}) — Optional
                      </label>
                      <input
                        type="number"
                        className="admin-form-input"
                        value={maxDiscountAmount}
                        onChange={(e) => setMaxDiscountAmount(e.target.value)}
                        min="1"
                        max={maxDiscountType === 'percentage' ? '100' : undefined}
                        placeholder={maxDiscountType === 'fixed' ? 'e.g. 500 (₹500 max off)' : 'e.g. 40'}
                      />
                      <span className="admin-coupon-field-hint">
                        Calculation cap only — limits discount payout without altering the advertised % headline.
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* SECTION 3: ELIGIBILITY & STACKING */}
              <div className="admin-coupon-section-card">
                <div className="admin-coupon-section-head">
                  <span className="admin-coupon-step-num">3</span>
                  <div>
                    <h3 className="admin-coupon-section-title">Eligibility &amp; Stacking Rules</h3>
                    <p className="admin-coupon-section-sub">Minimum spend requirements, new-customer gating, and combining rules.</p>
                  </div>
                </div>

                <div className="admin-coupon-row">
                  <div className="admin-form-group">
                    <label className="admin-form-label">
                      Minimum Eligible Order Value (₹) {couponType === 'cart_value' ? '*' : '(Optional)'}
                    </label>
                    <input
                      type="number"
                      className="admin-form-input"
                      value={minOrderValue}
                      onChange={(e) => setMinOrderValue(e.target.value)}
                      min={couponType === 'cart_value' ? '1' : '0'}
                      placeholder={couponType === 'cart_value' ? 'e.g. 1499' : '0 for no minimum'}
                      required={couponType === 'cart_value'}
                    />
                  </div>

                  {['percentage', 'fixed', 'first_order', 'custom'].includes(couponType) ? (
                    <div className="admin-form-group" style={{ justifyContent: 'flex-end' }}>
                      <label className="admin-coupon-checkbox-row" style={{ marginTop: 18 }}>
                        <input
                          type="checkbox"
                          checked={limitToTargets}
                          onChange={(e) => setLimitToTargets(e.target.checked)}
                        />
                        <span>Restrict to specific Categories / Products</span>
                      </label>
                    </div>
                  ) : (
                    <div className="admin-form-group">
                      <label className="admin-form-label">Priority (Automatic Promos)</label>
                      <input
                        type="number"
                        className="admin-form-input"
                        value={priority}
                        onChange={(e) => setPriority(e.target.value)}
                        placeholder="0 (higher wins)"
                      />
                    </div>
                  )}
                </div>

                <div className="admin-coupon-checks-grid">
                  <label className="admin-coupon-checkbox-row">
                    <input
                      type="checkbox"
                      checked={firstOrderOnly || couponType === 'first_order'}
                      disabled={couponType === 'first_order'}
                      onChange={(e) => setFirstOrderOnly(e.target.checked)}
                    />
                    <span>First-order customers only</span>
                  </label>
                  <label className="admin-coupon-checkbox-row">
                    <input
                      type="checkbox"
                      checked={applicationMode === 'automatic' ? allowStacking : stackableWithAutoPromo}
                      onChange={(e) =>
                        applicationMode === 'automatic'
                          ? setAllowStacking(e.target.checked)
                          : setStackableWithAutoPromo(e.target.checked)
                      }
                    />
                    <span>
                      {applicationMode === 'automatic'
                        ? 'Allow manual coupons to stack with this automatic promo'
                        : 'Allow stacking with compatible automatic promo'}
                    </span>
                  </label>
                </div>
              </div>

              {/* SECTION 4: QUANTITY & REWARD RULES (Conditional for BOGO & TIERED) */}
              {couponType === 'bogo' && (
                <div className="admin-coupon-section-card admin-coupon-section-card--accent">
                  <div className="admin-coupon-section-head">
                    <span className="admin-coupon-step-num">4</span>
                    <div>
                      <h3 className="admin-coupon-section-title">Buy X Get Y Rules</h3>
                      <p className="admin-coupon-section-sub">Lowest-priced eligible item is rewarded first; items are never double-counted.</p>
                    </div>
                  </div>

                  <div className="admin-coupon-preset-pills">
                    {BOGO_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className={`admin-filter-pill ${bogoPreset === p.id ? 'admin-filter-pill--active' : ''}`}
                        onClick={() => handleSelectBogoPreset(p.id)}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <div className="admin-coupon-row">
                    <div className="admin-form-group">
                      <label className="admin-form-label">Buy Quantity *</label>
                      <input
                        type="number"
                        className="admin-form-input"
                        min="1"
                        value={bogoBuyQty}
                        onChange={(e) => setBogoBuyQty(e.target.value)}
                      />
                    </div>
                    <div className="admin-form-group">
                      <label className="admin-form-label">Get (Reward) Quantity *</label>
                      <input
                        type="number"
                        className="admin-form-input"
                        min="1"
                        value={bogoGetQty}
                        onChange={(e) => setBogoGetQty(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="admin-coupon-row">
                    <div className="admin-form-group">
                      <label className="admin-form-label">Reward Benefit</label>
                      <select
                        className="admin-form-select"
                        value={bogoRewardType}
                        onChange={(e) => setBogoRewardType(e.target.value)}
                      >
                        <option value="free">Free (100% OFF)</option>
                        <option value="percentage_discount">Percentage Discount (% OFF)</option>
                        <option value="fixed_price">Fixed Reward Price (₹)</option>
                        <option value="fixed_discount">Fixed Rupee Discount (₹ OFF)</option>
                      </select>
                    </div>

                    {bogoRewardType !== 'free' && (
                      <div className="admin-form-group">
                        <label className="admin-form-label">
                          {bogoRewardType === 'percentage_discount'
                            ? 'Reward % OFF *'
                            : bogoRewardType === 'fixed_price'
                            ? 'Reward Price (₹) *'
                            : 'Reward ₹ OFF *'}
                        </label>
                        <input
                          type="number"
                          className="admin-form-input"
                          min="1"
                          max={bogoRewardType === 'percentage_discount' ? '100' : undefined}
                          value={bogoRewardValue}
                          onChange={(e) => setBogoRewardValue(e.target.value)}
                        />
                      </div>
                    )}
                  </div>

                  <div className="admin-coupon-row">
                    <div className="admin-form-group">
                      <label className="admin-form-label">Qualifying Items Scope</label>
                      <select
                        className="admin-form-select"
                        value={bogoQualifyingScope}
                        onChange={(e) => setBogoQualifyingScope(e.target.value)}
                      >
                        <option value="all">All Catalog Products</option>
                        <option value="category">Specific Categories</option>
                        <option value="products">Specific Products</option>
                      </select>
                    </div>

                    <div className="admin-form-group">
                      <label className="admin-form-label">Reward Items Scope</label>
                      <select
                        className="admin-form-select"
                        value={bogoRewardScope}
                        onChange={(e) => setBogoRewardScope(e.target.value)}
                      >
                        <option value="same_as_qualifying">Same as Qualifying Items</option>
                        <option value="all">Any Catalog Product</option>
                        <option value="category">Different Collection / Categories</option>
                        <option value="products">Specific Reward Products</option>
                      </select>
                    </div>
                  </div>

                  <div className="admin-coupon-row">
                    <div className="admin-form-group">
                      <label className="admin-form-label">Max Reward Items per Order (Optional)</label>
                      <input
                        type="number"
                        className="admin-form-input"
                        min="1"
                        value={bogoMaxRewardQty}
                        onChange={(e) => setBogoMaxRewardQty(e.target.value)}
                        placeholder="Unlimited cycles if blank"
                      />
                    </div>
                    <div className="admin-form-group" style={{ justifyContent: 'flex-end' }}>
                      <label className="admin-coupon-checkbox-row" style={{ marginTop: 18 }}>
                        <input
                          type="checkbox"
                          checked={bogoSameProduct}
                          onChange={(e) => setBogoSameProduct(e.target.checked)}
                        />
                        <span>Require identical product (color/size variants allowed)</span>
                      </label>
                    </div>
                  </div>

                  {bogoRewardScope === 'category' && (
                    <div className="admin-coupon-subbox">
                      <label className="admin-form-label">Reward Categories *</label>
                      <div className="admin-coupon-chip-wrap">
                        {dynamicCategories.map((cat) => {
                          const active = bogoRewardCategories.some(
                            (c) => c.categorySlug === cat.categorySlug && c.mainCategory === cat.mainCategory
                          );
                          return (
                            <button
                              key={cat.key}
                              type="button"
                              className={`admin-coupon-chip ${active ? 'is-selected' : ''}`}
                              onClick={() => toggleRewardCategory(cat)}
                            >
                              {cat.mainCategory === 'VEYN-OBJECTS' ? 'OBJ' : 'SEL'} · {cat.categoryName}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {bogoRewardScope === 'products' && (
                    <div className="admin-coupon-subbox">
                      <label className="admin-form-label">Reward Products ({bogoRewardProducts.length} selected)</label>
                      <input
                        type="text"
                        className="admin-form-input"
                        placeholder="Search reward products..."
                        value={rewardProductSearch}
                        onChange={(e) => setRewardProductSearch(e.target.value)}
                      />
                      <div className="admin-coupon-chip-wrap" style={{ marginTop: 8 }}>
                        {filteredRewardProducts.slice(0, 12).map((p) => {
                          const active = bogoRewardProducts.some((x) => String(x._id) === String(p._id));
                          return (
                            <button
                              key={p._id}
                              type="button"
                              className={`admin-coupon-chip ${active ? 'is-selected' : ''}`}
                              onClick={() => toggleRewardProduct(p)}
                            >
                              {p.title}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {couponType === 'tiered' && (
                <div className="admin-coupon-section-card admin-coupon-section-card--accent">
                  <div className="admin-coupon-section-head">
                    <span className="admin-coupon-step-num">4</span>
                    <div>
                      <h3 className="admin-coupon-section-title">Tiered Volume / Spend Rules</h3>
                      <p className="admin-coupon-section-sub">Only the single highest qualified tier applies per order (no tier stacking).</p>
                    </div>
                  </div>

                  <div className="admin-coupon-row">
                    <div className="admin-form-group">
                      <label className="admin-form-label">Tier Qualification Basis</label>
                      <select
                        className="admin-form-select"
                        value={tierBasis}
                        onChange={(e) => setTierBasis(e.target.value)}
                      >
                        <option value="quantity">Total Qualifying Quantity (e.g. Buy 2, 3, 5)</option>
                        <option value="subtotal">Eligible Subtotal ₹ (e.g. Spend ₹2000, ₹4000)</option>
                      </select>
                    </div>

                    <div className="admin-form-group">
                      <label className="admin-form-label">Eligible Items Scope</label>
                      <select
                        className="admin-form-select"
                        value={tierScope}
                        onChange={(e) => setTierScope(e.target.value)}
                      >
                        <option value="all">All Catalog Products</option>
                        <option value="category">Specific Categories</option>
                        <option value="products">Specific Products</option>
                      </select>
                    </div>
                  </div>

                  <div className="admin-coupon-tiers-list">
                    {tiers.map((tier, idx) => (
                      <div key={idx} className="admin-coupon-tier-row">
                        <input
                          type="number"
                          className="admin-form-input"
                          placeholder={tierBasis === 'subtotal' ? 'Min ₹' : 'Min Qty'}
                          min="1"
                          value={tier.minThreshold}
                          onChange={(e) => {
                            const next = [...tiers];
                            next[idx] = { ...next[idx], minThreshold: e.target.value };
                            setTiers(next);
                          }}
                        />
                        <select
                          className="admin-form-select"
                          value={tier.discountType}
                          onChange={(e) => {
                            const next = [...tiers];
                            next[idx] = { ...next[idx], discountType: e.target.value };
                            setTiers(next);
                          }}
                        >
                          <option value="percentage">% OFF</option>
                          <option value="fixed">₹ OFF</option>
                        </select>
                        <input
                          type="number"
                          className="admin-form-input"
                          placeholder="Value"
                          min="1"
                          value={tier.discountValue}
                          onChange={(e) => {
                            const next = [...tiers];
                            next[idx] = { ...next[idx], discountValue: e.target.value };
                            setTiers(next);
                          }}
                        />
                        <input
                          type="text"
                          className="admin-form-input"
                          placeholder="Label (optional)"
                          value={tier.label}
                          onChange={(e) => {
                            const next = [...tiers];
                            next[idx] = { ...next[idx], label: e.target.value };
                            setTiers(next);
                          }}
                        />
                        <button
                          type="button"
                          className="admin-icon-btn admin-icon-btn--danger"
                          disabled={tiers.length <= 1}
                          onClick={() => setTiers(tiers.filter((_, i) => i !== idx))}
                          title="Remove tier"
                        >
                          <FiTrash2 size={14} />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      className="admin-btn admin-btn--outline"
                      onClick={() =>
                        setTiers([
                          ...tiers,
                          { minThreshold: '', discountType: 'percentage', discountValue: '', maxDiscountAmount: '', label: '' },
                        ])
                      }
                    >
                      + Add Tier
                    </button>
                  </div>
                </div>
              )}

              {/* SECTION 5: CATEGORY & PRODUCT TARGET SELECTION */}
              {(showCategorySection || showProductSection) && (
                <div className="admin-coupon-section-card">
                  <div className="admin-coupon-section-head">
                    <span className="admin-coupon-step-num">5</span>
                    <div>
                      <h3 className="admin-coupon-section-title">Product &amp; Category Selection</h3>
                      <p className="admin-coupon-section-sub">Select one or multiple categories/products that qualify.</p>
                    </div>
                  </div>

                  {showCategorySection && (
                    <div className="admin-form-group">
                      <div className="admin-coupon-row" style={{ marginBottom: 8 }}>
                        <label className="admin-form-label" style={{ margin: 0 }}>
                          Eligible Categories ({selectedCategories.length} selected)
                        </label>
                        <select
                          className="admin-form-select"
                          style={{ maxWidth: 180 }}
                          value={targetMainCategory}
                          onChange={(e) => setTargetMainCategory(e.target.value)}
                        >
                          <option value="VEYN-SELECTS">VEYN-SELECTS</option>
                          <option value="VEYN-OBJECTS">VEYN-OBJECTS</option>
                          <option value="ALL">ALL SECTIONS</option>
                        </select>
                      </div>
                      <div className="admin-coupon-chip-wrap">
                        {dynamicCategories
                          .filter((c) => targetMainCategory === 'ALL' || c.mainCategory === targetMainCategory)
                          .map((cat) => {
                            const active = selectedCategories.some(
                              (s) => s.categorySlug === cat.categorySlug && s.mainCategory === cat.mainCategory
                            );
                            return (
                              <button
                                key={cat.key}
                                type="button"
                                className={`admin-coupon-chip ${active ? 'is-selected' : ''}`}
                                onClick={() => toggleCategoryTarget(cat)}
                              >
                                {cat.categoryName}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  {showProductSection && (
                    <div className="admin-form-group" style={{ marginTop: 10 }}>
                      <label className="admin-form-label">
                        Eligible Products ({selectedProducts.length} selected)
                      </label>
                      {selectedProducts.length > 0 && (
                        <div className="admin-coupon-chip-wrap" style={{ marginBottom: 8 }}>
                          {selectedProducts.map((p) => (
                            <button
                              key={p._id}
                              type="button"
                              className="admin-coupon-chip is-selected"
                              onClick={() => toggleProductTarget(p)}
                              title="Click to remove"
                            >
                              {p.title} ✕
                            </button>
                          ))}
                        </div>
                      )}
                      <input
                        type="text"
                        className="admin-form-input"
                        placeholder="Search products by title or handle..."
                        value={productSearch}
                        onFocus={() => setIsProductDropdownOpen(true)}
                        onChange={(e) => {
                          setProductSearch(e.target.value);
                          setIsProductDropdownOpen(true);
                        }}
                      />
                      {isProductDropdownOpen && (
                        <div className="admin-coupon-product-list">
                          {filteredProducts.map((p) => {
                            const isPicked = selectedProducts.some((x) => String(x._id) === String(p._id));
                            return (
                              <button
                                key={p._id}
                                type="button"
                                className={`admin-coupon-product-item ${isPicked ? 'is-selected' : ''}`}
                                onClick={() => toggleProductTarget(p)}
                              >
                                <span>{p.title}</span>
                                <span style={{ color: '#64748b', fontSize: 11 }}>
                                  ₹{p.price} · {isPicked ? 'Selected ✓' : 'Add'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* SECTION 6: USAGE RESTRICTIONS */}
              <div className="admin-coupon-section-card">
                <div className="admin-coupon-section-head">
                  <span className="admin-coupon-step-num">6</span>
                  <div>
                    <h3 className="admin-coupon-section-title">Usage Restrictions</h3>
                    <p className="admin-coupon-section-sub">
                      Pending WhatsApp orders reserve usage safely and release it if cancelled.
                    </p>
                  </div>
                </div>

                <div className="admin-coupon-row">
                  <div className="admin-form-group">
                    <label className="admin-form-label">Total Global Usage Limit</label>
                    <input
                      type="number"
                      className="admin-form-input"
                      min="1"
                      value={usageLimit}
                      onChange={(e) => setUsageLimit(e.target.value)}
                      placeholder="Unlimited if blank"
                    />
                  </div>
                  <div className="admin-form-group">
                    <label className="admin-form-label">Max Uses Per Customer</label>
                    <input
                      type="number"
                      className="admin-form-input"
                      min="1"
                      value={perCustomerLimit}
                      onChange={(e) => setPerCustomerLimit(e.target.value)}
                      placeholder="Unlimited if blank"
                    />
                  </div>
                </div>

                <div className="admin-form-group">
                  <label className="admin-form-label">Restrict to Specific Phone Numbers (Optional)</label>
                  <input
                    type="text"
                    className="admin-form-input"
                    value={allowedCustomerPhonesText}
                    onChange={(e) => setAllowedCustomerPhonesText(e.target.value)}
                    placeholder="Comma-separated 10-digit numbers, or leave blank for everyone"
                  />
                </div>
              </div>

              {/* SECTION 7: SCHEDULE & VALIDITY */}
              <div className="admin-coupon-section-card">
                <div className="admin-coupon-section-head">
                  <span className="admin-coupon-step-num">7</span>
                  <div>
                    <h3 className="admin-coupon-section-title">Schedule &amp; Validity</h3>
                    <p className="admin-coupon-section-sub">Active state, start time, and automatic expiry.</p>
                  </div>
                </div>

                <div className="admin-form-group">
                  <label className="admin-form-label">Status</label>
                  <select
                    className="admin-form-select"
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                  >
                    <option value="active">Active</option>
                    <option value="paused">Paused</option>
                  </select>
                </div>

                <div className="admin-coupon-row">
                  <div className="admin-form-group">
                    <label className="admin-form-label">Start Date &amp; Time</label>
                    <input
                      type="datetime-local"
                      className="admin-form-input"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                    />
                  </div>
                  <div className="admin-form-group">
                    <label className="admin-form-label">Expiry Date &amp; Time</label>
                    <input
                      type="datetime-local"
                      className="admin-form-input"
                      value={expiryDate}
                      onChange={(e) => setExpiryDate(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* SECTION 8: STOREFRONT DISPLAY & 4 REUSABLE TEMPLATES */}
              <div className="admin-coupon-section-card">
                <div className="admin-coupon-section-head">
                  <span className="admin-coupon-step-num">8</span>
                  <div>
                    <h3 className="admin-coupon-section-title">Storefront Display</h3>
                    <p className="admin-coupon-section-sub">Only one promotion can appear in the Homepage Floating Offer widget at a time.</p>
                  </div>
                </div>

                <div className="admin-coupon-verified-banner">
                  <div>
                    <div className="admin-coupon-verified-banner__label">Verified Storefront Headline</div>
                    <div className="admin-coupon-verified-banner__value">
                      {previewDisplayProps.isUpTo ? 'UP TO ' : ''}
                      {previewDisplayProps.heroMainText}
                      {previewDisplayProps.heroUnitText}
                    </div>
                  </div>
                  <div style={{ minWidth: 185 }}>
                    <select
                      className="admin-form-select"
                      aria-label="Marketing Display Style"
                      value={marketingDisplayStyle}
                      onChange={(e) => setMarketingDisplayStyle(e.target.value)}
                    >
                      <option value="auto">Auto-Verify Headline</option>
                      <option value="flat">Always Exact Rate</option>
                      <option value="upto">Allow UP TO (If Sales Vary)</option>
                    </select>
                  </div>
                </div>

                <label className="admin-coupon-floating-check">
                  <input
                    type="checkbox"
                    checked={showAsFloatingOffer}
                    onChange={(e) => setShowAsFloatingOffer(e.target.checked)}
                  />
                  <div>
                    <span className="admin-coupon-floating-check__title">
                      Show as Homepage Floating Offer
                    </span>
                    <span className="admin-coupon-floating-check__desc">
                      {anotherFloatingActive
                        ? `Replaces currently active floating offer (${activeFloatingCoupon.code}).`
                        : 'Displays this offer cleanly on customer storefront pages when active.'}
                    </span>
                  </div>
                </label>

                {showDesignStudio && (
                  <div style={{ marginTop: 12 }}>
                    <label className="admin-form-label">Select Reusable Promotional Template (4 Designs)</label>
                    <div className="admin-coupon-template-grid">
                      {PROMOTIONAL_TEMPLATES.map((tpl) => {
                        const isSelected = customOfferTemplate === tpl.id;
                        return (
                          <button
                            key={tpl.id}
                            type="button"
                            className={`admin-coupon-template-card ${isSelected ? 'is-selected' : ''}`}
                            onClick={() => handleSelectTemplate(tpl)}
                          >
                            <div
                              className="admin-coupon-template-card__swatch"
                              style={{ background: tpl.bgColor, border: '1px solid rgba(0,0,0,0.12)' }}
                            >
                              <span
                                className="admin-coupon-template-card__accent"
                                style={{ backgroundColor: tpl.accentColor }}
                              />
                            </div>
                            <div className="admin-coupon-template-card__body">
                              <span className="admin-coupon-template-card__name">{tpl.name}</span>
                              <span className="admin-coupon-template-card__cat">{tpl.category}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="admin-coupon-customizer-wrap">
                      <button
                        type="button"
                        className="admin-coupon-customizer-toggle"
                        onClick={() => setShowDesignCustomizer((v) => !v)}
                      >
                        <span>Customize Colors, Typography, Layout &amp; Image</span>
                        <span>{showDesignCustomizer ? '▾' : '▸'}</span>
                      </button>

                      {showDesignCustomizer && (
                        <div className="admin-coupon-customizer-panel">
                          <div className="admin-coupon-color-grid">
                            <div className="admin-form-group">
                              <label className="admin-form-label">Background</label>
                              <div className="admin-coupon-color-input-row">
                                <input
                                  type="color"
                                  className="admin-coupon-color-swatch-input"
                                  value={normalizeHex(designBgColor, activeTemplateObj.bgColor)}
                                  onChange={(e) => setDesignBgColor(e.target.value.toUpperCase())}
                                />
                                <span className="admin-coupon-color-hex">
                                  {designBgColor || activeTemplateObj.bgColor}
                                </span>
                              </div>
                            </div>
                            <div className="admin-form-group">
                              <label className="admin-form-label">Accent</label>
                              <div className="admin-coupon-color-input-row">
                                <input
                                  type="color"
                                  className="admin-coupon-color-swatch-input"
                                  value={normalizeHex(designAccentColor, activeTemplateObj.accentColor)}
                                  onChange={(e) => setDesignAccentColor(e.target.value.toUpperCase())}
                                />
                                <span className="admin-coupon-color-hex">
                                  {designAccentColor || activeTemplateObj.accentColor}
                                </span>
                              </div>
                            </div>
                            <div className="admin-form-group">
                              <label className="admin-form-label">Text Color</label>
                              <div className="admin-coupon-color-input-row">
                                <input
                                  type="color"
                                  className="admin-coupon-color-swatch-input"
                                  value={normalizeHex(designTextColor, activeTemplateObj.textColor)}
                                  onChange={(e) => setDesignTextColor(e.target.value.toUpperCase())}
                                />
                                <span className="admin-coupon-color-hex">
                                  {designTextColor || activeTemplateObj.textColor}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="admin-coupon-row">
                            <div className="admin-form-group">
                              <label className="admin-form-label">Typography</label>
                              <select
                                className="admin-form-select"
                                value={designFontStyle}
                                onChange={(e) => setDesignFontStyle(e.target.value)}
                              >
                                <option value="">Template Default</option>
                                {FONT_STYLE_OPTIONS.map((f) => (
                                  <option key={f.id} value={f.id}>
                                    {f.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="admin-form-group">
                              <label className="admin-form-label">Card Layout</label>
                              <select
                                className="admin-form-select"
                                value={designLayoutStyle}
                                onChange={(e) => setDesignLayoutStyle(e.target.value)}
                              >
                                <option value="">Template Default</option>
                                {LAYOUT_STYLE_OPTIONS.map((l) => (
                                  <option key={l.id} value={l.id}>
                                    {l.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div className="admin-form-group">
                            <label className="admin-form-label">Optional Promotional Image</label>
                            <input
                              ref={promoFileInputRef}
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              className="admin-coupon-hidden-file-input"
                              onChange={handlePromoImageFileChange}
                            />
                            <div className="admin-coupon-promo-upload-row">
                              <button
                                type="button"
                                className="admin-btn admin-btn--outline"
                                disabled={isUploadingPromoImg}
                                onClick={() => promoFileInputRef.current?.click()}
                              >
                                {isUploadingPromoImg ? 'Uploading...' : '+ Upload Banner Image'}
                              </button>
                              {designPromoImage && (
                                <button
                                  type="button"
                                  className="admin-btn admin-btn--outline admin-coupon-remove-img-btn"
                                  onClick={() => setDesignPromoImage('')}
                                >
                                  Remove Image
                                </button>
                              )}
                            </div>
                            {promoUploadStatus && (
                              <span className="admin-coupon-promo-img-status">{promoUploadStatus}</span>
                            )}
                            {promoUploadError && (
                              <span className="admin-coupon-upload-error">{promoUploadError}</span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* SECTION 9: REVIEW & PUBLISH SUMMARY */}
              <div className="admin-coupon-section-card admin-coupon-review-card">
                <div className="admin-coupon-section-head">
                  <span className="admin-coupon-step-num">9</span>
                  <div>
                    <h3 className="admin-coupon-section-title">Promotion Summary</h3>
                    <p className="admin-coupon-section-sub">Review final rule logic before publishing.</p>
                  </div>
                </div>
                <ul className="admin-coupon-review-list">
                  {reviewSummaryLines.map((line, idx) => (
                    <li key={idx}>{line}</li>
                  ))}
                </ul>
              </div>
            </div>

            {/* RIGHT: Live Floating Offer Preview */}
            <div className="admin-coupon-preview-column">
              <div className="admin-coupon-preview-header">
                <div>
                  <span className="admin-coupon-preview-kicker">STOREFRONT PREVIEW</span>
                  <h3 className="admin-coupon-preview-title">
                    {showDesignStudio ? activeTemplateObj.name : 'Classic Monochrome Offer'}
                  </h3>
                  <span
                    className={`admin-coupon-preview-status ${
                      isPreviewSyncing || !serverMarketingPreview ? 'is-estimating' : ''
                    }`}
                  >
                    {isPreviewSyncing
                      ? 'Verifying live catalog...'
                      : serverMarketingPreview
                      ? `Verified Live (${serverMarketingPreview.eligibleCount ?? 0} in-stock)`
                      : 'Estimated Preview'}
                  </span>
                </div>
                <div className="admin-coupon-preview-viewport-tabs">
                  <button
                    type="button"
                    className={`admin-coupon-preview-tab ${previewViewport === 'desktop' ? 'is-active' : ''}`}
                    onClick={() => setPreviewViewport('desktop')}
                  >
                    Desktop
                  </button>
                  <button
                    type="button"
                    className={`admin-coupon-preview-tab ${previewViewport === 'mobile' ? 'is-active' : ''}`}
                    onClick={() => setPreviewViewport('mobile')}
                  >
                    Mobile
                  </button>
                </div>
              </div>

              <div
                className={`admin-coupon-preview-stage ${
                  previewViewport === 'mobile' ? 'admin-coupon-preview-stage--mobile' : ''
                }`}
              >
                <PromotionalOfferCard
                  coupon={previewCoupon}
                  product={previewProduct}
                  category={previewCategory}
                  previewMode={previewViewport}
                  eyebrowText={previewDisplayProps.eyebrowText}
                  heroMainText={previewDisplayProps.heroMainText}
                  heroUnitText={previewDisplayProps.heroUnitText}
                  descriptionText={previewDisplayProps.descriptionText}
                  conditionPills={previewDisplayProps.conditionPills}
                  expiryLabel={previewDisplayProps.expiryLabel}
                  isUpTo={previewDisplayProps.isUpTo}
                  additionalProductCount={
                    couponType === 'product' ? Math.max(0, selectedProducts.length - 1) : 0
                  }
                />
              </div>
              <p className="admin-coupon-preview-caption">
                Matches the live customer Floating Offer widget 1:1.
              </p>

              <div className="admin-coupon-preview-quickedit">
                <label className="admin-form-label" htmlFor="preview-poster-headline-input">
                  Poster Top Headline
                </label>
                <input
                  id="preview-poster-headline-input"
                  type="text"
                  className="admin-form-input"
                  value={couponType === 'custom' ? customOfferTitle : marketingEyebrow || customOfferTitle}
                  onChange={(e) => {
                    if (couponType === 'custom') {
                      setCustomOfferTitle(e.target.value);
                    } else {
                      setMarketingEyebrow(e.target.value);
                      setCustomOfferTitle('');
                    }
                  }}
                  placeholder="SALE"
                  maxLength={60}
                />
                <div className="admin-coupon-quick-chips" role="group" aria-label="Quick headline presets">
                  {['SALE', 'DROP', 'FLASH', 'ARCHIVE', 'EXCLUSIVE'].map((preset) => {
                    const currentVal = String(
                      couponType === 'custom' ? customOfferTitle : marketingEyebrow || customOfferTitle || 'SALE'
                    )
                      .trim()
                      .toUpperCase();
                    return (
                      <button
                        key={preset}
                        type="button"
                        className={`admin-coupon-quick-chip ${currentVal === preset ? 'is-active' : ''}`}
                        onClick={() => {
                          if (couponType === 'custom') {
                            setCustomOfferTitle(preset);
                          } else {
                            setMarketingEyebrow(preset);
                            setCustomOfferTitle('');
                          }
                        }}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="admin-modal__footer">
            <button
              type="button"
              className="admin-btn admin-btn--outline"
              disabled={isSaving || isUploadingPromoImg}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="admin-btn admin-btn--black"
              disabled={isSaving || isUploadingPromoImg}
            >
              {isSaving
                ? 'Saving...'
                : isEdit
                ? 'Save Promotion Changes'
                : 'Publish Promotion'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
