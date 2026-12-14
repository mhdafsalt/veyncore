'use client';

import React from 'react';
import HeroSection from '@/components/HeroSection/HeroSection';
import NewArrivals from '@/components/NewArrivals/NewArrivals';
import ImageBanner from '@/components/ImageBanner/ImageBanner';
import CategoryFits from '@/components/CategoryFits/CategoryFits';

export default function SelectsHome({
  initialHeroSlides = null,
  activeSizeCardKey,
  onSizeCardChange,
  onHeroPrimaryImageReady,
  onNewArrivalsReady,
}) {
  return (
    <>
      {/* Hero Section (3-box seamless auto/manual carousel) */}
      <HeroSection
        initialHeroSlides={initialHeroSlides}
        onHeroPrimaryImageReady={onHeroPrimaryImageReady}
      />

      {/* Shop New Arrivals (Starts immediately without waiting behind Hero decode gate) */}
      <NewArrivals
        activeSizeCardKey={activeSizeCardKey}
        onSizeCardChange={onSizeCardChange}
        canFetch={true}
        onDataReady={onNewArrivalsReady}
      />

      {/* Editorial Campaign Image Banner */}
      <ImageBanner
        targetSection="VEYN-SELECTS"
        canFetch={true}
      />

      {/* Fit Categories Showcase */}
      <CategoryFits
        activeSizeCardKey={activeSizeCardKey}
        onSizeCardChange={onSizeCardChange}
        canFetch={true}
      />
    </>
  );
}
