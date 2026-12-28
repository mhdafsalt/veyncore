import React from 'react';
import StoreHeader from '@/components/StoreHeader/StoreHeader';
import Footer from '@/components/Footer/Footer';
import ObjectsAllDrops from '@/components/ObjectsAllDrops/ObjectsAllDrops';
import { fetchCollectionPageData } from '@/lib/serverStorefrontData';

export const revalidate = 30;

export const metadata = {
  title: {
    absolute: 'ALL OBJECTS | VEYN-OBJECTS – Watches, Shades & Accessories – VEYNCORE',
  },
  description:
    'Explore curated VEYN-OBJECTS watches, shades, and lifestyle accessories by VEYNCORE. IDENTITY RUNS DEEP.',
  alternates: {
    canonical: 'https://www.veyncore.in/collections/objects-drops',
  },
  robots: {
    index: false,
    follow: true,
  },
};

export default async function ObjectsPage() {
  const {
    initialProducts,
    initialLaunchSales,
    initialSubcategories,
    initialNowMs,
  } = await fetchCollectionPageData('VEYN-OBJECTS');

  return (
    <main className="objects-drops-page">
      {/* 1. Header with VEYN-OBJECTS pre-selected */}
      <StoreHeader initialCategory="VEYN-OBJECTS" />

      {/* 2. Collection View */}
      <ObjectsAllDrops
        initialProducts={initialProducts}
        initialLaunchSales={initialLaunchSales}
        initialSubcategories={initialSubcategories}
        initialNowMs={initialNowMs}
      />

      {/* 3. Footer */}
      <Footer />
    </main>
  );
}
