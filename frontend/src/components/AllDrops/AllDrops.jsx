'use client';

import React, { useState, useMemo, useRef, useEffect, useLayoutEffect, Suspense } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { useCart } from '@/context/CartContext';
import MobileQuickBuyDrawer from '@/components/QuickBuy/LazyMobileQuickBuyDrawer';
import { SORT_OPTIONS, COLLECTION_PRICE_RANGE } from '@/data/allDropsData';
import { API_BASE_URL } from '@/lib/constants';
import { matchProductCategory } from '@/lib/categoryFilterUtils';
import { optimizeImageUrl } from '@/lib/imageUtils';
import { fetchProductsWithRetry, invalidateProductsCache, getCachedProducts, seedProductsCache } from '@/lib/productsApi';
import { useTouchSafeCardGallery, warmProductNavigation } from '@/lib/cardInteractionUtils';
import {
  isActiveScrollRestorationPending,
  applyObjectsBackRestoreOnLayout,
  saveListingUiState,
  getRestoredListingUiState,
  isListingHistoryRestoreActive,
  normalizeFullUrlKey,
} from '@/lib/ymalScrollNavigation';
import { prefetchProductRouteShell } from '@/lib/routePrefetch';
import { fetchSubcategoriesCached, getCachedSubcategoriesList, seedSubcategoriesCache } from '@/lib/siteContentCache';
import ProductGridSkeleton from '@/components/ProductCardSkeleton/ProductCardSkeleton';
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
  LaunchSaleChooseButtonContent,
} from '@/components/Common/LaunchSaleCardControls';
import './AllDrops.css';


const formatPrice = (str) => (!str ? '' : str.replace(/Rs\.\s*/g, 'Rs.\u00A0'));


