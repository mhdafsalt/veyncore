'use client';

import { useState, useEffect, useCallback } from 'react';
import { API_BASE_URL } from '@/lib/constants';

export const LAUNCH_RING_SIZE = 44;
export const LAUNCH_RING_CENTER = 22;
export const LAUNCH_RING_RADIUS = 19.75;
export const LAUNCH_RING_STROKE = 2;
export const LAUNCH_RING_CIRCUMFERENCE = Number(
  (2 * Math.PI * LAUNCH_RING_RADIUS).toFixed(3)
);

const CACHE_TTL_MS = 15 * 1000; // Matches backend 15s responseCache TTL
let memoryLaunchSales = null;
let lastFetchTime = 0;
let inFlightPromise = null;

// Store subscribers notified when active sales list updates or invalidates
const salesListeners = new Set();

// Single shared 1-second timer for active Launch Sale cards only
let sharedClockTimer = null;
const clockListeners = new Set();

function notifySalesListeners(nextSales) {
  salesListeners.forEach((cb) => {
    try {
      cb(nextSales);
    } catch {
      // Ignore subscriber errors
    }
  });
}

function startSharedClockIfNeeded() {
  if (sharedClockTimer !== null || typeof window === 'undefined' || clockListeners.size === 0) {
    return;
  }
  sharedClockTimer = window.setInterval(() => {
    const now = Date.now();
    clockListeners.forEach((cb) => {
      try {
        cb(now);
      } catch {
        // Ignore subscriber errors
      }
    });
  }, 1000);
}

function stopSharedClockIfIdle() {
  if (sharedClockTimer !== null && clockListeners.size === 0) {
    clearInterval(sharedClockTimer);
    sharedClockTimer = null;
  }
}

export function isSaleActiveAt(sale, nowMs = Date.now()) {
  if (!sale || typeof sale !== 'object') return false;
  if (sale.status && sale.status !== 'active') return false;
  if (sale.startDateTime) {
    const startMs = Date.parse(sale.startDateTime);
    if (Number.isFinite(startMs) && startMs > nowMs) return false;
  }
  if (sale.endDateTime) {
    const endMs = Date.parse(sale.endDateTime);
    if (!Number.isFinite(endMs) || endMs <= nowMs) return false;
  }
  return true;
}

export function compareLaunchSalesByPriority(a, b) {
  const aRaw = Number(a?.displayPriority);
  const bRaw = Number(b?.displayPriority);
  const aValid = Number.isFinite(aRaw) && aRaw >= 1;
  const bValid = Number.isFinite(bRaw) && bRaw >= 1;

  if (aValid && bValid && aRaw !== bRaw) {
    return aRaw - bRaw;
  }
  if (aValid !== bValid) {
    return aValid ? -1 : 1;
  }

  const aCreated = a?.createdAt ? new Date(a.createdAt).getTime() : 0;
  const bCreated = b?.createdAt ? new Date(b.createdAt).getTime() : 0;
  if (aCreated !== bCreated) {
    return bCreated - aCreated;
  }

  return String(a?._id || '').localeCompare(String(b?._id || ''));
}

export function normalizeActiveLaunchSalesList(items, nowMs = Date.now()) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const seenProductIds = new Set();
  const activeValid = [];

  for (const item of items) {
    if (!item || !item._id || !item.productId) continue;
    if (!isSaleActiveAt(item, nowMs)) continue;
    const productKey = String(
      typeof item.productId === 'object' ? item.productId._id || item.productId.id : item.productId
    );
    if (!productKey || seenProductIds.has(productKey)) continue;
    seenProductIds.add(productKey);
    activeValid.push(item);
  }

  return activeValid.sort(compareLaunchSalesByPriority);
}

/**
 * Exact parity with backend/controllers/launchSale.controller.js calculateDiscountedPrice
 */
export function calculateLaunchSaleDiscountedPrice(originalPrice, discountPercentage) {
  const numPrice = Number(originalPrice) || 0;
  const numDiscount = Number(discountPercentage) || 0;
  if (numPrice <= 0 || numDiscount <= 0) return numPrice;
  return Math.round(numPrice * (1 - numDiscount / 100));
}

export function formatLaunchPriceINR(num) {
  const n = Number(num) || 0;
  return `Rs. ${n.toLocaleString('en-IN')}.00`;
}

