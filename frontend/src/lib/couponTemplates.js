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

export const DEFAULT_TEMPLATE_BY_TYPE = {
  percentage: 'seasonal_premium',
  fixed: 'premium_campaign',
  free_shipping: 'veyncore_signature',
  category: 'seasonal_premium',
  product: 'veyncore_signature',
  cart_value: 'veyncore_signature',
  first_order: 'editorial_luxury',
  bogo: 'seasonal_premium',
  tiered: 'premium_campaign',
  custom: 'seasonal_premium',
};

export function getDefaultTemplateForPromotion(couponType = 'percentage', discountType = 'percentage') {
  if ((couponType === 'percentage' || couponType === 'custom') && discountType === 'fixed') {
    return 'premium_campaign';
  }
  return DEFAULT_TEMPLATE_BY_TYPE[couponType] || 'seasonal_premium';
}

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

export const PROMO_IMAGE_DISPLAY_MODES = [
  {
    id: 'template',
    label: 'Template-Based Poster',
    shortLabel: 'Template Poster',
    description: 'Uses the dynamic VEYNCORE campaign typography & color template without custom image overlay.',
  },
  {
    id: 'background',
    label: 'Background Image + Dynamic Text',
    shortLabel: 'Background + Text',
    description: 'Displays your uploaded photo behind a readability scrim with dynamic headline & discount text.',
  },
  {
    id: 'artwork',
    label: 'Custom Promotional Artwork',
    shortLabel: 'Custom Artwork',
    description: 'Displays your designed graphic cleanly without duplicate SALE/discount headline overlays.',
  },
];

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

  const promoImage = String(rawDesign.promoImage || '').trim();
  const promoImagePublicId = String(rawDesign.promoImagePublicId || '').trim();
  const rawImgMode = String(rawDesign.promoImageDisplayMode || '').trim().toLowerCase();
  const promoImageWidth = Number(rawDesign.promoImageWidth) || 0;
  const promoImageHeight = Number(rawDesign.promoImageHeight) || 0;
  const promoImageSize = Number(rawDesign.promoImageSize) || 0;
  const promoImageFilename = String(rawDesign.promoImageFilename || '').trim();

  const imageDisplayMode = !promoImage || rawImgMode === 'template'
    ? 'template'
    : rawImgMode === 'artwork'
      ? 'artwork'
      : 'background';

  const hasExplicitVisualDesign =
    couponType === 'custom' ||
    Boolean(rawTemplateId) ||
    Boolean(
      rawDesign.bgColor ||
      rawDesign.accentColor ||
      (promoImage && imageDisplayMode !== 'template')
    );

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
      promoImage,
      promoImagePublicId,
      promoImageDisplayMode: rawImgMode || (promoImage ? 'background' : 'template'),
      imageDisplayMode,
      promoImageWidth,
      promoImageHeight,
      promoImageSize,
      promoImageFilename,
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
    promoImagePublicId,
    promoImageDisplayMode: rawImgMode || (promoImage ? 'background' : 'template'),
    imageDisplayMode,
    promoImageWidth,
    promoImageHeight,
    promoImageSize,
    promoImageFilename,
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

export const PROMOTION_DISPLAY_MODES = [
  { id: 'off', label: 'OFF', description: 'e.g. 15% OFF or ₹200 OFF' },
  { id: 'upto', label: 'UP TO', description: 'e.g. UP TO 15% or UP TO ₹500' },
  { id: 'custom', label: 'CUSTOM', description: 'Exact custom promotional wording' },
];

export const resolvePromotionDisplayMode = (coupon) => {
  if (!coupon) return 'off';
  const mc = coupon.marketingConfig && typeof coupon.marketingConfig === 'object'
    ? coupon.marketingConfig
    : null;

  const explicitMode = String(mc?.displayMode || '').trim().toLowerCase();
  if (['off', 'upto', 'custom'].includes(explicitMode)) {
    return explicitMode;
  }

  const legacyFmt = String(mc?.displayFormat || '').trim().toLowerCase();
  if (legacyFmt === 'custom_text' || (coupon.couponType === 'custom' && coupon.discountType === 'none')) {
    return 'custom';
  }
  if (mc && typeof mc.showUpTo === 'boolean') {
    return mc.showUpTo ? 'upto' : 'off';
  }
  const style = String(coupon.marketingDisplayStyle || '').trim().toLowerCase();
  if (style === 'upto') return 'upto';
  if (style === 'flat') return 'off';

  if (coupon.couponType === 'tiered') {
    const tiers = (coupon.tieredConfig?.tiers || []).filter((t) => Number(t?.discountValue) > 0);
    if (tiers.length > 1) {
      const vals = tiers.map((t) => Number(t.discountValue) || 0);
      if (Math.max(...vals) > Math.min(...vals)) return 'upto';
    }
  }
  return 'off';
};

