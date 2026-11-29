'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { API_BASE_URL } from '@/lib/constants';
import { optimizeImageUrl } from '@/lib/imageUtils';
import './HeroSection.css';

export default function HeroSection({
  slides: propSlides = null,
  autoPlayInterval = 3500,
}) {
  const [slides, setSlides] = useState(() => (Array.isArray(propSlides) ? propSlides : []));
  const [isLoading, setIsLoading] = useState(() => !Array.isArray(propSlides));

  // Fetch dynamic hero slides from backend immediately without artificial delay
  useEffect(() => {
    if (propSlides) {
      setSlides(propSlides);
      setIsLoading(false);
      return;
    }

    let isMounted = true;
    const controller = new AbortController();

    const fetchHeroSlides = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/content/heroSlides?t=${Date.now()}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const data = await res.json();
        if (isMounted && res.ok && data.success && Array.isArray(data.data)) {
          const selectsSlides = data.data
            .filter((s) => s.targetSection === 'VEYN-SELECTS' && s.active !== false)
            .sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));
          setSlides(selectsSlides);
        }
      } catch (err) {
        if (err.name !== 'AbortError') {
          // Silently preserve state on unexpected network error
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    fetchHeroSlides();
    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [propSlides]);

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
        </div>
      </section>
    );
  }

  if (!slides || slides.length === 0) {
    return null;
  }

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
                      src={optimizeImageUrl(slide.image, 650)}
                      alt={`${slide.title || 'Collection'} - ${slide.subtitle || ''}`}
                      className="hero-carousel__card-image"
                      width={341}
                      height={405}
                      loading="eager"
                      fetchPriority={isLCP ? 'high' : 'auto'}
                      decoding="sync"
                    />
                  </Link>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
