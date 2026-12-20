'use client';

import { useCallback, useRef, useState } from 'react';
import { optimizeImageUrl } from '@/lib/imageUtils';
import { setCachedProduct, preloadProductImage } from '@/lib/productCache';
import { prefetchProductOnHover } from '@/lib/routePrefetch';

const TOUCH_SYNTHETIC_MOUSE_GUARD_MS = 900;
const POST_SWIPE_CLICK_GUARD_MS = 350;

function supportsFineHoverPointer() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

/**
 * Shared touch-safe card interaction controller.
 * - Keeps primary first-image click/tap strictly dedicated to Product Details navigation.
 * - Prevents mobile synthetic mouseenter/mouseover from triggering desktop hover image swap.
 * - Supports optional explicit horizontal gallery swiping without hijacking normal taps.
 */
export function useTouchSafeCardGallery({ imagesCount = 1, enableSwipe = false } = {}) {
  const [currentImageIdx, setCurrentImageIdx] = useState(0);
  const [isHovered, setIsHovered] = useState(false);

  const lastTouchAtRef = useRef(0);
  const touchStartXRef = useRef(null);
  const touchStartYRef = useRef(null);
  const didSwipeAtRef = useRef(0);

  const handleArticleTouchStart = useCallback(() => {
    lastTouchAtRef.current = Date.now();
    setIsHovered(false);
  }, []);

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
      if (!enableSwipe || !e?.touches || e.touches.length !== 1) {
        touchStartXRef.current = null;
        touchStartYRef.current = null;
        return;
      }
      touchStartXRef.current = e.touches[0].clientX;
      touchStartYRef.current = e.touches[0].clientY;
    },
    [enableSwipe]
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
    [enableSwipe, imagesCount]
  );

  const handleImageLinkClick = useCallback((e) => {
    if (didSwipeAtRef.current && Date.now() - didSwipeAtRef.current < POST_SWIPE_CLICK_GUARD_MS) {
      e.preventDefault();
      e.stopPropagation();
      didSwipeAtRef.current = 0;
    }
  }, []);

  return {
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
 * Seeds client product cache, prefetches Next.js route on hover devices, and warms the exact
 * 960px primary PDP image URL without over-fetching unrelated products.
 */
export function warmProductNavigation(router, handle, product, primaryImageUrl, { prefetchRoute = true } = {}) {
  const cleanHandle = String(handle || '').trim();
  if (!cleanHandle) return;
  if (product) {
    setCachedProduct(cleanHandle, product);
  }
  if (prefetchRoute && router) {
    prefetchProductOnHover(router, `/products/${cleanHandle}`);
  }
  if (primaryImageUrl) {
    preloadProductImage(optimizeImageUrl(primaryImageUrl, 960));
  }
}
