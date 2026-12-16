/**
 * VEYNCORE Promotional Offer Design System Registry
 * Shared by Admin Coupon Modal (4 reusable templates, customizer, live previews)
 * and Customer Homepage FloatingOfferWidget so previews match storefront 1:1.
 * Legacy template IDs remain supported in read-only lookup for existing MongoDB coupons.
 */

export const FONT_STYLE_OPTIONS = [
  { id: 'editorial-serif', label: 'Editorial Serif', description: 'Refined heritage serif headings' },
  { id: 'modern-sans', label: 'Modern Geometric Sans', description: 'Crisp contemporary luxury' },
  { id: 'bold-display', label: 'Bold Campaign Display', description: 'High-impact oversized numbers' },
  { id: 'minimal-classic', label: 'Minimal Classic', description: 'Understated architectural hierarchy' },
];

export const LAYOUT_STYLE_OPTIONS = [
  { id: 'minimal-split', label: 'Minimal Editorial Split', description: 'Magazine typography & architectural hairline rules' },
  { id: 'hero-badge', label: 'Hero Medallion', description: 'Framed occasion crest & centered discount spotlight' },
  { id: 'ticket-ribbon', label: 'Festive Voucher Ribbon', description: 'Notched ticket perforation & campaign seal' },
];

/**
 * Active Reusable Promotional Templates (Maximum 4 distinct design systems)
 */
export const PROMOTIONAL_TEMPLATES = [
  {
    id: 'veyncore_signature',
    name: 'VEYNCORE Signature',
    category: 'Signature Monochrome',
    tagline: 'Minimal crisp white card, obsidian ink & architectural hairline rules',
    defaultTitle: 'VEYNCORE EXCLUSIVE OFFER',
    defaultDescription: 'Curated contemporary styles with verified savings applied cleanly at checkout.',
    bgColor: '#FFFFFF',
    bgSecondary: '#F6F6F7',
    accentColor: '#111111',
    secondaryAccent: '#52525B',
    textColor: '#0A0A0A',
    mutedTextColor: '#525252',
    codeBg: '#F4F4F5',
    codeBorder: '#18181B',
    buttonBg: '#0A0A0A',
    buttonText: '#FFFFFF',
    fontStyle: 'modern-sans',
    layoutStyle: 'minimal-split',
    swatches: ['#FFFFFF', '#0A0A0A', '#F4F4F5'],
  },
  {
    id: 'editorial_luxury',
    name: 'Editorial Luxury',
    category: 'Luxury Editorial',
    tagline: 'Warm ivory parchment, serif display & antique brushed brass frame',
    defaultTitle: 'LIMITED EDITORIAL PRIVILEGE',
    defaultDescription: 'Handpicked selections from VEYN-SELECTS and VEYN-OBJECTS.',
    bgColor: '#FAF5EB',
    bgSecondary: '#EFE2CA',
    accentColor: '#8A6724',
    secondaryAccent: '#C5A059',
    textColor: '#1C1711',
    mutedTextColor: '#5C4E3C',
    codeBg: 'rgba(138, 103, 36, 0.08)',
    codeBorder: 'rgba(138, 103, 36, 0.48)',
    buttonBg: '#1C1711',
    buttonText: '#FAF5EB',
    fontStyle: 'editorial-serif',
    layoutStyle: 'hero-badge',
    swatches: ['#FAF5EB', '#8A6724', '#1C1711'],
  },
  {
    id: 'premium_campaign',
    name: 'Premium Campaign',
    category: 'High-Contrast Drop',
    tagline: 'Deep obsidian canvas, metallic champagne gold & bold display hierarchy',
    defaultTitle: 'FEATURED DROP OFFER',
    defaultDescription: 'Unlock tiered & drop savings while eligible inventory lasts.',
    bgColor: '#0D0E12',
    bgSecondary: '#171923',
    accentColor: '#E5C36A',
    secondaryAccent: '#94A3B8',
    textColor: '#FFFFFF',
    mutedTextColor: '#CBD5E1',
    codeBg: 'rgba(229, 195, 106, 0.11)',
    codeBorder: 'rgba(229, 195, 106, 0.55)',
    buttonBg: '#E5C36A',
    buttonText: '#0D0E12',
    fontStyle: 'bold-display',
    layoutStyle: 'hero-badge',
    swatches: ['#0D0E12', '#E5C36A', '#FFFFFF'],
  },
  {
    id: 'seasonal_premium',
    name: 'Seasonal Premium',
    category: 'Campaign Poster Red',
    tagline: 'Bold campaign crimson poster, crisp white stacked typography & blurred depth mark',
    defaultTitle: 'SEASONAL SALE',
    defaultDescription: 'Limited-time VEYNCORE drop offer valid on eligible styles.',
    bgColor: '#C80808',
    bgSecondary: '#8E0202',
    accentColor: '#FFFFFF',
    secondaryAccent: '#FECACA',
    textColor: '#FFFFFF',
    mutedTextColor: 'rgba(255, 255, 255, 0.88)',
    codeBg: 'rgba(0, 0, 0, 0.22)',
    codeBorder: 'rgba(255, 255, 255, 0.42)',
    buttonBg: '#FFFFFF',
    buttonText: '#B80606',
    fontStyle: 'bold-display',
    layoutStyle: 'minimal-split',
    swatches: ['#C80808', '#FFFFFF', '#8E0202'],
  },
];