export function formatDesktopCountdown(remainingMs) {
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

export function formatCompactDesktopCountdown(remainingMs) {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return '';
  }
  const totalSeconds = Math.max(1, Math.floor(remainingMs / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n) => String(n).padStart(2, '0');

  if (days >= 1) {
    return `${days}D : ${pad(hours)}H`;
  }
  if (hours >= 1) {
    return `${pad(hours)}H : ${pad(minutes)}M`;
  }
  return `${pad(minutes)}M : ${pad(seconds)}S`;
}

export function computeLaunchSaleRingMetrics(startDateTime, endDateTime, nowMs) {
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

export function getCachedLaunchSales(nowMs = Date.now(), { allowStale = false } = {}) {
  if (typeof window === 'undefined') return null;
  if (!Array.isArray(memoryLaunchSales)) return null;
  if (!allowStale && Date.now() - lastFetchTime >= CACHE_TTL_MS) return null;
  return memoryLaunchSales.filter((item) => isSaleActiveAt(item, nowMs));
}

export function seedLaunchSalesCache(items, nowMs = Date.now(), fetchedAtMs = Date.now()) {
  if (typeof window === 'undefined' || !Array.isArray(items)) return;
  if (Array.isArray(memoryLaunchSales) && Date.now() - lastFetchTime < CACHE_TTL_MS) {
    return;
  }
  memoryLaunchSales = normalizeActiveLaunchSalesList(items, nowMs);
  lastFetchTime = Number.isFinite(fetchedAtMs) ? fetchedAtMs : Date.now();
}

export function invalidateLaunchSalesCache() {
  memoryLaunchSales = null;
  lastFetchTime = 0;
  inFlightPromise = null;
  notifySalesListeners(null);
}

/**
 * Shared, deduplicated fetch for `/api/launch-sales/active`.
 * Guarantees at most one active request per TTL window across all storefront sections.
 */
export async function fetchActiveLaunchSalesCached({
  forceRefresh = false,
  retry = false,
  signal,
} = {}) {
  if (forceRefresh) {
    memoryLaunchSales = null;
    lastFetchTime = 0;
  } else {
    const cached = getCachedLaunchSales();
    if (cached !== null) {
      return cached;
    }
  }

  if (!forceRefresh && inFlightPromise) {
    if (!signal) return inFlightPromise;
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
      signal.addEventListener('abort', onAbort, { once: true });
      inFlightPromise
        .then((res) => {
          signal.removeEventListener('abort', onAbort);
          resolve(res);
        })
        .catch((err) => {
          signal.removeEventListener('abort', onAbort);
          reject(err);
        });
    });
  }

  const runFetch = async () => {
    const endpoints = [`${API_BASE_URL}/api/launch-sales/active`];
    if (API_BASE_URL !== 'https://api.veyncore.in') {
      endpoints.push('https://api.veyncore.in/api/launch-sales/active');
    }

    const maxAttempts = retry ? 3 : endpoints.length;
    const delays = [800, 1600, 2500];

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const targetUrl =
        attempt === 1 ? endpoints[0] : endpoints[Math.min(attempt - 1, endpoints.length - 1)];
      try {
        const res = await fetch(targetUrl, {
          ...(forceRefresh ? { cache: 'no-store' } : {}),
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const json = await res.json();
          if (json?.success && Array.isArray(json.data)) {
            const normalized = normalizeActiveLaunchSalesList(json.data, Date.now());
            memoryLaunchSales = normalized;
            lastFetchTime = Date.now();
            notifySalesListeners(normalized);
            return normalized;
          }
        }
      } catch {
        // Retry if configured
      }

      if (retry && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, delays[attempt - 1] || 800));
      }
    }

    throw new Error('Failed to load active launch sales');
  };

  const shared = runFetch().finally(() => {
    if (inFlightPromise === shared) {
      inFlightPromise = null;
    }
  });
  inFlightPromise = shared;

  if (!signal) return shared;
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    shared
      .then((res) => {
        signal.removeEventListener('abort', onAbort);
        resolve(res);
      })
      .catch((err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      });
  });
}

/**
 * React hook subscribed to the single shared Launch Sale dataset & cache.
 * Never triggers duplicate `/api/launch-sales/active` requests across multiple sections.
 */
