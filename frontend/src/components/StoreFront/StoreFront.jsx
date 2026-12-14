'use client';

import React, { useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Navbar from '@/components/Navbar/Navbar';
import MainCategories from '@/components/MainCategories/MainCategories';
import SubCategories from '@/components/SubCategories/SubCategories';
import Footer from '@/components/Footer/Footer';
import VeyncoreLoader from '@/components/VeyncoreLoader/VeyncoreLoader';
import { seedAnnouncementsCache } from '@/components/AnnouncementBar/AnnouncementBar';
import { seedAllHeroSlidesCache } from '@/lib/siteContentCache';
import {
  beginCategoryHeroTransition,
  cancelCategoryHeroTransition,
  useCategoryHeroTransition,
} from '@/lib/categoryHeroTransition';

// Plays non-blocking intro reveal once per browser session load without blocking route switches
let hasIntroPlayed = false;

/**
 * Unified StoreFront Component
 * Drives both VEYN-SELECTS and VEYN-OBJECTS with instant Frame-0 render and in-place tab switching
 */
export default function StoreFront({
  initialCategory = 'VEYN-SELECTS',
  initialHeroSlides = null,
  initialAllHeroSlides = null,
  initialSubcategories = null,
  initialAnnouncements = null,
  initialObjectsProducts = null,
  renderSelects = null,
  renderObjects = null,
}) {
  if (Array.isArray(initialAllHeroSlides) && initialAllHeroSlides.length > 0) {
    seedAllHeroSlidesCache(initialAllHeroSlides);
  }

  useLayoutEffect(() => {
    if (Array.isArray(initialAnnouncements) && initialAnnouncements.length > 0) {
      seedAnnouncementsCache(initialAnnouncements);
    }
  }, [initialAnnouncements]);

  const router = useRouter();
  const pathname = usePathname();
  const [activeCategory, setActiveCategory] = useState(initialCategory);
  const [showIntroOverlay, setShowIntroOverlay] = useState(() => !hasIntroPlayed);
  const [activeDesktopSizeCardKey, setActiveDesktopSizeCardKey] = useState(null);

  const handleIntroComplete = useCallback(() => {
    hasIntroPlayed = true;
    setShowIntroOverlay(false);
  }, []);
  const activeHeroTransition = useCategoryHeroTransition();
  const latchedSteadyCategoryRef = useRef(null);
  const userSwitchedCategoryRef = useRef(false);
  if (activeHeroTransition?.toSection === activeCategory) {
    latchedSteadyCategoryRef.current = activeCategory;
  } else if (latchedSteadyCategoryRef.current && latchedSteadyCategoryRef.current !== activeCategory) {
    latchedSteadyCategoryRef.current = null;
  }
  const suppressWrapperFade =
    !userSwitchedCategoryRef.current ||
    Boolean(activeHeroTransition) ||
    latchedSteadyCategoryRef.current === activeCategory;

  const handleHeroPrimaryImageReady = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('veyncore:hero-primary-ready'));
    }
  }, []);

  const handleNewArrivalsReady = useCallback(() => {}, []);

  // Prefetch both storefront routes so client-side category switching is instantaneous
  useEffect(() => {
    if (router && typeof router.prefetch === 'function') {
      router.prefetch('/');
      router.prefetch('/veyn-objects');
    }
  }, [router]);

  // Synchronize category state when initialCategory or Next.js pathname changes
  useEffect(() => {
    const browserPath = typeof window !== 'undefined' ? window.location.pathname : pathname;
    if (browserPath === '/veyn-objects' || pathname === '/veyn-objects') {
      setActiveCategory('VEYN-OBJECTS');
    } else if (browserPath === '/' || pathname === '/') {
      setActiveCategory('VEYN-SELECTS');
    } else {
      setActiveCategory(initialCategory);
    }
    setActiveDesktopSizeCardKey(null);
  }, [initialCategory, pathname]);

  // Clear desktop active size popup if viewport resizes into mobile breakpoint (<= 768px)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleResize = () => {
      if (window.innerWidth <= 768) {
        setActiveDesktopSizeCardKey(null);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Synchronize category state on browser back/forward navigation
  useEffect(() => {
    const handlePopState = () => {
      cancelCategoryHeroTransition();
      if (typeof window !== 'undefined') {
        const path = window.location.pathname;
        if (path === '/veyn-objects') {
          setActiveCategory('VEYN-OBJECTS');
        } else if (path === '/') {
          setActiveCategory('VEYN-SELECTS');
        }
        setActiveDesktopSizeCardKey(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Route-aware category switch preserving valid Next.js App Router history state
  const handleSelectCategory = useCallback(
    (catId) => {
      userSwitchedCategoryRef.current = true;
      if (
        (activeCategory === 'VEYN-SELECTS' && catId === 'VEYN-OBJECTS') ||
        (activeCategory === 'VEYN-OBJECTS' && catId === 'VEYN-SELECTS')
      ) {
        beginCategoryHeroTransition(activeCategory, catId);
      }
      setActiveCategory(catId);
      setActiveDesktopSizeCardKey(null);
      const targetUrl = catId === 'VEYN-OBJECTS' ? '/veyn-objects' : '/';
      if (typeof window !== 'undefined' && window.location.pathname !== targetUrl) {
        router.push(targetUrl);
      }
    },
    [activeCategory, router]
  );

  return (
    <>
      {showIntroOverlay && <VeyncoreLoader onComplete={handleIntroComplete} />}
      <main>
        {/* 1. Navbar (Permanently Sticky at top: 0) */}
        <Navbar
          activeMainCategory={activeCategory}
          onSelectCategory={handleSelectCategory}
        />

        {/* 3. Main Categories (Sticky: hides on scroll down, reveals cleanly on scroll up) */}
        <MainCategories
          activeCategory={activeCategory}
          onSelectCategory={handleSelectCategory}
        />

        {/* 4. SubCategories (SSR-hydrated zero-skeleton navigation) */}
        <SubCategories
          activeMainCategory={activeCategory}
          canFetchSecondary={true}
          initialSubcategories={initialSubcategories}
        />

        {/* 5. Dynamic Content: VEYN-SELECTS vs VEYN-OBJECTS */}
        <div
          key={activeCategory}
          className={suppressWrapperFade ? undefined : 'storefront-content-fade'}
        >
          {activeCategory === 'VEYN-OBJECTS'
            ? renderObjects &&
              renderObjects({
                activeSizeCardKey: activeDesktopSizeCardKey,
                onSizeCardChange: setActiveDesktopSizeCardKey,
                initialHeroSlides: initialCategory === 'VEYN-OBJECTS' ? initialHeroSlides : null,
                initialObjectsProducts,
                onHeroPrimaryImageReady: handleHeroPrimaryImageReady,
              })
            : renderSelects &&
              renderSelects({
                initialHeroSlides: initialCategory === 'VEYN-SELECTS' ? initialHeroSlides : null,
                activeSizeCardKey: activeDesktopSizeCardKey,
                onSizeCardChange: setActiveDesktopSizeCardKey,
                onHeroPrimaryImageReady: handleHeroPrimaryImageReady,
                onNewArrivalsReady: handleNewArrivalsReady,
              })}
        </div>

        {/* 6. Modern VEYNCORE Footer */}
        <Footer showBanner={false} activeMainCategory={activeCategory} />
      </main>
    </>
  );
}
