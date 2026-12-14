/**
 * Shared Products API Client for VEYNCORE
 *
 * Implements:
 * 1. Frame-0 in-memory response caching with 60-second TTL
 * 2. In-flight request deduplication by URL (prevents redundant cold-start requests)
 * 3. Decoupled caller cancellation: unmounting subscribers do NOT abort the shared network request
 * 4. 12-second AbortController timeout per attempt
 * 5. Exponential backoff retry (up to 4 attempts total: 1 initial + 3 retries with 1s, 2s, 3s backoff)
 * 6. Automatic failover to fallbackUrl (direct production API) on attempt 2+
 * 7. Retry on suspicious empty array responses (success: true but 0 products)
 * 8. Detailed debug console.warn logs on each failed attempt
 */

const memoryCache = new Map();
const inFlightRequests = new Map();
const CACHE_TTL_MS = 60 * 1000; // 60 seconds TTL

/**
 * Synchronous cache lookup for initial component state (Frame-0 instant paint)
 */
export function getCachedProducts(url) {
  if (typeof window === 'undefined' || !url) return null;
  const entry = memoryCache.get(url);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
    memoryCache.delete(url);
    return null;
  }
  return entry.data;
}

/**
 * Seed in-memory cache (e.g., from Server Component initial payload) cleanly without blocking updates
 */
export function seedProductsCache(url, data) {
  if (typeof window === 'undefined' || !url || !Array.isArray(data) || data.length === 0) return;
  if (!getCachedProducts(url)) {
    memoryCache.set(url, { data, timestamp: Date.now() });
  }
}

/**
 * Invalidate in-memory cache for a URL or clear all
 */
export function invalidateProductsCache(url = null) {
  if (url) {
    memoryCache.delete(url);
    inFlightRequests.delete(url);
  } else {
    memoryCache.clear();
    inFlightRequests.clear();
  }
}

/**
 * Helper to pause execution with abort signal support
 */
function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      return reject(new DOMException('Aborted', 'AbortError'));
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true }
    );
  });
}

/**
 * Fetch products with 12s timeout, 4 attempts total, deduplication, retry on empty, and caching.
 *
 * @param {string} url - Target API URL
 * @param {object} [options]
 * @param {number} [options.timeoutMs=12000] - Timeout per attempt
 * @param {number} [options.maxAttempts=4] - Total attempts (1 initial + up to 3 retries)
 * @param {number[]} [options.backoffDelays=[1000, 2000, 3000]] - Delays in ms between retries
 * @param {boolean} [options.forceRefresh=false] - Bypass cache and in-flight deduplication
 * @param {boolean} [options.retryOnEmpty=true] - Retry if response contains an empty products array
 * @param {AbortSignal} [options.signal] - Caller abort signal (e.g. component unmount)
 * @param {string} [options.fallbackUrl] - Secondary URL if primary server fails
 * @returns {Promise<Array>} Products array
 */
