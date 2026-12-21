import { API_BASE_URL } from '@/lib/constants';
import { isRetiredDemoHandle } from '@/lib/retiredDemoHandles';

export const dynamic = 'force-dynamic';

const BASE_URL = 'https://www.veyncore.in';
const DEFAULT_COLLECTION_LASTMOD = new Date('2026-12-16T00:00:00.000Z');
const STATIC_INFO_LASTMOD = new Date('2026-12-01T00:00:00.000Z');
const SITEMAP_PAGE_SIZE = 500;
const SITEMAP_MAX_PAGES = 20;

async function fetchPublishedCatalogForSitemap() {
  const candidates = [API_BASE_URL];
  if (API_BASE_URL !== 'https://api.veyncore.in') {
    candidates.push('https://api.veyncore.in');
  }

  for (const base of candidates) {
    try {
      const seenHandles = new Set();
      const collected = [];

      for (let page = 1; page <= SITEMAP_MAX_PAGES; page++) {
        const res = await fetch(
          `${base}/api/products?limit=${SITEMAP_PAGE_SIZE}&page=${page}&view=cards`,
          {
            cache: 'no-store',
            signal: AbortSignal.timeout(4000),
            headers: { Accept: 'application/json' },
          }
        );

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const data = await res.json();
        if (!data?.success || !Array.isArray(data.data)) {
          break;
        }

        for (const p of data.data) {
          const handle = String(p?.handle || '').trim();
          const lower = handle.toLowerCase();
          if (!handle || seenHandles.has(lower)) continue;
          if (isRetiredDemoHandle(lower)) continue;
          if (p.isDeleted === true || p.isActive === false) continue;
          if (p.publishStatus && p.publishStatus !== 'published') continue;
          seenHandles.add(lower);
          collected.push(p);
        }

        if (data.data.length < SITEMAP_PAGE_SIZE) {
          break;
        }
      }

      return collected;
    } catch {
      // Try next backend base candidate
    }
  }

  return [];
}

/**
 * Dynamic Sitemap Generator for VEYNCORE
 * Serves /sitemap.xml dynamically with canonical domain https://www.veyncore.in
 * Never caches an empty build-time fallback and paginates past 500 products.
 */
export default async function sitemap() {
  const validProducts = await fetchPublishedCatalogForSitemap();

  const latestDateFor = (predicate) => {
    let maxMs = 0;
    for (const p of validProducts) {
      if (!predicate(p)) continue;
      const dt = p.updatedAt || p.publishedAt || p.createdAt;
      const ms = dt ? new Date(dt).getTime() : 0;
      if (Number.isFinite(ms) && ms > maxMs) maxMs = ms;
    }
    return maxMs > 0 ? new Date(maxMs) : DEFAULT_COLLECTION_LASTMOD;
  };

  const latestOverall = latestDateFor(() => true);
  const latestSelects = latestDateFor((p) => !p.isObject && p.category !== 'VEYN-OBJECTS');
  const latestObjects = latestDateFor((p) => Boolean(p.isObject || p.category === 'VEYN-OBJECTS'));

  const staticRoutes = [
    {
      url: `${BASE_URL}/`,
      lastModified: latestSelects,
      changeFrequency: 'daily',
      priority: 1.0,
    },
    {
      url: `${BASE_URL}/collections/all-drops`,
      lastModified: latestSelects,
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${BASE_URL}/collections/launch-sale`,
      lastModified: latestOverall,
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${BASE_URL}/veyn-objects`,
      lastModified: latestObjects,
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${BASE_URL}/collections/objects-drops`,
      lastModified: latestObjects,
      changeFrequency: 'daily',
      priority: 0.8,
    },
    {
      url: `${BASE_URL}/pages/about`,
      lastModified: STATIC_INFO_LASTMOD,
      changeFrequency: 'monthly',
      priority: 0.6,
    },
    {
      url: `${BASE_URL}/pages/contact`,
      lastModified: STATIC_INFO_LASTMOD,
      changeFrequency: 'monthly',
      priority: 0.6,
    },
    {
      url: `${BASE_URL}/pages/shipping-policy`,
      lastModified: STATIC_INFO_LASTMOD,
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    {
      url: `${BASE_URL}/pages/refund-policy`,
      lastModified: STATIC_INFO_LASTMOD,
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    {
      url: `${BASE_URL}/pages/privacy-policy`,
      lastModified: STATIC_INFO_LASTMOD,
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    {
      url: `${BASE_URL}/pages/terms-of-service`,
      lastModified: STATIC_INFO_LASTMOD,
      changeFrequency: 'yearly',
      priority: 0.3,
    },
  ];

  const productRoutes = validProducts.map((p) => {
    const dt = p.updatedAt || p.publishedAt || p.createdAt;
    return {
      url: `${BASE_URL}/products/${encodeURIComponent(p.handle)}`,
      ...(dt ? { lastModified: new Date(dt) } : {}),
      changeFrequency: 'weekly',
      priority: 0.8,
    };
  });

  return [...staticRoutes, ...productRoutes];
}
