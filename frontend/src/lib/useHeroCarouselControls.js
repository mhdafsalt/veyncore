'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { normalizeCategoryPath } from '@/lib/categoryHeroTransition';

/**
 * Shared carousel interaction, touch-swipe, autoplay, and navigation-freeze hook
 * for HeroSection and ObjectsHero.
 *
 * Manages a single deterministic autoplay timer synchronized with visibility,
 * touch/indicator interactions, infinite-loop teleport normalization, and route clicks.
 */
export function useHeroCarouselControls({
  baseCount,
  autoPlayInterval = 3500,
  pathname = '/',
  isReady = true,
}) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [enableTransition, setEnableTransition] = useState(true);
  const itemsPerView = 1;
  const [isNavigating, setIsNavigating] = useState(false);

  const currentIndexRef = useRef(0);
  const enableTransitionRef = useRef(true);
  const isReadyRef = useRef(Boolean(isReady));
  const isHoveredRef = useRef(false);
  const isTouchingRef = useRef(false);
  const isTransitioningRef = useRef(false);
  const isNavigatingRef = useRef(false);
  const isPageVisibleRef = useRef(
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'
  );

  const touchStartXRef = useRef(0);
  const touchStartYRef = useRef(0);
  const touchEndXRef = useRef(0);
  const touchEndYRef = useRef(0);
  const didTouchMoveRef = useRef(false);
  const suppressNextClickRef = useRef(false);

  const autoplayTimerRef = useRef(null);
  const suppressTimerRef = useRef(null);
  const navResetTimerRef = useRef(null);
  const lastManualActionAtRef = useRef(0);
  const transitionSafetyTimerRef = useRef(null);
  const teleportRafRef = useRef(0);
  const teleportRafInnerRef = useRef(0);
  const pendingStepRafRef = useRef(0);

  isReadyRef.current = Boolean(isReady);

  const cancelTeleportRafs = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (teleportRafRef.current) {
      window.cancelAnimationFrame(teleportRafRef.current);
      teleportRafRef.current = 0;
    }
    if (teleportRafInnerRef.current) {
      window.cancelAnimationFrame(teleportRafInnerRef.current);
      teleportRafInnerRef.current = 0;
    }
    if (pendingStepRafRef.current) {
      window.cancelAnimationFrame(pendingStepRafRef.current);
      pendingStepRafRef.current = 0;
    }
  }, []);

  const clearAutoplayTimer = useCallback(() => {
    if (autoplayTimerRef.current) {
      clearTimeout(autoplayTimerRef.current);
      autoplayTimerRef.current = null;
    }
  }, []);

  const setTrackTransitionEnabled = useCallback((nextEnabled) => {
    enableTransitionRef.current = nextEnabled;
    setEnableTransition(nextEnabled);
  }, []);

  const setTrackIndex = useCallback((nextIdx) => {
    currentIndexRef.current = nextIdx;
    setCurrentIndex(nextIdx);
  }, []);

  const normalizeWrappedIndex = useCallback(
    (idx) => {
      if (baseCount <= 1) return 0;
      if (idx >= baseCount * 2) {
        return baseCount + (idx % baseCount);
      }
      if (idx < baseCount) {
        return baseCount + (((idx % baseCount) + baseCount) % baseCount);
      }
      return idx;
    },
    [baseCount]
  );

  const performInstantReposition = useCallback(
    (targetIdx, { restoreTransition = true } = {}) => {
      cancelTeleportRafs();
      setTrackTransitionEnabled(false);
      setTrackIndex(targetIdx);

      if (restoreTransition && typeof window !== 'undefined') {
        teleportRafRef.current = window.requestAnimationFrame(() => {
          teleportRafRef.current = 0;
          teleportRafInnerRef.current = window.requestAnimationFrame(() => {
            teleportRafInnerRef.current = 0;
            setTrackTransitionEnabled(true);
          });
        });
      }
    },
    [cancelTeleportRafs, setTrackIndex, setTrackTransitionEnabled]
  );

  const scheduleAutoplayRef = useRef(null);

  const scheduleTransitionSafetyUnlock = useCallback(() => {
    if (transitionSafetyTimerRef.current) clearTimeout(transitionSafetyTimerRef.current);
    transitionSafetyTimerRef.current = setTimeout(() => {
      transitionSafetyTimerRef.current = null;
      isTransitioningRef.current = false;

      if (!isNavigatingRef.current && baseCount > 1) {
        const cur = currentIndexRef.current;
        if (cur >= baseCount * 2 || cur < baseCount) {
          performInstantReposition(normalizeWrappedIndex(cur));
        }
      }
      scheduleAutoplayRef.current?.();
    }, 640);
  }, [baseCount, normalizeWrappedIndex, performInstantReposition]);

  const animateToIndex = useCallback(
    (targetIdx) => {
      if (isNavigatingRef.current || baseCount <= 1) return;
      if (pendingStepRafRef.current && typeof window !== 'undefined') {
        window.cancelAnimationFrame(pendingStepRafRef.current);
        pendingStepRafRef.current = 0;
      }

      const execute = () => {
        if (isNavigatingRef.current || baseCount <= 1) return;
        isTransitioningRef.current = true;
        scheduleTransitionSafetyUnlock();
        setTrackTransitionEnabled(true);
        setTrackIndex(targetIdx);
      };

      // If track is mid-teleport (transition: none), let the browser commit one frame first
      if (!enableTransitionRef.current && typeof window !== 'undefined') {
        pendingStepRafRef.current = window.requestAnimationFrame(() => {
          pendingStepRafRef.current = 0;
          execute();
        });
        return;
      }

      execute();
    },
    [baseCount, scheduleTransitionSafetyUnlock, setTrackIndex, setTrackTransitionEnabled]
  );

  const handleNext = useCallback(() => {
    if (isNavigatingRef.current || isTransitioningRef.current || baseCount <= 1) return;
    animateToIndex(currentIndexRef.current + 1);
  }, [animateToIndex, baseCount]);

  const handlePrev = useCallback(() => {
    if (isNavigatingRef.current || isTransitioningRef.current || baseCount <= 1) return;
    const cur = currentIndexRef.current;
    // Reposition from Copy 1 slot 0 to Copy 2 slot baseCount first so backward slide always animates left-to-right
    if (cur <= 0 && typeof window !== 'undefined') {
      cancelTeleportRafs();
      isTransitioningRef.current = true;
      setTrackTransitionEnabled(false);
      setTrackIndex(baseCount);
      pendingStepRafRef.current = window.requestAnimationFrame(() => {
        pendingStepRafRef.current = 0;
        pendingStepRafRef.current = window.requestAnimationFrame(() => {
          pendingStepRafRef.current = 0;
          if (isNavigatingRef.current) {
            isTransitioningRef.current = false;
            return;
          }
          scheduleTransitionSafetyUnlock();
          setTrackTransitionEnabled(true);
          setTrackIndex(baseCount - 1);
        });
      });
      return;
    }
    animateToIndex(cur - 1);
  }, [animateToIndex, baseCount, cancelTeleportRafs, scheduleTransitionSafetyUnlock, setTrackIndex, setTrackTransitionEnabled]);

  const scheduleAutoplay = useCallback(() => {
    clearAutoplayTimer();
    if (
      !isReadyRef.current ||
      isNavigatingRef.current ||
      baseCount <= 1 ||
      !isPageVisibleRef.current
    ) {
      return;
    }

    const elapsedSinceManual = Date.now() - lastManualActionAtRef.current;
    const delayMs =
      elapsedSinceManual < autoPlayInterval
        ? Math.max(250, autoPlayInterval - elapsedSinceManual)
        : autoPlayInterval;

    autoplayTimerRef.current = setTimeout(() => {
      autoplayTimerRef.current = null;
      if (
        !isReadyRef.current ||
        isNavigatingRef.current ||
        baseCount <= 1 ||
        !isPageVisibleRef.current
      ) {
        return;
      }

      if (isHoveredRef.current || isTouchingRef.current || isTransitioningRef.current) {
        scheduleAutoplay();
        return;
      }

      handleNext();
    }, delayMs);
  }, [autoPlayInterval, baseCount, clearAutoplayTimer, handleNext]);

  scheduleAutoplayRef.current = scheduleAutoplay;

  const resetInteractionState = useCallback(() => {
    cancelTeleportRafs();
    clearAutoplayTimer();
    if (transitionSafetyTimerRef.current) {
      clearTimeout(transitionSafetyTimerRef.current);
      transitionSafetyTimerRef.current = null;
    }
    isNavigatingRef.current = false;
    isTransitioningRef.current = false;
    isTouchingRef.current = false;
    isHoveredRef.current = false;
    didTouchMoveRef.current = false;
    suppressNextClickRef.current = false;
    setIsNavigating(false);
    setTrackTransitionEnabled(true);
  }, [cancelTeleportRafs, clearAutoplayTimer, setTrackTransitionEnabled]);

  // Reset navigation lock cleanly when returning via client router or bfcache
  useEffect(() => {
    resetInteractionState();
    scheduleAutoplay();
  }, [pathname, resetInteractionState, scheduleAutoplay]);

  // Keep slide index within valid bounds if dynamic slide count shrinks
  useEffect(() => {
    if (baseCount <= 1) {
      if (currentIndexRef.current !== 0) {
        performInstantReposition(0, { restoreTransition: false });
      }
      clearAutoplayTimer();
      return;
    }
    const maxValid = baseCount * 3 - 1;
    if (currentIndexRef.current > maxValid) {
      performInstantReposition(baseCount + (currentIndexRef.current % baseCount));
    }
  }, [baseCount, clearAutoplayTimer, performInstantReposition]);

  // Manage single autoplay lifecycle tied to readiness, navigation, and tab visibility
  useEffect(() => {
    if (isReady && !isNavigating && baseCount > 1) {
      scheduleAutoplay();
    } else {
      clearAutoplayTimer();
    }
    return () => {
      clearAutoplayTimer();
    };
  }, [isReady, isNavigating, baseCount, autoPlayInterval, scheduleAutoplay, clearAutoplayTimer]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return undefined;

    const handlePageShow = () => {
      isPageVisibleRef.current = document.visibilityState !== 'hidden';
      resetInteractionState();
      scheduleAutoplay();
    };

    const handleVisibilityChange = () => {
      const visible = document.visibilityState !== 'hidden';
      isPageVisibleRef.current = visible;
      if (!visible) {
        clearAutoplayTimer();
        isHoveredRef.current = false;
        isTouchingRef.current = false;
        return;
      }

      isTransitioningRef.current = false;
      if (transitionSafetyTimerRef.current) {
        clearTimeout(transitionSafetyTimerRef.current);
        transitionSafetyTimerRef.current = null;
      }
      if (baseCount > 1) {
        const cur = currentIndexRef.current;
        if (cur >= baseCount * 2 || cur < baseCount) {
          performInstantReposition(normalizeWrappedIndex(cur));
        }
      }
      scheduleAutoplay();
    };

    const handleWindowBlur = () => {
      isHoveredRef.current = false;
      isTouchingRef.current = false;
    };

    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearAutoplayTimer();
      cancelTeleportRafs();
      if (suppressTimerRef.current) clearTimeout(suppressTimerRef.current);
      if (navResetTimerRef.current) clearTimeout(navResetTimerRef.current);
      if (transitionSafetyTimerRef.current) clearTimeout(transitionSafetyTimerRef.current);
    };
  }, [
    baseCount,
    cancelTeleportRafs,
    clearAutoplayTimer,
    normalizeWrappedIndex,
    performInstantReposition,
    resetInteractionState,
    scheduleAutoplay,
  ]);

  const setIsHovered = useCallback(
    (hovered) => {
      const next = Boolean(hovered);
      if (isHoveredRef.current === next) return;
      isHoveredRef.current = next;
      if (!next) {
        scheduleAutoplay();
      }
    },
    [scheduleAutoplay]
  );

  const goToNextSlide = useCallback(() => {
    if (isNavigatingRef.current || isTransitioningRef.current || baseCount <= 1) return;
    lastManualActionAtRef.current = Date.now();
    clearAutoplayTimer();
    handleNext();
    scheduleAutoplay();
  }, [baseCount, clearAutoplayTimer, handleNext, scheduleAutoplay]);

  const goToPrevSlide = useCallback(() => {
    if (isNavigatingRef.current || isTransitioningRef.current || baseCount <= 1) return;
    lastManualActionAtRef.current = Date.now();
    clearAutoplayTimer();
    handlePrev();
    scheduleAutoplay();
  }, [baseCount, clearAutoplayTimer, handlePrev, scheduleAutoplay]);

  const goToSlide = useCallback(
    (targetSlideIndex) => {
      if (isNavigatingRef.current || baseCount <= 1) return;
      const normalizedTarget = ((Number(targetSlideIndex) % baseCount) + baseCount) % baseCount;
      lastManualActionAtRef.current = Date.now();
      clearAutoplayTimer();

      const prev = currentIndexRef.current;
      const currentLogical = ((prev % baseCount) + baseCount) % baseCount;
      if (currentLogical === normalizedTarget) {
        scheduleAutoplay();
        return;
      }

      const copyOffset = Math.max(0, Math.min(2, Math.floor(prev / baseCount))) * baseCount;
      animateToIndex(copyOffset + normalizedTarget);
      scheduleAutoplay();
    },
    [animateToIndex, baseCount, clearAutoplayTimer, scheduleAutoplay]
  );

  // Infinite loop teleport reset once CSS transform completes
  const handleTransitionEnd = useCallback(
    (e) => {
      if (e && (e.target !== e.currentTarget || (e.propertyName && e.propertyName !== 'transform'))) return;
      isTransitioningRef.current = false;
      if (transitionSafetyTimerRef.current) {
        clearTimeout(transitionSafetyTimerRef.current);
        transitionSafetyTimerRef.current = null;
      }
      if (isNavigatingRef.current || baseCount <= 1) return;

      const cur = currentIndexRef.current;
      if (cur >= baseCount * 2 || cur < baseCount) {
        performInstantReposition(normalizeWrappedIndex(cur));
      }
      scheduleAutoplay();
    },
    [baseCount, normalizeWrappedIndex, performInstantReposition, scheduleAutoplay]
  );

  // Touch swipe handlers — zero React state updates during touch gestures to keep vertical scroll smooth
  const handleTouchStart = useCallback(
    (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      const touch = e.touches[0];
      touchStartXRef.current = touch.clientX;
      touchStartYRef.current = touch.clientY;
      touchEndXRef.current = touch.clientX;
      touchEndYRef.current = touch.clientY;
      didTouchMoveRef.current = false;
      suppressNextClickRef.current = false;
      isTouchingRef.current = true;
      clearAutoplayTimer();
    },
    [clearAutoplayTimer]
  );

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
    scheduleAutoplay();
  }, [scheduleAutoplay]);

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
      clearAutoplayTimer();
      isNavigatingRef.current = true;
      isTransitioningRef.current = false;
      setIsNavigating(true);
      setTrackTransitionEnabled(false);

      if (navResetTimerRef.current) clearTimeout(navResetTimerRef.current);
      navResetTimerRef.current = setTimeout(() => {
        resetInteractionState();
        scheduleAutoplay();
      }, 2500);
    },
    [clearAutoplayTimer, pathname, resetInteractionState, scheduleAutoplay, setTrackTransitionEnabled]
  );

  return {
    currentIndex,
    enableTransition,
    itemsPerView,
    setIsHovered,
    goToSlide,
    goToNextSlide,
    goToPrevSlide,
    handleTransitionEnd,
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
    handleTouchCancel: resetTouchState,
    handleCardClick,
  };
}
