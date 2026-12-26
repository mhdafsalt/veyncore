import React from 'react';
import StoreFront from '@/components/StoreFront/StoreFront';
import { fetchInitialStorefrontContent } from '@/lib/siteContentCache';

export const revalidate = 30;

export default async function StorefrontLayout({ children }) {
  const {
    allHeroSlides,
    subcategories,
    announcements,
    bottomBanner,
    bottomBannerObjects,
    promotionalBanners,
  } = await fetchInitialStorefrontContent();

  return (
    <StoreFront
      initialAllHeroSlides={allHeroSlides}
      initialSubcategories={subcategories}
      initialAnnouncements={announcements}
      initialBottomBanner={bottomBanner}
      initialBottomBannerObjects={bottomBannerObjects}
      initialPromotionalBanners={promotionalBanners}
    >
      {children}
    </StoreFront>
  );
}
