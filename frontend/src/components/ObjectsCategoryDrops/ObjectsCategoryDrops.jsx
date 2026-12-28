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
import { fetchProductsWithRetry } from '@/lib/productsApi';
import { fetchSubcategoriesCached, getCachedSubcategoriesList } from '@/lib/siteContentCache';
import { matchProductCategory, toCategorySlug } from '@/lib/categoryFilterUtils';
import { useStorefront } from '@/context/StorefrontContext';
import ProductBadgeContent from '@/components/Common/ProductBadgeContent';
import { getEffectiveProductBadge, resolveCardDisplayBadge } from '@/lib/newTagUtils';
import {
  computeInventorySummary,
  getProductDisplaySizes,
  getSizeInventoryStatus,
  extractProductInventoryFields,
  buildCartItemFromVariantStatus,
} from '@/lib/inventoryUtils';
import {
  useActiveLaunchSales,
  useSharedLaunchSaleNow,
  buildLaunchSaleLookupMap,
  resolveProductLaunchSale,
  buildProductWithLaunchSale,
} from '@/lib/launchSaleUtils';
import {
  LaunchSaleTimerBar,
  LaunchSaleChooseRing,
} from '@/components/Common/LaunchSaleCardControls';
import './ObjectsCategoryDrops.css';

const SUBCATEGORIES_VERSION_KEY = 'veyncore_subcategories_version';
const SUBCATEGORIES_SYNC_CHANNEL = 'veyncore_subcategories_sync';
const SUBCATEGORIES_UPDATED_EVENT = 'veyncore:subcategories-updated';

let cachedObjectsCategories = null;
let cachedObjectsCategoryData = null;
let cachedObjectsVersion = null;