export function useActiveLaunchSales({
  initialSales = null,
  initialNowMs = null,
  forceRefresh = false,
  retry = false,
  enabled = true,
} = {}) {
  const ssrValid = Array.isArray(initialSales) ? initialSales : null;
  const ssrTimeMs = Number.isFinite(initialNowMs) ? initialNowMs : Date.now();
  const hasAuthoritativeSsr =
    ssrValid !== null && (ssrValid.length > 0 || Number.isFinite(initialNowMs));

  const initNow = Number.isFinite(initialNowMs) ? initialNowMs : Date.now();
  const [launchSales, setLaunchSales] = useState(() => {
    // Prefer deterministic SSR snapshot during initial render so server HTML and client hydration match identically
    if (hasAuthoritativeSsr) {
      return ssrValid.length > 0 ? normalizeActiveLaunchSalesList(ssrValid, initNow) : [];
    }
    const cached = getCachedLaunchSales(initNow);
    if (cached !== null) return cached;
    const staleCached = getCachedLaunchSales(initNow, { allowStale: true });
    if (staleCached !== null && staleCached.length > 0) {
      return staleCached;
    }
    return [];
  });
  const [hasLoaded, setHasLoaded] = useState(() => {
    if (hasAuthoritativeSsr) return true;
    if (getCachedLaunchSales() !== null) return true;
    const staleCached = getCachedLaunchSales(Date.now(), { allowStale: true });
    return staleCached !== null && staleCached.length > 0;
  });
  const [loadError, setLoadError] = useState(false);

  // Seed shared client memory cache on mount so subsequent effects & sibling sections skip duplicate API calls
  useEffect(() => {
    if (hasAuthoritativeSsr) {
      seedLaunchSalesCache(ssrValid, ssrTimeMs, ssrTimeMs);
    }
  }, [hasAuthoritativeSsr, ssrValid, ssrTimeMs]);

  useEffect(() => {
    const handleUpdate = (nextSales) => {
      if (nextSales === null) {
        setLaunchSales([]);
        setHasLoaded(false);
        return;
      }
      setLaunchSales(nextSales);
      setHasLoaded(true);
      setLoadError(false);
    };
    salesListeners.add(handleUpdate);
    return () => {
      salesListeners.delete(handleUpdate);
    };
  }, []);

  const refresh = useCallback(
    async (manualForce = true) => {
      try {
        const list = await fetchActiveLaunchSalesCached({
          forceRefresh: manualForce,
          retry,
        });
        setLaunchSales(list);
        setHasLoaded(true);
        setLoadError(false);
        return list;
      } catch {
        setLoadError(true);
        return null;
      }
    },
    [retry]
  );

  useEffect(() => {
    if (!enabled) return undefined;
    const cached = getCachedLaunchSales();
    if (!forceRefresh && cached !== null) {
      setLaunchSales(cached);
      setHasLoaded(true);
      return undefined;
    }

    let isMounted = true;
    const controller = new AbortController();

    fetchActiveLaunchSalesCached({ forceRefresh, retry, signal: controller.signal })
      .then((list) => {
        if (!isMounted) return;
        setLaunchSales(list);
        setHasLoaded(true);
        setLoadError(false);
      })
      .catch((err) => {
        if (!isMounted || err?.name === 'AbortError') return;
        setLoadError(true);
      });

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [enabled, forceRefresh, retry]);

  return { launchSales, hasLoaded, loadError, refresh };
}

/**
 * Shared 1-second clock subscription. Only active Launch Sale cards subscribe (`enabled = true`),
 * so non-sale cards never re-render when the countdown ticks.
 */
export function useSharedLaunchSaleNow(enabled = false, initialNowMs = null) {
  const [nowMs, setNowMs] = useState(() =>
    Number.isFinite(initialNowMs) ? initialNowMs : Date.now()
  );

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return undefined;
    const handleTick = (tickNow) => setNowMs(tickNow);
    clockListeners.add(handleTick);
    startSharedClockIfNeeded();
    setNowMs(Date.now());
    return () => {
      clockListeners.delete(handleTick);
      stopSharedClockIfIdle();
    };
  }, [enabled]);

  return nowMs;
}

export function buildLaunchSaleLookupMap(sales = []) {
  const byId = new Map();
  const byHandle = new Map();
  if (!Array.isArray(sales)) return { byId, byHandle };

  for (const sale of sales) {
    if (!sale) continue;
    const prodId = String(
      typeof sale.productId === 'object' ? sale.productId?._id || sale.productId?.id : sale.productId || ''
    ).trim();
    const handle = String(sale.handle || sale.productId?.handle || '').trim().toLowerCase();
    if (prodId && !byId.has(prodId)) {
      byId.set(prodId, sale);
    }
    if (handle && !byHandle.has(handle)) {
      byHandle.set(handle, sale);
    }
  }
  return { byId, byHandle };
}

