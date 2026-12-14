import React from 'react';
import StoreHeader from '@/components/StoreHeader/StoreHeader';
import Footer from '@/components/Footer/Footer';
import ObjectsAllDrops from '@/components/ObjectsAllDrops/ObjectsAllDrops';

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

export default function ObjectsPage() {
  return (
    <main className="objects-drops-page">
      {/* 1. Header with VEYN-OBJECTS pre-selected */}
      <StoreHeader initialCategory="VEYN-OBJECTS" />

      {/* 2. Collection View */}
      <ObjectsAllDrops />

      {/* 3. Footer */}
      <Footer />
    </main>
  );
}
