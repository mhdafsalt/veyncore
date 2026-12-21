import React, { Suspense } from 'react';
import StoreHeader from '@/components/StoreHeader/StoreHeader';
import Footer from '@/components/Footer/Footer';
import LaunchSale from '@/components/LaunchSale/LaunchSale';
import ProductGridSkeleton from '@/components/ProductCardSkeleton/ProductCardSkeleton';
import '@/components/AllDrops/AllDrops.css';
import { SITE_URL, OG_IMAGE_URL, buildCollectionPageSchema } from '@/lib/seoSchema';
import { API_BASE_URL } from '@/lib/constants';

export const revalidate = 15;

async function fetchInitialLaunchSales() {
  const candidates = [API_BASE_URL];
  if (API_BASE_URL !== 'https://api.veyncore.in') {
    candidates.push('https://api.veyncore.in');
  }
  for (const base of candidates) {
    try {
      const res = await fetch(`${base}/api/launch-sales/active`, {
        next: { revalidate: 15, tags: ['products'] },
        signal: AbortSignal.timeout(1500),
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) continue;
      const json = await res.json();
      if (json?.success && Array.isArray(json.data)) {
        return { items: json.data, fetchedAt: Date.now() };
      }
    } catch {
      // Fallback to client fetch
    }
  }
  return null;
}

const LAUNCH_SALE_TITLE = 'LAUNCH SALE | VEYNCORE – Curated Limited-Time Offers';
const LAUNCH_SALE_DESC =
  'Explore limited-time promotional drops and featured deals across VEYNCORE curated fashion, denim, and accessories.';

export const metadata = {
  title: {
    absolute: LAUNCH_SALE_TITLE,
  },
  description: LAUNCH_SALE_DESC,
  alternates: {
    canonical: `${SITE_URL}/collections/launch-sale`,
  },
  openGraph: {
    title: LAUNCH_SALE_TITLE,
    description: LAUNCH_SALE_DESC,
    url: `${SITE_URL}/collections/launch-sale`,
    siteName: 'VEYNCORE',
    locale: 'en_IN',
    type: 'website',
    images: [{ url: OG_IMAGE_URL, width: 1200, height: 630, alt: 'VEYNCORE Launch Sale' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: LAUNCH_SALE_TITLE,
    description: LAUNCH_SALE_DESC,
    images: [OG_IMAGE_URL],
  },
};

function LaunchSaleFallback() {
  return (
    <div className="all-drops">
      <div className="all-drops__container">
        <div className="all-drops__header launch-sale__header">
          <div className="all-drops__header-title-row">
            <h1 className="all-drops__title">LAUNCH SALE</h1>
          </div>
        </div>
        <ProductGridSkeleton count={4} desktopColumns="4" mobileColumns="2" />
      </div>
    </div>
  );
}

export default async function LaunchSalePage() {
  const initialLaunchData = await fetchInitialLaunchSales();
  const schema = buildCollectionPageSchema({
    name: 'VEYNCORE Launch Sale',
    url: `${SITE_URL}/collections/launch-sale`,
    description: LAUNCH_SALE_DESC,
    breadcrumbItems: [
      { name: 'Home', url: `${SITE_URL}/` },
      { name: 'VEYN-SELECTS', url: `${SITE_URL}/` },
      { name: 'Launch Sale', url: `${SITE_URL}/collections/launch-sale` },
    ],
  });

  return (
    <main className="all-drops-page">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }}
      />
      {/* 1. Header with AnnouncementBar, Navbar, MainCategories & SubCategories */}
      <StoreHeader initialCategory="VEYN-SELECTS" />

      {/* 2. Collection View */}
      <Suspense fallback={<LaunchSaleFallback />}>
        <LaunchSale
          initialSales={initialLaunchData?.items ?? null}
          initialNowMs={initialLaunchData?.fetchedAt ?? null}
        />
      </Suspense>

      {/* 3. Footer */}
      <Footer />
    </main>
  );
}
