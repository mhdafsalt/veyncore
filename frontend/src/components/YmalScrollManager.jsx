'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import {
  initializeYmalScrollController,
  syncRouteChangeWithYmalLedger,
} from '@/lib/ymalScrollNavigation';

/**
 * Root-level controller that persists across Next.js route transitions so
 * popstate/BFCache scroll rules for "You May Also Like" Back navigation never
 * miss or unmount mid-transition.
 */
export default function YmalScrollManager() {
  const pathname = usePathname();

  useEffect(() => {
    return initializeYmalScrollController();
  }, []);

  useEffect(() => {
    syncRouteChangeWithYmalLedger(pathname);
  }, [pathname]);

  return null;
}
