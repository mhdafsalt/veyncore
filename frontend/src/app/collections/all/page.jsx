import React, { Suspense } from 'react';
import StoreHeader from '@/components/StoreHeader/StoreHeader';
import Footer from '@/components/Footer/Footer';
import AllDrops from '@/components/AllDrops/AllDrops';
import ProductGridSkeleton from '@/components/ProductCardSkeleton/ProductCardSkeleton';
import { fetchCollectionPageData } from '@/lib/serverStorefrontData';

export const revalidate = 30;

export const metadata = {
  title: {
    absolute: 'ALL DROPS | VEYN-SELECTS – Contemporary Denim & Fashion – VEYNCORE',
  },
  description:
    'Explore curated VEYN-SELECTS contemporary denim, baggy, straight, wide, bootcut, and cargo styles by VEYNCORE. IDENTITY RUNS DEEP.',
  alternates: {
    canonical: 'https://www.veyncore.in/collections/all-drops',
  },
  robots: {
    index: false,
    follow: true,
  },
};

function AllCollectionsFallback() {
  return (
    <div className="all-drops">
      <div className="all-drops__container">
        <ProductGridSkeleton count={12} desktopColumns="4" mobileColumns="2" />
      </div>
    </div>
  );
}

export default async function AllCollectionsPage() {
  const {
    initialProducts,
    initialLaunchSales,
    initialSubcategories,
    initialNowMs,
  } = await fetchCollectionPageData('VEYN-SELECTS');

  return (
    <main className="all-drops-page">
      {/* 1. Header with AnnouncementBar, Navbar, MainCategories & SubCategories */}
      <StoreHeader initialCategory="VEYN-SELECTS" />

      {/* 2. Collection View */}
      <Suspense fallback={<AllCollectionsFallback />}>
        <AllDrops
          initialProducts={initialProducts}
          initialLaunchSales={initialLaunchSales}
          initialSubcategories={initialSubcategories}
          initialNowMs={initialNowMs}
        />
      </Suspense>

      {/* 3. Footer */}
      <Footer />
    </main>
  );
}
