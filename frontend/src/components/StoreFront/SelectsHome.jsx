'use client';

import React, { Suspense } from 'react';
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
  return (
    <>
      {/* Stage 1: Hero Section in an isolated Suspense boundary so touch/scroll never triggers below-the-fold synchronous hydration */}
      <Suspense fallback={null}>
        <HeroSection
          initialHeroSlides={initialHeroSlides}
          onHeroPrimaryImageReady={onHeroPrimaryImageReady}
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
          canFetch={true}
          onDataReady={onNewArrivalsReady}
        />

        <PromoBannerSection
          initialBanners={initialPromotionalBanners}
          canFetch={true}
        />

        <CategoryFits
          activeSizeCardKey={activeSizeCardKey}
          onSizeCardChange={onSizeCardChange}
          initialProducts={initialSelectsProducts}
          initialLaunchSales={initialLaunchSales}
          initialNowMs={initialNowMs}
          canFetch={true}
        />

        <ImageBanner
          targetSection="VEYN-SELECTS"
          initialBanner={initialBottomBanner}
          canFetch={true}
        />
      </Suspense>
    </>
  );
}
