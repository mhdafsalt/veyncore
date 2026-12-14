'use client';

import React, { useState, useCallback, useEffect } from 'react';
import HeroSection from '@/components/HeroSection/HeroSection';
import NewArrivals from '@/components/NewArrivals/NewArrivals';
import ImageBanner from '@/components/ImageBanner/ImageBanner';
import CategoryFits from '@/components/CategoryFits/CategoryFits';
import StorefrontEditorialInfo from '@/components/StorefrontEditorialInfo/StorefrontEditorialInfo';

export default function SelectsHome({
  initialHeroSlides = null,
  initialSelectsProducts = null,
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
    const safetyTimer = window.setTimeout(() => setHeroPrimaryReady(true), 650);
    return () => window.clearTimeout(safetyTimer);
  }, [heroPrimaryReady]);

  const handleHeroPrimaryReady = useCallback(() => {
    setHeroPrimaryReady(true);
    if (typeof onHeroPrimaryImageReady === 'function') {
      onHeroPrimaryImageReady();
    }
  }, [onHeroPrimaryImageReady]);

  return (
    <>
      {/* Stage 1: Hero Section (highest priority) */}
      <HeroSection
        initialHeroSlides={initialHeroSlides}
        onHeroPrimaryImageReady={handleHeroPrimaryReady}
      />

      {/* Stage 2: New Arrivals (hydrated cleanly from SSR/shared cache; network fetch starts once Hero is ready) */}
      <NewArrivals
        activeSizeCardKey={activeSizeCardKey}
        onSizeCardChange={onSizeCardChange}
        initialProducts={initialSelectsProducts}
        canFetch={heroPrimaryReady}
        onDataReady={onNewArrivalsReady}
      />

      {/* Stage 3: Below-the-fold Editorial Banner & Category Fits (lazy IntersectionObserver) */}
      <ImageBanner
        targetSection="VEYN-SELECTS"
        canFetch={false}
      />

      <CategoryFits
        activeSizeCardKey={activeSizeCardKey}
        onSizeCardChange={onSizeCardChange}
        initialProducts={initialSelectsProducts}
        canFetch={false}
      />
      <StorefrontEditorialInfo section="VEYN-SELECTS" />
    </>
  );
}