function getStoredObjectsVersion() {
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

function resolveObjectsCollectionPath(sub, matchKey) {
  if (sub?.href && (sub.href.startsWith('/collections/') || sub.href.startsWith('/products/'))) {
    return sub.href;
  }
  return `/collections/objects-drops?category=${encodeURIComponent(matchKey)}`;
}

/**
 * Format price to ensure Rs. and amount stay joined by non-breaking space
 */
const formatPrice = (str) => (!str ? '' : str.replace(/Rs\.\s*/g, 'Rs.\u00A0'));

/**
 * Individual Object Product Card with image, quick size selector,
 * circular mobile trigger, and cart drawer integration.
 */
function ObjectProductCard({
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
  const activeSale = hasPotentialLaunchSale
    ? resolveProductLaunchSale(product, launchSaleLookup, nowMs)
    : null;
  const effectiveProduct = activeSale ? buildProductWithLaunchSale(product, activeSale) : product;

  const images = product?.images && product.images.length > 0
    ? product.images
    : ['/images/hero/hero-card-3.jpg'];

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
        isObject: true,
        category: effectiveProduct.category || 'VEYN-OBJECTS',
        image: images[0],
        quantity: 1,
      })
    );

    if (addResult && addResult.ok === false) return;

    setAddedStatus(true);
    if (onCloseSizeSelector) onCloseSizeSelector(cardKey);
    openCart();
    setTimeout(() => setAddedStatus(false), 2000);
  };

  const displaySizes = getProductDisplaySizes(product);
  useEffect(() => {
    const targetHandle = product?.handle || product?.id;
    if (!targetHandle) return undefined;
    return prefetchProductRouteShell(router, targetHandle);
  }, [router, product?.handle, product?.id]);
  const invSummary = computeInventorySummary(product);
  const isAllSoldOut = !invSummary.inStock || invSummary.totalAvailableStock <= 0;
  const displayBadge = resolveCardDisplayBadge(product.badge, isAllSoldOut);

  return (
    <article className="obj-drop-card">
      <div className="obj-drop-card__gallery">
        <Link
          href={`/products/${product.handle || product.id}`}
          prefetch={false}
          className="obj-drop-card__link"
          onPointerDown={(e) => {
            const previewSrc = e.currentTarget.querySelector('img')?.currentSrc || '';
            warmProductNavigation(router, effectiveProduct.handle || effectiveProduct.id, effectiveProduct, images[0], {
              onIntent: true,
              previewSrc,
            });
          }}
          onMouseEnter={(e) => {
            const previewSrc = e.currentTarget.querySelector('img')?.currentSrc || '';
            warmProductNavigation(router, effectiveProduct.handle || effectiveProduct.id, effectiveProduct, images[0], {
              previewSrc,
            });
          }}
        >
          <div className="obj-drop-card__image-container">
            <img
              src={optimizeImageUrl(images[0], 500)}
              alt={product.title}
              width={300}
              height={400}
              className="obj-drop-card__image"
              loading="lazy"
              decoding="async"
            />
          </div>
        </Link>

        {isAllSoldOut ? (
          <span className="obj-drop-card__badge obj-drop-card__badge--sold-out">
            <ProductBadgeContent badge="SOLD OUT" />
          </span>
        ) : activeSale ? (
          <span className="obj-drop-card__badge launch-sale-card__badge">
            <ProductBadgeContent badge={`${activeSale.discountPercentage}% OFF`} />
          </span>
        ) : (
          displayBadge && (
            <span className="obj-drop-card__badge">
              <ProductBadgeContent badge={displayBadge} />
            </span>
          )
        )}

        {/* Launch Sale Desktop Countdown Timer Strip (hidden on mobile <= 768px) */}
        <LaunchSaleTimerBar remainingMs={activeSale?.ringMetrics?.remainingMs} hidden={showSizes} />

        {/* Quick Add Pill on Laptop, Circular Trigger on Mobile */}
        <div
          className={`obj-drop-card__quick-add ${showSizes ? 'obj-drop-card__quick-add--open' : ''} ${
            activeSale ? 'launch-card__quick-actions' : ''
          }`.trim()}
        >
          {showSizes ? (
            <div className="obj-drop-card__size-drawer" onClick={(e) => e.stopPropagation()}>
              <div className="obj-drop-card__size-drawer-header">
                <span className="obj-drop-card__size-label">SELECT OPTION:</span>
                <button
                  type="button"
                  className="obj-drop-card__size-close"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (onCloseSizeSelector) onCloseSizeSelector(cardKey);
                  }}
                  aria-label="Close option chooser"
                >
                  ✕
                </button>
              </div>
              <div className="obj-drop-card__size-list">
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
                      className={`obj-drop-card__size-button ${
                        isSizeSoldOut ? 'obj-drop-card__size-button--sold-out' : ''
                      }`}
                      onClick={(e) => handleSelectSize(e, size)}
                      title={
                        isSizeSoldOut
                          ? `${size} — Sold Out`
                          : `Select ${size} (${status.availableStock} left)`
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
                className={`obj-drop-card__choose-button ${addedStatus ? 'obj-drop-card__choose-button--added' : ''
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
                      className="obj-drop-card__choose-icon"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>Added</span>
                  </>
                ) : (
                  <>
                    <svg
                      className="obj-drop-card__choose-icon"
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
      <div className="obj-drop-card__details">
        <Link
          href={`/products/${product.handle || product.id}`}
          prefetch={false}
          className="obj-drop-card__title-link"
          onPointerDown={(e) => {
            const previewSrc = e.currentTarget.closest('article')?.querySelector('img')?.currentSrc || '';
            warmProductNavigation(router, effectiveProduct.handle || effectiveProduct.id, effectiveProduct, images[0], {
              onIntent: true,
              previewSrc,
            });
          }}
          onMouseEnter={(e) => {
            const previewSrc = e.currentTarget.closest('article')?.querySelector('img')?.currentSrc || '';
            warmProductNavigation(router, effectiveProduct.handle || effectiveProduct.id, effectiveProduct, images[0], {
              previewSrc,
            });
          }}
        >
          <h3 className="obj-drop-card__title">{product.title}</h3>
        </Link>
        <div className="obj-drop-card__pricing">
          <span className="obj-drop-card__sale-price">{formatPrice(effectiveProduct.salePrice)}</span>
          {effectiveProduct.regularPrice && (
            <span className="obj-drop-card__regular-price">{formatPrice(effectiveProduct.regularPrice)}</span>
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
function ViewAllEndCard({ categoryLabel, collectionPath, image }) {
  return (
    <article className="obj-drop-card obj-drop-card--view-all">
      <Link href={collectionPath} prefetch={false} className="obj-drop-card__view-all-link" aria-label={`View all ${categoryLabel}`}>
        <div className={`obj-drop-card__view-all-box ${image ? 'obj-drop-card__view-all-box--has-image' : ''}`}>
          {image && (
            <img
              src={optimizeImageUrl(image, 500)}
              alt={`View all ${categoryLabel}`}
              className="obj-drop-card__view-all-image"
              width={300}
              height={400}
              loading="lazy"
              decoding="async"
            />
          )}
          <div className="obj-drop-card__view-all-content">
            <span className="obj-drop-card__view-all-text">View all</span>
          </div>
        </div>
      </Link>
    </article>
  );
}

/**
 * Swipeable Category Row Component:
 * 1. Row Header (Category Name + View link)
 * 2. Swipeable track with 6 cards + 1 "View" end card
 * 3. Left/Right floating navigation buttons
 */
function CategorySwipeRow({
  categoryId,
  categoryLabel,
  anchorId,
  products = [],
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
    if (!trackRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = trackRef.current;
    setCanScrollLeft(scrollLeft > 10);
    setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 10);
  }, []);

  useEffect(() => {
    checkScroll();
    const track = trackRef.current;
    if (track) {
      track.addEventListener('scroll', checkScroll, { passive: true });
      window.addEventListener('resize', checkScroll);
    }
    return () => {
      if (track) {
        track.removeEventListener('scroll', checkScroll);
      }
      window.removeEventListener('resize', checkScroll);
    };
  }, [checkScroll, safeProducts]);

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
    <section className="objects-cat-drops__row" id={anchorId || categoryId}>
      {/* Anchor aliases for subcategory jumping with top navbar clearance */}
      <span id={categoryId} style={{ position: 'relative', top: '-70px' }} />
      {anchorId && anchorId !== categoryId && (
        <span id={anchorId} style={{ position: 'relative', top: '-70px' }} />
      )}
      {(categoryId === 'caps' || categoryId === 'headwear') && (
        <>
          <span id="caps" style={{ position: 'relative', top: '-70px' }} />
          <span id="headwear" style={{ position: 'relative', top: '-70px' }} />
        </>
      )}
      {(categoryId === 'chains' || categoryId === 'hardware') && (
        <>
          <span id="chains" style={{ position: 'relative', top: '-70px' }} />
          <span id="hardware" style={{ position: 'relative', top: '-70px' }} />
        </>
      )}
      {/* Row Header with Category Name and Link */}
      <header className="objects-cat-drops__row-header">
        <h2 className="objects-cat-drops__row-heading">{categoryLabel}</h2>
        {safeProducts.length > 0 && (
          <Link href={collectionPath} prefetch={false} className="objects-cat-drops__row-header-link" aria-label={`View all ${categoryLabel}`}>
            <span>View all</span>
          </Link>
        )}
      </header>

      {/* Swipeable Track Container */}
      <div className="objects-cat-drops__slider-container">
        {/* Left Floating Nav Button */}
        <button
          type="button"
          className={`objects-cat-drops__nav-button objects-cat-drops__nav-button--prev ${!canScrollLeft ? 'objects-cat-drops__nav-button--disabled' : ''
            }`}
          onClick={() => scrollByAmount('left')}
          aria-label={`Scroll ${categoryLabel} left`}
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

        {/* Horizontal Swipeable Track: Up to 8 Cards + "View" end card only after 8 cards */}
        <div
          ref={trackRef}
          className="objects-cat-drops__slider-track"
          onMouseDown={isRowLoading ? undefined : handleMouseDown}
          onMouseMove={isRowLoading ? undefined : handleMouseMove}
          onMouseUp={isRowLoading ? undefined : handleMouseUp}
          onMouseLeave={isRowLoading ? undefined : handleMouseUp}
        >
          {isRowLoading ? (
            [1, 2, 3, 4].map((n) => (
              <div key={n} className="objects-cat-drops__slider-item">
                <article className="obj-drop-card obj-drop-card--skeleton">
                  <div className="obj-drop-card__gallery" />
                  <div className="obj-drop-card__details">
                    <div className="obj-drop-card__skeleton-title" />
                    <div className="obj-drop-card__skeleton-price" />
                  </div>
                </article>
              </div>
            ))
          ) : (
            <>
              {safeProducts.slice(0, 8).map((product) => {
                const cardKey = `objects-drop-${categoryId}:${product._id || product.id || product.handle}`;
                return (
                  <div key={product.id} className="objects-cat-drops__slider-item">
                    <ObjectProductCard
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

              {/* "View" End Card at the end of the swipe track */}
              {safeProducts.length > 0 && (
                <div className="objects-cat-drops__slider-item objects-cat-drops__slider-item--view-all">
                  <ViewAllEndCard categoryLabel={categoryLabel} collectionPath={collectionPath} image={viewAllImage} />
                </div>
              )}
            </>
          )}
        </div>

        {/* Right Floating Nav Button */}
        <button
          type="button"
          className={`objects-cat-drops__nav-button objects-cat-drops__nav-button--next ${!canScrollRight ? 'objects-cat-drops__nav-button--disabled' : ''
            }`}
          onClick={() => scrollByAmount('right')}
          aria-label={`Scroll ${categoryLabel} right`}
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

/**
 * Main Category Based Drops with Swipe Showcase for VEYN-OBJECTS
 * Reads active VEYN-OBJECTS categories in ascending Admin sortOrder
 * and displays each eligible category's horizontal swipe row (up to 8 items + View all).
 */
function buildObjectsCategoriesState(subList, prodItems) {
  if (!Array.isArray(subList)) {
    return { categories: [], categoryData: {} };
  }

  // Single source of truth: active VEYN-OBJECTS categories (excluding HOME / ALL DROPS) in ascending sortOrder
  const orderedSubs = subList
    .filter(
      (s) =>
        s &&
        s.mainCategory === 'VEYN-OBJECTS' &&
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
        anchorId: matchKey,
        label: String(item.label || matchKey).replace(/⚡|⚡️/g, '').trim(),
        collectionPath: resolveObjectsCollectionPath(item, matchKey),
      };
    });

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
      .filter((p) => (p.category || 'VEYN-SELECTS') === 'VEYN-OBJECTS')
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
        const objectAwareProduct = { ...p, isObject: true, category: 'VEYN-OBJECTS' };
        const isMatch =
          matchProductCategory(objectAwareProduct, cat.id) ||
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
            category: 'VEYN-OBJECTS',
            subCategory: p.subCategory || cat.label,
            fit: p.fit || cat.id,
            swipeCategory: p.swipeCategory || cat.id,
            isObject: true,
            salePrice: p.salePrice || (p.price ? `Rs. ${p.price.toLocaleString('en-IN')}.00` : ''),
            regularPrice: p.regularPrice || (p.comparePrice ? `Rs. ${p.comparePrice.toLocaleString('en-IN')}.00` : ''),
            price: p.price,
            comparePrice: p.comparePrice,
            badge: getEffectiveProductBadge(p),
            publishedAt: p.publishedAt || null,
            createdAt: p.createdAt || null,
            images: p.images && p.images.length > 0 ? p.images : ['/images/hero/hero-card-3.jpg'],
            thumbnail: p.thumbnail || (p.images && p.images[0]) || '/images/hero/hero-card-3.jpg',
            availableSizes:
              p.availableSizes && p.availableSizes.length > 0 ? p.availableSizes : ['ONE SIZE'],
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

export default function ObjectsCategoryDrops({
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
  const { launchSales } = useActiveLaunchSales({
    initialSales: initialLaunchSales,
    initialNowMs,
    enabled: canFetch || inView || Boolean(initialProducts) || Boolean(initialLaunchSales),
  });
  const launchSaleLookup = React.useMemo(
    () => buildLaunchSaleLookupMap(launchSales),
    [launchSales]
  );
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
  const initialVersion = getStoredObjectsVersion();
  const hasFreshCache =
    Boolean(cachedObjectsCategories && cachedObjectsCategories.length > 0) &&
    (!initialVersion || initialVersion === (cachedObjectsVersion || ''));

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
    const built = buildObjectsCategoriesState(subSource, initialProducts);
    return built.categories.length > 0 ? built : null;
  }, [hasFreshCache, initialSubcategories, contextSubcategories, initialVersion, initialProducts]);

  const [categories, setCategories] = useState(() =>
    hasFreshCache
      ? cachedObjectsCategories
      : ssrInitialState
      ? ssrInitialState.categories
      : []
  );
  const [categoryData, setCategoryData] = useState(() =>
    hasFreshCache
      ? cachedObjectsCategoryData || {}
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

  // Fetch Admin subcategories & VEYN-OBJECTS products with shared cache sync
  useEffect(() => {
    if (!shouldFetch) return undefined;
    let isMounted = true;
    const controller = new AbortController();

    const applyCategoriesAndProducts = (subList, prodItems) => {
      if (!isMounted || !Array.isArray(subList)) return;

      const { categories: activeCats, categoryData: grouped } = buildObjectsCategoriesState(
        subList,
        prodItems
      );

      setCategoryData(grouped);
      cachedObjectsCategoryData = grouped;
      setCategories(activeCats);
      cachedObjectsCategories = activeCats;
      cachedObjectsVersion = getStoredObjectsVersion();
    };

    let latestProducts = null;

    const loadDynamicData = async (forceRefresh = false) => {
      try {
        const storeVersion = getStoredObjectsVersion();
        const subPromise = fetchSubcategoriesCached({
          versionKey: storeVersion,
          forceRefresh,
          signal: controller.signal,
        })
          .then((list) => ({ success: true, data: list }))
          .catch(() => null);

        const prodPromise = latestProducts && !forceRefresh
          ? Promise.resolve(latestProducts)
          : Array.isArray(initialProducts) && initialProducts.length > 0 && !forceRefresh
          ? Promise.resolve(initialProducts)
          : fetchProductsWithRetry(
              `${API_BASE_URL}/api/products?category=VEYN-OBJECTS&limit=100&view=cards`,
              {
                forceRefresh,
                retryOnEmpty: false,
                signal: controller.signal,
                fallbackUrl:
                  'https://api.veyncore.in/api/products?category=VEYN-OBJECTS&limit=100&view=cards',
              }
            ).catch(() => []);

        const [subJson, prodItems] = await Promise.all([subPromise, prodPromise]);
        if (Array.isArray(prodItems) && prodItems.length > 0) {
          latestProducts = prodItems;
        }
        if (subJson && subJson.success && Array.isArray(subJson.data)) {
          applyCategoriesAndProducts(subJson.data, latestProducts || prodItems || []);
        }
      } catch (err) {
        // Silently handle abort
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
        cachedObjectsVersion = null;
        loadDynamicData(true);
      }
    };
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'hidden') return;
      const storeVer = getStoredObjectsVersion();
      if (storeVer && storeVer !== (cachedObjectsVersion || '')) {
        loadDynamicData(true);
      }
    };
    const handlePageShow = (ev) => {
      if (ev.persisted || getStoredObjectsVersion() !== (cachedObjectsVersion || '')) {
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
    <div className="objects-cat-drops" id="objects-category-drops" ref={sectionRef}>
      <div className="objects-cat-drops__container">
        {isLoading && categories.length === 0 ? (
          [1, 2].map((n) => (
            <CategorySwipeRow
              key={`skel-obj-${n}`}
              categoryId={`skel-${n}`}
              categoryLabel=""
              anchorId={`skel-${n}`}
              products={[]}
              collectionPath="#"
              isLoading={true}
            />
          ))
        ) : (
          categories.map((cat) => {
            const products = categoryData[cat.id] || [];
            if (!isLoading && products.length === 0) return null;

            return (
              <CategorySwipeRow
                key={cat.id}
                categoryId={cat.id}
                categoryLabel={cat.label}
                anchorId={cat.anchorId}
                products={products}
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
