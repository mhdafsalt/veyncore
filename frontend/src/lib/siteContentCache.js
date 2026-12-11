/**
 * Shared Site Content Cache & Hero Image Responsive Helpers
 * Decouples in-flight network promises from individual React component unmounts
 * so AbortController cleanup never cancels requests needed by sibling components.
 */

import { API_BASE_URL } from '@/lib/constants';
import { optimizeImageUrl, isGifUrl, isMp4Url } from '@/lib/imageUtils';

export const HERO_SIZES_ATTR = '(max-width: 767px) 100vw, (max-width: 1023px) 50vw, 34vw';
const CONTENT_CACHE_TTL_MS = 60 * 1000;

const heroSlidesCacheBySection = new Map();
let heroSlidesInFlightPromise = null;

let subcategoriesCacheEntry = null;
let subcategoriesInFlightPromise = null;

export function filterAndSortHeroSlides(rawList = [], targetSection = 'VEYN-SELECTS') {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];
  return rawList
    .filter((s) => s && s.targetSection === targetSection && s.active !== false)
    .sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));
}

export function buildHeroImageSources(rawUrl = '') {
  const cleanUrl = String(rawUrl || '').trim();
  if (!cleanUrl) {
    return { src: '', srcSet: undefined, sizes: undefined };
  }
  if (isGifUrl(cleanUrl) || isMp4Url(cleanUrl) || !cleanUrl.includes('res.cloudinary.com')) {
    return { src: cleanUrl, srcSet: undefined, sizes: undefined };
  }
  const w480 = optimizeImageUrl(cleanUrl, 480);
  const w650 = optimizeImageUrl(cleanUrl, 650);
  const w900 = optimizeImageUrl(cleanUrl, 900);
  return {
    src: w650,
    srcSet: `${w480} 480w, ${w650} 650w, ${w900} 900w`,
    sizes: HERO_SIZES_ATTR,
  };
}

export function getCachedHeroSlides(targetSection = 'VEYN-SELECTS') {
  const entry = heroSlidesCacheBySection.get(targetSection);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > CONTENT_CACHE_TTL_MS) return null;
  return entry.data;
}

export function seedHeroSlidesCache(targetSection = 'VEYN-SELECTS', slides = []) {
  if (!Array.isArray(slides) || slides.length === 0) return;
  if (!heroSlidesCacheBySection.has(targetSection)) {
    heroSlidesCacheBySection.set(targetSection, {
      data: slides,
      timestamp: Date.now(),
    });
  }
}

export function areHeroSlidesEqual(a = [], b = []) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (
      a[i]?.id !== b[i]?.id ||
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

export function getCachedSubcategoriesList(versionKey = '') {
  if (!subcategoriesCacheEntry) return null;
  if (Date.now() - subcategoriesCacheEntry.timestamp > CONTENT_CACHE_TTL_MS) return null;
  if (versionKey && subcategoriesCacheEntry.versionKey !== versionKey) return null;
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
    const buster = versionKey || String(Math.floor(Date.now() / 60000));
    const url = `${API_BASE_URL}/api/content/subcategories?activeOnly=true&v=${encodeURIComponent(buster)}`;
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
