'use client';

import React, { useState, useCallback, useEffect } from 'react';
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
  const [heroPrimaryReady, setHeroPrimaryReady] = useState(false);

  useEffect(() => {
    if (heroPrimaryReady) return undefined;
    const safetyTimer = window.setTimeout(() => setHeroPrimaryReady(true), 650);
    return () => window.clearTimeout(safetyTimer);
  }, [heroPrimaryReady]);

  const handleHeroPrimaryImageReady = useCallback(() => {
    setHeroPrimaryReady(true);
    if (typeof onHeroPrimaryImageReady === 'function') {
      onHeroPrimaryImageReady();
    }
  }, [onHeroPrimaryImageReady]);

  return (
    <div className="veyn-objects-home">
      {/* Stage 1: Hero Section for VEYN-OBJECTS */}
      <ObjectsHero
        initialHeroSlides={initialHeroSlides}
        onHeroPrimaryImageReady={handleHeroPrimaryImageReady}
      />

      {/* Stage 2: Curated Object Drops Showcase Grid */}
      <ObjectsNewArrivals
        activeSizeCardKey={activeSizeCardKey}
        onSizeCardChange={onSizeCardChange}
        initialProducts={initialObjectsNewArrivalsProducts}
        fallbackProducts={initialObjectsProducts}
        initialLaunchSales={initialLaunchSales}
        initialNowMs={initialNowMs}
        canFetch={heroPrimaryReady}
      />

     

      <ObjectsCategoryDrops
        activeSizeCardKey={activeSizeCardKey}
        onSizeCardChange={onSizeCardChange}
        initialProducts={initialObjectsProducts}
        initialLaunchSales={initialLaunchSales}
        initialNowMs={initialNowMs}
        canFetch={false}
      />

       {/* Stage 3: Below-the-fold Campaign Image Banner & Category Drops */}
      <ImageBanner
        targetSection="VEYN-OBJECTS"
        initialBanner={initialBottomBanner}
        canFetch={false}
      />

      
    </div>
  );
}
