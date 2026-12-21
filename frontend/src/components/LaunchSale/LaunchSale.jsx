'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCart } from '@/context/CartContext';
import MobileQuickBuyDrawer from '@/components/QuickBuy/LazyMobileQuickBuyDrawer';
import { API_BASE_URL } from '@/lib/constants';
import { optimizeImageUrl } from '@/lib/imageUtils';
import { useTouchSafeCardGallery, warmProductNavigation } from '@/lib/cardInteractionUtils';
import { prefetchProductRouteShell } from '@/lib/routePrefetch';
import {
  computeInventorySummary,
  getProductDisplaySizes,
  getSizeInventoryStatus,
  buildCartItemFromVariantStatus,
} from '@/lib/inventoryUtils';
import '@/components/AllDrops/AllDrops.css';
import './LaunchSale.css';

/**
 * Format price to ensure Rs. and amount stay joined by non-breaking space
 */
const formatPrice = (str) => (!str ? '' : str.replace(/Rs\.\s*/g, 'Rs.\u00A0'));

const RING_SIZE = 44;
const RING_CENTER = 22;
const RING_RADIUS = 19.75;
const RING_STROKE = 2;
const RING_CIRCUMFERENCE = Number((2 * Math.PI * RING_RADIUS).toFixed(3));

/**
 * Formats remaining time compactly on a single line for desktop cards
 */
function formatDesktopCountdown(remainingMs) {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return 'SALE ENDED';
  }
  const totalSeconds = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n) => String(n).padStart(2, '0');

  return `${days > 0 ? `${days}d : ` : ''}${pad(hours)}h : ${pad(minutes)}m : ${pad(seconds)}s`;
}

/**
 * Computes real remaining progress (0..1) from actual campaign start and end timestamps
 */
function computeLaunchSaleRingMetrics(startDateTime, endDateTime, nowMs) {
  const startMs = startDateTime ? Date.parse(startDateTime) : NaN;
  const endMs = endDateTime ? Date.parse(endDateTime) : NaN;
  const remainingMs = Number.isFinite(endMs) ? Math.max(0, endMs - nowMs) : 0;

  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return { hasWindow: false, remainingMs, progress: 0 };
  }

  const totalMs = endMs - startMs;
  const progress = remainingMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;
  return { hasWindow: true, remainingMs, progress };
}

/**
 * Individual Launch Sale Product Card
 * Strict 100% visual, layout & functional parity with DropsProductCard in AllDrops
 */
