'use client';

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCart } from '@/context/CartContext';
import MobileQuickBuyDrawer from '@/components/QuickBuy/LazyMobileQuickBuyDrawer';
import { API_BASE_URL } from '@/lib/constants';
import { optimizeImageUrl } from '@/lib/imageUtils';
import { warmProductNavigation } from '@/lib/cardInteractionUtils';
import { prefetchProductRouteShell } from '@/lib/routePrefetch';
import { fetchProductsWithRetry, getCachedProducts } from '@/lib/productsApi';
import { fetchSubcategoriesCached, getCachedSubcategoriesList } from '@/lib/siteContentCache';
import { matchProductCategory, toCategorySlug } from '@/lib/categoryFilterUtils';
import { useStorefront } from '@/context/StorefrontContext';
import {
  useActiveLaunchSales,
  useSharedLaunchSaleNow,
  buildLaunchSaleLookupMap,
  resolveProductLaunchSale,
  buildProductWithLaunchSale,
} from '@/lib/launchSaleUtils';
import ProductBadgeContent from '@/components/Common/ProductBadgeContent';
import {
  LaunchSaleTimerBar,
  LaunchSaleChooseRing,
} from '@/components/Common/LaunchSaleCardControls';
import { getEffectiveProductBadge, resolveCardDisplayBadge } from '@/lib/newTagUtils';
import {
  computeInventorySummary,
  getProductDisplaySizes,
  getSizeInventoryStatus,
  extractProductInventoryFields,
  buildCartItemFromVariantStatus,
} from '@/lib/inventoryUtils';
import './CategoryFits.css';

// Module-level in-memory cache with Admin version sync for instant Frame-0 render
const SUBCATEGORIES_VERSION_KEY = 'veyncore_subcategories_version';
const SUBCATEGORIES_SYNC_CHANNEL = 'veyncore_subcategories_sync';
const SUBCATEGORIES_UPDATED_EVENT = 'veyncore:subcategories-updated';

let cachedFitsCategories = null;
let cachedFitsCategoryData = null;
let cachedFitsVersion = null;

function getStoredVersion() {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(SUBCATEGORIES_VERSION_KEY) || '';
  } catch (_) {
    return '';
  }
}

function isLockedSubcategory(item) {
  const idNorm = String(item?.id || '').trim().toLowerCase();
  const labelNorm = String(item?.label || '')
    .replace(/⚡|⚡️/g, '')
    .trim()
    .toUpperCase();
  return (
    idNorm === 'home' ||
    labelNorm === 'HOME' ||
    idNorm === 'all-drops' ||
    idNorm === 'all-drops-obj' ||
    labelNorm === 'ALL DROPS'
  );
}

function resolveCategoryMatchKey(sub) {
  if (sub?.href && sub.href.includes('category=')) {
    const queryPart = sub.href.split('?')[1] || '';
    const params = new URLSearchParams(queryPart);
    const catParam = params.get('category');
    if (catParam) return catParam.trim().toLowerCase();
  }
  const cleanLabel = String(sub?.label || '')
    .replace(/⚡|⚡️/g, '')
    .trim()
    .toLowerCase();
  return String(sub?.slug || sub?.id || cleanLabel)
    .trim()
    .toLowerCase();
}

function resolveSelectsCollectionPath(sub, matchKey) {
  if (sub?.href && (sub.href.startsWith('/collections/') || sub.href.startsWith('/products/'))) {
    return sub.href;
  }
  return `/collections/all-drops?category=${encodeURIComponent(matchKey)}`;
}

/**
 * Format price to ensure Rs. and amount stay joined by non-breaking space
 */
const formatPrice = (str) => (!str ? '' : str.replace(/Rs\.\s*/g, 'Rs.\u00A0'));

/**
 * Individual Fit Product Card with image slideshow, touch gestures,
 * size selection drawer, and cart drawer integration.
 */
