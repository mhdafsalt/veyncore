'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCart } from '@/context/CartContext';
import MobileQuickBuyDrawer from '@/components/QuickBuy/LazyMobileQuickBuyDrawer';
import { API_BASE_URL } from '@/lib/constants';
import { optimizeImageUrl } from '@/lib/imageUtils';
import { warmProductNavigation } from '@/lib/cardInteractionUtils';
import { prefetchProductRouteShell } from '@/lib/routePrefetch';
import { fetchProductsWithRetry, getCachedProducts, seedProductsCache } from '@/lib/productsApi';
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
import { getEffectiveProductBadge, isProductPublishedNow, resolveCardDisplayBadge } from '@/lib/newTagUtils';
import {
  computeInventorySummary,
  getProductDisplaySizes,
  getSizeInventoryStatus,
  extractProductInventoryFields,
  buildCartItemFromVariantStatus,
} from '@/lib/inventoryUtils';
import './NewArrivals.css';

const NEW_ARRIVALS_LIMIT = 16;
const NEW_ARRIVALS_API_PATH = `category=VEYN-SELECTS&sort=published&limit=${NEW_ARRIVALS_LIMIT}&view=cards`;
const NEW_ARRIVALS_CARD_SIZES = '(max-width: 768px) 48vw, (max-width: 1440px) 24vw, 352px';

// Module-level in-memory cache for instant Frame-0 render on subsequent visits / tab switches
let cachedNewArrivalsProducts = null;

