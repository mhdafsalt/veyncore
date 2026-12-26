'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { normalizeCategoryPath } from '@/lib/categoryHeroTransition';

/**
 * Shared carousel interaction, touch-swipe, autoplay, and navigation-freeze hook
 * for HeroSection and ObjectsHero.
 *
 * Ensures simple taps/clicks navigate immediately without triggering an unwanted
 * horizontal swipe transition or slide change mid-navigation.
 */
export function useHeroCarouselControls({
  baseCount,
  autoPlayInterval = 3500,
  pathname = '/',
}) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [enableTransition, setEnableTransition] = useState(true);
  const itemsPerView = 1;
  const [isNavigating, setIsNavigating] = useState(false);

  const isHoveredRef = useRef(false);
  const isTouchingRef = useRef(false);
  const isTransitioningRef = useRef(false);
  const isNavigatingRef = useRef(false);
  const touchStartXRef = useRef(0);
  const touchStartYRef = useRef(0);
  const touchEndXRef = useRef(0);
  const touchEndYRef = useRef(0);
  const didTouchMoveRef = useRef(false);
  const suppressNextClickRef = useRef(false);
  const suppressTimerRef = useRef(null);
  const navResetTimerRef = useRef(null);
  const lastManualActionAtRef = useRef(0);
  const transitionSafetyTimerRef = useRef(null);

  const resetInteractionState = useCallback(() => {
    isNavigatingRef.current = false;
    isTransitioningRef.current = false;
    isTouchingRef.current = false;
    didTouchMoveRef.current = false;
    suppressNextClickRef.current = false;
    setIsNavigating(false);
    setEnableTransition(true);
  }, []);

  // Reset navigation lock cleanly when returning via client router or bfcache
  useEffect(() => {
    resetInteractionState();
  }, [pathname, resetInteractionState]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handlePageShow = () => {
      resetInteractionState();
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => {
      window.removeEventListener('pageshow', handlePageShow);
      if (suppressTimerRef.current) clearTimeout(suppressTimerRef.current);
      if (navResetTimerRef.current) clearTimeout(navResetTimerRef.current);
      if (transitionSafetyTimerRef.current) clearTimeout(transitionSafetyTimerRef.current);
    };
  }, [resetInteractionState]);

  const setIsHovered = useCallback((hovered) => {
    isHoveredRef.current = Boolean(hovered);
  }, []);

  const scheduleTransitionSafetyUnlock = useCallback(() => {
    if (transitionSafetyTimerRef.current) clearTimeout(transitionSafetyTimerRef.current);
    transitionSafetyTimerRef.current = setTimeout(() => {
      isTransitioningRef.current = false;
      transitionSafetyTimerRef.current = null;
    }, 620);
  }, []);

  const handleNext = useCallback(() => {
    if (isNavigatingRef.current || isTransitioningRef.current || baseCount <= 1) return;
    isTransitioningRef.current = true;
    scheduleTransitionSafetyUnlock();
    setEnableTransition(true);
    setCurrentIndex((prev) => prev + 1);
  }, [baseCount, scheduleTransitionSafetyUnlock]);

  const handlePrev = useCallback(() => {
    if (isNavigatingRef.current || isTransitioningRef.current || baseCount <= 1) return;
    isTransitioningRef.current = true;
    scheduleTransitionSafetyUnlock();
    setEnableTransition(true);
    setCurrentIndex((prev) => (prev <= 0 ? baseCount - 1 : prev - 1));
  }, [baseCount, scheduleTransitionSafetyUnlock]);

  const goToSlide = useCallback(
    (targetSlideIndex) => {
      if (isNavigatingRef.current || baseCount <= 1) return;
      const normalizedTarget = ((Number(targetSlideIndex) % baseCount) + baseCount) % baseCount;
      lastManualActionAtRef.current = Date.now();
      setCurrentIndex((prev) => {
        const currentLogical = ((prev % baseCount) + baseCount) % baseCount;
        if (currentLogical === normalizedTarget) return prev;
        const copyOffset = Math.max(0, Math.min(2, Math.floor(prev / baseCount))) * baseCount;
        isTransitioningRef.current = true;
        scheduleTransitionSafetyUnlock();
        setEnableTransition(true);
        return copyOffset + normalizedTarget;
      });
    },
    [baseCount, scheduleTransitionSafetyUnlock]
  );

  // Auto-play timer with generous initial delay; reads refs so touch/hover cause zero re-renders
  useEffect(() => {
    if (isNavigating || baseCount <= 1) return undefined;
    let interval = null;
    const initialTimer = setTimeout(() => {
      interval = setInterval(() => {
        if (
          !isHoveredRef.current &&
          !isTouchingRef.current &&
          !isNavigatingRef.current &&
          Date.now() - lastManualActionAtRef.current >= autoPlayInterval
        ) {
          handleNext();
        }
      }, autoPlayInterval);
    }, 12000);

    return () => {
      clearTimeout(initialTimer);
      if (interval) clearInterval(interval);
    };
  }, [isNavigating, autoPlayInterval, handleNext, baseCount]);

  // Infinite loop teleport reset once CSS transform completes
  const handleTransitionEnd = useCallback(
    (e) => {
      if (e && e.target !== e.currentTarget) return;
      isTransitioningRef.current = false;
      if (transitionSafetyTimerRef.current) {
        clearTimeout(transitionSafetyTimerRef.current);
        transitionSafetyTimerRef.current = null;
      }
      if (isNavigatingRef.current || baseCount === 0) return;

      if (currentIndex >= baseCount * 2) {
        setEnableTransition(false);
        setCurrentIndex(currentIndex - baseCount);
      } else if (currentIndex < baseCount) {
        setEnableTransition(false);
        setCurrentIndex(currentIndex + baseCount);
      }
    },
    [baseCount, currentIndex]
  );

  // Touch swipe handlers — zero React state updates during touch gestures to keep vertical scroll smooth
  const handleTouchStart = useCallback((e) => {
    if (!e.touches || e.touches.length !== 1) return;
    const touch = e.touches[0];
    touchStartXRef.current = touch.clientX;
    touchStartYRef.current = touch.clientY;
    touchEndXRef.current = touch.clientX;
    touchEndYRef.current = touch.clientY;
    didTouchMoveRef.current = false;
    suppressNextClickRef.current = false;
    isTouchingRef.current = true;
  }, []);

  const handleTouchMove = useCallback((e) => {
    if (!e.touches || e.touches.length !== 1) return;
    const touch = e.touches[0];
    didTouchMoveRef.current = true;
    touchEndXRef.current = touch.clientX;
    touchEndYRef.current = touch.clientY;
  }, []);

  const resetTouchState = useCallback(() => {
    touchStartXRef.current = 0;
    touchStartYRef.current = 0;
    touchEndXRef.current = 0;
    touchEndYRef.current = 0;
    didTouchMoveRef.current = false;
    isTouchingRef.current = false;
  }, []);

  const handleTouchEnd = useCallback(() => {
    const diffX = touchStartXRef.current - touchEndXRef.current;
    const diffY = touchStartYRef.current - touchEndYRef.current;
    const isRealHorizontalSwipe =
      didTouchMoveRef.current &&
      !isNavigatingRef.current &&
      Math.abs(diffX) > 40 &&
      Math.abs(diffX) > Math.abs(diffY) * 1.15;

    if (isRealHorizontalSwipe) {
      lastManualActionAtRef.current = Date.now();
      suppressNextClickRef.current = true;
      if (suppressTimerRef.current) clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 350);

      if (diffX > 0) {
        handleNext();
      } else {
        handlePrev();
      }
    }

    resetTouchState();
  }, [handleNext, handlePrev, resetTouchState]);

  const handleCardClick = useCallback(
    (e, targetHref = '') => {
      if (suppressNextClickRef.current) {
        e.preventDefault();
        e.stopPropagation();
        suppressNextClickRef.current = false;
        return;
      }

      if (
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      ) {
        return;
      }

      // Same-route hash/root click doesn't navigate away
      if (targetHref && normalizeCategoryPath(targetHref) === normalizeCategoryPath(pathname)) {
        return;
      }

      // Freeze any active or pending horizontal slide immediately during route change
      isNavigatingRef.current = true;
      isTransitioningRef.current = false;
      setIsNavigating(true);
      setEnableTransition(false);

      if (navResetTimerRef.current) clearTimeout(navResetTimerRef.current);
      navResetTimerRef.current = setTimeout(() => {
        resetInteractionState();
      }, 2500);
    },
    [pathname, resetInteractionState]
  );

  return {
    currentIndex,
    enableTransition,
    itemsPerView,
    setIsHovered,
    goToSlide,
    handleTransitionEnd,
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
    handleTouchCancel: resetTouchState,
    handleCardClick,
  };
}