function FitProductCard({
  product = {},
  cardKey,
  isSizeSelectorOpen = false,
  onToggleSizeSelector,
  onCloseSizeSelector,
  launchSaleLookup = null,
  initialNowMs = null,
}) {
  const router = useRouter();
  const { addItem, openCart } = useCart();
  const [isMobileQuickBuyOpen, setIsMobileQuickBuyOpen] = useState(false);
  const [addedStatus, setAddedStatus] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);
  const showSizes = Boolean(isSizeSelectorOpen);

  const hasPotentialLaunchSale = Boolean(
    launchSaleLookup &&
      resolveProductLaunchSale(
        product,
        launchSaleLookup,
        Number.isFinite(initialNowMs) ? initialNowMs : Date.now()
      )
  );
  const nowMs = useSharedLaunchSaleNow(hasPotentialLaunchSale, initialNowMs);
  const activeSale = useMemo(
    () =>
      hasPotentialLaunchSale
        ? resolveProductLaunchSale(product, launchSaleLookup, nowMs)
        : null,
    [hasPotentialLaunchSale, product, launchSaleLookup, nowMs]
  );
  const effectiveProduct = useMemo(
    () => (activeSale ? buildProductWithLaunchSale(product, activeSale) : product),
    [product, activeSale]
  );

  const images = product?.images && product.images.length > 0
    ? product.images
    : ['/images/products/artic-blue-wide.jpg'];
  const mainImage = product.thumbnail || images[0];

  const handleQuickAddClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (typeof window !== 'undefined' && window.innerWidth <= 768) {
      setIsMobileQuickBuyOpen(true);
    } else if (onToggleSizeSelector) {
      onToggleSizeSelector(cardKey);
    }
  };

  const handleSelectSize = (e, size) => {
    e.preventDefault();
    e.stopPropagation();

    const status = getSizeInventoryStatus(effectiveProduct, size);
    if (!status.canPurchase) return;

    const addResult = addItem(
      buildCartItemFromVariantStatus(effectiveProduct, status, size, {
        price: effectiveProduct.price || 1199,
        comparePrice: effectiveProduct.comparePrice || 1699,
        image: mainImage,
        quantity: 1,
      })
    );

    if (addResult && addResult.ok === false) return;

    setAddedStatus(true);
    if (onCloseSizeSelector) onCloseSizeSelector(cardKey);
    openCart();
    setTimeout(() => setAddedStatus(false), 2200);
  };

  const displaySizes = getProductDisplaySizes(product);
  useEffect(() => {
    if (!product?.handle) return undefined;
    return prefetchProductRouteShell(router, product.handle);
  }, [router, product?.handle]);
  const invSummary = computeInventorySummary(product);
  const isAllSoldOut = !invSummary.inStock || invSummary.totalAvailableStock <= 0;
  const displayBadge = resolveCardDisplayBadge(product.badge, isAllSoldOut);

  return (
    <article className="fit-card">
      {/* Product Image Zone (Only View Main Thumbnail) */}
      <div className={`fit-card__gallery ${showSizes ? 'launch-sale-card__quick-open' : ''}`}>
        <Link
          href={`/products/${product.handle}`}
          prefetch={false}
          className="fit-card__link"
          aria-label={product.title}
          onPointerDown={(e) => {
            const previewSrc = e.currentTarget.querySelector('img')?.currentSrc || '';
            warmProductNavigation(router, product.handle, effectiveProduct, mainImage, {
              onIntent: true,
              previewSrc,
            });
          }}
          onMouseEnter={(e) => {
            const previewSrc = e.currentTarget.querySelector('img')?.currentSrc || '';
            warmProductNavigation(router, product.handle, effectiveProduct, mainImage, {
              previewSrc,
            });
          }}
        >
          <div className="fit-card__image-container">
            <img
              src={optimizeImageUrl(mainImage, 500)}
              alt={product.title}
              width={300}
              height={400}
              className={`fit-card__image ${imageLoaded ? 'fit-card__image--loaded' : ''}`}
              loading="lazy"
              decoding="async"
              onLoad={() => setImageLoaded(true)}
              onError={(e) => {
                e.target.onerror = null;
                e.target.src = '/images/products/artic-blue-wide.jpg';
              }}
            />
          </div>
        </Link>

        {/* Product / Launch Sale / Sold Out Badge */}
        {(isAllSoldOut || activeSale || displayBadge) && (
          <span
            className={`fit-card__badge ${
              isAllSoldOut
                ? 'fit-card__badge--sold-out'
                : activeSale
                ? 'launch-sale-card__badge'
                : 'fit-card__badge--sale'
            }`}
          >
            {isAllSoldOut ? (
              'SOLD OUT'
            ) : activeSale ? (
              `${activeSale.discountPercentage}% OFF`
            ) : (
              <ProductBadgeContent badge={displayBadge} />
            )}
          </span>
        )}

        {/* Launch Sale Desktop Countdown Bar */}
        {activeSale?.endDateTime && (
          <LaunchSaleTimerBar
            remainingMs={activeSale.ringMetrics?.remainingMs}
            hidden={showSizes}
          />
        )}

        {/* Quick Add "Choose" Pill Button */}
        <div
          className={`fit-card__quick-add ${showSizes ? 'fit-card__quick-add--open' : ''} ${
            activeSale ? 'launch-card__quick-actions' : ''
          }`.trim()}
        >
          {showSizes ? (
            <div className="fit-card__size-drawer" onClick={(e) => e.stopPropagation()}>
              <div className="fit-card__size-drawer-header">
                <span className="fit-card__size-label">SELECT SIZE:</span>
                <button
                  type="button"
                  className="fit-card__size-close"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (onCloseSizeSelector) onCloseSizeSelector(cardKey);
                  }}
                  aria-label="Close size chooser"
                >
                  ✕
                </button>
              </div>
              <div className="fit-card__size-list">
                {displaySizes.map((size) => {
                  const status = getSizeInventoryStatus(product, size);
                  const isSizeSoldOut = !status.canPurchase;
                  return (
                    <button
                      key={size}
                      type="button"
                      disabled={isSizeSoldOut}
                      aria-disabled={isSizeSoldOut}
                      tabIndex={isSizeSoldOut ? -1 : 0}
                      className={`fit-card__size-button ${
                        isSizeSoldOut ? 'fit-card__size-button--sold-out' : ''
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
          ) : (
            <LaunchSaleChooseRing ringMetrics={activeSale?.ringMetrics}>
              <button
                type="button"
                className={`fit-card__choose-button ${
                  addedStatus ? 'fit-card__choose-button--added' : ''
                }`}
                onClick={handleQuickAddClick}
                aria-label={`Choose options for ${product.title}`}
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
                      className="fit-card__choose-icon"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>Added</span>
                  </>
                ) : (
                  <>
                    <svg
                      className="fit-card__choose-icon"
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
          )}
        </div>
      </div>

      {/* Product Details (Title & Price) */}
      <div className="fit-card__details">
        <Link
          href={`/products/${product.handle}`}
          prefetch={false}
          className="fit-card__title-link"
          onPointerDown={(e) => {
            const previewSrc = e.currentTarget.closest('article')?.querySelector('img')?.currentSrc || '';
            warmProductNavigation(router, product.handle, effectiveProduct, mainImage, {
              onIntent: true,
              previewSrc,
            });
          }}
          onMouseEnter={(e) => {
            const previewSrc = e.currentTarget.closest('article')?.querySelector('img')?.currentSrc || '';
            warmProductNavigation(router, product.handle, effectiveProduct, mainImage, {
              previewSrc,
            });
          }}
        >
          <h3 className="fit-card__title">{product.title}</h3>
        </Link>
        <div className="fit-card__pricing">
          <span className="fit-card__sale-price">{formatPrice(effectiveProduct.salePrice)}</span>
          {effectiveProduct.regularPrice && (
            <span className="fit-card__regular-price">{formatPrice(effectiveProduct.regularPrice)}</span>
          )}
        </div>
      </div>

      {/* Mobile Quick Buy Bottom Sheet Modal */}
      <MobileQuickBuyDrawer
        isOpen={isMobileQuickBuyOpen}
        onClose={() => setIsMobileQuickBuyOpen(false)}
        product={effectiveProduct}
      />
    </article>
  );
}

/**
 * End-of-row "View" card that sits directly after the 6th card in the swipe row
 */
function ViewAllEndCard({ fitLabel, collectionPath, image }) {
  return (
    <article className="fit-card fit-card--view-all">
      <Link href={collectionPath} className="fit-card__view-all-link" aria-label={`View all ${fitLabel}`}>
        <div className={`fit-card__view-all-box ${image ? 'fit-card__view-all-box--has-image' : ''}`}>
          {image && (
            <img
              src={optimizeImageUrl(image, 500)}
              alt={`View all ${fitLabel}`}
              className="fit-card__view-all-image"
              width={300}
              height={400}
              loading="lazy"
              decoding="async"
            />
          )}
          <div className="fit-card__view-all-content">
            <span className="fit-card__view-all-text">View all</span>
          </div>
        </div>
      </Link>
    </article>
  );
}

/**
 * Swipeable Fit Row Component containing:
 * 1. Row Header (Fit Title + View all link)
 * 2. Swipeable track with 6 cards + 1 "View all" end card
 * 3. Centered bottom "View all" action button
 */
function FitSwipeRow({
  products = [],
  fitId,
  fitLabel,
  collectionPath,
  viewAllImage,
  isLoading = false,
  activeSizeCardKey,
  onToggleSizeSelector,
  onCloseSizeSelector,
  launchSaleLookup = null,
  initialNowMs = null,
}) {
  const isRowLoading = isLoading || !products || products.length === 0;
  const safeProducts = Array.isArray(products) ? products : [];

  const trackRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);
  const isDraggingRef = useRef(false);
  const dragStartXRef = useRef(0);
  const scrollLeftStartRef = useRef(0);

  const checkScroll = useCallback(() => {
    if (!trackRef.current || (typeof window !== 'undefined' && window.innerWidth <= 1024)) return;
    const { scrollLeft, scrollWidth, clientWidth } = trackRef.current;
    const nextLeft = scrollLeft > 10;
    const nextRight = scrollLeft < scrollWidth - clientWidth - 10;
    setCanScrollLeft((prev) => (prev === nextLeft ? prev : nextLeft));
    setCanScrollRight((prev) => (prev === nextRight ? prev : nextRight));
  }, []);

  const productCount = safeProducts.length;

  useEffect(() => {
    let rafId = 0;
    const scheduleCheck = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        checkScroll();
      });
    };

    scheduleCheck();
    const track = trackRef.current;
    if (track) {
      track.addEventListener('scroll', scheduleCheck, { passive: true });
      window.addEventListener('resize', scheduleCheck);
    }
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (track) {
        track.removeEventListener('scroll', scheduleCheck);
      }
      window.removeEventListener('resize', scheduleCheck);
    };
  }, [checkScroll, productCount]);

  // Hook rules strictly respected: Early return ONLY AFTER ALL HOOKS
  if (!isLoading && safeProducts.length === 0) {
    return null;
  }

  const scrollByAmount = (direction) => {
    if (!trackRef.current) return;
    const containerWidth = trackRef.current.clientWidth;
    const scrollAmount = direction === 'left' ? -containerWidth * 0.75 : containerWidth * 0.75;
    trackRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
  };

  // Mouse drag support for desktop
  const handleMouseDown = (e) => {
    if (!trackRef.current) return;
    isDraggingRef.current = true;
    dragStartXRef.current = e.pageX - trackRef.current.offsetLeft;
    scrollLeftStartRef.current = trackRef.current.scrollLeft;
  };

  const handleMouseMove = (e) => {
    if (!isDraggingRef.current || !trackRef.current) return;
    e.preventDefault();
    const x = e.pageX - trackRef.current.offsetLeft;
    const walk = (x - dragStartXRef.current) * 1.5;
    trackRef.current.scrollLeft = scrollLeftStartRef.current - walk;
  };

  const handleMouseUp = () => {
    isDraggingRef.current = false;
  };

  return (
    <section className="category-fits__row" id={`fit-${fitId}`}>
      {/* Anchor alias for direct subcategory jumping */}
      <span id={fitId} style={{ position: 'relative', top: '-90px', display: 'block', height: 0, visibility: 'hidden' }} />
      {/* Row Header with Fit Name and Link */}
      <header className="category-fits__row-header">
        <h2 className="category-fits__row-heading">{fitLabel}</h2>
        {safeProducts.length > 0 && (
          <Link href={collectionPath} className="category-fits__row-header-link" aria-label={`View all ${fitLabel}`}>
            <span>View all</span>
          </Link>
        )}
      </header>

      {/* Swipeable Track Container */}
      <div className="category-fits__slider-container">
        {/* Left Floating Nav Button */}
        <button
          type="button"
          className={`category-fits__nav-button category-fits__nav-button--prev ${
            !canScrollLeft ? 'category-fits__nav-button--disabled' : ''
          }`}
          onClick={() => scrollByAmount('left')}
          aria-label={`Scroll ${fitLabel} left`}
          disabled={!canScrollLeft}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>

        {/* Horizontal Swipeable Track: Up to 8 Cards + "View all" card only after 8 cards */}
        <div
          ref={trackRef}
          className="category-fits__slider-track"
          onMouseDown={isRowLoading ? undefined : handleMouseDown}
          onMouseMove={isRowLoading ? undefined : handleMouseMove}
          onMouseUp={isRowLoading ? undefined : handleMouseUp}
          onMouseLeave={isRowLoading ? undefined : handleMouseUp}
        >
          {isRowLoading ? (
            [1, 2, 3, 4].map((n) => (
              <div key={n} className="category-fits__slider-item">
                <article className="fit-card fit-card--skeleton">
                  <div className="fit-card__gallery" />
                  <div className="fit-card__details">
                    <div className="fit-card__skeleton-title" />
                    <div className="fit-card__skeleton-price" />
                  </div>
                </article>
              </div>
            ))
          ) : (
            <>
              {/* Latest added up to 8 product cards */}
              {safeProducts.slice(0, 8).map((product) => {
                const cardKey = `fit-${fitId}:${product._id || product.id || product.handle}`;
                return (
                  <div key={product.id} className="category-fits__slider-item">
                    <FitProductCard
                      product={product}
                      cardKey={cardKey}
                      isSizeSelectorOpen={activeSizeCardKey === cardKey}
                      onToggleSizeSelector={onToggleSizeSelector}
                      onCloseSizeSelector={onCloseSizeSelector}
                      launchSaleLookup={launchSaleLookup}
                      initialNowMs={initialNowMs}
                    />
                  </div>
                );
              })}

              {/* "View all" End Card appears at the end of the swipe row */}
              {safeProducts.length > 0 && (
                <div className="category-fits__slider-item category-fits__slider-item--view-all">
                  <ViewAllEndCard fitLabel={fitLabel} collectionPath={collectionPath} image={viewAllImage} />
                </div>
              )}
            </>
          )}
        </div>

        {/* Right Floating Nav Button */}
        <button
          type="button"
          className={`category-fits__nav-button category-fits__nav-button--next ${
            !canScrollRight ? 'category-fits__nav-button--disabled' : ''
          }`}
          onClick={() => scrollByAmount('right')}
          aria-label={`Scroll ${fitLabel} right`}
          disabled={!canScrollRight}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
      </div>
    </section>
  );
}

function buildCategoryFitsState(subList, prodItems) {
  if (!Array.isArray(subList)) {
    return { categories: [], categoryData: {} };
  }

  // Single source of truth: active VEYN-SELECTS categories (excluding HOME / ALL DROPS) in ascending sortOrder
  const orderedSubs = subList
    .filter(
      (s) =>
        s &&
        (s.mainCategory || 'VEYN-SELECTS') === 'VEYN-SELECTS' &&
        s.active !== false &&
        !isLockedSubcategory(s)
    )
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      const ordA =
        a.item.sortOrder !== undefined && a.item.sortOrder !== null && a.item.sortOrder !== ''
          ? Number(a.item.sortOrder)
          : Number.MAX_SAFE_INTEGER;
      const ordB =
        b.item.sortOrder !== undefined && b.item.sortOrder !== null && b.item.sortOrder !== ''
          ? Number(b.item.sortOrder)
          : Number.MAX_SAFE_INTEGER;
      if (Number.isFinite(ordA) && Number.isFinite(ordB) && ordA !== ordB) return ordA - ordB;
      return a.idx - b.idx;
    })
    .map(({ item }) => {
      const matchKey = resolveCategoryMatchKey(item);
      return {
        id: matchKey,
        label: String(item.label || matchKey).replace(/⚡|⚡️/g, '').trim(),
        collectionPath: resolveSelectsCollectionPath(item, matchKey),
      };
    });

  // Deduplicate category keys while preserving Admin sortOrder
  const activeCats = [];
  const seenKeys = new Set();
  orderedSubs.forEach((cat) => {
    const slugKey = toCategorySlug(cat.id) || cat.id;
    if (slugKey && !seenKeys.has(slugKey)) {
      seenKeys.add(slugKey);
      activeCats.push(cat);
    }
  });

  const grouped = {};
  if (Array.isArray(prodItems) && prodItems.length > 0) {
    const sortedProds = [...prodItems]
      .filter((p) => (p.category || 'VEYN-SELECTS') !== 'VEYN-OBJECTS')
      .sort((a, b) => {
        const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return dateB - dateA;
      });

    activeCats.forEach((cat) => {
      const matchedList = [];
      const seenProdIds = new Set();
      sortedProds.forEach((p) => {
        const pId = String(p._id || p.id || p.handle || '');
        if (!pId || seenProdIds.has(pId)) return;
        const labelSlug = toCategorySlug(cat.label);
        const isMatch =
          matchProductCategory(p, cat.id) ||
          (labelSlug &&
            [p.subCategory, p.fit, p.swipeCategory]
              .filter(Boolean)
              .some((val) => toCategorySlug(val) === labelSlug));
        if (isMatch) {
          seenProdIds.add(pId);
          matchedList.push({
            id: p._id || p.id,
            title: p.title,
            handle: p.handle,
            category: p.category || 'VEYN-SELECTS',
            subCategory: p.subCategory || cat.label || '',
            fit: p.fit || cat.id,
            swipeCategory: p.swipeCategory || '',
            isObject: Boolean(p.isObject),
            salePrice: p.salePrice || (p.price ? `Rs. ${p.price.toLocaleString('en-IN')}.00` : ''),
            regularPrice: p.regularPrice || (p.comparePrice ? `Rs. ${p.comparePrice.toLocaleString('en-IN')}.00` : ''),
            price: p.price,
            comparePrice: p.comparePrice,
            badge: getEffectiveProductBadge(p),
            publishedAt: p.publishedAt || null,
            createdAt: p.createdAt || null,
            images: p.images && p.images.length > 0 ? p.images : ['/images/products/artic-blue-wide.jpg'],
            thumbnail: p.thumbnail || (p.images && p.images[0]) || '/images/products/artic-blue-wide.jpg',
            availableSizes:
              p.availableSizes && p.availableSizes.length > 0
                ? p.availableSizes
                : ['28', '30', '32', '34', '36'],
            ...extractProductInventoryFields(p),
          });
        }
      });
      if (matchedList.length > 0) {
        grouped[cat.id] = matchedList;
      }
    });
  }

  return { categories: activeCats, categoryData: grouped };
}

/**
 * Main Category Fits Showcase Component
 * Reads active VEYN-SELECTS categories in ascending Admin sortOrder
 * and displays each eligible category's horizontal swipe row (up to 8 items + View all).
 */
export default function CategoryFits({
  activeSizeCardKey,
  onSizeCardChange,
  initialProducts = null,
  initialLaunchSales = null,
  initialNowMs = null,
  initialSubcategories = null,
  canFetch = true,
} = {}) {
  const sectionRef = useRef(null);
  const [inView, setInView] = useState(false);
  const [localActiveSizeCardKey, setLocalActiveSizeCardKey] = useState(null);
  const isControlled = activeSizeCardKey !== undefined && typeof onSizeCardChange === 'function';
  const resolvedActiveKey = isControlled ? activeSizeCardKey : localActiveSizeCardKey;
  const setResolvedActiveKey = isControlled ? onSizeCardChange : setLocalActiveSizeCardKey;

  const handleToggleSizeSelector = (targetKey) => {
    setResolvedActiveKey((prev) => (prev === targetKey ? null : targetKey));
  };

  const handleCloseSizeSelector = (targetKey) => {
    setResolvedActiveKey((prev) => (prev === targetKey ? null : prev));
  };
  const { initialSubcategories: contextSubcategories } = useStorefront() || {};
  const initialVersion = getStoredVersion();
  const hasFreshCache =
    Boolean(cachedFitsCategories && cachedFitsCategories.length > 0) &&
    (!initialVersion || initialVersion === (cachedFitsVersion || ''));

  const ssrInitialState = useMemo(() => {
    if (hasFreshCache) return null;
    const subSource =
      Array.isArray(initialSubcategories) && initialSubcategories.length > 0
        ? initialSubcategories
        : Array.isArray(contextSubcategories) && contextSubcategories.length > 0
        ? contextSubcategories
        : typeof window !== 'undefined'
        ? getCachedSubcategoriesList(initialVersion)
        : null;
    if (!Array.isArray(subSource) || subSource.length === 0) return null;
    if (!Array.isArray(initialProducts) || initialProducts.length === 0) return null;
    const built = buildCategoryFitsState(subSource, initialProducts);
    return built.categories.length > 0 ? built : null;
  }, [hasFreshCache, initialSubcategories, contextSubcategories, initialVersion, initialProducts]);

  const [categories, setCategories] = useState(() =>
    hasFreshCache
      ? cachedFitsCategories
      : ssrInitialState
      ? ssrInitialState.categories
      : []
  );
  const [categoryData, setCategoryData] = useState(() =>
    hasFreshCache
      ? cachedFitsCategoryData || {}
      : ssrInitialState
      ? ssrInitialState.categoryData
      : {}
  );
  const [isLoading, setIsLoading] = useState(() => !hasFreshCache && !ssrInitialState);

  useEffect(() => {
    if (canFetch || inView) return undefined;
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '500px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [canFetch, inView]);

  const shouldFetch = canFetch || inView;

  const { launchSales } = useActiveLaunchSales({
    initialSales: initialLaunchSales,
    initialNowMs,
    enabled: shouldFetch || Boolean(initialLaunchSales),
  });
  const launchSaleLookup = useMemo(
    () => buildLaunchSaleLookupMap(launchSales),
    [launchSales]
  );

  // Fetch Admin subcategories & products once Hero/Viewport allows, keeping in sync with Admin Category updates
  useEffect(() => {
    if (!shouldFetch) return undefined;
    let isMounted = true;
    const controller = new AbortController();

    const applyCategoriesAndProducts = (subList, prodItems) => {
      if (!isMounted || !Array.isArray(subList)) return;

      const { categories: activeCats, categoryData: grouped } = buildCategoryFitsState(
        subList,
        prodItems
      );

      setCategoryData(grouped);
      cachedFitsCategoryData = grouped;
      setCategories(activeCats);
      cachedFitsCategories = activeCats;
      cachedFitsVersion = getStoredVersion();
    };

    let latestProducts = null;

    const loadDynamicData = async (forceRefresh = false) => {
      try {
        const storeVersion = getStoredVersion();
        const subcatsPromise = fetchSubcategoriesCached({
          versionKey: storeVersion,
          forceRefresh,
          signal: controller.signal,
        })
          .then((list) => ({ success: true, data: list }))
          .catch(() => null);

        const productsPromise = latestProducts && !forceRefresh
          ? Promise.resolve(latestProducts)
          : Array.isArray(initialProducts) && initialProducts.length > 0 && !forceRefresh
          ? Promise.resolve(initialProducts)
          : fetchProductsWithRetry(
              `${API_BASE_URL}/api/products?category=VEYN-SELECTS&limit=100&view=cards`,
              {
                forceRefresh,
                signal: controller.signal,
                fallbackUrl: `https://api.veyncore.in/api/products?category=VEYN-SELECTS&limit=100&view=cards`,
              }
            ).catch(() => []);

        const [subJson, prodItems] = await Promise.all([subcatsPromise, productsPromise]);
        if (Array.isArray(prodItems) && prodItems.length > 0) {
          latestProducts = prodItems;
        }
        if (subJson && subJson.success && Array.isArray(subJson.data)) {
          applyCategoriesAndProducts(subJson.data, latestProducts || prodItems || []);
        }
      } catch (err) {
        // Silently catch abort
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    loadDynamicData(false);

    const handleSyncUpdate = (eventData = null) => {
      if (Array.isArray(eventData) && Array.isArray(latestProducts)) {
        applyCategoriesAndProducts(eventData, latestProducts);
      }
      loadDynamicData(true);
    };

    const handleCustomEvent = (ev) => handleSyncUpdate(ev?.detail?.data);
    const handleStorageEvent = (ev) => {
      if (ev.key === SUBCATEGORIES_VERSION_KEY) {
        cachedFitsVersion = null;
        loadDynamicData(true);
      }
    };
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'hidden') return;
      const storeVer = getStoredVersion();
      if (storeVer && storeVer !== (cachedFitsVersion || '')) {
        loadDynamicData(true);
      }
    };
    const handlePageShow = (ev) => {
      if (ev.persisted || getStoredVersion() !== (cachedFitsVersion || '')) {
        loadDynamicData(true);
      }
    };

    window.addEventListener(SUBCATEGORIES_UPDATED_EVENT, handleCustomEvent);
    window.addEventListener('storage', handleStorageEvent);
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('pageshow', handlePageShow);

    let channel = null;
    if (typeof window.BroadcastChannel === 'function') {
      try {
        channel = new window.BroadcastChannel(SUBCATEGORIES_SYNC_CHANNEL);
        channel.onmessage = (msg) => handleSyncUpdate(msg?.data?.data);
      } catch (_) {}
    }

    return () => {
      isMounted = false;
      controller.abort();
      window.removeEventListener(SUBCATEGORIES_UPDATED_EVENT, handleCustomEvent);
      window.removeEventListener('storage', handleStorageEvent);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('pageshow', handlePageShow);
      if (channel) {
        try {
          channel.close();
        } catch (_) {}
      }
    };
  }, [shouldFetch]);

  if (!isLoading && categories.length === 0) {
    return null;
  }

  return (
    <div className="category-fits" id="category-fits-showcase" ref={sectionRef}>
      {/* Anchor aliases for subcategory sections */}
      <span id="denims" style={{ position: 'relative', top: '-90px', display: 'block', height: 0, visibility: 'hidden' }} />
      <span id="cargo" style={{ position: 'relative', top: '-90px', display: 'block', height: 0, visibility: 'hidden' }} />
      <span id="tops" style={{ position: 'relative', top: '-90px', display: 'block', height: 0, visibility: 'hidden' }} />
      <span id="accessories" style={{ position: 'relative', top: '-90px', display: 'block', height: 0, visibility: 'hidden' }} />
      <div className="category-fits__container">
        {isLoading && categories.length === 0 ? (
          [1, 2].map((n) => (
            <FitSwipeRow
              key={`skel-row-${n}`}
              products={[]}
              fitId={`skel-${n}`}
              fitLabel=""
              collectionPath="#"
              isLoading={true}
            />
          ))
        ) : (
          categories.map((cat) => {
            const products = categoryData[cat.id] || [];
            if (!isLoading && products.length === 0) return null;
            return (
              <FitSwipeRow
                key={cat.id}
                products={products}
                fitId={cat.id}
                fitLabel={cat.label}
                collectionPath={cat.collectionPath}
                viewAllImage={null}
                isLoading={isLoading}
                activeSizeCardKey={resolvedActiveKey}
                onToggleSizeSelector={handleToggleSizeSelector}
                onCloseSizeSelector={handleCloseSizeSelector}
                launchSaleLookup={launchSaleLookup}
                initialNowMs={initialNowMs}
              />
            );
          })
        )}
      </div>
    </div>
  );
}
