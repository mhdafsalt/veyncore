'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { FiSearch, FiTrash2, FiX } from 'react-icons/fi';
import { computeInventorySummary } from '@/lib/inventoryUtils';
import { PROMOTION_TYPES, ALL_PROMOTION_TYPE_OPTIONS } from './promotionTypes';
import {
  PROMOTIONAL_TEMPLATES,
  PROMOTION_DISPLAY_MODES,
  FONT_STYLE_OPTIONS,
  LAYOUT_STYLE_OPTIONS,
  getTemplateById,
  getDefaultTemplateForPromotion,
  resolvePromotionDisplayMode,
  buildOfferDisplayProps,
  normalizeHex,
} from '@/lib/couponTemplates';
import { cleanupUnusedPromoImage } from '@/lib/promoImageUtils';
import PromoImageUploader from './PromoImageUploader';
import PromotionalOfferCard from '@/components/FloatingOffer/PromotionalOfferCard';

export const CUSTOM_OFFER_TEMPLATES = PROMOTIONAL_TEMPLATES.map((t) => ({
  id: t.id,
  label: t.name,
  title: t.defaultTitle,
  description: t.defaultDescription,
}));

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

function CollapsibleSection({
  stepNumber,
  title,
  subtitle,
  summaryBadge = '',
  isOpen,
  onToggle,
  testId = '',
  children,
}) {
  return (
    <section
      className="admin-coupon-section-card admin-coupon-section-card--collapsible"
      data-testid={testId || undefined}
    >
      <button
        type="button"
        className="admin-coupon-section-toggle"
        onClick={onToggle}
        aria-expanded={isOpen}
      >
        <div className="admin-coupon-section-head" style={{ margin: 0 }}>
          <span className="admin-coupon-step-num">{stepNumber}</span>
          <div>
            <h3 className="admin-coupon-section-title">{title}</h3>
            {subtitle ? <p className="admin-coupon-section-sub">{subtitle}</p> : null}
          </div>
        </div>
        <div className="admin-coupon-section-toggle__right">
          {summaryBadge ? (
            <span className="admin-coupon-section-summary">{summaryBadge}</span>
          ) : null}
          <span className="admin-coupon-section-chevron" aria-hidden="true">
            {isOpen ? '▾' : '▸'}
          </span>
        </div>
      </button>

      {isOpen ? <div className="admin-coupon-section-body">{children}</div> : null}
    </section>
  );
}

