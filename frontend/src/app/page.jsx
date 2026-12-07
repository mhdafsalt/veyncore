import React from 'react';
import StoreFront from '@/components/StoreFront/StoreFront';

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

export default function HomePage() {
  return <StoreFront initialCategory="VEYN-SELECTS" />;
}
