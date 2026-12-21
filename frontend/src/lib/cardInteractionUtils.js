'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { optimizeImageUrl } from '@/lib/imageUtils';
import { setCachedProduct, setCachedPreviewImage, preloadProductImage } from '@/lib/productCache';
import { prefetchProductOnHover, prefetchProductOnIntent } from '@/lib/routePrefetch';

const TOUCH_SYNTHETIC_MOUSE_GUARD_MS = 900;
const POST_SWIPE_CLICK_GUARD_MS = 350;
const MOBILE_SCROLL_RESET_PX = 48;

function supportsFineHoverPointer() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

// Single lightweight global registry for the ONE mobile card (if any) showing a non-default image.
// Listeners remain completely unmounted unless a mobile card actually switches away from image 0.
let activeMobileEntry = null;
let mobileResetListenersAttached = false;

function resetActiveMobileEntry(exceptId = null) {
  if (!activeMobileEntry) return;
  if (exceptId && activeMobileEntry.id === exceptId) return;
  const entry = activeMobileEntry;
  activeMobileEntry = null;
  detachMobileResetListeners();
  entry.reset();
}

function handleGlobalMobileScroll() {
  if (!activeMobileEntry || typeof window === 'undefined') {
    detachMobileResetListeners();
    return;
  }
  const scrolledDistance = Math.abs(window.scrollY - activeMobileEntry.startScrollY);
  if (scrolledDistance >= MOBILE_SCROLL_RESET_PX) {
    resetActiveMobileEntry();
  }
}

function handleGlobalMobileTouchStart(e) {
  if (!activeMobileEntry) {
    detachMobileResetListeners();
    return;
  }
  const activeNode = activeMobileEntry.getNode();
  const target = e?.target;
  if (activeNode && target && typeof activeNode.contains === 'function' && activeNode.contains(target)) {
    return;
  }
  resetActiveMobileEntry();
}

