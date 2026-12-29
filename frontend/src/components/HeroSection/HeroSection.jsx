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
import './HeroSection.css';

export default function HeroSection({
  slides: propSlides = null,
  initialHeroSlides = null,
  autoPlayInterval = 3500,
  onHeroSlidesReady = null,
  onHeroPrimaryImageReady = null,
}) {
  const ssrSlides = Array.isArray(initialHeroSlides) && initialHeroSlides.length > 0 ? initialHeroSlides : null;
  if (ssrSlides) {
    seedHeroSlidesCache('VEYN-SELECTS', ssrSlides);
  }

  const [slides, setSlides] = useState(() => {
    if (Array.isArray(propSlides) && propSlides.length > 0) return propSlides;
    if (ssrSlides) return ssrSlides;
    return getCachedHeroSlides('VEYN-SELECTS') || [];
  });
  const [isLoading, setIsLoading] = useState(() => {
    if (Array.isArray(propSlides) && propSlides.length > 0) return false;
    if (ssrSlides) return false;
    const cached = getCachedHeroSlides('VEYN-SELECTS');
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
      scheduleOtherHeroWarmup('VEYN-SELECTS');
      if (typeof onHeroPrimaryImageReady === 'function') onHeroPrimaryImageReady();
    }
  }, [onHeroPrimaryImageReady]);

  const markVisibleSlotSettled = useCallback(
    (slotIdx, imgEl = null) => {
      if (imageNotifiedRef.current) return;
      const totalSlides = Array.isArray(slides) ? slides.length : 0;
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
    [slides, notifyPrimaryImageReady]
  );

  // Ensure initial slides callback fires promptly when SSR or cached slides are already available
  useEffect(() => {
    if (slides && slides.length > 0) {
      notifySlidesReady();
    }
  }, [slides, notifySlidesReady]);

  // Check if SSR-rendered visible Hero images already finished loading before hydration
  useEffect(() => {
    const totalSlides = Array.isArray(slides) ? slides.length : 0;
    const neededCount = totalSlides > 0 ? Math.min(totalSlides, getVisibleHeroSlideCount()) : 0;
    for (let i = 0; i < neededCount; i += 1) {
      const imgEl = visibleImgRefs.current[i];
      if (imgEl && imgEl.complete) {
        markVisibleSlotSettled(i, imgEl);
      }
    }
  }, [slides, markVisibleSlotSettled]);

  // Fetch / validate Hero slides via decoupled shared cache (AbortController never aborts shared request)
  useEffect(() => {
    if (Array.isArray(propSlides) && propSlides.length > 0) {
      setSlides(propSlides);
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
        const result = await fetchHeroSlides({
          targetSection: 'VEYN-SELECTS',
          signal: controller.signal,
        });
        if (!isMounted) return;
        if (Array.isArray(result) && result.length > 0) {
          setSlides((prev) => (areHeroSlidesEqual(prev, result) ? prev : result));
        } else if (!slides || slides.length === 0) {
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
  }, [propSlides, ssrSlides, notifySlidesReady, notifyPrimaryImageReady]);

  const baseCount = slides.length;

  // Ensure autoplay starts promptly after initial hero render even if primary image settles slowly
  useEffect(() => {
    if (baseCount <= 1 || autoplayReady) return undefined;
    const timer = window.setTimeout(() => {
      setAutoplayReady(true);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [baseCount, autoplayReady]);

  // Triplicate the slides [copy1, copy2, copy3] for an infinite continuous loop
  const extendedSlides = useMemo(() => {
    if (!slides || slides.length === 0) return [];
    if (slides.length === 1) return [...slides];
    return [...slides, ...slides, ...slides];
  }, [slides]);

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
    preloadHeroSlideImages(slides, 1, nextSlideIndex).catch(() => {});
  }, [primaryImageReady, baseCount, slides, nextSlideIndex]);

  const warmAdjacentSlides = useCallback(() => {
    if (baseCount <= 1) return;
    setAdjacentWarmed(true);
    preloadHeroSlideImages(slides, 1, prevSlideIndex).catch(() => {});
    preloadHeroSlideImages(slides, 1, nextSlideIndex).catch(() => {});
  }, [baseCount, slides, prevSlideIndex, nextSlideIndex]);

  const handleViewportTouchStart = useCallback(
    (e) => {
      warmAdjacentSlides();
      handleTouchStart(e);
    },
    [warmAdjacentSlides, handleTouchStart]
  );

  const activeTransition = useHeroTransitionController({
    section: 'VEYN-SELECTS',
    pathname,
    slides,
    isLoading,
    currentIndex,
    itemsPerView,
    trackRef,
  });

  if (isLoading) {
    return (
      <section className="hero-carousel-section" aria-label="Featured Collection Carousel Loading">
        <div className="hero-carousel__container">
          <div className="hero-carousel__viewport">
            <div className="hero-carousel__track">
              <div className="hero-carousel__slide">
                <div
                  className="hero-carousel__card-link"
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

  if (!slides || slides.length === 0) {
    return null;
  }

  const transitionVisibleCount = activeTransition ? getVisibleHeroSlideCount() : 0;

  return (
    <section
      className="hero-carousel-section"
      id="home"
      aria-label="Featured Collections Infinite Carousel"
    >
      <div className="hero-carousel__container">
        {/* Slider Viewport Window */}
        <div
          className="hero-carousel__viewport"
          onTouchStart={handleViewportTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchCancel}
        >
          <div
            ref={trackRef}
            className={`hero-carousel__track ${
              enableTransition ? 'hero-carousel__track--animated' : ''
            }`}
            style={{
              transform: `translate3d(calc(-1 * ${currentIndex} * (100% / var(--hero-items-per-view, ${itemsPerView}))), 0, 0)`,
            }}
            onTransitionEnd={handleTransitionEnd}
          >
            {extendedSlides.map((slide, idx) => {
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
              } = getHeroResponsiveImageSources(slide);

              const safeSlideHref = sanitizeBannerDestinationPath(slide.href) || '/collections/all-drops';
              return (
                <div
                  key={`${slide.id}-${idx}`}
                  className="hero-carousel__slide"
                >
                  <Link
                    href={safeSlideHref}
                    prefetch={false}
                    draggable={false}
                    onClick={(e) => handleCardClick(e, safeSlideHref)}
                    className="hero-carousel__card-link"
                    aria-label={`${slide.title || 'Collection'} - ${slide.subtitle || ''}`}
                  >
                    <picture className="hero-carousel__picture">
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
                        alt={[slide.title || 'VEYN-SELECTS', slide.subtitle].filter(Boolean).join(' – ')}
                        className="hero-carousel__card-image"
                        style={slide.objectPosition ? { objectPosition: slide.objectPosition } : undefined}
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
          sectionLabel="VEYN-SELECTS hero"
        />
        {baseCount > 1 && (
          <div
            className="hero-carousel__indicators"
            role="tablist"
            aria-label="Hero slide pagination"
            onMouseEnter={() => {
              warmAdjacentSlides();
              setIsHovered(true);
            }}
            onMouseLeave={() => setIsHovered(false)}
          >
            {slides.map((slide, idx) => {
              const isActive = idx === activeSlideIndex;
              return (
                <button
                  key={`indicator-${slide.id || idx}`}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={`View slide ${idx + 1} of ${baseCount}`}
                  className={`hero-carousel__indicator ${
                    isActive ? 'hero-carousel__indicator--active' : ''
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