/**
 * Single centralized formatter for all customer-facing & Admin promotion display text.
 * Enforces strict mutual exclusion between OFF, UP TO, and CUSTOM modes:
 * - OFF mode:   "15% OFF" or "₹200 OFF" (never "UP TO")
 * - UP TO mode: "UP TO 15%" or "UP TO ₹500" (never "OFF")
 * - CUSTOM mode: exact admin customDisplayText verbatim
 */
export const formatPromotionDisplayText = ({
  couponType = 'percentage',
  discountType = 'percentage',
  discountValue = 0,
  displayMode = 'off',
  customDisplayText = '',
  customOfferTitle = '',
  bogoConfig = null,
  tieredConfig = null,
  marketingSummary = null,
  showDiscountValue = true,
} = {}) => {
  const mode = ['off', 'upto', 'custom'].includes(displayMode) ? displayMode : 'off';
  const cleanCustomText = String(customDisplayText || '').trim();
  const cleanCustomFallback = String(customOfferTitle || '').trim();

  if (mode === 'custom') {
    const exactText = cleanCustomText || cleanCustomFallback || 'SPECIAL OFFER';
    return {
      displayMode: 'custom',
      heroLockupType: 'banner_text',
      isCustomExact: true,
      isUpTo: false,
      heroKickerText: '',
      heroMainText: exactText,
      heroUnitText: '',
      offLabelText: '',
      discountSymbol: '',
      fullHeadlineLabel: exactText,
    };
  }

  const isFreeShipping =
    couponType === 'free_shipping' ||
    discountType === 'free_shipping' ||
    (couponType === 'custom' && discountType === 'free_shipping');

  if (isFreeShipping) {
    return {
      displayMode: mode,
      heroLockupType: 'banner_text',
      isCustomExact: false,
      isUpTo: false,
      heroKickerText: '',
      heroMainText: 'FREE SHIPPING',
      heroUnitText: '',
      offLabelText: '',
      discountSymbol: '',
      fullHeadlineLabel: 'FREE SHIPPING',
    };
  }

  if (couponType === 'custom' && discountType === 'none') {
    const title = cleanCustomText || cleanCustomFallback || 'SPECIAL OFFER';
    return {
      displayMode: 'custom',
      heroLockupType: 'banner_text',
      isCustomExact: true,
      isUpTo: false,
      heroKickerText: '',
      heroMainText: title,
      heroUnitText: '',
      offLabelText: '',
      discountSymbol: '',
      fullHeadlineLabel: title,
    };
  }

  if (couponType === 'bogo') {
    const cfg = marketingSummary?.bogoSummary || bogoConfig || {};
    const buyQty = Math.max(1, Number(cfg.buyQuantity) || 1);
    const getQty = Math.max(1, Number(cfg.getQuantity) || 1);
    const rewardType = cfg.rewardType || 'free';
    const rewardVal = Number(cfg.rewardValue) || 0;
    let rewardLine = 'FREE';
    if (rewardType === 'percentage_discount') {
      rewardLine = `${rewardVal}% OFF`;
    } else if (rewardType === 'fixed_price') {
      rewardLine = `AT ₹${Math.round(rewardVal).toLocaleString('en-IN')}`;
    } else if (rewardType === 'fixed_discount') {
      rewardLine = `₹${Math.round(rewardVal).toLocaleString('en-IN')} OFF`;
    }
    return {
      displayMode: mode,
      heroLockupType: 'bogo',
      isCustomExact: false,
      isUpTo: false,
      heroKickerText: '',
      heroMainText: `B${buyQty}G${getQty}`,
      heroUnitText: rewardLine,
      offLabelText: '',
      discountSymbol: '',
      fullHeadlineLabel: `BUY ${buyQty} GET ${getQty} ${rewardLine}`.trim(),
      bogoDisplay: { buyQty, getQty, rewardType, rewardValue: rewardVal, rewardLine },
    };
  }

  const isUpTo = mode === 'upto';

  if (couponType === 'tiered') {
    const tiers = (tieredConfig?.tiers || []).filter((t) => Number(t?.discountValue) > 0);
    const pctTiers = tiers.filter((t) => t.discountType !== 'fixed');
    if (pctTiers.length > 0) {
      const maxPct = Math.max(...pctTiers.map((t) => Number(t.discountValue) || 0));
      return {
        displayMode: mode,
        heroLockupType: 'percentage',
        isCustomExact: false,
        isUpTo,
        heroKickerText: isUpTo ? 'UP TO' : '',
        heroMainText: showDiscountValue ? `${maxPct}` : '',
        heroUnitText: isUpTo ? '%' : '% OFF',
        offLabelText: isUpTo ? '' : 'OFF',
        discountSymbol: showDiscountValue ? '%' : '',
        fullHeadlineLabel: showDiscountValue
          ? isUpTo
            ? `UP TO ${maxPct}%`
            : `${maxPct}% OFF`
          : isUpTo
          ? 'UP TO'
          : 'OFF',
      };
    }
    if (tiers.length > 0) {
      const maxFixed = Math.max(...tiers.map((t) => Math.round(Number(t.discountValue) || 0)));
      const amtStr = `₹${maxFixed.toLocaleString('en-IN')}`;
      return {
        displayMode: mode,
        heroLockupType: 'fixed',
        isCustomExact: false,
        isUpTo,
        heroKickerText: isUpTo ? 'UP TO' : '',
        heroMainText: showDiscountValue ? amtStr : '',
        heroUnitText: isUpTo ? '' : 'OFF',
        offLabelText: isUpTo ? '' : 'OFF',
        discountSymbol: '₹',
        fullHeadlineLabel: showDiscountValue
          ? isUpTo
            ? `UP TO ${amtStr}`
            : `${amtStr} OFF`
          : isUpTo
          ? 'UP TO'
          : 'OFF',
      };
    }
    return {
      displayMode: mode,
      heroLockupType: 'banner_text',
      isCustomExact: false,
      isUpTo: false,
      heroKickerText: '',
      heroMainText: 'TIERED SAVINGS',
      heroUnitText: '',
      offLabelText: '',
      discountSymbol: '',
      fullHeadlineLabel: 'TIERED SAVINGS',
    };
  }

  const isFixed =
    discountType === 'fixed' || couponType === 'fixed';

  if (isFixed) {
    const val = Math.max(0, Math.round(Number(discountValue) || 0));
    const amtStr = `₹${val.toLocaleString('en-IN')}`;
    return {
      displayMode: mode,
      heroLockupType: 'fixed',
      isCustomExact: false,
      isUpTo,
      heroKickerText: isUpTo ? 'UP TO' : '',
      heroMainText: showDiscountValue ? amtStr : '',
      heroUnitText: isUpTo ? '' : 'OFF',
      offLabelText: isUpTo ? '' : 'OFF',
      discountSymbol: '₹',
      fullHeadlineLabel: showDiscountValue
        ? isUpTo
          ? `UP TO ${amtStr}`
          : `${amtStr} OFF`
        : isUpTo
        ? 'UP TO'
        : 'OFF',
    };
  }

  // Percentage format (no duplicate %, no ₹, never UP TO + OFF together)
  const pctVal = Math.max(0, Number(discountValue) || 0);
  const pctStr = `${pctVal}`;
  return {
    displayMode: mode,
    heroLockupType: 'percentage',
    isCustomExact: false,
    isUpTo,
    heroKickerText: isUpTo ? 'UP TO' : '',
    heroMainText: showDiscountValue ? pctStr : '',
    heroUnitText: isUpTo ? '%' : '% OFF',
    offLabelText: isUpTo ? '' : 'OFF',
    discountSymbol: showDiscountValue ? '%' : '',
    fullHeadlineLabel: showDiscountValue
      ? isUpTo
        ? `UP TO ${pctStr}%`
        : `${pctStr}% OFF`
      : isUpTo
      ? 'UP TO'
      : 'OFF',
  };
};