function parsePubTimestampMs(value) {
  if (!value) return 0;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function resolvePublicationTimestampMs(product) {
  if (!product || typeof product !== 'object') return 0;
  const pubMs = parsePubTimestampMs(product.publishedAt);
  if (pubMs > 0) return pubMs;
  if (product.publishStatus === 'scheduled') {
    const schedMs = parsePubTimestampMs(product.scheduledPublishAt);
    if (schedMs > 0) return schedMs;
  }
  return parsePubTimestampMs(product.createdAt);
}

function mapProductsToNewArrivals(dbItems, nowMs = Date.now()) {
  if (!Array.isArray(dbItems) || dbItems.length === 0) return [];

  // Deduplicate defensively and include only publicly eligible VEYN-SELECTS products
  // regardless of 7-day NEW badge expiry (badge visibility is evaluated separately).
  const uniqueMap = new Map();
  for (const item of dbItems) {
    if (!item || item.isObject === true) continue;
    if (item.category && item.category !== 'VEYN-SELECTS') continue;
    if (!isProductPublishedNow(item, nowMs)) continue;
    if (item.publishStatus === 'scheduled' && !item.scheduledPublishAt) continue;
    const key = String(item._id || item.id || item.handle || '');
    if (key && !uniqueMap.has(key)) {
      uniqueMap.set(key, item);
    }
  }

  // Sort strictly newest-first: publishedAt (or elapsed scheduledPublishAt) -> createdAt fallback -> _id tie-breaker
  const sorted = Array.from(uniqueMap.values()).sort((a, b) => {
    const pubDiff = resolvePublicationTimestampMs(b) - resolvePublicationTimestampMs(a);
    if (pubDiff !== 0) return pubDiff;
    const createdDiff = parsePubTimestampMs(b.createdAt) - parsePubTimestampMs(a.createdAt);
    if (createdDiff !== 0) return createdDiff;
    return String(b._id || b.id || '').localeCompare(String(a._id || a.id || ''));
  });

  const combined = sorted.slice(0, NEW_ARRIVALS_LIMIT);

  return combined.map((p) => ({
    id: p._id || p.id,
    title: p.title,
    handle: p.handle,
    salePrice: p.salePrice || (p.price ? `Rs. ${p.price.toLocaleString('en-IN')}.00` : ''),
    regularPrice: p.regularPrice || (p.comparePrice ? `Rs. ${p.comparePrice.toLocaleString('en-IN')}.00` : ''),
    price: p.price,
    comparePrice: p.comparePrice,
    images: p.images && p.images.length > 0 ? p.images : ['/images/products/artic-blue-wide.jpg'],
    thumbnail: p.thumbnail || (p.images && p.images[0]) || '/images/products/artic-blue-wide.jpg',
    badge: getEffectiveProductBadge(p, nowMs),
    category: p.category || 'VEYN-SELECTS',
    subCategory: p.subCategory || '',
    fit: p.fit || '',
    swipeCategory: p.swipeCategory || '',
    isObject: Boolean(p.isObject),
    availableSizes: p.availableSizes && p.availableSizes.length > 0 ? p.availableSizes : ['28', '30', '32', '34', '36'],
    publishStatus: p.publishStatus || 'published',
    scheduledPublishAt: p.scheduledPublishAt || null,
    publishedAt: p.publishedAt || null,
    createdAt: p.createdAt || null,
    ...extractProductInventoryFields(p),
  }));
}

/**
 * Format price to ensure Rs. and amount stay joined by non-breaking space
 */
const formatPrice = (str) => (!str ? '' : str.replace(/Rs\.\s*/g, 'Rs.\u00A0'));

/**
 * Individual Product Card displaying main thumbnail, size selection, and quick-add
 */
function ProductCard({
  product,
  priority = false,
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

  const images = product.images && product.images.length > 0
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
        price: effectiveProduct.price || 1099,
        comparePrice: effectiveProduct.comparePrice || 1499,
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
  const invSummary = computeInventorySummary(product);
  const isAllSoldOut = !invSummary.inStock || invSummary.totalAvailableStock <= 0;
  const displayBadge = resolveCardDisplayBadge(product.badge, isAllSoldOut);

  return (
    <article className="product-card">
      {/* Product Image Zone (Only View Main Thumbnail) */}
      <div className={`product-card__gallery ${showSizes ? 'launch-sale-card__quick-open' : ''}`}>
        <Link
          href={`/products/${product.handle}`}
          prefetch={false}
          className="product-card__link"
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
          <div className="product-card__image-container">
            {(() => {
              const src480 = optimizeImageUrl(mainImage, 480);
              const src640 = optimizeImageUrl(mainImage, 640);
              const src800 = optimizeImageUrl(mainImage, 800);
              const hasResponsive = src480 !== src640;
              return (
                <img
                  src={src640}
                  srcSet={hasResponsive ? `${src480} 480w, ${src640} 640w, ${src800} 800w` : undefined}
                  sizes={hasResponsive ? NEW_ARRIVALS_CARD_SIZES : undefined}
                  alt={product.title}
                  width={480}
                  height={640}
                  className={`product-card__image ${imageLoaded ? 'product-card__image--loaded' : ''}`}
                  loading={priority ? 'eager' : 'lazy'}
                  fetchPriority={priority ? 'high' : 'auto'}
                  decoding="async"
                  onLoad={() => setImageLoaded(true)}
                  onError={(e) => {
                    e.target.onerror = null;
                    e.target.srcset = '';
                    e.target.src = '/images/products/artic-blue-wide.jpg';
                  }}
                />
              );
            })()}
          </div>
        </Link>

        {/* Product / Launch Sale / Sold Out Badge */}
        {(isAllSoldOut || activeSale || displayBadge) && (
          <span
            className={`product-card__badge ${
              isAllSoldOut
                ? 'product-card__badge--sold-out'
                : activeSale
                ? 'launch-sale-card__badge'
                : 'product-card__badge--sale'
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
          className={`product-card__quick-add ${showSizes ? 'product-card__quick-add--open' : ''} ${
            activeSale ? 'launch-card__quick-actions' : ''
          }`.trim()}
        >
          {showSizes ? (
            <div className="product-card__size-drawer" onClick={(e) => e.stopPropagation()}>
              <div className="product-card__size-drawer-header">
                <span className="product-card__size-label">SELECT SIZE:</span>
                <button
                  type="button"
                  className="product-card__size-close"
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
              <div className="product-card__size-list">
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
                      className={`product-card__size-button ${
                        isSizeSoldOut ? 'product-card__size-button--sold-out' : ''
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
                className={`product-card__choose-button ${addedStatus ? 'product-card__choose-button--added' : ''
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
                      className="product-card__choose-icon"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>Added</span>
                  </>
                ) : (
                  <>
                    <svg
                      className="product-card__choose-icon"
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
      <div className="product-card__details">
        <Link
          href={`/products/${product.handle}`}
          prefetch={false}
          className="product-card__title-link"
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
          <h3 className="product-card__title">{product.title}</h3>
        </Link>
        <div className="product-card__pricing">
          <span className="product-card__sale-price">{formatPrice(effectiveProduct.salePrice)}</span>
          {effectiveProduct.regularPrice && (
            <span className="product-card__regular-price">{formatPrice(effectiveProduct.regularPrice)}</span>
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
 * Main Shop New Arrivals Section
 */
export default function NewArrivals({
  activeSizeCardKey,
  onSizeCardChange,
  initialProducts = null,
  fallbackProducts = null,
  initialLaunchSales = null,
  initialNowMs = null,
  canFetch = true,
  onDataReady = null,
} = {}) {
  const ssrDedicatedProducts =
    Array.isArray(initialProducts) && initialProducts.length > 0 ? initialProducts : null;
  const ssrFallbackProducts =
    Array.isArray(fallbackProducts) && fallbackProducts.length > 0 ? fallbackProducts : null;
  const ssrProducts = ssrDedicatedProducts || ssrFallbackProducts;
  const renderNowMs = Number.isFinite(initialNowMs) ? initialNowMs : Date.now();
  if (ssrDedicatedProducts) {
    seedProductsCache(`${API_BASE_URL}/api/products?${NEW_ARRIVALS_API_PATH}`, ssrDedicatedProducts);
  }

  const router = useRouter();
  const sectionRef = useRef(null);
  const readyNotifiedRef = useRef(false);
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

  const [products, setProducts] = useState(() => {
    if (ssrProducts) {
      const mapped = mapProductsToNewArrivals(ssrProducts, renderNowMs);
      if (ssrDedicatedProducts) {
        cachedNewArrivalsProducts = mapped;
      }
      return mapped;
    }
    const existing = getCachedProducts(`${API_BASE_URL}/api/products?${NEW_ARRIVALS_API_PATH}`);
    if (existing && Array.isArray(existing) && existing.length > 0) {
      const mapped = mapProductsToNewArrivals(existing, renderNowMs);
      cachedNewArrivalsProducts = mapped;
      return mapped;
    }
    if (cachedNewArrivalsProducts && cachedNewArrivalsProducts.length > 0) {
      return cachedNewArrivalsProducts
        .filter((item) => isProductPublishedNow(item, renderNowMs))
        .map((item) => ({ ...item, badge: getEffectiveProductBadge(item, renderNowMs) }))
        .slice(0, NEW_ARRIVALS_LIMIT);
    }
    return [];
  });
  const [isLoading, setIsLoading] = useState(() => {
    if (ssrProducts) return false;
    const existing = getCachedProducts(`${API_BASE_URL}/api/products?${NEW_ARRIVALS_API_PATH}`);
    if (existing && Array.isArray(existing) && existing.length > 0) return false;
    return !(cachedNewArrivalsProducts && cachedNewArrivalsProducts.length > 0);
  });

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
      { rootMargin: '400px 0px' }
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

  useEffect(() => {
    const notifyReady = () => {
      if (!readyNotifiedRef.current) {
        readyNotifiedRef.current = true;
        if (typeof onDataReady === 'function') onDataReady();
      }
    };

    if (!shouldFetch) return undefined;
    if (ssrDedicatedProducts && ssrDedicatedProducts.length > 0) {
      notifyReady();
      return undefined;
    }

    let isMounted = true;
    const controller = new AbortController();

    const fetchNewArrivals = async () => {
      try {
        const url = `${API_BASE_URL}/api/products?${NEW_ARRIVALS_API_PATH}`;
        const data = await fetchProductsWithRetry(url, {
          forceRefresh: false,
          retryOnEmpty: false,
          signal: controller.signal,
          fallbackUrl: `https://api.veyncore.in/api/products?${NEW_ARRIVALS_API_PATH}`,
        });

        if (isMounted && Array.isArray(data)) {
          const mapped = mapProductsToNewArrivals(data, Date.now());
          cachedNewArrivalsProducts = mapped;
          setProducts(mapped);
        }
      } catch (err) {
        // Silently catch network / abort errors
      } finally {
        if (isMounted) {
          setIsLoading(false);
          notifyReady();
        }
      }
    };

    fetchNewArrivals();

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [shouldFetch, ssrDedicatedProducts, onDataReady]);

  const firstProductHandle = products[0]?.handle || '';
  useEffect(() => {
    if (!firstProductHandle) return undefined;
    return prefetchProductRouteShell(router, firstProductHandle);
  }, [router, firstProductHandle]);

  if (!isLoading && (!products || products.length === 0)) {
    return null;
  }

  return (
    <section className="new-arrivals" id="new-arrivals" ref={sectionRef}>
      {/* Anchor alias for subcategory flash-sale navigation */}
      <span id="flash-sale" style={{ position: 'relative', top: '-90px', display: 'block', height: 0, visibility: 'hidden' }} />
      <div className="new-arrivals__container">
        {/* Section Header */}
        <header className="new-arrivals__header">
          <h2 className="new-arrivals__heading">SHOP NEW ARRIVALS</h2>
        </header>

        {/* 4-Column (Desktop) / 2-Column (Mobile) Product Grid */}
        <div className="new-arrivals__grid">
          {products.length > 0
            ? products.map((product, idx) => {
              const cardKey = `new-arrivals:${product.id || product.handle}`;
              return (
                <div key={product.id || product.handle} className="new-arrivals__grid-item">
                  <ProductCard
                    product={product}
                    priority={idx < 4}
                    cardKey={cardKey}
                    isSizeSelectorOpen={resolvedActiveKey === cardKey}
                    onToggleSizeSelector={handleToggleSizeSelector}
                    onCloseSizeSelector={handleCloseSizeSelector}
                    launchSaleLookup={launchSaleLookup}
                    initialNowMs={initialNowMs}
                  />
                </div>
              );
            })
            : [...Array(8)].map((_, i) => (
              <div key={i} className="new-arrivals__grid-item new-arrivals__grid-item--skeleton">
                <div className="new-arrivals__skeleton-image" />
                <div className="new-arrivals__skeleton-title" />
                <div className="new-arrivals__skeleton-price" />
              </div>
            ))}
        </div>

        {/* Centered Minimalist "View All" Action matching reference design */}
        <div className="new-arrivals__footer">
          <Link href="/collections/all-drops" prefetch={false} className="new-arrivals__view-all-button" aria-label="View all">
            <span className="new-arrivals__view-all-text">VIEW ALL</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
