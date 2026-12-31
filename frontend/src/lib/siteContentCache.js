/**
 * Shared Site Content Cache & Hero Image Responsive Helpers
 * Decouples in-flight network promises from individual React component unmounts
 * so AbortController cleanup never cancels requests needed by sibling components.
 */

import { cache } from 'react';
import { API_BASE_URL } from '@/lib/constants';
import { optimizeImageUrl, isGifUrl, isMp4Url, sanitizeBannerImageUrl } from '@/lib/imageUtils';

export const HERO_DESKTOP_SIZES_ATTR = '100vw';
export const HERO_MOBILE_SIZES_ATTR = '100vw';
export const HERO_SIZES_ATTR = HERO_DESKTOP_SIZES_ATTR;
const CONTENT_CACHE_TTL_MS = 60 * 1000;

const heroSlidesCacheBySection = new Map();
const bottomBannerCacheBySection = new Map();
let promotionalBannersCacheEntry = null;
let promotionalBannersInFlightPromise = null;
let heroSlidesInFlightPromise = null;

const PROMO_BANNERS_VERSION_KEY = 'veyncore_promobanners_version';
const PROMO_BANNERS_SYNC_CHANNEL = 'veyncore_promobanners_sync';
export const PROMO_BANNERS_UPDATED_EVENT = 'veyncore:promobanners-updated';

function getStoredPromoBannersVersion() {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(PROMO_BANNERS_VERSION_KEY) || '';
  } catch {
    return '';
  }
}

export function normalizePromotionalBannersList(rawList = [], { activeOnly = false } = {}) {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];
  const sorted = [...rawList]
    .filter((b) => b && typeof b === 'object')
    .map((b, idx) => ({
      ...b,
      desktopImage: sanitizeBannerImageUrl(b.desktopImage),
      mobileImage: sanitizeBannerImageUrl(b.mobileImage),
      isActive: b.isActive !== undefined ? Boolean(b.isActive) : b.active !== false,
      displayOrder: Number.isFinite(Number(b.displayOrder)) ? Number(b.displayOrder) : idx,
      _idx: idx,
    }))
    .sort((a, b) => (a.displayOrder !== b.displayOrder ? a.displayOrder - b.displayOrder : a._idx - b._idx))
    .map(({ _idx, ...item }) => item);
  return activeOnly
    ? sorted.filter((b) => b.isActive !== false && (b.desktopImage || b.mobileImage))
    : sorted;
}

export function arePromotionalBannerListsEqual(a = [], b = []) {
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (
      a[i]?.id !== b[i]?.id ||
      a[i]?.desktopImage !== b[i]?.desktopImage ||
      a[i]?.mobileImage !== b[i]?.mobileImage ||
      a[i]?.heading !== b[i]?.heading ||
      a[i]?.description !== b[i]?.description ||
      a[i]?.buttonText !== b[i]?.buttonText ||
      a[i]?.buttonLink !== b[i]?.buttonLink ||
      a[i]?.desktopPosition !== b[i]?.desktopPosition ||
      a[i]?.mobilePosition !== b[i]?.mobilePosition ||
      a[i]?.isActive !== b[i]?.isActive ||
      a[i]?.displayOrder !== b[i]?.displayOrder
    ) {
      return false;
    }
  }
  return true;
}

