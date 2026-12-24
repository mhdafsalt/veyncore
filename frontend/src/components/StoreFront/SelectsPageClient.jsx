'use client';

import React from 'react';
import SelectsHome from '@/components/StoreFront/SelectsHome';
import { useStorefront } from '@/context/StorefrontContext';

export default function SelectsPageClient({
  initialHeroSlides = null,
  initialSelectsProducts = null,
  initialNewArrivalsProducts = null,
  initialLaunchSales = null,
  initialBottomBanner = null,
  initialNowMs = null,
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
      initialNewArrivalsProducts={initialNewArrivalsProducts}
      initialLaunchSales={initialLaunchSales}
      initialBottomBanner={initialBottomBanner}
      initialNowMs={initialNowMs}
      activeSizeCardKey={activeSizeCardKey}
      onSizeCardChange={onSizeCardChange}
      onHeroPrimaryImageReady={onHeroPrimaryImageReady}
      onNewArrivalsReady={onNewArrivalsReady}
    />
  );
}
