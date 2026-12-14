import React from 'react';
import StoreFront from '@/components/StoreFront/StoreFront';
import { fetchInitialStorefrontContent } from '@/lib/siteContentCache';

export const revalidate = 30;

export default async function StorefrontLayout({ children }) {
  const {
    allHeroSlides,
    subcategories,
    announcements,
  } = await fetchInitialStorefrontContent();

  return (
    <StoreFront
      initialAllHeroSlides={allHeroSlides}
      initialSubcategories={subcategories}
      initialAnnouncements={announcements}
    >
      {children}
    </StoreFront>
  );
}
