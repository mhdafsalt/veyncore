'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCart } from '@/context/CartContext';
import MobileQuickBuyDrawer from '@/components/QuickBuy/LazyMobileQuickBuyDrawer';
import { API_BASE_URL } from '@/lib/constants';
import { optimizeImageUrl } from '@/lib/imageUtils';
import { warmProductNavigation } from '@/lib/cardInteractionUtils';
import { prefetchProductRouteShell } from '@/lib/routePrefetch';
import {
  fetchProductsWithRetry,
  getCachedProducts,
  seedProductsCache,
} from '@/lib/productsApi';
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
import './ObjectsNewArrivals.css';

const OBJECTS_PRODUCTS_API_PATH = 'category=VEYN-OBJECTS&limit=100&view=cards';
const OBJECTS_PRODUCTS_API_URL = `${API_BASE_URL}/api/products?${OBJECTS_PRODUCTS_API_PATH}`;
const OBJECTS_PRODUCTS_FALLBACK_URL = `https://api.veyncore.in/api/products?${OBJECTS_PRODUCTS_API_PATH}`;
const OBJECT_CARD_SIZES_ATTR = '(max-width: 767px) 48vw, (max-width: 1024px) 32vw, 24vw';

let cachedObjectsNewArrivals = null;

function buildObjectCardImageSources(url) {
  if (!url) {
    return {
      src: '/images/hero/hero-card-3.jpg',
      srcSet: undefined,
      sizes: undefined,
    };
  }
  const src320 = optimizeImageUrl(url, 320);
  const src480 = optimizeImageUrl(url, 480);
  const src640 = optimizeImageUrl(url, 640);
  return {
    src: src480,
    srcSet: src320 !== src480 ? `${src320} 320w, ${src480} 480w, ${src640} 640w` : undefined,
    sizes: src320 !== src480 ? OBJECT_CARD_SIZES_ATTR : undefined,
  };
}

function mapObjectsProducts(dbItems, nowMs = Date.now()) {
  if (!Array.isArray(dbItems) || dbItems.length === 0) return [];
  const combined = [...dbItems].sort((a, b) => {
    const dateA = a.publishedAt || a.createdAt ? new Date(a.publishedAt || a.createdAt).getTime() : 0;
    const dateB = b.publishedAt || b.createdAt ? new Date(b.publishedAt || b.createdAt).getTime() : 0;
    return dateB - dateA;
  });

  return combined.map((p) => ({
    id: p._id || p.id,
    title: p.title,
    handle: p.handle,
    category: p.category || 'VEYN-OBJECTS',
    subCategory: p.subCategory || '',
    fit: p.fit || '',
    swipeCategory: p.swipeCategory || '',
    isObject: true,
    salePrice: p.salePrice || (p.price ? `Rs. ${p.price.toLocaleString('en-IN')}.00` : ''),
    regularPrice: p.regularPrice || (p.comparePrice ? `Rs. ${p.comparePrice.toLocaleString('en-IN')}.00` : ''),
    price: p.price,
    comparePrice: p.comparePrice,
    images: p.images && p.images.length > 0 ? p.images : ['/images/hero/hero-card-3.jpg'],
    thumbnail: p.thumbnail || (p.images && p.images[0]) || '/images/hero/hero-card-3.jpg',
    badge: getEffectiveProductBadge(p, nowMs),
    publishedAt: p.publishedAt || null,
    createdAt: p.createdAt || null,
    availableSizes: p.availableSizes && p.availableSizes.length > 0 ? p.availableSizes : ['ONE SIZE'],
    ...extractProductInventoryFields(p),
  }));
}

/**
 * Format price to ensure Rs. and amount stay joined by non-breaking space
 */
const formatPrice = (str) => (!str ? '' : str.replace(/Rs\.\s*/g, 'Rs.\u00A0'));

/**
 * Individual Object Product Card with exact VEYN SELECTS styling & typography
 */