export function seedPromotionalBannersCache(list = [], { source = 'ssr' } = {}) {
  if (typeof window === 'undefined' || !Array.isArray(list)) return;
  const normalized = normalizePromotionalBannersList(list);
  const storedVersion = getStoredPromoBannersVersion();

  // Never poison cache with an empty SSR fallback (e.g. cold-start timeout / stale ISR build)
  if (source === 'ssr' && normalized.length === 0) return;

  // Never let potentially stale ISR/SSR props overwrite fresher verified API/Admin cache
  if (
    source === 'ssr' &&
    promotionalBannersCacheEntry &&
    promotionalBannersCacheEntry.source === 'api' &&
    Date.now() - promotionalBannersCacheEntry.timestamp <= CONTENT_CACHE_TTL_MS &&
    (!storedVersion || promotionalBannersCacheEntry.versionKey === storedVersion)
  ) {
    return;
  }

  const resolvedVersion = source === 'api' ? storedVersion : '';
  const prevKey = promotionalBannersCacheEntry ? JSON.stringify(promotionalBannersCacheEntry.data) : '';
  const nextKey = JSON.stringify(normalized);

  if (
    !promotionalBannersCacheEntry ||
    prevKey !== nextKey ||
    (source === 'api' && promotionalBannersCacheEntry.source !== 'api') ||
    promotionalBannersCacheEntry.versionKey !== resolvedVersion
  ) {
    promotionalBannersCacheEntry = {
      data: normalized,
      timestamp: Date.now(),
      source,
      versionKey: resolvedVersion,
    };
  }
}

export function invalidatePromotionalBannersCache() {
  promotionalBannersCacheEntry = null;
  promotionalBannersInFlightPromise = null;

  if (typeof window !== 'undefined') {
    const nextVersion = String(Date.now());
    try {
      window.localStorage.setItem(PROMO_BANNERS_VERSION_KEY, nextVersion);
    } catch {}
    try {
      window.dispatchEvent(
        new CustomEvent(PROMO_BANNERS_UPDATED_EVENT, { detail: { version: nextVersion } })
      );
    } catch {}
    if (typeof window.BroadcastChannel === 'function') {
      try {
        const ch = new window.BroadcastChannel(PROMO_BANNERS_SYNC_CHANNEL);
        ch.postMessage({ version: nextVersion });
        ch.close();
      } catch {}
    }
  }
}

export function getCachedPromotionalBanners({
  activeOnly = false,
  requireApiVerified = false,
} = {}) {
  if (!promotionalBannersCacheEntry) return null;
  if (Date.now() - promotionalBannersCacheEntry.timestamp > CONTENT_CACHE_TTL_MS) return null;
  if (requireApiVerified && promotionalBannersCacheEntry.source !== 'api') return null;

  const storedVersion = getStoredPromoBannersVersion();
  if (storedVersion && promotionalBannersCacheEntry.versionKey !== storedVersion) {
    return null;
  }

  const result = activeOnly
    ? normalizePromotionalBannersList(promotionalBannersCacheEntry.data, { activeOnly: true })
    : promotionalBannersCacheEntry.data;

  // Never treat an unverified empty entry as an authoritative negative cache hit
  if (!requireApiVerified && promotionalBannersCacheEntry.source !== 'api' && result.length === 0) {
    return null;
  }
  return result;
}

export async function fetchPromotionalBannersCached({
  activeOnly = true,
  forceRefresh = false,
  signal = null,
} = {}) {
  const storedVersion = getStoredPromoBannersVersion();

  if (!forceRefresh) {
    const verified = getCachedPromotionalBanners({ activeOnly, requireApiVerified: true });
    if (Array.isArray(verified)) {
      return verified;
    }
  }

  if (!forceRefresh && promotionalBannersInFlightPromise) {
    const raw = await awaitWithCallerSignal(promotionalBannersInFlightPromise, signal);
    if (!Array.isArray(raw)) return null;
    return normalizePromotionalBannersList(raw, { activeOnly });
  }

  const bypassBrowserHttpCache = forceRefresh || Boolean(storedVersion);
  const querySuffix = activeOnly
    ? '/api/content/promotionalBanners?activeOnly=true'
    : '/api/content/promotionalBanners';
  const urls = [`${API_BASE_URL}${querySuffix}`];
  if (API_BASE_URL !== 'https://api.veyncore.in') {
    urls.push(`https://api.veyncore.in${querySuffix}`);
  }

  const runPromise = (async () => {
    for (const url of urls) {
      const attemptCtrl = new AbortController();
      const timeoutId = setTimeout(() => attemptCtrl.abort(), 8000);
      try {
        const res = await fetch(url, {
          ...(bypassBrowserHttpCache ? { cache: 'no-store' } : {}),
          signal: attemptCtrl.signal,
          headers: { Accept: 'application/json' },
        });
        clearTimeout(timeoutId);
        if (!res.ok) continue;
        const json = await res.json();
        if (json?.success && Array.isArray(json.data)) {
          const normalized = normalizePromotionalBannersList(json.data);
          promotionalBannersCacheEntry = {
            data: normalized,
            timestamp: Date.now(),
            source: 'api',
            versionKey: getStoredPromoBannersVersion(),
          };
          return normalized;
        }
      } catch {
        clearTimeout(timeoutId);
      }
    }
    return null;
  })();

  promotionalBannersInFlightPromise = runPromise;
  try {
    const raw = await awaitWithCallerSignal(runPromise, signal);
    if (!Array.isArray(raw)) return null;
    return normalizePromotionalBannersList(raw, { activeOnly });
  } finally {
    if (promotionalBannersInFlightPromise === runPromise) {
      promotionalBannersInFlightPromise = null;
    }
  }
}

