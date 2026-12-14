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
      let isMountedIdle = true;
      const ctrl = new AbortController();
      const revalidateSlides = () => {
        fetchHeroSlides({ targetSection: 'VEYN-OBJECTS', forceRefresh: true, signal: ctrl.signal })
          .then((fresh) => {
            if (isMountedIdle && Array.isArray(fresh) && fresh.length > 0) {
              setImages((prev) => (areHeroSlidesEqual(prev, fresh) ? prev : fresh));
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

  // Triplicate the slides for continuous infinite looping (identical to HeroSection)
  const extendedSlides = useMemo(() => {
    if (!images || images.length === 0) return [];
    if (images.length < 3) {
      return [...images, ...images, ...images, ...images, ...images, ...images];
    }
    return [...images, ...images, ...images];
  }, [images]);

  // Start at index 0 so slide 0 paints immediately at x: 0 without negative offscreen shifts
  const [currentIndex, setCurrentIndex] = useState(0);
  const [enableTransition, setEnableTransition] = useState(true);
  const [itemsPerView, setItemsPerView] = useState(3);
  const [isHovered, setIsHovered] = useState(false);

  const isTransitioningRef = useRef(false);
  const touchStartXRef = useRef(0);
  const touchEndXRef = useRef(0);

  const activeTransition = useHeroTransitionController({
    section: 'VEYN-OBJECTS',
    pathname,
    slides: images,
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

  // Advance forward continuously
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

  // Infinite Teleport Reset
  const handleTransitionEnd = () => {
    isTransitioningRef.current = false;
    if (baseCount === 0) return;

    if (currentIndex >= baseCount * 2) {
      setEnableTransition(false);
      setCurrentIndex(currentIndex - baseCount);
    } else if (currentIndex < baseCount) {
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
        handleNext();
      } else {
        handlePrev();
      }
    }
    touchStartXRef.current = 0;
    touchEndXRef.current = 0;
  };

  if (isLoading) {
    return (
      <section className="objects-hero" aria-label="Loading VEYN-OBJECTS">
        <div className="objects-hero__container">
          <div className="objects-hero__viewport">
            <div className="objects-hero__track">
              {[1, 2, 3].map((n) => (
                <div key={n} className="objects-hero__item">
                  <div
                    className="objects-hero__link"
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

  if (!images || images.length === 0) {
    return null;
  }

  const transitionVisibleCount = activeTransition ? getVisibleHeroSlideCount() : 0;

  return (
    <section
      className="objects-hero"
      id="all-objects"
      aria-label="VEYN-OBJECTS Hero Showcase"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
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
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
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
              const { src, srcSet, sizes } = buildHeroImageSources(item.image);

              return (
                <div
                  key={`${item.id || 'slide'}-${idx}`}
                  className="objects-hero__item"
                >
                  <Link
                    href={item.href || '/collections/objects-drops'}
                    className="objects-hero__link"
                    aria-label={item.alt || item.title || 'VEYN-OBJECTS'}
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
                      alt={item.alt || item.title || 'VEYN-OBJECTS'}
                      className="objects-hero__image"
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