const ObjectCard = React.memo(function ObjectCard({
  product,
  cardKey,
  priorityIndex = 99,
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
  const imgRef = useRef(null);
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
  const isPriorityCard = priorityIndex < 4;

  const images = product.images && product.images.length > 0
    ? product.images
    : ['/images/hero/hero-card-3.jpg'];
  const mainImage = product.thumbnail || images[0];
  const { src: cardImgSrc, srcSet: cardImgSrcSet, sizes: cardImgSizes } =
    buildObjectCardImageSources(mainImage);

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setImageLoaded(true);
    }
  }, [cardImgSrc]);

  const isFirstCard = priorityIndex === 0;
  useEffect(() => {
    if (!isFirstCard) return undefined;
    return prefetchProductRouteShell(router, product.handle || product.id);
  }, [isFirstCard, router, product.handle, product.id]);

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
      <div className="product-card__gallery">
        <Link
          href={`/products/${product.handle || product.id}`}
          prefetch={false}
          className="product-card__link"
          aria-label={product.title}
          onPointerDown={(e) => {
            const previewSrc = e.currentTarget.querySelector('img')?.currentSrc || '';
            warmProductNavigation(router, effectiveProduct.handle || effectiveProduct.id, effectiveProduct, mainImage, {
              onIntent: true,
              previewSrc,
            });
          }}
          onMouseEnter={(e) => {
            const previewSrc = e.currentTarget.querySelector('img')?.currentSrc || '';
            warmProductNavigation(router, effectiveProduct.handle || effectiveProduct.id, effectiveProduct, mainImage, {
              previewSrc,
            });
          }}
        >
          <div className="product-card__image-container">
            <img
              ref={imgRef}
              src={cardImgSrc}
              srcSet={cardImgSrcSet}
              sizes={cardImgSizes}
              alt={product.title}
              width={300}
              height={400}
              className={`product-card__image ${imageLoaded ? 'product-card__image--loaded' : ''}`}
              loading={isPriorityCard ? 'eager' : 'lazy'}
              fetchPriority={isPriorityCard ? 'auto' : 'low'}
              decoding="async"
              onLoad={() => setImageLoaded(true)}
              onError={(e) => {
                e.target.onerror = null;
                e.target.srcset = '';
                e.target.src = '/images/hero/hero-card-3.jpg';
                setImageLoaded(true);
              }}
            />
          </div>
        </Link>

        {/* Badge matching exact VEYN SELECTS style (or active Launch Sale discount) */}
        {isAllSoldOut ? (
          <span className="product-card__badge product-card__badge--sold-out">
            <ProductBadgeContent badge="SOLD OUT" />
          </span>
        ) : activeSale ? (
          <span className="product-card__badge launch-sale-card__badge">
            <ProductBadgeContent badge={`${activeSale.discountPercentage}% OFF`} />
          </span>
        ) : (
          displayBadge && (
            <span className="product-card__badge product-card__badge--sale">
              <ProductBadgeContent badge={displayBadge} />
            </span>
          )
        )}

        {/* Launch Sale Desktop Countdown Timer Strip (hidden on mobile <= 768px) */}
        <LaunchSaleTimerBar remainingMs={activeSale?.ringMetrics?.remainingMs} hidden={showSizes} />

        {/* Quick Add "Choose" Pill Button */}
        <div
          className={`product-card__quick-add ${showSizes ? 'product-card__quick-add--open' : ''} ${
            activeSale ? 'launch-card__quick-actions' : ''
          }`.trim()}
        >
          {showSizes ? (
            <div className="product-card__size-drawer" onClick={(e) => e.stopPropagation()}>
              <div className="product-card__size-drawer-header">
                <span className="product-card__size-label">SELECT OPTION:</span>
                <button
                  type="button"
                  className="product-card__size-close"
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

      {/* Product Details (Title & Price) exact like VEYN SELECTS */}
      <div className="product-card__details">
        <Link
          href={`/products/${product.handle || product.id}`}
          prefetch={false}
          className="product-card__title-link"
          onPointerDown={(e) => {
            const previewSrc = e.currentTarget.closest('article')?.querySelector('img')?.currentSrc || '';
            warmProductNavigation(router, effectiveProduct.handle || effectiveProduct.id, effectiveProduct, mainImage, {
              onIntent: true,
              previewSrc,
            });
          }}
          onMouseEnter={(e) => {
            const previewSrc = e.currentTarget.closest('article')?.querySelector('img')?.currentSrc || '';
            warmProductNavigation(router, effectiveProduct.handle || effectiveProduct.id, effectiveProduct, mainImage, {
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
});

export default function ObjectsNewArrivals({
  activeSizeCardKey,
  onSizeCardChange,
  initialProducts = null,
  initialLaunchSales = null,
  initialNowMs = null,
  canFetch = true,
} = {}) {
  const { launchSales } = useActiveLaunchSales({
    initialSales: initialLaunchSales,
    initialNowMs,
    enabled: canFetch || Boolean(initialProducts) || Boolean(initialLaunchSales),
  });
  const launchSaleLookup = React.useMemo(
    () => buildLaunchSaleLookupMap(launchSales),
    [launchSales]
  );
  const ssrProducts =
    Array.isArray(initialProducts) && initialProducts.length > 0 ? initialProducts : null;
  if (ssrProducts) {
    seedProductsCache(OBJECTS_PRODUCTS_API_URL, ssrProducts);
  }

  const [localActiveSizeCardKey, setLocalActiveSizeCardKey] = useState(null);
  const isControlled = activeSizeCardKey !== undefined && typeof onSizeCardChange === 'function';
  const resolvedActiveKey = isControlled ? activeSizeCardKey : localActiveSizeCardKey;
  const setResolvedActiveKey = isControlled ? onSizeCardChange : setLocalActiveSizeCardKey;

  const handleToggleSizeSelector = useCallback(
    (targetKey) => {
      setResolvedActiveKey((prev) => (prev === targetKey ? null : targetKey));
    },
    [setResolvedActiveKey]
  );

  const handleCloseSizeSelector = useCallback(
    (targetKey) => {
      setResolvedActiveKey((prev) => (prev === targetKey ? null : prev));
    },
    [setResolvedActiveKey]
  );

  const [products, setProducts] = useState(() => {
    if (ssrProducts) {
      const mapped = mapObjectsProducts(ssrProducts);
      cachedObjectsNewArrivals = mapped;
      return mapped;
    }
    const existing = getCachedProducts(OBJECTS_PRODUCTS_API_URL);
    if (existing && Array.isArray(existing) && existing.length > 0) {
      const mapped = mapObjectsProducts(existing);
      cachedObjectsNewArrivals = mapped;
      return mapped;
    }
    if (cachedObjectsNewArrivals && cachedObjectsNewArrivals.length > 0) {
      return cachedObjectsNewArrivals;
    }
    return [];
  });
  const [isLoading, setIsLoading] = useState(() => {
    if (ssrProducts) return false;
    const existing = getCachedProducts(OBJECTS_PRODUCTS_API_URL);
    if (existing && Array.isArray(existing) && existing.length > 0) return false;
    return !(cachedObjectsNewArrivals && cachedObjectsNewArrivals.length > 0);
  });

  useEffect(() => {
    if (ssrProducts && ssrProducts.length > 0) {
      return undefined;
    }
    if (!canFetch) return undefined;

    let isMounted = true;
    const controller = new AbortController();

    const fetchObjects = async (forceRefresh = false) => {
      try {
        const dbItems = await fetchProductsWithRetry(OBJECTS_PRODUCTS_API_URL, {
          forceRefresh,
          retryOnEmpty: false,
          signal: controller.signal,
          fallbackUrl: OBJECTS_PRODUCTS_FALLBACK_URL,
        });
        if (isMounted && Array.isArray(dbItems)) {
          const mapped = mapObjectsProducts(dbItems);
          cachedObjectsNewArrivals = mapped;
          setProducts(mapped);
        }
      } catch (err) {
        // Silently preserve cached/empty state on abort or error
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    fetchObjects(false);

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [ssrProducts, canFetch]);

  if (!isLoading && products.length === 0) {
    return null;
  }

  return (
    <section className="objects-drops" id="object-drops">
      <div className="objects-drops__container">
        {/* Section Header (Exact like SHOP NEW ARRIVALS) */}
        <header className="new-arrivals__header">
          <h2 className="new-arrivals__heading">OBJECT DROPS</h2>
        </header>

        {/* 4-col desktop / 2-col mobile Grid */}
        <div className="new-arrivals__grid">
          {products.length > 0
            ? products.map((product, index) => {
              const cardKey = `objects-arrivals:${product._id || product.id || product.handle}`;
              return (
                <div key={product.id || product.handle} className="new-arrivals__grid-item">
                  <ObjectCard
                    product={product}
                    cardKey={cardKey}
                    priorityIndex={index}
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
          <Link href="/collections/objects-drops" prefetch={false} className="new-arrivals__view-all-button" aria-label="View all">
            <span className="new-arrivals__view-all-text">VIEW ALL</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
