import React, { Suspense } from 'react';
import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader/StoreHeader';
import Footer from '@/components/Footer/Footer';
import AllDrops from '@/components/AllDrops/AllDrops';
import ProductGridSkeleton from '@/components/ProductCardSkeleton/ProductCardSkeleton';
import '@/components/AllDrops/AllDrops.css';
import { SITE_URL, OG_IMAGE_URL, buildCollectionPageSchema } from '@/lib/seoSchema';
import { API_BASE_URL } from '@/lib/constants';
import { optimizeImageUrl } from '@/lib/imageUtils';

export const revalidate = 30;

async function fetchInitialJson(path) {
  const candidates = [API_BASE_URL];
  if (API_BASE_URL !== 'https://api.veyncore.in') {
    candidates.push('https://api.veyncore.in');
  }
  for (const base of candidates) {
    try {
      const res = await fetch(`${base}${path}`, {
        next: { revalidate: 30, tags: ['products'] },
        signal: AbortSignal.timeout(1500),
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) continue;
      const json = await res.json();
      if (json?.success && Array.isArray(json.data)) return json.data;
    } catch {
      // Fallback to client fetch
    }
  }
  return null;
}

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

function AllDropsFallback({ initialProducts = null }) {
  const list = Array.isArray(initialProducts) ? initialProducts.filter((p) => p?.handle) : [];
  return (
    <div className="all-drops">
      <div className="all-drops__container">
        <div className="all-drops__header">
          <div className="all-drops__header-title-row">
            <h1 className="all-drops__title">ALL DROPS</h1>
          </div>
        </div>
        {list.length > 0 ? (
          <div className="all-drops__grid all-drops__grid--4col all-drops__grid--m2col">
            {list.map((p) => (
              <article key={p._id || p.handle} className="all-drops-card">
                <div className="all-drops-card__media">
                  <Link href={`/products/${p.handle}`} prefetch={false} className="all-drops-card__image-link">
                    <div className="all-drops-card__image-wrapper">
                      <img
                        src={optimizeImageUrl(
                          p.thumbnail || p.images?.[0] || '/images/products/artic-blue-wide.jpg',
                          500
                        )}
                        alt={p.title || p.handle}
                        width={300}
                        height={400}
                        className="all-drops-card__image all-drops-card__image--primary"
                        loading="lazy"
                      />
                    </div>
                  </Link>
                </div>
                <div className="all-drops-card__info">
                  <Link href={`/products/${p.handle}`} prefetch={false} className="all-drops-card__title-link">
                    <h2 className="all-drops-card__title">{p.title}</h2>
                  </Link>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <ProductGridSkeleton count={12} desktopColumns="4" mobileColumns="2" />
        )}
      </div>
    </div>
  );
}

export default async function AllDropsPage() {
  const [productsRes, launchSalesRes] = await Promise.allSettled([
    fetchInitialJson('/api/products?category=VEYN-SELECTS&limit=100&view=cards'),
    fetchInitialJson('/api/launch-sales/active'),
  ]);
  const initialProducts =
    productsRes.status === 'fulfilled' && Array.isArray(productsRes.value)
      ? productsRes.value
      : null;
  const initialLaunchSales =
    launchSalesRes.status === 'fulfilled' && Array.isArray(launchSalesRes.value)
      ? launchSalesRes.value
      : null;
  const initialNowMs = Date.now();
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
      <Suspense fallback={<AllDropsFallback initialProducts={initialProducts} />}>
        <AllDrops
          initialProducts={initialProducts}
          initialLaunchSales={initialLaunchSales}
          initialNowMs={initialNowMs}
        />
      </Suspense>

      {/* 3. Footer */}
      <Footer />
    </main>
  );
}
