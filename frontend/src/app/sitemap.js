import { API_BASE_URL } from '@/lib/constants';
import { isRetiredDemoHandle } from '@/lib/retiredDemoHandles';

const BASE_URL = 'https://www.veyncore.in';
const DEFAULT_COLLECTION_LASTMOD = new Date('2026-12-16T00:00:00.000Z');
const STATIC_INFO_LASTMOD = new Date('2026-12-01T00:00:00.000Z');

/**
 * Dynamic Sitemap Generator for VEYNCORE
 * Serves /sitemap.xml dynamically with canonical domain https://www.veyncore.in
 */
export default async function sitemap() {
  let validProducts = [];
  try {
    const res = await fetch(`${API_BASE_URL}/api/products?limit=500&view=cards`, {
      next: { revalidate: 3600 },
    });
    if (res.ok) {
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        const seenHandles = new Set();
        validProducts = data.data.filter((p) => {
          const handle = String(p?.handle || '').trim();
          const lower = handle.toLowerCase();
          if (!handle || seenHandles.has(lower)) return false;
          if (isRetiredDemoHandle(lower)) return false;
          if (p.isDeleted === true || p.isActive === false) return false;
          if (p.publishStatus && p.publishStatus !== 'published') return false;
          seenHandles.add(lower);
          return true;
        });
      }
    }
  } catch {
    // Graceful fallback during offline static build
  }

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