function DropsProductCard({ product, launchSaleLookup = null, initialNowMs = null, eagerImage = false }) {
  const router = useRouter();
  const { addItem, openCart } = useCart();
  const [showSizes, setShowSizes] = useState(false);
  const [isMobileQuickBuyOpen, setIsMobileQuickBuyOpen] = useState(false);
  const [addedStatus, setAddedStatus] = useState(false);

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

  const images = product.images && product.images.length > 0
    ? product.images
    : ['/images/products/artic-blue-wide.jpg'];

  const {
    cardRef,
    currentImageIdx,
    setCurrentImageIdx,
    isHovered,
    handleArticleTouchStart,
    handleArticleMouseEnter,
    handleArticleMouseLeave,
    handleMediaTouchStart,
    handleMediaTouchEnd,
    handleMediaTouchCancel,
    handleImageLinkClick,
  } = useTouchSafeCardGallery({ imagesCount: images.length, enableSwipe: true });

  const handleQuickAdd = (e, size) => {
    e.preventDefault();
    e.stopPropagation();

    const status = getSizeInventoryStatus(effectiveProduct, size);
    if (!status.canPurchase) return;

    const addResult = addItem(
      buildCartItemFromVariantStatus(effectiveProduct, status, size, {
        image: images[0],
        quantity: 1,
      })
    );

    if (addResult && addResult.ok === false) return;

    setAddedStatus(true);
    setShowSizes(false);
    openCart();
    setTimeout(() => setAddedStatus(false), 2000);
  };

  const displaySizes = getProductDisplaySizes(product);
  const invSummary = computeInventorySummary(product);
  const isAllSoldOut = !invSummary.inStock || invSummary.totalAvailableStock <= 0;
  const displayBadge = resolveCardDisplayBadge(product.badge, isAllSoldOut);

  useEffect(() => {
    if (!product?.handle) return undefined;
    return prefetchProductRouteShell(router, product.handle);
  }, [router, product?.handle]);

  const showHoverSecondImage = isHovered && images.length > 1 && currentImageIdx === 0;
  const activeDotIndex = showHoverSecondImage ? 1 : currentImageIdx;

  return (
    <article
      ref={cardRef}
      className="all-drops-card"
      onTouchStart={handleArticleTouchStart}
      onMouseEnter={handleArticleMouseEnter}
      onMouseLeave={handleArticleMouseLeave}
    >
      <div
        className="all-drops-card__media"
        onTouchStart={handleMediaTouchStart}
        onTouchEnd={handleMediaTouchEnd}
        onTouchCancel={handleMediaTouchCancel}
      >
        <Link
          href={`/products/${product.handle}`}
          prefetch={false}
          className="all-drops-card__image-link"
          aria-label={product.title}
          onClick={handleImageLinkClick}
          onPointerDown={(e) => {
            const previewSrc = e.currentTarget.querySelector('img')?.currentSrc || '';
            warmProductNavigation(router, effectiveProduct.handle, effectiveProduct, images[0], {
              onIntent: true,
              previewSrc,
            });
          }}
          onMouseEnter={(e) => {
            const previewSrc = e.currentTarget.querySelector('img')?.currentSrc || '';
            warmProductNavigation(router, effectiveProduct.handle, effectiveProduct, images[0], {
              previewSrc,
            });
          }}
        >
          <div className="all-drops-card__image-wrapper">
            <img
              src={optimizeImageUrl(images[currentImageIdx], 500)}
              alt={product.title}
              width={300}
              height={400}
              className="all-drops-card__image all-drops-card__image--primary"
              loading={eagerImage ? 'eager' : 'lazy'}
              decoding={eagerImage ? 'sync' : 'async'}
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

        {/* Badges */}
        {isAllSoldOut ? (
          <span className="all-drops-card__badge all-drops-card__badge--sold-out">
            <ProductBadgeContent badge="SOLD OUT" />
          </span>
        ) : activeSale ? (
          <span className="all-drops-card__badge launch-sale-card__badge">
            <ProductBadgeContent badge={`${activeSale.discountPercentage}% OFF`} />
          </span>
        ) : (
          displayBadge && (
            <span
              className={`all-drops-card__badge ${
                displayBadge === 'SALE'
                  ? 'all-drops-card__badge--sale'
                  : 'all-drops-card__badge--new'
              }`}
            >
              <ProductBadgeContent badge={displayBadge} />
            </span>
          )
        )}

        {/* Multi-image indicators if multiple images (hidden during active Launch Sale countdown bar) */}
        {images.length > 1 && !activeSale && (
          <div className="all-drops-card__dots">
            {images.map((_, idx) => (
              <button
                key={idx}
                type="button"
                className={`all-drops-card__dot ${idx === activeDotIndex ? 'all-drops-card__dot--active' : ''
                  }`}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setCurrentImageIdx(idx);
                }}
                aria-label={`View image ${idx + 1}`}
              />
            ))}
          </div>
        )}

        {/* Launch Sale Countdown Timer Strip & Desktop Hover Progress Line */}
        <LaunchSaleTimerBar
          remainingMs={activeSale?.ringMetrics?.remainingMs}
          ringMetrics={activeSale?.ringMetrics}
          hidden={showSizes}
        />

        {/* Quick Add Button / Trigger */}
        <div
          className={`all-drops-card__quick-actions ${showSizes ? 'all-drops-card__quick-actions--open' : ''} ${
            activeSale ? 'launch-card__quick-actions' : ''
          }`.trim()}
        >
          {showSizes ? (
            <div className="all-drops-card__sizes-overlay" onClick={(e) => e.stopPropagation()}>
              <div className="all-drops-card__sizes-header">
                <span className="all-drops-card__sizes-label">SELECT SIZE:</span>
                <button
                  type="button"
                  className="all-drops-card__sizes-close"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setShowSizes(false);
                  }}
                  aria-label="Close size chooser"
                >
                  ✕
                </button>
              </div>
              <div className="all-drops-card__sizes-list">
                {displaySizes.map((sz) => {
                  const status = getSizeInventoryStatus(product, sz);
                  const isSizeSoldOut = !status.canPurchase;
                  return (
                    <button
                      key={sz}
                      type="button"
                      disabled={isSizeSoldOut}
                      aria-disabled={isSizeSoldOut}
                      tabIndex={isSizeSoldOut ? -1 : 0}
                      className={`all-drops-card__size-btn ${
                        isSizeSoldOut ? 'all-drops-card__size-btn--sold-out' : ''
                      }`}
                      onClick={(e) => handleQuickAdd(e, sz)}
                      title={
                        isSizeSoldOut
                          ? `Size ${sz} — Sold Out`
                          : `Select Size ${sz} (${status.availableStock} left)`
                      }
                    >
                      {sz}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <LaunchSaleChooseRing ringMetrics={activeSale?.ringMetrics}>
              <button
                type="button"
                className={`all-drops-card__choose-btn ${addedStatus ? 'all-drops-card__choose-btn--added' : ''
                  }`}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (typeof window !== 'undefined' && window.innerWidth <= 768) {
                    setIsMobileQuickBuyOpen(true);
                  } else {
                    setShowSizes(true);
                  }
                }}
                aria-label={`Choose options for ${product.title}`}
              >
                <LaunchSaleChooseButtonContent
                  iconClassName="all-drops-card__choose-icon"
                  addedStatus={addedStatus}
                  isAllSoldOut={isAllSoldOut}
                  remainingMs={activeSale?.ringMetrics?.remainingMs}
                />
              </button>
            </LaunchSaleChooseRing>
          )}
        </div>
      </div>

      {/* Product Meta */}
      <div className="all-drops-card__info">
        <h3 className="all-drops-card__title">
          <Link
            href={`/products/${product.handle}`}
            prefetch={false}
            className="all-drops-card__title-link"
            onPointerDown={(e) => {
              const previewSrc = e.currentTarget.closest('article')?.querySelector('img')?.currentSrc || '';
              warmProductNavigation(router, effectiveProduct.handle, effectiveProduct, images[0], {
                onIntent: true,
                previewSrc,
              });
            }}
            onMouseEnter={(e) => {
              const previewSrc = e.currentTarget.closest('article')?.querySelector('img')?.currentSrc || '';
              warmProductNavigation(router, effectiveProduct.handle, effectiveProduct, images[0], {
                previewSrc,
              });
            }}
          >
            {product.title}
          </Link>
        </h3>

        <div className="all-drops-card__price-row">
          <span className="all-drops-card__sale-price">{formatPrice(effectiveProduct.salePrice)}</span>
          {effectiveProduct.comparePrice > effectiveProduct.price && (
            <span className="all-drops-card__compare-price">{formatPrice(effectiveProduct.regularPrice)}</span>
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
 * Main ALL DROPS Collection View
 */
function AllDropsContent({
  initialProducts = null,
  initialLaunchSales = null,
  initialNowMs = null,
  initialSubcategories = null,
}) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { launchSales } = useActiveLaunchSales({
    initialSales: initialLaunchSales,
    initialNowMs,
  });
  const launchSaleLookup = useMemo(
    () => buildLaunchSaleLookupMap(launchSales),
    [launchSales]
  );

  const selectsApiUrl = `${API_BASE_URL}/api/products?category=VEYN-SELECTS&limit=100&view=cards`;

  if (typeof window !== 'undefined') {
    if (Array.isArray(initialProducts) && initialProducts.length > 0) {
      seedProductsCache(selectsApiUrl, initialProducts);
    }
    if (Array.isArray(initialSubcategories) && initialSubcategories.length > 0) {
      seedSubcategoriesCache(initialSubcategories);
    }
  }

  const [productsList, setProductsList] = useState(() => {
    const cached = getCachedProducts(selectsApiUrl, { allowStale: true });
    const seedSource =
      Array.isArray(cached) && cached.length > 0
        ? cached
        : Array.isArray(initialProducts) && initialProducts.length > 0
        ? initialProducts
        : null;
    if (Array.isArray(seedSource) && seedSource.length > 0) {
      return seedSource.map((p) => ({
        id: p._id || p.id,
        title: p.title,
        handle: p.handle,
        category: p.category || 'VEYN-SELECTS',
        subCategory: p.subCategory || '',
        fit: p.fit || '',
        swipeCategory: p.swipeCategory || '',
        price: p.price,
        comparePrice: p.comparePrice,
        salePrice: p.salePrice || (p.price ? `Rs. ${p.price.toLocaleString('en-IN')}.00` : ''),
        regularPrice: p.regularPrice || (p.comparePrice ? `Rs. ${p.comparePrice.toLocaleString('en-IN')}.00` : ''),
        badge: getEffectiveProductBadge(p),
        publishedAt: p.publishedAt || null,
        images: p.images && p.images.length > 0 ? p.images : ['/images/products/artic-blue-wide.jpg'],
        thumbnail: p.thumbnail || (p.images && p.images[0]) || '/images/products/artic-blue-wide.jpg',
        availableSizes: p.availableSizes && p.availableSizes.length > 0 ? p.availableSizes : ['28', '30', '32', '34', '36'],
        ...extractProductInventoryFields(p),
        newArrival: Boolean(p.newArrival),
        createdAt: p.createdAt || new Date().toISOString(),
      }));
    }
    return [];
  });
  const [dynamicSubcategories, setDynamicSubcategories] = useState(() => {
    if (Array.isArray(initialSubcategories) && initialSubcategories.length > 0) {
      return initialSubcategories;
    }
    const cachedSubs = typeof window !== 'undefined' ? getCachedSubcategoriesList() : null;
    return Array.isArray(cachedSubs) ? cachedSubs : [];
  });
  const [fetchError, setFetchError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Category filter state synced directly with URL ?category=... (eliminates 1-frame stale state & flashing)
  const categoryParam = searchParams ? searchParams.get('category')?.toLowerCase().trim() || '' : '';
  const selectedCategory = categoryParam;
  const searchQueryString = searchParams ? searchParams.toString() : '';
  const listingUrlKey = normalizeFullUrlKey(
    searchQueryString ? `/collections/all-drops?${searchQueryString}` : '/collections/all-drops'
  );

  const initialRestoredUiRef = useRef(undefined);
  if (initialRestoredUiRef.current === undefined) {
    initialRestoredUiRef.current = isListingHistoryRestoreActive(listingUrlKey)
      ? getRestoredListingUiState(listingUrlKey)
      : null;
  }
  const initialRestoredUi = initialRestoredUiRef.current;

  useEffect(() => {
    if (categoryParam === 'launch-sale' || categoryParam === 'launch') {
      router.replace('/collections/launch-sale');
    }
  }, [categoryParam, router]);

  const [activeDropdown, setActiveDropdown] = useState(null);
  const [selectedAvailability, setSelectedAvailability] = useState(() =>
    Array.isArray(initialRestoredUi?.selectedAvailability) ? initialRestoredUi.selectedAvailability : []
  );
  const [minPrice, setMinPrice] = useState(() =>
    typeof initialRestoredUi?.minPrice === 'string' || typeof initialRestoredUi?.minPrice === 'number'
      ? String(initialRestoredUi.minPrice)
      : ''
  );
  const [maxPrice, setMaxPrice] = useState(() =>
    typeof initialRestoredUi?.maxPrice === 'string' || typeof initialRestoredUi?.maxPrice === 'number'
      ? String(initialRestoredUi.maxPrice)
      : ''
  );
  const [sortBy, setSortBy] = useState(() =>
    typeof initialRestoredUi?.sortBy === 'string' ? initialRestoredUi.sortBy : 'date-desc'
  );
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [desktopColumns, setDesktopColumns] = useState(() =>
    initialRestoredUi?.desktopColumns === '2' || initialRestoredUi?.desktopColumns === '4'
      ? initialRestoredUi.desktopColumns
      : '4'
  ); // '4' or '2' for desktop
  const [mobileColumns, setMobileColumns] = useState(() =>
    initialRestoredUi?.mobileColumns === '1' || initialRestoredUi?.mobileColumns === '2'
      ? initialRestoredUi.mobileColumns
      : '2'
  ); // '2' or '1' for mobile
  const [displayCount, setDisplayCount] = useState(() =>
    typeof initialRestoredUi?.displayCount === 'number' && initialRestoredUi.displayCount >= 16
      ? initialRestoredUi.displayCount
      : 16
  );
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isLoading, setIsLoading] = useState(() => {
    const cached = getCachedProducts(selectsApiUrl, { allowStale: true });
    const hasSeed = Array.isArray(initialProducts) && initialProducts.length > 0;
    return (!cached || cached.length === 0) && !hasSeed;
  });

  useEffect(() => {
    if (Array.isArray(initialProducts) && initialProducts.length > 0) {
      seedProductsCache(selectsApiUrl, initialProducts);
    }
  }, [selectsApiUrl, initialProducts]);

  const dropdownRef = useRef(null);
  const sentinelRef = useRef(null);
  const prevLayoutUrlKeyRef = useRef(listingUrlKey);
  const lastHandledFilterSigRef = useRef(
    JSON.stringify([
      Array.isArray(initialRestoredUi?.selectedAvailability) ? initialRestoredUi.selectedAvailability : [],
      typeof initialRestoredUi?.minPrice === 'string' || typeof initialRestoredUi?.minPrice === 'number'
        ? String(initialRestoredUi.minPrice)
        : '',
      typeof initialRestoredUi?.maxPrice === 'string' || typeof initialRestoredUi?.maxPrice === 'number'
        ? String(initialRestoredUi.maxPrice)
        : '',
      typeof initialRestoredUi?.sortBy === 'string' ? initialRestoredUi.sortBy : 'date-desc',
    ])
  );

  // Restore saved filters/sort/pagination on Back/Forward same-component category switches,
  // or reset cleanly on forward category switches.
  useLayoutEffect(() => {
    if (prevLayoutUrlKeyRef.current !== listingUrlKey) {
      prevLayoutUrlKeyRef.current = listingUrlKey;
      const isRestore = isListingHistoryRestoreActive(listingUrlKey);
      const restored = isRestore ? getRestoredListingUiState(listingUrlKey) : null;
      const nextAvail = Array.isArray(restored?.selectedAvailability) ? restored.selectedAvailability : [];
      const nextMin =
        typeof restored?.minPrice === 'string' || typeof restored?.minPrice === 'number'
          ? String(restored.minPrice)
          : '';
      const nextMax =
        typeof restored?.maxPrice === 'string' || typeof restored?.maxPrice === 'number'
          ? String(restored.maxPrice)
          : '';
      const nextSort = typeof restored?.sortBy === 'string' ? restored.sortBy : 'date-desc';
      const nextDesktopCols =
        restored?.desktopColumns === '2' || restored?.desktopColumns === '4' ? restored.desktopColumns : '4';
      const nextMobileCols =
        restored?.mobileColumns === '1' || restored?.mobileColumns === '2' ? restored.mobileColumns : '2';
      const nextDisplayCount =
        typeof restored?.displayCount === 'number' && restored.displayCount >= 16 ? restored.displayCount : 16;

      lastHandledFilterSigRef.current = JSON.stringify([nextAvail, nextMin, nextMax, nextSort]);
      setSelectedAvailability(nextAvail);
      setMinPrice(nextMin);
      setMaxPrice(nextMax);
      setSortBy(nextSort);
      setDesktopColumns(nextDesktopCols);
      setMobileColumns(nextMobileCols);
      setDisplayCount(nextDisplayCount);
    }

    if (isActiveScrollRestorationPending()) {
      applyObjectsBackRestoreOnLayout(listingUrlKey);
    }
  }, [listingUrlKey]);

  // Persist current listing state for accurate Back/Forward restoration
  useEffect(() => {
    saveListingUiState(listingUrlKey, {
      selectedAvailability,
      minPrice,
      maxPrice,
      sortBy,
      displayCount,
      desktopColumns,
      mobileColumns,
    });
  }, [listingUrlKey, selectedAvailability, minPrice, maxPrice, sortBy, displayCount, desktopColumns, mobileColumns]);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Fetch dynamic products from backend API with timeout, retry, and deduplication
  useEffect(() => {
    let isMounted = true;
    const abortController = new AbortController();

    const loadProducts = async () => {
      // If we don't have products or user clicked Try again, show skeleton loading
      if (reloadKey > 0 || productsList.length === 0) {
        setIsLoading(true);
      }
      setFetchError(null);

      try {
        const data = await fetchProductsWithRetry(selectsApiUrl, {
          timeoutMs: 12000,
          maxAttempts: 4,
          backoffDelays: [1000, 2000, 3000],
          forceRefresh: reloadKey > 0,
          retryOnEmpty: true,
          signal: abortController.signal,
          fallbackUrl: `https://api.veyncore.in/api/products?category=VEYN-SELECTS&limit=100&view=cards`,
        });

        if (isMounted) {
          if (Array.isArray(data) && data.length > 0) {
            const mapped = data.map((p) => ({
              id: p._id || p.id,
              title: p.title,
              handle: p.handle,
              category: p.category || 'VEYN-SELECTS',
              subCategory: p.subCategory || '',
              fit: p.fit || '',
              swipeCategory: p.swipeCategory || '',
              price: p.price,
              comparePrice: p.comparePrice,
              salePrice: p.salePrice || `Rs. ${p.price.toLocaleString('en-IN')}.00`,
              regularPrice: p.regularPrice || (p.comparePrice ? `Rs. ${p.comparePrice.toLocaleString('en-IN')}.00` : ''),
              badge: getEffectiveProductBadge(p),
              publishedAt: p.publishedAt || null,
              images: p.images && p.images.length > 0 ? p.images : ['/images/products/artic-blue-wide.jpg'],
              thumbnail: p.thumbnail || (p.images && p.images[0]) || '/images/products/artic-blue-wide.jpg',
              availableSizes: p.availableSizes && p.availableSizes.length > 0 ? p.availableSizes : ['28', '30', '32', '34', '36'],
              ...extractProductInventoryFields(p),
              newArrival: Boolean(p.newArrival),
              createdAt: p.createdAt || new Date().toISOString(),
            }));
            setProductsList(mapped);
            setFetchError(null);
          } else if (Array.isArray(data) && data.length === 0) {
            setProductsList([]);
          }
        }
      } catch (err) {
        if (isMounted) {
          if (err.name === 'AbortError') {
            if (!abortController.signal.aborted && (!productsList || productsList.length === 0)) {
              console.warn('[AllDrops] Retrying products load after shared abort...');
              setReloadKey((prev) => prev + 1);
            }
          } else {
            console.warn('[AllDrops] Failed to load products after all retries:', err.message);
            if (!productsList || productsList.length === 0) {
              setFetchError(err);
            }
          }
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    loadProducts();

    return () => {
      isMounted = false;
      abortController.abort();
    };
  }, [reloadKey, selectsApiUrl]);

  // Fetch dynamic subcategories from backend API to discover any newly configured categories
  useEffect(() => {
    let isMounted = true;
    const fetchSubcategories = async () => {
      try {
        const subs = await fetchSubcategoriesCached();
        if (isMounted && Array.isArray(subs)) {
          setDynamicSubcategories(subs);
        }
      } catch (e) {
        // Silently fallback
      }
    };
    fetchSubcategories();
    return () => {
      isMounted = false;
    };
  }, []);

  // Dynamic Category Extraction from defaults, products & backend subcategories
  const dynamicCategories = useMemo(() => {
    const map = new Map();

    // 1. Seed with ALL
    map.set('all', {
      id: 'all',
      label: 'ALL DROPS',
      count: productsList.length,
    });

    // 2. Extract dynamically from products
    productsList.forEach((p) => {
      const candidates = [p.subCategory, p.fit, p.swipeCategory].filter(Boolean);
      candidates.forEach((cand) => {
        const key = cand.toLowerCase().trim();
        if (key && key !== 'all' && !map.has(key)) {
          map.set(key, {
            id: key,
            label: cand.toUpperCase(),
            count: 0,
          });
        }
      });
    });

    // 3. Extract dynamically from subcategories (if configured in Admin)
    if (dynamicSubcategories && Array.isArray(dynamicSubcategories)) {
      dynamicSubcategories
        .filter((s) => s.mainCategory === 'VEYN-SELECTS' && s.active !== false)
        .forEach((s) => {
          const key = (s.id || s.label || '').toLowerCase().trim();
          if (key && !['home', 'flash-sale', 'new-drops', 'all-drops'].includes(key) && !map.has(key)) {
            map.set(key, {
              id: key,
              label: s.label.toUpperCase(),
              count: 0,
            });
          }
        });
    }

    // 4. Calculate exact matching counts for each category using robust helper
    const entries = Array.from(map.values());
    entries.forEach((cat) => {
      if (cat.id === 'all') {
        cat.count = productsList.length;
        return;
      }
      cat.count = productsList.filter((p) => matchProductCategory(p, cat.id)).length;
    });

    // 5. Only include categories with products (or currently selected in URL), "all" first, then alphabetically
    return entries
      .filter((cat) => cat.id === 'all' || cat.count > 0 || (selectedCategory && selectedCategory === cat.id))
      .sort((a, b) => {
        if (a.id === 'all') return -1;
        if (b.id === 'all') return 1;
        return a.label.localeCompare(b.label);
      });
  }, [productsList, dynamicSubcategories, selectedCategory]);

  // Handle category change and reflect in URL query params cleanly so browser history & scroll work
  const handleCategoryChange = (catId) => {
    const cleanId = (catId || '').toLowerCase().trim();
    const targetCat = (!cleanId || cleanId === 'all') ? 'all' : cleanId;
    if (targetCat !== (selectedCategory || 'all')) {
      if (targetCat === 'all') {
        router.push('/collections/all-drops');
      } else {
        router.push(`/collections/all-drops?category=${encodeURIComponent(cleanId)}`);
      }
    }
  };

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setActiveDropdown(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Prevent background scroll when mobile filter drawer is open
  useEffect(() => {
    if (isMobileDrawerOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isMobileDrawerOpen]);

  // Toggle filter dropdowns
  const toggleDropdown = (name) => {
    setActiveDropdown((prev) => (prev === name ? null : name));
  };

  // Toggle Availability filter
  const handleAvailabilityToggle = (value, shouldClose = false) => {
    setSelectedAvailability((prev) =>
      prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]
    );
    if (shouldClose) {
      setActiveDropdown(null);
    }
  };

  // Reset Filters
  const handleResetFilters = () => {
    setSelectedAvailability([]);
    setMinPrice('');
    setMaxPrice('');
    setSortBy('date-desc');
    setDisplayCount(16);
    if (searchParams && searchParams.toString()) {
      router.push('/collections/all-drops');
    }
  };

  const hasActiveFilters =
    (selectedCategory !== '' && selectedCategory !== 'all') ||
    selectedAvailability.length > 0 ||
    minPrice !== '' ||
    maxPrice !== '' ||
    sortBy !== 'date-desc';

  // Available stock counts within current category context
  const categoryProducts = useMemo(() => {
    if (selectedCategory && selectedCategory !== 'all') {
      return productsList.filter((p) => matchProductCategory(p, selectedCategory));
    }
    return productsList;
  }, [productsList, selectedCategory]);

  const inStockCount = useMemo(() => {
    return categoryProducts.filter((p) => p.inStock).length;
  }, [categoryProducts]);

  const outOfStockCount = useMemo(() => {
    return categoryProducts.filter((p) => !p.inStock).length;
  }, [categoryProducts]);

  // Filtered & Sorted Products
  const filteredProducts = useMemo(() => {
    let result = [...productsList];

    // Filter by Category using unified matching utility
    if (selectedCategory && selectedCategory !== 'all') {
      result = result.filter((p) => matchProductCategory(p, selectedCategory));
    }

    // Filter by search query if specified (e.g. ?search=... or ?q=...)
    const searchParam = searchParams ? (searchParams.get('search') || searchParams.get('q'))?.toLowerCase().trim() : null;
    if (searchParam) {
      result = result.filter((p) => {
        const titleMatch = (p.title || '').toLowerCase().includes(searchParam);
        const subCatMatch = (p.subCategory || '').toLowerCase().includes(searchParam);
        const fitMatch = (p.fit || '').toLowerCase().includes(searchParam);
        const swipeMatch = (p.swipeCategory || '').toLowerCase().includes(searchParam);
        return titleMatch || subCatMatch || fitMatch || swipeMatch;
      });
    }

    // Filter by badge if specified (e.g. ?badge=new)
    const badgeParam = searchParams ? searchParams.get('badge')?.toLowerCase() : null;
    if (badgeParam === 'new') {
      result = result.filter((p) => getEffectiveProductBadge(p) === 'NEW');
    }

    // Filter by availability
    if (selectedAvailability.length > 0) {
      if (selectedAvailability.includes('in-stock') && !selectedAvailability.includes('out-of-stock')) {
        result = result.filter((p) => p.inStock);
      } else if (selectedAvailability.includes('out-of-stock') && !selectedAvailability.includes('in-stock')) {
        result = result.filter((p) => !p.inStock);
      }
    }

    const resolveEffectivePrice = (p) => {
      const sale = resolveProductLaunchSale(p, launchSaleLookup);
      return sale ? sale.discountedPrice : Number(p.price) || 0;
    };

    // Filter by price
    const minVal = parseFloat(minPrice);
    if (!isNaN(minVal)) {
      result = result.filter((p) => resolveEffectivePrice(p) >= minVal);
    }
    const maxVal = parseFloat(maxPrice);
    if (!isNaN(maxVal)) {
      result = result.filter((p) => resolveEffectivePrice(p) <= maxVal);
    }

    // Sort
    switch (sortBy) {
      case 'price-asc':
        result.sort((a, b) => resolveEffectivePrice(a) - resolveEffectivePrice(b));
        break;
      case 'price-desc':
        result.sort((a, b) => resolveEffectivePrice(b) - resolveEffectivePrice(a));
        break;
      case 'date-asc':
        result.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
        break;
      case 'date-desc':
      default:
        result.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        break;
    }

    return result;
  }, [productsList, selectedCategory, searchParams, selectedAvailability, minPrice, maxPrice, sortBy, launchSaleLookup]);

  const visibleProducts = filteredProducts.slice(0, displayCount);
  const remainingCount = filteredProducts.length - visibleProducts.length;

  // Reset display count only when interactive filter or sort values change (never clobber restored Back count)
  const currentFilterSig = JSON.stringify([selectedAvailability, minPrice, maxPrice, sortBy]);
  useEffect(() => {
    if (lastHandledFilterSigRef.current === currentFilterSig) return;
    lastHandledFilterSigRef.current = currentFilterSig;
    setDisplayCount(16);
  }, [currentFilterSig]);

  const badgeParam = searchParams ? searchParams.get('badge')?.toLowerCase() : null;
  const isNewDrops = badgeParam === 'new';

  // Reset scroll to top only when switching between subcategories on this listing page
  const subcategoryScrollKey = `${selectedCategory || 'all'}::${badgeParam || ''}`;
  const prevSubcategoryScrollKeyRef = useRef(subcategoryScrollKey);

  useEffect(() => {
    if (prevSubcategoryScrollKeyRef.current === subcategoryScrollKey) return;
    prevSubcategoryScrollKeyRef.current = subcategoryScrollKey;

    if (!isActiveScrollRestorationPending() && typeof window !== 'undefined' && window.scrollY > 0) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
  }, [subcategoryScrollKey]);

  const activeCategoryLabel =
    selectedCategory && selectedCategory !== 'all'
      ? dynamicCategories.find((c) => c.id === selectedCategory)?.label ||
      selectedCategory.toUpperCase()
      : isNewDrops
        ? 'NEW DROPS'
        : null;

  // Automated Infinite Scroll / Lazy Loading via IntersectionObserver
  useEffect(() => {
    if (displayCount >= filteredProducts.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const firstEntry = entries[0];
        if (firstEntry && firstEntry.isIntersecting && !isLoadingMore) {
          setIsLoadingMore(true);
          setTimeout(() => {
            setDisplayCount((prev) => Math.min(prev + 8, filteredProducts.length));
            setIsLoadingMore(false);
          }, 250);
        }
      },
      {
        root: null,
        rootMargin: '250px',
        threshold: 0.05
      }
    );

    const currentSentinel = sentinelRef.current;
    if (currentSentinel) {
      observer.observe(currentSentinel);
    }

    return () => {
      if (currentSentinel) {
        observer.unobserve(currentSentinel);
      }
    };
  }, [displayCount, filteredProducts.length, isLoadingMore]);

  const currentSortLabel =
    SORT_OPTIONS.find((opt) => opt.value === sortBy)?.label || 'Date, new to old';

  return (
    <section className="all-drops">
      <div className="all-drops__container">
        {/* Filter and Control Bar */}
        <div className="all-drops__controls" ref={dropdownRef}>
          {/* Desktop Filter Pills */}
          <div className="all-drops__desktop-filters">
            {/* Category Filter Dropdown */}
            <div className="all-drops__filter-dropdown">
              <button
                type="button"
                className={`all-drops__filter-trigger ${selectedCategory && selectedCategory !== 'all'
                  ? 'all-drops__filter-trigger--active'
                  : ''
                  }`}
                onClick={() => toggleDropdown('category')}
                aria-expanded={activeDropdown === 'category'}
              >
                <span>Category</span>
                {selectedCategory && selectedCategory !== 'all' && (
                  <span className="all-drops__filter-count">
                    ({activeCategoryLabel})
                  </span>
                )}
                <svg
                  className={`all-drops__chevron ${activeDropdown === 'category' ? 'all-drops__chevron--open' : ''
                    }`}
                  width="10"
                  height="6"
                  viewBox="0 0 10 6"
                  fill="none"
                >
                  <path d="M1 1L5 5L9 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>

              {activeDropdown === 'category' && (
                <div className="all-drops__popover all-drops__popover--category">
                  <div className="all-drops__popover-header">
                    <span>Category</span>
                    {selectedCategory && selectedCategory !== 'all' && (
                      <button
                        type="button"
                        className="all-drops__popover-reset"
                        onClick={() => {
                          handleCategoryChange('all');
                          setActiveDropdown(null);
                        }}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="all-drops__popover-body">
                    {dynamicCategories.map((cat) => {
                      const isCatActive =
                        cat.id === 'all'
                          ? !selectedCategory || selectedCategory === 'all'
                          : selectedCategory === cat.id;

                      return (
                        <label key={cat.id} className="all-drops__checkbox-label">
                          <input
                            type="radio"
                            name="desktop-category"
                            checked={isCatActive}
                            onChange={() => {
                              handleCategoryChange(cat.id);
                              setActiveDropdown(null);
                            }}
                            className="all-drops__checkbox-input"
                          />
                          <span className="all-drops__checkbox-custom" />
                          <span>
                            {cat.label} ({cat.count})
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Availability Filter */}
            <div className="all-drops__filter-dropdown">
              <button
                type="button"
                className={`all-drops__filter-trigger ${selectedAvailability.length > 0 ? 'all-drops__filter-trigger--active' : ''
                  }`}
                onClick={() => toggleDropdown('availability')}
                aria-expanded={activeDropdown === 'availability'}
              >
                <span>Availability</span>
                {selectedAvailability.length > 0 && (
                  <span className="all-drops__filter-count">({selectedAvailability.length})</span>
                )}
                <svg
                  className={`all-drops__chevron ${activeDropdown === 'availability' ? 'all-drops__chevron--open' : ''
                    }`}
                  width="10"
                  height="6"
                  viewBox="0 0 10 6"
                  fill="none"
                >
                  <path d="M1 1L5 5L9 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>

              {activeDropdown === 'availability' && (
                <div className="all-drops__popover">
                  <div className="all-drops__popover-header">
                    <span>Availability</span>
                    {selectedAvailability.length > 0 && (
                      <button
                        type="button"
                        className="all-drops__popover-reset"
                        onClick={() => {
                          setSelectedAvailability([]);
                          setActiveDropdown(null);
                        }}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="all-drops__popover-body">
                    <label className="all-drops__checkbox-label">
                      <input
                        type="checkbox"
                        checked={selectedAvailability.includes('in-stock')}
                        onChange={() => handleAvailabilityToggle('in-stock', true)}
                        className="all-drops__checkbox-input"
                      />
                      <span className="all-drops__checkbox-custom" />
                      <span>In stock ({inStockCount})</span>
                    </label>
                    <label className="all-drops__checkbox-label">
                      <input
                        type="checkbox"
                        checked={selectedAvailability.includes('out-of-stock')}
                        onChange={() => handleAvailabilityToggle('out-of-stock', true)}
                        className="all-drops__checkbox-input"
                      />
                      <span className="all-drops__checkbox-custom" />
                      <span>Out of stock ({outOfStockCount})</span>
                    </label>
                  </div>
                </div>
              )}
            </div>

            {/* Price Filter */}
            <div className="all-drops__filter-dropdown">
              <button
                type="button"
                className={`all-drops__filter-trigger ${minPrice !== '' || maxPrice !== '' ? 'all-drops__filter-trigger--active' : ''
                  }`}
                onClick={() => toggleDropdown('price')}
                aria-expanded={activeDropdown === 'price'}
              >
                <span>Price</span>
                {(minPrice !== '' || maxPrice !== '') && (
                  <span className="all-drops__filter-count">(1)</span>
                )}
                <svg
                  className={`all-drops__chevron ${activeDropdown === 'price' ? 'all-drops__chevron--open' : ''
                    }`}
                  width="10"
                  height="6"
                  viewBox="0 0 10 6"
                  fill="none"
                >
                  <path d="M1 1L5 5L9 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>

              {activeDropdown === 'price' && (
                <div className="all-drops__popover all-drops__popover--price">
                  <div className="all-drops__popover-header">
                    <span>The highest price is Rs. 1,800.00</span>
                    {(minPrice !== '' || maxPrice !== '') && (
                      <button
                        type="button"
                        className="all-drops__popover-reset"
                        onClick={() => {
                          setMinPrice('');
                          setMaxPrice('');
                          setActiveDropdown(null);
                        }}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="all-drops__price-inputs">
                    <div className="all-drops__price-field">
                      <span className="all-drops__price-prefix">₹</span>
                      <input
                        type="number"
                        placeholder="0"
                        value={minPrice}
                        onChange={(e) => setMinPrice(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') setActiveDropdown(null);
                        }}
                        className="all-drops__input"
                        aria-label="Minimum price"
                      />
                    </div>
                    <span className="all-drops__price-separator">to</span>
                    <div className="all-drops__price-field">
                      <span className="all-drops__price-prefix">₹</span>
                      <input
                        type="number"
                        placeholder="1,800"
                        value={maxPrice}
                        onChange={(e) => setMaxPrice(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') setActiveDropdown(null);
                        }}
                        className="all-drops__input"
                        aria-label="Maximum price"
                      />
                    </div>
                  </div>
                  <div className="all-drops__popover-actions">
                    <button
                      type="button"
                      className="all-drops__popover-apply-btn"
                      onClick={() => setActiveDropdown(null)}
                    >
                      Apply
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Clear All Link when filters active */}
            {hasActiveFilters && (
              <button
                type="button"
                className="all-drops__clear-all-btn"
                onClick={handleResetFilters}
              >
                Clear all
              </button>
            )}
          </div>

          {/* Mobile Filter Button */}
          <div className="all-drops__mobile-trigger-wrapper">
            <button
              type="button"
              className="all-drops__mobile-trigger"
              onClick={() => setIsMobileDrawerOpen(true)}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="4" y1="21" x2="4" y2="14" />
                <line x1="4" y1="10" x2="4" y2="3" />
                <line x1="12" y1="21" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12" y2="3" />
                <line x1="20" y1="21" x2="20" y2="16" />
                <line x1="20" y1="12" x2="20" y2="3" />
                <line x1="1" y1="14" x2="7" y2="14" />
                <line x1="9" y1="8" x2="15" y2="8" />
                <line x1="17" y1="16" x2="23" y2="16" />
              </svg>
              <span>Filters & Sort</span>
              {hasActiveFilters && <span className="all-drops__active-dot" />}
            </button>
          </div>

          {/* Right Controls: Sort & Grid Switcher */}
          <div className="all-drops__right-controls">
            {/* Desktop Sort Dropdown */}
            <div className="all-drops__sort-dropdown">
              <span className="all-drops__sort-label">Sort:</span>
              <button
                type="button"
                className="all-drops__sort-trigger"
                onClick={() => toggleDropdown('sort')}
                aria-expanded={activeDropdown === 'sort'}
              >
                <span>{currentSortLabel}</span>
                <svg
                  className={`all-drops__chevron ${activeDropdown === 'sort' ? 'all-drops__chevron--open' : ''
                    }`}
                  width="10"
                  height="6"
                  viewBox="0 0 10 6"
                  fill="none"
                >
                  <path d="M1 1L5 5L9 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>

              {activeDropdown === 'sort' && (
                <div className="all-drops__popover all-drops__popover--sort">
                  <div className="all-drops__popover-body">
                    {SORT_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`all-drops__sort-option ${sortBy === opt.value ? 'all-drops__sort-option--active' : ''
                          }`}
                        onClick={() => {
                          setSortBy(opt.value);
                          setActiveDropdown(null);
                        }}
                      >
                        {opt.label}
                        {sortBy === opt.value && <span>✓</span>}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Desktop Grid Switcher (2 & 4 columns) */}
            <div className="all-drops__grid-switch all-drops__grid-switch--desktop">
              <button
                type="button"
                className={`all-drops__grid-btn ${desktopColumns === '2' ? 'all-drops__grid-btn--active' : ''
                  }`}
                onClick={() => setDesktopColumns('2')}
                aria-label="2 Columns View"
                title="2 Columns"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                  <rect x="1" y="1" width="6" height="14" rx="1" />
                  <rect x="9" y="1" width="6" height="14" rx="1" />
                </svg>
              </button>

              <button
                type="button"
                className={`all-drops__grid-btn ${desktopColumns === '4' ? 'all-drops__grid-btn--active' : ''
                  }`}
                onClick={() => setDesktopColumns('4')}
                aria-label="4 Columns View"
                title="4 Columns"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                  <rect x="1" y="1" width="2.5" height="14" rx="0.5" />
                  <rect x="4.8" y="1" width="2.5" height="14" rx="0.5" />
                  <rect x="8.6" y="1" width="2.5" height="14" rx="0.5" />
                  <rect x="12.5" y="1" width="2.5" height="14" rx="0.5" />
                </svg>
              </button>
            </div>

            {/* Mobile Grid Switcher (1 & 2 cards) */}
            <div className="all-drops__grid-switch all-drops__grid-switch--mobile">
              <button
                type="button"
                className={`all-drops__grid-btn ${mobileColumns === '1' ? 'all-drops__grid-btn--active' : ''
                  }`}
                onClick={() => setMobileColumns('1')}
                aria-label="1 Card View"
                title="1 Card"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                  <rect x="2" y="1" width="12" height="14" rx="1" />
                </svg>
              </button>

              <button
                type="button"
                className={`all-drops__grid-btn ${mobileColumns === '2' ? 'all-drops__grid-btn--active' : ''
                  }`}
                onClick={() => setMobileColumns('2')}
                aria-label="2 Cards View"
                title="2 Cards"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                  <rect x="1" y="1" width="6" height="14" rx="1" />
                  <rect x="9" y="1" width="6" height="14" rx="1" />
                </svg>
              </button>
            </div>
          </div>
        </div>

        {/* Product Grid */}
        {(isLoading && productsList.length === 0) ? (
          <ProductGridSkeleton
            count={12}
            desktopColumns={desktopColumns}
            mobileColumns={mobileColumns}
          />
        ) : fetchError && productsList.length === 0 ? (
          <div className="all-drops__empty">
            <h2 className="all-drops__empty-title">Couldn&apos;t load products</h2>
            <p className="all-drops__empty-text">
              We had trouble connecting to the server. Please check your connection and try again.
            </p>
            <button
              type="button"
              className="all-drops__empty-btn"
              onClick={() => {
                invalidateProductsCache(selectsApiUrl);
                setFetchError(null);
                setReloadKey((prev) => prev + 1);
              }}
            >
              Try again
            </button>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="all-drops__empty">
            <h2 className="all-drops__empty-title">Currently unavailable</h2>
            <p className="all-drops__empty-text">
              Try adjusting your price range or availability filters.
            </p>
            <button
              type="button"
              className="all-drops__empty-btn"
              onClick={handleResetFilters}
            >
              View all drops
            </button>
          </div>
        ) : (
          <div
            className={`all-drops__grid all-drops__grid--${desktopColumns}col all-drops__grid--m${mobileColumns}col`}
          >
            {visibleProducts.map((product, idx) => (
              <DropsProductCard
                key={product.handle || product.id}
                product={product}
                launchSaleLookup={launchSaleLookup}
                initialNowMs={initialNowMs}
                eagerImage={Boolean(initialRestoredUi) || idx < 4}
              />
            ))}
          </div>
        )}

        {/* Load More Action (User-Initiated to prevent unprompted layout shift during scroll) */}
        {displayCount < filteredProducts.length && (
          <div className="all-drops__load-more-wrap" style={{ textAlign: 'center', marginTop: '32px', marginBottom: '40px' }}>
            <button
              type="button"
              className="all-drops__empty-btn"
              onClick={() => setDisplayCount((prev) => prev + 36)}
              aria-label="Load more drops"
            >
              LOAD MORE
            </button>
          </div>
        )}
      </div>

      {/* Mobile Slide-Over Filter Drawer */}
      {isMobileDrawerOpen && mounted && createPortal(
        <div className="all-drops-drawer">
          <div
            className="all-drops-drawer__backdrop"
            onClick={() => setIsMobileDrawerOpen(false)}
          />
          <div className="all-drops-drawer__panel">
            <div className="all-drops-drawer__header">
              <h2 className="all-drops-drawer__title">FILTERS & SORT</h2>
              <button
                type="button"
                className="all-drops-drawer__close"
                onClick={() => setIsMobileDrawerOpen(false)}
                aria-label="Close filters"
              >
                ✕
              </button>
            </div>

            <div className="all-drops-drawer__body">
              {/* Availability */}
              <div className="all-drops-drawer__section">
                <h3 className="all-drops-drawer__section-title">Availability</h3>
                <div className="all-drops-drawer__options">
                  <label className="all-drops__checkbox-label">
                    <input
                      type="checkbox"
                      checked={selectedAvailability.includes('in-stock')}
                      onChange={() => handleAvailabilityToggle('in-stock')}
                      className="all-drops__checkbox-input"
                    />
                    <span className="all-drops__checkbox-custom" />
                    <span>In stock ({isLoading && categoryProducts.length === 0 ? '...' : inStockCount})</span>
                  </label>
                  <label className="all-drops__checkbox-label">
                    <input
                      type="checkbox"
                      checked={selectedAvailability.includes('out-of-stock')}
                      onChange={() => handleAvailabilityToggle('out-of-stock')}
                      className="all-drops__checkbox-input"
                    />
                    <span className="all-drops__checkbox-custom" />
                    <span>Out of stock ({isLoading && categoryProducts.length === 0 ? '...' : outOfStockCount})</span>
                  </label>
                </div>
              </div>

              {/* Price */}
              <div className="all-drops-drawer__section">
                <h3 className="all-drops-drawer__section-title">Price</h3>
                <div className="all-drops__price-inputs">
                  <div className="all-drops__price-field">
                    <span className="all-drops__price-prefix">₹</span>
                    <input
                      type="number"
                      placeholder="0"
                      value={minPrice}
                      onChange={(e) => setMinPrice(e.target.value)}
                      className="all-drops__input"
                    />
                  </div>
                  <span className="all-drops__price-separator">to</span>
                  <div className="all-drops__price-field">
                    <span className="all-drops__price-prefix">₹</span>
                    <input
                      type="number"
                      placeholder="1,800"
                      value={maxPrice}
                      onChange={(e) => setMaxPrice(e.target.value)}
                      className="all-drops__input"
                    />
                  </div>
                </div>
              </div>

              {/* Sort By */}
              <div className="all-drops-drawer__section">
                <h3 className="all-drops-drawer__section-title">Sort By</h3>
                <div className="all-drops-drawer__sort-list">
                  {SORT_OPTIONS.map((opt) => (
                    <label key={opt.value} className="all-drops-drawer__radio-label">
                      <input
                        type="radio"
                        name="mobile_sort"
                        value={opt.value}
                        checked={sortBy === opt.value}
                        onChange={() => setSortBy(opt.value)}
                        className="all-drops-drawer__radio-input"
                      />
                      <span className="all-drops-drawer__radio-custom" />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="all-drops-drawer__footer">
              <button
                type="button"
                className="all-drops-drawer__reset-btn"
                onClick={handleResetFilters}
              >
                Clear all
              </button>
              <button
                type="button"
                className="all-drops-drawer__apply-btn"
                onClick={() => setIsMobileDrawerOpen(false)}
              >
                {isLoading && filteredProducts.length === 0
                  ? 'Loading items...'
                  : `See ${filteredProducts.length} ${filteredProducts.length === 1 ? 'item' : 'items'}`}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </section>
  );
}

export function AllDropsSkeleton() {
  return (
    <section className="all-drops">
      <div className="all-drops__container">
        <div className="all-drops__grid all-drops__grid--4col all-drops__grid--m2col">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map((n) => (
            <div key={n} className="all-drops-card all-drops-card--skeleton">
              <div className="all-drops-card__media" />
              <div className="all-drops-card__info">
                <div className="all-drops-card__skeleton-title" />
                <div className="all-drops-card__skeleton-price" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function AllDrops({
  initialProducts = null,
  initialLaunchSales = null,
  initialNowMs = null,
  initialSubcategories = null,
}) {
  return (
    <Suspense fallback={<AllDropsSkeleton />}>
      <AllDropsContent
        initialProducts={initialProducts}
        initialLaunchSales={initialLaunchSales}
        initialNowMs={initialNowMs}
        initialSubcategories={initialSubcategories}
      />
    </Suspense>
  );
}