/**
 * Legacy Templates preserved strictly for backward-compatible rendering of existing DB records.
 */
export const LEGACY_PROMOTIONAL_TEMPLATES = [
  {
    id: 'onam',
    name: 'Onam Special',
    category: 'Legacy Festive',
    defaultTitle: 'ONAM SPECIAL OFFER',
    defaultDescription: 'Celebrate the spirit of Onam with exclusive offers from VEYNCORE.',
    bgColor: '#0B3B24',
    bgSecondary: '#14532D',
    accentColor: '#FACC15',
    textColor: '#FFFBEB',
    mutedTextColor: '#D9F99D',
    codeBg: 'rgba(255, 251, 235, 0.10)',
    codeBorder: 'rgba(250, 204, 21, 0.55)',
    buttonBg: '#FACC15',
    buttonText: '#082919',
    fontStyle: 'editorial-serif',
    layoutStyle: 'hero-badge',
    swatches: ['#0B3B24', '#FACC15', '#FFFBEB'],
  },
  {
    id: 'christmas',
    name: 'Christmas Special',
    category: 'Legacy Holiday',
    defaultTitle: 'CHRISTMAS SPECIAL SALE',
    defaultDescription: 'Celebrate Christmas with exclusive seasonal offers from VEYNCORE.',
    bgColor: '#8B1218',
    bgSecondary: '#5A090E',
    accentColor: '#FCD34D',
    secondaryAccent: '#166534',
    textColor: '#FFFFFF',
    mutedTextColor: '#FEE2E2',
    codeBg: 'rgba(255, 255, 255, 0.12)',
    codeBorder: 'rgba(252, 211, 77, 0.6)',
    buttonBg: '#FFFFFF',
    buttonText: '#7F1D1D',
    fontStyle: 'editorial-serif',
    layoutStyle: 'ticket-ribbon',
    swatches: ['#8B1218', '#166534', '#FCD34D'],
  },
  {
    id: 'eid',
    name: 'Eid Special',
    category: 'Legacy Festive',
    defaultTitle: 'EID SPECIAL OFFER',
    defaultDescription: 'Celebrate Eid with exclusive offers from VEYNCORE.',
    bgColor: '#063B2C',
    bgSecondary: '#03241A',
    accentColor: '#E6C77A',
    textColor: '#FAF6EE',
    mutedTextColor: '#D1FAE5',
    codeBg: 'rgba(230, 199, 122, 0.12)',
    codeBorder: 'rgba(230, 199, 122, 0.55)',
    buttonBg: '#E6C77A',
    buttonText: '#04271D',
    fontStyle: 'editorial-serif',
    layoutStyle: 'hero-badge',
    swatches: ['#063B2C', '#E6C77A', '#FAF6EE'],
  },
  {
    id: 'new_year',
    name: 'New Year Special',
    category: 'Legacy Celebration',
    defaultTitle: 'NEW YEAR SALE',
    defaultDescription: 'Start the New Year with exclusive offers from VEYNCORE.',
    bgColor: '#0B0D14',
    bgSecondary: '#161B29',
    accentColor: '#F5D061',
    secondaryAccent: '#CBD5E1',
    textColor: '#FFFFFF',
    mutedTextColor: '#CBD5E1',
    codeBg: 'rgba(245, 208, 97, 0.10)',
    codeBorder: 'rgba(245, 208, 97, 0.55)',
    buttonBg: '#F5D061',
    buttonText: '#0B0D14',
    fontStyle: 'bold-display',
    layoutStyle: 'hero-badge',
    swatches: ['#0B0D14', '#F5D061', '#CBD5E1'],
  },
  {
    id: 'welcome',
    name: 'Welcome Offer',
    category: 'Legacy Onboarding',
    defaultTitle: 'WELCOME TO VEYNCORE',
    defaultDescription: 'Enjoy a special welcome offer on your first purchase.',
    bgColor: '#EFE6D8',
    bgSecondary: '#E5D8C4',
    accentColor: '#7C6442',
    textColor: '#111111',
    mutedTextColor: '#4A4136',
    codeBg: 'rgba(17, 17, 17, 0.05)',
    codeBorder: 'rgba(17, 17, 17, 0.35)',
    buttonBg: '#111111',
    buttonText: '#FAF7F2',
    fontStyle: 'minimal-classic',
    layoutStyle: 'minimal-split',
    swatches: ['#EFE6D8', '#111111', '#7C6442'],
  },
  {
    id: 'premium_sale',
    name: 'Premium Special Sale',
    category: 'Legacy Seasonal',
    defaultTitle: 'SPECIAL SALE',
    defaultDescription: 'Discover exclusive offers on selected VEYNCORE collections.',
    bgColor: '#6D0D1A',
    bgSecondary: '#480610',
    accentColor: '#F4C7CC',
    textColor: '#FFFFFF',
    mutedTextColor: '#FCE7EA',
    codeBg: 'rgba(255, 255, 255, 0.11)',
    codeBorder: 'rgba(244, 199, 204, 0.52)',
    buttonBg: '#FFFFFF',
    buttonText: '#6D0D1A',
    fontStyle: 'bold-display',
    layoutStyle: 'minimal-split',
    swatches: ['#6D0D1A', '#FFFFFF', '#F4C7CC'],
  },
  {
    id: 'luxury_gift',
    name: 'Luxury Gift Voucher',
    category: 'Legacy VIP / Gift',
    defaultTitle: 'EXCLUSIVE GIFT OFFER',
    defaultDescription: 'A special offer, exclusively for VEYNCORE customers.',
    bgColor: '#FAF5EB',
    bgSecondary: '#EFE1C6',
    accentColor: '#9E7830',
    secondaryAccent: '#C9A456',
    textColor: '#1F1912',
    mutedTextColor: '#5C4D39',
    codeBg: 'rgba(158, 120, 48, 0.09)',
    codeBorder: 'rgba(158, 120, 48, 0.48)',
    buttonBg: '#1F1912',
    buttonText: '#FAF5EB',
    fontStyle: 'editorial-serif',
    layoutStyle: 'ticket-ribbon',
    swatches: ['#FAF5EB', '#C9A456', '#1F1912'],
  },
  {
    id: 'custom',
    name: 'Custom Brand Promotion',
    category: 'Legacy Custom',
    defaultTitle: 'SPECIAL VEYNCORE OFFER',
    defaultDescription: 'Apply this exclusive limited-time promotional code at checkout.',
    bgColor: '#111111',
    bgSecondary: '#1F2937',
    accentColor: '#D4AF37',
    textColor: '#FFFFFF',
    mutedTextColor: '#D1D5DB',
    codeBg: 'rgba(255, 255, 255, 0.09)',
    codeBorder: 'rgba(212, 175, 55, 0.55)',
    buttonBg: '#FFFFFF',
    buttonText: '#111111',
    fontStyle: 'modern-sans',
    layoutStyle: 'hero-badge',
    swatches: ['#111111', '#D4AF37', '#FFFFFF'],
  },
];

