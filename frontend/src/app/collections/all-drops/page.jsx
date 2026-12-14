import React, { Suspense } from 'react';
import StoreHeader from '@/components/StoreHeader/StoreHeader';
import Footer from '@/components/Footer/Footer';
import AllDrops from '@/components/AllDrops/AllDrops';
import ProductGridSkeleton from '@/components/ProductCardSkeleton/ProductCardSkeleton';
import '@/components/AllDrops/AllDrops.css';
import { SITE_URL, OG_IMAGE_URL, buildCollectionPageSchema } from '@/lib/seoSchema';

const ALL_DROPS_TITLE = 'VEYN-SELECTS All Drops | Curated Denim & Clothing – VEYNCORE';
const ALL_DROPS_DESC =
  'Browse VEYN-SELECTS by VEYNCORE — carefully curated baggy jeans, straight-fit denim, wide-leg silhouettes, bootcut pants, and contemporary streetwear tops.';

export const metadata = {
  title: {
    absolute: ALL_DROPS_TITLE,
  },
  description: ALL_DROPS_DESC,
  alternates: {
    canonical: `${SITE_URL}/collections/all-drops`,
  },
  openGraph: {
    title: ALL_DROPS_TITLE,
    description: ALL_DROPS_DESC,
    url: `${SITE_URL}/collections/all-drops`,
    siteName: 'VEYNCORE',
    locale: 'en_IN',
    type: 'website',
    images: [{ url: OG_IMAGE_URL, width: 1200, height: 630, alt: 'VEYN-SELECTS – VEYNCORE' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: ALL_DROPS_TITLE,
    description: ALL_DROPS_DESC,
    images: [OG_IMAGE_URL],
  },
};

function AllDropsFallback() {
  return (
    <div className="all-drops">
      <div className="all-drops__container">
        <div className="all-drops__header">
          <div className="all-drops__header-title-row">
            <h1 className="all-drops__title">ALL DROPS</h1>
          </div>
        </div>
        <ProductGridSkeleton count={12} desktopColumns="4" mobileColumns="2" />
      </div>
    </div>
  );
}

export default function AllDropsPage() {
  const schema = buildCollectionPageSchema({
    name: 'VEYN-SELECTS All Drops',
    url: `${SITE_URL}/collections/all-drops`,
    description: ALL_DROPS_DESC,
    breadcrumbItems: [
      { name: 'Home', url: `${SITE_URL}/` },
      { name: 'VEYN-SELECTS', url: `${SITE_URL}/` },
      { name: 'All Drops', url: `${SITE_URL}/collections/all-drops` },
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
      <Suspense fallback={<AllDropsFallback />}>
        <AllDrops />
      </Suspense>

      {/* 3. Footer */}
      <Footer />
    </main>
  );
}
