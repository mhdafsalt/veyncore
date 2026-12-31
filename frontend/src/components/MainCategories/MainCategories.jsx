'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import {
  fetchHeroSlides,
  getVisibleHeroSlideCount,
  preloadHeroSlideImages,
} from '@/lib/siteContentCache';
import './MainCategories.css';

const CATEGORIES = [
  { id: 'VEYN-SELECTS', label: 'VEYN-SELECTS', path: '/' },
  { id: 'VEYN-OBJECTS', label: 'VEYN-OBJECTS', path: '/veyn-objects' }
];

export default function MainCategories({
  activeCategory = null,
  onSelectCategory,
  externalHidden = null,
  inSlot = false,
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [selectedCat, setSelectedCat] = useState(activeCategory);
  const [internalHidden, setInternalHidden] = useState(false);
  const isControlled = externalHidden !== null;
  const isHidden = isControlled ? Boolean(externalHidden) : internalHidden;

  const anchorYRef = useRef(0);
  const prevYRef = useRef(0);
  const dirRef = useRef(0);
  const tickingRef = useRef(false);

  // Prioritize opposite primary storefront route immediately after Hero primary image finishes loading
  useEffect(() => {
    if (!router || typeof router.prefetch !== 'function' || typeof window === 'undefined') {
      return undefined;
    }
    const targetRoute = pathname === '/veyn-objects' ? '/' : '/veyn-objects';
    let done = false;
    const warmTarget = () => {
      if (done) return;
      done = true;
      router.prefetch(targetRoute);
    };
    const onHeroReady = () => setTimeout(warmTarget, 150);
    window.addEventListener('veyncore:hero-primary-ready', onHeroReady, { once: true });
    const timer = setTimeout(warmTarget, 1200);
    return () => {
      done = true;
      clearTimeout(timer);
      window.removeEventListener('veyncore:hero-primary-ready', onHeroReady);
    };
  }, [router, pathname]);

  // Keep selectedCat synchronized with incoming activeCategory prop
  useEffect(() => {
    setSelectedCat(activeCategory || null);
  }, [activeCategory]);

  // Reset bar visibility on route or category switch
  useEffect(() => {
    if (isControlled) return undefined;
    setInternalHidden(false);
    if (typeof window !== 'undefined') {
      const y = Math.max(0, window.scrollY || window.pageYOffset || 0);
      anchorYRef.current = y;
      prevYRef.current = y;
      dirRef.current = 0;
    }
  }, [pathname, activeCategory, isControlled]);

  // Smart headroom scroll behavior when standalone (disabled when Hero scroll slot controls state)
  useEffect(() => {
    if (isControlled || typeof window === 'undefined') return undefined;

    const initialY = Math.max(0, window.scrollY || window.pageYOffset || 0);
    anchorYRef.current = initialY;
    prevYRef.current = initialY;

    const updateOnScroll = () => {
      tickingRef.current = false;
      const currentY = Math.max(0, window.scrollY || window.pageYOffset || 0);

      // Ignore scroll jumps caused while background scroll is locked by an open modal/drawer
      if (document.body.style.overflow === 'hidden') {
        prevYRef.current = currentY;
        anchorYRef.current = currentY;
        return;
      }

      if (currentY <= 72) {
        setInternalHidden(false);
        anchorYRef.current = currentY;
        prevYRef.current = currentY;
        dirRef.current = 0;
        return;
      }

      const step = currentY - prevYRef.current;
      const stepDir = step > 0 ? 1 : step < 0 ? -1 : dirRef.current;
      if (stepDir !== 0 && stepDir !== dirRef.current) {
        anchorYRef.current = prevYRef.current;
        dirRef.current = stepDir;
      }
      prevYRef.current = currentY;

      const netDelta = currentY - anchorYRef.current;
      if (netDelta > 12 && currentY > 110) {
        setInternalHidden(true);
        anchorYRef.current = currentY;
      } else if (netDelta < -12) {
        setInternalHidden(false);
        anchorYRef.current = currentY;
      }
    };

    const handleScroll = () => {
      if (!tickingRef.current) {
        tickingRef.current = true;
        window.requestAnimationFrame(updateOnScroll);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [isControlled]);

  const warmCategoryTarget = (cat) => {
    const targetUrl = cat.id === 'VEYN-OBJECTS' ? '/veyn-objects' : '/';
    if (router && typeof router.prefetch === 'function' && pathname !== targetUrl) {
      router.prefetch(targetUrl);
    }
    fetchHeroSlides({ targetSection: cat.id })
      .then((slides) => {
        if (Array.isArray(slides) && slides.length > 0) {
          return preloadHeroSlideImages(slides, getVisibleHeroSlideCount(), 0);
        }
        return undefined;
      })
      .catch(() => {});
  };

  const handleClick = (e, cat) => {
    e.preventDefault();

    // 1. Instantly move the active indicator on click
    setSelectedCat(cat.id);

    // 2. Notify parent state handler immediately
    if (onSelectCategory) {
      onSelectCategory(cat.id);
    }

    const targetUrl = cat.id === 'VEYN-OBJECTS' ? '/veyn-objects' : '/';
    const isStorefront = pathname === '/' || pathname === '/veyn-objects';

    if (isStorefront) {
      // Navigate via Next.js router when not already handled by StoreFront.handleSelectCategory
      if (!onSelectCategory && typeof window !== 'undefined' && window.location.pathname !== targetUrl) {
        router.push(targetUrl);
      }
      if (typeof window !== 'undefined' && window.scrollY > 4) {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    } else {
      // From PDP, collection pages, or any other page, navigate directly to category homepage
      router.push(targetUrl);
    }
  };

  return (
    <nav
      className={`main-categories ${inSlot ? 'main-categories--in-slot' : ''} ${
        isHidden ? 'main-categories--hidden' : ''
      }`}
      aria-label="Main category navigation"
      aria-hidden={isHidden}
    >
      <div className="main-categories__list" role="tablist">
        {CATEGORIES.map((cat) => {
          const isActive = selectedCat === cat.id;
          return (
            <div
              key={cat.id}
              className={`main-categories__item ${
                isActive ? 'main-categories__item--active' : ''
              }`}
              role="presentation"
            >
              <button
                type="button"
                className={`main-categories__link ${
                  isActive ? 'main-categories__link--active' : ''
                }`}
                role="tab"
                aria-selected={isActive}
                tabIndex={isHidden ? -1 : undefined}
                onMouseEnter={() => warmCategoryTarget(cat)}
                onTouchStart={() => warmCategoryTarget(cat)}
                onFocus={() => warmCategoryTarget(cat)}
                onClick={(e) => handleClick(e, cat)}
              >
                <span className="main-categories__text">{cat.label}</span>
              </button>
            </div>
          );
        })}
      </div>
    </nav>
  );
}
