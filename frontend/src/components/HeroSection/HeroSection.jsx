'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  fetchHeroSlides,
  getCachedHeroSlides,
  seedHeroSlidesCache,
  buildHeroImageSources,
  areHeroSlidesEqual,
  getVisibleHeroSlideCount,
  scheduleOtherHeroWarmup,
} from '@/lib/siteContentCache';
import { useHeroTransitionController } from '@/lib/categoryHeroTransition';
import HeroTransitionOverlay from '@/components/Common/HeroTransitionOverlay';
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
      // Silently revalidate on idle so ISR never holds stale admin updates
      let isMountedIdle = true;
      const ctrl = new AbortController();
      const revalidateSlides = () => {
        fetchHeroSlides({ targetSection: 'VEYN-SELECTS', forceRefresh: true, signal: ctrl.signal })
          .then((fresh) => {
            if (isMountedIdle && Array.isArray(fresh) && fresh.length > 0) {
              setSlides((prev) => (areHeroSlidesEqual(prev, fresh) ? prev : fresh));
            }
          })
          .catch(() => {});
      };
      let idleId = null;
      let timerId = null;
      if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(revalidateSlides, { timeout: 2000 });
      } else {
        timerId = setTimeout(revalidateSlides, 600);
      }
      return () => {
        isMountedIdle = false;
        ctrl.abort();
        if (idleId !== null && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idleId);
        if (timerId !== null) clearTimeout(timerId);
      };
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

  // Triplicate the slides [copy1, copy2, copy3] for an infinite continuous loop
  const extendedSlides = useMemo(() => {
    if (!slides || slides.length === 0) return [];
    if (slides.length < 3) {
      return [...slides, ...slides, ...slides, ...slides, ...slides, ...slides];
    }
    return [...slides, ...slides, ...slides];
  }, [slides]);

  // Start at index 0 so slide 0 paints immediately at x: 0 without negative offscreen shifts
  const [currentIndex, setCurrentIndex] = useState(0);
  const [enableTransition, setEnableTransition] = useState(true);
  const [itemsPerView, setItemsPerView] = useState(3);
  const [isHovered, setIsHovered] = useState(false);

  const isTransitioningRef = useRef(false);
  const touchStartXRef = useRef(0);
  const touchEndXRef = useRef(0);

  const activeTransition = useHeroTransitionController({
    section: 'VEYN-SELECTS',
    pathname,
    slides,
    isLoading,
    currentIndex,
    itemsPerView,
    trackRef,
  });

  // Responsive items-per-view
  useEffect(() => {
    const handleResize = () => {
      if (typeof window !== 'undefined') {
        if (window.innerWidth < 768) {
          setItemsPerView(1); // Mobile: 1 box
        } else if (window.innerWidth < 1024) {
          setItemsPerView(2); // Tablet: 2 boxes
        } else {
          setItemsPerView(3); // Desktop/Laptop: 3 boxes
        }
      }
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Advance forward continuously (never rewind backwards)
  const handleNext = useCallback(() => {
    if (isTransitioningRef.current) return;
    isTransitioningRef.current = true;
    setEnableTransition(true);
    setCurrentIndex((prev) => prev + 1);
  }, []);

  // Move backward
  const handlePrev = useCallback(() => {
    if (isTransitioningRef.current) return;
    isTransitioningRef.current = true;
    setEnableTransition(true);
    setCurrentIndex((prev) => (prev <= 0 ? baseCount - 1 : prev - 1));
  }, [baseCount]);

  // Auto-play timer with generous initial delay to lock and stabilize LCP
  useEffect(() => {
    if (isHovered || baseCount === 0) return;
    let interval = null;
    const initialTimer = setTimeout(() => {
      interval = setInterval(() => {
        handleNext();
      }, autoPlayInterval);
    }, 12000);

    return () => {
      clearTimeout(initialTimer);
      if (interval) clearInterval(interval);
    };
  }, [isHovered, autoPlayInterval, handleNext, baseCount]);

  // Infinite Teleport Reset (seamless jump with transition disabled)
  const handleTransitionEnd = () => {
    isTransitioningRef.current = false;
    if (baseCount === 0) return;

    // Scrolled past the end of the middle set into the right copy
    if (currentIndex >= baseCount * 2) {
      setEnableTransition(false);
      setCurrentIndex(currentIndex - baseCount);
    }
    // Scrolled behind the beginning of the middle set into the left copy
    else if (currentIndex < baseCount) {
      setEnableTransition(false);
      setCurrentIndex(currentIndex + baseCount);
    }
  };

  // Touch Swipe Handlers for Mobile
  const handleTouchStart = (e) => {
    touchStartXRef.current = e.touches[0].clientX;
  };

  const handleTouchMove = (e) => {
    touchEndXRef.current = e.touches[0].clientX;
  };

  const handleTouchEnd = () => {
    const diff = touchStartXRef.current - touchEndXRef.current;
    if (Math.abs(diff) > 40) {
      if (diff > 0) {
        handleNext(); // Swiped left -> next
      } else {
        handlePrev(); // Swiped right -> prev
      }
    }
    touchStartXRef.current = 0;
    touchEndXRef.current = 0;
  };

  if (isLoading) {
    return (
      <section className="hero-carousel-section" aria-label="Featured Collection Carousel Loading">
        <div className="hero-carousel__container">
          <div className="hero-carousel__viewport">
            <div className="hero-carousel__track">
              {[1, 2, 3].map((n) => (
                <div key={n} className="hero-carousel__slide">
                  <div
                    className="hero-carousel__card-link"
                    style={{ aspectRatio: '341 / 405', backgroundColor: '#f3f3f5', width: '100%' }}
                  />
                </div>
              ))}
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
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div className="hero-carousel__container">
        {/* Slider Viewport Window */}
        <div
          className="hero-carousel__viewport"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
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
              const isInitialVisibleSlot = idx >= 0 && idx < Math.min(3, baseCount);
              const isNearVisible =
                idx >= currentIndex && idx <= currentIndex + itemsPerView;
              const isVisibleTransitionTarget =
                Boolean(activeTransition) &&
                idx >= currentIndex &&
                idx < currentIndex + transitionVisibleCount;
              const shouldEagerLoad =
                isLCP ||
                isInitialVisibleSlot ||
                isVisibleTransitionTarget ||
                (primaryImageReady && isNearVisible);
              const { src, srcSet, sizes } = buildHeroImageSources(slide.image);

              return (
                <div
                  key={`${slide.id}-${idx}`}
                  className="hero-carousel__slide"
                >
                  <Link
                    href={slide.href || '/collections/all-drops'}
                    className="hero-carousel__card-link"
                    aria-label={`${slide.title || 'Collection'} - ${slide.subtitle || ''}`}
                  >
                    <img
                      ref={
                        isInitialVisibleSlot
                          ? (el) => {
                              visibleImgRefs.current[idx] = el;
                            }
                          : undefined
                      }
                      src={src}
                      srcSet={srcSet}
                      sizes={sizes}
                      alt={`${slide.title || 'Collection'} - ${slide.subtitle || ''}`}
                      className="hero-carousel__card-image"
                      width={341}
                      height={405}
                      loading={shouldEagerLoad ? 'eager' : 'lazy'}
                      fetchPriority={
                        isLCP || isVisibleTransitionTarget
                          ? 'high'
                          : isInitialVisibleSlot
                          ? 'auto'
                          : 'low'
                      }
                      decoding={isLCP ? 'sync' : 'async'}
                      onLoad={
                        isInitialVisibleSlot
                          ? (e) => markVisibleSlotSettled(idx, e.currentTarget)
                          : undefined
                      }
                      onError={
                        isInitialVisibleSlot ? () => markVisibleSlotSettled(idx, null) : undefined
                      }
                    />
                  </Link>
                </div>
              );
            })}
          </div>
        </div>
        {activeTransition && <HeroTransitionOverlay transition={activeTransition} />}
      </div>
    </section>
  );
}
