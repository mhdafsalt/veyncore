'use client';

import React, { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Navbar from '@/components/Navbar/Navbar';
import MainCategories from '@/components/MainCategories/MainCategories';
import SubCategories from '@/components/SubCategories/SubCategories';
import Footer from '@/components/Footer/Footer';
import VeyncoreLoader from '@/components/VeyncoreLoader/VeyncoreLoader';
import { seedAnnouncementsCache } from '@/components/AnnouncementBar/AnnouncementBar';
import { seedAllHeroSlidesCache, seedBottomBannerCache } from '@/lib/siteContentCache';
import {
  beginCategoryHeroTransition,
  cancelCategoryHeroTransition,
  useCategoryHeroTransition,
} from '@/lib/categoryHeroTransition';
import {
  syncNavigationPathname,
  shouldShowStorefrontIntro,
  hasSeenStorefrontIntroInSession,
  markStorefrontIntroCompleted,
} from '@/lib/navigationIntroState';
import { StorefrontProvider } from '@/context/StorefrontContext';

/**
 * Persistent Unified StoreFront Shell
 * Wraps / (VEYN-SELECTS) and /veyn-objects (VEYN-OBJECTS) inside (storefront)/layout.jsx
 * so header, navigation bars, footer, and active page stay mounted with zero blank frames.
 */
export default function StoreFront({
  initialCategory = null,
  initialHeroSlides = null,
  initialAllHeroSlides = null,
  initialSubcategories = null,
  initialAnnouncements = null,
  initialBottomBanner = null,
  initialBottomBannerObjects = null,
  initialObjectsProducts = null,
  renderSelects = null,
  renderObjects = null,
  children = null,
}) {
  if (Array.isArray(initialAllHeroSlides) && initialAllHeroSlides.length > 0) {
    seedAllHeroSlidesCache(initialAllHeroSlides);
  }

  const router = useRouter();
  const pathname = usePathname();

  syncNavigationPathname(pathname);

  useLayoutEffect(() => {
    if (Array.isArray(initialAnnouncements) && initialAnnouncements.length > 0) {
      seedAnnouncementsCache(initialAnnouncements);
    }
    if (initialBottomBanner) {
      seedBottomBannerCache('VEYN-SELECTS', initialBottomBanner);
    }
    if (initialBottomBannerObjects) {
      seedBottomBannerCache('VEYN-OBJECTS', initialBottomBannerObjects);
    }
    if (hasSeenStorefrontIntroInSession()) {
      markStorefrontIntroCompleted();
      setShowIntroOverlay(false);
    }
  }, [initialAnnouncements, initialBottomBanner, initialBottomBannerObjects]);

  const routeCategory =
    pathname === '/veyn-objects'
      ? 'VEYN-OBJECTS'
      : pathname === '/'
      ? 'VEYN-SELECTS'
      : initialCategory || 'VEYN-SELECTS';

  const [optimisticCategory, setOptimisticCategory] = useState(null);
  const [showIntroOverlay, setShowIntroOverlay] = useState(() =>
    shouldShowStorefrontIntro(pathname)
  );
  const [activeDesktopSizeCardKey, setActiveDesktopSizeCardKey] = useState(null);

  const activeCategory = optimisticCategory || routeCategory;

  const handleIntroComplete = useCallback(() => {
    markStorefrontIntroCompleted();
    setShowIntroOverlay(false);
  }, []);

  const activeHeroTransition = useCategoryHeroTransition();
  const latchedSteadyCategoryRef = useRef(null);
  const userSwitchedCategoryRef = useRef(false);
  if (activeHeroTransition?.toSection === routeCategory) {
    latchedSteadyCategoryRef.current = routeCategory;
  } else if (latchedSteadyCategoryRef.current && latchedSteadyCategoryRef.current !== routeCategory) {
    latchedSteadyCategoryRef.current = null;
  }
  const suppressWrapperFade =
    !userSwitchedCategoryRef.current ||
    Boolean(activeHeroTransition) ||
    latchedSteadyCategoryRef.current === routeCategory;

  const handleHeroPrimaryImageReady = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('veyncore:hero-primary-ready'));
    }
  }, []);

  const handleNewArrivalsReady = useCallback(() => {}, []);

  // Prefetch opposite storefront route once Hero has painted so category toggle stays prioritized
  useEffect(() => {
    if (!router || typeof router.prefetch !== 'function' || typeof window === 'undefined') {
      return undefined;
    }
    const oppositeRoute = routeCategory === 'VEYN-OBJECTS' ? '/' : '/veyn-objects';
    let done = false;
    const prefetchOpposite = () => {
      if (done) return;
      done = true;
      router.prefetch(oppositeRoute);
    };
    window.addEventListener('veyncore:hero-primary-ready', prefetchOpposite, { once: true });
    const timer = setTimeout(prefetchOpposite, 900);
    return () => {
      done = true;
      clearTimeout(timer);
      window.removeEventListener('veyncore:hero-primary-ready', prefetchOpposite);
    };
  }, [router, routeCategory]);

  // Clear optimistic pending state when Next.js commits the target pathname
  useEffect(() => {
    setOptimisticCategory(null);
    setActiveDesktopSizeCardKey(null);
  }, [pathname]);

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

  // Synchronize state on browser back/forward navigation
  useEffect(() => {
    const handlePopState = () => {
      cancelCategoryHeroTransition();
      setOptimisticCategory(null);
      setActiveDesktopSizeCardKey(null);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Route-aware category switch that preserves visible outgoing content until incoming route commits
  const handleSelectCategory = useCallback(
    (catId) => {
      markStorefrontIntroCompleted();
      setShowIntroOverlay(false);
      userSwitchedCategoryRef.current = true;
      const fromCat = optimisticCategory || routeCategory;
      if (
        (fromCat === 'VEYN-SELECTS' && catId === 'VEYN-OBJECTS') ||
        (fromCat === 'VEYN-OBJECTS' && catId === 'VEYN-SELECTS')
      ) {
        beginCategoryHeroTransition(fromCat, catId);
      }

      setActiveDesktopSizeCardKey(null);
      const targetUrl = catId === 'VEYN-OBJECTS' ? '/veyn-objects' : '/';
      if (typeof window !== 'undefined' && window.location.pathname !== targetUrl) {
        setOptimisticCategory(catId);
        router.push(targetUrl);
      } else {
        setOptimisticCategory(null);
      }
    },
    [optimisticCategory, routeCategory, router]
  );

  const storefrontContextValue = useMemo(
    () => ({
      activeSizeCardKey: activeDesktopSizeCardKey,
      onSizeCardChange: setActiveDesktopSizeCardKey,
      onHeroPrimaryImageReady: handleHeroPrimaryImageReady,
      onNewArrivalsReady: handleNewArrivalsReady,
    }),
    [activeDesktopSizeCardKey, handleHeroPrimaryImageReady, handleNewArrivalsReady]
  );

  return (
    <>
      {showIntroOverlay && <VeyncoreLoader onComplete={handleIntroComplete} />}

      <div className="min-h-screen bg-white text-black">
        {/* 2. Navbar (Persistent across / and /veyn-objects) */}
        <Navbar
          activeMainCategory={activeCategory}
          onSelectCategory={handleSelectCategory}
        />

        {/* 3. Primary Categories Bar: VEYN-SELECTS & VEYN-OBJECTS */}
        <MainCategories
          activeCategory={activeCategory}
          onSelectCategory={handleSelectCategory}
        />

        {/* 4. Secondary Subcategories Navigation (Must stay immediate sibling of .main-categories) */}
        <SubCategories
          activeMainCategory={activeCategory}
          initialSubcategories={initialSubcategories}
        />

        {/* 5. Active Storefront Route Content */}
        <StorefrontProvider value={storefrontContextValue}>
          <div
            key={routeCategory}
            className={suppressWrapperFade ? undefined : 'storefront-content-fade'}
          >
            {children !== null && children !== undefined
              ? children
              : routeCategory === 'VEYN-OBJECTS'
              ? renderObjects &&
                renderObjects({
                  activeSizeCardKey: activeDesktopSizeCardKey,
                  onSizeCardChange: setActiveDesktopSizeCardKey,
                  initialHeroSlides:
                    initialCategory === 'VEYN-OBJECTS' ? initialHeroSlides : null,
                  initialObjectsProducts,
                  onHeroPrimaryImageReady: handleHeroPrimaryImageReady,
                })
              : renderSelects &&
                renderSelects({
                  initialHeroSlides:
                    initialCategory === 'VEYN-SELECTS' ? initialHeroSlides : null,
                  activeSizeCardKey: activeDesktopSizeCardKey,
                  onSizeCardChange: setActiveDesktopSizeCardKey,
                  onHeroPrimaryImageReady: handleHeroPrimaryImageReady,
                  onNewArrivalsReady: handleNewArrivalsReady,
                })}
          </div>
        </StorefrontProvider>

        {/* 6. Global Footer (Persistent across / and /veyn-objects) */}
        <Footer />
      </div>
    </>
  );
}
