'use client';

import React from 'react';
import ObjectsHero from '@/components/ObjectsHero/ObjectsHero';
import ObjectsNewArrivals from '@/components/ObjectsNewArrivals/ObjectsNewArrivals';
import ImageBanner from '@/components/ImageBanner/ImageBanner';
import ObjectsCategoryDrops from '@/components/ObjectsCategoryDrops/ObjectsCategoryDrops';
import './VeynObjects.css';

export default function VeynObjects({
  activeSizeCardKey,
  onSizeCardChange,
  initialHeroSlides = null,
  initialObjectsProducts = null,
  initialObjectsNewArrivalsProducts = null,
  initialLaunchSales = null,
  initialBottomBanner = null,
  initialNowMs = null,
  onHeroPrimaryImageReady = null,
} = {}) {
  return (
    <div className="veyn-objects-home">
      {/* Stage 1: Hero Section for VEYN-OBJECTS */}
      <ObjectsHero
        initialHeroSlides={initialHeroSlides}
        onHeroPrimaryImageReady={onHeroPrimaryImageReady}
      />

      {/* Stage 2: Curated Object Drops Showcase Grid */}
      <ObjectsNewArrivals
        activeSizeCardKey={activeSizeCardKey}
        onSizeCardChange={onSizeCardChange}
        initialProducts={initialObjectsNewArrivalsProducts}
        fallbackProducts={initialObjectsProducts}
        initialLaunchSales={initialLaunchSales}
        initialNowMs={initialNowMs}
        canFetch={true}
      />

     

      <ObjectsCategoryDrops
        activeSizeCardKey={activeSizeCardKey}
        onSizeCardChange={onSizeCardChange}
        initialProducts={initialObjectsProducts}
        initialLaunchSales={initialLaunchSales}
        initialNowMs={initialNowMs}
        canFetch={true}
      />

       {/* Stage 3: Below-the-fold Campaign Image Banner & Category Drops */}
      <ImageBanner
        targetSection="VEYN-OBJECTS"
        initialBanner={initialBottomBanner}
        canFetch={true}
      />

      
    </div>
  );
}
