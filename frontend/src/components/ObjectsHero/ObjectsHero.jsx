'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  fetchHeroSlides,
  getCachedHeroSlides,
  seedHeroSlidesCache,
  getHeroResponsiveImageSources,
  areHeroSlidesEqual,
  getVisibleHeroSlideCount,
  preloadHeroSlideImages,
  scheduleOtherHeroWarmup,
} from '@/lib/siteContentCache';
import { useHeroTransitionController } from '@/lib/categoryHeroTransition';
import { useHeroCarouselControls } from '@/lib/useHeroCarouselControls';
import HeroTransitionOverlay from '@/components/Common/HeroTransitionOverlay';
import HeroNavArrows from '@/components/Common/HeroNavArrows';
import { sanitizeBannerDestinationPath } from '@/lib/bannerDestinationUtils';
import './ObjectsHero.css';

export default function ObjectsHero({
  images: propImages = null,
  initialHeroSlides = null,
  autoPlayInterval = 3500,
  onHeroSlidesReady = null,
  onHeroPrimaryImageReady = null,
}) {
  const ssrSlides = Array.isArray(initialHeroSlides) && initialHeroSlides.length > 0 ? initialHeroSlides : null;
  if (ssrSlides) {
    seedHeroSlidesCache('VEYN-OBJECTS', ssrSlides);
  }

  const [images, setImages] = useState(() => {
    if (Array.isArray(propImages)) return propImages;
    if (ssrSlides) return ssrSlides;
    return getCachedHeroSlides('VEYN-OBJECTS') || [];
  });
  const [isLoading, setIsLoading] = useState(() => {
    if (Array.isArray(propImages)) return false;
    if (ssrSlides) return false;
    const cached = getCachedHeroSlides('VEYN-OBJECTS');
    return !(cached && cached.length > 0);
  });
  const [primaryImageReady, setPrimaryImageReady] = useState(false);
  const [adjacentWarmed, setAdjacentWarmed] = useState(false);
  const [autoplayReady, setAutoplayReady] = useState(false);

  const pathname = usePathname();
  const visibleImgRefs = useRef({});
  const settledVisibleSlotsRef = useRef(new Set());
  const trackRef = useRef(null);
  const slidesNotifiedRef = useRef(false);
  const imageNotifiedRef = useRef(false);

  const notifySlidesReady = useCallback(() => {
    if (!slidesNotifiedRef.current) {
      slidesNotifiedRef.current = true;
      if (typeof onHeroSlidesReady === 'function') onHeroSlidesReady();
    }
  }, [onHeroSlidesReady]);

  const notifyPrimaryImageReady = useCallback(() => {
    if (!imageNotifiedRef.current) {
      imageNotifiedRef.current = true;
      setPrimaryImageReady(true);
      setAutoplayReady(true);
      scheduleOtherHeroWarmup('VEYN-OBJECTS');
      if (typeof onHeroPrimaryImageReady === 'function') onHeroPrimaryImageReady();
    }
  }, [onHeroPrimaryImageReady]);

  const markVisibleSlotSettled = useCallback(
    (slotIdx, imgEl = null) => {
      if (imageNotifiedRef.current) return;
      const totalSlides = Array.isArray(images) ? images.length : 0;
      const neededCount = totalSlides > 0 ? Math.min(totalSlides, getVisibleHeroSlideCount()) : 0;
      if (neededCount === 0) {
        notifyPrimaryImageReady();
        return;
      }

      const completeSlot = () => {
        if (imageNotifiedRef.current) return;
        settledVisibleSlotsRef.current.add(slotIdx);
        for (let i = 0; i < neededCount; i += 1) {
          if (!settledVisibleSlotsRef.current.has(i)) return;
        }
        notifyPrimaryImageReady();
      };

      if (imgEl && imgEl.complete && imgEl.naturalWidth > 0 && typeof imgEl.decode === 'function') {
        imgEl.decode().catch(() => {}).finally(completeSlot);
      } else {
        completeSlot();
      }
    },
    [images, notifyPrimaryImageReady]
  );

  useEffect(() => {
    if (images && images.length > 0) {
      notifySlidesReady();
    }
  }, [images, notifySlidesReady]);

  useEffect(() => {
    const totalSlides = Array.isArray(images) ? images.length : 0;
    const neededCount = totalSlides > 0 ? Math.min(totalSlides, getVisibleHeroSlideCount()) : 0;
    for (let i = 0; i < neededCount; i += 1) {
      const imgEl = visibleImgRefs.current[i];
      if (imgEl && imgEl.complete) {
        markVisibleSlotSettled(i, imgEl);
      }
    }
  }, [images, markVisibleSlotSettled]);

  // Fetch dynamic hero slides via decoupled shared cache
  useEffect(() => {
    if (propImages) {
      setImages(propImages);
      setIsLoading(false);
      notifySlidesReady();
      return;
    }

    if (ssrSlides && ssrSlides.length > 0) {
      notifySlidesReady();
      return;
    }

    let isMounted = true;
    const controller = new AbortController();

    const loadSlides = async () => {
      try {
        const objectsSlides = await fetchHeroSlides({
          targetSection: 'VEYN-OBJECTS',
          signal: controller.signal,
        });
        if (!isMounted) return;
        if (Array.isArray(objectsSlides) && objectsSlides.length > 0) {
          setImages((prev) => (areHeroSlidesEqual(prev, objectsSlides) ? prev : objectsSlides));
        } else {
          notifyPrimaryImageReady();
        }
        setIsLoading(false);
        notifySlidesReady();
      } catch (err) {
        if (err?.name !== 'AbortError' && isMounted) {
          setIsLoading(false);
          notifySlidesReady();
          notifyPrimaryImageReady();
        }
      }
    };

    loadSlides();
    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [propImages, ssrSlides, notifySlidesReady, notifyPrimaryImageReady]);

  const baseCount = images.length;

  // Ensure autoplay starts promptly after initial hero render even if primary image settles slowly
  useEffect(() => {
    if (baseCount <= 1 || autoplayReady) return undefined;
    const timer = window.setTimeout(() => {
      setAutoplayReady(true);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [baseCount, autoplayReady]);

  // Triplicate the slides for continuous infinite looping (identical to HeroSection)
  const extendedSlides = useMemo(() => {
    if (!images || images.length === 0) return [];
    if (images.length === 1) return [...images];
    return [...images, ...images, ...images];
  }, [images]);

  // Start at index 0 so slide 0 paints immediately at x: 0 without negative offscreen shifts
  const {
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
    handleTouchCancel,
    handleCardClick,
  } = useHeroCarouselControls({
    baseCount,
    autoPlayInterval,
    pathname,
    isReady: autoplayReady,
  });

  const activeSlideIndex =
    baseCount > 0 ? ((currentIndex % baseCount) + baseCount) % baseCount : 0;
  const nextSlideIndex = baseCount > 1 ? (activeSlideIndex + 1) % baseCount : 0;
  const prevSlideIndex = baseCount > 1 ? (activeSlideIndex - 1 + baseCount) % baseCount : 0;

  // Preload only the upcoming viewport-appropriate hero slide once Slide 0 settles
  useEffect(() => {
    if (!primaryImageReady || baseCount <= 1) return;
    preloadHeroSlideImages(images, 1, nextSlideIndex).catch(() => {});
  }, [primaryImageReady, baseCount, images, nextSlideIndex]);

  const warmAdjacentSlides = useCallback(() => {
    if (baseCount <= 1) return;
    setAdjacentWarmed(true);
    preloadHeroSlideImages(images, 1, prevSlideIndex).catch(() => {});
    preloadHeroSlideImages(images, 1, nextSlideIndex).catch(() => {});
  }, [baseCount, images, prevSlideIndex, nextSlideIndex]);

  const handleViewportTouchStart = useCallback(
    (e) => {
      warmAdjacentSlides();
      handleTouchStart(e);
    },
    [warmAdjacentSlides, handleTouchStart]
  );

  const activeTransition = useHeroTransitionController({
    section: 'VEYN-OBJECTS',
    pathname,
    slides: images,
    isLoading,
    currentIndex,
    itemsPerView,
    trackRef,
  });

  if (isLoading) {
    return (
      <section className="objects-hero" aria-label="Loading VEYN-OBJECTS">
        <div className="objects-hero__container">
          <div className="objects-hero__viewport">
            <div className="objects-hero__track">
              <div className="objects-hero__item">
                <div
                  className="objects-hero__link"
                  style={{ backgroundColor: '#f3f3f5', width: '100%' }}
                />
              </div>
            </div>
          </div>
          {activeTransition && <HeroTransitionOverlay transition={activeTransition} />}
        </div>
      </section>
    );
  }

  if (!images || images.length === 0) {
    return null;
  }

  const transitionVisibleCount = activeTransition ? getVisibleHeroSlideCount() : 0;

  return (
    <section
      className="objects-hero"
      id="all-objects"
      aria-label="VEYN-OBJECTS Hero Showcase"
    >
      <span
        id="home"
        style={{
          position: 'relative',
          top: '-90px',
          display: 'block',
          height: 0,
          visibility: 'hidden',
        }}
      />
      <div className="objects-hero__container">
        <div
          className="objects-hero__viewport"
          onTouchStart={handleViewportTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchCancel}
        >
          <div
            ref={trackRef}
            className={`objects-hero__track ${
              enableTransition ? 'objects-hero__track--animated' : ''
            }`}
            style={{
              transform: `translate3d(calc(-1 * ${currentIndex} * (100% / var(--objects-items-per-view, ${itemsPerView}))), 0, 0)`,
            }}
            onTransitionEnd={handleTransitionEnd}
          >
            {extendedSlides.map((item, idx) => {
              const isLCP = idx === 0;
              const isInitialVisibleSlot = idx === 0;
              const logicalIdx = baseCount > 0 ? idx % baseCount : idx;
              const isVisibleTransitionTarget =
                Boolean(activeTransition) &&
                idx >= currentIndex &&
                idx < currentIndex + transitionVisibleCount;
              const isImmediateOrTeleportActive =
                primaryImageReady &&
                (logicalIdx === activeSlideIndex ||
                  logicalIdx === nextSlideIndex ||
                  (adjacentWarmed && logicalIdx === prevSlideIndex));
              const shouldEagerLoad =
                isLCP ||
                isVisibleTransitionTarget ||
                isImmediateOrTeleportActive;
              const {
                desktopSources,
                mobileSources,
                hasIndependentMobile,
              } = getHeroResponsiveImageSources(item);

              const safeItemHref = sanitizeBannerDestinationPath(item.href) || '/collections/objects-drops';
              return (
                <div
                  key={`${item.id || 'slide'}-${idx}`}
                  className="objects-hero__item"
                >
                  <Link
                    href={safeItemHref}
                    prefetch={false}
                    draggable={false}
                    onClick={(e) => handleCardClick(e, safeItemHref)}
                    className="objects-hero__link"
                    aria-label={item.alt || item.title || 'VEYN-OBJECTS'}
                  >
                    <picture className="objects-hero__picture">
                      {hasIndependentMobile && (
                        <source
                          media="(max-width: 767px)"
                          srcSet={mobileSources.srcSet || mobileSources.src}
                          sizes={mobileSources.sizes}
                          width={1080}
                          height={1920}
                        />
                      )}
                      <img
                        ref={
                          isInitialVisibleSlot
                            ? (el) => {
                                visibleImgRefs.current[idx] = el;
                              }
                            : undefined
                        }
                        src={desktopSources.src}
                        srcSet={desktopSources.srcSet}
                        sizes={desktopSources.sizes}
                        alt={item.alt || item.title || 'VEYN-OBJECTS'}
                        className="objects-hero__image"
                        style={item.objectPosition ? { objectPosition: item.objectPosition } : undefined}
                        draggable={false}
                        width={1920}
                        height={1080}
                        loading={shouldEagerLoad ? 'eager' : 'lazy'}
                        fetchPriority={
                          isLCP || isVisibleTransitionTarget
                            ? 'high'
                            : 'low'
                        }
                        decoding="async"
                        onLoad={
                          isInitialVisibleSlot
                            ? (e) => markVisibleSlotSettled(idx, e.currentTarget)
                            : undefined
                        }
                        onError={
                          isInitialVisibleSlot ? () => markVisibleSlotSettled(idx, null) : undefined
                        }
                      />
                    </picture>
                  </Link>
                </div>
              );
            })}
          </div>
        </div>
        <HeroNavArrows
          slideCount={baseCount}
          onPrev={goToPrevSlide}
          onNext={goToNextSlide}
          onWarmAdjacent={warmAdjacentSlides}
          onHoverChange={setIsHovered}
          sectionLabel="VEYN-OBJECTS hero"
        />
        {baseCount > 1 && (
          <div
            className="objects-hero__indicators"
            role="tablist"
            aria-label="VEYN-OBJECTS slide pagination"
            onMouseEnter={() => {
              warmAdjacentSlides();
              setIsHovered(true);
            }}
            onMouseLeave={() => setIsHovered(false)}
          >
            {images.map((item, idx) => {
              const isActive = idx === activeSlideIndex;
              return (
                <button
                  key={`obj-indicator-${item.id || idx}`}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={`View slide ${idx + 1} of ${baseCount}`}
                  className={`objects-hero__indicator ${
                    isActive ? 'objects-hero__indicator--active' : ''
                  }`}
                  onClick={() => goToSlide(idx)}
                />
              );
            })}
          </div>
        )}
        {activeTransition && <HeroTransitionOverlay transition={activeTransition} />}
      </div>
    </section>
  );
}
