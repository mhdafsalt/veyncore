import { API_BASE_URL } from '@/lib/constants';

/**
 * Shared server-side JSON fetcher with SSR_API_URL -> API_BASE_URL -> production API fallback.
 * Returns parsed `json.data` array (or `null` when upstream fetch failed so clients can retry).
 */
export async function fetchServerJsonList(path, { revalidateSeconds = 15, timeoutMs = 4500 } = {}) {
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
      const res = await fetch(`${base}${path}`, {
        next: { revalidate: revalidateSeconds, tags: ['products'] },
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) continue;
      const json = await res.json();
      if (json?.success && Array.isArray(json.data)) {
        return json.data;
      }
    } catch {
      // Fallback to next candidate or client recovery
    }
  }
  return null;
}

/**
 * Shared SSR data loader for VEYN-SELECTS and VEYN-OBJECTS collection routes.
 * Fetches category products, active launch sales, and active subcategories in parallel.
 */
export async function fetchCollectionPageData(
  category = 'VEYN-SELECTS',
  { revalidateSeconds = 30 } = {}
) {
  const encodedCategory = encodeURIComponent(category);
  const [productsRes, launchSalesRes, subcategoriesRes] = await Promise.allSettled([
    fetchServerJsonList(`/api/products?category=${encodedCategory}&limit=100&view=cards`, {
      revalidateSeconds,
    }),
    fetchServerJsonList('/api/launch-sales/active', { revalidateSeconds }),
    fetchServerJsonList('/api/content/subcategories?activeOnly=true', { revalidateSeconds }),
  ]);

  return {
    initialProducts:
      productsRes.status === 'fulfilled' && Array.isArray(productsRes.value)
        ? productsRes.value
        : null,
    initialLaunchSales:
      launchSalesRes.status === 'fulfilled' && Array.isArray(launchSalesRes.value)
        ? launchSalesRes.value
        : null,
    initialSubcategories:
      subcategoriesRes.status === 'fulfilled' && Array.isArray(subcategoriesRes.value)
        ? subcategoriesRes.value
        : null,
    initialNowMs: Date.now(),
  };
}