export const TEMPLATE_MAP = Object.freeze(
  [...PROMOTIONAL_TEMPLATES, ...LEGACY_PROMOTIONAL_TEMPLATES].reduce((acc, tpl) => {
    acc[tpl.id] = tpl;
    return acc;
  }, {})
);

export const normalizeHex = (raw, fallback = '') => {
  const val = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(val)) return val.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(val)) {
    return `#${val[1]}${val[1]}${val[2]}${val[2]}${val[3]}${val[3]}`.toUpperCase();
  }
  return fallback;
};

export const getHexLuminance = (hex) => {
  const safe = normalizeHex(hex, '#000000').slice(1);
  const r = parseInt(safe.slice(0, 2), 16) / 255;
  const g = parseInt(safe.slice(2, 4), 16) / 255;
  const b = parseInt(safe.slice(4, 6), 16) / 255;
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};

export const isLightSurface = (hex) => getHexLuminance(hex) > 0.42;

export const getContrastText = (hex) => (isLightSurface(hex) ? '#111111' : '#FFFFFF');

export const shiftHexBrightness = (hex, factor = -0.18) => {
  const safe = normalizeHex(hex, '#111111').slice(1);
  const adjust = (start) => {
    const channel = parseInt(safe.slice(start, start + 2), 16);
    const next =
      factor >= 0
        ? Math.round(channel + (255 - channel) * factor)
        : Math.round(channel * (1 + factor));
    return Math.max(0, Math.min(255, next)).toString(16).padStart(2, '0');
  };
  return `#${adjust(0)}${adjust(2)}${adjust(4)}`.toUpperCase();
};

