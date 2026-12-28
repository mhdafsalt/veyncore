/**
 * Shared intent-based route prefetch helper for VEYNCORE.
 * Prevents mobile Slow-4G bandwidth contention by avoiding speculative product/footer chunk downloads
 * while warming routes immediately on explicit intent and priming the shared PDP shell once on idle.
 */
const prefetchedRoutes = new Set();
let hasPrefetchedPdpShell = false;

function hasConstrainedConnection() {
  if (typeof navigator === 'undefined') return true;
  const conn = navigator.connection;
  return Boolean(
    conn?.saveData ||
      conn?.effectiveType === '2g' ||
      conn?.effectiveType === 'slow-2g'
  );
}

function doPrefetchRoute(router, path) {
  if (typeof window === 'undefined' || !router || typeof router.prefetch !== 'function' || !path) {
    return;
  }
  if (hasConstrainedConnection()) {
    return;
  }
  if (prefetchedRoutes.has(path)) {
    return;
  }
  prefetchedRoutes.add(path);

  try {
    router.prefetch(path);
  } catch {
    // Ignore transient prefetch errors cleanly
  }
}

function hasHoverPointerCapability() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return (
    window.matchMedia('(hover: hover)').matches ||
    window.matchMedia('(any-hover: hover)').matches ||
    window.matchMedia('(pointer: fine)').matches
  );
}

export function prefetchProductOnHover(router, path) {
  if (typeof window === 'undefined' || !router || typeof router.prefetch !== 'function' || !path) {
    return;
  }
  if (hasConstrainedConnection() || !hasHoverPointerCapability()) {
    return;
  }

  doPrefetchRoute(router, path);
}

/**
 * Prefetches any collection or destination route on desktop pointer hover when network permits.
 */
export function prefetchRouteOnHover(router, path) {
  if (typeof window === 'undefined' || !router || typeof router.prefetch !== 'function' || !path) {
    return;
  }
  if (hasConstrainedConnection() || !hasHoverPointerCapability()) {
    return;
  }
  doPrefetchRoute(router, path);
}

/**
 * Prefetches a target PDP or collection route on explicit user pointer/touch/focus intent across all devices.
 */
export function prefetchProductOnIntent(router, path) {
  doPrefetchRoute(router, path);
}

export const prefetchRouteOnIntent = prefetchProductOnIntent;

/**
 * Primes the shared `/products/[handle]` Next.js route bundle & loading shell at most once
 * after listing content settles idle, avoiding bulk speculative prefetching across 40+ cards.
 */
export function prefetchProductRouteShell(router, handle) {
  if (hasPrefetchedPdpShell || typeof window === 'undefined' || !router || !handle) {
    return () => {};
  }
  if (hasConstrainedConnection()) {
    return () => {};
  }
  const cleanHandle = String(handle).trim();
  if (!cleanHandle) return () => {};

  const runShellWarmup = () => {
    if (hasPrefetchedPdpShell) return;
    hasPrefetchedPdpShell = true;
    doPrefetchRoute(router, `/products/${cleanHandle}`);
  };

  if (typeof window.requestIdleCallback === 'function') {
    const idleId = window.requestIdleCallback(runShellWarmup, { timeout: 1200 });
    return () => window.cancelIdleCallback?.(idleId);
  }
  const timerId = setTimeout(runShellWarmup, 700);
  return () => clearTimeout(timerId);
}
