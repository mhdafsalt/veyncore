'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { API_BASE_URL } from '@/lib/constants';
import { optimizeImageUrl } from '@/lib/imageUtils';
import './FloatingOfferWidget.css';

const VERTICAL_POS_STORAGE_KEY = 'veyncore_floating_offer_vertical_pct';
const MINIMIZED_STORAGE_KEY = 'veyncore_floating_offer_minimized';
const OFFER_VERSION_STORAGE_KEY = 'veyncore_floating_offer_version';
const OFFER_SYNC_CHANNEL = 'veyncore_floating_offer_sync';
export const FLOATING_OFFER_UPDATED_EVENT = 'veyncore:floating-offer-updated';

let cachedOfferPayload = null;
let cachedOfferTimestamp = 0;
let inFlightOfferRequest = null;

export function invalidateFloatingOfferCache() {
  cachedOfferPayload = null;
  cachedOfferTimestamp = 0;
  inFlightOfferRequest = null;
}

export function broadcastFloatingOfferUpdated() {
  invalidateFloatingOfferCache();
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(FLOATING_OFFER_UPDATED_EVENT));
  try {
    window.localStorage.setItem(OFFER_VERSION_STORAGE_KEY, String(Date.now()));
  } catch (e) {}
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(OFFER_SYNC_CHANNEL);
      ch.postMessage({ type: 'updated', ts: Date.now() });
      ch.close();
    }
  } catch (e) {}
}

async function fetchActiveFloatingOfferCoupon(forceRefresh = false) {
  if (!forceRefresh && inFlightOfferRequest) {
    return inFlightOfferRequest;
  }

  const doFetch = async () => {
    const urls = [
      `${API_BASE_URL}/api/coupons/floating-offer?t=${Date.now()}`,
      `/api/coupons/floating-offer?t=${Date.now()}`,
    ];
    for (const url of urls) {
      try {
        const res = await fetch(url, {
          cache: 'no-store',
          headers: {
            'Cache-Control': 'no-cache',
            Pragma: 'no-cache',
          },
        });
        if (!res.ok) continue;
        const json = await res.json();
        if (json?.success) {
          const normalized = json.active && json.data ? json.data : null;
          cachedOfferPayload = {
            active: Boolean(normalized),
            reason: json.reason || '',
            nextStartAt: json.nextStartAt || null,
            data: normalized,
          };
          cachedOfferTimestamp = Date.now();
          return cachedOfferPayload;
        }
      } catch (e) {
        // Fallback to next URL
      }
    }
    cachedOfferPayload = { active: false, reason: '', nextStartAt: null, data: null };
    cachedOfferTimestamp = Date.now();
    return cachedOfferPayload;
  };

  inFlightOfferRequest = doFetch().finally(() => {
    inFlightOfferRequest = null;
  });

  return inFlightOfferRequest;
}

const copyTextWithFallback = async (text) => {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      // Fall through to execCommand fallback
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return Boolean(ok);
  } catch (e) {
    return false;
  }
};

