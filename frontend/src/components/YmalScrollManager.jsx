'use client';

import { useEffect, useLayoutEffect } from 'react';
import { usePathname } from 'next/navigation';
import {
  initializeYmalScrollController,
  syncRouteChangeWithYmalLedger,
  applyObjectsBackRestoreOnLayout,
} from '@/lib/ymalScrollNavigation';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * Root-level controller that persists across Next.js route transitions so
 * popstate/BFCache scroll rules for "You May Also Like" and VEYN-OBJECTS
 * listing Back navigation never miss or unmount mid-transition.
 */
export default function YmalScrollManager() {
  const pathname = usePathname();

  useEffect(() => {
    return initializeYmalScrollController();
  }, []);

  useIsomorphicLayoutEffect(() => {
    applyObjectsBackRestoreOnLayout(pathname);
  }, [pathname]);

  useEffect(() => {
    syncRouteChangeWithYmalLedger(pathname);
  }, [pathname]);

  return null;
}
