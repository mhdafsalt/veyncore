import React from 'react';
import SelectsPageClient from '@/components/StoreFront/SelectsPageClient';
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

const HOMEPAGE_TITLE = 'VEYNCORE | IDENTITY RUNS DEEP';
const HOMEPAGE_DESCRIPTION =
  'Explore VEYNCORE — a carefully curated collection of contemporary fashion, distinctive styles and individual expression.';
const HOMEPAGE_OG_IMAGE =
  'https://res.cloudinary.com/sod0mks1/image/upload/f_auto,q_auto,w_1200,c_limit/v1795542507/veyncore_uploads/heroimg01-1795542507039-6510.jpg';

export const metadata = {
  title: {
    absolute: HOMEPAGE_TITLE,
  },
  description: HOMEPAGE_DESCRIPTION,
  alternates: {
    canonical: 'https://www.veyncore.in',
  },
  openGraph: {
    title: HOMEPAGE_TITLE,
    description: HOMEPAGE_DESCRIPTION,
    url: 'https://www.veyncore.in',
    siteName: 'VEYNCORE',
    locale: 'en_IN',
    type: 'website',
    images: [
      {
        url: HOMEPAGE_OG_IMAGE,
        width: 1200,
        height: 630,
        alt: 'VEYNCORE Luxury Streetwear & Raw Denim',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: HOMEPAGE_TITLE,
    description: HOMEPAGE_DESCRIPTION,
    images: [HOMEPAGE_OG_IMAGE],
  },
};

export default async function HomePage() {
  const [contentResult, selectsProductsResult] = await Promise.allSettled([
    fetchInitialStorefrontContent(),
    fetchJsonWithFallback('/api/products?category=VEYN-SELECTS&limit=100&view=cards'),
  ]);

  const selectsHeroSlides =
    contentResult.status === 'fulfilled' && Array.isArray(contentResult.value?.selectsHeroSlides)
      ? contentResult.value.selectsHeroSlides
      : [];
  const initialSelectsProducts =
    selectsProductsResult.status === 'fulfilled' && Array.isArray(selectsProductsResult.value)
      ? selectsProductsResult.value
      : null;

  const primaryHeroSources = selectsHeroSlides[0]?.image
    ? buildHeroImageSources(selectsHeroSlides[0].image)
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
      <SelectsPageClient
        initialHeroSlides={selectsHeroSlides}
        initialSelectsProducts={initialSelectsProducts}
      />
    </>
  );
}
