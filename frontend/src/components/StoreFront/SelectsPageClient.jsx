'use client';

import React from 'react';
import SelectsHome from '@/components/StoreFront/SelectsHome';
import { useStorefront } from '@/context/StorefrontContext';

export default function SelectsPageClient({
  initialHeroSlides = null,
  initialSelectsProducts = null,
}) {
  const {
    activeSizeCardKey,
    onSizeCardChange,
    onHeroPrimaryImageReady,
    onNewArrivalsReady,
  } = useStorefront();

  return (
    <SelectsHome
      initialHeroSlides={initialHeroSlides}
      initialSelectsProducts={initialSelectsProducts}
      activeSizeCardKey={activeSizeCardKey}
      onSizeCardChange={onSizeCardChange}
      onHeroPrimaryImageReady={onHeroPrimaryImageReady}
      onNewArrivalsReady={onNewArrivalsReady}
    />
  );
}