function attachMobileResetListeners() {
  if (mobileResetListenersAttached || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  window.addEventListener('scroll', handleGlobalMobileScroll, { passive: true });
  document.addEventListener('touchstart', handleGlobalMobileTouchStart, { passive: true, capture: true });
  mobileResetListenersAttached = true;
}

function detachMobileResetListeners() {
  if (!mobileResetListenersAttached || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  window.removeEventListener('scroll', handleGlobalMobileScroll);
  document.removeEventListener('touchstart', handleGlobalMobileTouchStart, { capture: true });
  mobileResetListenersAttached = false;
}

function registerActiveMobileEntry(entry) {
  if (activeMobileEntry && activeMobileEntry.id !== entry.id) {
    const previous = activeMobileEntry;
    activeMobileEntry = null;
    previous.reset();
  }
  activeMobileEntry = entry;
  attachMobileResetListeners();
}

function clearMobileEntryById(id) {
  if (activeMobileEntry && activeMobileEntry.id === id) {
    activeMobileEntry = null;
    detachMobileResetListeners();
  }
}

/**
 * Shared touch-safe card interaction controller.
 * - Keeps primary first-image click/tap strictly dedicated to Product Details navigation.
 * - Prevents mobile synthetic mouseenter/mouseover from triggering desktop hover image swap.
 * - Resets any non-default image index on mobile/touch devices whenever the customer touches
 *   another card, taps outside, or scrolls the listing (> 48px), without affecting desktop.
 * - Supports optional explicit horizontal gallery swiping without hijacking normal taps.
 */
export function useTouchSafeCardGallery({ imagesCount = 1, enableSwipe = false } = {}) {
  const cardId = useId();
  const cardRef = useRef(null);
  const [currentImageIdx, setCurrentImageIdxState] = useState(0);
  const [isHovered, setIsHovered] = useState(false);

  const lastTouchAtRef = useRef(0);
  const touchStartXRef = useRef(null);
  const touchStartYRef = useRef(null);
  const didSwipeAtRef = useRef(0);

  const resetCardImage = useCallback(() => {
    setIsHovered(false);
    setCurrentImageIdxState((prev) => (prev === 0 ? prev : 0));
  }, []);

  const setCurrentImageIdx = useCallback(
    (updater) => {
      setCurrentImageIdxState((prev) => {
        const resolved = typeof updater === 'function' ? updater(prev) : updater;
        return resolved >= imagesCount || resolved < 0 ? 0 : resolved;
      });
    },
    [imagesCount]
  );

  useEffect(() => {
    if (currentImageIdx <= 0) {
      clearMobileEntryById(cardId);
      return undefined;
    }

    const isTouchTriggered =
      Date.now() - lastTouchAtRef.current < TOUCH_SYNTHETIC_MOUSE_GUARD_MS || !supportsFineHoverPointer();
    if (!isTouchTriggered) {
      return undefined;
    }

    registerActiveMobileEntry({
      id: cardId,
      startScrollY: typeof window !== 'undefined' ? window.scrollY : 0,
      getNode: () => cardRef.current,
      reset: resetCardImage,
    });

    return () => {
      clearMobileEntryById(cardId);
    };
  }, [cardId, currentImageIdx, resetCardImage]);

  const handleArticleTouchStart = useCallback(() => {
    lastTouchAtRef.current = Date.now();
    setIsHovered(false);
    resetActiveMobileEntry(cardId);
  }, [cardId]);

  const handleArticleMouseEnter = useCallback(() => {
    if (Date.now() - lastTouchAtRef.current < TOUCH_SYNTHETIC_MOUSE_GUARD_MS) {
      return;
    }
    if (!supportsFineHoverPointer()) {
      return;
    }
    setIsHovered(true);
  }, []);

  const handleArticleMouseLeave = useCallback(() => {
    setIsHovered(false);
  }, []);

  const handleMediaTouchStart = useCallback(
    (e) => {
      lastTouchAtRef.current = Date.now();
      setIsHovered(false);
      resetActiveMobileEntry(cardId);
      if (!enableSwipe || !e?.touches || e.touches.length !== 1) {
        touchStartXRef.current = null;
        touchStartYRef.current = null;
        return;
      }
      touchStartXRef.current = e.touches[0].clientX;
      touchStartYRef.current = e.touches[0].clientY;
    },
    [cardId, enableSwipe]
  );

  const handleMediaTouchCancel = useCallback(() => {
    touchStartXRef.current = null;
    touchStartYRef.current = null;
  }, []);

  const handleMediaTouchEnd = useCallback(
    (e) => {
      lastTouchAtRef.current = Date.now();
      if (!enableSwipe || touchStartXRef.current === null || touchStartYRef.current === null) {
        touchStartXRef.current = null;
        touchStartYRef.current = null;
        return;
      }

      const touch = e?.changedTouches?.[0];
      if (!touch) {
        touchStartXRef.current = null;
        touchStartYRef.current = null;
        return;
      }

      const deltaX = touch.clientX - touchStartXRef.current;
      const deltaY = touch.clientY - touchStartYRef.current;
      touchStartXRef.current = null;
      touchStartYRef.current = null;

      if (imagesCount > 1 && Math.abs(deltaX) > 40 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
        didSwipeAtRef.current = Date.now();
        setCurrentImageIdx((prev) =>
          deltaX < 0
            ? prev >= imagesCount - 1
              ? 0
              : prev + 1
            : prev <= 0
            ? imagesCount - 1
            : prev - 1
        );
      }
    },
    [enableSwipe, imagesCount, setCurrentImageIdx]
  );

  const handleImageLinkClick = useCallback((e) => {
    if (didSwipeAtRef.current && Date.now() - didSwipeAtRef.current < POST_SWIPE_CLICK_GUARD_MS) {
      e.preventDefault();
      e.stopPropagation();
      didSwipeAtRef.current = 0;
    }
  }, []);

  return {
    cardRef,
    currentImageIdx: currentImageIdx >= imagesCount ? 0 : currentImageIdx,
    setCurrentImageIdx,
    isHovered,
    handleArticleTouchStart,
    handleArticleMouseEnter,
    handleArticleMouseLeave,
    handleMediaTouchStart,
    handleMediaTouchEnd,
    handleMediaTouchCancel,
    handleImageLinkClick,
  };
}

/**
 * Seeds client product cache + already-cached card preview bitmap, prefetches Next.js route
 * immediately on explicit intent or hover devices, and warms the single 960px primary PDP image.
 */
export function warmProductNavigation(
  router,
  handle,
  product,
  primaryImageUrl,
  { prefetchRoute = true, onIntent = false, previewSrc = '' } = {}
) {
  const cleanHandle = String(handle || '').trim();
  if (!cleanHandle) return;
  if (product) {
    setCachedProduct(cleanHandle, product);
  }
  if (previewSrc) {
    setCachedPreviewImage(cleanHandle, previewSrc);
    if (primaryImageUrl) {
      setCachedPreviewImage(primaryImageUrl, previewSrc);
    }
  }
  if (prefetchRoute && router) {
    if (onIntent) {
      prefetchProductOnIntent(router, `/products/${cleanHandle}`);
    } else {
      prefetchProductOnHover(router, `/products/${cleanHandle}`);
    }
  }
  if (primaryImageUrl) {
    preloadProductImage(optimizeImageUrl(primaryImageUrl, 960));
  }
}
