import React from 'react';
import ObjectsPageClient from '@/components/StoreFront/ObjectsPageClient';
import { API_BASE_URL } from '@/lib/constants';
import {
  fetchInitialStorefrontContent,
  buildHeroImageSources,
} from '@/lib/siteContentCache';

export const revalidate = 30;

async function fetchJsonWithFallback(path) {
  const candidates = [API_BASE_URL];
  if (API_BASE_URL !== 'https://api.veyncore.in') {
    candidates.push('https://api.veyncore.in');
  }

  for (const base of candidates) {
    try {
      const res = await fetch(`${base}${path}`, {
        next: { revalidate: 30 },
        signal: AbortSignal.timeout(1500),
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) continue;
      const json = await res.json();
      if (json?.success) return json.data;
    } catch {
      // Fallback silently to client fetch
    }
  }
  return null;
}

export default async function VeynObjectsPage() {
  const [contentResult, productsResult] = await Promise.allSettled([
    fetchInitialStorefrontContent(),
    fetchJsonWithFallback('/api/products?category=VEYN-OBJECTS&limit=100&view=cards'),
  ]);

  const content =
    contentResult.status === 'fulfilled' && contentResult.value
      ? contentResult.value
      : {
          allHeroSlides: [],
          objectsHeroSlides: [],
          subcategories: [],
          announcements: [],
        };
  const initialObjectsProducts =
    productsResult.status === 'fulfilled' && Array.isArray(productsResult.value) ? productsResult.value : null;

  const primaryHeroSources = content.objectsHeroSlides[0]?.image
    ? buildHeroImageSources(content.objectsHeroSlides[0].image)
    : null;

  return (
    <>
      {primaryHeroSources?.src && (
        <link
          rel="preload"
          as="image"
          href={primaryHeroSources.src}
          imageSrcSet={primaryHeroSources.srcSet}
          imageSizes={primaryHeroSources.sizes}
          fetchPriority="high"
        />
      )}
      <ObjectsPageClient
        initialCategory="VEYN-OBJECTS"
        initialHeroSlides={content.objectsHeroSlides}
        initialAllHeroSlides={content.allHeroSlides}
        initialSubcategories={content.subcategories}
        initialAnnouncements={content.announcements}
        initialObjectsProducts={initialObjectsProducts}
      />
    </>
  );
}
