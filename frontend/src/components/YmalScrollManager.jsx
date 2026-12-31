'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import {
  initializeYmalScrollController,
  handleRouteTransitionBeforePaint,
  syncRouteChangeWithYmalLedger,
} from '@/lib/ymalScrollNavigation';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * Root-level controller that persists across Next.js route transitions so:
 * 1. Forward navigation to any product, category, or related product starts at scrollY = 0
 *    even across sticky headers, Suspense loading shells, or query-string category changes.
 * 2. Browser Back/Forward restores listing/category scroll offsets accurately, while keeping
 *    "You May Also Like" parent Back restoration pinned at scrollY = 0.
 */
export default function YmalScrollManager() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchStr = searchParams ? searchParams.toString() : '';
  const routeKey = searchStr ? `${pathname}?${searchStr}` : pathname;
  const prevRouteKeyRef = useRef(null);

  useEffect(() => {
    return initializeYmalScrollController();
  }, []);

  useIsomorphicLayoutEffect(() => {
    if (prevRouteKeyRef.current === routeKey) return;
    const isInitialMount = prevRouteKeyRef.current === null;
    prevRouteKeyRef.current = routeKey;
    handleRouteTransitionBeforePaint(routeKey, { isInitialMount });
  }, [routeKey]);

  useEffect(() => {
    syncRouteChangeWithYmalLedger(routeKey);
  }, [routeKey]);

  return null;
}
