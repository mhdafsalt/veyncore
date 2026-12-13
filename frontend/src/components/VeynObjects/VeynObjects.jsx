'use client';

import React, { useState, useCallback } from 'react';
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
  onHeroPrimaryImageReady = null,
} = {}) {
  const [objectsHeroImageReady, setObjectsHeroImageReady] = useState(false);

  const handleHeroPrimaryImageReady = useCallback(() => {
    setObjectsHeroImageReady(true);
    if (typeof onHeroPrimaryImageReady === 'function') {
      onHeroPrimaryImageReady();
    }
  }, [onHeroPrimaryImageReady]);

  return (
    <div className="veyn-objects-home">
      {/* 1. Hero Section for VEYN-OBJECTS */}
      <ObjectsHero
        initialHeroSlides={initialHeroSlides}
        onHeroPrimaryImageReady={handleHeroPrimaryImageReady}
      />

      {/* 2. Curated Object Drops Showcase Grid (starts immediately / hydrates SSR without waiting for Hero) */}
      <ObjectsNewArrivals
        activeSizeCardKey={activeSizeCardKey}
        onSizeCardChange={onSizeCardChange}
        initialProducts={initialObjectsProducts}
      />

      {/* Editorial Campaign Image Banner positioned right below Objects Drops grid */}
      <ImageBanner
        targetSection="VEYN-OBJECTS"
        canFetch={objectsHeroImageReady}
      />

      {/* 3. Category-Based Swipeable Drops (BAGS, CHAINS, CAPS) */}
      <ObjectsCategoryDrops
        activeSizeCardKey={activeSizeCardKey}
        onSizeCardChange={onSizeCardChange}
        canFetch={objectsHeroImageReady}
      />
    </div>
  );
}
