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

const SCROLL_DOWN_HIDE_THRESHOLD = 28;
const SCROLL_UP_SHOW_THRESHOLD = 14;

/**
 * Isolated 3-state Sticky Category Slot Controller
 * Encapsulates scroll & Hero IntersectionObserver state so transitions only
 * re-render the lightweight navigation slot, avoiding full-storefront reconciliations.
 */
const CategoryNavSlot = React.memo(function CategoryNavSlot({
  pathname,
  routeCategory,
  activeCategory,
  onSelectCategory,
  initialSubcategories,
  contentContainerRef,
  shellContainerRef,
  stageContainerRef,
}) {
  const navSlotRef = useRef(null);
  const [navVisibility, setNavVisibility] = useState({
    mainHidden: false,
    subVisible: false,
  });

  // Restore initial Hero-top MainCategories state cleanly on route transition
  useEffect(() => {
    setNavVisibility((prev) =>
      !prev.mainHidden && !prev.subVisible
        ? prev
        : { mainHidden: false, subVisible: false }
    );
  }, [pathname]);

  // Synchronize Hero stage transform with MainCategories hide/restore state (0px white gap, 0 React child re-renders)
  useLayoutEffect(() => {
    const stageEl = stageContainerRef?.current;
    if (!stageEl) return;
    stageEl.classList.toggle('storefront-scroll-stage--main-hidden', navVisibility.mainHidden);
  }, [navVisibility.mainHidden, stageContainerRef]);

  // Synchronized 3-state scroll + Hero exit IntersectionObserver controller
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    let heroObserver = null;
    let observedHero = null;
    let observedTopInset = -1;
    let heroExited = false;
    let resizeObserver = null;
    let domObserver = null;
    let observedAnnouncement = null;
    let resizeRaf = 0;
    let scrollRaf = 0;

    const applyNavVisibility = () => {
      if (document.body.style.overflow === 'hidden') return;
      const rootContainer = contentContainerRef.current;
      const heroEl = rootContainer
        ? rootContainer.querySelector('.hero-carousel-section, .objects-hero')
        : null;
      if (!heroEl) {
        setNavVisibility((prev) =>
          !prev.mainHidden && !prev.subVisible
            ? prev
            : { mainHidden: false, subVisible: false }
        );
        return;
      }

      const currentY = Math.max(0, window.scrollY || window.pageYOffset || 0);
      setNavVisibility((prev) => {
        const nextSubVisible = heroExited && currentY > SCROLL_DOWN_HIDE_THRESHOLD;
        let nextMainHidden = prev.mainHidden;

        if (nextSubVisible) {
          nextMainHidden = true;
        } else if (currentY >= SCROLL_DOWN_HIDE_THRESHOLD) {
          nextMainHidden = true;
        } else if (currentY <= SCROLL_UP_SHOW_THRESHOLD) {
          nextMainHidden = false;
        }

        if (prev.mainHidden === nextMainHidden && prev.subVisible === nextSubVisible) {
          return prev;
        }
        return { mainHidden: nextMainHidden, subVisible: nextSubVisible };
      });
    };

    const handleScroll = () => {
      if (!scrollRaf) {
        scrollRaf = window.requestAnimationFrame(() => {
          scrollRaf = 0;
          applyNavVisibility();
        });
      }
    };

    const attachHeroMeasurements = () => {
      const rootContainer = contentContainerRef.current;
      const heroEl = rootContainer
        ? rootContainer.querySelector('.hero-carousel-section, .objects-hero')
        : null;

      if (!heroEl) {
        heroExited = false;
        setNavVisibility((prev) =>
          !prev.mainHidden && !prev.subVisible
            ? prev
            : { mainHidden: false, subVisible: false }
        );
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
      const shellEl = shellContainerRef.current;
      if (shellEl && measuredHeaderTotal > 0) {
        if (window.innerWidth > 767 && Math.abs(measuredHeaderTotal - cssDefaultTotal) > 1) {
          shellEl.style.setProperty('--storefront-header-height', `${measuredHeaderTotal}px`);
        } else {
          shellEl.style.removeProperty('--storefront-header-height');
        }
      }

      const topInset = Math.round(navbarHeight + slotHeight) + (window.innerWidth <= 768 ? 36 : 44);
      const heroRect = heroEl.getBoundingClientRect();
      heroExited = heroRect.bottom <= topInset + 2;

      if (!heroObserver || observedHero !== heroEl || observedTopInset !== topInset) {
        if (heroObserver) heroObserver.disconnect();
        observedHero = heroEl;
        observedTopInset = topInset;

        if (typeof window.IntersectionObserver === 'function') {
          heroObserver = new window.IntersectionObserver(
            (entries) => {
              const latest = entries[entries.length - 1];
              if (!latest) return;
              if (!latest.isIntersecting && latest.boundingClientRect.bottom <= topInset + 2) {
                if (!heroExited) {
                  heroExited = true;
                  applyNavVisibility();
                }
              } else if (latest.isIntersecting && latest.intersectionRatio >= 0.08) {
                if (heroExited) {
                  heroExited = false;
                  applyNavVisibility();
                }
              }
            },
            {
              root: null,
              rootMargin: `-${topInset}px 0px 0px 0px`,
              threshold: [0, 0.08],
            }
          );
          heroObserver.observe(heroEl);
        }
      }

      applyNavVisibility();

      if (typeof window.ResizeObserver === 'function' && !resizeObserver) {
        resizeObserver = new window.ResizeObserver(() => {
          if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
          resizeRaf = window.requestAnimationFrame(() => {
            resizeRaf = 0;
            attachHeroMeasurements();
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

    window.addEventListener('scroll', handleScroll, { passive: true });

    if (!attachHeroMeasurements() && contentContainerRef.current && typeof window.MutationObserver === 'function') {
      domObserver = new window.MutationObserver(() => {
        if (attachHeroMeasurements() && domObserver) {
          domObserver.disconnect();
          domObserver = null;
        }
      });
      domObserver.observe(contentContainerRef.current, { childList: true, subtree: true });
    }

    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (scrollRaf) window.cancelAnimationFrame(scrollRaf);
      if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
      if (heroObserver) {
        heroObserver.disconnect();
        heroObserver = null;
      }
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      if (domObserver) {
        domObserver.disconnect();
        domObserver = null;
      }
      observedHero = null;
      observedAnnouncement = null;
    };
  }, [routeCategory, contentContainerRef, shellContainerRef]);

  return (
    <div
      className={`store-category-nav-slot${
        navVisibility.mainHidden && !navVisibility.subVisible ? ' store-category-nav-slot--empty' : ''
      }`}
      ref={navSlotRef}
    >
      <MainCategories
        activeCategory={activeCategory}
        onSelectCategory={onSelectCategory}
        externalHidden={navVisibility.mainHidden}
        inSlot={true}
      />

      <SubCategories
        activeMainCategory={activeCategory}
        initialSubcategories={initialSubcategories}
        inSlot={true}
        isVisible={navVisibility.subVisible}
      />
    </div>
  );
});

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

  const shellContainerRef = useRef(null);
  const stageContainerRef = useRef(null);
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

  // Clear optimistic pending state on route transition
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

      <div className="min-h-screen bg-white text-black" ref={shellContainerRef}>
        {/* 2. Navbar (Persistent across / and /veyn-objects) */}
        <Navbar
          activeMainCategory={activeCategory}
          onSelectCategory={handleSelectCategory}
        />

        {/* 3 & 4. Shared Sticky Category Slot: MainCategories at Hero, empty gap during Hero scroll, SubCategories at Hero exit */}
        <CategoryNavSlot
          pathname={pathname}
          routeCategory={routeCategory}
          activeCategory={activeCategory}
          onSelectCategory={handleSelectCategory}
          initialSubcategories={initialSubcategories}
          contentContainerRef={contentContainerRef}
          shellContainerRef={shellContainerRef}
          stageContainerRef={stageContainerRef}
        />

        {/* Scroll-synchronized Hero + Sections stage (glides up with MainCategories hide, zero white gap) */}
        <div className="storefront-scroll-stage" ref={stageContainerRef}>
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
      </div>
    </>
  );
}