export const hexToRgba = (hex, alpha = 1) => {
  const safe = normalizeHex(hex, '#000000').slice(1);
  const r = parseInt(safe.slice(0, 2), 16);
  const g = parseInt(safe.slice(2, 4), 16);
  const b = parseInt(safe.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

export const resolveWatermarkColor = (bgHex) => {
  const safe = normalizeHex(bgHex, '#C80808').slice(1);
  const r = parseInt(safe.slice(0, 2), 16);
  const g = parseInt(safe.slice(2, 4), 16);
  const b = parseInt(safe.slice(4, 6), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const saturation = max === 0 ? 0 : (max - min) / max;
  const luminance = getHexLuminance(`#${safe}`);

  if (luminance > 0.42) {
    const isWarmLight = r - b > 14;
    return isWarmLight ? 'rgba(110, 102, 92, 0.095)' : 'rgba(100, 116, 139, 0.10)';
  }

  if (luminance < 0.045 && (saturation < 0.35 || max - min < 16)) {
    return 'rgba(148, 163, 184, 0.13)';
  }

  if (r > g + 55 && r > b + 55) {
    return 'rgba(203, 213, 225, 0.13)';
  }

  if (b > r + 25 && b >= g) {
    return 'rgba(148, 163, 184, 0.14)';
  }

  const neutralBase = luminance < 0.18 ? 203 : 71;
  const mixR = Math.round(r * 0.2 + neutralBase * 0.8);
  const mixG = Math.round(g * 0.2 + neutralBase * 0.8);
  const mixB = Math.round(b * 0.2 + (neutralBase + 12) * 0.8);
  const alpha = luminance < 0.18 ? 0.13 : 0.12;
  return `rgba(${mixR}, ${mixG}, ${mixB}, ${alpha})`;
};

export const getTemplateById = (id) => {
  const clean = String(id || '').trim();
  if (TEMPLATE_MAP[clean]) return TEMPLATE_MAP[clean];
  if (clean === 'festive') return TEMPLATE_MAP.luxury_gift;
  return null;
};

/**
 * Resolves the effective design tokens for any promotion (new reusable, custom, or legacy).
 */
export const resolveEffectiveOfferDesign = (coupon) => {
  const couponType = String(coupon?.couponType || '').trim();
  const rawDesign = coupon?.customOfferDesign || {};
  const rawTemplateId = String(
    rawDesign.templateId || coupon?.customOfferTemplate || ''
  ).trim();

  const hasExplicitVisualDesign =
    couponType === 'custom' ||
    Boolean(rawTemplateId) ||
    Boolean(rawDesign.bgColor || rawDesign.accentColor || rawDesign.promoImage);

  if (!hasExplicitVisualDesign) {
    return {
      isLegacyMonochrome: false,
      templateId: 'legacy',
      templateName: 'Campaign Poster Red',
      bgColor: '#C80808',
      bgSecondary: '#8E0202',
      accentColor: '#FFFFFF',
      secondaryAccent: '#FECACA',
      textColor: '#FFFFFF',
      mutedTextColor: 'rgba(255, 255, 255, 0.88)',
      codeBg: 'rgba(0, 0, 0, 0.22)',
      codeBorder: 'rgba(255, 255, 255, 0.42)',
      buttonBg: '#FFFFFF',
      buttonText: '#B80606',
      ghostColor: resolveWatermarkColor('#C80808'),
      fontStyle: 'bold-display',
      layoutStyle: 'minimal-split',
      promoImage: '',
      isLight: false,
    };
  }

  const matchedTemplate = getTemplateById(rawTemplateId) || TEMPLATE_MAP.seasonal_premium;

  const bgColor = normalizeHex(rawDesign.bgColor, matchedTemplate.bgColor);
  const isLight = isLightSurface(bgColor);
  const defaultSecBg =
    bgColor === matchedTemplate.bgColor
      ? matchedTemplate.bgSecondary
      : shiftHexBrightness(bgColor, isLight ? -0.07 : -0.25);

  const hasBgOverride = Boolean(normalizeHex(rawDesign.bgColor, ''));
  const hasAccentOverride = Boolean(normalizeHex(rawDesign.accentColor, ''));

  const baseAccent = normalizeHex(rawDesign.accentColor, matchedTemplate.accentColor);
  const accentColor =
    hasBgOverride && !hasAccentOverride && isLightSurface(bgColor) === isLightSurface(baseAccent)
      ? getContrastText(bgColor)
      : baseAccent;
  const textColor = normalizeHex(
    rawDesign.textColor,
    rawDesign.bgColor ? getContrastText(bgColor) : matchedTemplate.textColor
  );

  const fontStyle = FONT_STYLE_OPTIONS.some((f) => f.id === rawDesign.fontStyle)
    ? rawDesign.fontStyle
    : matchedTemplate.fontStyle;
  const layoutStyle = LAYOUT_STYLE_OPTIONS.some((l) => l.id === rawDesign.layoutStyle)
    ? rawDesign.layoutStyle
    : matchedTemplate.layoutStyle;

  const promoImage = String(rawDesign.promoImage || '').trim();

  const buttonBg = hasBgOverride || hasAccentOverride
    ? accentColor
    : matchedTemplate.buttonBg;
  const buttonText = hasBgOverride || hasAccentOverride
    ? getContrastText(accentColor) === accentColor
      ? bgColor
      : getContrastText(accentColor)
    : matchedTemplate.buttonText;
  const safeButtonText =
    buttonBg === '#FFFFFF' && isLightSurface(bgColor)
      ? '#111111'
      : buttonBg === '#FFFFFF'
      ? bgColor
      : buttonText;

  return {
    isLegacyMonochrome: false,
    templateId: matchedTemplate.id,
    templateName: matchedTemplate.name,
    bgColor,
    bgSecondary: defaultSecBg,
    accentColor,
    secondaryAccent: matchedTemplate.secondaryAccent || accentColor,
    textColor,
    mutedTextColor: hasBgOverride || normalizeHex(rawDesign.textColor, '')
      ? hexToRgba(textColor, 0.84)
      : matchedTemplate.mutedTextColor,
    codeBg: hasBgOverride
      ? isLight
        ? 'rgba(0, 0, 0, 0.06)'
        : 'rgba(0, 0, 0, 0.22)'
      : matchedTemplate.codeBg,
    codeBorder: hasAccentOverride ? hexToRgba(accentColor, 0.55) : matchedTemplate.codeBorder,
    buttonBg,
    buttonText: safeButtonText,
    ghostColor: resolveWatermarkColor(bgColor),
    fontStyle,
    layoutStyle,
    promoImage,
    isLight,
  };
};

const hasClientNumericClaim = (rawText = '') => {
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

/**
 * Formats display strings & eligibility pills identically for Storefront and Admin Preview.
 * Uses backend-verified marketingSummary when present so "UP TO X%" headlines stay honest.
 */
export const buildOfferDisplayProps = (coupon, category = null, marketingSummary = null) => {
  if (!coupon) {
    return {
      eyebrowText: 'SPECIAL OFFER',
      heroMainText: '20',
      heroUnitText: '% OFF',
      descriptionText: '',
      conditionPills: [],
      expiryLabel: null,
      isUpTo: false,
    };
  }

  const cleanEyebrowCandidate = [
    coupon.marketingEyebrow,
    coupon.customOfferTitle,
    coupon.marketingHeadline,
  ]
    .map((v) => String(v || '').trim())
    .find((v) => v && !hasClientNumericClaim(v));

  const eyebrowText =
    cleanEyebrowCandidate ||
    (coupon.couponType === 'bogo'
      ? 'BOGO'
      : coupon.couponType === 'tiered'
      ? 'TIERED'
      : coupon.firstOrderOnly || coupon.couponType === 'first_order'
      ? 'FIRST ORDER'
      : 'SALE');

  let heroMainText = '';
  let heroUnitText = '';
  let isUpTo = Boolean(marketingSummary?.isUpTo);

  if (marketingSummary?.heroMainText) {
    heroMainText = marketingSummary.heroMainText;
    heroUnitText = marketingSummary.heroUnitText || '';
  } else if (coupon.couponType === 'bogo') {
    const cfg = coupon.bogoConfig || {};
    const buyQ = Math.max(1, Number(cfg.buyQuantity) || 1);
    const getQ = Math.max(1, Number(cfg.getQuantity) || 1);
    if (!cfg.rewardType || cfg.rewardType === 'free') {
      heroMainText = `B${buyQ}G${getQ}`;
      heroUnitText = 'FREE';
    } else if (cfg.rewardType === 'percentage_discount') {
      heroMainText = `${Number(cfg.rewardValue) || 0}`;
      heroUnitText = `% OFF ${getQ} ITEM${getQ > 1 ? 'S' : ''}`;
    } else if (cfg.rewardType === 'fixed_price') {
      heroMainText = `₹${Math.round(Number(cfg.rewardValue) || 0).toLocaleString('en-IN')}`;
      heroUnitText = 'REWARD PRICE';
    } else {
      heroMainText = `₹${Math.round(Number(cfg.rewardValue) || 0).toLocaleString('en-IN')}`;
      heroUnitText = 'OFF REWARD';
    }
  } else if (coupon.couponType === 'tiered') {
    const tiers = (coupon.tieredConfig?.tiers || []).filter(
      (t) => Number(t?.discountValue) > 0
    );
    const pctTiers = tiers.filter((t) => t.discountType !== 'fixed');
    if (pctTiers.length > 0) {
      const maxPct = Math.max(...pctTiers.map((t) => Number(t.discountValue) || 0));
      const minPct = Math.min(...pctTiers.map((t) => Number(t.discountValue) || 0));
      isUpTo = maxPct > minPct;
      heroMainText = `${maxPct}`;
      heroUnitText = '% OFF';
    } else if (tiers.length > 0) {
      const maxFixed = Math.max(...tiers.map((t) => Math.round(Number(t.discountValue) || 0)));
      const minFixed = Math.min(...tiers.map((t) => Math.round(Number(t.discountValue) || 0)));
      isUpTo = tiers.length > 1 && maxFixed > minFixed;
      heroMainText = `₹${maxFixed.toLocaleString('en-IN')}`;
      heroUnitText = 'OFF';
    } else {
      heroMainText = 'TIERED';
      heroUnitText = 'SAVINGS';
    }
  } else {
    const val = Math.max(0, Number(coupon.discountValue) || 0);
    const capVal = Math.round(Number(coupon.maxDiscountAmount) || 0);
    const capType = String(coupon.maxDiscountType || '').trim().toLowerCase();
    const isPctCap = capVal > 0 && (capType === 'percentage' || (!capType && capVal <= 100));
    const effectivePct =
      coupon.discountType === 'percentage' && isPctCap ? Math.min(val, capVal) : val;

    isUpTo = false;
    heroMainText =
      coupon.discountType === 'percentage'
        ? `${effectivePct}`
        : `₹${Math.round(val).toLocaleString('en-IN')}`;
    heroUnitText = coupon.discountType === 'percentage' ? '% OFF' : 'OFF';
  }

  const rawCollectionLabel = String(coupon.eligibleCollectionLabel || '').trim();
  const safeCollectionLabel =
    rawCollectionLabel && !hasClientNumericClaim(rawCollectionLabel)
      ? rawCollectionLabel.toUpperCase()
      : '';

  const descriptionText =
    String(coupon.customOfferDescription || '').trim() ||
    String(marketingSummary?.supportingText || '').trim() ||
    safeCollectionLabel;

  const conditionPills = [];
  if (coupon.couponType === 'category') {
    const targetCatNames =
      Array.isArray(coupon.targetCategories) && coupon.targetCategories.length > 0
        ? coupon.targetCategories
            .map((c) => String(c.categoryName || c.categorySlug || '').trim())
            .filter(Boolean)
        : [];
    if (category?.name) {
      const mainLabel = category.mainCategory ? `${category.mainCategory} · ` : '';
      const extraSuffix = targetCatNames.length > 1 ? ` (+${targetCatNames.length - 1})` : '';
      conditionPills.push(`CATEGORY: ${mainLabel}${category.name}${extraSuffix}`.toUpperCase());
    } else if (targetCatNames.length > 0) {
      conditionPills.push(`CATEGORY: ${targetCatNames.join(', ').toUpperCase()}`);
    }
  } else if (safeCollectionLabel && String(coupon.customOfferDescription || '').trim()) {
    conditionPills.push(safeCollectionLabel);
  }
  if (coupon.firstOrderOnly || coupon.couponType === 'first_order') {
    conditionPills.push('FIRST ORDER ONLY');
  }
  if (Number(coupon.minOrderValue) > 0) {
    conditionPills.push(
      `MIN. CART: ₹${Math.round(Number(coupon.minOrderValue)).toLocaleString('en-IN')}`
    );
  }
  if (marketingSummary?.maxCapText) {
    conditionPills.push(marketingSummary.maxCapText);
  } else if (Number(coupon.maxDiscountAmount) > 0) {
    const capVal = Math.round(Number(coupon.maxDiscountAmount));
    const capType = String(coupon.maxDiscountType || '').trim().toLowerCase();
    const isPctCap = capType === 'percentage' || (!capType && capVal <= 100);
    conditionPills.push(
      isPctCap
        ? `MAX CAP: ${capVal}%`
        : `MAX SAVINGS: ₹${capVal.toLocaleString('en-IN')}`
    );
  }

  let expiryLabel = null;
  if (coupon.expiryDate) {
    const dt = new Date(coupon.expiryDate);
    if (!Number.isNaN(dt.getTime())) {
      expiryLabel = `VALID UNTIL: ${dt
        .toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
        .toUpperCase()}`;
    }
  }

  return {
    eyebrowText,
    heroMainText,
    heroUnitText,
    descriptionText,
    conditionPills,
    expiryLabel,
    isUpTo,
  };
};
