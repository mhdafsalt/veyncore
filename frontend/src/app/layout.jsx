import './globals.css';
import { CartProvider } from '@/context/CartContext';
import { AuthProvider } from '@/context/AuthContext';
import GlobalOverlays from '@/components/Layout/GlobalOverlays';
import YmalScrollManager from '@/components/YmalScrollManager';
import AnnouncementBar from '@/components/AnnouncementBar/AnnouncementBar';

export const metadata = {
  metadataBase: new URL('https://www.veyncore.in'),
  title: {
    default: 'VEYNCORE | Contemporary Luxury Denim & Utilitarian Streetwear',
    template: '%s | VEYNCORE',
  },
  description:
    'Official VEYNCORE Store. Contemporary tailored raw denim, structured silhouettes, baggy jeans, semi bootcut cuts, and premium utilitarian streetwear craftsmanship.',
  keywords: [
    'VEYNCORE',
    'raw denim',
    'selvedge denim',
    'baggy jeans',
    'bootcut denim',
    'streetwear india',
    'luxury streetwear',
    'utilitarian fashion',
    'kerala streetwear',
  ],
  authors: [{ name: 'VEYNCORE' }],
  creator: 'VEYNCORE',
  publisher: 'VEYNCORE',
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  alternates: {
    canonical: 'https://www.veyncore.in',
  },
  openGraph: {
    title: 'VEYNCORE | Contemporary Luxury Denim & Utilitarian Streetwear',
    description:
      'Official VEYNCORE Store. Handcrafted raw selvedge denim, structured silhouettes, and luxury utility artifacts.',
    url: 'https://www.veyncore.in',
    siteName: 'VEYNCORE',
    locale: 'en_IN',
    type: 'website',
    images: [
      {
        url: 'https://res.cloudinary.com/sod0mks1/image/upload/f_auto,q_auto,w_1200,c_limit/v1795542507/veyncore_uploads/heroimg01-1795542507039-6510.jpg',
        width: 1200,
        height: 630,
        alt: 'VEYNCORE Luxury Streetwear & Raw Denim',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'VEYNCORE | Contemporary Luxury Denim & Streetwear',
    description:
      'Official VEYNCORE Store. Handcrafted raw selvedge denim and luxury utility artifacts.',
    images: [
      'https://res.cloudinary.com/sod0mks1/image/upload/f_auto,q_auto,w_1200,c_limit/v1795542507/veyncore_uploads/heroimg01-1795542507039-6510.jpg',
    ],
  },
  verification: {
    google: 'BhaLA6agNWrriT4Re4FIkZY6jezpgh7nvSBFeedo7-8',
  },
  icons: {
    icon: [
      { url: '/icons/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon.svg', type: 'image/svg+xml' },
    ],
    shortcut: '/icons/favicon.svg',
    apple: '/icons/favicon.svg',
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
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
        {/* Single non-render-blocking Google Fonts stylesheet (Inter 400-700) */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"
        />
        {/* Schema.org Organization and WebSite Structured Data */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@graph': [
                {
                  '@type': 'Organization',
                  '@id': 'https://www.veyncore.in/#organization',
                  name: 'VEYNCORE',
                  url: 'https://www.veyncore.in',
                  logo: {
                    '@type': 'ImageObject',
                    url: 'https://www.veyncore.in/images/veyncoreLogo_black.svg',
                  },
                  sameAs: [
                    'https://www.instagram.com/veyncore.in',
                    'https://youtube.com/@veyncorein',
                    'https://pin.it/1bxJr9Grd',
                  ],
                  contactPoint: {
                    '@type': 'ContactPoint',
                    telephone: '+91-8848419616',
                    contactType: 'customer service',
                    areaServed: 'IN',
                    availableLanguage: ['en', 'ml'],
                  },
                },
                {
                  '@type': 'WebSite',
                  '@id': 'https://www.veyncore.in/#website',
                  url: 'https://www.veyncore.in',
                  name: 'VEYNCORE',
                  publisher: {
                    '@id': 'https://www.veyncore.in/#organization',
                  },
                  potentialAction: {
                    '@type': 'SearchAction',
                    target: 'https://www.veyncore.in/collections/all-drops?search={search_term_string}',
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
            <YmalScrollManager />
            <AnnouncementBar />
            {children}
            <GlobalOverlays />
          </CartProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