export default function FloatingOfferWidget() {
  const pathname = usePathname();
  const isAdminRoute = Boolean(pathname && pathname.startsWith('/admin'));

  const [offerState, setOfferState] = useState(() => cachedOfferPayload);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [topPx, setTopPx] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);

  const tabRef = useRef(null);
  const latestTopRef = useRef(null);
  const prevAdminRouteRef = useRef(isAdminRoute);
  const dragStateRef = useRef({
    active: false,
    startY: 0,
    startTop: 0,
    moved: false,
  });
  const suppressClickRef = useRef(false);
  const copyTimerRef = useRef(null);
  const prevBodyOverflowRef = useRef(null);

  const loadOffer = useCallback(async (force = false) => {
    const payload = await fetchActiveFloatingOfferCoupon(force);
    setOfferState(payload);
  }, []);

  useEffect(() => {
    const justLeftAdmin = prevAdminRouteRef.current && !isAdminRoute;
    prevAdminRouteRef.current = isAdminRoute;

    if (isAdminRoute) return;

    loadOffer(true);

    const handleUpdated = () => {
      invalidateFloatingOfferCache();
      loadOffer(true);
    };

    const handleStorage = (e) => {
      if (e.key === OFFER_VERSION_STORAGE_KEY) {
        handleUpdated();
      }
    };

    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!cachedOfferPayload || Date.now() - cachedOfferTimestamp >= 500 || justLeftAdmin) {
        loadOffer(true);
      }
    };

    let channel = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(OFFER_SYNC_CHANNEL);
        channel.onmessage = () => handleUpdated();
      }
    } catch (e) {}

    window.addEventListener(FLOATING_OFFER_UPDATED_EVENT, handleUpdated);
    window.addEventListener('storage', handleStorage);
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      window.removeEventListener(FLOATING_OFFER_UPDATED_EVENT, handleUpdated);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      if (channel) {
        try {
          channel.close();
        } catch (e) {}
      }
    };
  }, [isAdminRoute, loadOffer]);

  const clampTopPx = useCallback((candidateTop) => {
    if (typeof window === 'undefined') return 160;
    const vh = window.innerHeight || 800;
    const tabHeight = tabRef.current?.offsetHeight || 168;
    const minTop = 16;
    const maxTop = Math.max(minTop, vh - tabHeight - 16);
    return Math.min(maxTop, Math.max(minTop, Math.round(candidateTop)));
  }, []);

  // Initialize vertical position from sessionStorage (if dragged) or vertically centered (50%)
  useEffect(() => {
    if (isAdminRoute || !offerState?.active || !offerState?.data?.coupon) return;

    const computeInitialTop = () => {
      const vh = window.innerHeight || 800;
      const tabHeight = tabRef.current?.offsetHeight || 168;
      const minTop = 16;
      const maxTop = Math.max(minTop, vh - tabHeight - 16);

      let pct = 50;
      try {
        const storedPct = window.sessionStorage.getItem(VERTICAL_POS_STORAGE_KEY);
        if (storedPct !== null && storedPct !== '') {
          const parsed = Number(storedPct);
          if (Number.isFinite(parsed)) {
            pct = parsed;
          }
        }
      } catch (e) {}

      const ratio = Math.min(100, Math.max(0, pct)) / 100;
      const rawTop = ratio * (vh - tabHeight);
      return Math.min(maxTop, Math.max(minTop, Math.round(rawTop)));
    };

    // Restore minimized preference cleanly during active session
    try {
      setIsMinimized(window.sessionStorage.getItem(MINIMIZED_STORAGE_KEY) === '1');
    } catch (e) {}

    const initTop = computeInitialTop();
    latestTopRef.current = initTop;
    setTopPx(initTop);

    const handleResize = () => {
      const next =
        latestTopRef.current === null ? computeInitialTop() : clampTopPx(latestTopRef.current);
      latestTopRef.current = next;
      setTopPx(next);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isAdminRoute, offerState, clampTopPx]);

  // Auto-refresh cleanly once a scheduled coupon's startDate arrives
  useEffect(() => {
    if (isAdminRoute || offerState?.active || !offerState?.nextStartAt) return;
    const startMs = new Date(offerState.nextStartAt).getTime();
    if (!Number.isFinite(startMs)) return;
    const delayMs = startMs - Date.now() + 250;
    if (delayMs <= 0 || delayMs > 3600000) return;

    const timer = setTimeout(() => {
      invalidateFloatingOfferCache();
      loadOffer(true);
    }, delayMs);

    return () => clearTimeout(timer);
  }, [isAdminRoute, offerState?.active, offerState?.nextStartAt, loadOffer]);

  // Auto-hide cleanly once an active floating coupon reaches its expiryDate
  useEffect(() => {
    const expiryIso = offerState?.active ? offerState?.data?.coupon?.expiryDate : null;
    if (isAdminRoute || !expiryIso) return;
    const expiryMs = new Date(expiryIso).getTime();
    if (!Number.isFinite(expiryMs)) return;
    const delayMs = expiryMs - Date.now() + 250;
    if (delayMs > 3600000) return;

    const timer = setTimeout(() => {
      invalidateFloatingOfferCache();
      loadOffer(true);
    }, Math.max(0, delayMs));

    return () => clearTimeout(timer);
  }, [isAdminRoute, offerState?.active, offerState?.data?.coupon?.expiryDate, loadOffer]);

  useEffect(() => {
    if (!isModalOpen) return;

    prevBodyOverflowRef.current = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevBodyOverflowRef.current || '';
    };
  }, [isModalOpen]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const persistVerticalPercent = useCallback((finalTop) => {
    try {
      const vh = window.innerHeight || 800;
      const tabHeight = tabRef.current?.offsetHeight || 168;
      const scrollable = Math.max(1, vh - tabHeight);
      const pct = Math.min(100, Math.max(0, Math.round((finalTop / scrollable) * 1000) / 10));
      window.sessionStorage.setItem(VERTICAL_POS_STORAGE_KEY, String(pct));
    } catch (e) {}
  }, []);

  useEffect(() => {
    const onMove = (clientY, eventObj) => {
      if (!dragStateRef.current.active) return;
      const deltaY = clientY - dragStateRef.current.startY;
      if (Math.abs(deltaY) > 5) {
        dragStateRef.current.moved = true;
        suppressClickRef.current = true;
        setIsDragging(true);
      }
      if (dragStateRef.current.moved && eventObj && typeof eventObj.preventDefault === 'function') {
        eventObj.preventDefault();
      }
      const nextTop = clampTopPx(dragStateRef.current.startTop + deltaY);
      latestTopRef.current = nextTop;
      setTopPx(nextTop);
    };

    const onMouseMove = (e) => onMove(e.clientY, null);
    const onTouchMove = (e) => {
      if (e.touches && e.touches[0]) {
        onMove(e.touches[0].clientY, e);
      }
    };

    const onEnd = () => {
      if (!dragStateRef.current.active) return;
      const wasMoved = dragStateRef.current.moved;
      dragStateRef.current.active = false;
      dragStateRef.current.moved = false;
      setIsDragging(false);

      if (wasMoved) {
        if (latestTopRef.current !== null) {
          persistVerticalPercent(latestTopRef.current);
        }
        setTimeout(() => {
          suppressClickRef.current = false;
        }, 80);
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onEnd);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onEnd);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
    };
  }, [clampTopPx, persistVerticalPercent]);

  const beginDrag = (clientY) => {
    const currentTop =
      topPx !== null
        ? topPx
        : tabRef.current
        ? Math.round(tabRef.current.getBoundingClientRect().top)
        : 200;
    dragStateRef.current = {
      active: true,
      startY: clientY,
      startTop: currentTop,
      moved: false,
    };
    suppressClickRef.current = false;
  };

  if (isAdminRoute || !offerState?.active || !offerState?.data?.coupon) {
    return null;
  }

  const { coupon, product, category } = offerState.data;
  const discountLabel =
    coupon.discountType === 'percentage'
      ? `${coupon.discountValue}% OFF`
      : `₹${Number(coupon.discountValue || 0).toLocaleString('en-IN')} OFF`;
  const tabLabel = `GET ${discountLabel}`;

  const handleTabClick = (e) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      e.preventDefault();
      return;
    }
    setCopied(false);
    setIsModalOpen(true);
  };

  const handleCopyCoupon = async () => {
    if (!coupon.code) return;
    await copyTextWithFallback(coupon.code);
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), 2400);
  };

  const handleToggleMinimize = (nextMinimized, e) => {
    if (e) e.stopPropagation();
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      if (e) e.preventDefault();
      return;
    }
    setIsMinimized(nextMinimized);
    try {
      if (nextMinimized) {
        window.sessionStorage.setItem(MINIMIZED_STORAGE_KEY, '1');
      } else {
        window.sessionStorage.removeItem(MINIMIZED_STORAGE_KEY);
      }
    } catch (err) {}
    if (typeof window !== 'undefined' && window.requestAnimationFrame) {
      window.requestAnimationFrame(() => {
        if (latestTopRef.current !== null) {
          const clamped = clampTopPx(latestTopRef.current);
          latestTopRef.current = clamped;
          setTopPx(clamped);
        }
      });
    }
  };

  return (
    <>
      {/* Vertical Floating Offer Tab (Fixed Right Edge — slides into slim clickable bar when collapsed) */}
      <div
        ref={tabRef}
        className={`vc-offer-tab vc-offer-tab--right ${
          isDragging ? 'vc-offer-tab--dragging' : ''
        } ${isMinimized ? 'vc-offer-tab--minimized' : ''}`}
        style={topPx !== null ? { top: `${topPx}px`, transform: 'none' } : undefined}
        data-testid="floating-offer-tab"
      >
        <div className="vc-offer-tab__panel">
          <button
            type="button"
            className="vc-offer-tab__minimize"
            data-testid="floating-offer-minimize"
            aria-hidden={isMinimized}
            tabIndex={isMinimized ? -1 : 0}
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              beginDrag(e.clientY);
            }}
            onTouchStart={(e) => {
              if (e.touches && e.touches[0]) {
                beginDrag(e.touches[0].clientY);
              }
            }}
            onClick={(e) => handleToggleMinimize(true, e)}
            aria-label="Minimize floating offer"
            title="Minimize"
          >
            <svg
              className="vc-offer-tab__arrow-icon vc-offer-tab__arrow-icon--minimize"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="9 18 15 12 9 6" />  
            </svg>
          </button>

          <button
            type="button"
            className="vc-offer-tab__trigger"
            aria-hidden={isMinimized}
            tabIndex={isMinimized ? -1 : 0}
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              beginDrag(e.clientY);
            }}
            onTouchStart={(e) => {
              if (e.touches && e.touches[0]) {
                beginDrag(e.touches[0].clientY);
              }
            }}
            onClick={handleTabClick}
            aria-label={`${tabLabel} - Open promotional offer`}
          >
            <span className="vc-offer-tab__text">{tabLabel}</span>
          </button>
        </div>

        {isMinimized && (
          <button
            type="button"
            className="vc-offer-tab__expand"
            data-testid="floating-offer-expand"
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              beginDrag(e.clientY);
            }}
            onTouchStart={(e) => {
              if (e.touches && e.touches[0]) {
                beginDrag(e.touches[0].clientY);
              }
            }}
            onClick={(e) => handleToggleMinimize(false, e)}
            aria-label={`Expand ${tabLabel} offer`}
            title={`Show ${tabLabel}`}
          />
        )}
      </div>

      {/* Promotional Popup Modal */}
      {isModalOpen && (
        <div
          className="vc-offer-modal-backdrop"
          onClick={() => setIsModalOpen(false)}
          role="presentation"
        >
          <div className="vc-offer-modal-shell" onClick={(e) => e.stopPropagation()}>
            <div
              className={`vc-offer-modal ${
                product?.url ? 'vc-offer-modal--with-cta' : 'vc-offer-modal--no-cta'
              }`}
              role="dialog"
              aria-modal="true"
              aria-labelledby="vc-offer-modal-heading"
            >
              <button
                type="button"
                className="vc-offer-modal__close"
                onClick={() => setIsModalOpen(false)}
                aria-label="Close offer popup"
              >
                ×
              </button>

              <div className="vc-offer-modal__inner">
                <div className="vc-offer-modal__logo-wrap">
                  <img
                    src="/images/veyncoreLogo_black.svg"
                    alt="VEYNCORE"
                    className="vc-offer-modal__logo"
                  />
                </div>

                {/* Dashed Divider with Centered 4-Point Star */}
                <div className="vc-offer-ticket-divider" aria-hidden="true">
                  <span className="vc-offer-ticket-divider__line" />
                  <svg className="vc-offer-ticket-divider__star" width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 0C12.35 9.2 14.8 11.65 24 12C14.8 12.35 12.35 14.8 12 24C11.65 14.8 9.2 12.35 0 12C9.2 11.65 11.65 9.2 12 0Z" />
                  </svg>
                  <span className="vc-offer-ticket-divider__line" />
                </div>

                {/* Headline above Hero Discount */}
                <p className="vc-offer-modal__eyebrow">
                  {coupon.couponType === 'custom' && coupon.customOfferTitle
                    ? coupon.customOfferTitle
                    : 'YOUR EXCLUSIVE OFFER'}
                </p>

                {/* Hero Discount Typography matching ticket layout */}
                <h2 id="vc-offer-modal-heading" className="vc-offer-modal__heading">
                  <span className="vc-offer-modal__heading-prefix">GET </span>
                  {coupon.discountType === 'percentage' ? (
                    <span className="vc-offer-modal__hero-num">
                      <span className="vc-offer-modal__hero-val">{coupon.discountValue}</span>
                      <span className="vc-offer-modal__hero-unit">
                        <span className="vc-offer-modal__hero-pct">%</span>
                        <span className="vc-offer-modal__hero-off"> OFF</span>
                      </span>
                    </span>
                  ) : (
                    <span className="vc-offer-modal__hero-num vc-offer-modal__hero-num--fixed">
                      <span className="vc-offer-modal__hero-val">
                        ₹{Number(coupon.discountValue || 0).toLocaleString('en-IN')}
                      </span>
                      <span className="vc-offer-modal__hero-off"> OFF</span>
                    </span>
                  )}
                </h2>

                {/* Custom / Occasion-Based Promotional Description */}
                {coupon.couponType === 'custom' && coupon.customOfferDescription && (
                  <p
                    className="vc-offer-modal__description"
                    data-testid="floating-offer-description"
                  >
                    {coupon.customOfferDescription}
                  </p>
                )}

                {/* Associated Product Card (ONLY shown when couponType === 'product' & valid product exists) */}
                {product && (
                  <div className="vc-offer-modal__product">
                    <div className="vc-offer-modal__product-media">
                      <img
                        src={optimizeImageUrl(
                          product.thumbnail || '/images/products/artic-blue-wide.jpg',
                          480
                        )}
                        alt={product.title}
                        className="vc-offer-modal__product-img"
                        onError={(e) => {
                          e.target.onerror = null;
                          e.target.src = '/images/products/artic-blue-wide.jpg';
                        }}
                      />
                    </div>
                    <div className="vc-offer-modal__product-info">
                      <span className="vc-offer-modal__product-cat">
                        {product.category}
                        {product.subCategory ? ` • ${product.subCategory}` : ''}
                      </span>
                      <h3 className="vc-offer-modal__product-title">{product.title}</h3>
                      {product.price > 0 && (
                        <span className="vc-offer-modal__product-price">
                          ₹{Number(product.price).toLocaleString('en-IN')}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Lower Ticket Perforated Divider aligned with Side Notches */}
                <div className="vc-offer-ticket-divider vc-offer-ticket-divider--bottom" aria-hidden="true">
                  <span className="vc-offer-ticket-divider__line" />
                  <svg className="vc-offer-ticket-divider__star" width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 0C12.35 9.2 14.8 11.65 24 12C14.8 12.35 12.35 14.8 12 24C11.65 14.8 9.2 12.35 0 12C9.2 11.65 11.65 9.2 12 0Z" />
                  </svg>
                  <span className="vc-offer-ticket-divider__line" />
                </div>

                {/* Coupon Code (Centered) + Copy Icon Control in Bottom Ticket Stub */}
                <span className="vc-offer-modal__coupon-label">COUPON CODE</span>
                <div className="vc-offer-modal__coupon-box">
                  <code className="vc-offer-modal__coupon-code">{coupon.code}</code>
                  <button
                    type="button"
                    className={`vc-offer-modal__copy-btn ${
                      copied ? 'vc-offer-modal__copy-btn--copied' : ''
                    }`}
                    onClick={handleCopyCoupon}
                    aria-label={copied ? `Copied coupon code ${coupon.code}` : `Copy coupon code ${coupon.code}`}
                    title={copied ? 'Copied!' : 'Copy coupon code'}
                  >
                    {copied ? (
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    ) : (
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                      </svg>
                    )}
                  </button>
                </div>

                {/* Non-product Eligibility Pills when applicable */}
                {((coupon.couponType === 'category' && category?.name) ||
                  coupon.minOrderValue > 0 ||
                  coupon.maxDiscountAmount > 0) && (
                  <div className="vc-offer-modal__conditions">
                    {coupon.couponType === 'category' && category?.name && (
                      <span className="vc-offer-modal__condition-pill">
                        CATEGORY: {category.mainCategory} • {category.name}
                      </span>
                    )}
                    {coupon.minOrderValue > 0 && (
                      <span className="vc-offer-modal__condition-pill vc-offer-modal__condition-pill--warn">
                        MIN. CART VALUE: ₹{Number(coupon.minOrderValue).toLocaleString('en-IN')}
                      </span>
                    )}
                    {coupon.maxDiscountAmount > 0 && (
                      <span className="vc-offer-modal__condition-pill">
                        UP TO{' '}
                        {Number(coupon.maxDiscountAmount) <= 100
                          ? `${Number(coupon.maxDiscountAmount)}%`
                          : `₹${Number(coupon.maxDiscountAmount).toLocaleString('en-IN')}`}{' '}
                        OFF
                      </span>
                    )}
                  </div>
                )}

                {/* VIEW PRODUCT CTA ONLY when a valid associated product exists */}
                {product?.url && (
                  <Link
                    href={product.url}
                    prefetch={true}
                    className="vc-offer-modal__cta"
                    onClick={() => setIsModalOpen(false)}
                  >
                    VIEW PRODUCT
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
