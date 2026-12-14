/**
 * Shared intent-based route prefetch helper for VEYNCORE.
 * Prevents mobile Slow-4G bandwidth contention by avoiding speculative product/footer chunk downloads
 * while keeping desktop hover navigation instant.
 */
const prefetchedRoutes = new Set();

export function prefetchProductOnHover(router, path) {
  if (typeof window === 'undefined' || !router || typeof router.prefetch !== 'function' || !path) {
    return;
  }

  const conn = navigator.connection;
  if (conn?.saveData || conn?.effectiveType === '2g' || conn?.effectiveType === 'slow-2g') {
    return;
  }

  const hasHoverPointer =
    typeof window.matchMedia === 'function' &&
    (window.matchMedia('(hover: hover)').matches ||
      window.matchMedia('(any-hover: hover)').matches ||
      window.matchMedia('(pointer: fine)').matches);
  if (!hasHoverPointer) {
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
