'use client';

import React from 'react';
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
      <HeroSection
        initialHeroSlides={initialHeroSlides}
        onHeroPrimaryImageReady={onHeroPrimaryImageReady}
      />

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
    </>
  );
}
