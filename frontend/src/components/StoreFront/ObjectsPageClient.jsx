'use client';

import React from 'react';
import VeynObjects from '@/components/VeynObjects/VeynObjects';
import { useStorefront } from '@/context/StorefrontContext';

export default function ObjectsPageClient({
  initialHeroSlides = null,
  initialObjectsProducts = null,
}) {
  const {
    activeSizeCardKey,
    onSizeCardChange,
    onHeroPrimaryImageReady,
  } = useStorefront();

  return (
    <VeynObjects
      initialHeroSlides={initialHeroSlides}
      initialObjectsProducts={initialObjectsProducts}
      activeSizeCardKey={activeSizeCardKey}
      onSizeCardChange={onSizeCardChange}
      onHeroPrimaryImageReady={onHeroPrimaryImageReady}
    />
  );
}
