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
import {
  invalidateLaunchSalesCache,
  useActiveLaunchSales,
  useSharedLaunchSaleNow,
  computeLaunchSaleRingMetrics,
} from '@/lib/launchSaleUtils';
import {
  LaunchSaleTimerBar,
  LaunchSaleChooseRing,
} from '@/components/Common/LaunchSaleCardControls';
import '@/components/AllDrops/AllDrops.css';
import './LaunchSale.css';

export { invalidateLaunchSalesCache };

/**
 * Format price to ensure Rs. and amount stay joined by non-breaking space
 */
const formatPrice = (str) => (!str ? '' : str.replace(/Rs\.\s*/g, 'Rs.\u00A0'));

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
          <LaunchSaleTimerBar remainingMs={ringMetrics.remainingMs} hidden={showSizes} />
        )}

        {/* Quick Actions / Choose Button Overlay matching AllDrops */}
        <div
          className={`all-drops-card__quick-actions launch-card__quick-actions ${
            showSizes ? 'all-drops-card__quick-actions--open' : ''
          }`}
        >
          {!showSizes ? (
            <LaunchSaleChooseRing ringMetrics={ringMetrics}>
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
            </LaunchSaleChooseRing>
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

/**
 * Main Storefront Launch Sale Collection Component
 * Uses shared Launch Sale state & timer so card UI matches everywhere identically
 */
export default function LaunchSale({ initialSales = null, initialNowMs = null }) {
  const { launchSales, hasLoaded, loadError, refresh } = useActiveLaunchSales({
    initialSales,
    initialNowMs,
    retry: true,
  });
  const nowMs = useSharedLaunchSaleNow(launchSales.length > 0, initialNowMs);
  const saleProducts = useMemo(
    () =>
      launchSales.filter(
        (item) => !item.endDateTime || new Date(item.endDateTime).getTime() > nowMs
      ),
    [launchSales, nowMs]
  );
  const loading = !hasLoaded && !loadError;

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
                refresh(true);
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
