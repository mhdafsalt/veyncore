import React from 'react';
import ObjectsPageClient from '@/components/StoreFront/ObjectsPageClient';
import { API_BASE_URL } from '@/lib/constants';
import {
  fetchInitialStorefrontContent,
  getHeroResponsiveImageSources,
} from '@/lib/siteContentCache';
import {
  SITE_URL,
  OG_IMAGE_URL,
  buildCollectionPageSchema,
} from '@/lib/seoSchema';

export const revalidate = 30;

const OBJECTS_TITLE = 'VEYN-OBJECTS | Watches, Shades & Lifestyle Accessories – VEYNCORE';
const OBJECTS_DESCRIPTION =
  'Explore VEYN-OBJECTS by VEYNCORE — a curated collection of watches, sunglasses (shades), and lifestyle accessories designed to complement your style. IDENTITY RUNS DEEP.';

export const metadata = {
  title: {
    absolute: OBJECTS_TITLE,
  },
  description: OBJECTS_DESCRIPTION,
  alternates: {
    canonical: `${SITE_URL}/veyn-objects`,
  },
  openGraph: {
    title: OBJECTS_TITLE,
    description: OBJECTS_DESCRIPTION,
    url: `${SITE_URL}/veyn-objects`,
    siteName: 'VEYNCORE',
    locale: 'en_IN',
    type: 'website',
    images: [
      {
        url: OG_IMAGE_URL,
        width: 1200,
        height: 630,
        alt: 'VEYN-OBJECTS by VEYNCORE – IDENTITY RUNS DEEP.',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: OBJECTS_TITLE,
    description: OBJECTS_DESCRIPTION,
    images: [OG_IMAGE_URL],
  },
};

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

export default async function VeynObjectsPage() {
  const [contentResult, productsResult, objectsNewArrivalsResult, launchSalesResult] =
    await Promise.allSettled([
      fetchInitialStorefrontContent(),
      fetchJsonWithFallback('/api/products?category=VEYN-OBJECTS&limit=100&view=cards'),
      fetchJsonWithFallback('/api/products?category=VEYN-OBJECTS&sort=published&limit=16&view=cards'),
      fetchJsonWithFallback('/api/launch-sales/active'),
    ]);

  const content =
    contentResult.status === 'fulfilled' && contentResult.value
      ? contentResult.value
      : {
          objectsHeroSlides: [],
          bottomBannerObjects: null,
        };
  const initialBottomBanner = content.bottomBannerObjects || null;
  const initialObjectsProducts =
    productsResult.status === 'fulfilled' && Array.isArray(productsResult.value)
      ? productsResult.value
      : null;
  const initialObjectsNewArrivalsProducts =
    objectsNewArrivalsResult.status === 'fulfilled' && Array.isArray(objectsNewArrivalsResult.value)
      ? objectsNewArrivalsResult.value
      : null;
  const initialLaunchSales =
    launchSalesResult.status === 'fulfilled' && Array.isArray(launchSalesResult.value)
      ? launchSalesResult.value
      : null;
  const initialNowMs = Date.now();

  const primaryHeroSources = content.objectsHeroSlides[0]
    ? getHeroResponsiveImageSources(content.objectsHeroSlides[0])
    : null;

  const objectsCollectionJsonLd = buildCollectionPageSchema({
    name: 'VEYN-OBJECTS – Curated Accessories & Lifestyle Objects',
    url: `${SITE_URL}/veyn-objects`,
    description: OBJECTS_DESCRIPTION,
    breadcrumbItems: [
      { name: 'Home', url: `${SITE_URL}/` },
      { name: 'VEYN-OBJECTS', url: `${SITE_URL}/veyn-objects` },
    ],
  });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(objectsCollectionJsonLd) }}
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
      <ObjectsPageClient
        initialHeroSlides={content.objectsHeroSlides}
        initialObjectsProducts={initialObjectsProducts}
        initialObjectsNewArrivalsProducts={initialObjectsNewArrivalsProducts}
        initialLaunchSales={initialLaunchSales}
        initialBottomBanner={initialBottomBanner}
        initialNowMs={initialNowMs}
      />
    </>
  );
}