function LaunchSaleCard({ saleItem, nowMs }) {
  const router = useRouter();
  const { addItem, openCart } = useCart();
  const [showSizes, setShowSizes] = useState(false);
  const [isMobileQuickBuyOpen, setIsMobileQuickBuyOpen] = useState(false);
  const [addedStatus, setAddedStatus] = useState(false);

  const images = saleItem.images && saleItem.images.length > 0
    ? saleItem.images
    : [saleItem.thumbnail || '/images/products/artic-blue-wide.jpg'];
  const mainImage = saleItem.thumbnail || images[0];

  const {
    cardRef,
    currentImageIdx,
    isHovered,
    handleArticleTouchStart,
    handleArticleMouseEnter,
    handleArticleMouseLeave,
  } = useTouchSafeCardGallery({ imagesCount: images.length, enableSwipe: false });

  const displaySizes = getProductDisplaySizes(saleItem);
  const invSummary = computeInventorySummary(saleItem);
  const isAllSoldOut = !invSummary.inStock || invSummary.totalAvailableStock <= 0;

  const originalPriceNum = Number(saleItem.originalPrice) || Number(saleItem.price) || 0;
  const salePriceNum = Number(saleItem.price) || 0;

  const handleQuickAddClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (typeof window !== 'undefined' && window.innerWidth <= 768) {
      setIsMobileQuickBuyOpen(true);
    } else {
      setShowSizes((prev) => !prev);
    }
  };

  const handleSelectSize = (e, size) => {
    e.preventDefault();
    e.stopPropagation();

    const status = getSizeInventoryStatus(saleItem, size);
    if (!status.canPurchase) return;

    const addResult = addItem(
      buildCartItemFromVariantStatus(
        { ...saleItem, _id: saleItem.productId || saleItem._id },
        status,
        size,
        {
          price: salePriceNum,
          comparePrice: originalPriceNum,
          image: mainImage,
          quantity: 1,
        }
      )
    );

    if (addResult && addResult.ok === false) return;

    setAddedStatus(true);
    setShowSizes(false);
    openCart();
    setTimeout(() => setAddedStatus(false), 2200);
  };

  // Mobile adapter for drawer (memoized so 1s parent clock tick never destabilizes modal props)
  const mobileProductAdapter = useMemo(
    () => ({
      _id: saleItem.productId || saleItem._id,
      id: saleItem.productId || saleItem.handle || saleItem._id,
      title: saleItem.title,
      handle: saleItem.handle,
      category: saleItem.category || 'VEYN-SELECTS',
      subCategory: saleItem.subCategory || '',
      fit: saleItem.fit || '',
      isObject: Boolean(saleItem.isObject),
      discountPercentage: saleItem.discountPercentage,
      price: salePriceNum,
      comparePrice: originalPriceNum,
      thumbnail: mainImage,
      images: images,
      availableSizes: displaySizes,
      inventoryMode: saleItem.inventoryMode || 'legacy',
      hasColorVariants: Boolean(saleItem.hasColorVariants),
      colorVariants: Array.isArray(saleItem.colorVariants) ? saleItem.colorVariants : [],
      sizeVariants: Array.isArray(saleItem.sizeVariants) ? saleItem.sizeVariants : [],
      stock: saleItem.stock,
      reservedStock: saleItem.reservedStock,
      availableStock: saleItem.availableStock,
      inStock: invSummary.inStock,
      activeLaunchSale: saleItem.endDateTime
        ? {
            _id: saleItem._id,
            productId: saleItem.productId || saleItem._id,
            discountPercentage: saleItem.discountPercentage,
            startDateTime: saleItem.startDateTime || null,
            endDateTime: saleItem.endDateTime,
            status: saleItem.status || 'active',
          }
        : null,
    }),
    [saleItem, salePriceNum, originalPriceNum, mainImage, images, displaySizes, invSummary.inStock]
  );

  const ringMetrics = computeLaunchSaleRingMetrics(
    saleItem.startDateTime,
    saleItem.endDateTime,
    nowMs
  );
  const ringDashOffset = Number(
    (RING_CIRCUMFERENCE * (1 - ringMetrics.progress)).toFixed(3)
  );
  const showHoverSecondImage = isHovered && images.length > 1 && currentImageIdx === 0;
  const targetHandle = saleItem.handle || saleItem.productId || saleItem._id;

  useEffect(() => {
    if (!targetHandle) return undefined;
    return prefetchProductRouteShell(router, targetHandle);
  }, [router, targetHandle]);

  return (
    <article
      ref={cardRef}
      className="all-drops-card"
      onTouchStart={handleArticleTouchStart}
      onMouseEnter={handleArticleMouseEnter}
      onMouseLeave={handleArticleMouseLeave}
    >
      {/* Media Zone */}
      <div className="all-drops-card__media">
        <Link
          href={`/products/${targetHandle}`}
          prefetch={false}
          className="all-drops-card__image-link"
          aria-label={saleItem.title}
          onPointerDown={(e) => {
            const previewSrc = e.currentTarget.querySelector('img')?.currentSrc || '';
            warmProductNavigation(router, targetHandle, saleItem, images[0], {
              onIntent: true,
              previewSrc,
            });
          }}
          onMouseEnter={(e) => {
            const previewSrc = e.currentTarget.querySelector('img')?.currentSrc || '';
            warmProductNavigation(router, targetHandle, saleItem, images[0], {
              previewSrc,
            });
          }}
        >
          <div className="all-drops-card__image-wrapper">
            <img
              src={optimizeImageUrl(images[currentImageIdx], 500)}
              alt={saleItem.title}
              width={300}
              height={400}
              className="all-drops-card__image all-drops-card__image--primary"
              loading="lazy"
              decoding="async"
              onError={(e) => {
                e.target.onerror = null;
                e.target.src = '/images/products/artic-blue-wide.jpg';
              }}
            />
            {showHoverSecondImage && (
              <img
                src={optimizeImageUrl(images[1], 500)}
                alt=""
                aria-hidden="true"
                width={300}
                height={400}
                className="all-drops-card__image all-drops-card__image--hover"
                loading="eager"
                decoding="async"
              />
            )}
          </div>
        </Link>

        {/* Promotional Sale Discount / Sold Out Badge */}
        {(isAllSoldOut || saleItem.discountPercentage) && (
          <span
            className={`all-drops-card__badge ${
              isAllSoldOut ? 'all-drops-card__badge--sold-out' : 'all-drops-card__badge--launch-sale'
            }`}
          >
            {isAllSoldOut ? 'SOLD OUT' : `${saleItem.discountPercentage}% OFF`}
          </span>
        )}

        {/* Individual Countdown Timer Pill (Strict single line, non-wrapping) */}
        {saleItem.endDateTime && (
          <div className="launch-card__timer-bar" aria-label="Sale Countdown">
            <svg
              className="launch-card__timer-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
            <span className="launch-card__timer-text">
              {formatDesktopCountdown(ringMetrics.remainingMs)}
            </span>
          </div>
        )}

        {/* Quick Actions / Choose Button Overlay matching AllDrops */}
        <div
          className={`all-drops-card__quick-actions launch-card__quick-actions ${
            showSizes ? 'all-drops-card__quick-actions--open' : ''
          }`}
        >
          {!showSizes ? (
            <div className="launch-card__choose-ring-wrap">
              {ringMetrics.hasWindow && ringMetrics.remainingMs > 0 && (
                <svg
                  className="launch-card__progress-ring"
                  width={RING_SIZE}
                  height={RING_SIZE}
                  viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
                  fill="none"
                  aria-hidden="true"
                >
                  <circle
                    className="launch-card__progress-ring-track"
                    cx={RING_CENTER}
                    cy={RING_CENTER}
                    r={RING_RADIUS}
                    strokeWidth={RING_STROKE}
                  />
                  <circle
                    className="launch-card__progress-ring-fill"
                    cx={RING_CENTER}
                    cy={RING_CENTER}
                    r={RING_RADIUS}
                    strokeWidth={RING_STROKE}
                    strokeDasharray={RING_CIRCUMFERENCE}
                    strokeDashoffset={ringDashOffset}
                  />
                </svg>
              )}
              <button
                type="button"
                className={`all-drops-card__choose-btn ${addedStatus ? 'all-drops-card__choose-btn--added' : ''}`}
                onClick={handleQuickAddClick}
                aria-label="Choose size"
              >
                {addedStatus ? (
                  <>
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="all-drops-card__choose-icon"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>Added</span>
                  </>
                ) : (
                  <>
                    <svg
                      className="all-drops-card__choose-icon"
                      width="15"
                      height="15"
                      viewBox="0 0 20 20"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <path
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="1.2"
                        d="M16.608 9.421V6.906H3.392v8.016c0 .567.224 1.112.624 1.513.4.402.941.627 1.506.627H8.63M8.818 3h2.333c.618 0 1.212.247 1.649.686a2.35 2.35 0 0 1 .683 1.658v1.562H6.486V5.344c0-.622.246-1.218.683-1.658A2.33 2.33 0 0 1 8.82 3"
                      />
                      <path
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeWidth="1.2"
                        d="M14.608 12.563v5m2.5-2.5h-5"
                      />
                    </svg>
                    <span>{isAllSoldOut ? 'Sold Out' : 'Choose'}</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="all-drops-card__sizes-overlay">
              <div className="all-drops-card__sizes-header">
                <span className="all-drops-card__sizes-label">SELECT SIZE</span>
                <button
                  type="button"
                  className="all-drops-card__sizes-close"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setShowSizes(false);
                  }}
                  aria-label="Close size selector"
                >
                  ✕
                </button>
              </div>
              <div className="all-drops-card__sizes-list">
                {displaySizes.map((size) => {
                  const status = getSizeInventoryStatus(saleItem, size);
                  const isSizeSoldOut = !status.canPurchase;
                  return (
                    <button
                      key={size}
                      type="button"
                      disabled={isSizeSoldOut}
                      aria-disabled={isSizeSoldOut}
                      tabIndex={isSizeSoldOut ? -1 : 0}
                      className={`all-drops-card__size-btn ${
                        isSizeSoldOut ? 'all-drops-card__size-btn--sold-out' : ''
                      }`}
                      onClick={(e) => handleSelectSize(e, size)}
                      title={
                        isSizeSoldOut
                          ? `Size ${size} — Sold Out`
                          : `Select Size ${size} (${status.availableStock} left)`
                      }
                    >
                      {size}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Product Meta Info (Title & Pricing matching AllDrops) */}
      <div className="all-drops-card__info">
        <Link
          href={`/products/${targetHandle}`}
          prefetch={false}
          className="all-drops-card__title-link"
          onPointerDown={(e) => {
            const previewSrc = e.currentTarget.closest('article')?.querySelector('img')?.currentSrc || '';
            warmProductNavigation(router, targetHandle, saleItem, images[0], {
              onIntent: true,
              previewSrc,
            });
          }}
          onMouseEnter={(e) => {
            const previewSrc = e.currentTarget.closest('article')?.querySelector('img')?.currentSrc || '';
            warmProductNavigation(router, targetHandle, saleItem, images[0], {
              previewSrc,
            });
          }}
        >
          <h2 className="all-drops-card__title">{saleItem.title}</h2>
        </Link>
        <div className="all-drops-card__price-row">
          <span className="all-drops-card__sale-price">
            {formatPrice(`Rs. ${salePriceNum.toLocaleString('en-IN')}.00`)}
          </span>
          {originalPriceNum > salePriceNum && (
            <span className="all-drops-card__compare-price">
              {formatPrice(`Rs. ${originalPriceNum.toLocaleString('en-IN')}.00`)}
            </span>
          )}
        </div>
      </div>

      {/* Mobile Quick Buy Bottom Sheet Modal */}
      <MobileQuickBuyDrawer
        isOpen={isMobileQuickBuyOpen}
        onClose={() => setIsMobileQuickBuyOpen(false)}
        product={mobileProductAdapter}
      />
    </article>
  );
}

// Module-level in-memory cache for fast transitions without re-fetching flashes
let memoryLaunchSales = null;
let lastFetchTime = 0;
const CACHE_TTL_MS = 60000; // 60 seconds TTL

/**
 * Clears the in-memory Launch Sale cache after Admin changes
 */
export function invalidateLaunchSalesCache() {
  memoryLaunchSales = null;
  lastFetchTime = 0;
}

/**
 * Main Storefront Launch Sale Collection Component
 * Strict layout and architecture parity with AllDrops
 */
export default function LaunchSale({ initialSales = null, initialNowMs = null }) {
  const [saleProducts, setSaleProducts] = useState(() => {
    if (Array.isArray(memoryLaunchSales) && Date.now() - lastFetchTime < CACHE_TTL_MS) {
      const clientNow = Date.now();
      return memoryLaunchSales.filter(
        (item) => !item.endDateTime || new Date(item.endDateTime).getTime() > clientNow
      );
    }
    if (Array.isArray(initialSales) && initialSales.length > 0) {
      const refNow = Number.isFinite(initialNowMs) ? initialNowMs : Date.now();
      return initialSales.filter(
        (item) => !item.endDateTime || new Date(item.endDateTime).getTime() > refNow
      );
    }
    return [];
  });
  const [loading, setLoading] = useState(() => {
    if (Array.isArray(memoryLaunchSales) && Date.now() - lastFetchTime < CACHE_TTL_MS) {
      return memoryLaunchSales.length === 0;
    }
    if (Array.isArray(initialSales) && initialSales.length > 0) {
      return false;
    }
    return true;
  });
  const [loadError, setLoadError] = useState(false);
  const [nowMs, setNowMs] = useState(() =>
    Number.isFinite(initialNowMs) ? initialNowMs : Date.now()
  );
  const abortControllerRef = useRef(null);

  const fetchActiveSales = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      invalidateLaunchSalesCache();
    } else if (
      Array.isArray(memoryLaunchSales) &&
      memoryLaunchSales.length > 0 &&
      Date.now() - lastFetchTime < CACHE_TTL_MS
    ) {
      setLoading(false);
      return;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    const maxAttempts = 3;
    const delays = [800, 1600, 2500];
    let succeeded = false;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (abortController.signal.aborted) return;
      try {
        const res = await fetch(`${API_BASE_URL}/api/launch-sales/active`, {
          signal: abortController.signal,
          headers: { Accept: 'application/json' },
        });

        if (res.ok) {
          const data = await res.json();
          if (data.success && Array.isArray(data.data)) {
            const nowMs = Date.now();
            const seenProductIds = new Set();
            const activeSelectedSales = [];

            for (const item of data.data) {
              if (!item || !item._id || !item.productId || !item.handle) continue;
              if (item.status && item.status !== 'active') continue;
              if (item.startDateTime && new Date(item.startDateTime).getTime() > nowMs) continue;
              if (item.endDateTime && new Date(item.endDateTime).getTime() <= nowMs) continue;

              const productKey = String(item.productId);
              if (seenProductIds.has(productKey)) continue;
              seenProductIds.add(productKey);

              activeSelectedSales.push(item);
            }

            memoryLaunchSales = activeSelectedSales;
            lastFetchTime = Date.now();
            setSaleProducts(activeSelectedSales);
            setLoadError(false);
            setLoading(false);
            succeeded = true;
            break;
          }
        }

        // Retry if 503, 500, or temporary connection delay
        if (attempt < maxAttempts && !abortController.signal.aborted) {
          await new Promise((r) => setTimeout(r, delays[attempt - 1]));
        }
      } catch (err) {
        if (err.name === 'AbortError') return;
        if (attempt < maxAttempts && !abortController.signal.aborted) {
          await new Promise((r) => setTimeout(r, delays[attempt - 1]));
        }
      }
    }

    if (!succeeded && !abortController.signal.aborted) {
      // Never fall back to general catalog products; preserve valid cached active launch sales only or show error state
      if (!memoryLaunchSales || memoryLaunchSales.length === 0) {
        setLoadError(true);
      }
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchActiveSales();
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [fetchActiveSales]);

  useEffect(() => {
    if (loading || saleProducts.length === 0) return undefined;
    const syncClock = () => {
      const currentNow = Date.now();
      setNowMs(currentNow);
      setSaleProducts((prev) => {
        const activeOnly = prev.filter((item) => {
          if (!item?.endDateTime) return true;
          const endMs = Date.parse(item.endDateTime);
          return !Number.isFinite(endMs) || endMs > currentNow;
        });
        if (activeOnly.length !== prev.length) {
          memoryLaunchSales = activeOnly;
          return activeOnly;
        }
        return prev;
      });
    };
    syncClock();
    const timer = setInterval(syncClock, 1000);
    return () => clearInterval(timer);
  }, [loading, saleProducts.length]);

  return (
    <section className="all-drops">
      <div className="all-drops__container">
        {/* Collection Header matching All Drops with bottom divider line */}
        <header className="all-drops__header launch-sale__header">
          <div className="all-drops__header-title-row">
            <h1 className="all-drops__title">LAUNCH SALE</h1>
            {!loading && !loadError && (
              <span className="all-drops__count-badge">
                {saleProducts.length} {saleProducts.length === 1 ? 'PRODUCT' : 'PRODUCTS'}
              </span>
            )}
          </div>
        </header>

        {loading ? (
          <div className="all-drops__grid all-drops__grid--4col all-drops__grid--m2col">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="all-drops-card all-drops-card--skeleton">
                <div className="all-drops-card__media" />
                <div className="all-drops-card__info">
                  <div className="all-drops-card__skeleton-title" />
                  <div className="all-drops-card__skeleton-price" />
                </div>
              </div>
            ))}
          </div>
        ) : loadError && saleProducts.length === 0 ? (
          <div className="all-drops__empty">
            <h2 className="all-drops__empty-title">UNABLE TO LOAD LAUNCH SALES</h2>
            <p className="all-drops__empty-text">
              We encountered a temporary connection delay while retrieving active promotional drops.
            </p>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setLoadError(false);
                fetchActiveSales(true);
              }}
              className="all-drops__empty-btn"
            >
              TRY AGAIN
            </button>
          </div>
        ) : saleProducts.length > 0 ? (
          <div className="all-drops__grid all-drops__grid--4col all-drops__grid--m2col">
            {saleProducts.map((saleItem) => (
              <LaunchSaleCard
                key={saleItem._id || saleItem.productId}
                saleItem={saleItem}
                nowMs={nowMs}
              />
            ))}
          </div>
        ) : (
          <div className="all-drops__empty">
            <h2 className="all-drops__empty-title">NO ACTIVE LAUNCH SALES RIGHT NOW</h2>
            <p className="all-drops__empty-text">
              All promotional drops have ended. Check back soon or explore our latest catalog drops.
            </p>
            <Link href="/collections/all-drops" className="all-drops__empty-btn">
              EXPLORE ALL DROPS
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
