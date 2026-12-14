'use client';

import React, { useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Navbar from '@/components/Navbar/Navbar';
import MainCategories from '@/components/MainCategories/MainCategories';
import SubCategories from '@/components/SubCategories/SubCategories';
import HeroSection from '@/components/HeroSection/HeroSection';
import NewArrivals from '@/components/NewArrivals/NewArrivals';
import ImageBanner from '@/components/ImageBanner/ImageBanner';
import CategoryFits from '@/components/CategoryFits/CategoryFits';
import VeynObjects from '@/components/VeynObjects/VeynObjects';
import Footer from '@/components/Footer/Footer';
import VeyncoreLoader from '@/components/VeyncoreLoader/VeyncoreLoader';
import { seedAnnouncementsCache } from '@/components/AnnouncementBar/AnnouncementBar';
import { seedAllHeroSlidesCache } from '@/lib/siteContentCache';
import {
  beginCategoryHeroTransition,
  cancelCategoryHeroTransition,
  useCategoryHeroTransition,
} from '@/lib/categoryHeroTransition';

// In-memory flag: prevents re-triggering loader during in-page tab switches,
// but runs cleanly on initial page entry and page refresh
let hasIntroPlayed = false;

/**
 * Unified StoreFront Component
 * Drives both VEYN-SELECTS and VEYN-OBJECTS with instant in-place tab switching (zero refresh)
 */
export default function StoreFront({
  initialCategory = 'VEYN-SELECTS',
  initialHeroSlides = null,
  initialAllHeroSlides = null,
  initialSubcategories = null,
  initialAnnouncements = null,
  initialObjectsProducts = null,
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
  const [isLoading, setIsLoading] = useState(() => !hasIntroPlayed);
  const [activeDesktopSizeCardKey, setActiveDesktopSizeCardKey] = useState(null);
  const [heroPrimaryImageReady, setHeroPrimaryImageReady] = useState(false);
  const [newArrivalsReady, setNewArrivalsReady] = useState(false);
  const activeHeroTransition = useCategoryHeroTransition();
  const latchedSteadyCategoryRef = useRef(null);
  const userSwitchedCategoryRef = useRef(false);
  if (activeHeroTransition?.toSection === activeCategory) {
    latchedSteadyCategoryRef.current = activeCategory;
  } else if (latchedSteadyCategoryRef.current && latchedSteadyCategoryRef.current !== activeCategory) {
    latchedSteadyCategoryRef.current = null;
  }
  const suppressWrapperFade =
    isLoading ||
    !hasIntroPlayed ||
    !userSwitchedCategoryRef.current ||
    Boolean(activeHeroTransition) ||
    latchedSteadyCategoryRef.current === activeCategory;

  const handleLoaderComplete = useCallback(() => {
    hasIntroPlayed = true;
    setIsLoading(false);
  }, []);

  const handleHeroPrimaryImageReady = useCallback(() => {
    setHeroPrimaryImageReady(true);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('veyncore:hero-primary-ready'));
    }
  }, []);

  const handleNewArrivalsReady = useCallback(() => {
    setNewArrivalsReady(true);
  }, []);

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
      {/* Veyncore Full-Screen Intro Loader - Reveals as soon as brand beat & visible Hero images decode */}
      {isLoading && (
        <VeyncoreLoader
          duration={280}
          maxDuration={2500}
          isReady={heroPrimaryImageReady}
          onComplete={handleLoaderComplete}
        />
      )}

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

        {/* 4. SubCategories (SSR-hydrated zero-skeleton navigation; revalidates silently after Hero ready) */}
        <SubCategories
          activeMainCategory={activeCategory}
          canFetchSecondary={heroPrimaryImageReady}
          initialSubcategories={initialSubcategories}
        />

        {/* 5. Dynamic Content: VEYN-SELECTS vs VEYN-OBJECTS (Smooth Crossfade Hero Transition) */}
        <div
          key={activeCategory}
          className={suppressWrapperFade ? undefined : 'storefront-content-fade'}
        >
          {activeCategory === 'VEYN-OBJECTS' ? (
            <VeynObjects
              activeSizeCardKey={activeDesktopSizeCardKey}
              onSizeCardChange={setActiveDesktopSizeCardKey}
              initialHeroSlides={initialCategory === 'VEYN-OBJECTS' ? initialHeroSlides : null}
              initialObjectsProducts={initialObjectsProducts}
              onHeroPrimaryImageReady={handleHeroPrimaryImageReady}
            />
          ) : (
            <>
              {/* Hero Section (3-box seamless auto/manual carousel) */}
              <HeroSection
                initialHeroSlides={initialCategory === 'VEYN-SELECTS' ? initialHeroSlides : null}
                onHeroPrimaryImageReady={handleHeroPrimaryImageReady}
              />

              {/* Shop New Arrivals (Responsive 4-col/2-col grid with veyncult styling) */}
              <NewArrivals
                activeSizeCardKey={activeDesktopSizeCardKey}
                onSizeCardChange={setActiveDesktopSizeCardKey}
                canFetch={heroPrimaryImageReady}
                onDataReady={handleNewArrivalsReady}
              />

              {/* Editorial Campaign Image Banner positioned right below SHOP NEW ARRIVALS View all button */}
              <ImageBanner
                targetSection="VEYN-SELECTS"
                canFetch={heroPrimaryImageReady && newArrivalsReady}
              />

              {/* Fit Categories Showcase (BAGGY, BOOTCUT, WIDE, STRAIGHT swipeable rows with 6 cards & View all) */}
              <CategoryFits
                activeSizeCardKey={activeDesktopSizeCardKey}
                onSizeCardChange={setActiveDesktopSizeCardKey}
                canFetch={heroPrimaryImageReady && newArrivalsReady}
              />
            </>
          )}
        </div>

        {/* 6. Modern VEYNCORE Footer */}
        <Footer showBanner={false} activeMainCategory={activeCategory} />
      </main>
    </>
  );
}
