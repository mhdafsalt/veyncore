'use client';

import React, { useState, useMemo, useRef, useEffect, useLayoutEffect, Suspense } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { useCart } from '@/context/CartContext';
import MobileQuickBuyDrawer from '@/components/QuickBuy/LazyMobileQuickBuyDrawer';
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
import './ObjectsAllDrops.css';

/**
 * Format price to ensure Rs. and amount stay joined by non-breaking space
 */
const formatPrice = (str) => (!str ? '' : str.replace(/Rs\.\s*/g, 'Rs.\u00A0'));

const SORT_OPTIONS = [
  { value: 'featured', label: 'Featured' },
  { value: 'price-asc', label: 'Price, low to high' },
  { value: 'price-desc', label: 'Price, high to low' }
];

/**
 * Individual Object Product Card in the All Drops Collection Grid
 */
function ObjectCardItem({ product, launchSaleLookup = null, initialNowMs = null, eagerImage = false }) {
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
    : ['/images/hero/hero-card-3.jpg'];

  const {
    cardRef,
    currentImageIdx,
    setCurrentImageIdx,
    isHovered,
    handleArticleTouchStart,
    handleArticleMouseEnter,
    handleArticleMouseLeave,
  } = useTouchSafeCardGallery({ imagesCount: images.length, enableSwipe: false });

  const handleQuickAdd = (e, size) => {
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
      className="obj-all-card"
      onTouchStart={handleArticleTouchStart}
      onMouseEnter={handleArticleMouseEnter}
      onMouseLeave={handleArticleMouseLeave}
    >
      <div className="obj-all-card__media">
        <Link
          href={`/products/${product.handle}`}
          prefetch={false}
          className="obj-all-card__image-link"
          aria-label={product.title}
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
          <div className="obj-all-card__image-wrapper">
            <img
              src={optimizeImageUrl(images[currentImageIdx], 500)}
              alt={product.title}
              width={300}
              height={400}
              className="obj-all-card__image obj-all-card__image--primary"
              loading={eagerImage ? 'eager' : 'lazy'}
              decoding={eagerImage ? 'sync' : 'async'}
              onError={(e) => {
                e.currentTarget.src = '/images/hero/hero-card-3.jpg';
              }}
            />
            {showHoverSecondImage && (
              <img
                src={optimizeImageUrl(images[1], 500)}
                alt=""
                aria-hidden="true"
                width={300}
                height={400}
                className="obj-all-card__image obj-all-card__image--hover"
                loading="eager"
                decoding="async"
              />
            )}
          </div>
        </Link>

        {/* Product Badges */}
        {isAllSoldOut ? (
          <span className="obj-all-card__badge obj-all-card__badge--sold-out">
            <ProductBadgeContent badge="SOLD OUT" />
          </span>
        ) : activeSale ? (
          <span className="obj-all-card__badge launch-sale-card__badge">
            <ProductBadgeContent badge={`${activeSale.discountPercentage}% OFF`} />
          </span>
        ) : (
          displayBadge && (
            <span className="obj-all-card__badge">
              <ProductBadgeContent badge={displayBadge} />
            </span>
          )
        )}

        {/* Image dots for multiple images (hidden during active Launch Sale countdown bar) */}
        {images.length > 1 && !activeSale && (
          <div className="obj-all-card__dots">
            {images.map((_, idx) => (
              <button
                key={idx}
                type="button"
                className={`obj-all-card__dot ${
                  idx === activeDotIndex ? 'obj-all-card__dot--active' : ''
                }`}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setCurrentImageIdx(idx);
                }}
                aria-label={`View photo ${idx + 1}`}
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

        {/* In-Card Quick Size Selector (Desktop) */}
        <div
          className={`obj-all-card__quick-actions ${showSizes ? 'obj-all-card__quick-actions--open' : ''} ${
            activeSale ? 'launch-card__quick-actions' : ''
          }`.trim()}
        >
          {showSizes ? (
            <div className="obj-all-card__sizes-overlay" onClick={(e) => e.stopPropagation()}>
              <div className="obj-all-card__sizes-header">
                <span className="obj-all-card__sizes-label">SELECT OPTION:</span>
                <button
                  type="button"
                  className="obj-all-card__sizes-close"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setShowSizes(false);
                  }}
                  aria-label="Close option chooser"
                >
                  ✕
                </button>
              </div>
              <div className="obj-all-card__sizes-list">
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
                      className={`obj-all-card__size-btn ${
                        isSizeSoldOut ? 'obj-all-card__size-btn--sold-out' : ''
                      }`}
                      onClick={(e) => handleQuickAdd(e, sz)}
                      title={
                        isSizeSoldOut
                          ? `${sz} — Sold Out`
                          : `Select ${sz} (${status.availableStock} left)`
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
                className={`obj-all-card__choose-btn ${
                  addedStatus ? 'obj-all-card__choose-btn--added' : ''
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
                  iconClassName="obj-all-card__choose-icon"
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
      <div className="obj-all-card__info">
        <h3 className="obj-all-card__title">
          <Link
            href={`/products/${product.handle}`}
            prefetch={false}
            className="obj-all-card__title-link"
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

        <div className="obj-all-card__price-row">
          <span className="obj-all-card__sale-price">{formatPrice(effectiveProduct.salePrice)}</span>
          {effectiveProduct.comparePrice && effectiveProduct.comparePrice > effectiveProduct.price && (
            <span className="obj-all-card__compare-price">{formatPrice(effectiveProduct.regularPrice)}</span>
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
 * Inner Collection Component that consumes URL Search Params
 */
function ObjectsAllDropsContent({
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

  const objectsApiUrl = `${API_BASE_URL}/api/products?category=VEYN-OBJECTS&limit=100&view=cards`;

  if (typeof window !== 'undefined') {
    if (Array.isArray(initialProducts) && initialProducts.length > 0) {
      seedProductsCache(objectsApiUrl, initialProducts);
    }
    if (Array.isArray(initialSubcategories) && initialSubcategories.length > 0) {
      seedSubcategoriesCache(initialSubcategories);
    }
  }

  const [productsList, setProductsList] = useState(() => {
    const cached = getCachedProducts(objectsApiUrl, { allowStale: true });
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
        category: p.category || 'VEYN-OBJECTS',
        subCategory: p.subCategory || '',
        fit: p.fit || '',
        swipeCategory: p.swipeCategory || '',
        isObject: p.isObject !== false,
        price: p.price,
        comparePrice: p.comparePrice,
        salePrice: p.salePrice || (p.price ? `Rs. ${p.price.toLocaleString('en-IN')}.00` : ''),
        regularPrice: p.regularPrice || (p.comparePrice ? `Rs. ${p.comparePrice.toLocaleString('en-IN')}.00` : ''),
        badge: getEffectiveProductBadge(p),
        publishedAt: p.publishedAt || null,
        images: p.images && p.images.length > 0 ? p.images : ['/images/hero/hero-card-3.jpg'],
        thumbnail: p.thumbnail || (p.images && p.images[0]) || '/images/hero/hero-card-3.jpg',
        availableSizes: p.availableSizes && p.availableSizes.length > 0 ? p.availableSizes : ['ONE SIZE'],
        ...extractProductInventoryFields(p),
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
  const [isLoading, setIsLoading] = useState(() => {
    const cached = getCachedProducts(objectsApiUrl, { allowStale: true });
    const hasSeed = Array.isArray(initialProducts) && initialProducts.length > 0;
    return (!cached || cached.length === 0) && !hasSeed;
  });

  useEffect(() => {
    if (Array.isArray(initialProducts) && initialProducts.length > 0) {
      seedProductsCache(objectsApiUrl, initialProducts);
    }
  }, [objectsApiUrl, initialProducts]);

  // Category filter state synced directly with URL ?category=... (eliminates 1-frame stale state & flashing)
  const categoryParam = searchParams ? searchParams.get('category')?.toLowerCase().trim() || '' : '';
  const activeCategoryTab = (categoryParam && categoryParam !== 'all') ? categoryParam : 'all';
  const searchQueryString = searchParams ? searchParams.toString() : '';
  const listingUrlKey = normalizeFullUrlKey(
    searchQueryString ? `/collections/objects-drops?${searchQueryString}` : '/collections/objects-drops'
  );

  const initialRestoredUiRef = useRef(undefined);
  if (initialRestoredUiRef.current === undefined) {
    initialRestoredUiRef.current = isListingHistoryRestoreActive(listingUrlKey)
      ? getRestoredListingUiState(listingUrlKey)
      : null;
  }
  const initialRestoredUi = initialRestoredUiRef.current;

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
    typeof initialRestoredUi?.sortBy === 'string' ? initialRestoredUi.sortBy : 'featured'
  );
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [desktopColumns, setDesktopColumns] = useState(() =>
    initialRestoredUi?.desktopColumns === '2' || initialRestoredUi?.desktopColumns === '4'
      ? initialRestoredUi.desktopColumns
      : '4'
  );
  const [mobileColumns, setMobileColumns] = useState(() =>
    initialRestoredUi?.mobileColumns === '1' || initialRestoredUi?.mobileColumns === '2'
      ? initialRestoredUi.mobileColumns
      : '2'
  );
  const [displayCount, setDisplayCount] = useState(() =>
    typeof initialRestoredUi?.displayCount === 'number' && initialRestoredUi.displayCount >= 60
      ? initialRestoredUi.displayCount
      : 60
  );
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const prevLayoutUrlKeyRef = useRef(listingUrlKey);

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
      const nextSort = typeof restored?.sortBy === 'string' ? restored.sortBy : 'featured';
      const nextDesktopCols =
        restored?.desktopColumns === '2' || restored?.desktopColumns === '4' ? restored.desktopColumns : '4';
      const nextMobileCols =
        restored?.mobileColumns === '1' || restored?.mobileColumns === '2' ? restored.mobileColumns : '2';
      const nextDisplayCount =
        typeof restored?.displayCount === 'number' && restored.displayCount >= 60 ? restored.displayCount : 60;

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

  const dropdownRef = useRef(null);
  const sentinelRef = useRef(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Fetch dynamic subcategories from backend to ensure all configured categories are available in filters
  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();

    const fetchSubcategories = async () => {
      try {
        const data = await fetchSubcategoriesCached({ signal: controller.signal });
        if (isMounted && Array.isArray(data)) {
          setDynamicSubcategories(data);
        }
      } catch (err) {
        // Silently preserve state on network glitch
      }
    };

    fetchSubcategories();
    return () => {
      isMounted = false;
      controller.abort();
    };
  }, []);

  // Fetch dynamic products from backend API with timeout, retry, and deduplication
  useEffect(() => {
    let isMounted = true;
    const abortController = new AbortController();

    const loadProducts = async () => {
      if (reloadKey > 0 || productsList.length === 0) {
        setIsLoading(true);
      }
      setFetchError(null);

      try {
        const data = await fetchProductsWithRetry(objectsApiUrl, {
          timeoutMs: 12000,
          maxAttempts: 4,
          backoffDelays: [1000, 2000, 3000],
          forceRefresh: reloadKey > 0,
          retryOnEmpty: true,
          signal: abortController.signal,
          fallbackUrl: `https://api.veyncore.in/api/products?category=VEYN-OBJECTS&limit=100&view=cards`,
        });

        if (isMounted) {
          if (Array.isArray(data) && data.length > 0) {
            const mapped = data.map((p) => ({
              id: p._id || p.id,
              title: p.title,
              handle: p.handle,
              category: p.category || 'VEYN-OBJECTS',
              subCategory: p.subCategory || '',
              fit: p.fit || '',
              swipeCategory: p.swipeCategory || '',
              isObject: p.isObject !== false,
              price: p.price,
              comparePrice: p.comparePrice,
              salePrice: p.salePrice || (p.price ? `Rs. ${p.price.toLocaleString('en-IN')}.00` : ''),
              regularPrice: p.regularPrice || (p.comparePrice ? `Rs. ${p.comparePrice.toLocaleString('en-IN')}.00` : ''),
              badge: getEffectiveProductBadge(p),
              publishedAt: p.publishedAt || null,
              images: p.images && p.images.length > 0 ? p.images : ['/images/hero/hero-card-3.jpg'],
              thumbnail: p.thumbnail || (p.images && p.images[0]) || '/images/hero/hero-card-3.jpg',
              availableSizes: p.availableSizes && p.availableSizes.length > 0 ? p.availableSizes : ['ONE SIZE'],
              ...extractProductInventoryFields(p),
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
              console.warn('[ObjectsAllDrops] Retrying products load after shared abort...');
              setReloadKey((prev) => prev + 1);
            }
          } else {
            console.warn('[ObjectsAllDrops] Failed to load products after all retries:', err.message);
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
  }, [reloadKey, objectsApiUrl]);


  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setActiveDropdown(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Body scroll lock on mobile drawer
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

  const handleTabChange = (catId) => {
    const cleanId = (catId || '').toLowerCase().trim();
    const targetCat = (!cleanId || cleanId === 'all') ? 'all' : cleanId;

    if (targetCat !== (activeCategoryTab || 'all')) {
      if (targetCat === 'all') {
        router.push('/collections/objects-drops');
      } else {
        router.push(`/collections/objects-drops?category=${cleanId}`);
      }
    }
  };

  const toggleDropdown = (name) => {
    setActiveDropdown((prev) => (prev === name ? null : name));
  };

  const handleAvailabilityToggle = (value) => {
    setSelectedAvailability((prev) =>
      prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]
    );
    setDisplayCount(60);
    setActiveDropdown(null);
  };

  const handleResetFilters = () => {
    setSelectedAvailability([]);
    setMinPrice('');
    setMaxPrice('');
    setSortBy('featured');
    setDisplayCount(60);
    if (searchParams && searchParams.toString()) {
      router.push('/collections/objects-drops');
    }
  };

  const hasActiveFilters =
    selectedAvailability.length > 0 ||
    minPrice !== '' ||
    maxPrice !== '' ||
    sortBy !== 'featured' ||
    activeCategoryTab !== 'all';

  // Available stock counts within current category context
  const categoryProducts = useMemo(() => {
    if (activeCategoryTab && activeCategoryTab !== 'all') {
      return productsList.filter((p) => matchProductCategory(p, activeCategoryTab));
    }
    return productsList;
  }, [productsList, activeCategoryTab]);

  const inStockCount = useMemo(() => {
    return categoryProducts.filter((p) => p.inStock).length;
  }, [categoryProducts]);

  const outOfStockCount = useMemo(() => {
    return categoryProducts.filter((p) => !p.inStock).length;
  }, [categoryProducts]);

  // Filtered & Sorted Objects
  const filteredProducts = useMemo(() => {
    let result = [...productsList];

    // Filter by category tab using unified matching utility
    if (activeCategoryTab && activeCategoryTab !== 'all') {
      result = result.filter((p) => matchProductCategory(p, activeCategoryTab));
    }

    // Filter by availability
    if (selectedAvailability.length > 0) {
      if (selectedAvailability.includes('in-stock') && !selectedAvailability.includes('out-of-stock')) {
        result = result.filter((p) => p.inStock);
      } else if (selectedAvailability.includes('out-of-stock') && !selectedAvailability.includes('in-stock')) {
        result = result.filter((p) => !p.inStock);
      }
    }

    // Filter by search query if specified (e.g. ?search=... or ?q=...)
    const searchParam = searchParams ? (searchParams.get('search') || searchParams.get('q'))?.toLowerCase().trim() : null;
    if (searchParam) {
      result = result.filter((p) => {
        const titleMatch = (p.title || '').toLowerCase().includes(searchParam);
        const subCatMatch = (p.subCategory || '').toLowerCase().includes(searchParam);
        return titleMatch || subCatMatch;
      });
    }

    // Filter by badge if specified (e.g. ?badge=new)
    const badgeParam = searchParams ? searchParams.get('badge')?.toLowerCase() : null;
    if (badgeParam === 'new') {
      result = result.filter((p) => getEffectiveProductBadge(p) === 'NEW');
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
      case 'featured':
      default:
        // Keep original curated drop order
        break;
    }

    return result;
  }, [productsList, activeCategoryTab, selectedAvailability, minPrice, maxPrice, sortBy, searchParams, launchSaleLookup]);

  // Automated Infinite Scroll / Lazy Loading via IntersectionObserver matching AllDrops
  useEffect(() => {
    if (displayCount >= filteredProducts.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const firstEntry = entries[0];
        if (firstEntry && firstEntry.isIntersecting && !isLoadingMore) {
          setIsLoadingMore(true);
          setTimeout(() => {
            setDisplayCount((prev) => Math.min(prev + 12, filteredProducts.length));
            setIsLoadingMore(false);
          }, 250);
        }
      },
      {
        root: null,
        rootMargin: '250px',
        threshold: 0.05,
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
    SORT_OPTIONS.find((opt) => opt.value === sortBy)?.label || 'Featured';

  // Dynamic Category Extraction from real products for Objects
  const dynamicObjectCategories = useMemo(() => {
    const map = new Map();

    // 1. Seed with ALL
    map.set('all', {
      id: 'all',
      label: 'ALL',
      count: productsList.length,
    });

    // 2. Add dynamic categories directly from real products
    productsList.forEach((p) => {
      const candidates = [p.subCategory, p.swipeCategory, p.fit].filter(Boolean);
      candidates.forEach((cand) => {
        const sub = String(cand).trim();
        if (sub) {
          const key = sub.toLowerCase();
          if (key !== 'all' && !map.has(key)) {
            map.set(key, {
              id: key,
              label: sub.toUpperCase(),
              count: 0,
            });
          }
        }
      });
    });

    // 2b. Add dynamic subcategories configured in backend / admin
    (dynamicSubcategories || [])
      .filter((s) => s.mainCategory === 'VEYN-OBJECTS' && s.active !== false)
      .forEach((sub) => {
        const key = (sub.id || sub.label || '').toLowerCase().trim();
        if (key && key !== 'home' && key !== 'all-drops' && key !== 'all' && !map.has(key)) {
          map.set(key, {
            id: key,
            label: (sub.label || key).toUpperCase().trim(),
            count: 0,
          });
        }
      });

    // 3. Exact matching counts using robust matching utility
    const entries = Array.from(map.values());
    entries.forEach((cat) => {
      if (cat.id === 'all') {
        cat.count = productsList.length;
        return;
      }
      cat.count = productsList.filter((p) => matchProductCategory(p, cat.id)).length;
    });

    // Only return categories that actually have products (or currently active)
    return entries.filter(
      (cat) => cat.id === 'all' || cat.count > 0 || (activeCategoryTab && activeCategoryTab === cat.id)
    );
  }, [productsList, dynamicSubcategories, activeCategoryTab]);

  const badgeParam = searchParams ? searchParams.get('badge')?.toLowerCase() : null;
  const isNewDrops = badgeParam === 'new';

  // Reset scroll to top only when switching between subcategories on this listing page
  const subcategoryScrollKey = `${activeCategoryTab}::${badgeParam || ''}`;
  const prevSubcategoryScrollKeyRef = useRef(subcategoryScrollKey);

  useEffect(() => {
    if (prevSubcategoryScrollKeyRef.current === subcategoryScrollKey) return;
    prevSubcategoryScrollKeyRef.current = subcategoryScrollKey;

    if (!isActiveScrollRestorationPending() && typeof window !== 'undefined' && window.scrollY > 0) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
  }, [subcategoryScrollKey]);

  const activeCategoryLabel = useMemo(() => {
    if (activeCategoryTab && activeCategoryTab !== 'all') {
      const match = dynamicObjectCategories.find(
        (c) =>
          c.id === activeCategoryTab ||
          matchProductCategory({ subCategory: c.label, fit: c.id }, activeCategoryTab)
      );
      return match ? match.label : activeCategoryTab.toUpperCase();
    }
    if (isNewDrops) return 'NEW DROPS';
    return '';
  }, [activeCategoryTab, dynamicObjectCategories, isNewDrops]);

  return (
    <section className="obj-all">
      <div className="obj-all__container">
        {/* Filter and Control Bar */}
        <div className="obj-all__controls" ref={dropdownRef}>
          {/* Desktop Filter Dropdowns */}
          <div className="obj-all__desktop-filters">
            {/* Category Filter Dropdown */}
            <div className="obj-all__filter-dropdown">
              <button
                type="button"
                className={`obj-all__filter-trigger ${
                  activeCategoryTab && activeCategoryTab !== 'all'
                    ? 'obj-all__filter-trigger--active'
                    : ''
                }`}
                onClick={() => toggleDropdown('category')}
                aria-expanded={activeDropdown === 'category'}
              >
                <span>Category</span>
                {activeCategoryTab && activeCategoryTab !== 'all' && (
                  <span className="obj-all__filter-count">
                    ({activeCategoryLabel})
                  </span>
                )}
                <svg
                  className={`obj-all__chevron ${
                    activeDropdown === 'category' ? 'obj-all__chevron--open' : ''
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
                <div className="obj-all__popover">
                  <div className="obj-all__popover-header">
                    <span>Category</span>
                    {activeCategoryTab && activeCategoryTab !== 'all' && (
                      <button
                        type="button"
                        className="obj-all__popover-reset"
                        onClick={() => {
                          handleTabChange('all');
                          setActiveDropdown(null);
                        }}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="obj-all__popover-body">
                    {dynamicObjectCategories.map((cat) => {
                      const isCatActive =
                        cat.id === 'all'
                          ? !activeCategoryTab || activeCategoryTab === 'all'
                          : activeCategoryTab === cat.id;

                      return (
                        <label key={cat.id} className="obj-all__checkbox-label">
                          <input
                            type="radio"
                            name="desktop-obj-category"
                            checked={isCatActive}
                            onChange={() => {
                              handleTabChange(cat.id);
                              setActiveDropdown(null);
                            }}
                            className="obj-all__checkbox-input"
                          />
                          <span className="obj-all__checkbox-custom" />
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
            <div className="obj-all__filter-dropdown">
              <button
                type="button"
                className={`obj-all__filter-trigger ${
                  selectedAvailability.length > 0 ? 'obj-all__filter-trigger--active' : ''
                }`}
                onClick={() => toggleDropdown('availability')}
                aria-expanded={activeDropdown === 'availability'}
              >
                <span>Availability</span>
                {selectedAvailability.length > 0 && (
                  <span className="obj-all__filter-count">({selectedAvailability.length})</span>
                )}
                <svg
                  className={`obj-all__chevron ${
                    activeDropdown === 'availability' ? 'obj-all__chevron--open' : ''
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
                <div className="obj-all__popover">
                  <div className="obj-all__popover-header">
                    <span>Availability</span>
                    {selectedAvailability.length > 0 && (
                      <button
                        type="button"
                        className="obj-all__popover-reset"
                        onClick={() => {
                          setSelectedAvailability([]);
                          setActiveDropdown(null);
                        }}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="obj-all__popover-body">
                    <label className="obj-all__checkbox-label">
                      <input
                        type="checkbox"
                        checked={selectedAvailability.includes('in-stock')}
                        onChange={() => handleAvailabilityToggle('in-stock')}
                        className="obj-all__checkbox-input"
                      />
                      <span className="obj-all__checkbox-custom" />
                      <span>In stock ({inStockCount})</span>
                    </label>
                    <label className="obj-all__checkbox-label">
                      <input
                        type="checkbox"
                        checked={selectedAvailability.includes('out-of-stock')}
                        onChange={() => handleAvailabilityToggle('out-of-stock')}
                        className="obj-all__checkbox-input"
                      />
                      <span className="obj-all__checkbox-custom" />
                      <span>Out of stock ({outOfStockCount})</span>
                    </label>
                  </div>
                </div>
              )}
            </div>

            {/* Price Filter */}
            <div className="obj-all__filter-dropdown">
              <button
                type="button"
                className={`obj-all__filter-trigger ${
                  minPrice !== '' || maxPrice !== '' ? 'obj-all__filter-trigger--active' : ''
                }`}
                onClick={() => toggleDropdown('price')}
                aria-expanded={activeDropdown === 'price'}
              >
                <span>Price</span>
                {(minPrice !== '' || maxPrice !== '') && (
                  <span className="obj-all__filter-count">(1)</span>
                )}
                <svg
                  className={`obj-all__chevron ${
                    activeDropdown === 'price' ? 'obj-all__chevron--open' : ''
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
                <div className="obj-all__popover obj-all__popover--price">
                  <div className="obj-all__popover-header">
                    <span>Highest price: Rs. 2,699.00</span>
                    {(minPrice !== '' || maxPrice !== '') && (
                      <button
                        type="button"
                        className="obj-all__popover-reset"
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
                  <div className="obj-all__price-inputs">
                    <div className="obj-all__price-field">
                      <span className="obj-all__price-prefix">₹</span>
                      <input
                        type="number"
                        placeholder="0"
                        value={minPrice}
                        onChange={(e) => setMinPrice(e.target.value)}
                        className="obj-all__input"
                        aria-label="Minimum price"
                      />
                    </div>
                    <span className="obj-all__price-separator">to</span>
                    <div className="obj-all__price-field">
                      <span className="obj-all__price-prefix">₹</span>
                      <input
                        type="number"
                        placeholder="2,700"
                        value={maxPrice}
                        onChange={(e) => setMaxPrice(e.target.value)}
                        className="obj-all__input"
                        aria-label="Maximum price"
                      />
                    </div>
                  </div>
                  <div className="obj-all__popover-actions">
                    <button
                      type="button"
                      className="obj-all__popover-apply-btn"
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
                className="obj-all__clear-all-btn"
                onClick={handleResetFilters}
              >
                Clear all
              </button>
            )}
          </div>

          {/* Mobile Filter Button */}
          <div className="obj-all__mobile-trigger-wrapper">
            <button
              type="button"
              className="obj-all__mobile-trigger"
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
              {hasActiveFilters && <span className="obj-all__active-dot" />}
            </button>
          </div>

          {/* Right Controls: Sort & Grid Switcher */}
          <div className="obj-all__right-controls">
            {/* Desktop Sort Dropdown */}
            <div className="obj-all__sort-dropdown">
              <span className="obj-all__sort-label">Sort:</span>
              <button
                type="button"
                className="obj-all__sort-trigger"
                onClick={() => toggleDropdown('sort')}
                aria-expanded={activeDropdown === 'sort'}
              >
                <span>{currentSortLabel}</span>
                <svg
                  className={`obj-all__chevron ${
                    activeDropdown === 'sort' ? 'obj-all__chevron--open' : ''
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
                <div className="obj-all__popover obj-all__popover--sort">
                  <div className="obj-all__popover-body">
                    {SORT_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`obj-all__sort-option ${
                          sortBy === opt.value ? 'obj-all__sort-option--active' : ''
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
            <div className="obj-all__grid-switch obj-all__grid-switch--desktop">
              <button
                type="button"
                className={`obj-all__grid-btn ${
                  desktopColumns === '2' ? 'obj-all__grid-btn--active' : ''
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
                className={`obj-all__grid-btn ${
                  desktopColumns === '4' ? 'obj-all__grid-btn--active' : ''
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
            <div className="obj-all__grid-switch obj-all__grid-switch--mobile">
              <button
                type="button"
                className={`obj-all__grid-btn ${
                  mobileColumns === '1' ? 'obj-all__grid-btn--active' : ''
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
                className={`obj-all__grid-btn ${
                  mobileColumns === '2' ? 'obj-all__grid-btn--active' : ''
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
          <div className="obj-all__empty">
            <h2 className="obj-all__empty-title">Couldn&apos;t load objects</h2>
            <p className="obj-all__empty-text">
              We had trouble connecting to the server. Please check your connection and try again.
            </p>
            <button
              type="button"
              className="obj-all__empty-btn"
              onClick={() => {
                invalidateProductsCache(objectsApiUrl);
                setFetchError(null);
                setReloadKey((prev) => prev + 1);
              }}
            >
              Try again
            </button>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="obj-all__empty">
            <h2 className="obj-all__empty-title">Currently unavailable</h2>
            <p className="obj-all__empty-text">
              Try adjusting your category selection, price range, or availability filters.
            </p>
            <button
              type="button"
              className="obj-all__empty-btn"
              onClick={handleResetFilters}
            >
              View all drops
            </button>
          </div>
        ) : (
          <>
            <div
              className={`obj-all__grid obj-all__grid--${desktopColumns}col obj-all__grid--m${mobileColumns}col`}
            >
              {filteredProducts.slice(0, displayCount).map((product, idx) => (
                <ObjectCardItem
                  key={product.handle || product.id}
                  product={product}
                  launchSaleLookup={launchSaleLookup}
                  initialNowMs={initialNowMs}
                  eagerImage={Boolean(initialRestoredUi) || idx < 4}
                />
              ))}
            </div>

            {/* Automated Lazy-Load Sentinel & Indicator */}
            {displayCount < filteredProducts.length && (
              <div ref={sentinelRef} className="obj-all__sentinel" style={{ height: '30px', margin: '20px 0' }}>
                {isLoadingMore && (
                  <div className="obj-all__loading-more" style={{ textAlign: 'center', fontSize: '13px', color: '#666' }}>
                    Loading more artifacts...
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Mobile Slide-Over Filter Drawer */}
      {isMobileDrawerOpen && mounted && createPortal(
        <div className="obj-all-drawer">
          <div
            className="obj-all-drawer__backdrop"
            onClick={() => setIsMobileDrawerOpen(false)}
          />
          <div className="obj-all-drawer__content">
            <div className="obj-all-drawer__header">
              <h2 className="obj-all-drawer__title">Filters & Sort</h2>
              <button
                type="button"
                className="obj-all-drawer__close"
                onClick={() => setIsMobileDrawerOpen(false)}
                aria-label="Close filters"
              >
                ✕
              </button>
            </div>

            <div className="obj-all-drawer__body">
              {/* Sort Options in Drawer */}
              <div className="obj-all-drawer__section">
                <h3 className="obj-all-drawer__section-title">Sort By</h3>
                <div className="obj-all-drawer__radio-group">
                  {SORT_OPTIONS.map((opt) => (
                    <label key={opt.value} className="obj-all-drawer__radio-label">
                      <input
                        type="radio"
                        name="sort-mobile"
                        value={opt.value}
                        checked={sortBy === opt.value}
                        onChange={(e) => setSortBy(e.target.value)}
                        className="obj-all-drawer__radio-input"
                      />
                      <span className="obj-all-drawer__radio-custom" />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Availability Filter in Drawer */}
              <div className="obj-all-drawer__section">
                <h3 className="obj-all-drawer__section-title">Availability</h3>
                <div className="obj-all-drawer__checkbox-group">
                  <label className="obj-all-drawer__checkbox-label">
                    <input
                      type="checkbox"
                      checked={selectedAvailability.includes('in-stock')}
                      onChange={() => handleAvailabilityToggle('in-stock')}
                      className="obj-all-drawer__checkbox-input"
                    />
                    <span className="obj-all-drawer__checkbox-custom" />
                    <span>In stock ({inStockCount})</span>
                  </label>
                  <label className="obj-all-drawer__checkbox-label">
                    <input
                      type="checkbox"
                      checked={selectedAvailability.includes('out-of-stock')}
                      onChange={() => handleAvailabilityToggle('out-of-stock')}
                      className="obj-all-drawer__checkbox-input"
                    />
                    <span className="obj-all-drawer__checkbox-custom" />
                    <span>Out of stock ({outOfStockCount})</span>
                  </label>
                </div>
              </div>

              {/* Price Filter in Drawer */}
              <div className="obj-all-drawer__section">
                <h3 className="obj-all-drawer__section-title">Price Range</h3>
                <div className="obj-all__price-inputs">
                  <div className="obj-all__price-field">
                    <span className="obj-all__price-prefix">₹</span>
                    <input
                      type="number"
                      placeholder="0"
                      value={minPrice}
                      onChange={(e) => setMinPrice(e.target.value)}
                      className="obj-all__input"
                    />
                  </div>
                  <span className="obj-all__price-separator">to</span>
                  <div className="obj-all__price-field">
                    <span className="obj-all__price-prefix">₹</span>
                    <input
                      type="number"
                      placeholder="2,700"
                      value={maxPrice}
                      onChange={(e) => setMaxPrice(e.target.value)}
                      className="obj-all__input"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Drawer Footer Actions */}
            <div className="obj-all-drawer__footer">
              <button
                type="button"
                className="obj-all-drawer__reset-btn"
                onClick={handleResetFilters}
              >
                Clear all
              </button>
              <button
                type="button"
                className="obj-all-drawer__apply-btn"
                onClick={() => setIsMobileDrawerOpen(false)}
              >
                See {filteredProducts.length} {filteredProducts.length === 1 ? 'item' : 'items'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </section>
  );
}

export function ObjectsAllDropsSkeleton() {
  return (
    <section className="obj-all">
      <div className="obj-all__container">
        <div className="obj-all__grid obj-all__grid--4col obj-all__grid--m2col">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map((n) => (
            <div key={n} className="obj-drop-card obj-drop-card--skeleton">
              <div className="obj-drop-card__gallery" style={{ aspectRatio: '3 / 4' }} />
              <div className="obj-drop-card__details" style={{ padding: '12px 2px' }}>
                <div style={{ width: '70%', height: '14px', background: '#f3f3f3', borderRadius: '2px', marginBottom: '6px' }} />
                <div style={{ width: '40%', height: '12px', background: '#f3f3f3', borderRadius: '2px' }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function ObjectsAllDrops({
  initialProducts = null,
  initialLaunchSales = null,
  initialNowMs = null,
  initialSubcategories = null,
}) {
  return (
    <Suspense fallback={<ObjectsAllDropsSkeleton />}>
      <ObjectsAllDropsContent
        initialProducts={initialProducts}
        initialLaunchSales={initialLaunchSales}
        initialNowMs={initialNowMs}
        initialSubcategories={initialSubcategories}
      />
    </Suspense>
  );
}