export async function fetchProducts(url, options = {}) {
  const {
    timeoutMs = 12000,
    maxAttempts = 4,
    backoffDelays = [1000, 2000, 3000],
    forceRefresh = false,
    retryOnEmpty = true,
    signal: callerSignal,
    fallbackUrl,
  } = options;

  if (!url) {
    throw new Error('fetchProducts: url is required');
  }

  // 1. Frame-0 Cache lookup: return immediately if fresh data exists in memory
  if (!forceRefresh) {
    const cached = getCachedProducts(url);
    if (cached && Array.isArray(cached) && cached.length > 0) {
      return cached;
    }
  }

  // 2. In-flight request deduplication with caller-decoupled subscription
  if (!forceRefresh && inFlightRequests.has(url)) {
    const inFlight = inFlightRequests.get(url);
    if (callerSignal) {
      return new Promise((resolve, reject) => {
        if (callerSignal.aborted) {
          return reject(new DOMException('Aborted', 'AbortError'));
        }
        const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
        callerSignal.addEventListener('abort', onAbort, { once: true });
        inFlight
          .then((data) => {
            callerSignal.removeEventListener('abort', onAbort);
            resolve(data);
          })
          .catch((err) => {
            callerSignal.removeEventListener('abort', onAbort);
            reject(err);
          });
      });
    }
    return inFlight;
  }

  // 3. Initiate request with retry loop (runs with its own internal network controllers)
  const requestPromise = (async () => {
    let lastError = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const attemptController = new AbortController();
      let timeoutFired = false;
      const timeoutId = setTimeout(() => {
        timeoutFired = true;
        attemptController.abort();
      }, timeoutMs);

      let statusCode = 0;
      let bodyLength = 0;

      try {
        // Use requested URL, or fallbackUrl if first attempt failed and fallbackUrl exists
        let targetUrl = url;
        if (attempt >= 2 && fallbackUrl && targetUrl !== fallbackUrl) {
          targetUrl = fallbackUrl;
        }

        const res = await fetch(targetUrl, {
          signal: attemptController.signal,
          ...(forceRefresh ? { cache: 'no-store' } : {}),
          headers: {
            Accept: 'application/json',
          },
        });

        clearTimeout(timeoutId);

        statusCode = res.status;

        if (!res.ok) {
          const rawText = await res.text().catch(() => '');
          bodyLength = rawText.length;
          throw new Error(`HTTP error ${res.status}: ${res.statusText || 'Failed'}`);
        }

        const rawText = await res.text();
        bodyLength = rawText.length;

        let json = null;
        try {
          json = JSON.parse(rawText);
        } catch (jsonErr) {
          throw new Error(`Failed to parse JSON response (${bodyLength} bytes)`);
        }

        // If backend explicitly returned success: false, treat as error to retry
        if (!json || json.success === false) {
          throw new Error(json?.message || 'Server returned success: false');
        }

        const productsData = Array.isArray(json.data)
          ? json.data
          : Array.isArray(json)
          ? json
          : [];

        // Suspicious empty response check: a store that has products should not return empty array
        if (retryOnEmpty && productsData.length === 0 && attempt < maxAttempts) {
          throw new Error('API returned success: true with empty array (suspicious cold-start state)');
        }

        // Response is successful and valid: cache in client memory with timestamp
        if (typeof window !== 'undefined') {
          memoryCache.set(url, { data: productsData, timestamp: Date.now() });
          if (targetUrl !== url) {
            memoryCache.set(targetUrl, { data: productsData, timestamp: Date.now() });
          }
        }

        return productsData;
      } catch (err) {
        clearTimeout(timeoutId);

        const isTimeout = timeoutFired || (err.name === 'AbortError' && timeoutFired);
        const reason = isTimeout
          ? `Request timed out after ${timeoutMs / 1000}s`
          : err.message || 'Unknown error';

        lastError = isTimeout ? new Error(reason) : err;

        console.warn(
          `[productsApi] Attempt ${attempt}/${maxAttempts} failed for ${url} | Status: ${statusCode || 'NetworkError'} | BodyLength: ${bodyLength} | Reason: ${reason}`
        );

        // If more attempts remain, wait backoff delay before retrying
        if (attempt < maxAttempts) {
          const delay = backoffDelays[attempt - 1] || 3000;
          await wait(delay);
        }
      }
    }

    // All attempts failed
    throw lastError || new Error(`Failed to fetch products after ${maxAttempts} attempts`);
  })();

  inFlightRequests.set(url, requestPromise);

  requestPromise.finally(() => {
    if (inFlightRequests.get(url) === requestPromise) {
      inFlightRequests.delete(url);
    }
  });

  if (callerSignal) {
    return new Promise((resolve, reject) => {
      if (callerSignal.aborted) {
        return reject(new DOMException('Aborted', 'AbortError'));
      }
      const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
      callerSignal.addEventListener('abort', onAbort, { once: true });
      requestPromise
        .then((data) => {
          callerSignal.removeEventListener('abort', onAbort);
          resolve(data);
        })
        .catch((err) => {
          callerSignal.removeEventListener('abort', onAbort);
          reject(err);
        });
    });
  }
  return requestPromise;
}

// Backward-compatible alias
export const fetchProductsWithRetry = fetchProducts;
export default fetchProducts;
