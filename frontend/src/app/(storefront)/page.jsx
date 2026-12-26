import React from 'react';
import SelectsPageClient from '@/components/StoreFront/SelectsPageClient';
import { API_BASE_URL } from '@/lib/constants';
import {
  SITE_URL,
  OG_IMAGE_URL,
  buildCollectionPageSchema,
} from '@/lib/seoSchema';

import {
  fetchInitialStorefrontContent,
  getHeroResponsiveImageSources,
} from '@/lib/siteContentCache';

export const revalidate = 30;

async function fetchJsonWithFallback(path) {
  const candidates = [];
  if (typeof window === 'undefined' && process.env.SSR_API_URL) {
    candidates.push(process.env.SSR_API_URL.replace(/\/+$/, ''));
  }
  if (!candidates.includes(API_BASE_URL)) {
    candidates.push(API_BASE_URL);
  }
  if (!candidates.includes('https://api.veyncore.in')) {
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

const HOMEPAGE_TITLE = 'VEYNCORE – Curated Fashion & Contemporary Styles';
const HOMEPAGE_DESCRIPTION =
  'Discover VEYNCORE – a curated collection of distinctive fashion, denim and accessories. Explore VEYN-SELECTS and VEYN-OBJECTS. IDENTITY RUNS DEEP.';
const HOMEPAGE_OG_IMAGE = OG_IMAGE_URL;

export const metadata = {
  title: {
    absolute: HOMEPAGE_TITLE,
  },
  description: HOMEPAGE_DESCRIPTION,
  alternates: {
    canonical: SITE_URL,
  },
  openGraph: {
    title: HOMEPAGE_TITLE,
    description: HOMEPAGE_DESCRIPTION,
    url: SITE_URL,
    siteName: 'VEYNCORE',
    locale: 'en_IN',
    type: 'website',
    images: [
      {
        url: HOMEPAGE_OG_IMAGE,
        width: 1200,
        height: 630,
        alt: 'VEYNCORE – IDENTITY RUNS DEEP.',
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
  const [contentResult, selectsProductsResult, newArrivalsResult, launchSalesResult] =
    await Promise.allSettled([
      fetchInitialStorefrontContent(),
      fetchJsonWithFallback('/api/products?category=VEYN-SELECTS&limit=100&view=cards'),
      fetchJsonWithFallback('/api/products?category=VEYN-SELECTS&sort=published&limit=16&view=cards'),
      fetchJsonWithFallback('/api/launch-sales/active'),
    ]);

  const selectsHeroSlides =
    contentResult.status === 'fulfilled' && Array.isArray(contentResult.value?.selectsHeroSlides)
      ? contentResult.value.selectsHeroSlides
      : [];
  const initialBottomBanner =
    contentResult.status === 'fulfilled' && contentResult.value?.bottomBanner
      ? contentResult.value.bottomBanner
      : null;
  const initialPromotionalBanners =
    contentResult.status === 'fulfilled' && Array.isArray(contentResult.value?.promotionalBanners)
      ? contentResult.value.promotionalBanners
      : null;
  const initialSelectsProducts =
    selectsProductsResult.status === 'fulfilled' && Array.isArray(selectsProductsResult.value)
      ? selectsProductsResult.value
      : null;
  const initialNewArrivalsProducts =
    newArrivalsResult.status === 'fulfilled' && Array.isArray(newArrivalsResult.value)
      ? newArrivalsResult.value
      : null;
  const initialLaunchSales =
    launchSalesResult.status === 'fulfilled' && Array.isArray(launchSalesResult.value)
      ? launchSalesResult.value
      : null;
  const initialNowMs = Date.now();

  const primaryHeroSources = selectsHeroSlides[0]
    ? getHeroResponsiveImageSources(selectsHeroSlides[0])
    : null;

  const homeCollectionJsonLd = buildCollectionPageSchema({
    name: 'VEYNCORE – VEYN-SELECTS',
    url: `${SITE_URL}/`,
    description: HOMEPAGE_DESCRIPTION,
    breadcrumbItems: [{ name: 'Home', url: `${SITE_URL}/` }],
  });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(homeCollectionJsonLd) }}
      />
      {primaryHeroSources?.hasIndependentMobile ? (
        <>
          {primaryHeroSources.desktopSources?.src && (
            <link
              rel="preload"
              as="image"
              media="(min-width: 768px)"
              href={primaryHeroSources.desktopSources.src}
              imageSrcSet={primaryHeroSources.desktopSources.srcSet}
              imageSizes={primaryHeroSources.desktopSources.sizes}
              fetchPriority="high"
            />
          )}
          {primaryHeroSources.mobileSources?.src && (
            <link
              rel="preload"
              as="image"
              media="(max-width: 767px)"
              href={primaryHeroSources.mobileSources.src}
              imageSrcSet={primaryHeroSources.mobileSources.srcSet}
              imageSizes={primaryHeroSources.mobileSources.sizes}
              fetchPriority="high"
            />
          )}
        </>
      ) : primaryHeroSources?.desktopSources?.src ? (
        <link
          rel="preload"
          as="image"
          href={primaryHeroSources.desktopSources.src}
          imageSrcSet={primaryHeroSources.desktopSources.srcSet}
          imageSizes={primaryHeroSources.desktopSources.sizes}
          fetchPriority="high"
        />
      ) : null}
      <SelectsPageClient
        initialHeroSlides={selectsHeroSlides}
        initialSelectsProducts={initialSelectsProducts}
        initialNewArrivalsProducts={initialNewArrivalsProducts}
        initialLaunchSales={initialLaunchSales}
        initialBottomBanner={initialBottomBanner}
        initialPromotionalBanners={initialPromotionalBanners}
        initialNowMs={initialNowMs}
      />
    </>
  );
}
