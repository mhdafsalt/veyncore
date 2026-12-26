'use client';

import React, { useState, useCallback, useEffect, Suspense, startTransition } from 'react';
import HeroSection from '@/components/HeroSection/HeroSection';
import NewArrivals from '@/components/NewArrivals/NewArrivals';
import PromoBannerSection from '@/components/PromoBannerSection/PromoBannerSection';
import ImageBanner from '@/components/ImageBanner/ImageBanner';
import CategoryFits from '@/components/CategoryFits/CategoryFits';

export default function SelectsHome({
  initialHeroSlides = null,
  initialSelectsProducts = null,
  initialNewArrivalsProducts = null,
  initialLaunchSales = null,
  initialBottomBanner = null,
  initialPromotionalBanners = null,
  initialNowMs = null,
  activeSizeCardKey,
  onSizeCardChange,
  onHeroPrimaryImageReady,
  onNewArrivalsReady,
}) {
  const [heroPrimaryReady, setHeroPrimaryReady] = useState(() =>
    !(Array.isArray(initialHeroSlides) && initialHeroSlides.length === 0)
      ? false
      : true
  );

  // Safety release if hero image fails or takes unusually long over poor network
  useEffect(() => {
    if (heroPrimaryReady) return undefined;
    const safetyTimer = window.setTimeout(() => {
      startTransition(() => setHeroPrimaryReady(true));
    }, 650);
    return () => window.clearTimeout(safetyTimer);
  }, [heroPrimaryReady]);

  const handleHeroPrimaryReady = useCallback(() => {
    startTransition(() => setHeroPrimaryReady(true));
    if (typeof onHeroPrimaryImageReady === 'function') {
      onHeroPrimaryImageReady();
    }
  }, [onHeroPrimaryImageReady]);

  return (
    <>
      {/* Stage 1: Hero Section in an isolated Suspense boundary so touch/scroll never triggers below-the-fold synchronous hydration */}
      <Suspense fallback={null}>
        <HeroSection
          initialHeroSlides={initialHeroSlides}
          onHeroPrimaryImageReady={handleHeroPrimaryReady}
        />
      </Suspense>

      {/* Stage 2 & 3: Below-the-fold sections hydrate independently */}
      <Suspense fallback={null}>
        <NewArrivals
          activeSizeCardKey={activeSizeCardKey}
          onSizeCardChange={onSizeCardChange}
          initialProducts={initialNewArrivalsProducts}
          fallbackProducts={initialSelectsProducts}
          initialLaunchSales={initialLaunchSales}
          initialNowMs={initialNowMs}
          canFetch={heroPrimaryReady}
          onDataReady={onNewArrivalsReady}
        />

        <PromoBannerSection
          initialBanners={initialPromotionalBanners}
          canFetch={heroPrimaryReady}
        />

        <CategoryFits
          activeSizeCardKey={activeSizeCardKey}
          onSizeCardChange={onSizeCardChange}
          initialProducts={initialSelectsProducts}
          initialLaunchSales={initialLaunchSales}
          initialNowMs={initialNowMs}
          canFetch={false}
        />

        <ImageBanner
          targetSection="VEYN-SELECTS"
          initialBanner={initialBottomBanner}
          canFetch={false}
        />
      </Suspense>
    </>
  );
}