export const DISPLAY_FORMAT_OPTIONS = [
  { id: 'percent_off', label: 'Percentage (% OFF)', groups: ['percentage'] },
  { id: 'percent_word', label: 'Percentage Word (PERCENT OFF)', groups: ['percentage'] },
  { id: 'fixed_off', label: 'Rupee Amount (₹ OFF)', groups: ['fixed'] },
  { id: 'save_fixed', label: 'Save Prefix (SAVE ₹X)', groups: ['fixed'] },
  { id: 'bogo_custom', label: 'Buy X Get Y Lockup', groups: ['bogo'] },
  { id: 'auto', label: 'Tiered Offer + Ladder', groups: ['tiered'] },
  { id: 'free_shipping', label: 'Free Shipping (FREE SHIPPING)', groups: ['free_shipping', 'custom'] },
  { id: 'custom_text', label: 'Custom Display Text', groups: ['percentage', 'fixed', 'free_shipping', 'tiered', 'bogo', 'custom'] },
];

export const getDisplayFormatsForRule = (couponType, discountType = 'percentage') => {
  const group =
    couponType === 'free_shipping' || discountType === 'free_shipping'
      ? 'free_shipping'
      : couponType === 'bogo'
      ? 'bogo'
      : couponType === 'tiered'
      ? 'tiered'
      : discountType === 'fixed' || couponType === 'fixed'
      ? 'fixed'
      : 'percentage';
  return DISPLAY_FORMAT_OPTIONS.filter((opt) => opt.groups.includes(group));
};