export function getPromoBannerResponsiveImageSources(banner) {
  if (!banner || typeof banner !== 'object') {
    return {
      desktopUrl: '',
      mobileUrl: '',
      desktopSources: { src: '', srcSet: undefined, sizes: undefined },
      mobileSources: { src: '', srcSet: undefined, sizes: undefined },
      hasIndependentMobile: false,
    };
  }
  const desktopUrl = sanitizeBannerImageUrl(banner.desktopImage) || sanitizeBannerImageUrl(banner.mobileImage);
  const mobileUrl = sanitizeBannerImageUrl(banner.mobileImage) || desktopUrl;
  const desktopSources = buildHeroImageSources(desktopUrl, 'desktop');
  const mobileSources = buildHeroImageSources(mobileUrl, 'mobile');
  const hasIndependentMobile = Boolean(mobileUrl && desktopUrl && mobileUrl !== desktopUrl);
  return {
    desktopUrl,
    mobileUrl,
    desktopSources,
    mobileSources,
    hasIndependentMobile,
  };
}

export function seedBottomBannerCache(targetSection = 'VEYN-SELECTS', bannerObj = null) {
  if (typeof window === 'undefined' || !bannerObj || typeof bannerObj !== 'object') return;
  const existing = bottomBannerCacheBySection.get(targetSection)?.data;
  const existingGalleryKey = JSON.stringify(Array.isArray(existing?.galleryImages) ? existing.galleryImages : []);
  const nextGalleryKey = JSON.stringify(Array.isArray(bannerObj?.galleryImages) ? bannerObj.galleryImages : []);
  const changed =
    !existing ||
    existingGalleryKey !== nextGalleryKey ||
    existing.imageDesktop !== bannerObj.imageDesktop ||
    existing.imageMobile !== bannerObj.imageMobile ||
    existing.altText !== bannerObj.altText ||
    existing.buttonLink !== bannerObj.buttonLink ||
    existing.headingEnabled !== bannerObj.headingEnabled ||
    existing.headingText !== bannerObj.headingText ||
    existing.active !== bannerObj.active;
  if (changed) {
    bottomBannerCacheBySection.set(targetSection, {
      data: bannerObj,
      timestamp: Date.now(),
    });
  }
}

export function invalidateBottomBannerCache(targetSection = null) {
  if (targetSection) {
    bottomBannerCacheBySection.delete(targetSection);
  } else {
    bottomBannerCacheBySection.clear();
  }
}

export function getCachedBottomBanner(targetSection = 'VEYN-SELECTS', { allowStale = false } = {}) {
  const entry = bottomBannerCacheBySection.get(targetSection);
  if (!entry) return null;
  if (!allowStale && Date.now() - entry.timestamp > CONTENT_CACHE_TTL_MS) return null;
  return entry.data;
}

let subcategoriesCacheEntry = null;
let subcategoriesInFlightPromise = null;

