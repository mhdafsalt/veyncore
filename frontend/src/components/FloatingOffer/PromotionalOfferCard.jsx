'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { resolveEffectiveOfferDesign, hexToRgba } from '@/lib/couponTemplates';
import './PromotionalOfferCard.css';

/**
 * Lightweight, template-conditional vector SVG artwork components.
 * Only the active template's vector group mounts in the DOM.
 */
function TemplateDecorations({ templateId, accentColor, secondaryAccent, textColor, isLight }) {
  if (templateId === 'legacy') return null;

  const strokeSoft = hexToRgba(accentColor, isLight ? 0.34 : 0.28);
  const fillSoft = hexToRgba(accentColor, isLight ? 0.12 : 0.14);

  switch (templateId) {
    case 'veyncore_signature':
      return (
        <div className="vc-promo-decor vc-promo-decor--signature" aria-hidden="true">
          <div className="vc-promo-editorial-border" style={{ borderColor: hexToRgba(textColor, 0.14) }} />
          <svg className="vc-promo-svg vc-promo-svg--welcome-crest" viewBox="0 0 120 40" fill="none">
            <line x1="0" y1="20" x2="44" y2="20" stroke={hexToRgba(textColor, 0.25)} strokeWidth="1" />
            <rect x="54" y="14" width="12" height="12" stroke={accentColor} strokeWidth="1.2" transform="rotate(45 60 20)" />
            <line x1="76" y1="20" x2="120" y2="20" stroke={hexToRgba(textColor, 0.25)} strokeWidth="1" />
          </svg>
        </div>
      );

    case 'editorial_luxury':
      return (
        <div className="vc-promo-decor vc-promo-decor--editorial-luxury" aria-hidden="true">
          <div className="vc-promo-voucher-double-frame" style={{ borderColor: hexToRgba(accentColor, 0.42) }} />
          <svg className="vc-promo-svg vc-promo-svg--gift-seal" viewBox="0 0 64 64" fill="none">
            <circle cx="32" cy="32" r="24" fill={hexToRgba(accentColor, 0.08)} stroke={hexToRgba(accentColor, 0.42)} strokeWidth="1.2" strokeDasharray="3 2" />
            <circle cx="32" cy="32" r="17" stroke={hexToRgba(accentColor, 0.32)} strokeWidth="0.9" />
          </svg>
        </div>
      );

    case 'premium_campaign':
      return (
        <div className="vc-promo-decor vc-promo-decor--premium-campaign" aria-hidden="true">
          <svg className="vc-promo-svg vc-promo-svg--couture-arcs" viewBox="0 0 400 400" fill="none">
            <circle cx="200" cy="140" r="145" stroke={hexToRgba(accentColor, 0.22)} strokeWidth="1" />
            <circle cx="200" cy="140" r="175" stroke="rgba(255,255,255,0.09)" strokeWidth="1" strokeDasharray="4 6" />
          </svg>
          <div className="vc-promo-couture-frame" style={{ borderColor: hexToRgba(accentColor, 0.32) }} />
        </div>
      );

    case 'seasonal_premium':
      return (
        <div className="vc-promo-decor vc-promo-decor--seasonal-premium" aria-hidden="true">
          <div className="vc-promo-voucher-double-frame" style={{ borderColor: hexToRgba(accentColor, 0.45) }} />
          <svg className="vc-promo-svg vc-promo-svg--gift-seal" viewBox="0 0 64 64" fill="none">
            <polygon points="32,8 37,24 54,24 40,34 45,50 32,40 19,50 24,34 10,24 27,24" fill={hexToRgba(accentColor, 0.14)} stroke={hexToRgba(accentColor, 0.42)} strokeWidth="1" />
          </svg>
        </div>
      );

    case 'onam':
      return (
        <div className="vc-promo-decor vc-promo-decor--onam" aria-hidden="true">
          {/* Kasavu woven temple gold bands top & bottom */}
          <div className="vc-promo-kasavu-band vc-promo-kasavu-band--top" />
          <div className="vc-promo-kasavu-band vc-promo-kasavu-band--bottom" />
          {/* Central Pookalam subtle radial floral mandala watermark */}
          <svg
            className="vc-promo-svg vc-promo-svg--pookalam"
            viewBox="0 0 240 240"
            fill="none"
          >
            <circle cx="120" cy="120" r="106" stroke={strokeSoft} strokeWidth="1.5" strokeDasharray="5 5" />
            <circle cx="120" cy="120" r="82" stroke={hexToRgba(accentColor, 0.24)} strokeWidth="1.2" />
            <circle cx="120" cy="120" r="52" fill={fillSoft} stroke={strokeSoft} strokeWidth="1" />
            {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => (
              <path
                key={deg}
                d="M120 26 C132 54, 132 82, 120 106 C108 82, 108 54, 120 26 Z"
                fill={hexToRgba(accentColor, 0.10)}
                stroke={strokeSoft}
                strokeWidth="0.8"
                transform={`rotate(${deg} 120 120)`}
              />
            ))}
            <circle cx="120" cy="120" r="18" fill={hexToRgba(accentColor, 0.28)} />
          </svg>
          {/* Left & Right banana leaf corner accents */}
          <svg className="vc-promo-svg vc-promo-svg--corner-tl" viewBox="0 0 96 96" fill="none">
            <path d="M4 90 C10 42, 42 12, 92 6 C70 36, 42 64, 4 90 Z" fill="rgba(74, 222, 128, 0.14)" stroke={strokeSoft} strokeWidth="1" />
            <path d="M12 78 C24 52, 46 30, 74 16" stroke={strokeSoft} strokeWidth="0.9" />
          </svg>
          <svg className="vc-promo-svg vc-promo-svg--corner-tr" viewBox="0 0 96 96" fill="none">
            <path d="M92 90 C86 42, 54 12, 4 6 C26 36, 54 64, 92 90 Z" fill="rgba(74, 222, 128, 0.14)" stroke={strokeSoft} strokeWidth="1" />
            <path d="M84 78 C72 52, 50 30, 22 16" stroke={strokeSoft} strokeWidth="0.9" />
          </svg>
        </div>
      );

    case 'christmas':
      return (
        <div className="vc-promo-decor vc-promo-decor--christmas" aria-hidden="true">
          <div className="vc-promo-editorial-border" style={{ borderColor: hexToRgba(accentColor, 0.28) }} />
          {/* Delicate arched gold garland & ornaments clear of logo and close button */}
          <svg className="vc-promo-svg vc-promo-svg--xmas-top" viewBox="0 0 360 60" fill="none">
            <path d="M12 6 Q180 20 348 6" stroke={hexToRgba(accentColor, 0.42)} strokeWidth="1" fill="none" />
            <line x1="34" y1="10" x2="34" y2="26" stroke={hexToRgba(accentColor, 0.6)} strokeWidth="1" />
            <circle cx="34" cy="32" r="5" fill={accentColor} fillOpacity="0.82" />
            <line x1="296" y1="12" x2="296" y2="25" stroke={hexToRgba(accentColor, 0.6)} strokeWidth="1" />
            <circle cx="296" cy="30" r="4.5" fill={accentColor} fillOpacity="0.82" />
            <g stroke={hexToRgba(textColor, 0.35)} strokeWidth="1" strokeLinecap="round">
              <path d="M58 34 L58 42 M54 38 L62 38 M55 35 L61 41 M61 35 L55 41" />
              <path d="M326 42 L326 50 M322 46 L330 46 M323 43 L329 49 M329 43 L323 49" />
            </g>
          </svg>
          {/* Minimalist stylized pine & star watermarks tucked into lower corners */}
          <svg className="vc-promo-svg vc-promo-svg--xmas-bottom-left" viewBox="0 0 90 90" fill="none">
            <polygon points="32,18 16,46 48,46" fill={hexToRgba(accentColor, 0.14)} />
            <polygon points="32,34 10,68 54,68" fill={hexToRgba(accentColor, 0.18)} />
            <polygon points="32,10 33.8,14.2 38.2,14.2 34.7,16.8 36,21 32,18.4 28,21 29.3,16.8 25.8,14.2 30.2,14.2" fill={accentColor} fillOpacity="0.7" />
          </svg>
          <svg className="vc-promo-svg vc-promo-svg--xmas-bottom-right" viewBox="0 0 80 60" fill="none">
            <path d="M52 16 L54 22 L60 24 L54 26 L52 32 L50 26 L44 24 L50 22 Z" fill={hexToRgba(accentColor, 0.38)} />
            <circle cx="28" cy="40" r="1.5" fill={hexToRgba(textColor, 0.35)} />
            <circle cx="64" cy="44" r="1.5" fill={hexToRgba(accentColor, 0.45)} />
          </svg>
        </div>
      );

    case 'eid':
      return (
        <div className="vc-promo-decor vc-promo-decor--eid" aria-hidden="true">
          {/* Geometric Lattice Frame */}
          <div className="vc-promo-eid-frame" style={{ borderColor: hexToRgba(accentColor, 0.38) }} />
          {/* Crescent Moon + Star */}
          <svg className="vc-promo-svg vc-promo-svg--eid-crescent" viewBox="0 0 90 90" fill="none">
            <path
              d="M54 16 C35 16 20 31 20 50 C20 69 35 84 54 84 C43 79 36 66 36 50 C36 34 43 21 54 16 Z"
              fill={hexToRgba(accentColor, 0.28)}
              stroke={hexToRgba(accentColor, 0.65)}
              strokeWidth="1.2"
            />
            <polygon points="62,36 64,41 69,41 65,44 67,49 62,46 57,49 59,44 55,41 60,41" fill={accentColor} fillOpacity="0.75" />
          </svg>
          {/* Twin Hanging Fanoos Lanterns */}
          <svg className="vc-promo-svg vc-promo-svg--eid-lantern-left" viewBox="0 0 48 92" fill="none">
            <line x1="24" y1="0" x2="24" y2="24" stroke={hexToRgba(accentColor, 0.65)} strokeWidth="1.2" />
            <path d="M16 24 L32 24 L36 32 L12 32 Z" fill={hexToRgba(accentColor, 0.25)} stroke={accentColor} strokeWidth="1.1" />
            <rect x="14" y="32" width="20" height="28" rx="3" fill={hexToRgba(accentColor, 0.14)} stroke={accentColor} strokeWidth="1.1" />
            <path d="M14 60 L34 60 L24 72 Z" fill={hexToRgba(accentColor, 0.28)} stroke={accentColor} strokeWidth="1.1" />
            <circle cx="24" cy="46" r="4" fill={accentColor} fillOpacity="0.65" />
          </svg>
          <svg className="vc-promo-svg vc-promo-svg--eid-lantern-right" viewBox="0 0 48 76" fill="none">
            <line x1="24" y1="0" x2="24" y2="18" stroke={hexToRgba(accentColor, 0.65)} strokeWidth="1.2" />
            <path d="M17 18 L31 18 L34 25 L14 25 Z" fill={hexToRgba(accentColor, 0.25)} stroke={accentColor} strokeWidth="1.1" />
            <rect x="16" y="25" width="16" height="22" rx="2.5" fill={hexToRgba(accentColor, 0.14)} stroke={accentColor} strokeWidth="1.1" />
            <path d="M16 47 L32 47 L24 57 Z" fill={hexToRgba(accentColor, 0.28)} stroke={accentColor} strokeWidth="1.1" />
            <circle cx="24" cy="36" r="3" fill={accentColor} fillOpacity="0.65" />
          </svg>
        </div>
      );

    case 'new_year':
      return (
        <div className="vc-promo-decor vc-promo-decor--new-year" aria-hidden="true">
          {/* Top-left & Top-right fireworks starbursts */}
          <svg className="vc-promo-svg vc-promo-svg--ny-burst-l" viewBox="0 0 120 120" fill="none">
            {[0, 24, 48, 72, 96, 120, 144, 168, 192, 216, 240, 264, 288, 312, 336].map((deg) => (
              <line
                key={deg}
                x1="60"
                y1="60"
                x2="60"
                y2={deg % 48 === 0 ? '14' : '28'}
                stroke={deg % 48 === 0 ? hexToRgba(accentColor, 0.6) : 'rgba(203, 213, 225, 0.35)'}
                strokeWidth={deg % 48 === 0 ? '1.3' : '0.9'}
                strokeLinecap="round"
                transform={`rotate(${deg} 60 60)`}
              />
            ))}
            <circle cx="60" cy="60" r="4" fill={accentColor} fillOpacity="0.85" />
          </svg>
          <svg className="vc-promo-svg vc-promo-svg--ny-burst-r" viewBox="0 0 100 100" fill="none">
            {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => (
              <line
                key={deg}
                x1="50"
                y1="50"
                x2="50"
                y2={deg % 60 === 0 ? '12' : '24'}
                stroke={hexToRgba(accentColor, 0.45)}
                strokeWidth="1.1"
                strokeLinecap="round"
                transform={`rotate(${deg} 50 50)`}
              />
            ))}
            <circle cx="50" cy="50" r="3" fill="#CBD5E1" fillOpacity="0.8" />
          </svg>
          {/* Floating champagne shimmer confetti */}
          <svg className="vc-promo-svg vc-promo-svg--ny-confetti" viewBox="0 0 380 80" fill="none">
            <rect x="34" y="54" width="6" height="2.5" rx="1" fill={accentColor} fillOpacity="0.6" transform="rotate(28 34 54)" />
            <circle cx="96" cy="24" r="2" fill="#E2E8F0" fillOpacity="0.55" />
            <rect x="282" y="18" width="7" height="2.5" rx="1" fill={accentColor} fillOpacity="0.65" transform="rotate(-24 282 18)" />
            <circle cx="342" cy="52" r="2.2" fill={accentColor} fillOpacity="0.65" />
          </svg>
        </div>
      );

    case 'welcome':
      return (
        <div className="vc-promo-decor vc-promo-decor--welcome" aria-hidden="true">
          <div className="vc-promo-editorial-border" style={{ borderColor: hexToRgba(textColor, 0.16) }} />
          {/* Architectural monogram emblem watermark */}
          <svg className="vc-promo-svg vc-promo-svg--welcome-crest" viewBox="0 0 120 40" fill="none">
            <line x1="0" y1="20" x2="40" y2="20" stroke={hexToRgba(textColor, 0.25)} strokeWidth="1" />
            <rect x="52" y="12" width="16" height="16" stroke={hexToRgba(accentColor, 0.65)} strokeWidth="1" transform="rotate(45 60 20)" />
            <line x1="80" y1="20" x2="120" y2="20" stroke={hexToRgba(textColor, 0.25)} strokeWidth="1" />
          </svg>
        </div>
      );

    case 'premium_sale':
      return (
        <div className="vc-promo-decor vc-promo-decor--premium-sale" aria-hidden="true">
          <svg className="vc-promo-svg vc-promo-svg--couture-arcs" viewBox="0 0 400 400" fill="none">
            <circle cx="200" cy="140" r="145" stroke={hexToRgba(accentColor, 0.16)} strokeWidth="1" />
            <circle cx="200" cy="140" r="175" stroke="rgba(255,255,255,0.08)" strokeWidth="1" strokeDasharray="4 6" />
          </svg>
          <div className="vc-promo-couture-frame" style={{ borderColor: hexToRgba(accentColor, 0.28) }} />
        </div>
      );

    case 'luxury_gift':
      return (
        <div className="vc-promo-decor vc-promo-decor--luxury-gift" aria-hidden="true">
          <div className="vc-promo-voucher-double-frame" style={{ borderColor: hexToRgba(accentColor, 0.42) }} />
          {/* Twin delicate hanging champagne lanterns (clear of close button) */}
          <svg className="vc-promo-svg vc-promo-svg--gift-lanterns" viewBox="0 0 380 86" fill="none">
            <line x1="44" y1="0" x2="44" y2="22" stroke={hexToRgba(accentColor, 0.65)} strokeWidth="1.1" />
            <polygon points="36,22 52,22 55,28 33,28" fill={hexToRgba(accentColor, 0.28)} stroke={accentColor} strokeWidth="1" />
            <rect x="35" y="28" width="18" height="24" rx="2.5" fill={hexToRgba(accentColor, 0.12)} stroke={accentColor} strokeWidth="1" />
            <polygon points="35,52 53,52 44,61" fill={hexToRgba(accentColor, 0.35)} stroke={accentColor} strokeWidth="1" />

            <line x1="292" y1="0" x2="292" y2="16" stroke={hexToRgba(accentColor, 0.65)} strokeWidth="1.1" />
            <polygon points="285,16 299,16 302,22 282,22" fill={hexToRgba(accentColor, 0.28)} stroke={accentColor} strokeWidth="1" />
            <rect x="284" y="22" width="16" height="20" rx="2" fill={hexToRgba(accentColor, 0.12)} stroke={accentColor} strokeWidth="1" />
            <polygon points="284,42 300,42 292,50" fill={hexToRgba(accentColor, 0.35)} stroke={accentColor} strokeWidth="1" />
          </svg>
          {/* Embossed gold seal watermark */}
          <svg className="vc-promo-svg vc-promo-svg--gift-seal" viewBox="0 0 64 64" fill="none">
            <circle cx="32" cy="32" r="24" fill={hexToRgba(accentColor, 0.08)} stroke={hexToRgba(accentColor, 0.4)} strokeWidth="1.2" strokeDasharray="3 2" />
            <circle cx="32" cy="32" r="17" stroke={hexToRgba(accentColor, 0.32)} strokeWidth="0.9" />
          </svg>
        </div>
      );

    case 'custom':
    default:
      return (
        <div className="vc-promo-decor vc-promo-decor--custom" aria-hidden="true">
          <div className="vc-promo-editorial-border" style={{ borderColor: hexToRgba(accentColor, 0.32) }} />
          <svg className="vc-promo-svg vc-promo-svg--custom-glow" viewBox="0 0 200 60" fill="none">
            <line x1="16" y1="30" x2="80" y2="30" stroke={hexToRgba(accentColor, 0.45)} strokeWidth="1" />
            <circle cx="100" cy="30" r="3" fill={accentColor} fillOpacity="0.8" />
            <line x1="120" y1="30" x2="184" y2="30" stroke={hexToRgba(accentColor, 0.45)} strokeWidth="1" />
          </svg>
        </div>
      );
  }
}