export default function CouponModal({
  isOpen,
  onClose,
  isEdit = false,
  couponData = null,
  initialCouponType = 'percentage',
  activeFloatingCoupon = null,
  subcategories = [],
  products = [],
  onSubmit,
  isSaving = false,
}) {
  // Collapsible section states (Sections 1-5 open; Section 6 Advanced collapsed by default)
  const [openSections, setOpenSections] = useState({
    offerDetails: true,
    discountConfig: true,
    eligibility: true,
    usageValidity: true,
    promotionalDisplay: true,
    advancedSettings: false,
  });

  const toggleSection = (key) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // 1. Offer Details
  const [applicationMode, setApplicationMode] = useState('code');
  const [code, setCode] = useState('');
  const [couponType, setCouponType] = useState('percentage');
  const [customOfferTitle, setCustomOfferTitle] = useState('');
  const [customOfferDescription, setCustomOfferDescription] = useState('');
  const [marketingEyebrow, setMarketingEyebrow] = useState('');

  // 2. Discount Configuration
  const [discountType, setDiscountType] = useState('percentage');
  const [discountValue, setDiscountValue] = useState('15');
  const [maxDiscountType, setMaxDiscountType] = useState('fixed');
  const [maxDiscountAmount, setMaxDiscountAmount] = useState('');
  const [minOrderValue, setMinOrderValue] = useState('');
  const [shippingRegions, setShippingRegions] = useState('all');

  // 2a. BOGO Config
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

  // 2b. Tiered Config
  const [tierBasis, setTierBasis] = useState('quantity');
  const [tierScope, setTierScope] = useState('all');
  const [tiers, setTiers] = useState([
    { minThreshold: '2', discountType: 'percentage', discountValue: '10', maxDiscountAmount: '', label: 'Buy 2 Save 10%' },
    { minThreshold: '3', discountType: 'percentage', discountValue: '15', maxDiscountAmount: '', label: 'Buy 3 Save 15%' },
    { minThreshold: '5', discountType: 'percentage', discountValue: '25', maxDiscountAmount: '', label: 'Buy 5 Save 25%' },
  ]);

  // 3. Eligibility
  const [productScope, setProductScope] = useState('all'); // 'all' | 'category' | 'products' | 'both'
  const [targetMainCategory, setTargetMainCategory] = useState('VEYN-SELECTS');
  const [selectedCategories, setSelectedCategories] = useState([]);
  const [selectedProducts, setSelectedProducts] = useState([]);
  const [productSearch, setProductSearch] = useState('');
  const [isProductDropdownOpen, setIsProductDropdownOpen] = useState(false);
  const [firstOrderOnly, setFirstOrderOnly] = useState(false);
  const [allowedCustomerPhonesText, setAllowedCustomerPhonesText] = useState('');

  // 4. Usage & Validity
  const [status, setStatus] = useState('active');
  const [startDate, setStartDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [usageLimit, setUsageLimit] = useState('');
  const [perCustomerLimit, setPerCustomerLimit] = useState('');

  // 5. Promotional Display (Single mutually exclusive displayMode: 'off' | 'upto' | 'custom')
  const [displayMode, setDisplayMode] = useState('off');
  const [customDisplayText, setCustomDisplayText] = useState('');
  const [showMainHeading, setShowMainHeading] = useState(true);
  const [showSecondaryHeading, setShowSecondaryHeading] = useState(false);
  const [secondaryHeading, setSecondaryHeading] = useState('');
  const [showDiscountValue, setShowDiscountValue] = useState(true);
  const [eligibleCollectionLabel, setEligibleCollectionLabel] = useState('');
  const [showAdditionalText, setShowAdditionalText] = useState(true);
  const [showDescription, setShowDescription] = useState(true);
  const [showMaxCap, setShowMaxCap] = useState(false);
  const [showConditionPills, setShowConditionPills] = useState(true);
  const [showFooterText, setShowFooterText] = useState(false);
  const [footerText, setFooterText] = useState('');

  // 5b. Storefront Visibility & Poster Design Studio
  const [showAsFloatingOffer, setShowAsFloatingOffer] = useState(false);
  const [customOfferTemplate, setCustomOfferTemplate] = useState('veyncore_signature');
  const [designBgColor, setDesignBgColor] = useState('');
  const [designAccentColor, setDesignAccentColor] = useState('');
  const [designTextColor, setDesignTextColor] = useState('');
  const [designFontStyle, setDesignFontStyle] = useState('');
  const [designLayoutStyle, setDesignLayoutStyle] = useState('');
  const [designPromoImage, setDesignPromoImage] = useState('');
  const [designPromoImagePublicId, setDesignPromoImagePublicId] = useState('');
  const [designPromoImageDisplayMode, setDesignPromoImageDisplayMode] = useState('template');
  const [designPromoImageWidth, setDesignPromoImageWidth] = useState(0);
  const [designPromoImageHeight, setDesignPromoImageHeight] = useState(0);
  const [designPromoImageSize, setDesignPromoImageSize] = useState(0);
  const [designPromoImageFilename, setDesignPromoImageFilename] = useState('');
  const [showDesignCustomizer, setShowDesignCustomizer] = useState(false);
  const [templateTouchedByAdmin, setTemplateTouchedByAdmin] = useState(false);
  const [isUploadingPromoImg, setIsUploadingPromoImg] = useState(false);
  const [promoUploadStatus, setPromoUploadStatus] = useState('');
  const [promoUploadError, setPromoUploadError] = useState('');
  const [previewViewport, setPreviewViewport] = useState('desktop');

  // 6. Advanced Settings
  const [priority, setPriority] = useState('0');
  const [allowStacking, setAllowStacking] = useState(false);
  const [stackableWithAutoPromo, setStackableWithAutoPromo] = useState(false);

  const savedPromoPublicIdRef = useRef('');
  const sessionUploadedPublicIdsRef = useRef([]);
  const lastInitKeyRef = useRef('');
  const [validationError, setValidationError] = useState('');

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

  // Populate modal cleanly on open / edit target switch
  useEffect(() => {
    if (!isOpen) {
      lastInitKeyRef.current = '';
      return;
    }

    const resolvedInitialType = ALL_PROMOTION_TYPE_OPTIONS.some((t) => t.value === initialCouponType)
      ? initialCouponType
      : 'percentage';
    const initKey =
      isEdit && couponData ? `edit:${couponData._id}` : `create:${resolvedInitialType}`;
    const isFirstInit = lastInitKeyRef.current !== initKey;
    if (!isFirstInit) {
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

    // Always keep Advanced Settings collapsed by default on modal open (Phase 4 requirement)
    setOpenSections({
      offerDetails: true,
      discountConfig: true,
      eligibility: true,
      usageValidity: true,
      promotionalDisplay: true,
      advancedSettings: false,
    });

    if (isEdit && couponData) {
      const cType = ALL_PROMOTION_TYPE_OPTIONS.some((t) => t.value === couponData.couponType)
        ? couponData.couponType
        : 'cart_value';

      const resolvedDiscountType =
        cType === 'free_shipping'
          ? 'free_shipping'
          : ['percentage', 'fixed', 'free_shipping', 'none'].includes(couponData.discountType)
          ? couponData.discountType
          : cType === 'fixed'
          ? 'fixed'
          : 'percentage';

      setApplicationMode(couponData.applicationMode === 'automatic' ? 'automatic' : 'code');
      setCode(couponData.code || '');
      setCouponType(cType);
      setDiscountType(resolvedDiscountType);
      setDiscountValue(
        resolvedDiscountType === 'free_shipping' || resolvedDiscountType === 'none'
          ? '0'
          : String(couponData.discountValue ?? '15')
      );
      setShippingRegions(couponData.shippingConfig?.applicableRegions || 'all');
      setCustomOfferTitle(String(couponData.customOfferTitle || '').trim());
      setCustomOfferDescription(String(couponData.customOfferDescription || '').trim());
      setMarketingEyebrow(String(couponData.marketingEyebrow || '').trim());
      setEligibleCollectionLabel(String(couponData.eligibleCollectionLabel || '').trim());
      setTemplateTouchedByAdmin(true);

      const mc =
        couponData.marketingConfig && typeof couponData.marketingConfig === 'object'
          ? couponData.marketingConfig
          : {};
      const resolvedMode = resolvePromotionDisplayMode(couponData);
      setDisplayMode(resolvedMode);
      setShowMainHeading(mc.showMainHeading === undefined ? true : Boolean(mc.showMainHeading));
      setShowSecondaryHeading(Boolean(mc.showSecondaryHeading));
      setSecondaryHeading(String(mc.secondaryHeading || '').trim());
      setShowDiscountValue(mc.showDiscountValue === undefined ? true : Boolean(mc.showDiscountValue));
      setCustomDisplayText(
        String(
          mc.customDisplayText ||
            (mc.displayFormat === 'save_fixed'
              ? `SAVE ₹${Math.round(Number(couponData.discountValue) || 0).toLocaleString('en-IN')}`
              : '')
        ).trim()
      );
      setShowAdditionalText(mc.showAdditionalText === undefined ? true : Boolean(mc.showAdditionalText));
      setShowDescription(mc.showDescription === undefined ? true : Boolean(mc.showDescription));
      setShowMaxCap(Boolean(mc.showMaxCap));
      setShowConditionPills(mc.showConditionPills === undefined ? true : Boolean(mc.showConditionPills));
      setShowFooterText(Boolean(mc.showFooterText));
      setFooterText(String(mc.footerText || '').trim());

      const capNum = Number(couponData.maxDiscountAmount) || 0;
      const resolvedCapType =
        couponData.maxDiscountType || (capNum > 100 ? 'fixed' : capNum > 0 ? 'percentage' : 'fixed');
      setMaxDiscountType(resolvedCapType);
      setMaxDiscountAmount(capNum > 0 ? String(capNum) : '');

      setMinOrderValue(
        couponData.minOrderValue !== undefined &&
          couponData.minOrderValue !== null &&
          Number(couponData.minOrderValue) > 0
          ? String(couponData.minOrderValue)
          : ''
      );
      setFirstOrderOnly(Boolean(couponData.firstOrderOnly || cType === 'first_order'));
      setAllowStacking(Boolean(couponData.allowStacking));
      setStackableWithAutoPromo(Boolean(couponData.stackableWithAutoPromo));
      setPriority(String(couponData.priority ?? 0));

      const initCats =
        Array.isArray(couponData.targetCategories) && couponData.targetCategories.length > 0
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

      const prodList =
        Array.isArray(couponData.targetProducts) && couponData.targetProducts.length > 0
          ? couponData.targetProducts
          : couponData.targetProduct
          ? [couponData.targetProduct]
          : (products || []).filter(
              (p) =>
                (couponData.targetProductIds || []).map(String).includes(String(p._id)) ||
                String(p._id) === String(couponData.targetProductId)
            );
      const validProdList = prodList.filter(Boolean);
      setSelectedProducts(validProdList);

      if (cType === 'category' || (initCats.length > 0 && validProdList.length === 0)) {
        setProductScope('category');
      } else if (cType === 'product' || (validProdList.length > 0 && initCats.length === 0)) {
        setProductScope('products');
      } else if (initCats.length > 0 && validProdList.length > 0) {
        setProductScope('both');
      } else {
        setProductScope('all');
      }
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

      const rawDesign = couponData.customOfferDesign || {};
      const resolvedTpl =
        getTemplateById(rawDesign.templateId || couponData.customOfferTemplate)?.id ||
        getDefaultTemplateForPromotion(cType, resolvedDiscountType);
      setCustomOfferTemplate(resolvedTpl);
      setDesignBgColor(rawDesign.bgColor || '');
      setDesignAccentColor(rawDesign.accentColor || '');
      setDesignTextColor(rawDesign.textColor || '');
      setDesignFontStyle(rawDesign.fontStyle || '');
      setDesignLayoutStyle(rawDesign.layoutStyle || '');
      const initImgUrl = String(rawDesign.promoImage || '').trim();
      const initImgPublicId = String(rawDesign.promoImagePublicId || '').trim();
      const initImgMode =
        rawDesign.promoImageDisplayMode &&
        ['template', 'background', 'artwork'].includes(rawDesign.promoImageDisplayMode)
          ? rawDesign.promoImageDisplayMode
          : initImgUrl
          ? 'background'
          : 'template';
      setDesignPromoImage(initImgUrl);
      setDesignPromoImagePublicId(initImgPublicId);
      setDesignPromoImageDisplayMode(initImgMode);
      setDesignPromoImageWidth(Number(rawDesign.promoImageWidth) || 0);
      setDesignPromoImageHeight(Number(rawDesign.promoImageHeight) || 0);
      setDesignPromoImageSize(Number(rawDesign.promoImageSize) || 0);
      setDesignPromoImageFilename(String(rawDesign.promoImageFilename || '').trim());
      setPromoUploadError('');
      setPromoUploadStatus('');
      savedPromoPublicIdRef.current = initImgPublicId;
      sessionUploadedPublicIdsRef.current = [];
      setShowDesignCustomizer(
        Boolean(
          rawDesign.bgColor ||
            rawDesign.accentColor ||
            rawDesign.textColor ||
            rawDesign.fontStyle ||
            rawDesign.layoutStyle ||
            initImgUrl
        )
      );
    } else {
      // Fresh Create Defaults cleanly tuned to the chosen promotion type card
      const defaultDiscType =
        resolvedInitialType === 'fixed'
          ? 'fixed'
          : resolvedInitialType === 'free_shipping'
          ? 'free_shipping'
          : resolvedInitialType === 'custom'
          ? 'none'
          : 'percentage';
      const isAutoDefault = resolvedInitialType === 'bogo' || resolvedInitialType === 'tiered';
      const defaultTplId = getDefaultTemplateForPromotion(resolvedInitialType, defaultDiscType);
      const defaultTplObj = getTemplateById(defaultTplId) || PROMOTIONAL_TEMPLATES[0];

      setApplicationMode(isAutoDefault ? 'automatic' : 'code');
      setCode('');
      setCouponType(resolvedInitialType);
      setDiscountType(defaultDiscType);
      setDiscountValue(
        defaultDiscType === 'fixed'
          ? '200'
          : defaultDiscType === 'free_shipping' || defaultDiscType === 'none'
          ? '0'
          : '15'
      );
      setShippingRegions('all');
      setMaxDiscountType('fixed');
      setMaxDiscountAmount('');
      setMinOrderValue('');
      setFirstOrderOnly(resolvedInitialType === 'first_order');
      setAllowStacking(false);
      setStackableWithAutoPromo(false);
      setPriority('0');
      setProductScope(
        resolvedInitialType === 'category'
          ? 'category'
          : resolvedInitialType === 'product'
          ? 'products'
          : 'all'
      );
      setTargetMainCategory('VEYN-SELECTS');
      setSelectedCategories([]);
      setSelectedProducts([]);
      setProductSearch('');
      setIsProductDropdownOpen(false);
      setCustomOfferTitle(resolvedInitialType === 'custom' ? defaultTplObj.defaultTitle : '');
      setCustomOfferDescription(
        resolvedInitialType === 'custom' ? defaultTplObj.defaultDescription : ''
      );
      setMarketingEyebrow('');
      setEligibleCollectionLabel('');
      setDisplayMode(
        resolvedInitialType === 'tiered'
          ? 'upto'
          : resolvedInitialType === 'custom'
          ? 'custom'
          : 'off'
      );
      setShowMainHeading(true);
      setShowSecondaryHeading(false);
      setSecondaryHeading('');
      setShowDiscountValue(true);
      setCustomDisplayText(resolvedInitialType === 'custom' ? 'SEASONAL DROP' : '');
      setShowAdditionalText(true);
      setShowDescription(true);
      setShowMaxCap(false);
      setShowConditionPills(true);
      setShowFooterText(false);
      setFooterText('');
      setTemplateTouchedByAdmin(false);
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
      setShowAsFloatingOffer(resolvedInitialType === 'custom');
      setCustomOfferTemplate(defaultTplId);
      setDesignBgColor('');
      setDesignAccentColor('');
      setDesignTextColor('');
      setDesignFontStyle('');
      setDesignLayoutStyle('');
      setDesignPromoImage('');
      setDesignPromoImagePublicId('');
      setDesignPromoImageDisplayMode('template');
      setDesignPromoImageWidth(0);
      setDesignPromoImageHeight(0);
      setDesignPromoImageSize(0);
      setDesignPromoImageFilename('');
      setPromoUploadError('');
      setPromoUploadStatus('');
      savedPromoPublicIdRef.current = '';
      sessionUploadedPublicIdsRef.current = [];
      setShowDesignCustomizer(false);
    }
  }, [isOpen, isEdit, couponData, initialCouponType, dynamicCategories, products, selectedCategories.length]);

  const handleModalCancel = () => {
    const unsavedIds = sessionUploadedPublicIdsRef.current || [];
    if (unsavedIds.length > 0) {
      unsavedIds.forEach((pubId) => {
        if (pubId && pubId !== savedPromoPublicIdRef.current) {
          void cleanupUnusedPromoImage(pubId, { couponId: couponData?._id || '' });
        }
      });
      sessionUploadedPublicIdsRef.current = [];
    }
    onClose?.();
  };

  // Escape key handler
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !isSaving && !isUploadingPromoImg) {
        handleModalCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSaving, isUploadingPromoImg, onClose, couponData?._id]);

  const handleSelectCouponType = (nextType) => {
    setCouponType(nextType);
    setValidationError('');

    if (nextType === 'fixed') {
      setDiscountType('fixed');
      if (Number(discountValue) <= 0 || discountType !== 'fixed') {
        setDiscountValue('200');
      }
      if (displayMode === 'custom') setDisplayMode('off');
    } else if (nextType === 'percentage') {
      setDiscountType('percentage');
      if (Number(discountValue) <= 0 || Number(discountValue) > 100) {
        setDiscountValue('15');
      }
      if (displayMode === 'custom') setDisplayMode('off');
    } else if (nextType === 'free_shipping') {
      setDiscountType('free_shipping');
      setDiscountValue('0');
      setMaxDiscountAmount('');
      setShowMaxCap(false);
      if (displayMode === 'upto') setDisplayMode('off');
    } else if (nextType === 'custom') {
      if (!customOfferTitle.trim()) {
        const tpl = getTemplateById(customOfferTemplate) || PROMOTIONAL_TEMPLATES[0];
        setCustomOfferTitle(tpl.defaultTitle);
        if (!customOfferDescription.trim()) {
          setCustomOfferDescription(tpl.defaultDescription);
        }
      }
      if (!customDisplayText.trim()) {
        setCustomDisplayText('SEASONAL DROP');
      }
      if (!isEdit) {
        setDiscountType('none');
        setDiscountValue('0');
        setDisplayMode('custom');
      }
    } else {
      if (discountType === 'free_shipping' || discountType === 'none') {
        setDiscountType('percentage');
        setDiscountValue('15');
      }
    }

    if (!isEdit) {
      setIsProductDropdownOpen(false);
      if (nextType === 'category') {
        setProductScope('category');
        setSelectedProducts([]);
      } else if (nextType === 'product') {
        setProductScope('products');
        setSelectedCategories([]);
      } else if (nextType === 'bogo' || nextType === 'tiered') {
        setApplicationMode('automatic');
      } else {
        setApplicationMode('code');
        setProductScope('all');
        setSelectedCategories([]);
        setSelectedProducts([]);
      }
      setFirstOrderOnly(nextType === 'first_order');
      if (nextType === 'tiered') {
        setDisplayMode('upto');
      }
      if (!templateTouchedByAdmin) {
        const resolvedDisc =
          nextType === 'fixed'
            ? 'fixed'
            : nextType === 'free_shipping'
            ? 'free_shipping'
            : 'percentage';
        setCustomOfferTemplate(getDefaultTemplateForPromotion(nextType, resolvedDisc));
      }
    } else {
      if (nextType === 'first_order') {
        setFirstOrderOnly(true);
      }
    }
  };

  const handleCustomBenefitChange = (nextBenefit) => {
    setDiscountType(nextBenefit);
    if (nextBenefit === 'none' || nextBenefit === 'free_shipping') {
      setDiscountValue('0');
      setMaxDiscountAmount('');
      setShowMaxCap(false);
      if (nextBenefit === 'free_shipping' && displayMode === 'upto') {
        setDisplayMode('off');
      }
    } else if (nextBenefit === 'fixed') {
      if (Number(discountValue) <= 0) setDiscountValue('200');
    } else if (nextBenefit === 'percentage') {
      if (Number(discountValue) <= 0 || Number(discountValue) > 100) setDiscountValue('15');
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

    setTemplateTouchedByAdmin(true);
    setCustomOfferTemplate(tpl.id);
    if (couponType === 'custom' && (!customOfferTitle.trim() || customOfferTitle === prevTitle)) {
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

  const handlePromoUploadStart = () => {
    setPromoUploadError('');
    setPromoUploadStatus('');
    setIsUploadingPromoImg(true);
  };

  const handlePromoUploadProgress = (pct) => {
    setPromoUploadStatus(`Uploading image (${pct}%)...`);
  };

  const handlePromoUploadSuccess = (asset) => {
    setIsUploadingPromoImg(false);
    setPromoUploadError('');
    setPromoUploadStatus('Uploaded cleanly');

    const prevPublicId = String(designPromoImagePublicId || '').trim();
    const nextPublicId = String(asset?.publicId || '').trim();

    if (nextPublicId && nextPublicId !== savedPromoPublicIdRef.current) {
      if (!sessionUploadedPublicIdsRef.current.includes(nextPublicId)) {
        sessionUploadedPublicIdsRef.current.push(nextPublicId);
      }
    }

    if (
      prevPublicId &&
      prevPublicId !== nextPublicId &&
      prevPublicId !== savedPromoPublicIdRef.current
    ) {
      sessionUploadedPublicIdsRef.current = sessionUploadedPublicIdsRef.current.filter(
        (id) => id !== prevPublicId
      );
      void cleanupUnusedPromoImage(prevPublicId, { couponId: couponData?._id || '' });
    }

    setDesignPromoImage(String(asset?.url || '').trim());
    setDesignPromoImagePublicId(nextPublicId);
    setDesignPromoImageWidth(Number(asset?.width) || 0);
    setDesignPromoImageHeight(Number(asset?.height) || 0);
    setDesignPromoImageSize(Number(asset?.size) || 0);
    setDesignPromoImageFilename(String(asset?.filename || '').trim());
    setDesignPromoImageDisplayMode((curr) =>
      curr === 'artwork' ? 'artwork' : 'background'
    );
  };

  const handlePromoUploadError = (message) => {
    setIsUploadingPromoImg(false);
    setPromoUploadStatus('');
    setPromoUploadError(message || 'Failed to upload promotional image.');
  };

  const handleRemovePromoImage = () => {
    const currentId = String(designPromoImagePublicId || '').trim();
    if (currentId && currentId !== savedPromoPublicIdRef.current) {
      sessionUploadedPublicIdsRef.current = sessionUploadedPublicIdsRef.current.filter(
        (id) => id !== currentId
      );
      void cleanupUnusedPromoImage(currentId, { couponId: couponData?._id || '' });
    }
    setDesignPromoImage('');
    setDesignPromoImagePublicId('');
    setDesignPromoImageWidth(0);
    setDesignPromoImageHeight(0);
    setDesignPromoImageSize(0);
    setDesignPromoImageFilename('');
    setDesignPromoImageDisplayMode('template');
    setPromoUploadStatus('');
    setPromoUploadError('');
  };

  const isQuantityPromo = couponType === 'bogo' || couponType === 'tiered';
  const isFreeShippingPromo =
    couponType === 'free_shipping' ||
    (couponType === 'custom' && discountType === 'free_shipping');
  const isNonDiscountCustom = couponType === 'custom' && discountType === 'none';

  const showCategorySection =
    couponType === 'category' ||
    (couponType === 'bogo' && bogoQualifyingScope === 'category') ||
    (couponType === 'tiered' && tierScope === 'category') ||
    (!isQuantityPromo &&
      !['category', 'product'].includes(couponType) &&
      (productScope === 'category' || productScope === 'both'));

  const showProductSection =
    couponType === 'product' ||
    (couponType === 'bogo' && bogoQualifyingScope === 'products') ||
    (couponType === 'tiered' && tierScope === 'products') ||
    (!isQuantityPromo &&
      !['category', 'product'].includes(couponType) &&
      (productScope === 'products' || productScope === 'both'));

  const activeTemplateObj = useMemo(
    () => getTemplateById(customOfferTemplate) || PROMOTIONAL_TEMPLATES[0],
    [customOfferTemplate]
  );

  // Live Preview Coupon Object (0ms synchronous sync — Single Source of Truth)
  const previewCoupon = useMemo(() => {
    const cleanNum = isQuantityPromo || isFreeShippingPromo || isNonDiscountCustom ? 0 : Number(discountValue) || 0;
    const cleanedCode = String(code || '').trim().toUpperCase();
    return {
      code:
        cleanedCode ||
        (applicationMode === 'automatic' ? 'AUTO PROMO' : 'CODE PENDING'),
      couponType,
      targetCategories: showCategorySection ? selectedCategories : [],
      targetProductIds: showProductSection ? selectedProducts.map((p) => p._id) : [],
      applicationMode,
      marketingEyebrow,
      marketingOffLabel: displayMode === 'upto' ? '' : 'OFF',
      eligibleCollectionLabel,
      marketingDisplayStyle: displayMode === 'upto' ? 'upto' : 'flat',
      marketingConfig: {
        showMainHeading,
        showSecondaryHeading,
        secondaryHeading,
        displayMode,
        showUpTo: displayMode === 'upto',
        displayFormat: displayMode === 'custom' ? 'custom_text' : '',
        showDiscountValue,
        customDisplayText,
        showSuffix: displayMode === 'off',
        showAdditionalText,
        showDescription,
        showMaxCap,
        showConditionPills,
        showFooterText,
        footerText,
      },
      customOfferTitle,
      customOfferDescription,
      customOfferTemplate,
      customOfferDesign: {
        templateId: customOfferTemplate,
        bgColor: designBgColor,
        accentColor: designAccentColor,
        textColor: designTextColor,
        fontStyle: designFontStyle,
        layoutStyle: designLayoutStyle,
        promoImage: designPromoImage,
        promoImagePublicId: designPromoImagePublicId,
        promoImageDisplayMode: designPromoImage ? designPromoImageDisplayMode : 'template',
        promoImageWidth: designPromoImageWidth,
        promoImageHeight: designPromoImageHeight,
        promoImageSize: designPromoImageSize,
        promoImageFilename: designPromoImageFilename,
      },
      discountType,
      discountValue: cleanNum,
      shippingConfig: { applicableRegions: shippingRegions },
      minOrderValue: Number(minOrderValue) || 0,
      maxDiscountAmount:
        !isQuantityPromo && !isFreeShippingPromo && !isNonDiscountCustom && maxDiscountAmount
          ? Number(maxDiscountAmount)
          : null,
      maxDiscountType: discountType === 'fixed' ? 'fixed' : maxDiscountType,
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
    marketingEyebrow,
    eligibleCollectionLabel,
    displayMode,
    showMainHeading,
    showSecondaryHeading,
    secondaryHeading,
    showDiscountValue,
    customDisplayText,
    showAdditionalText,
    showDescription,
    showMaxCap,
    showConditionPills,
    showFooterText,
    footerText,
    customOfferTitle,
    customOfferDescription,
    customOfferTemplate,
    designBgColor,
    designAccentColor,
    designTextColor,
    designFontStyle,
    designLayoutStyle,
    designPromoImage,
    designPromoImagePublicId,
    designPromoImageDisplayMode,
    designPromoImageWidth,
    designPromoImageHeight,
    designPromoImageSize,
    designPromoImageFilename,
    discountType,
    discountValue,
    shippingRegions,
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
    isQuantityPromo,
    isFreeShippingPromo,
    isNonDiscountCustom,
    showCategorySection,
    showProductSection,
    selectedCategories,
    selectedProducts,
    expiryDate,
  ]);

  const previewEligibleCount = useMemo(() => {
    if (showProductSection && selectedProducts.length > 0) {
      const pickedIds = new Set(selectedProducts.map((p) => String(p._id)));
      return activeProducts.filter((p) => pickedIds.has(String(p._id))).length;
    }
    if (showCategorySection && selectedCategories.length > 0) {
      const slugs = new Set(selectedCategories.map((c) => toSlug(c.categorySlug || c.categoryName)));
      return activeProducts.filter((p) => slugs.has(toSlug(p.subCategory || p.fit || ''))).length;
    }
    return activeProducts.length;
  }, [activeProducts, showProductSection, selectedProducts, showCategorySection, selectedCategories]);

  const previewCategory =
    (couponType === 'category' || showCategorySection) && selectedCategories[0]
      ? {
          mainCategory: selectedCategories[0].mainCategory,
          name: selectedCategories[0].categoryName,
          slug: selectedCategories[0].categorySlug,
          collectionUrl:
            selectedCategories[0].mainCategory === 'VEYN-OBJECTS'
              ? '/collections/objects-drops'
              : '/collections/all-drops',
        }
      : null;

  const previewProduct =
    (couponType === 'product' || showProductSection) && selectedProducts[0]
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
    () => buildOfferDisplayProps(previewCoupon, previewCategory, null),
    [previewCoupon, previewCategory]
  );

  // Determine available Display Modes for the active promotion type (must execute unconditionally above early return)
  const availableDisplayModes = useMemo(() => {
    if (isFreeShippingPromo || isNonDiscountCustom || couponType === 'bogo') {
      return PROMOTION_DISPLAY_MODES.filter((m) => m.id !== 'upto');
    }
    return PROMOTION_DISPLAY_MODES;
  }, [isFreeShippingPromo, isNonDiscountCustom, couponType]);

  if (!isOpen) return null;

  const anotherFloatingActive =
    activeFloatingCoupon &&
    (!isEdit || String(activeFloatingCoupon._id) !== String(couponData?._id));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setValidationError('');

    const cleanCode = code.trim().toUpperCase();
    if (applicationMode === 'code' && !cleanCode) {
      setValidationError('Please enter a promotion code (or switch Activation Method to Automatic).');
      return;
    }
    if (cleanCode && /\s/.test(cleanCode)) {
      setValidationError('Promotion code cannot contain spaces.');
      return;
    }

    if (!isQuantityPromo && !isFreeShippingPromo && !isNonDiscountCustom) {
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

    if (showCategorySection && selectedCategories.length === 0) {
      setValidationError('Select at least one eligible category.');
      return;
    }
    if (showProductSection && selectedProducts.length === 0) {
      setValidationError('Select at least one eligible product.');
      return;
    }
    if (couponType === 'cart_value' && (!minOrderValue || Number(minOrderValue) <= 0)) {
      setValidationError('Minimum cart subtotal is required for Cart Discount coupons.');
      return;
    }
    if (couponType === 'custom' && customOfferTitle.trim().length < 2) {
      setValidationError('Promotion name / headline (min 2 chars) is required for Custom Promotions.');
      return;
    }
    if (displayMode === 'custom' && !customDisplayText.trim()) {
      setValidationError('Please enter Custom Display Text for Custom display mode.');
      return;
    }
    if (hasModalNumericClaim(customOfferTitle) || hasModalNumericClaim(marketingEyebrow)) {
      setValidationError(
        'Main heading / promotion name cannot contain unverified % or ₹ figures. Use Custom Display Mode for custom hero text.'
      );
      return;
    }
    if (hasModalNumericClaim(eligibleCollectionLabel)) {
      setValidationError(
        'Additional badge cannot contain numeric % or ₹ figures. Describe scope only (e.g. "ON ALL SHADES").'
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

    const effectiveSubmitDiscountType =
      couponType === 'free_shipping'
        ? 'free_shipping'
        : couponType === 'fixed'
        ? 'fixed'
        : discountType;
    const effectiveMinOrderValue = minOrderValue !== '' ? Number(minOrderValue) : 0;
    const effectiveFirstOrderOnly = couponType === 'first_order' || Boolean(firstOrderOnly);
    const hasCapAllowed =
      !isQuantityPromo && !isFreeShippingPromo && !isNonDiscountCustom && maxDiscountAmount !== '';

    const payload = {
      code: cleanCode,
      applicationMode,
      couponType,
      discountType: effectiveSubmitDiscountType,
      discountValue:
        isQuantityPromo || isFreeShippingPromo || isNonDiscountCustom ? 0 : Number(discountValue),
      shippingConfig: { applicableRegions: shippingRegions },
      minOrderValue: effectiveMinOrderValue,
      maxDiscountAmount: hasCapAllowed ? Number(maxDiscountAmount) : null,
      maxDiscountType: hasCapAllowed
        ? effectiveSubmitDiscountType === 'fixed'
          ? 'fixed'
          : maxDiscountType
        : '',
      firstOrderOnly: effectiveFirstOrderOnly,
      allowStacking: Boolean(allowStacking),
      stackableWithAutoPromo: Boolean(stackableWithAutoPromo),
      priority: Number(priority) || 0,
      marketingHeadline: '',
      marketingEyebrow: marketingEyebrow.trim(),
      marketingOffLabel: displayMode === 'upto' ? '' : 'OFF',
      eligibleCollectionLabel: eligibleCollectionLabel.trim(),
      marketingDisplayStyle: displayMode === 'upto' ? 'upto' : 'flat',
      marketingConfig: {
        showMainHeading,
        showSecondaryHeading,
        secondaryHeading: secondaryHeading.trim(),
        displayMode,
        showUpTo: displayMode === 'upto',
        displayFormat: displayMode === 'custom' ? 'custom_text' : '',
        showDiscountValue,
        customDisplayText: customDisplayText.trim(),
        showSuffix: displayMode === 'off',
        showAdditionalText,
        showDescription,
        showMaxCap:
          hasCapAllowed && Number(maxDiscountAmount) > 0 ? showMaxCap : false,
        showConditionPills,
        showFooterText,
        footerText: footerText.trim(),
      },
      customOfferTitle: couponType === 'custom' ? customOfferTitle.trim() : '',
      customOfferDescription: customOfferDescription.trim(),
      targetCategories: showCategorySection
        ? selectedCategories.map(({ mainCategory, categoryId, categorySlug, categoryName }) => ({
            mainCategory,
            categoryId,
            categorySlug,
            categoryName,
          }))
        : [],
      targetMainCategory:
        showCategorySection && selectedCategories[0] ? selectedCategories[0].mainCategory : '',
      targetCategoryId:
        showCategorySection && selectedCategories[0] ? selectedCategories[0].categoryId : '',
      targetCategorySlug:
        showCategorySection && selectedCategories[0] ? selectedCategories[0].categorySlug : '',
      targetCategoryName:
        showCategorySection && selectedCategories[0] ? selectedCategories[0].categoryName : '',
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
      customOfferTemplate,
      customOfferDesign: {
        templateId: customOfferTemplate,
        bgColor: designBgColor,
        accentColor: designAccentColor,
        textColor: designTextColor,
        fontStyle: designFontStyle,
        layoutStyle: designLayoutStyle,
        promoImage: designPromoImage,
        promoImagePublicId: designPromoImagePublicId,
        promoImageDisplayMode: designPromoImage ? designPromoImageDisplayMode : 'template',
        promoImageWidth: designPromoImageWidth,
        promoImageHeight: designPromoImageHeight,
        promoImageSize: designPromoImageSize,
        promoImageFilename: designPromoImageFilename,
      },
    };

    const res = await onSubmit(payload);
    if (res && res.success === false) {
      setValidationError(res.message || 'Failed to save promotion.');
      return;
    }

    const leftovers = (sessionUploadedPublicIdsRef.current || []).filter(
      (pubId) => pubId && pubId !== designPromoImagePublicId && pubId !== savedPromoPublicIdRef.current
    );
    leftovers.forEach((pubId) => {
      void cleanupUnusedPromoImage(pubId, { couponId: couponData?._id || '' });
    });
    sessionUploadedPublicIdsRef.current = [];
  };

  const selectedPromoMeta =
    ALL_PROMOTION_TYPE_OPTIONS.find((t) => t.value === couponType) || PROMOTION_TYPES[0];
  const SelectedPromoIcon = selectedPromoMeta.Icon;

  // Renderers
  const renderCategorySelectorBlock = () => (
    <div className="admin-form-group">
      <div className="admin-coupon-row" style={{ marginBottom: 8 }}>
        <label className="admin-form-label" style={{ margin: 0 }}>
          Eligible Categories ({selectedCategories.length} selected) *
        </label>
        <select
          className="admin-form-select"
          aria-label="Main Collection"
          style={{ maxWidth: 190 }}
          value={targetMainCategory}
          onChange={(e) => setTargetMainCategory(e.target.value)}
        >
          <option value="VEYN-SELECTS">VEYN-SELECTS</option>
          <option value="VEYN-OBJECTS">VEYN-OBJECTS</option>
          <option value="ALL">ALL SECTIONS</option>
        </select>
      </div>
      {selectedCategories.length > 0 && (
        <div className="admin-coupon-selected-tags" aria-label="Selected categories">
          {selectedCategories.map((c) => (
            <button
              key={`picked-${c.key}`}
              type="button"
              className="admin-coupon-chip is-selected"
              onClick={() => toggleCategoryTarget(c)}
              title="Remove category"
            >
              <span>
                {c.mainCategory === 'VEYN-OBJECTS' ? 'OBJ' : 'SEL'} · {c.categoryName}
              </span>
              <FiX size={12} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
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
  );

  const renderProductSelectorBlock = () => (
    <div className="admin-form-group">
      <div className="admin-coupon-row" style={{ marginBottom: 6 }}>
        <label className="admin-form-label" htmlFor="coupon-product-search-input" style={{ margin: 0 }}>
          Eligible Products ({selectedProducts.length} selected) *
        </label>
        {isProductDropdownOpen && (
          <button
            type="button"
            className="admin-coupon-inline-link-btn"
            onClick={() => setIsProductDropdownOpen(false)}
          >
            Done browsing
          </button>
        )}
      </div>

      {selectedProducts.length > 0 && (
        <div className="admin-coupon-selected-products-grid" aria-label="Selected products">
          {selectedProducts.map((p) => {
            const thumb = p.thumbnail || (Array.isArray(p.images) ? p.images[0] : '');
            return (
              <div key={p._id} className="admin-coupon-selected-product-card">
                <div className="admin-coupon-selected-product__left">
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={p.title || 'Selected product'}
                      className="admin-coupon-selected-product__thumb"
                    />
                  ) : null}
                  <div className="admin-coupon-selected-product__copy">
                    <span className="admin-coupon-selected-product__title">{p.title}</span>
                    <span className="admin-coupon-selected-product__meta">
                      ₹{Number(p.price || 0).toLocaleString('en-IN')}
                      {p.subCategory ? ` · ${p.subCategory}` : ''}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="admin-coupon-selected-product__remove"
                  onClick={() => toggleProductTarget(p)}
                  aria-label={`Remove ${p.title}`}
                  title={`Remove ${p.title}`}
                >
                  <FiX size={14} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="admin-coupon-product-search-wrap">
        <FiSearch size={14} className="admin-coupon-product-search-icon" aria-hidden="true" />
        <input
          id="coupon-product-search-input"
          type="text"
          className="admin-form-input admin-coupon-product-search-input"
          placeholder="Search products by title, handle, or category..."
          value={productSearch}
          onClick={() => setIsProductDropdownOpen(true)}
          onFocus={() => setIsProductDropdownOpen(true)}
          onChange={(e) => {
            setProductSearch(e.target.value);
            setIsProductDropdownOpen(true);
          }}
        />
      </div>

      {isProductDropdownOpen && (
        <div className="admin-coupon-product-list">
          {filteredProducts.length > 0 ? (
            filteredProducts.map((p) => {
              const isPicked = selectedProducts.some((x) => String(x._id) === String(p._id));
              const thumb = p.thumbnail || (Array.isArray(p.images) ? p.images[0] : '');
              return (
                <button
                  key={p._id}
                  type="button"
                  className={`admin-coupon-product-item ${isPicked ? 'is-selected' : ''}`}
                  onClick={() => toggleProductTarget(p)}
                >
                  <span className="admin-coupon-product-item__main">
                    {thumb ? (
                      <img
                        src={thumb}
                        alt=""
                        className="admin-coupon-product-item__thumb"
                      />
                    ) : null}
                    <span>{p.title}</span>
                  </span>
                  <span style={{ color: '#64748b', fontSize: 11, whiteSpace: 'nowrap' }}>
                    ₹{Number(p.price || 0).toLocaleString('en-IN')} · {isPicked ? 'Selected ✓' : 'Add'}
                  </span>
                </button>
              );
            })
          ) : (
            <div className="admin-coupon-product-empty">No matching in-stock products found.</div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div
      className="admin-modal-backdrop"
      onClick={() => {
        if (!isSaving && !isUploadingPromoImg) handleModalCancel();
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
              Configure verified discount rules on the left; live customer display syncs immediately on the right.
            </p>
          </div>
          <button
            type="button"
            className="admin-modal__close"
            disabled={isSaving || isUploadingPromoImg}
            onClick={handleModalCancel}
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>

        <form className="admin-coupon-modal-form" onSubmit={handleSubmit}>
          <div className="admin-coupon-modal-body admin-coupon-modal-body--designer">
            {/* LEFT: 6 Clean Collapsible Configuration Sections */}
            <div className="admin-coupon-form-column">
              {validationError && <div className="admin-coupon-error">{validationError}</div>}

              <div className="admin-promo-active-banner" aria-live="polite">
                <div className="admin-promo-active-banner__left">
                  <span className="admin-promo-active-banner__icon" aria-hidden="true">
                    <SelectedPromoIcon size={15} />
                  </span>
                  <div className="admin-promo-active-banner__copy">
                    <span className="admin-promo-active-banner__kicker">PROMOTION TYPE</span>
                    <strong className="admin-promo-active-banner__title">
                      {selectedPromoMeta.title}
                    </strong>
                  </div>
                </div>
                <select
                  id="coupon-promotion-type-select"
                  className="admin-promo-active-banner__select"
                  aria-label="Promotion type"
                  value={couponType}
                  onChange={(e) => handleSelectCouponType(e.target.value)}
                >
                  {ALL_PROMOTION_TYPE_OPTIONS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </div>

              {/* 1. OFFER DETAILS */}
              <CollapsibleSection
                stepNumber="1"
                title="Offer Details"
                subtitle="Promotion name, coupon code, activation method, and description."
                summaryBadge={code ? code.toUpperCase() : applicationMode === 'automatic' ? 'Auto' : 'Draft'}
                isOpen={openSections.offerDetails}
                onToggle={() => toggleSection('offerDetails')}
                testId="section-offer-details"
              >
                <div className="admin-coupon-row">
                  <div className="admin-form-group">
                    <label className="admin-form-label" htmlFor="coupon-activation-method-select">
                      Activation Method *
                    </label>
                    <select
                      id="coupon-activation-method-select"
                      className="admin-form-select"
                      value={applicationMode}
                      onChange={(e) => setApplicationMode(e.target.value)}
                    >
                      <option value="code">Coupon Code (Customer enters at checkout)</option>
                      <option value="automatic">Automatic Promotion (Auto-applied)</option>
                    </select>
                  </div>

                  <div className="admin-form-group">
                    <label className="admin-form-label" htmlFor="coupon-code-input">
                      {applicationMode === 'automatic' ? 'Internal Reference Code' : 'Coupon Code *'}
                    </label>
                    <input
                      id="coupon-code-input"
                      type="text"
                      className="admin-form-input"
                      style={{ textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.06em' }}
                      value={code}
                      onChange={(e) => setCode(e.target.value.toUpperCase())}
                      placeholder={applicationMode === 'automatic' ? 'Auto-generated if blank' : 'e.g. VEYN15'}
                      maxLength={32}
                      required={applicationMode === 'code'}
                    />
                  </div>
                </div>

                <div className="admin-coupon-row">
                  <div className="admin-form-group">
                    <label className="admin-form-label" htmlFor="coupon-offer-name-input">
                      {couponType === 'custom' ? 'Promotion Name / Main Heading *' : 'Promotion Name / Heading (Optional)'}
                    </label>
                    <input
                      id="coupon-offer-name-input"
                      type="text"
                      className="admin-form-input"
                      value={couponType === 'custom' ? customOfferTitle : marketingEyebrow}
                      onChange={(e) => {
                        if (couponType === 'custom') {
                          setCustomOfferTitle(e.target.value);
                        } else {
                          setMarketingEyebrow(e.target.value);
                        }
                      }}
                      placeholder={couponType === 'custom' ? 'e.g. ARCHIVE DROP' : 'e.g. SALE, DROP, EXCLUSIVE'}
                      maxLength={80}
                      required={couponType === 'custom'}
                    />
                  </div>

                  <div className="admin-form-group">
                    <label className="admin-form-label" htmlFor="coupon-promo-description-input">
                      Promotional Description (Optional)
                    </label>
                    <input
                      id="coupon-promo-description-input"
                      type="text"
                      className="admin-form-input"
                      value={customOfferDescription}
                      onChange={(e) => setCustomOfferDescription(e.target.value)}
                      placeholder="Short note explaining the offer to customers"
                      maxLength={240}
                    />
                  </div>
                </div>
              </CollapsibleSection>

              {/* 2. DISCOUNT CONFIGURATION */}
              <CollapsibleSection
                stepNumber="2"
                title="Discount Configuration"
                subtitle={selectedPromoMeta.description}
                summaryBadge={previewDisplayProps.fullHeadlineLabel}
                isOpen={openSections.discountConfig}
                onToggle={() => toggleSection('discountConfig')}
                testId="section-discount-config"
              >
                {couponType === 'custom' && (
                  <div className="admin-form-group">
                    <label className="admin-form-label" htmlFor="coupon-custom-benefit-select">
                      Campaign Benefit Behavior
                    </label>
                    <select
                      id="coupon-custom-benefit-select"
                      className="admin-form-select"
                      value={discountType}
                      onChange={(e) => handleCustomBenefitChange(e.target.value)}
                    >
                      <option value="none">Informational / Custom Promotional Offer (No Price Deduction)</option>
                      <option value="percentage">Percentage Discount (% OFF Cart/Eligible)</option>
                      <option value="fixed">Fixed Amount Discount (₹ OFF Cart/Eligible)</option>
                      <option value="free_shipping">Free Shipping Benefit (Waives Shipping Charge)</option>
                    </select>
                  </div>
                )}

                {isFreeShippingPromo ? (
                  <div className="admin-coupon-row">
                    <div className="admin-form-group">
                      <label className="admin-form-label" htmlFor="coupon-shipping-region-select">
                        Applicable Shipping Regions
                      </label>
                      <select
                        id="coupon-shipping-region-select"
                        className="admin-form-select"
                        value={shippingRegions}
                        onChange={(e) => setShippingRegions(e.target.value)}
                      >
                        <option value="all">All India (Waives Outside-Kerala ₹50 Delivery Charge)</option>
                        <option value="outside_kerala">Outside Kerala Orders Only</option>
                        <option value="kerala">Kerala Pincodes Only</option>
                      </select>
                    </div>
                    <div className="admin-form-group">
                      <label className="admin-form-label" htmlFor="coupon-min-order-input">
                        Minimum Order Value (₹) — Optional
                      </label>
                      <input
                        id="coupon-min-order-input"
                        type="number"
                        className="admin-form-input"
                        min="0"
                        value={minOrderValue}
                        onChange={(e) => setMinOrderValue(e.target.value)}
                        placeholder="0 for free shipping on any order"
                      />
                    </div>
                  </div>
                ) : couponType === 'bogo' ? (
                  <>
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

                      {bogoRewardType !== 'free' ? (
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
                      ) : (
                        <div className="admin-form-group">
                          <label className="admin-form-label" htmlFor="coupon-min-order-input">
                            Minimum Order Subtotal (₹) — Optional
                          </label>
                          <input
                            id="coupon-min-order-input"
                            type="number"
                            className="admin-form-input"
                            min="0"
                            value={minOrderValue}
                            onChange={(e) => setMinOrderValue(e.target.value)}
                            placeholder="0 for no minimum"
                          />
                        </div>
                      )}
                    </div>
                  </>
                ) : couponType === 'tiered' ? (
                  <>
                    <div className="admin-form-group">
                      <label className="admin-form-label">Tier Qualification Basis</label>
                      <select
                        className="admin-form-select"
                        value={tierBasis}
                        onChange={(e) => setTierBasis(e.target.value)}
                      >
                        <option value="quantity">Total Qualifying Quantity (e.g. Buy 2, 3, 5)</option>
                        <option value="subtotal">Eligible Subtotal ₹ (e.g. Spend ₹2,000, ₹4,000)</option>
                      </select>
                    </div>
                    <div className="admin-coupon-tiers-list">
                      {tiers.map((tier, idx) => (
                        <div key={idx} className="admin-coupon-tier-row admin-coupon-tier-row--withcap">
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
                              next[idx] = {
                                ...next[idx],
                                discountType: e.target.value,
                                maxDiscountAmount: e.target.value === 'fixed' ? '' : next[idx].maxDiscountAmount,
                              };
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
                            max={tier.discountType === 'percentage' ? '100' : undefined}
                            value={tier.discountValue}
                            onChange={(e) => {
                              const next = [...tiers];
                              next[idx] = { ...next[idx], discountValue: e.target.value };
                              setTiers(next);
                            }}
                          />
                          {tier.discountType === 'percentage' ? (
                            <input
                              type="number"
                              className="admin-form-input"
                              placeholder="Cap ₹ (opt)"
                              min="1"
                              value={tier.maxDiscountAmount || ''}
                              onChange={(e) => {
                                const next = [...tiers];
                                next[idx] = { ...next[idx], maxDiscountAmount: e.target.value };
                                setTiers(next);
                              }}
                            />
                          ) : (
                            <input
                              type="text"
                              className="admin-form-input"
                              placeholder="Label (opt)"
                              value={tier.label}
                              onChange={(e) => {
                                const next = [...tiers];
                                next[idx] = { ...next[idx], label: e.target.value };
                                setTiers(next);
                              }}
                            />
                          )}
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
                  </>
                ) : isNonDiscountCustom ? (
                  <div className="admin-coupon-row">
                    <div className="admin-coupon-info-note" style={{ margin: 0 }}>
                      <strong>Non-Discount Custom Campaign:</strong> Displays your custom message without forcing % or ₹ price deductions.
                    </div>
                    <div className="admin-form-group">
                      <label className="admin-form-label" htmlFor="coupon-min-order-input">
                        Minimum Order Value (₹) — Optional
                      </label>
                      <input
                        id="coupon-min-order-input"
                        type="number"
                        className="admin-form-input"
                        min="0"
                        value={minOrderValue}
                        onChange={(e) => setMinOrderValue(e.target.value)}
                        placeholder="0 for all orders"
                      />
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="admin-coupon-row">
                      {!['percentage', 'fixed'].includes(couponType) && (
                        <div className="admin-form-group">
                          <label className="admin-form-label" htmlFor="coupon-discount-format-select">
                            Discount Format *
                          </label>
                          <select
                            id="coupon-discount-format-select"
                            className="admin-form-select"
                            value={discountType}
                            onChange={(e) => {
                              const nextFmt = e.target.value === 'fixed' ? 'fixed' : 'percentage';
                              setDiscountType(nextFmt);
                              if (nextFmt === 'fixed' && maxDiscountType === 'percentage') {
                                setMaxDiscountType('fixed');
                              }
                            }}
                          >
                            <option value="percentage">Percentage (%)</option>
                            <option value="fixed">Fixed Amount (₹)</option>
                          </select>
                        </div>
                      )}

                      <div className="admin-form-group">
                        <label className="admin-form-label" htmlFor="coupon-discount-value-input">
                          {discountType === 'fixed'
                            ? 'Discount Amount (₹) *'
                            : 'Discount Percentage (%) *'}
                        </label>
                        <input
                          id="coupon-discount-value-input"
                          type="number"
                          className="admin-form-input"
                          value={discountValue}
                          onChange={(e) => setDiscountValue(e.target.value)}
                          min="1"
                          max={discountType === 'percentage' ? '100' : undefined}
                          step="any"
                          placeholder={discountType === 'fixed' ? 'e.g. 200' : 'e.g. 15'}
                          required
                        />
                      </div>

                      <div className="admin-form-group">
                        <label
                          className="admin-form-label"
                          htmlFor={
                            couponType === 'cart_value'
                              ? 'coupon-min-cart-input'
                              : 'coupon-min-order-input'
                          }
                        >
                          {couponType === 'cart_value'
                            ? 'Minimum Order Value (₹) *'
                            : 'Minimum Order Value (₹) — Optional'}
                        </label>
                        <input
                          id={
                            couponType === 'cart_value'
                              ? 'coupon-min-cart-input'
                              : 'coupon-min-order-input'
                          }
                          type="number"
                          className="admin-form-input"
                          value={minOrderValue}
                          onChange={(e) => setMinOrderValue(e.target.value)}
                          min={couponType === 'cart_value' ? '1' : '0'}
                          placeholder={couponType === 'cart_value' ? 'e.g. 2000' : '0 for no minimum'}
                          required={couponType === 'cart_value'}
                        />
                      </div>
                    </div>

                    <div className="admin-coupon-row">
                      {discountType === 'percentage' && (
                        <div className="admin-form-group">
                          <label className="admin-form-label" htmlFor="coupon-max-cap-type-select">
                            Maximum Discount Cap Format (Optional)
                          </label>
                          <select
                            id="coupon-max-cap-type-select"
                            className="admin-form-select"
                            value={maxDiscountType}
                            onChange={(e) => setMaxDiscountType(e.target.value)}
                          >
                            <option value="fixed">Maximum Rupees Off (₹ Cap)</option>
                            <option value="percentage">Maximum Percentage (% Cap)</option>
                          </select>
                        </div>
                      )}
                      <div className="admin-form-group">
                        <label className="admin-form-label" htmlFor="coupon-max-cap-value-input">
                          {discountType === 'fixed'
                            ? 'Maximum Applicable Discount Cap (₹) — Separate from Discount Amount'
                            : `Maximum Discount Cap (${maxDiscountType === 'fixed' ? '₹' : '%'}) — Optional`}
                        </label>
                        <input
                          id="coupon-max-cap-value-input"
                          type="number"
                          className="admin-form-input"
                          value={maxDiscountAmount}
                          onChange={(e) => setMaxDiscountAmount(e.target.value)}
                          min="1"
                          max={
                            discountType === 'percentage' && maxDiscountType === 'percentage'
                              ? '100'
                              : undefined
                          }
                          placeholder={
                            discountType === 'fixed' || maxDiscountType === 'fixed'
                              ? 'e.g. 500 (never alters Discount Value)'
                              : 'No cap if blank'
                          }
                        />
                      </div>
                    </div>
                  </>
                )}
              </CollapsibleSection>

              {/* 3. ELIGIBILITY */}
              <CollapsibleSection
                stepNumber="3"
                title="Eligibility"
                subtitle="Products, categories, and customer restrictions."
                summaryBadge={
                  firstOrderOnly
                    ? 'First Order'
                    : showProductSection
                    ? `${selectedProducts.length} Product(s)`
                    : showCategorySection
                    ? `${selectedCategories.length} Category(ies)`
                    : 'All Catalog'
                }
                isOpen={openSections.eligibility}
                onToggle={() => toggleSection('eligibility')}
                testId="section-eligibility"
              >
                {couponType === 'bogo' ? (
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
                ) : couponType === 'tiered' ? (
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
                ) : !['category', 'product'].includes(couponType) ? (
                  <div className="admin-form-group">
                    <label className="admin-form-label" htmlFor="coupon-product-scope-select">
                      Product &amp; Category Scope
                    </label>
                    <select
                      id="coupon-product-scope-select"
                      className="admin-form-select"
                      value={productScope}
                      onChange={(e) => setProductScope(e.target.value)}
                    >
                      <option value="all">All Catalog Products</option>
                      <option value="category">Selected Categories Only</option>
                      <option value="products">Selected Products Only</option>
                      <option value="both">Selected Categories &amp; Products</option>
                    </select>
                  </div>
                ) : null}

                {showCategorySection ? renderCategorySelectorBlock() : null}
                {showProductSection ? renderProductSelectorBlock() : null}

                <div className="admin-coupon-row">
                  <div className="admin-form-group">
                    <label className="admin-form-label" htmlFor="coupon-first-order-toggle">
                      Customer Segment
                    </label>
                    <label className="admin-coupon-checkbox-row" style={{ marginTop: 6 }}>
                      <input
                        id="coupon-first-order-toggle"
                        type="checkbox"
                        checked={couponType === 'first_order' || firstOrderOnly}
                        disabled={couponType === 'first_order'}
                        onChange={(e) => setFirstOrderOnly(e.target.checked)}
                      />
                      <span>First-order customers only</span>
                    </label>
                  </div>

                  <div className="admin-form-group">
                    <label className="admin-form-label" htmlFor="coupon-phone-allowlist-input">
                      Phone Allowlist (Optional)
                    </label>
                    <input
                      id="coupon-phone-allowlist-input"
                      type="text"
                      className="admin-form-input"
                      value={allowedCustomerPhonesText}
                      onChange={(e) => setAllowedCustomerPhonesText(e.target.value)}
                      placeholder="Comma-separated 10-digit numbers"
                    />
                  </div>
                </div>
              </CollapsibleSection>

              {/* 4. USAGE & VALIDITY */}
              <CollapsibleSection
                stepNumber="4"
                title="Usage & Validity"
                subtitle="Active dates, schedule, and global or per-customer usage caps."
                summaryBadge={status === 'active' ? 'Active' : 'Paused'}
                isOpen={openSections.usageValidity}
                onToggle={() => toggleSection('usageValidity')}
                testId="section-usage-validity"
              >
                <div className="admin-coupon-row">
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

                  <div className="admin-form-group">
                    <label className="admin-form-label" htmlFor="coupon-per-customer-limit-input">
                      Per-Customer Usage Limit
                    </label>
                    <input
                      id="coupon-per-customer-limit-input"
                      type="number"
                      className="admin-form-input"
                      min="1"
                      value={perCustomerLimit}
                      onChange={(e) => setPerCustomerLimit(e.target.value)}
                      placeholder="Unlimited if blank"
                    />
                  </div>
                </div>

                <div className="admin-coupon-row">
                  <div className="admin-form-group">
                    <label className="admin-form-label" htmlFor="coupon-usage-limit-input">
                      Global Usage Limit
                    </label>
                    <input
                      id="coupon-usage-limit-input"
                      type="number"
                      className="admin-form-input"
                      min="1"
                      value={usageLimit}
                      onChange={(e) => setUsageLimit(e.target.value)}
                      placeholder="Unlimited if blank"
                    />
                  </div>
                  <div className="admin-form-group">
                    <label className="admin-form-label">Stacking Behavior</label>
                    <span className="admin-coupon-field-help" style={{ marginTop: 8 }}>
                      {allowStacking || stackableWithAutoPromo
                        ? 'Stacking enabled (see Advanced Settings)'
                        : 'Single promotion per order (default — configure in Advanced Settings)'}
                    </span>
                  </div>
                </div>

                <div className="admin-coupon-row">
                  <div className="admin-form-group">
                    <label className="admin-form-label" htmlFor="coupon-start-date-input">
                      Start Date &amp; Time
                    </label>
                    <input
                      id="coupon-start-date-input"
                      type="datetime-local"
                      className="admin-form-input"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                    />
                  </div>
                  <div className="admin-form-group">
                    <label className="admin-form-label" htmlFor="coupon-expiry-date-input">
                      Expiry Date &amp; Time
                    </label>
                    <input
                      id="coupon-expiry-date-input"
                      type="datetime-local"
                      className="admin-form-input"
                      value={expiryDate}
                      onChange={(e) => setExpiryDate(e.target.value)}
                    />
                  </div>
                </div>
              </CollapsibleSection>

              {/* 5. PROMOTIONAL DISPLAY */}
              <CollapsibleSection
                stepNumber="5"
                title="Promotional Display"
                subtitle="Configure storefront floating widget visibility, mutually exclusive Display Mode, poster text, and design."
                summaryBadge={showAsFloatingOffer ? 'Floating Active' : displayMode.toUpperCase()}
                isOpen={openSections.promotionalDisplay}
                onToggle={() => toggleSection('promotionalDisplay')}
                testId="section-promotional-display"
              >
                <div className="admin-coupon-verified-banner">
                  <div>
                    <div className="admin-coupon-verified-banner__label">Synchronized Display Output</div>
                    <div
                      className="admin-coupon-verified-banner__value"
                      data-testid="synced-headline-readout"
                    >
                      {previewDisplayProps.fullHeadlineLabel || 'CUSTOM OFFER'}
                    </div>
                  </div>
                </div>

                <div className="admin-form-group">
                  <label className="admin-form-label">
                    Display Mode (Mutually Exclusive)
                  </label>
                  <div
                    className="admin-coupon-mode-segment"
                    role="radiogroup"
                    aria-label="Promotion Display Mode"
                  >
                    {availableDisplayModes.map((modeOption) => {
                      const active = displayMode === modeOption.id;
                      return (
                        <button
                          key={modeOption.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          data-testid={`display-mode-${modeOption.id}`}
                          className={`admin-coupon-mode-btn ${active ? 'is-active' : ''}`}
                          onClick={() => setDisplayMode(modeOption.id)}
                        >
                          <span className="admin-coupon-mode-btn__title">{modeOption.label}</span>
                          <span className="admin-coupon-mode-btn__hint">{modeOption.description}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {displayMode === 'custom' && (
                  <div className="admin-form-group">
                    <label className="admin-form-label" htmlFor="coupon-custom-display-text-input">
                      Custom Display Text *
                    </label>
                    <input
                      id="coupon-custom-display-text-input"
                      type="text"
                      className="admin-form-input"
                      value={customDisplayText}
                      onChange={(e) => setCustomDisplayText(e.target.value)}
                      placeholder="e.g. SAVE ₹300, FREE DELIVERY TODAY, ARCHIVE ACCESS"
                      maxLength={80}
                      required
                    />
                  </div>
                )}

                <div className="admin-coupon-row">
                  <div className="admin-form-group admin-coupon-toggle-field">
                    <div className="admin-coupon-toggle-head">
                      <label className="admin-coupon-checkbox-row" htmlFor="coupon-show-main-heading-toggle">
                        <input
                          id="coupon-show-main-heading-toggle"
                          type="checkbox"
                          checked={showMainHeading}
                          onChange={(e) => setShowMainHeading(e.target.checked)}
                        />
                        <span className="admin-form-label" style={{ margin: 0 }}>Main Heading</span>
                      </label>
                    </div>
                    <input
                      id="coupon-top-headline-input"
                      type="text"
                      className="admin-form-input"
                      disabled={!showMainHeading}
                      value={couponType === 'custom' ? customOfferTitle : marketingEyebrow}
                      onChange={(e) => {
                        if (couponType === 'custom') {
                          setCustomOfferTitle(e.target.value);
                        } else {
                          setMarketingEyebrow(e.target.value);
                        }
                      }}
                      placeholder="e.g. SALE, DROP, EXCLUSIVE"
                      maxLength={60}
                    />
                  </div>

                  <div className="admin-form-group admin-coupon-toggle-field">
                    <div className="admin-coupon-toggle-head">
                      <label className="admin-coupon-checkbox-row" htmlFor="coupon-show-secondary-heading-toggle">
                        <input
                          id="coupon-show-secondary-heading-toggle"
                          type="checkbox"
                          checked={showSecondaryHeading}
                          onChange={(e) => setShowSecondaryHeading(e.target.checked)}
                        />
                        <span className="admin-form-label" style={{ margin: 0 }}>Secondary Heading</span>
                      </label>
                    </div>
                    <input
                      id="coupon-secondary-heading-input"
                      type="text"
                      className="admin-form-input"
                      disabled={!showSecondaryHeading}
                      value={secondaryHeading}
                      onChange={(e) => setSecondaryHeading(e.target.value)}
                      placeholder="e.g. MEMBER EXCLUSIVE"
                      maxLength={80}
                    />
                  </div>
                </div>

                <div className="admin-coupon-row">
                  <div className="admin-form-group admin-coupon-toggle-field">
                    <div className="admin-coupon-toggle-head">
                      <label className="admin-coupon-checkbox-row" htmlFor="coupon-show-additional-text-toggle">
                        <input
                          id="coupon-show-additional-text-toggle"
                          type="checkbox"
                          checked={showAdditionalText}
                          onChange={(e) => setShowAdditionalText(e.target.checked)}
                        />
                        <span className="admin-form-label" style={{ margin: 0 }}>Additional Promo Badge</span>
                      </label>
                    </div>
                    <input
                      id="coupon-additional-label-input"
                      type="text"
                      className="admin-form-input"
                      disabled={!showAdditionalText}
                      value={eligibleCollectionLabel}
                      onChange={(e) => setEligibleCollectionLabel(e.target.value)}
                      placeholder="e.g. ON ALL VEYN-SELECTS"
                      maxLength={80}
                    />
                  </div>

                  <div className="admin-form-group admin-coupon-toggle-field">
                    <div className="admin-coupon-toggle-head">
                      <label className="admin-coupon-checkbox-row" htmlFor="coupon-show-footer-toggle">
                        <input
                          id="coupon-show-footer-toggle"
                          type="checkbox"
                          checked={showFooterText}
                          onChange={(e) => setShowFooterText(e.target.checked)}
                        />
                        <span className="admin-form-label" style={{ margin: 0 }}>Footer / Disclaimer Text</span>
                      </label>
                    </div>
                    <input
                      id="coupon-footer-text-input"
                      type="text"
                      className="admin-form-input"
                      disabled={!showFooterText}
                      value={footerText}
                      onChange={(e) => setFooterText(e.target.value)}
                      placeholder="e.g. *Limited time offer. T&C apply."
                      maxLength={140}
                    />
                  </div>
                </div>

                <div className="admin-coupon-toggle-strip">
                  {displayMode !== 'custom' && !isFreeShippingPromo && !isNonDiscountCustom && (
                    <label className="admin-coupon-checkbox-row">
                      <input
                        id="coupon-show-discount-value-toggle"
                        type="checkbox"
                        checked={showDiscountValue}
                        onChange={(e) => setShowDiscountValue(e.target.checked)}
                      />
                      <span>Show Discount Value</span>
                    </label>
                  )}
                  <label className="admin-coupon-checkbox-row">
                    <input
                      id="coupon-show-description-toggle"
                      type="checkbox"
                      checked={showDescription}
                      onChange={(e) => setShowDescription(e.target.checked)}
                    />
                    <span>Show Description</span>
                  </label>
                  <label className="admin-coupon-checkbox-row">
                    <input
                      id="coupon-show-conditions-toggle"
                      type="checkbox"
                      checked={showConditionPills}
                      onChange={(e) => setShowConditionPills(e.target.checked)}
                    />
                    <span>Show Condition &amp; Validity Pills</span>
                  </label>
                  {!isQuantityPromo &&
                    !isFreeShippingPromo &&
                    !isNonDiscountCustom &&
                    Number(maxDiscountAmount) > 0 && (
                      <label className="admin-coupon-checkbox-row">
                        <input
                          id="coupon-show-max-cap-toggle"
                          type="checkbox"
                          checked={showMaxCap}
                          onChange={(e) => setShowMaxCap(e.target.checked)}
                        />
                        <span>Show Max Cap Badge on Poster</span>
                      </label>
                    )}
                </div>

                <label className="admin-coupon-floating-check" style={{ marginTop: 4 }}>
                  <input
                    id="coupon-show-as-floating-toggle"
                    type="checkbox"
                    checked={showAsFloatingOffer}
                    onChange={(e) => setShowAsFloatingOffer(e.target.checked)}
                  />
                  <div>
                    <span className="admin-coupon-floating-check__title">
                      Show on Storefront (Floating Offer Widget)
                    </span>
                    <span className="admin-coupon-floating-check__desc">
                      {anotherFloatingActive
                        ? `Replaces currently active floating offer (${activeFloatingCoupon.code}).`
                        : 'Optional — leave unchecked for cart/checkout-only promotions.'}
                    </span>
                  </div>
                </label>

                <div>
                  <label className="admin-form-label">Poster Design Template (4 Themes)</label>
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

                  <div style={{ marginTop: 14 }}>
                    <PromoImageUploader
                      imageUrl={designPromoImage}
                      imagePublicId={designPromoImagePublicId}
                      displayMode={designPromoImageDisplayMode}
                      imageWidth={designPromoImageWidth}
                      imageHeight={designPromoImageHeight}
                      imageSize={designPromoImageSize}
                      imageFilename={designPromoImageFilename}
                      isUploading={isUploadingPromoImg}
                      uploadError={promoUploadError}
                      uploadStatus={promoUploadStatus}
                      onUploadStart={handlePromoUploadStart}
                      onUploadProgress={handlePromoUploadProgress}
                      onUploadSuccess={handlePromoUploadSuccess}
                      onUploadError={handlePromoUploadError}
                      onChangeDisplayMode={(mode) => setDesignPromoImageDisplayMode(mode)}
                      onRemoveImage={handleRemovePromoImage}
                    />
                  </div>

                  <div className="admin-coupon-customizer-wrap">
                    <button
                      type="button"
                      className="admin-coupon-customizer-toggle"
                      onClick={() => setShowDesignCustomizer((v) => !v)}
                    >
                      <span>Customize Colors, Typography &amp; Layout</span>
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
                      </div>
                    )}
                  </div>
                </div>
              </CollapsibleSection>

              {/* 6. ADVANCED SETTINGS (Collapsed by default) */}
              <CollapsibleSection
                stepNumber="6"
                title="Advanced Settings"
                subtitle="Promotion priority, coupon stacking, and specialized BOGO reward rules."
                summaryBadge={`Priority ${priority || 0}`}
                isOpen={openSections.advancedSettings}
                onToggle={() => toggleSection('advancedSettings')}
                testId="section-advanced-settings"
              >
                <div className="admin-coupon-row">
                  <div className="admin-form-group">
                    <label className="admin-form-label" htmlFor="coupon-priority-input">
                      Priority (Automatic Promos)
                    </label>
                    <input
                      id="coupon-priority-input"
                      type="number"
                      className="admin-form-input"
                      value={priority}
                      onChange={(e) => setPriority(e.target.value)}
                      placeholder="0 (higher wins)"
                    />
                  </div>
                  <div className="admin-form-group" style={{ justifyContent: 'flex-end' }}>
                    <label className="admin-coupon-checkbox-row" style={{ marginTop: 22 }}>
                      <input
                        id="coupon-stacking-toggle"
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

                {couponType === 'bogo' && (
                  <>
                    <div className="admin-coupon-row">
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
                      <div className="admin-form-group">
                        <label className="admin-form-label">Max Reward Items per Order</label>
                        <input
                          type="number"
                          className="admin-form-input"
                          min="1"
                          value={bogoMaxRewardQty}
                          onChange={(e) => setBogoMaxRewardQty(e.target.value)}
                          placeholder="Unlimited cycles if blank"
                        />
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
                        <label className="admin-form-label">
                          Reward Products ({bogoRewardProducts.length} selected)
                        </label>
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

                    <label className="admin-coupon-checkbox-row">
                      <input
                        type="checkbox"
                        checked={bogoSameProduct}
                        onChange={(e) => setBogoSameProduct(e.target.checked)}
                      />
                      <span>Require identical product (color/size variants allowed)</span>
                    </label>
                  </>
                )}
              </CollapsibleSection>
            </div>

            {/* RIGHT: Live Storefront Preview (Desktop / Mobile) */}
            <div className="admin-coupon-preview-column">
              <div className="admin-coupon-preview-header">
                <div>
                  <span className="admin-coupon-preview-kicker">STOREFRONT PREVIEW</span>
                  <h3 className="admin-coupon-preview-title">{activeTemplateObj.name}</h3>
                  <span className="admin-coupon-preview-status">
                    Live Sync · {previewEligibleCount} in-stock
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
                  secondaryHeadingText={previewDisplayProps.secondaryHeadingText}
                  heroMainText={previewDisplayProps.heroMainText}
                  heroUnitText={previewDisplayProps.heroUnitText}
                  offLabelText={previewDisplayProps.offLabelText}
                  discountSymbol={previewDisplayProps.discountSymbol}
                  heroLockupType={previewDisplayProps.heroLockupType}
                  heroKickerText={previewDisplayProps.heroKickerText}
                  displayMode={previewDisplayProps.displayMode}
                  isCustomExact={previewDisplayProps.isCustomExact}
                  bogoDisplay={previewDisplayProps.bogoDisplay}
                  tierItems={previewDisplayProps.tierItems}
                  tierBasis={previewDisplayProps.tierBasis}
                  descriptionText={previewDisplayProps.descriptionText}
                  conditionPills={previewDisplayProps.conditionPills}
                  expiryLabel={previewDisplayProps.expiryLabel}
                  footerText={previewDisplayProps.footerText}
                  isUpTo={previewDisplayProps.isUpTo}
                  showDiscountValue={previewDisplayProps.showDiscountValue}
                  additionalProductCount={
                    showProductSection ? Math.max(0, selectedProducts.length - 1) : 0
                  }
                />
              </div>
              <p className="admin-coupon-preview-caption">
                Matches the live customer Floating Offer widget, poster, and tab 1:1.
              </p>
            </div>
          </div>

          <div className="admin-modal__footer">
            <button
              type="button"
              className="admin-btn admin-btn--outline"
              disabled={isSaving || isUploadingPromoImg}
              onClick={handleModalCancel}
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
