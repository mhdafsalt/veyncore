'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useCart, calculateDiscountForSubtotal } from '@/context/CartContext';
import './CouponAccordion.css';

/**
 * Shared Discount Code Accordion used in both CartDrawer and WhatsApp Checkout Delivery Details.
 * Consumes single shared applied-coupon state from CartContext so both views stay 100% synchronized.
 */
const CouponAccordion = React.memo(function CouponAccordion({
  eligibleSubtotal = 0,
  eligibleItems = null,
  variant = 'cart', // 'cart' | 'checkout'
}) {
  const {
    appliedDiscount,
    automaticPromotion,
    isCouponValidating,
    couponNotice,
    clearCouponNotice,
    applyDiscount,
    removeDiscount,
  } = useCart();

  const [isOpen, setIsOpen] = useState(() => Boolean(appliedDiscount));
  const [codeInput, setCodeInput] = useState('');
  const [localError, setLocalError] = useState('');
  const prevAppliedCodeRef = useRef(appliedDiscount?.code || null);

  // Sync open state & feedback when shared coupon changes externally (e.g. Cart <-> Delivery Details)
  useEffect(() => {
    const currentCode = appliedDiscount?.code || null;
    if (currentCode && currentCode !== prevAppliedCodeRef.current) {
      setIsOpen(true);
      setLocalError('');
    }
    prevAppliedCodeRef.current = currentCode;
  }, [appliedDiscount]);

  // Surface revalidation notice from shared context (e.g. min order no longer met)
  useEffect(() => {
    if (!couponNotice) return;
    if (couponNotice.type === 'error') {
      setIsOpen(true);
      setLocalError(couponNotice.text);
    } else if (couponNotice.type === 'success') {
      setLocalError('');
    }
  }, [couponNotice]);

  const evalResult = calculateDiscountForSubtotal(appliedDiscount, eligibleSubtotal, eligibleItems);
  const effectiveDiscountAmount = evalResult.valid ? evalResult.discountAmount : 0;
  const effectiveFreeShipping = Boolean(evalResult.valid && evalResult.grantsFreeShipping);
  const effectiveNonDiscountCustom = Boolean(evalResult.valid && evalResult.isNonDiscountCustom);
  const autoEval = calculateDiscountForSubtotal(automaticPromotion, eligibleSubtotal, eligibleItems);
  const effectiveAutoAmount = autoEval.valid ? autoEval.discountAmount : 0;
  const effectiveAutoFreeShipping = Boolean(autoEval.valid && autoEval.grantsFreeShipping);
  const totalRewardItems = [
    ...(autoEval.rewardItems || []),
    ...(evalResult.rewardItems || []),
  ];

  const handleToggle = () => {
    setIsOpen((prev) => !prev);
  };

  const isApplyingRef = useRef(false);

  const handleApply = async (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (isApplyingRef.current) return;

    const trimmed = codeInput.trim();
    if (!trimmed) {
      setLocalError('Please enter a discount code.');
      return;
    }

    isApplyingRef.current = true;
    setLocalError('');
    clearCouponNotice();

    try {
      const result = await applyDiscount(trimmed, eligibleSubtotal, eligibleItems);
      if (!result.success && !result.aborted) {
        setLocalError(result.message || 'Invalid coupon code.');
      } else if (result.success) {
        setCodeInput('');
        setLocalError('');
      }
    } finally {
      isApplyingRef.current = false;
    }
  };

  const handleRemove = () => {
    removeDiscount();
    setLocalError('');
    clearCouponNotice();
  };

  return (
    <div className={`vc-coupon vc-coupon--${variant}`}>
      {automaticPromotion && (effectiveAutoAmount > 0 || effectiveAutoFreeShipping) && (
        <div className="vc-coupon__auto-banner" role="status">
          <div className="vc-coupon__auto-banner-main">
            <span className="vc-coupon__auto-check" aria-hidden="true">✓</span>
            <div className="vc-coupon__auto-text">
              <span className="vc-coupon__auto-title">
                {automaticPromotion.customOfferTitle || automaticPromotion.rulesSummary || automaticPromotion.code}
              </span>
              <span className="vc-coupon__auto-meta">
                {effectiveAutoFreeShipping && effectiveAutoAmount === 0
                  ? 'Auto-applied • FREE SHIPPING unlocked'
                  : `Auto-applied • Saving ₹${effectiveAutoAmount.toLocaleString('en-IN')}${
                      autoEval.freeQuantity > 0
                        ? ` (${autoEval.freeQuantity} free item${autoEval.freeQuantity > 1 ? 's' : ''})`
                        : ''
                    }`}
              </span>
            </div>
          </div>
          {totalRewardItems.length > 0 && (
            <div className="vc-coupon__reward-list">
              {totalRewardItems.map((rw, idx) => (
                <span key={idx} className="vc-coupon__reward-pill">
                  Reward: {rw.title} × {rw.quantity} (-₹{Number(rw.totalSavings || 0).toLocaleString('en-IN')})
                </span>
              ))}
            </div>
          )}
        </div>
      )}
      <button
        type="button"
        className="vc-coupon__toggle"
        onClick={handleToggle}
        aria-expanded={isOpen}
      >
        <span className="vc-coupon__label-group">
          <svg
            width="16"
            height="16"
            viewBox="0 0 20 20"
            fill="none"
            className="vc-coupon__tag-icon"
            aria-hidden="true"
          >
            <path
              d="M2.5 10.5V4a1.5 1.5 0 0 1 1.5-1.5h6.5l7 7-7 7-8-6Z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="6.5" cy="6.5" r="1.5" fill="currentColor" />
          </svg>
          <span className="vc-coupon__title">DISCOUNT CODE</span>
          {!isOpen && appliedDiscount && (effectiveDiscountAmount > 0 || effectiveFreeShipping || effectiveNonDiscountCustom) && (
            <span className="vc-coupon__collapsed-badge">
              {appliedDiscount.code} &bull;{' '}
              {effectiveDiscountAmount > 0
                ? `-₹${effectiveDiscountAmount.toLocaleString('en-IN')}`
                : effectiveFreeShipping
                ? 'FREE SHIPPING'
                : 'APPLIED'}
            </span>
          )}
        </span>

        <span
          className={`vc-coupon__plus ${isOpen ? 'vc-coupon__plus--open' : ''}`}
          aria-hidden="true"
        >
          +
        </span>
      </button>

      {isOpen && (
        <div className="vc-coupon__panel">
          {appliedDiscount ? (
            <div className="vc-coupon__applied-row">
              <div className="vc-coupon__applied-info">
                <span className="vc-coupon__applied-check" aria-hidden="true">✓</span>
                <div className="vc-coupon__applied-text">
                  <span className="vc-coupon__applied-code">{appliedDiscount.code}</span>
                  <span className="vc-coupon__applied-meta">
                    {effectiveDiscountAmount > 0
                      ? `${evalResult.freeQuantity > 0 ? `${evalResult.freeQuantity} free · ` : ''}-₹${effectiveDiscountAmount.toLocaleString('en-IN')} (${appliedDiscount.rulesSummary || appliedDiscount.label || 'Applied'})`
                      : effectiveFreeShipping
                      ? `FREE SHIPPING (${appliedDiscount.rulesSummary || 'Delivery fee waived at checkout'})`
                      : effectiveNonDiscountCustom
                      ? `${appliedDiscount.rulesSummary || appliedDiscount.customOfferTitle || 'Promotion active'}`
                      : evalResult.message || 'Pending minimum order'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="vc-coupon__remove-btn"
                onClick={handleRemove}
                aria-label={`Remove coupon ${appliedDiscount.code}`}
              >
                REMOVE
              </button>
            </div>
          ) : (
            <div className="vc-coupon__form">
              <input
                type="text"
                className="vc-coupon__input"
                placeholder="Enter discount code"
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value.toUpperCase());
                  if (localError) setLocalError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    handleApply();
                  }
                }}
                disabled={isCouponValidating}
                aria-label="Discount code"
                autoComplete="off"
                spellCheck="false"
              />
              <button
                type="button"
                className="vc-coupon__apply-btn"
                onClick={handleApply}
                disabled={isCouponValidating}
              >
                {isCouponValidating ? 'CHECKING...' : 'APPLY'}
              </button>
            </div>
          )}

          {localError && (
            <p className="vc-coupon__msg vc-coupon__msg--error" role="alert">
              {localError}
            </p>
          )}
        </div>
      )}
    </div>
  );
});

export default CouponAccordion;