export default function PromotionalOfferCard({
  coupon,
  product = null,
  category = null,
  previewMode = null, // null | 'desktop' | 'mobile' (when used in Admin live preview)
  isClosing = false,
  copied = false,
  onCopy,
  onClose,
  onProductCtaClick,
  formatInr = (val) => `Rs. ${Math.round(Number(val) || 0).toLocaleString('en-IN')}`,
  expiryLabel = null,
  conditionPills = [],
  eyebrowText = '',
  heroMainText = '',
  heroUnitText = '',
  descriptionText = '',
  isUpTo = false,
}) {
  const [imgFailed, setImgFailed] = useState(false);

  const design = resolveEffectiveOfferDesign(coupon);
  const promoImageUrl = design.promoImage || '';

  useEffect(() => {
    setImgFailed(false);
  }, [promoImageUrl]);

  const showPromoImage = Boolean(promoImageUrl && !imgFailed);
  const isInteractive = !previewMode;
  const isCustomType = coupon?.couponType === 'custom';
  const showProductPreview = Boolean(product && coupon?.couponType === 'product');
  const hasCta = Boolean(
    showProductPreview && product?.url ||
      (coupon?.couponType === 'category' && category?.collectionUrl)
  );

  const cardClasses = [
    'vc-promo-card',
    `vc-promo-card--tpl-${design.templateId}`,
    `vc-promo-card--font-${design.fontStyle}`,
    `vc-promo-card--layout-${design.layoutStyle}`,
    design.isLegacyMonochrome ? 'vc-promo-card--legacy vc-promo-card--scalloped' : 'vc-promo-card--framed',
    !hasCta && !showProductPreview ? 'vc-promo-card--no-cta' : '',
    previewMode ? `vc-promo-card--preview vc-promo-card--preview-${previewMode}` : '',
    isClosing ? 'vc-promo-card--closing' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const cardStyle = {
    '--vc-card-bg': design.bgColor,
    '--vc-card-bg-2': design.bgSecondary,
    '--vc-card-accent': design.accentColor,
    '--vc-card-text': design.textColor,
    '--vc-card-muted': design.mutedTextColor,
    '--vc-code-bg': design.codeBg,
    '--vc-code-border': design.codeBorder,
    '--vc-btn-bg': design.buttonBg,
    '--vc-btn-text': design.buttonText,
    '--vc-border-subtle': hexToRgba(design.textColor, design.isLight ? 0.16 : 0.22),
    '--vc-pill-bg': hexToRgba(design.accentColor, design.isLight ? 0.10 : 0.14),
    '--vc-pill-border': hexToRgba(design.accentColor, design.isLight ? 0.36 : 0.42),
  };

  const formattedCode = String(coupon?.code || 'VEYNCORE').toUpperCase();

  return (
    <div
      className={cardClasses}
      style={cardStyle}
      data-template-id={design.templateId}
      data-layout-style={design.layoutStyle}
      data-font-style={design.fontStyle}
    >
      {/* Template Background Gradient + Lazy Active Template Artwork */}
      {!design.isLegacyMonochrome && (
        <TemplateDecorations
          templateId={design.templateId}
          accentColor={design.accentColor}
          secondaryAccent={design.secondaryAccent}
          textColor={design.textColor}
          isLight={design.isLight}
        />
      )}

      {/* Optional Custom Promotional Image Backdrop / Header Banner */}
      {showPromoImage && (
        <div className="vc-promo-card__media-wrap" aria-hidden="true">
          <img
            src={promoImageUrl}
            alt=""
            className="vc-promo-card__media-img"
            loading="lazy"
            onError={() => setImgFailed(true)}
          />
          <div className="vc-promo-card__media-scrim" />
        </div>
      )}

      {/* Close Button */}
      {onClose ? (
        <button
          type="button"
          className="vc-promo-card__close"
          onClick={onClose}
          aria-label="Close special offer"
          title="Close"
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 18 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <line x1="4" y1="4" x2="14" y2="14" />
            <line x1="14" y1="4" x2="4" y2="14" />
          </svg>
        </button>
      ) : (
        <span className="vc-promo-card__close vc-promo-card__close--static" aria-hidden="true">
          ×
        </span>
      )}

      <div className="vc-promo-card__inner">
        {/* Original VEYNCORE Brand SVG Logo (white-silver on dark cards, black on light cards) */}
        <div className="vc-promo-card__brand-row">
          <img
            src={
              design.isLight
                ? '/images/veyncoreLogo_black.svg'
                : '/images/veyncoreLogo_f3f3f5.svg'
            }
            alt="VEYNCORE"
            className="vc-promo-card__logo"
          />
        </div>

        <div className="vc-promo-card__divider" aria-hidden="true" />

        {/* Eyebrow / Offer Title */}
        <p className="vc-promo-card__eyebrow">
          {eyebrowText || (isCustomType ? 'SPECIAL VEYNCORE OFFER' : 'LIMITED TIME OFFER')}
        </p>

        {/* Hero Discount Presentation */}
        <div className="vc-promo-card__hero-wrap">
          {isUpTo && <div className="vc-promo-card__hero-upto">UP TO</div>}
          <div className="vc-promo-card__hero" aria-label={`${isUpTo ? 'UP TO ' : ''}${heroMainText} ${heroUnitText}`}>
            <span className="vc-promo-card__hero-main">{heroMainText}</span>
            {heroUnitText ? <span className="vc-promo-card__hero-unit">{heroUnitText}</span> : null}
          </div>
        </div>

        {/* Custom Description (Custom / Occasion-Based) or Subtitle */}
        {descriptionText ? (
          <p className="vc-promo-card__desc" data-testid="floating-offer-description">
            {descriptionText}
          </p>
        ) : null}

        {/* Product Preview (Product-Based Coupons) */}
        {showProductPreview && (
          <div className="vc-promo-card__product">
            {product.thumbnail ? (
              <div className="vc-promo-card__product-thumb">
                <img src={product.thumbnail} alt={product.title} />
              </div>
            ) : null}
            <div className="vc-promo-card__product-info">
              <div className="vc-promo-card__product-cat">{product.category}</div>
              <div className="vc-promo-card__product-title">{product.title}</div>
              {Number(product.price) > 0 && (
                <div className="vc-promo-card__product-price">{formatInr(product.price)}</div>
              )}
            </div>
          </div>
        )}

        <div className="vc-promo-card__divider vc-promo-card__divider--bottom" aria-hidden="true" />

        {/* Coupon Code Ticket Strip OR Automatic Offer Pill */}
        {coupon?.applicationMode === 'automatic' ? (
          <div className="vc-promo-card__code-section">
            <div className="vc-promo-card__auto-badge">
              AUTOMATICALLY APPLIED AT CHECKOUT
            </div>
          </div>
        ) : (
          <div className="vc-promo-card__code-section">
            <div className="vc-promo-card__code-label">COUPON CODE</div>
            <div className="vc-promo-card__code-box">
              <span className="vc-promo-card__code-value">{formattedCode}</span>
              <button
                type="button"
                className={`vc-promo-card__copy-btn${copied ? ' is-copied' : ''}`}
                onClick={isInteractive ? onCopy : undefined}
                disabled={!isInteractive}
                aria-label={`Copy coupon code ${formattedCode}`}
              >
                {copied ? 'COPIED ✓' : 'COPY'}
              </button>
            </div>
          </div>
        )}

        {/* Conditions / Validity Metadata */}
        {(conditionPills.length > 0 || expiryLabel) && (
          <div className="vc-promo-card__conditions">
            {conditionPills.map((pill) => (
              <span key={pill} className="vc-promo-card__pill">
                {pill}
              </span>
            ))}
            {expiryLabel && <span className="vc-promo-card__expiry">{expiryLabel}</span>}
          </div>
        )}

        {/* Primary CTA Link when Product or Category target exists */}
        {showProductPreview && product?.url ? (
          isInteractive ? (
            <Link
              href={product.url}
              className="vc-promo-card__cta"
              onClick={onProductCtaClick}
            >
              VIEW PRODUCT
              <span className="vc-promo-card__cta-arrow" aria-hidden="true">
                →
              </span>
            </Link>
          ) : (
            <span className="vc-promo-card__cta">
              VIEW PRODUCT <span aria-hidden="true">→</span>
            </span>
          )
        ) : coupon?.couponType === 'category' && category?.collectionUrl ? (
          isInteractive ? (
            <Link
              href={category.collectionUrl}
              className="vc-promo-card__cta"
              onClick={onProductCtaClick}
            >
              SHOP COLLECTION
              <span className="vc-promo-card__cta-arrow" aria-hidden="true">
                →
              </span>
            </Link>
          ) : (
            <span className="vc-promo-card__cta">
              SHOP COLLECTION <span aria-hidden="true">→</span>
            </span>
          )
        ) : null}
      </div>
    </div>
  );
}
