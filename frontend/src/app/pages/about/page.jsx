import React from 'react';
import AboutPage from '@/components/AboutPage/AboutPage';
import { OG_IMAGE_URL } from '@/lib/seoSchema';

export const metadata = {
  title: {
    absolute: 'About VEYNCORE | IDENTITY RUNS DEEP.',
  },
  description:
    'VEYNCORE is a curated fashion and lifestyle brand offering distinctive contemporary styles, denim, watches, shades, and accessories. IDENTITY RUNS DEEP.',
  keywords: [
    'VEYNCORE',
    'IDENTITY RUNS DEEP',
    'VEYN-SELECTS',
    'VEYN-OBJECTS',
    'curated fashion brand India',
    'contemporary streetwear India',
    'baggy jeans',
    'watches and shades',
    'lifestyle accessories',
  ],
  alternates: {
    canonical: 'https://www.veyncore.in/pages/about',
  },
  openGraph: {
    title: 'About VEYNCORE | IDENTITY RUNS DEEP.',
    description:
      'VEYNCORE is a curated fashion and lifestyle brand offering distinctive contemporary styles, denim, watches, shades, and accessories.',
    url: 'https://www.veyncore.in/pages/about',
    siteName: 'VEYNCORE',
    locale: 'en_IN',
    type: 'website',
    images: [
      {
        url: OG_IMAGE_URL,
        width: 1200,
        height: 630,
        alt: 'VEYNCORE – IDENTITY RUNS DEEP.',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'About VEYNCORE | IDENTITY RUNS DEEP.',
    description:
      'VEYNCORE is a curated fashion and lifestyle brand offering distinctive contemporary styles, denim, watches, shades, and accessories.',
    images: [OG_IMAGE_URL],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
};

export default function Page() {
  return <AboutPage />;
}