export function filterAndSortHeroSlides(rawList = [], targetSection = 'VEYN-SELECTS') {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];
  return rawList
    .filter((s) => s && s.targetSection === targetSection && s.active !== false)
    .sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));
}

export function getHeroDesktopImageUrl(slide) {
  if (!slide || typeof slide !== 'object') return '';
  return String(slide.desktopImage || slide.image || '').trim();
}

export function getHeroMobileImageUrl(slide) {
  if (!slide || typeof slide !== 'object') return '';
  return String(slide.mobileImage || slide.desktopImage || slide.image || '').trim();
}

export function buildHeroImageSources(rawUrl = '', variant = 'desktop') {
  const cleanUrl = String(rawUrl || '').trim();
  const sizes = variant === 'mobile' ? HERO_MOBILE_SIZES_ATTR : HERO_DESKTOP_SIZES_ATTR;
  if (!cleanUrl) {
    return { src: '', srcSet: undefined, sizes: undefined };
  }
  if (isGifUrl(cleanUrl) || isMp4Url(cleanUrl) || !cleanUrl.includes('res.cloudinary.com')) {
    return { src: cleanUrl, srcSet: undefined, sizes: undefined };
  }
  if (variant === 'mobile') {
    const w480 = optimizeImageUrl(cleanUrl, 480);
    const w720 = optimizeImageUrl(cleanUrl, 720);
    const w960 = optimizeImageUrl(cleanUrl, 960);
    const w1080 = optimizeImageUrl(cleanUrl, 1080);
    return {
      src: w720,
      srcSet: `${w480} 480w, ${w720} 720w, ${w960} 960w, ${w1080} 1080w`,
      sizes,
    };
  }
  const w960 = optimizeImageUrl(cleanUrl, 960);
  const w1280 = optimizeImageUrl(cleanUrl, 1280);
  const w1600 = optimizeImageUrl(cleanUrl, 1600);
  const w1920 = optimizeImageUrl(cleanUrl, 1920);
  return {
    src: w1600,
    srcSet: `${w960} 960w, ${w1280} 1280w, ${w1600} 1600w, ${w1920} 1920w`,
    sizes,
  };
}

export function getHeroResponsiveImageSources(slide) {
  const desktopUrl = getHeroDesktopImageUrl(slide);
  const mobileUrl = getHeroMobileImageUrl(slide);
  const desktopSources = buildHeroImageSources(desktopUrl, 'desktop');
  const mobileSources = buildHeroImageSources(mobileUrl, 'mobile');
  const hasIndependentMobile = Boolean(mobileUrl && desktopUrl && mobileUrl !== desktopUrl);
  return {
    desktopUrl,
    mobileUrl,
    desktopSources,
    mobileSources,
    hasIndependentMobile,
  };
}

export function getCachedHeroSlides(targetSection = 'VEYN-SELECTS', { allowStale = false } = {}) {
  const entry = heroSlidesCacheBySection.get(targetSection);
  if (!entry) return null;
  if (!allowStale && Date.now() - entry.timestamp > CONTENT_CACHE_TTL_MS) return null;
  return entry.data;
}

export function seedHeroSlidesCache(targetSection = 'VEYN-SELECTS', slides = []) {
  if (typeof window === 'undefined' || !Array.isArray(slides) || slides.length === 0) return;
  const existing = heroSlidesCacheBySection.get(targetSection);
  if (!existing || Date.now() - existing.timestamp > CONTENT_CACHE_TTL_MS) {
    heroSlidesCacheBySection.set(targetSection, {
      data: slides,
      timestamp: Date.now(),
    });
  }
}

