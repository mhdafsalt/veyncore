'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useCart } from '@/context/CartContext';
import MobileQuickBuyDrawer from '@/components/QuickBuy/LazyMobileQuickBuyDrawer';
import { API_BASE_URL } from '@/lib/constants';
import { optimizeImageUrl } from '@/lib/imageUtils';
import { setCachedProduct, preloadProductImage } from '@/lib/productCache';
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

/**
 * Individual Product Countdown Component
 * Formats time compactly on a single line with zero wrap
 */
function ProductCountdown({ endDateTime, onExpire }) {
  const [timeLeft, setTimeLeft] = useState(() => {
    return Math.max(0, new Date(endDateTime).getTime() - Date.now());
  });

  useEffect(() => {
    const timer = setInterval(() => {
      const remaining = Math.max(0, new Date(endDateTime).getTime() - Date.now());
      setTimeLeft(remaining);
      if (remaining <= 0) {
        clearInterval(timer);
        if (onExpire) onExpire();
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [endDateTime, onExpire]);

  if (timeLeft <= 0) {
    return <span className="launch-card__timer-text">SALE ENDED</span>;
  }

  const totalSeconds = Math.floor(timeLeft / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n) => String(n).padStart(2, '0');

  return (
    <span className="launch-card__timer-text">
      {days > 0 ? `${days}d : ` : ''}
      {pad(hours)}h : {pad(minutes)}m : {pad(seconds)}s
    </span>
  );
}

/**
 * Individual Launch Sale Product Card
 * Strict 100% visual, layout & functional parity with DropsProductCard in AllDrops
 */
function LaunchSaleCard({ saleItem, onExpire }) {
  const { addItem, openCart } = useCart();
  const [showSizes, setShowSizes] = useState(false);
  const [isMobileQuickBuyOpen, setIsMobileQuickBuyOpen] = useState(false);
  const [addedStatus, setAddedStatus] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [currentImageIdx, setCurrentImageIdx] = useState(0);

  const images = saleItem.images && saleItem.images.length > 0
    ? saleItem.images
    : [saleItem.thumbnail || '/images/products/artic-blue-wide.jpg'];
  const mainImage = saleItem.thumbnail || images[0];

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

  // Mobile adapter for drawer
  const mobileProductAdapter = {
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
  };

  const displayImageIndex = isHovered && images.length > 1 ? 1 : currentImageIdx;

  return (
    <article
      className="all-drops-card"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Media Zone */}
      <div className="all-drops-card__media">
        <Link
          href={`/products/${saleItem.handle || saleItem.productId || saleItem._id}`}
          prefetch={true}
          className="all-drops-card__image-link"
          aria-label={saleItem.title}
          onMouseEnter={() => {
            setCachedProduct(saleItem.handle || saleItem.productId || saleItem._id, saleItem);
            preloadProductImage(optimizeImageUrl(images[0], 1200));
          }}
          onTouchStart={() => {
            setCachedProduct(saleItem.handle || saleItem.productId || saleItem._id, saleItem);
            preloadProductImage(optimizeImageUrl(images[0], 1200));
          }}
        >
          <div className="all-drops-card__image-wrapper">
            <img
              src={optimizeImageUrl(images[displayImageIndex], 500)}
              alt={saleItem.title}
              width={300}
              height={400}
              className="all-drops-card__image"
              loading="lazy"
              decoding="async"
              onError={(e) => {
                e.target.onerror = null;
                e.target.src = '/images/products/artic-blue-wide.jpg';
              }}
            />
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
            <ProductCountdown
              endDateTime={saleItem.endDateTime}
              onExpire={() => onExpire(saleItem._id)}
            />
          </div>
        )}

        {/* Quick Actions / Choose Button Overlay matching AllDrops */}
        <div className={`all-drops-card__quick-actions ${showSizes ? 'all-drops-card__quick-actions--open' : ''}`}>
          {!showSizes ? (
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
                    className="all-drops-card__choose-icon all-drops-card__choose-icon--timer"
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#dc2626"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="9.5" />
                    <polyline points="12 6.5 12 12 15.5 14" />
                  </svg>
                  <span>{isAllSoldOut ? 'Sold Out' : 'Choose'}</span>
                </>
              )}
            </button>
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
          href={`/products/${saleItem.handle || saleItem.productId || saleItem._id}`}
          prefetch={true}
          className="all-drops-card__title-link"
          onMouseEnter={() => {
            setCachedProduct(saleItem.handle || saleItem.productId || saleItem._id, saleItem);
            preloadProductImage(optimizeImageUrl(images[0], 1200));
          }}
          onTouchStart={() => {
            setCachedProduct(saleItem.handle || saleItem.productId || saleItem._id, saleItem);
            preloadProductImage(optimizeImageUrl(images[0], 1200));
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
export default function LaunchSale() {
  const [saleProducts, setSaleProducts] = useState(() => {
    if (!Array.isArray(memoryLaunchSales) || Date.now() - lastFetchTime >= CACHE_TTL_MS) {
      return [];
    }
    const nowMs = Date.now();
    return memoryLaunchSales.filter(
      (item) => !item.endDateTime || new Date(item.endDateTime).getTime() > nowMs
    );
  });
  const [loading, setLoading] = useState(() => {
    if (!Array.isArray(memoryLaunchSales) || Date.now() - lastFetchTime >= CACHE_TTL_MS) {
      return true;
    }
    return memoryLaunchSales.length === 0;
  });
  const [loadError, setLoadError] = useState(false);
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

  const handleProductExpire = useCallback((saleId) => {
    setSaleProducts((prev) => {
      const updated = prev.filter((item) => String(item._id) !== String(saleId));
      memoryLaunchSales = updated;
      return updated;
    });
  }, []);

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
                onExpire={handleProductExpire}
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
