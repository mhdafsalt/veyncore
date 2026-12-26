'use client';

import React, { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Navbar from '@/components/Navbar/Navbar';
import MainCategories from '@/components/MainCategories/MainCategories';
import SubCategories from '@/components/SubCategories/SubCategories';
import Footer from '@/components/Footer/Footer';
import VeyncoreLoader from '@/components/VeyncoreLoader/VeyncoreLoader';
import { seedAnnouncementsCache } from '@/components/AnnouncementBar/AnnouncementBar';
import { seedAllHeroSlidesCache, seedBottomBannerCache, seedPromotionalBannersCache } from '@/lib/siteContentCache';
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
  initialPromotionalBanners = null,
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
    if (Array.isArray(initialPromotionalBanners)) {
      seedPromotionalBannersCache(initialPromotionalBanners);
    }
    if (hasSeenStorefrontIntroInSession()) {
      markStorefrontIntroCompleted();
      setShowIntroOverlay(false);
    }
  }, [initialAnnouncements, initialBottomBanner, initialBottomBannerObjects, initialPromotionalBanners]);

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
  const [isSubcategoryNavActive, setIsSubcategoryNavActive] = useState(false);

  const navSlotRef = useRef(null);
  const contentContainerRef = useRef(null);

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

  // Clear optimistic pending state & restore Hero-top MainCategories on route transition
  useEffect(() => {
    setOptimisticCategory(null);
    setActiveDesktopSizeCardKey(null);
    setIsSubcategoryNavActive(false);
  }, [pathname]);

  // Single synchronized IntersectionObserver tracking Hero Section exit vs return
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    let heroObserver = null;
    let resizeObserver = null;
    let domObserver = null;
    let observedAnnouncement = null;
    let resizeRaf = 0;

    const teardownHeroObserver = () => {
      if (heroObserver) {
        heroObserver.disconnect();
        heroObserver = null;
      }
    };

    const attachHeroObserver = () => {
      const rootContainer = contentContainerRef.current;
      const heroEl = rootContainer
        ? rootContainer.querySelector('.hero-carousel-section, .objects-hero')
        : null;

      if (!heroEl) {
        teardownHeroObserver();
        setIsSubcategoryNavActive(false);
        return false;
      }

      const navbarEl = document.querySelector('.navbar');
      const slotEl = navSlotRef.current;
      const announcementEl = document.querySelector('.announcement-bar');

      const announcementHeight = announcementEl ? announcementEl.offsetHeight : 0;
      const navbarHeight = navbarEl
        ? navbarEl.offsetHeight
        : window.innerWidth <= 768
        ? 50
        : 56;
      const slotHeight = slotEl
        ? slotEl.offsetHeight
        : window.innerWidth <= 768
        ? 40
        : 44;

      const measuredHeaderTotal = Math.round(announcementHeight + navbarHeight + slotHeight);
      const cssDefaultTotal = window.innerWidth <= 768 ? 124 : window.innerWidth <= 1024 ? 132 : 134;
      const shellEl = contentContainerRef.current?.parentElement;
      if (shellEl && measuredHeaderTotal > 0) {
        if (Math.abs(measuredHeaderTotal - cssDefaultTotal) > 1) {
          shellEl.style.setProperty('--storefront-header-height', `${measuredHeaderTotal}px`);
        } else {
          shellEl.style.removeProperty('--storefront-header-height');
        }
      }

      const stickyBottom = Math.round(navbarHeight + slotHeight);
      const exitOffset = window.innerWidth <= 768 ? 36 : 44;
      const topInset = stickyBottom + exitOffset;

      teardownHeroObserver();

      heroObserver = new window.IntersectionObserver(
        (entries) => {
          if (document.body.style.overflow === 'hidden') return;
          const entry = entries[entries.length - 1];
          if (!entry) return;

          if (!entry.isIntersecting && entry.boundingClientRect.bottom <= topInset + 2) {
            setIsSubcategoryNavActive((prev) => (prev ? prev : true));
          } else if (entry.isIntersecting && entry.intersectionRatio >= 0.08) {
            setIsSubcategoryNavActive((prev) => (prev ? false : prev));
          }
        },
        {
          rootMargin: `-${topInset}px 0px 0px 0px`,
          threshold: [0, 0.08],
        }
      );

      heroObserver.observe(heroEl);

      if (typeof window.ResizeObserver === 'function' && !resizeObserver) {
        resizeObserver = new window.ResizeObserver(() => {
          if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
          resizeRaf = window.requestAnimationFrame(() => {
            resizeRaf = 0;
            attachHeroObserver();
          });
        });
        if (navbarEl) resizeObserver.observe(navbarEl);
        if (slotEl) resizeObserver.observe(slotEl);
        if (announcementEl) {
          observedAnnouncement = announcementEl;
          resizeObserver.observe(announcementEl);
        }
        resizeObserver.observe(heroEl);
      } else if (resizeObserver && announcementEl && announcementEl !== observedAnnouncement) {
        observedAnnouncement = announcementEl;
        resizeObserver.observe(announcementEl);
      }

      return true;
    };

    if (!attachHeroObserver() && contentContainerRef.current && typeof window.MutationObserver === 'function') {
      domObserver = new window.MutationObserver(() => {
        if (attachHeroObserver() && domObserver) {
          domObserver.disconnect();
          domObserver = null;
        }
      });
      domObserver.observe(contentContainerRef.current, { childList: true, subtree: true });
    }

    return () => {
      if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
      teardownHeroObserver();
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      if (domObserver) {
        domObserver.disconnect();
        domObserver = null;
      }
      observedAnnouncement = null;
    };
  }, [routeCategory]);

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

        {/* 3 & 4. Shared Sticky Category Slot: MainCategories at Hero, SubCategories on Scroll */}
        <div className="store-category-nav-slot" ref={navSlotRef}>
          <MainCategories
            activeCategory={activeCategory}
            onSelectCategory={handleSelectCategory}
            externalHidden={isSubcategoryNavActive}
            inSlot={true}
          />

          <SubCategories
            activeMainCategory={activeCategory}
            initialSubcategories={initialSubcategories}
            inSlot={true}
            isVisible={isSubcategoryNavActive}
          />
        </div>

        {/* 5. Active Storefront Route Content */}
        <StorefrontProvider value={storefrontContextValue}>
          <div
            ref={contentContainerRef}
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