export function seedAllHeroSlidesCache(rawSlides = []) {
  if (typeof window === 'undefined' || !Array.isArray(rawSlides) || rawSlides.length === 0) return;
  const now = Date.now();
  const selects = filterAndSortHeroSlides(rawSlides, 'VEYN-SELECTS');
  const objects = filterAndSortHeroSlides(rawSlides, 'VEYN-OBJECTS');
  const exSelects = heroSlidesCacheBySection.get('VEYN-SELECTS');
  const exObjects = heroSlidesCacheBySection.get('VEYN-OBJECTS');
  if (selects.length > 0 && (!exSelects || now - exSelects.timestamp > CONTENT_CACHE_TTL_MS)) {
    heroSlidesCacheBySection.set('VEYN-SELECTS', { data: selects, timestamp: now });
  }
  if (objects.length > 0 && (!exObjects || now - exObjects.timestamp > CONTENT_CACHE_TTL_MS)) {
    heroSlidesCacheBySection.set('VEYN-OBJECTS', { data: objects, timestamp: now });
  }
}

export function seedSubcategoriesCache(items = [], versionKey = '') {
  if (typeof window === 'undefined' || !Array.isArray(items) || items.length === 0) return;
  const active = items.filter((s) => s && s.active !== false);
  if (active.length > 0) {
    subcategoriesCacheEntry = {
      data: active,
      timestamp: Date.now(),
      versionKey,
    };
  }
}

/**
 * Server-safe single-roundtrip fetch for SSR StoreFront routes (/ and /veyn-objects).
 * Retrieves heroSlides (SELECTS + OBJECTS), active subcategories, and announcements
 * in one request with resilient cold-start timeout handling.
 */
export const fetchInitialStorefrontContent = cache(async function fetchInitialStorefrontContent() {
  const candidates = [];
  if (typeof window === 'undefined' && process.env.SSR_API_URL) {
    candidates.push(process.env.SSR_API_URL.replace(/\/+$/, ''));
  }
  if (!candidates.includes(API_BASE_URL)) {
    candidates.push(API_BASE_URL);
  }
  if (!candidates.includes('https://api.veyncore.in')) {
    candidates.push('https://api.veyncore.in');
  }

  for (const base of candidates) {
    try {
      const res = await fetch(`${base}/api/content`, {
        next: { revalidate: 30, tags: ['site-content'] },
        signal: AbortSignal.timeout(1500),
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) continue;
      const json = await res.json();
      if (json?.success && json.data && typeof json.data === 'object') {
        const raw = json.data;
        const allHeroSlides = Array.isArray(raw.heroSlides) ? raw.heroSlides : [];
        const subcategories = Array.isArray(raw.subcategories)
          ? raw.subcategories.filter((s) => s && s.active !== false)
          : [];
        const announcements = Array.isArray(raw.announcements)
          ? raw.announcements
              .filter((a) => a && a.active !== false)
              .map((a) => a.text)
              .filter(Boolean)
          : [];
        return {
          allHeroSlides,
          selectsHeroSlides: filterAndSortHeroSlides(allHeroSlides, 'VEYN-SELECTS'),
          objectsHeroSlides: filterAndSortHeroSlides(allHeroSlides, 'VEYN-OBJECTS'),
          subcategories,
          announcements,
          bottomBanner: raw.bottomBanner || null,
          bottomBannerObjects: raw.bottomBannerObjects || null,
          promotionalBanners: normalizePromotionalBannersList(raw.promotionalBanners || [], {
            activeOnly: true,
          }),
        };
      }
    } catch {
      // Fallback cleanly to next candidate or client hydration fetch
    }
  }

  return {
    allHeroSlides: [],
    selectsHeroSlides: [],
    objectsHeroSlides: [],
    subcategories: [],
    announcements: [],
    bottomBanner: null,
    bottomBannerObjects: null,
    promotionalBanners: [],
  };
});

export function areHeroSlidesEqual(a = [], b = []) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (
      a[i]?.id !== b[i]?.id ||
      a[i]?.desktopImage !== b[i]?.desktopImage ||
      a[i]?.mobileImage !== b[i]?.mobileImage ||
      a[i]?.image !== b[i]?.image ||
      a[i]?.href !== b[i]?.href ||
      a[i]?.sortOrder !== b[i]?.sortOrder ||
      a[i]?.active !== b[i]?.active
    ) {
      return false;
    }
  }
  return true;
}

