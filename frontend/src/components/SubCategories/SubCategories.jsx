'use client';

import React, { useState, useRef, useEffect, useMemo, useCallback, Suspense } from 'react';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { API_BASE_URL } from '@/lib/constants';
import { matchProductCategory, toCategorySlug } from '@/lib/categoryFilterUtils';
import { fetchProductsWithRetry } from '@/lib/productsApi';
import {
  fetchSubcategoriesCached,
  getCachedSubcategoriesList,
  invalidateSubcategoriesCacheEntry,
  seedSubcategoriesCache,
} from '@/lib/siteContentCache';
import { prefetchRouteOnHover, prefetchRouteOnIntent } from '@/lib/routePrefetch';
import './SubCategories.css';

const BASE_SELECTS_NAV = [
  { id: 'home', label: 'HOME', href: '/' },
  { id: 'all-drops', label: 'ALL DROPS', href: '/collections/all-drops' },
  { id: 'launch-sale', label: 'LAUNCH SALE ⚡️', href: '/collections/launch-sale', mainCategory: 'VEYN-SELECTS', active: true, isGlow: true },
];

const BASE_OBJECTS_NAV = [
  { id: 'home', label: 'HOME', href: '/veyn-objects' },
  { id: 'all-drops', label: 'ALL DROPS', href: '/collections/objects-drops' },
];

const LEGACY_STATIC_CATEGORIES = new Set([
  'denims', 'cargo', 'baggy', 'bootcut', 'wide', 'straight', 'tops', 'accessories',
  'bags', 'chains', 'headwear', 'hardware'
]);

// Normalization helper for labels (accessible everywhere)
const norm = (str = '') =>
  String(str)
    .toUpperCase()
    .replace(/⚡|⚡️/g, '')
    .trim();

// Normalization helper for slugs / IDs (accessible everywhere)
const toSlug = (str = '') =>
  norm(str)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');

// Module-level in-memory cache and in-flight deduplication for subcategories
const SUBCATEGORIES_CACHE_TTL_MS = 60 * 1000;
const SUBCATEGORIES_VERSION_KEY = 'veyncore_subcategories_version';
const SUBCATEGORIES_SYNC_CHANNEL = 'veyncore_subcategories_sync';
const SUBCATEGORIES_UPDATED_EVENT = 'veyncore:subcategories-updated';

let cachedSubcategories = null;
let cachedSubcategoriesTimestamp = 0;
let cachedSubcategoriesVersion = null;
let subcategoriesInFlight = null;
let hasSubcategoriesHydrated = false;

function getStoredSubcategoriesVersion() {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(SUBCATEGORIES_VERSION_KEY) || '';
  } catch (_) {
    return '';
  }
}

export function invalidateSubcategoriesCache(updatedItems = null) {
  const nextVersion = String(Date.now());
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SUBCATEGORIES_VERSION_KEY, nextVersion);
    } catch (_) {}
  }

  subcategoriesInFlight = null;
  invalidateSubcategoriesCacheEntry();
  if (Array.isArray(updatedItems)) {
    const activeItems = updatedItems.filter((item) => item && item.active !== false);
    cachedSubcategories = activeItems;
    cachedSubcategoriesTimestamp = Date.now();
    cachedSubcategoriesVersion = nextVersion;
  } else {
    cachedSubcategories = null;
    cachedSubcategoriesTimestamp = 0;
    cachedSubcategoriesVersion = nextVersion;
  }

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent(SUBCATEGORIES_UPDATED_EVENT, {
          detail: {
            version: nextVersion,
            data: Array.isArray(updatedItems) ? updatedItems : null,
          },
        })
      );
    } catch (_) {}

    if (typeof window.BroadcastChannel === 'function') {
      try {
        const channel = new window.BroadcastChannel(SUBCATEGORIES_SYNC_CHANNEL);
        channel.postMessage({
          version: nextVersion,
          data: Array.isArray(updatedItems) ? updatedItems : null,
        });
        channel.close();
      } catch (_) {}
    }
  }
}

function getValidCachedSubcategories() {
  if (!Array.isArray(cachedSubcategories) || cachedSubcategories.length === 0) {
    return null;
  }
  if (Date.now() - cachedSubcategoriesTimestamp > SUBCATEGORIES_CACHE_TTL_MS) {
    return null;
  }
  const storedVersion = getStoredSubcategoriesVersion();
  if (storedVersion && storedVersion !== (cachedSubcategoriesVersion || '')) {
    return null;
  }
  return cachedSubcategories;
}

function areSubcategoryListsEqual(a = [], b = []) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (
      a[i].id !== b[i].id ||
      a[i].label !== b[i].label ||
      a[i].href !== b[i].href ||
      a[i].mainCategory !== b[i].mainCategory ||
      a[i].sortOrder !== b[i].sortOrder ||
      a[i].active !== b[i].active ||
      a[i].isGlow !== b[i].isGlow
    ) {
      return false;
    }
  }
  return true;
}

