/**
 * Module-level Hero Transition Coordinator for VEYN-SELECTS <-> VEYN-OBJECTS.
 * Preserves outgoing Hero state across Next.js App Router segment swaps
 * so the outgoing Hero stays visible until incoming slides and visible images
 * have committed, loaded, and decoded — then smoothly crossfades out.
 */
import { useEffect, useSyncExternalStore } from 'react';
import {
  fetchHeroSlides,
  getCachedHeroSlides,
  getVisibleHeroSlideCount,
  getHeroVisibleSlice,
  preloadHeroSlideImages,
} from '@/lib/siteContentCache';

const CROSSFADE_DURATION_MS = 260;

let transitionSeq = 0;
let activeTransition = null;
let cleanupTimerId = null;
const registeredHeroSnapshots = new Map();
const listeners = new Set();

function emitChange() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (_) {}
  });
}

function clearTimers() {
  if (typeof window !== 'undefined' && cleanupTimerId !== null) {
    window.clearTimeout(cleanupTimerId);
    cleanupTimerId = null;
  }
}

export function normalizeCategoryPath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return '/';
  const clean = rawPath.split('?')[0].split('#')[0].replace(/\/+$/, '');
  return clean || '/';
}

export function registerActiveHeroSnapshot(section, { slides = [], currentIndex = 0, itemsPerView = 3 } = {}) {
  if (!section || !Array.isArray(slides) || slides.length === 0) return;
  registeredHeroSnapshots.set(section, {
    slides,
    currentIndex,
    itemsPerView,
    ts: Date.now(),
  });
}

export function cancelCategoryHeroTransition() {
  clearTimers();
  if (!activeTransition) return;
  activeTransition = null;
  emitChange();
}

export function beginCategoryHeroTransition(fromSection, toSection) {
  if (typeof window === 'undefined') return;
  if (!fromSection || !toSection || fromSection === toSection) return;

  // If user reverses right back while outgoing fromSection is still holding the screen, cancel cleanly
  if (
    activeTransition &&
    !activeTransition.isCrossfading &&
    activeTransition.fromSection === toSection &&
    activeTransition.toSection === fromSection
  ) {
    cancelCategoryHeroTransition();
    return;
  }

  clearTimers();

  const snapshot = registeredHeroSnapshots.get(fromSection);
  const cachedFrom = getCachedHeroSlides(fromSection);
  const sourceSlides =
    snapshot?.slides && snapshot.slides.length > 0
      ? snapshot.slides
      : Array.isArray(cachedFrom) && cachedFrom.length > 0
      ? cachedFrom
      : [];

  if (sourceSlides.length === 0) {
    activeTransition = null;
    emitChange();
    return;
  }

  const visibleCount = getVisibleHeroSlideCount();
  const outgoingSlides = getHeroVisibleSlice(
    sourceSlides,
    snapshot?.currentIndex || 0,
    visibleCount
  );

  const id = ++transitionSeq;
  const targetPath = toSection === 'VEYN-OBJECTS' ? '/veyn-objects' : '/';

  activeTransition = {
    id,
    fromSection,
    toSection,
    targetPath,
    outgoingSlides,
    isCrossfading: false,
    incomingPreloaded: false,
  };
  emitChange();

  // Immediately begin fetching + decoding incoming visible Hero images while keeping outgoing visible
  fetchHeroSlides({ targetSection: toSection })
    .then((slides) => {
      if (!Array.isArray(slides) || slides.length === 0) return;
      return preloadHeroSlideImages(slides, visibleCount, 0);
    })
    .catch(() => {})
    .finally(() => {
      if (activeTransition && activeTransition.id === id) {
        activeTransition = { ...activeTransition, incomingPreloaded: true };
        emitChange();
      }
    });
}

export function triggerCategoryHeroCrossfade(transitionId) {
  if (typeof window === 'undefined') return;
  if (!activeTransition || activeTransition.id !== transitionId) return;
  if (activeTransition.isCrossfading) return;

  activeTransition = {
    ...activeTransition,
    isCrossfading: true,
  };
  emitChange();

  // Fallback cleanup safety timer in case transitionend doesn't fire (kept comfortably above 260ms)
  clearTimers();
  cleanupTimerId = window.setTimeout(() => {
    if (activeTransition && activeTransition.id === transitionId) {
      activeTransition = null;
      cleanupTimerId = null;
      emitChange();
    }
  }, CROSSFADE_DURATION_MS + 180);
}

export function completeCategoryHeroTransitionOnEnd(transitionId) {
  if (!activeTransition || activeTransition.id !== transitionId || !activeTransition.isCrossfading) return;
  clearTimers();
  activeTransition = null;
  emitChange();
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot() {
  return activeTransition;
}

function getServerSnapshot() {
  return null;
}

export function useCategoryHeroTransition(targetSection = null) {
  const transition = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  if (!transition) return null;
  if (targetSection && transition.toSection !== targetSection) return null;
  return transition;
}

/**
 * Shared hook used by both HeroSection and ObjectsHero to:
 * 1) keep the outgoing Hero snapshot metadata synchronized, and
 * 2) start the crossfade only once the target route has committed AND all
 *    visible incoming DOM <img> elements have loaded & decoded cleanly.
 */
export function useHeroTransitionController({
  section,
  pathname,
  slides,
  isLoading,
  currentIndex,
  itemsPerView,
  trackRef,
}) {
  const transition = useCategoryHeroTransition(section);

  useEffect(() => {
    registerActiveHeroSnapshot(section, { slides, currentIndex, itemsPerView });
  }, [section, slides, currentIndex, itemsPerView]);

  useEffect(() => {
    if (!transition || transition.isCrossfading) return undefined;
    if (normalizeCategoryPath(pathname) !== transition.targetPath) return undefined;
    if (isLoading || !Array.isArray(slides) || slides.length === 0) return undefined;

    let cancelled = false;
    let rafId = 0;
    const cleanups = [];
    const transitionId = transition.id;

    const triggerWhenPainted = () => {
      if (cancelled) return;
      rafId = window.requestAnimationFrame(() => {
        if (!cancelled) {
          triggerCategoryHeroCrossfade(transitionId);
        }
      });
    };

    const trackEl = trackRef?.current;
    const visibleCount = getVisibleHeroSlideCount();
    const allImgs = trackEl ? Array.from(trackEl.querySelectorAll('img')) : [];
    const visibleImgs = allImgs.slice(currentIndex, currentIndex + visibleCount);

    if (visibleImgs.length === 0) {
      triggerWhenPainted();
      return () => {
        cancelled = true;
        if (rafId) window.cancelAnimationFrame(rafId);
      };
    }

    const waitForImg = (img) =>
      new Promise((resolve) => {
        const settle = () => {
          if (typeof img.decode === 'function') {
            img.decode().catch(() => {}).finally(resolve);
          } else {
            resolve();
          }
        };
        if (img.complete) {
          settle();
          return;
        }
        const onDone = () => {
          img.removeEventListener('load', onDone);
          img.removeEventListener('error', onDone);
          settle();
        };
        img.addEventListener('load', onDone);
        img.addEventListener('error', onDone);
        cleanups.push(() => {
          img.removeEventListener('load', onDone);
          img.removeEventListener('error', onDone);
        });
      });

    Promise.allSettled(visibleImgs.map(waitForImg)).then(() => {
      triggerWhenPainted();
    });

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      cleanups.forEach((fn) => fn());
    };
  }, [transition, pathname, slides, isLoading, currentIndex, trackRef]);

  return transition;
}