function awaitWithCallerSignal(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise
      .then((val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      })
      .catch((err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      });
  });
}

export async function fetchHeroSlides({
  targetSection = 'VEYN-SELECTS',
  forceRefresh = false,
  signal = null,
} = {}) {
  if (!forceRefresh) {
    const fresh = getCachedHeroSlides(targetSection);
    if (fresh && fresh.length > 0) {
      return fresh;
    }
  }

  if (!forceRefresh && heroSlidesInFlightPromise) {
    const allSlides = await awaitWithCallerSignal(heroSlidesInFlightPromise, signal);
    return filterAndSortHeroSlides(allSlides, targetSection);
  }

  const runPromise = (async () => {
    const urls = [`${API_BASE_URL}/api/content/heroSlides`];
    const prodFallback = 'https://api.veyncore.in/api/content/heroSlides';
    if (API_BASE_URL !== 'https://api.veyncore.in') {
      urls.push(prodFallback);
    }

    for (const url of urls) {
      const attemptCtrl = new AbortController();
      const timeoutId = setTimeout(() => attemptCtrl.abort(), 8000);
      try {
        const res = await fetch(url, {
          signal: attemptCtrl.signal,
          headers: { Accept: 'application/json' },
        });
        clearTimeout(timeoutId);
        if (!res.ok) continue;
        const json = await res.json();
        if (json?.success && Array.isArray(json.data)) {
          const selects = filterAndSortHeroSlides(json.data, 'VEYN-SELECTS');
          const objects = filterAndSortHeroSlides(json.data, 'VEYN-OBJECTS');
          const now = Date.now();
          heroSlidesCacheBySection.set('VEYN-SELECTS', { data: selects, timestamp: now });
          heroSlidesCacheBySection.set('VEYN-OBJECTS', { data: objects, timestamp: now });
          return json.data;
        }
      } catch {
        clearTimeout(timeoutId);
      }
    }
    return null;
  })();

  heroSlidesInFlightPromise = runPromise;
  try {
    const raw = await awaitWithCallerSignal(runPromise, signal);
    if (Array.isArray(raw)) {
      return filterAndSortHeroSlides(raw, targetSection);
    }
  } finally {
    if (heroSlidesInFlightPromise === runPromise) {
      heroSlidesInFlightPromise = null;
    }
  }
  return heroSlidesCacheBySection.get(targetSection)?.data || [];
}

export function invalidateSubcategoriesCacheEntry() {
  subcategoriesCacheEntry = null;
  subcategoriesInFlightPromise = null;
}

export function getCachedSubcategoriesList(versionKey = '', { allowStale = false } = {}) {
  if (!subcategoriesCacheEntry) return null;
  if (versionKey && subcategoriesCacheEntry.versionKey !== versionKey) return null;
  if (!allowStale && Date.now() - subcategoriesCacheEntry.timestamp > CONTENT_CACHE_TTL_MS) return null;
  return subcategoriesCacheEntry.data;
}

export async function fetchSubcategoriesCached({
  versionKey = '',
  forceRefresh = false,
  signal = null,
} = {}) {
  if (!forceRefresh) {
    const fresh = getCachedSubcategoriesList(versionKey);
    if (fresh && fresh.length > 0) return fresh;
  }

  if (!forceRefresh && subcategoriesInFlightPromise) {
    return awaitWithCallerSignal(subcategoriesInFlightPromise, signal);
  }

  const runPromise = (async () => {
    const querySuffix = '/api/content/subcategories?activeOnly=true';
    const urls = [`${API_BASE_URL}${querySuffix}`];
    if (API_BASE_URL !== 'https://api.veyncore.in') {
      urls.push(`https://api.veyncore.in${querySuffix}`);
    }

    for (const url of urls) {
      const attemptCtrl = new AbortController();
      const timeoutId = setTimeout(() => attemptCtrl.abort(), 8000);
      try {
        const res = await fetch(url, {
          ...(forceRefresh ? { cache: 'no-store' } : {}),
          signal: attemptCtrl.signal,
          headers: { Accept: 'application/json' },
        });
        clearTimeout(timeoutId);
        const json = await res.json();
        if (res.ok && json?.success && Array.isArray(json.data)) {
          subcategoriesCacheEntry = {
            data: json.data,
            timestamp: Date.now(),
            versionKey,
          };
          return json.data;
        }
      } catch {
        clearTimeout(timeoutId);
      }
    }
    return subcategoriesCacheEntry?.data || [];
  })();

  subcategoriesInFlightPromise = runPromise;
  try {
    return await awaitWithCallerSignal(runPromise, signal);
  } finally {
    if (subcategoriesInFlightPromise === runPromise) {
      subcategoriesInFlightPromise = null;
    }
  }
}

