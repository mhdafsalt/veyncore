import React, { Suspense } from 'react';
import './globals.css';
import { CartProvider } from '@/context/CartContext';
import { AuthProvider } from '@/context/AuthContext';
import GlobalOverlays from '@/components/Layout/GlobalOverlays';
import YmalScrollManager from '@/components/YmalScrollManager';
import AnnouncementBar from '@/components/AnnouncementBar/AnnouncementBar';

import {
  SITE_URL,
  BRAND_NAME,
  BRAND_ALTERNATE_NAME,
  BRAND_DESCRIPTION,
  OG_IMAGE_URL,
  ORGANIZATION_ID,
  WEBSITE_ID,
} from '@/lib/seoSchema';

export const metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'VEYNCORE – Curated Fashion & Contemporary Styles',
    template: '%s | VEYNCORE',
  },
  description:
    'Discover VEYNCORE – a curated collection of distinctive fashion, denim and accessories. Explore VEYN-SELECTS and VEYN-OBJECTS. IDENTITY RUNS DEEP.',
  keywords: [
    'VEYNCORE',
    'VEYN-SELECTS',
    'VEYN-OBJECTS',
    'IDENTITY RUNS DEEP',
    'curated fashion India',
    'baggy jeans',
    'denim fashion',
    'shades sunglasses',
    'watches accessories',
    'contemporary streetwear',
  ],
  authors: [{ name: BRAND_NAME }],
  creator: BRAND_NAME,
  publisher: BRAND_NAME,
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  openGraph: {
    title: 'VEYNCORE – Curated Fashion & Contemporary Styles',
    description:
      'Discover VEYNCORE – a curated collection of distinctive fashion, denim and accessories. Explore VEYN-SELECTS and VEYN-OBJECTS. IDENTITY RUNS DEEP.',
    siteName: BRAND_NAME,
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
    title: 'VEYNCORE – Curated Fashion & Contemporary Styles',
    description:
      'Discover VEYNCORE – a curated collection of distinctive fashion, denim and accessories. IDENTITY RUNS DEEP.',
    images: [OG_IMAGE_URL],
  },
  verification: {
    google: [
      'BhaLA6agNWrriT4Re4FIkZY6jezpgh7nvSBFeedo7-8',
      'a-tzhh9lt4FyNDQdFqev4BEQ7UnjAY3qM29yzIhXsCg',
    ],
  },
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon-96x96.png', sizes: '96x96', type: 'image/png' },
      { url: '/favicon-48x48.png', sizes: '48x48', type: 'image/png' },
      { url: '/favicon-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/favicon.ico', sizes: '48x48', type: 'image/x-icon' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  manifest: '/site.webmanifest',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var p=location.pathname;if(sessionStorage.getItem('veyncore_intro_played')==='1'||(p!=='/'&&p!=='/veyn-objects')){document.documentElement.setAttribute('data-vc-intro-done','1');}}catch(e){}",
          }}
        />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://api.veyncore.in" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://api.veyncore.in" />
        <link rel="preconnect" href="https://res.cloudinary.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://res.cloudinary.com" />
        {/* Preload brand logo SVG used in Navbar */}
        <link
          rel="preload"
          as="image"
          type="image/svg+xml"
          href="/images/veyncoreLogo_black.svg"
          fetchPriority="high"
        />
        {/* Single non-render-blocking Google Fonts stylesheet (Inter 400-900) */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap"
        />
        {/* Schema.org Organization and WebSite Structured Data */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@graph': [
                {
                  '@type': ['Organization', 'OnlineStore'],
                  '@id': ORGANIZATION_ID,
                  name: BRAND_NAME,
                  alternateName: BRAND_ALTERNATE_NAME,
                  url: `${SITE_URL}/`,
                  description: BRAND_DESCRIPTION,
                  logo: {
                    '@type': 'ImageObject',
                    url: `${SITE_URL}/images/veyncoreLogo_black.svg`,
                  },
                  sameAs: [
                    'https://www.instagram.com/veyncore.in',
                    'https://youtube.com/@veyncorein',
                    'https://pin.it/1bxJr9Grd',
                  ],
                  contactPoint: {
                    '@type': 'ContactPoint',
                    telephone: '+91-9446391166',
                    email: 'veyncore.in@gmail.com',
                    contactType: 'customer service',
                    areaServed: 'IN',
                    availableLanguage: ['en', 'ml'],
                  },
                },
                {
                  '@type': 'WebSite',
                  '@id': WEBSITE_ID,
                  url: `${SITE_URL}/`,
                  name: BRAND_NAME,
                  alternateName: BRAND_ALTERNATE_NAME,
                  description: BRAND_DESCRIPTION,
                  publisher: {
                    '@id': ORGANIZATION_ID,
                  },
                  potentialAction: {
                    '@type': 'SearchAction',
                    target: `${SITE_URL}/collections/all-drops?search={search_term_string}`,
                    'query-input': 'required name=search_term_string',
                  },
                },
              ],
            }),
          }}
        />
      </head>
      <body>
        <AuthProvider>
          <CartProvider>
            <Suspense fallback={null}>
              <YmalScrollManager />
            </Suspense>
            <AnnouncementBar />
            {children}
            <GlobalOverlays />
          </CartProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