function fetchSubcategoriesData({ force = false } = {}) {
  const storeVersion = getStoredSubcategoriesVersion();
  return fetchSubcategoriesCached({
    versionKey: storeVersion,
    forceRefresh: force,
  }).then((data) => {
    if (Array.isArray(data) && data.length > 0) {
      cachedSubcategories = data;
      cachedSubcategoriesTimestamp = Date.now();
      cachedSubcategoriesVersion = getStoredSubcategoriesVersion();
    }
    return Array.isArray(data) ? data : cachedSubcategories || [];
  });
}

function SubCategoriesInner({
  activeMainCategory = 'VEYN-SELECTS',
  canFetchSecondary = true,
  initialSubcategories = null,
  inSlot = false,
  isVisible = true,
}) {
  const ssrSubcategories =
    Array.isArray(initialSubcategories) && initialSubcategories.length > 0 ? initialSubcategories : null;
  if (typeof window !== 'undefined' && ssrSubcategories) {
    const activeSsr = ssrSubcategories.filter((item) => item && item.active !== false);
    if (activeSsr.length > 0 && (!Array.isArray(cachedSubcategories) || cachedSubcategories.length === 0)) {
      cachedSubcategories = activeSsr;
      cachedSubcategoriesTimestamp = Date.now();
      cachedSubcategoriesVersion = getStoredSubcategoriesVersion();
      seedSubcategoriesCache(activeSsr, cachedSubcategoriesVersion);
    }
  }

  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [dynamicSubcategories, setDynamicSubcategories] = useState(() => {
    if (ssrSubcategories) {
      return ssrSubcategories.filter((item) => item && item.active !== false);
    }
    if (Array.isArray(cachedSubcategories) && cachedSubcategories.length > 0) {
      return cachedSubcategories;
    }
    const sharedCached =
      typeof window !== 'undefined'
        ? getCachedSubcategoriesList(getStoredSubcategoriesVersion(), { allowStale: true })
        : null;
    if (Array.isArray(sharedCached) && sharedCached.length > 0) {
      return sharedCached.filter((item) => item && item.active !== false);
    }
    return [];
  });
  const [productCatalog, setProductCatalog] = useState([]);
  const [isLoading, setIsLoading] = useState(() => {
    if (ssrSubcategories && ssrSubcategories.length > 0) return false;
    if (Array.isArray(cachedSubcategories) && cachedSubcategories.length > 0) return false;
    const sharedCached =
      typeof window !== 'undefined'
        ? getCachedSubcategoriesList(getStoredSubcategoriesVersion(), { allowStale: true })
        : null;
    return !(Array.isArray(sharedCached) && sharedCached.length > 0);
  });

  const containerRef = useRef(null);
  const activeTabRef = useRef(null);
  const prevMainCategoryRef = useRef(activeMainCategory);

  // Prefetch only primary storefront switch routes after initial paint settles cleanly
  useEffect(() => {
    if (router && typeof router.prefetch === 'function') {
      const timer = setTimeout(() => {
        if (pathname !== '/') router.prefetch('/');
        if (pathname !== '/veyn-objects') router.prefetch('/veyn-objects');
      }, 900);
      return () => clearTimeout(timer);
    }
  }, [router, pathname]);

  // Fetch dynamic subcategories with version-aware cache invalidation & live cross-tab sync
  useEffect(() => {
    hasSubcategoriesHydrated = true;
    let isMounted = true;

    const applySubcategoriesData = (list) => {
      if (!isMounted || !Array.isArray(list)) return;
      const activeList = list.filter((item) => item && item.active !== false);
      if (activeList.length > 0 || list.length === 0) {
        setDynamicSubcategories((prev) => (areSubcategoryListsEqual(prev, activeList) ? prev : activeList));
      }
    };

    const loadSubcategories = async ({ force = false, silent = false } = {}) => {
      try {
        const data = await fetchSubcategoriesData({ force });
        applySubcategoriesData(data);
      } finally {
        if (isMounted && !silent) {
          setIsLoading(false);
        }
      }
    };

    const freshCached = getValidCachedSubcategories();
    if (freshCached) {
      applySubcategoriesData(freshCached);
      setIsLoading(false);
      // Silently revalidate after Hero settles only once cache ages past initial paint window
      if (canFetchSecondary && Date.now() - cachedSubcategoriesTimestamp > 15000) {
        loadSubcategories({ force: true, silent: true });
      }
    } else {
      // Never block initial subcategory navigation behind Hero image load on cold/uncached routes
      loadSubcategories({ force: Boolean(cachedSubcategoriesVersion || getStoredSubcategoriesVersion()) });
    }

    const handleSyncSignal = (incomingData = null, incomingVersion = null) => {
      if (incomingVersion) {
        cachedSubcategoriesVersion = incomingVersion;
      }
      if (Array.isArray(incomingData)) {
        const activeItems = incomingData.filter((item) => item && item.active !== false);
        cachedSubcategories = activeItems;
        cachedSubcategoriesTimestamp = Date.now();
        applySubcategoriesData(activeItems);
        setIsLoading(false);
      }
      loadSubcategories({ force: true, silent: true });
    };

    const handleCustomUpdate = (event) => {
      handleSyncSignal(event?.detail?.data, event?.detail?.version);
    };

    const handleStorageChange = (event) => {
      if (event.key === SUBCATEGORIES_VERSION_KEY) {
        cachedSubcategories = null;
        cachedSubcategoriesTimestamp = 0;
        loadSubcategories({ force: true, silent: true });
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'hidden') return;
      const storedVersion = getStoredSubcategoriesVersion();
      if ((storedVersion && storedVersion !== cachedSubcategoriesVersion) || !getValidCachedSubcategories()) {
        loadSubcategories({ force: true, silent: true });
      }
    };

    const handlePageShow = (event) => {
      if (event.persisted || !getValidCachedSubcategories()) {
        loadSubcategories({ force: true, silent: true });
      }
    };

    window.addEventListener(SUBCATEGORIES_UPDATED_EVENT, handleCustomUpdate);
    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('pageshow', handlePageShow);

    let channel = null;
    if (typeof window.BroadcastChannel === 'function') {
      try {
        channel = new window.BroadcastChannel(SUBCATEGORIES_SYNC_CHANNEL);
        channel.onmessage = (msg) => {
          handleSyncSignal(msg?.data?.data, msg?.data?.version);
        };
      } catch (_) {}
    }

    return () => {
      isMounted = false;
      window.removeEventListener(SUBCATEGORIES_UPDATED_EVENT, handleCustomUpdate);
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('pageshow', handlePageShow);
      if (channel) {
        try {
          channel.close();
        } catch (_) {}
      }
    };
  }, [activeMainCategory, pathname, canFetchSecondary]);

  // Fallback product catalog scan: ONLY needed when Admin has not configured custom subcategories
  const hasConfiguredCustomTabsForMain = useMemo(
    () =>
      (dynamicSubcategories || []).some((sub) => {
        if (!sub || sub.active === false) return false;
        const mainCat = sub.mainCategory || 'VEYN-SELECTS';
        if (mainCat !== activeMainCategory) return false;
        const idNorm = String(sub.id || '').toLowerCase().trim();
        return idNorm !== 'home' && idNorm !== 'all-drops' && idNorm !== 'all-drops-obj';
      }),
    [dynamicSubcategories, activeMainCategory]
  );

  useEffect(() => {
    if (!canFetchSecondary || isLoading || hasConfiguredCustomTabsForMain) return undefined;
    let isMounted = true;
    const abortController = new AbortController();

    const fetchCatalog = async () => {
      try {
        const viewSuffix = activeMainCategory === 'VEYN-OBJECTS' ? '&view=cards' : '';
        const query = `category=${activeMainCategory}&limit=100${viewSuffix}`;
        const url = `${API_BASE_URL}/api/products?${query}`;
        const data = await fetchProductsWithRetry(url, {
          signal: abortController.signal,
          fallbackUrl: `https://api.veyncore.in/api/products?${query}`,
        });
        if (isMounted && Array.isArray(data) && data.length > 0) {
          setProductCatalog(data);
        }
      } catch (err) {
        // Silently continue
      }
    };

    fetchCatalog();
    return () => {
      isMounted = false;
      abortController.abort();
    };
  }, [activeMainCategory, canFetchSecondary, isLoading, hasConfiguredCustomTabsForMain]);

  const subcategories = useMemo(() => {
    const isObjects = activeMainCategory === 'VEYN-OBJECTS';
    const baseNav = isObjects ? BASE_OBJECTS_NAV : BASE_SELECTS_NAV;

    const result = [];
    const seenLabels = new Set();
    const seenIds = new Set();
    const seenSlugs = new Set();

    const addUnique = (item) => {
      if (!item) return;
      const labelNorm = norm(item.label);
      const idNorm = (item.id || toSlug(item.label)).toLowerCase().trim();
      const slugNorm = toCategorySlug(item.label || item.id);

      // Filter out any legacy or unwanted ALL OBJECTS
      if (labelNorm === 'ALL OBJECTS' || idNorm === 'obj-all') {
        return;
      }

      // Skip if already in list by normalized label, ID, or unified category slug
      if (
        seenLabels.has(labelNorm) ||
        seenIds.has(idNorm) ||
        (slugNorm && seenSlugs.has(slugNorm))
      ) {
        return;
      }

      seenLabels.add(labelNorm);
      seenIds.add(idNorm);
      if (slugNorm) seenSlugs.add(slugNorm);
      result.push(item);
    };

    // 1. Dynamic subcategories configured in backend / admin, strictly sorted by ascending numeric sortOrder
    const getLockedTier = (item) => {
      const idNorm = String(item?.id || '').toLowerCase().trim();
      const labelNorm = norm(item?.label || '');
      if (idNorm === 'home' || labelNorm === 'HOME') return 1;
      if (idNorm === 'all-drops' || idNorm === 'all-drops-obj' || labelNorm === 'ALL DROPS') return 2;
      return 3;
    };

    const getSortOrderNum = (item) => {
      if (item?.sortOrder === '' || item?.sortOrder === null || item?.sortOrder === undefined) {
        return Number.MAX_SAFE_INTEGER;
      }
      const num = Number(item.sortOrder);
      return Number.isFinite(num) ? num : Number.MAX_SAFE_INTEGER;
    };

    const sortedAdminItems = (dynamicSubcategories || [])
      .filter(
        (sub) =>
          (sub.mainCategory || 'VEYN-SELECTS') === activeMainCategory &&
          sub.active !== false
      )
      .map((item, idx) => ({ item, idx }))
      .sort((a, b) => {
        const tierDiff = getLockedTier(a.item) - getLockedTier(b.item);
        if (tierDiff !== 0) return tierDiff;
        const diff = getSortOrderNum(a.item) - getSortOrderNum(b.item);
        return diff !== 0 ? diff : a.idx - b.idx;
      })
      .map(({ item }) => item);

    // 2. Lock HOME at position 1 and ALL DROPS at position 2 independently per mainCategory
    const adminHome = sortedAdminItems.find((item) => getLockedTier(item) === 1);
    const baseHome = baseNav.find((base) => getLockedTier(base) === 1);
    if (adminHome || baseHome) {
      addUnique(adminHome || baseHome);
    }

    const adminAllDrops = sortedAdminItems.find((item) => getLockedTier(item) === 2);
    const baseAllDrops = baseNav.find((base) => getLockedTier(base) === 2);
    if (adminAllDrops || baseAllDrops) {
      addUnique(adminAllDrops || baseAllDrops);
    }

    // 3. Remaining categories (position 3+) in exact ascending Admin sortOrder
    const remainingAdminItems = sortedAdminItems.filter((item) => getLockedTier(item) === 3);
    const remainingLabels = new Set(remainingAdminItems.map((item) => norm(item.label)));
    const remainingIds = new Set(
      remainingAdminItems.map((item) => (item.id || toSlug(item.label)).toLowerCase().trim())
    );
    const remainingSlugs = new Set(
      remainingAdminItems.map((item) => toCategorySlug(item.label || item.id)).filter(Boolean)
    );

    // Preserve fallback essential base tab (e.g. LAUNCH SALE) only if Admin has not configured custom tabs for this main category
    const hasConfiguredAdminForMain = (dynamicSubcategories || []).some(
      (sub) => (sub.mainCategory || 'VEYN-SELECTS') === activeMainCategory
    );
    if (!hasConfiguredAdminForMain) {
      baseNav
        .filter((base) => getLockedTier(base) === 3)
        .forEach((base) => {
          const bLabel = norm(base.label);
          const bId = (base.id || toSlug(base.label)).toLowerCase().trim();
          const bSlug = toCategorySlug(base.label || base.id);
          const isConfigured =
            remainingLabels.has(bLabel) ||
            remainingIds.has(bId) ||
            (bSlug && remainingSlugs.has(bSlug));
          if (!isConfigured) {
            addUnique(base);
          }
        });
    }

    remainingAdminItems.forEach((item) => addUnique(item));

    // 3. Dynamically append any categories from real products only after dynamic subcategories finish loading
    if (!isLoading) {
      const dropsPage = isObjects ? '/collections/objects-drops' : '/collections/all-drops';
      const counts = {};

      productCatalog.forEach((p) => {
        const pCat = p.category || 'VEYN-SELECTS';
        if (pCat === activeMainCategory) {
          const candidates = [p.subCategory, p.fit, p.swipeCategory].filter(Boolean);
          candidates.forEach((cand) => {
            const catName = String(cand).trim();
            if (catName) {
              const key = toSlug(catName);
              const labelNorm = norm(catName);
              const slugNorm = toCategorySlug(catName);
              if (!seenLabels.has(labelNorm) && !seenIds.has(key) && !seenSlugs.has(slugNorm)) {
                counts[key] = counts[key] || { count: 0, label: labelNorm };
                counts[key].count += 1;
              }
            }
          });
        }
      });

      Object.keys(counts)
        .sort((a, b) => counts[b].count - counts[a].count)
        .forEach((key) => {
          addUnique({
            id: key,
            label: counts[key].label,
            href: `${dropsPage}?category=${encodeURIComponent(key)}`,
            mainCategory: activeMainCategory,
          });
        });
    }

    return result;
  }, [dynamicSubcategories, activeMainCategory, productCatalog, isLoading]);

  const categoryParam = searchParams ? searchParams.get('category')?.toLowerCase().trim() : '';
  const badgeParam = searchParams ? searchParams.get('badge')?.toLowerCase().trim() : '';

  const isProductDetailRoute = Boolean(pathname && pathname.startsWith('/products/'));
  const isHomeRoute = pathname === '/' || pathname === '/veyn-objects';

  // Resolve initial active tab based on path, query params, hash, or saved state
  const getInitialSubId = useCallback(() => {
    if (pathname && pathname.startsWith('/products/')) {
      return null;
    }

    // 1. Dedicated Launch Sale route (/collections/launch-sale or /launch-sale)
    if (pathname && (pathname.includes('/launch-sale') || pathname === '/collections/launch-sale')) {
      const saleTab = subcategories.find(
        (s) => s.id === 'launch-sale' || s.href?.includes('launch-sale') || norm(s.label).includes('LAUNCH SALE')
      );
      if (saleTab) return saleTab.id;
      return null;
    }

    // 2. Direct exact pathname match for any subcategory href
    if (pathname && pathname !== '/' && pathname !== '/veyn-objects') {
      const exactMatch = subcategories.find((s) => {
        if (!s.href) return false;
        const cleanHref = s.href.split('?')[0].replace(/#.*$/, '');
        return cleanHref === pathname;
      });
      if (exactMatch && !categoryParam && !badgeParam) {
        return exactMatch.id;
      }
    }

    // 3. If on collection drops page, inspect category or badge query param
    const isDropsPage = pathname && (pathname.startsWith('/collections/all') || pathname.startsWith('/collections/objects'));
    if (isDropsPage) {
      if (categoryParam) {
        const match = subcategories.find(
          (s) =>
            (s.id && s.id.toLowerCase() === categoryParam) ||
            (s.id && s.id.toLowerCase().replace(/^obj-/, '') === categoryParam) ||
            (s.label && s.label.toLowerCase().trim() === categoryParam) ||
            (s.href && s.href.toLowerCase().includes(`category=${categoryParam}`)) ||
            matchProductCategory({ subCategory: s.label, fit: s.id }, categoryParam)
        );
        if (match) return match.id;
        return null;
      } else if (badgeParam === 'new') {
        const newMatch = subcategories.find((s) => s.id === 'new-drops');
        if (newMatch) return newMatch.id;
        return null;
      } else if (badgeParam) {
        return null;
      } else {
        const allMatch = subcategories.find(
          (s) =>
            s.id === 'all-drops' ||
            norm(s.label) === 'ALL DROPS' ||
            (s.href && (s.href.includes('/collections/objects-drops') || s.href.includes('/collections/all-drops')))
        );
        if (allMatch) return allMatch.id;
        return null;
      }
    }

    // 4. If URL has a specific hash on homepage (e.g. #launch-sale, #flash-sale, #object-drops, #fit-baggy)
    if (isHomeRoute && typeof window !== 'undefined') {
      const hash = window.location.hash.replace('#', '').toLowerCase();
      if (hash) {
        const match = subcategories.find(
          (s) =>
            (s.id && s.id.toLowerCase() === hash) ||
            (s.id && `fit-${s.id.toLowerCase()}` === hash) ||
            (s.href && s.href.toLowerCase() === `#${hash}`)
        );
        if (match) return match.id;
        if (isLoading) return null;
      }
    }

    return isHomeRoute ? 'home' : null;
  }, [pathname, isHomeRoute, categoryParam, badgeParam, subcategories, isLoading]);

  const [activeSubId, setActiveSubId] = useState(getInitialSubId);

  // Keep active tab synced on route/param/hash navigation or real main category switch
  useEffect(() => {
    if (pathname && pathname.startsWith('/products/')) {
      prevMainCategoryRef.current = activeMainCategory;
      setActiveSubId(null);
      return;
    }

    // 1. Dedicated Launch Sale route (/collections/launch-sale or /launch-sale)
    if (pathname && (pathname.includes('/launch-sale') || pathname === '/collections/launch-sale')) {
      const saleTab = subcategories.find(
        (s) => s.id === 'launch-sale' || s.href?.includes('launch-sale') || norm(s.label).includes('LAUNCH SALE')
      );
      prevMainCategoryRef.current = activeMainCategory;
      setActiveSubId(saleTab ? saleTab.id : null);
      return;
    }

    // 2. Direct exact pathname match for any subcategory href
    if (pathname && pathname !== '/' && pathname !== '/veyn-objects') {
      const exactMatch = subcategories.find((s) => {
        if (!s.href) return false;
        const cleanHref = s.href.split('?')[0].replace(/#.*$/, '');
        return cleanHref === pathname;
      });
      if (exactMatch && !categoryParam && !badgeParam) {
        prevMainCategoryRef.current = activeMainCategory;
        setActiveSubId(exactMatch.id);
        return;
      }
    }

    const isDropsPage = pathname && (pathname.startsWith('/collections/all') || pathname.startsWith('/collections/objects'));

    // 3. If on drops page with a category or badge query parameter, highlight matching tab or stay neutral
    if (isDropsPage) {
      prevMainCategoryRef.current = activeMainCategory;
      if (categoryParam) {
        const match = subcategories.find(
          (s) =>
            (s.id && s.id.toLowerCase() === categoryParam) ||
            (s.id && s.id.toLowerCase().replace(/^obj-/, '') === categoryParam) ||
            (s.label && s.label.toLowerCase().trim() === categoryParam) ||
            (s.href && s.href.toLowerCase().includes(`category=${categoryParam}`)) ||
            matchProductCategory({ subCategory: s.label, fit: s.id }, categoryParam)
        );
        setActiveSubId(match ? match.id : null);
        return;
      } else if (badgeParam === 'new') {
        const newMatch = subcategories.find((s) => s.id === 'new-drops');
        setActiveSubId(newMatch ? newMatch.id : null);
        return;
      } else if (badgeParam) {
        setActiveSubId(null);
        return;
      } else {
        const allMatch = subcategories.find(
          (s) =>
            s.id === 'all-drops' ||
            norm(s.label) === 'ALL DROPS' ||
            (s.href && (s.href.includes('/collections/objects-drops') || s.href.includes('/collections/all-drops')))
        );
        setActiveSubId(allMatch ? allMatch.id : null);
        return;
      }
    }

    // 4. If on homepage with a specific hash
    if (isHomeRoute && typeof window !== 'undefined') {
      const hash = window.location.hash.replace('#', '').toLowerCase();
      if (hash) {
        const match = subcategories.find(
          (s) =>
            (s.id && s.id.toLowerCase() === hash) ||
            (s.id && `fit-${s.id.toLowerCase()}` === hash) ||
            (s.href && s.href.toLowerCase() === `#${hash}`)
        );
        if (match) {
          prevMainCategoryRef.current = activeMainCategory;
          setActiveSubId(match.id);
          return;
        }
        if (isLoading) {
          return;
        }
      }
    }

    // 5. Category switch between SELECTS and OBJECTS (only activate HOME when actually on homepage)
    if (prevMainCategoryRef.current !== activeMainCategory) {
      prevMainCategoryRef.current = activeMainCategory;
      setActiveSubId(isHomeRoute ? 'home' : null);
      return;
    }

    // 6. Default home only when on actual homepage and hash is empty
    if (isHomeRoute) {
      if (typeof window !== 'undefined' && !window.location.hash) {
        setActiveSubId('home');
      }
      return;
    }

    // 7. All other non-homepage routes without a matching tab remain neutral (never fallback to HOME)
    setActiveSubId(null);
  }, [pathname, isHomeRoute, categoryParam, badgeParam, activeMainCategory, subcategories, isLoading]);

  // Function to smoothly center the active tab inside the scrollable container
  const centerActiveTab = useCallback((tabEl) => {
    if (!tabEl || !containerRef.current) return;
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        const container = containerRef.current;
        if (!container) return;
        const containerRect = container.getBoundingClientRect();
        const tabRect = tabEl.getBoundingClientRect();

        const relativeLeft = tabRect.left - containerRect.left + container.scrollLeft;
        const targetScroll = relativeLeft - container.clientWidth / 2 + tabRect.width / 2;
        const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth);
        const clampedScroll = Math.max(0, Math.min(targetScroll, maxScroll));

        if (typeof container.scrollTo === 'function') {
          container.scrollTo({
            left: clampedScroll,
            behavior: 'smooth'
          });
        } else {
          container.scrollLeft = clampedScroll;
        }
      });
    }
  }, []);

  // Center active tab whenever activeSubId changes or subcategories load
  useEffect(() => {
    if (activeTabRef.current) {
      centerActiveTab(activeTabRef.current);
    }
  }, [activeSubId, subcategories, centerActiveTab]);

  const isSameCurrentUrl = (targetUrl) => {
    if (!pathname || !targetUrl) return false;
    const currentQs = searchParams ? searchParams.toString() : '';
    const currentFull = currentQs ? `${pathname}?${currentQs}` : pathname;
    return currentFull === targetUrl;
  };

  const resolveSubTabHref = useCallback(
    (sub) => {
      if (!sub) return null;
      const subId = (sub.id || '').toLowerCase().trim();
      const subLabel = (sub.label || '').toUpperCase().trim();
      const subHref = (sub.href || '').trim();
      if (subId === 'home' || subHref === '#home' || subHref === '/' || subLabel === 'HOME') {
        return activeMainCategory === 'VEYN-OBJECTS' ? '/veyn-objects' : '/';
      }
      if (subId === 'launch-sale' || subLabel.includes('LAUNCH SALE')) {
        return '/collections/launch-sale';
      }
      if (subId === 'flash-sale' || subLabel.includes('FLASH SALE') || subId === 'obj-drops' || subLabel === 'OBJECT DROPS') {
        return null;
      }
      if (subId === 'all-drops' || subHref === '#all-drops' || subHref.includes('/collections/all-drops') || subHref.includes('/collections/objects-drops') || subLabel === 'ALL DROPS') {
        return activeMainCategory === 'VEYN-OBJECTS' ? '/collections/objects-drops' : '/collections/all-drops';
      }
      if (subId === 'new-drops' || subLabel === 'NEW DROPS') {
        const dropsUrl = activeMainCategory === 'VEYN-OBJECTS' ? '/collections/objects-drops' : '/collections/all-drops';
        return `${dropsUrl}?badge=new`;
      }
      if (subHref && (subHref.startsWith('/collections/') || subHref.startsWith('/products/'))) {
        return subHref;
      }
      const categoryKey = subId.replace(/^obj-/, '') || subLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const targetDropsPage = activeMainCategory === 'VEYN-OBJECTS' ? '/collections/objects-drops' : '/collections/all-drops';
      return `${targetDropsPage}?category=${encodeURIComponent(categoryKey)}`;
    },
    [activeMainCategory]
  );

  // Unified Dynamic Click Handler for any category tab
  const handleSubClick = (sub, e) => {
    setActiveSubId(sub.id);
    if (e && e.currentTarget) {
      centerActiveTab(e.currentTarget);
    }

    const subId = (sub.id || '').toLowerCase().trim();
    const subLabel = (sub.label || '').toUpperCase().trim();
    const subHref = (sub.href || '').trim();

    // 1. HOME tab -> Navigate home or scroll to top if already there
    if (subId === 'home' || subHref === '#home' || subHref === '/' || subLabel === 'HOME') {
      const homeUrl = activeMainCategory === 'VEYN-OBJECTS' ? '/veyn-objects' : '/';
      if (pathname === homeUrl) {
        if (typeof window !== 'undefined' && window.location.hash) {
          window.history.replaceState(window.history.state, '', homeUrl);
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        router.push(homeUrl);
      }
      return;
    }

    // 1b. LAUNCH SALE tab -> Dedicated separate page like ALL DROPS
    if (subId === 'launch-sale' || subLabel.includes('LAUNCH SALE')) {
      if (pathname === '/collections/launch-sale') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        router.push('/collections/launch-sale');
      }
      return;
    }

    // 2. FLASH SALE tab -> Scroll on storefront or navigate to /#flash-sale
    if (subId === 'flash-sale' || subLabel.includes('FLASH SALE')) {
      const isStorefront = pathname === '/' || pathname === '/veyn-objects';
      if (!isStorefront) {
        const targetHome = activeMainCategory === 'VEYN-OBJECTS' ? '/veyn-objects' : '/';
        router.push(`${targetHome}#flash-sale`);
        return;
      }
      const element = document.getElementById('flash-sale') || document.getElementById('new-arrivals');
      if (element) {
        const yOffset = -90;
        const y = element.getBoundingClientRect().top + window.pageYOffset + yOffset;
        window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
      }
      return;
    }

    // 3. OBJECT DROPS tab -> Scroll on veyn-objects or navigate to /veyn-objects#object-drops
    if (subId === 'obj-drops' || subLabel === 'OBJECT DROPS') {
      if (pathname === '/veyn-objects') {
        const element = document.getElementById('object-drops') || document.querySelector('.obj-drops') || document.querySelector('.obj-hero');
        if (element) {
          const yOffset = -90;
          const y = element.getBoundingClientRect().top + window.pageYOffset + yOffset;
          window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
          return;
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      router.push('/veyn-objects#object-drops');
      return;
    }

    // 4. ALL DROPS -> Navigate to All Drops without category filter
    if (
      subId === 'all-drops' ||
      subId === 'all-drops-obj' ||
      subLabel === 'ALL DROPS'
    ) {
      const dropsUrl = activeMainCategory === 'VEYN-OBJECTS' ? '/collections/objects-drops' : '/collections/all-drops';
      if (isSameCurrentUrl(dropsUrl)) return;
      router.push(dropsUrl);
      return;
    }

    // 5. NEW DROPS tab -> Navigate to All Drops with new drops filter
    if (subId === 'new-drops' || subLabel === 'NEW DROPS') {
      const dropsUrl = activeMainCategory === 'VEYN-OBJECTS' ? '/collections/objects-drops' : '/collections/all-drops';
      const targetUrl = `${dropsUrl}?badge=new`;
      if (isSameCurrentUrl(targetUrl)) return;
      router.push(targetUrl);
      return;
    }

    // 6. Direct routing to category listing page (all categories navigate directly to their filtered product catalog)
    const categoryKey = subId.replace(/^obj-/, '') || subLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-');

    // 7. Configured direct route with query parameter (e.g. /collections/all-drops?category=xyz)
    if (subHref && (subHref.startsWith('/collections/') || subHref.startsWith('/products/'))) {
      if (isSameCurrentUrl(subHref)) return;
      router.push(subHref);
      return;
    }

    // 8. General category filter fallback on drops page
    const targetDropsPage = activeMainCategory === 'VEYN-OBJECTS' ? '/collections/objects-drops' : '/collections/all-drops';
    const targetUrl = `${targetDropsPage}?category=${encodeURIComponent(categoryKey)}`;
    if (isSameCurrentUrl(targetUrl)) return;
    router.push(targetUrl);
  };

  return (
    <div
      className={`subcategories ${inSlot ? 'subcategories--in-slot' : ''} ${
        inSlot && isVisible ? 'subcategories--visible' : ''
      }`}
      aria-label="Subcategory navigation"
      aria-hidden={inSlot ? !isVisible : undefined}
    >
      <div className="subcategories__wrap">
        <div
          ref={containerRef}
          className="subcategories__list"
          role="tablist"
        >
          {subcategories.map((sub) => {
            const isActive =
              !isProductDetailRoute &&
              activeSubId === sub.id &&
              !(sub.id === 'home' && !isHomeRoute);
            const isGlow = Boolean(sub.isGlow);
            const cleanLabel = isGlow
              ? (sub.label || '').replace(/⚡|⚡️/g, '').trim()
              : sub.label;

            return (
              <div
                key={sub.id}
                className={`subcategories__item ${
                  isActive ? 'subcategories__item--active' : ''
                } ${isGlow ? 'subcategories__item--glow' : ''}`}
              >
                <button
                  type="button"
                  ref={isActive ? activeTabRef : null}
                  className={`subcategories__link ${
                    isActive ? 'subcategories__link--active' : ''
                  } ${isGlow ? 'subcategories__link--glow' : ''}`}
                  role="tab"
                  aria-selected={isActive}
                  tabIndex={inSlot && !isVisible ? -1 : undefined}
                  onMouseEnter={() => {
                    const targetHref = resolveSubTabHref(sub);
                    if (targetHref && targetHref !== pathname) {
                      prefetchRouteOnHover(router, targetHref);
                    }
                  }}
                  onPointerDown={() => {
                    const targetHref = resolveSubTabHref(sub);
                    if (targetHref && targetHref !== pathname) {
                      prefetchRouteOnIntent(router, targetHref);
                    }
                  }}
                  onClick={(e) => handleSubClick(sub, e)}
                >
                  <span className="subcategories__label">
                    {cleanLabel}
                    {isGlow && (
                      <span className="subcategories__glow-icon" aria-hidden="true">
                        ⚡
                      </span>
                    )}
                  </span>
                </button>
              </div>
            );
          })}
          {isLoading && dynamicSubcategories.length === 0 && (
            (activeMainCategory === 'VEYN-OBJECTS' ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5, 6]).map((n) => (
              <div
                key={`skel-sub-${n}`}
                className="subcategories__item"
                aria-hidden="true"
              >
                <span
                  className="subcategories__link"
                  style={{ pointerEvents: 'none', cursor: 'default' }}
                >
                  <span
                    style={{
                      display: 'inline-block',
                      width: '52px',
                      height: '13px',
                      backgroundColor: '#f0f0f2',
                      borderRadius: '2px',
                      opacity: 0.75,
                    }}
                  />
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export default function SubCategories(props) {
  const { inSlot = false, isVisible = true } = props || {};
  return (
    <Suspense
      fallback={
        <div
          className={`subcategories ${inSlot ? 'subcategories--in-slot' : ''} ${
            inSlot && isVisible ? 'subcategories--visible' : ''
          }`}
          style={inSlot ? undefined : { minHeight: '44px' }}
        />
      }
    >
      <SubCategoriesInner {...props} />
    </Suspense>
  );
}