/**
 * Formats display strings & eligibility pills identically for Storefront and Admin Preview.
 * Single Source of Truth across Admin Live Preview, Admin Cards, Poster, and Floating Widget.
 */
export const buildOfferDisplayProps = (coupon, category = null, marketingSummary = null) => {
  if (!coupon) {
    return {
      displayMode: 'off',
      eyebrowText: 'SPECIAL OFFER',
      secondaryHeadingText: '',
      heroMainText: '20',
      heroUnitText: '% OFF',
      offLabelText: 'OFF',
      discountSymbol: '%',
      heroLockupType: 'percentage',
      heroKickerText: '',
      isCustomExact: false,
      fullHeadlineLabel: '20% OFF',
      bogoDisplay: null,
      tierItems: [],
      tierBasis: 'quantity',
      descriptionText: '',
      additionalBadgeText: '',
      conditionPills: [],
      expiryLabel: null,
      footerText: '',
      isUpTo: false,
      showDiscountValue: true,
    };
  }

  const mc = coupon.marketingConfig && typeof coupon.marketingConfig === 'object'
    ? coupon.marketingConfig
    : null;

  const showMainHeading = mc ? mc.showMainHeading !== false : true;
  const showSecondaryHeading = Boolean(mc?.showSecondaryHeading);
  const secondaryHeadingText = showSecondaryHeading
    ? String(mc?.secondaryHeading || '').trim().toUpperCase()
    : '';
  const showDiscountValue = mc ? mc.showDiscountValue !== false : true;
  const showAdditionalText = mc ? mc.showAdditionalText !== false : true;
  const showDescription = mc ? mc.showDescription !== false : true;
  const isFreeShipping =
    coupon.couponType === 'free_shipping' ||
    coupon.discountType === 'free_shipping';
  const isNonDiscountCustom =
    coupon.couponType === 'custom' && coupon.discountType === 'none';
  const showMaxCap =
    !isFreeShipping && !isNonDiscountCustom && (mc ? Boolean(mc.showMaxCap) : true);
  const showConditionPills = mc ? mc.showConditionPills !== false : true;
  const footerText = mc?.showFooterText ? String(mc?.footerText || '').trim() : '';

  const isFixedCoupon =
    !isFreeShipping &&
    !isNonDiscountCustom &&
    coupon.couponType !== 'bogo' &&
    coupon.couponType !== 'tiered' &&
    (coupon.discountType === 'fixed' || coupon.couponType === 'fixed');

  const displayMode = resolvePromotionDisplayMode(coupon);

  // Derive custom wording for legacy custom_text / save_fixed / percent_word if displayMode === 'custom'
  let resolvedCustomText = String(mc?.customDisplayText || '').trim();
  if (displayMode === 'custom' && !resolvedCustomText) {
    const legacyFmt = String(mc?.displayFormat || '').trim().toLowerCase();
    if (legacyFmt === 'save_fixed') {
      resolvedCustomText = `SAVE ₹${Math.round(Number(coupon.discountValue) || 0).toLocaleString('en-IN')}`;
    } else if (legacyFmt === 'free_gift') {
      resolvedCustomText = 'FREE GIFT';
    } else if (legacyFmt === 'free_shipping') {
      resolvedCustomText = 'FREE SHIPPING';
    } else if (coupon.customOfferTitle) {
      resolvedCustomText = String(coupon.customOfferTitle).trim();
    }
  }

  const cleanEyebrowCandidate = [
    coupon.marketingEyebrow,
    coupon.customOfferTitle,
    coupon.marketingHeadline,
  ]
    .map((v) => String(v || '').trim())
    .find((v) => v && !hasClientNumericClaim(v));

  const eyebrowText = !showMainHeading
    ? ''
    : cleanEyebrowCandidate ||
      (isFreeShipping
        ? 'DELIVERY PERK'
        : coupon.couponType === 'bogo'
        ? 'BOGO'
        : coupon.couponType === 'tiered'
        ? 'TIERED'
        : coupon.firstOrderOnly || coupon.couponType === 'first_order'
        ? 'FIRST ORDER'
        : isFixedCoupon
        ? 'FLAT'
        : 'SALE');

  let tierItems = Array.isArray(marketingSummary?.tierItems) ? marketingSummary.tierItems : [];
  const tierBasis =
    marketingSummary?.tierBasis ||
    (coupon.tieredConfig?.tierBasis === 'subtotal' ? 'subtotal' : 'quantity');

  if (coupon.couponType === 'tiered' && tierItems.length === 0) {
    tierItems = [...(coupon.tieredConfig?.tiers || [])]
      .filter((t) => Number(t?.discountValue) > 0 && Number(t?.minThreshold) > 0)
      .sort((a, b) => Number(a.minThreshold) - Number(b.minThreshold))
      .map((t) => ({
        minThreshold: Number(t.minThreshold),
        discountType: t.discountType === 'fixed' ? 'fixed' : 'percentage',
        discountValue: Number(t.discountValue),
        label: String(t.label || '').trim(),
      }));
  }

  const formatted = formatPromotionDisplayText({
    couponType: coupon.couponType,
    discountType: coupon.discountType,
    discountValue: coupon.discountValue,
    displayMode,
    customDisplayText: resolvedCustomText,
    customOfferTitle: coupon.customOfferTitle,
    bogoConfig: coupon.bogoConfig,
    tieredConfig: coupon.tieredConfig,
    marketingSummary,
    showDiscountValue,
  });

  const rawCollectionLabel = String(coupon.eligibleCollectionLabel || '').trim();
  const safeCollectionLabel =
    showAdditionalText && rawCollectionLabel && !hasClientNumericClaim(rawCollectionLabel)
      ? rawCollectionLabel.toUpperCase()
      : '';

  const hasExplicitDescFlag = Boolean(mc && typeof mc.showDescription === 'boolean');
  const descriptionText = !showDescription
    ? ''
    : String(coupon.customOfferDescription || '').trim() ||
      (hasExplicitDescFlag
        ? ''
        : String(marketingSummary?.supportingText || '').trim() || safeCollectionLabel);

  const conditionPills = [];
  if (showConditionPills) {
    if (isFreeShipping) {
      const reg = coupon.shippingConfig?.applicableRegions || 'all';
      if (reg === 'outside_kerala') {
        conditionPills.push('OUTSIDE KERALA SHIPPING WAIVED');
      } else if (reg === 'kerala') {
        conditionPills.push('KERALA FREE SHIPPING');
      } else {
        conditionPills.push('ALL INDIA FREE DELIVERY');
      }
    }
    if (coupon.couponType === 'category' || (Array.isArray(coupon.targetCategories) && coupon.targetCategories.length > 0)) {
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
    }
    if (safeCollectionLabel && !conditionPills.includes(safeCollectionLabel) && safeCollectionLabel !== descriptionText.toUpperCase()) {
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
  } else if (safeCollectionLabel) {
    conditionPills.push(safeCollectionLabel);
  }

  if (showMaxCap && Number(coupon.maxDiscountAmount) > 0) {
    if (marketingSummary?.maxCapText) {
      conditionPills.push(marketingSummary.maxCapText);
    } else {
      const capVal = Math.round(Number(coupon.maxDiscountAmount));
      const capType = String(coupon.maxDiscountType || '').trim().toLowerCase();
      const isPctCap = capType === 'percentage' || (!capType && capVal <= 100);
      conditionPills.push(
        isPctCap
          ? `MAX CAP: ${capVal}%`
          : `MAX SAVINGS: ₹${capVal.toLocaleString('en-IN')}`
      );
    }
  }

  let expiryLabel = null;
  if (showConditionPills && coupon.expiryDate) {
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
    displayMode: formatted.displayMode,
    eyebrowText,
    secondaryHeadingText,
    heroMainText: formatted.heroMainText,
    heroUnitText: formatted.heroUnitText,
    offLabelText: formatted.offLabelText,
    discountSymbol: formatted.discountSymbol,
    heroLockupType: formatted.heroLockupType,
    heroKickerText: formatted.heroKickerText,
    isCustomExact: formatted.isCustomExact,
    fullHeadlineLabel: formatted.fullHeadlineLabel,
    bogoDisplay: formatted.bogoDisplay || null,
    tierItems,
    tierBasis,
    descriptionText,
    additionalBadgeText: safeCollectionLabel,
    conditionPills,
    expiryLabel,
    footerText,
    isUpTo: formatted.isUpTo,
    showDiscountValue,
  };
};
