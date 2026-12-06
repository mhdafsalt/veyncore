'use client';

import React from 'react';
import ObjectsHero from '@/components/ObjectsHero/ObjectsHero';
import ObjectsNewArrivals from '@/components/ObjectsNewArrivals/ObjectsNewArrivals';
import ImageBanner from '@/components/ImageBanner/ImageBanner';
import ObjectsCategoryDrops from '@/components/ObjectsCategoryDrops/ObjectsCategoryDrops';
import './VeynObjects.css';

export default function VeynObjects({ activeSizeCardKey, onSizeCardChange } = {}) {
  return (
    <div className="veyn-objects-home">
      {/* 1. Hero Section for VEYN-OBJECTS */}
      <ObjectsHero />

      {/* 2. Curated Object Drops Showcase Grid */}
      <ObjectsNewArrivals
        activeSizeCardKey={activeSizeCardKey}
        onSizeCardChange={onSizeCardChange}
      />

      {/* Editorial Campaign Image Banner positioned right below Objects Drops grid */}
      <ImageBanner targetSection="VEYN-OBJECTS" />

      {/* 3. Category-Based Swipeable Drops (BAGS, CHAINS, CAPS) */}
      <ObjectsCategoryDrops
        activeSizeCardKey={activeSizeCardKey}
        onSizeCardChange={onSizeCardChange}
      />
    </div>
  );
}