/**
 * Resolves verified active Launch Sale state & exact pricing for any storefront product card.
 * Never double-discounts an item that already carries active Launch Sale pricing.
 */
export function resolveProductLaunchSale(product, launchSalesOrLookup, nowMs = Date.now()) {
  if (!product || typeof product !== 'object') return null;

  let matchedSale = null;
  if (Array.isArray(launchSalesOrLookup)) {
    const prodIds = [product._id, product.id, product.productId]
      .filter(Boolean)
      .map((v) => String(v));
    const handle = String(product.handle || '').trim().toLowerCase();
    matchedSale = launchSalesOrLookup.find((s) => {
      const sProdId = String(
        typeof s?.productId === 'object' ? s.productId?._id || s.productId?.id : s?.productId || ''
      );
      const sHandle = String(s?.handle || '').trim().toLowerCase();
      return (sProdId && prodIds.includes(sProdId)) || (handle && sHandle === handle);
    });
  } else if (launchSalesOrLookup && (launchSalesOrLookup.byId || launchSalesOrLookup.byHandle)) {
    const prodIds = [product._id, product.id, product.productId]
      .filter(Boolean)
      .map((v) => String(v));
    for (const pid of prodIds) {
      if (launchSalesOrLookup.byId?.has(pid)) {
        matchedSale = launchSalesOrLookup.byId.get(pid);
        break;
      }
    }
    if (!matchedSale && product.handle) {
      matchedSale = launchSalesOrLookup.byHandle?.get(String(product.handle).trim().toLowerCase()) || null;
    }
  }

  if (!matchedSale || !isSaleActiveAt(matchedSale, nowMs)) {
    return null;
  }

  const discountPercentage = Number(matchedSale.discountPercentage) || 0;
  if (discountPercentage <= 0) return null;

  // Determine catalog originalPrice without double-discounting
  const isPreDiscountedLaunchRecord = Boolean(
    product._launchSaleApplied ||
      (matchedSale === product && Number(product.originalPrice) > 0 && Number(product.discountPercentage) > 0)
  );
  const rawCatalogPrice = Number(product.basePrice ?? product.price);
  const originalPrice = isPreDiscountedLaunchRecord
    ? Number(product.originalPrice) || rawCatalogPrice
    : Number.isFinite(rawCatalogPrice) && rawCatalogPrice > 0
    ? rawCatalogPrice
    : Number(matchedSale.originalPrice) || 0;

  if (originalPrice <= 0) return null;

  const discountedPrice = calculateLaunchSaleDiscountedPrice(originalPrice, discountPercentage);
  const ringMetrics = computeLaunchSaleRingMetrics(
    matchedSale.startDateTime,
    matchedSale.endDateTime,
    nowMs
  );

  return {
    ...matchedSale,
    discountPercentage,
    originalPrice,
    discountedPrice,
    salePriceText: formatLaunchPriceINR(discountedPrice),
    regularPriceText: originalPrice > discountedPrice ? formatLaunchPriceINR(originalPrice) : '',
    ringMetrics,
  };
}

/**
 * Produces a clean Launch-Sale-aware product payload for MobileQuickBuyDrawer, Cart, and PDP warmup.
 */
export function buildProductWithLaunchSale(product, activeSale) {
  if (!product) return product;
  if (!activeSale) return product;

  return {
    ...product,
    _launchSaleApplied: true,
    basePrice: product.basePrice ?? product.price,
    baseComparePrice: product.baseComparePrice ?? product.comparePrice,
    price: activeSale.discountedPrice,
    comparePrice: activeSale.originalPrice,
    originalPrice: activeSale.originalPrice,
    salePrice: activeSale.salePriceText,
    regularPrice: activeSale.regularPriceText,
    discountPercentage: activeSale.discountPercentage,
    endDateTime: activeSale.endDateTime || product.endDateTime || null,
    startDateTime: activeSale.startDateTime || product.startDateTime || null,
    activeLaunchSale: {
      _id: activeSale._id,
      productId: activeSale.productId || product._id || product.id,
      discountPercentage: activeSale.discountPercentage,
      startDateTime: activeSale.startDateTime || null,
      endDateTime: activeSale.endDateTime || null,
      originalPrice: activeSale.originalPrice,
      discountedPrice: activeSale.discountedPrice,
      status: 'active',
    },
  };
}
