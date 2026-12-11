import React from 'react';
import StoreFront from '@/components/StoreFront/StoreFront';
import { API_BASE_URL } from '@/lib/constants';
import { filterAndSortHeroSlides, buildHeroImageSources } from '@/lib/siteContentCache';

export const dynamic = 'force-dynamic';

async function fetchJsonWithFallback(path) {
  const candidates = [API_BASE_URL];
  if (API_BASE_URL !== 'https://api.veyncore.in') {
    candidates.push('https://api.veyncore.in');
  }

  for (const base of candidates) {
    try {
      const res = await fetch(`${base}${path}`, {
        cache: 'no-store',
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
  const [heroResult, productsResult] = await Promise.allSettled([
    fetchJsonWithFallback('/api/content/heroSlides'),
    fetchJsonWithFallback('/api/products?category=VEYN-OBJECTS&limit=100&view=cards'),
  ]);

  const rawHero = heroResult.status === 'fulfilled' && Array.isArray(heroResult.value) ? heroResult.value : [];
  const initialHeroSlides = filterAndSortHeroSlides(rawHero, 'VEYN-OBJECTS');
  const initialObjectsProducts =
    productsResult.status === 'fulfilled' && Array.isArray(productsResult.value) ? productsResult.value : null;

  const primaryHeroSources = initialHeroSlides[0]?.image
    ? buildHeroImageSources(initialHeroSlides[0].image)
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
      <StoreFront
        initialCategory="VEYN-OBJECTS"
        initialHeroSlides={initialHeroSlides}
        initialObjectsProducts={initialObjectsProducts}
      />
    </>
  );
}
