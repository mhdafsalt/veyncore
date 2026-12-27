'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  hexToRgba,
  resolveEffectiveOfferDesign,
  shiftHexBrightness,
} from '@/lib/couponTemplates';
import { optimizeImageUrl } from '@/lib/imageUtils';
import { sanitizeBannerDestinationPath } from '@/lib/bannerDestinationUtils';
import './PromotionalOfferCard.css';

function copyWithFallback(text, container = null) {
  if (!text) return Promise.resolve(false);
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => execCommandCopy(text, container));
  }
  return Promise.resolve(execCommandCopy(text, container));
}

function execCommandCopy(text, container = null) {
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    const host = container && container.isConnected ? container : document.body;
    host.appendChild(textarea);
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    const copied = document.execCommand('copy');
    host.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

function TemplateDecorations({ templateId, layoutStyle, offerDesign }) {
  const accentSoft = hexToRgba(offerDesign.accentColor, offerDesign.isLight ? 0.14 : 0.22);
  const glowColor = hexToRgba(
    offerDesign.isLight ? offerDesign.accentColor : '#FFFFFF',
    offerDesign.isLight ? 0.08 : 0.16
  );

  return (
    <div className="vc-promo-poster__decor" aria-hidden="true">
      <div
        className="vc-promo-poster__radial-glow"
        style={{
          background: `radial-gradient(circle at 26% 36%, ${glowColor} 0%, transparent 62%)`,
        }}
      />

      {templateId === 'editorial_luxury' && (
        <div
          className="vc-promo-poster__hairline-frame"
          style={{ borderColor: hexToRgba(offerDesign.accentColor, 0.34) }}
        />
      )}

      {layoutStyle === 'classic-frame' && templateId !== 'editorial_luxury' && (
        <div
          className="vc-promo-poster__hairline-frame"
          style={{ borderColor: accentSoft }}
        />
      )}
    </div>
  );
}

export default function PromotionalOfferCard({
  coupon,
  product = null,
  category = null,
  previewMode = null, // null | 'desktop' | 'mobile'
  isClosing = false,
  copied = false,
  onCopy,
  onClose,
  onProductCtaClick,
  formatInr = (val) => `Rs. ${Math.round(Number(val) || 0).toLocaleString('en-IN')}`,
  expiryLabel = null,
  conditionPills = [],
  eyebrowText = undefined,
  secondaryHeadingText = '',
  heroMainText = '',
  heroUnitText = '',
  offLabelText = undefined,
  discountSymbol = undefined,
  heroLockupType = '',
  heroKickerText = '',
  displayMode = 'off',
  isCustomExact = false,
  bogoDisplay = null,
  tierItems = [],
  tierBasis = 'quantity',
  descriptionText = '',
  footerText = '',
  isUpTo = false,
  showDiscountValue = true,
  additionalProductCount = null,
}) {
  const [localCopied, setLocalCopied] = useState(false);
  const [imgLoadFailed, setImgLoadFailed] = useState(false);
  const copyTimerRef = useRef(null);

  const rawPromoImageUrl = String(coupon?.customOfferDesign?.promoImage || '').trim();

  useEffect(() => {
    setImgLoadFailed(false);
  }, [rawPromoImageUrl]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  if (!coupon) return null;

  const offerDesign = resolveEffectiveOfferDesign(coupon);
  const optimizedPromoImage = offerDesign.promoImage
    ? optimizeImageUrl(offerDesign.promoImage, previewMode === 'mobile' ? 720 : 1080)
    : '';
  const effectiveImageMode =
    !optimizedPromoImage || imgLoadFailed ? 'template' : offerDesign.imageDisplayMode;
  const isArtworkMode = effectiveImageMode === 'artwork';
  const isBackgroundImageMode = effectiveImageMode === 'background';
  const isAutomatic = coupon.applicationMode === 'automatic' || !coupon.code;
  const resolvedEyebrow =
    eyebrowText !== undefined
      ? String(eyebrowText).trim().toUpperCase()
      : 'SALE';
  const resolvedSecondaryHeading = String(secondaryHeadingText || '').trim().toUpperCase();
  const resolvedHeroMain = showDiscountValue
    ? String(heroMainText || '').trim()
    : '';
  const resolvedHeroUnit = String(heroUnitText || '').trim().toUpperCase();
  const isUpToMode = displayMode === 'upto' || (!displayMode && isUpTo);
  const resolvedOffLabel = isUpToMode
    ? ''
    : offLabelText !== undefined
    ? String(offLabelText).trim().toUpperCase()
    : 'OFF';
  const isPercentOffLockup =
    heroLockupType === 'percentage' ||
    (heroLockupType === 'tiered' &&
      (resolvedHeroUnit === '% OFF' ||
        resolvedHeroUnit === '%' ||
        (resolvedHeroUnit.includes('%') && resolvedHeroUnit.includes('OFF')))) ||
    (!heroLockupType &&
      (resolvedHeroUnit === '% OFF' ||
        resolvedHeroUnit === '%' ||
        (resolvedHeroUnit.includes('%') && resolvedHeroUnit.includes('OFF'))));
  const isPercentWordLockup = heroLockupType === 'percent_word';
  const isBannerTextLockup = heroLockupType === 'banner_text';
  const resolvedDiscountSymbol =
    discountSymbol !== undefined ? String(discountSymbol) : '%';
  const isBogoLockup =
    (heroLockupType === 'bogo' || coupon.couponType === 'bogo') &&
    Boolean(bogoDisplay);
  const resolvedKicker = isUpToMode
    ? 'UP TO'
    : String(heroKickerText || '').trim().toUpperCase();
  const resolvedTierItems = Array.isArray(tierItems) ? tierItems : [];

  const ghostBase = isBogoLockup
    ? `B${bogoDisplay.buyQty}G${bogoDisplay.getQty}`
    : isBannerTextLockup
    ? resolvedHeroMain.split(/\s+/)[0] || ''
    : resolvedHeroMain.replace(/^₹\s*/u, '').trim();
  const ghostLengthClass =
    ghostBase.length >= 6
      ? 'vc-promo-poster__ghost--xl'
      : ghostBase.length >= 4
        ? 'vc-promo-poster__ghost--lg'
        : ghostBase.length === 3
          ? 'vc-promo-poster__ghost--md'
          : 'vc-promo-poster__ghost--sm';

  const eyebrowLengthClass =
    resolvedEyebrow.length > 16
      ? 'vc-promo-poster__eyebrow--long'
      : resolvedEyebrow.length > 8
        ? 'vc-promo-poster__eyebrow--medium'
        : 'vc-promo-poster__eyebrow--short';

  const heroLengthClass =
    resolvedHeroMain.length >= 6
      ? 'vc-promo-poster__hero-number--xl'
      : resolvedHeroMain.length >= 4
        ? 'vc-promo-poster__hero-number--lg'
        : resolvedHeroMain.length === 3
          ? 'vc-promo-poster__hero-number--md'
          : 'vc-promo-poster__hero-number--sm';

  const bgGradient = `linear-gradient(155deg, ${offerDesign.bgColor} 0%, ${
    offerDesign.bgSecondary || shiftHexBrightness(offerDesign.bgColor, -18)
  } 100%)`;

  const cardSurfaceStyle = {
    background: bgGradient,
    color: offerDesign.textColor,
    borderColor: offerDesign.isLight
      ? hexToRgba(offerDesign.textColor, 0.14)
      : hexToRgba(offerDesign.accentColor, 0.28),
    '--vc-poster-bg': offerDesign.bgColor,
    '--vc-poster-bg-end': offerDesign.bgSecondary || offerDesign.bgColor,
    '--vc-poster-text': offerDesign.textColor,
    '--vc-poster-muted': offerDesign.mutedTextColor,
    '--vc-poster-accent': offerDesign.accentColor,
    '--vc-poster-ghost': offerDesign.ghostColor,
    '--vc-poster-code-bg': offerDesign.codeBg,
    '--vc-poster-code-border': offerDesign.codeBorder,
    '--vc-poster-btn-bg': offerDesign.buttonBg,
    '--vc-poster-btn-text': offerDesign.buttonText,
    '--vc-poster-pill-bg': offerDesign.isLight
      ? hexToRgba(offerDesign.textColor, 0.06)
      : 'rgba(255, 255, 255, 0.12)',
    '--vc-poster-pill-border': offerDesign.isLight
      ? hexToRgba(offerDesign.textColor, 0.16)
      : 'rgba(255, 255, 255, 0.24)',
    '--vc-poster-product-bg': offerDesign.isLight
      ? hexToRgba(offerDesign.textColor, 0.04)
      : 'rgba(0, 0, 0, 0.24)',
    '--vc-poster-product-border': offerDesign.isLight
      ? hexToRgba(offerDesign.textColor, 0.14)
      : 'rgba(255, 255, 255, 0.2)',
    '--vc-poster-mark-ring': offerDesign.isLight
      ? 'rgba(13, 14, 18, 0.14)'
      : 'rgba(255, 255, 255, 0.34)',
  };

  const mergedPills = Array.isArray(conditionPills) ? [...conditionPills] : [];
  if (
    expiryLabel &&
    !mergedPills.some((pill) => String(pill).toUpperCase().includes('VALID UNTIL'))
  ) {
    mergedPills.push(expiryLabel);
  }

  const computedAdditionalProducts =
    typeof additionalProductCount === 'number'
      ? Math.max(0, additionalProductCount)
      : Math.max(0, (Number(coupon.eligibleProductCount) || 0) - 1);

  const isCopied = Boolean(copied || localCopied);

  const handleCopyClick = async (event) => {
    if (isAutomatic || !coupon.code) return;
    if (typeof onCopy === 'function') {
      onCopy(coupon.code);
      return;
    }
    const ok = await copyWithFallback(coupon.code, event?.currentTarget?.parentElement);
    if (ok || previewMode) {
      setLocalCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setLocalCopied(false);
      }, 2200);
    }
  };

  const handlePreviewLinkClick = (event) => {
    if (previewMode) {
      event.preventDefault();
      return;
    }
    if (typeof onProductCtaClick === 'function') {
      onProductCtaClick();
    }
  };

  const templateClass = `vc-promo-poster--tpl-${offerDesign.templateId}`;
  const layoutClass = `vc-promo-poster--layout-${offerDesign.layoutStyle}`;
  const fontClass = `vc-promo-poster--font-${offerDesign.fontStyle}`;
  const surfaceClass = offerDesign.isLight
    ? 'vc-promo-poster--light'
    : 'vc-promo-poster--dark';
  const previewClass = previewMode
    ? `vc-promo-poster--preview vc-promo-poster--preview-${previewMode}`
    : '';
  const closingClass = isClosing ? 'vc-promo-poster--closing' : '';
  const imageModeClass = `vc-promo-poster--img-${effectiveImageMode}`;

  const renderLowerActionBlocks = () => (
    <div
      className={
        isArtworkMode
          ? 'vc-promo-poster__lower-block vc-promo-poster__lower-block--artwork'
          : 'vc-promo-poster__lower-block'
      }
    >
      {!isArtworkMode && descriptionText ? (
        <p className="vc-promo-poster__description">{descriptionText}</p>
      ) : null}

      {mergedPills.length > 0 ? (
        <div className="vc-promo-poster__pills" aria-label="Offer conditions">
          {mergedPills.map((pill) => (
            <span key={pill} className="vc-promo-poster__pill">
              {pill}
            </span>
          ))}
        </div>
      ) : null}

      {product ? (
        <div className="vc-promo-poster__product-card">
          {product.thumbnail ? (
            <Link
              href={sanitizeBannerDestinationPath(product.url) || '/collections/all-drops'}
              className="vc-promo-poster__product-thumb-link"
              onClick={handlePreviewLinkClick}
              tabIndex={previewMode ? -1 : undefined}
            >
              <img
                src={product.thumbnail}
                alt={product.title || 'Featured product'}
                className="vc-promo-poster__product-thumb"
                loading="eager"
                decoding="async"
              />
            </Link>
          ) : null}

          <div className="vc-promo-poster__product-info">
            {product.category ? (
              <span className="vc-promo-poster__product-cat">
                {product.category}
              </span>
            ) : null}
            <div className="vc-promo-poster__product-title-row">
              <span className="vc-promo-poster__product-title">
                {product.title}
              </span>
              {computedAdditionalProducts > 0 ? (
                <span className="vc-promo-poster__product-more">
                  +{computedAdditionalProducts} more
                </span>
              ) : null}
            </div>
            {Number(product.price) > 0 ? (
              <span className="vc-promo-poster__product-price">
                {formatInr(product.price)}
              </span>
            ) : null}
          </div>

          <Link
            href={sanitizeBannerDestinationPath(product.url) || '/collections/all-drops'}
            className="vc-promo-poster__cta vc-promo-poster__cta--compact"
            onClick={handlePreviewLinkClick}
            tabIndex={previewMode ? -1 : undefined}
          >
            VIEW PRODUCT <span aria-hidden="true">→</span>
          </Link>
        </div>
      ) : null}

      {!isAutomatic ? (
        <div className="vc-promo-poster__code-bar">
          <div className="vc-promo-poster__code-meta">
            <span className="vc-promo-poster__code-label">COUPON CODE</span>
            <span className="vc-promo-poster__code-value">
              {coupon.code}
            </span>
          </div>
          <button
            type="button"
            className={`vc-promo-poster__copy-btn${
              isCopied ? ' vc-promo-poster__copy-btn--copied' : ''
            }`}
            onClick={handleCopyClick}
            aria-label={isCopied ? 'Coupon code copied' : `Copy ${coupon.code}`}
          >
            {isCopied ? 'COPIED ✓' : 'COPY'}
          </button>
        </div>
      ) : (
        <div className="vc-promo-poster__auto-bar">
          <span className="vc-promo-poster__auto-dot" aria-hidden="true" />
          <span>AUTOMATICALLY APPLIED AT CHECKOUT</span>
        </div>
      )}

      {!product && sanitizeBannerDestinationPath(category?.collectionUrl) ? (
        <div className="vc-promo-poster__cta-wrap">
          <Link
            href={sanitizeBannerDestinationPath(category.collectionUrl)}
            className="vc-promo-poster__cta"
            onClick={handlePreviewLinkClick}
            tabIndex={previewMode ? -1 : undefined}
          >
            SHOP COLLECTION <span aria-hidden="true">→</span>
          </Link>
        </div>
      ) : null}

      {footerText ? (
        <p className="vc-promo-poster__footer-note">{footerText}</p>
      ) : null}
    </div>
  );

  return (
    <section
      className={`vc-promo-card vc-promo-poster ${templateClass} ${layoutClass} ${fontClass} ${surfaceClass} ${previewClass} ${imageModeClass} ${closingClass}`.trim()}
      style={cardSurfaceStyle}
      aria-label="Promotional Offer"
      data-image-mode={effectiveImageMode}
    >
      {isBackgroundImageMode ? (
        <div className="vc-promo-poster__backdrop-image-wrap" aria-hidden="true">
          <img
            src={optimizedPromoImage}
            alt=""
            className="vc-promo-poster__backdrop-image"
            loading="eager"
            decoding="async"
            onError={() => setImgLoadFailed(true)}
          />
          <div
            className="vc-promo-poster__backdrop-scrim"
            style={{
              background: `linear-gradient(170deg, ${hexToRgba(
                offerDesign.bgColor,
                0.72
              )} 0%, ${hexToRgba(
                offerDesign.bgSecondary || offerDesign.bgColor,
                0.92
              )} 100%)`,
            }}
          />
        </div>
      ) : null}

      {!isArtworkMode ? (
        <TemplateDecorations
          templateId={offerDesign.templateId}
          layoutStyle={offerDesign.layoutStyle}
          offerDesign={offerDesign}
        />
      ) : null}

      {!isArtworkMode && ghostBase ? (
        <div
          className={`vc-promo-poster__ghost ${ghostLengthClass}`}
          aria-hidden="true"
        >
          {ghostBase}
        </div>
      ) : null}

      {onClose ? (
        <div className="vc-promo-poster__top-controls">
          <button
            type="button"
            className="vc-promo-poster__close"
            onClick={onClose}
            aria-label="Close offer"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 14 14"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d="M1 1L13 13M13 1L1 13"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      ) : null}

      {isArtworkMode ? (
        <div className="vc-promo-poster__inner vc-promo-poster__inner--artwork">
          <div className="vc-promo-poster__artwork-stage">
            <img
              src={optimizedPromoImage}
              alt={resolvedEyebrow || coupon.title || 'Promotional Offer'}
              className="vc-promo-poster__artwork-image"
              loading="eager"
              decoding="async"
              onError={() => setImgLoadFailed(true)}
            />
          </div>
          {renderLowerActionBlocks()}
        </div>
      ) : (
        <div className="vc-promo-poster__inner">
          <div className="vc-promo-poster__hero-block">
          {resolvedEyebrow && (!isBogoLockup || resolvedEyebrow !== 'BOGO') ? (
            <div
              className={`vc-promo-poster__eyebrow ${
                isBogoLockup ? 'vc-promo-poster__eyebrow--medium' : eyebrowLengthClass
              }`}
            >
              {resolvedEyebrow}
            </div>
          ) : null}

          {resolvedSecondaryHeading ? (
            <div className="vc-promo-poster__secondary-heading">
              {resolvedSecondaryHeading}
            </div>
          ) : null}

          {isBogoLockup ? (
            <div className="vc-promo-poster__bogo-lockup">
              <div className="vc-promo-poster__bogo-line">
                BUY {bogoDisplay.buyQty}
              </div>
              <div className="vc-promo-poster__bogo-line">
                GET {bogoDisplay.getQty}
              </div>
              <div className="vc-promo-poster__bogo-reward">
                {bogoDisplay.rewardLine}
              </div>
            </div>
          ) : isBannerTextLockup ? (
            <div className="vc-promo-poster__banner-lockup">
              {resolvedKicker ? (
                <div className="vc-promo-poster__upto">{resolvedKicker}</div>
              ) : null}
              <div
                className={`vc-promo-poster__banner-title${
                  isCustomExact ? ' vc-promo-poster__banner-title--exact' : ''
                }`}
              >
                {resolvedHeroMain}
              </div>
              {resolvedHeroUnit && !isCustomExact ? (
                <div className="vc-promo-poster__alt-unit">{resolvedHeroUnit}</div>
              ) : null}
            </div>
          ) : isPercentWordLockup ? (
            <div className="vc-promo-poster__word-lockup">
              {resolvedKicker ? (
                <div className="vc-promo-poster__upto">{resolvedKicker}</div>
              ) : null}
              {resolvedHeroMain ? (
                <div className={`vc-promo-poster__hero-number ${heroLengthClass}`}>
                  {resolvedHeroMain}
                </div>
              ) : null}
              {resolvedOffLabel ? (
                <div className="vc-promo-poster__alt-unit">{resolvedOffLabel}</div>
              ) : null}
            </div>
          ) : isPercentOffLockup ? (
            <div className="vc-promo-poster__pct-lockup">
              {resolvedKicker ? (
                <div className="vc-promo-poster__upto">{resolvedKicker}</div>
              ) : null}
              {resolvedOffLabel ? (
                <div className="vc-promo-poster__off-row">
                  <span className="vc-promo-poster__off-word">{resolvedOffLabel}</span>
                  {resolvedDiscountSymbol ? (
                    <span className="vc-promo-poster__pct-sign">{resolvedDiscountSymbol}</span>
                  ) : null}
                </div>
              ) : null}
              {resolvedHeroMain ? (
                <div className={`vc-promo-poster__hero-number ${heroLengthClass}`}>
                  {resolvedHeroMain}
                  {!resolvedOffLabel && resolvedDiscountSymbol ? (
                    <span className="vc-promo-poster__pct-inline">{resolvedDiscountSymbol}</span>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="vc-promo-poster__alt-lockup">
              {resolvedKicker ? (
                <div className="vc-promo-poster__upto">{resolvedKicker}</div>
              ) : null}
              {resolvedHeroMain ? (
                <div
                  className={`vc-promo-poster__hero-number vc-promo-poster__hero-number--alt ${heroLengthClass}`}
                >
                  {resolvedHeroMain}
                </div>
              ) : null}
              {heroLockupType === 'fixed' ? (
                resolvedOffLabel ? (
                  <div className="vc-promo-poster__alt-unit">{resolvedOffLabel}</div>
                ) : null
              ) : resolvedHeroUnit ? (
                <div className="vc-promo-poster__alt-unit">
                  {resolvedHeroUnit === 'OFF'
                    ? resolvedOffLabel
                    : resolvedHeroUnit}
                </div>
              ) : null}
            </div>
          )}

          {resolvedTierItems.length > 0 ? (
            <div className="vc-promo-poster__tier-ladder" aria-label="Discount tiers">
              {resolvedTierItems.slice(0, 4).map((tier, idx) => {
                const threshLabel =
                  tierBasis === 'subtotal'
                    ? `SPEND ₹${Math.round(Number(tier.minThreshold) || 0).toLocaleString('en-IN')}+`
                    : `BUY ${Number(tier.minThreshold) || 1}+`;
                const valLabel =
                  tier.discountType === 'fixed'
                    ? `₹${Math.round(Number(tier.discountValue) || 0).toLocaleString('en-IN')} ${
                        resolvedOffLabel || 'OFF'
                      }`.trim()
                    : `${Number(tier.discountValue) || 0}% ${resolvedOffLabel || 'OFF'}`.trim();
                return (
                  <div key={`${tier.minThreshold}-${idx}`} className="vc-promo-poster__tier-row">
                    <span className="vc-promo-poster__tier-thresh">{threshLabel}</span>
                    <span className="vc-promo-poster__tier-val">{valLabel}</span>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>

        {renderLowerActionBlocks()}
      </div>
      )}
    </section>
  );
}