const preloadedHeroImageCache = new Map();
const warmedSections = new Set();

export function getVisibleHeroSlideCount() {
  return 1;
}

export function getHeroVisibleSlice(slides = [], startIndex = 0, count = getVisibleHeroSlideCount()) {
  if (!Array.isArray(slides) || slides.length === 0) return [];
  const safeCount = Math.max(1, Math.min(count, slides.length));
  const result = [];
  for (let i = 0; i < safeCount; i += 1) {
    result.push(slides[(startIndex + i) % slides.length]);
  }
  return result;
}

function preloadSingleHeroSource(sources) {
  if (typeof window === 'undefined' || !sources?.src) return Promise.resolve();
  const key = `${sources.src}|${sources.srcSet || ''}|${sources.sizes || ''}`;
  const existing = preloadedHeroImageCache.get(key);
  if (existing) return existing;

  const p = new Promise((resolve) => {
    const img = new window.Image();
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };

    const finishWithDecode = () => {
      if (typeof img.decode === 'function') {
        img.decode().catch(() => {}).finally(done);
      } else {
        done();
      }
    };

    if (sources.sizes) img.sizes = sources.sizes;
    if (sources.srcSet) img.srcset = sources.srcSet;
    img.onload = finishWithDecode;
    img.onerror = done;
    img.src = sources.src;

    if (img.complete && img.naturalWidth > 0) {
      finishWithDecode();
    }
  });

  if (preloadedHeroImageCache.size > 40) {
    preloadedHeroImageCache.clear();
  }
  preloadedHeroImageCache.set(key, p);
  return p;
}

export async function preloadHeroSlideImages(slides = [], count = getVisibleHeroSlideCount(), startIndex = 0) {
  if (typeof window === 'undefined' || !Array.isArray(slides) || slides.length === 0) return;
  const isMobileViewport = window.innerWidth < 768;
  const targetSlides = getHeroVisibleSlice(slides, startIndex, count);
  const tasks = targetSlides.map((s) => {
    const url = isMobileViewport ? getHeroMobileImageUrl(s) : getHeroDesktopImageUrl(s);
    return preloadSingleHeroSource(buildHeroImageSources(url, isMobileViewport ? 'mobile' : 'desktop'));
  });
  await Promise.allSettled(tasks);
}

export function scheduleOtherHeroWarmup(activeSection = 'VEYN-SELECTS') {
  if (typeof window === 'undefined') return;
  const otherSection = activeSection === 'VEYN-OBJECTS' ? 'VEYN-SELECTS' : 'VEYN-OBJECTS';
  if (warmedSections.has(otherSection)) return;
  warmedSections.add(otherSection);

  const runWarmup = () => {
    fetchHeroSlides({ targetSection: otherSection })
      .then((slides) => {
        if (Array.isArray(slides) && slides.length > 0) {
          return preloadHeroSlideImages(slides, getVisibleHeroSlideCount(), 0);
        }
        return undefined;
      })
      .catch(() => {});
  };

  const scheduleIdleWarmup = () => {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(runWarmup, { timeout: 1000 });
    } else {
      window.setTimeout(runWarmup, 250);
    }
  };

  window.setTimeout(scheduleIdleWarmup, 400);
}
