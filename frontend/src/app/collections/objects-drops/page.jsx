import React, { Suspense } from 'react';
import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader/StoreHeader';
import Footer from '@/components/Footer/Footer';
import ObjectsAllDrops from '@/components/ObjectsAllDrops/ObjectsAllDrops';
import ProductGridSkeleton from '@/components/ProductCardSkeleton/ProductCardSkeleton';
import '@/components/ObjectsAllDrops/ObjectsAllDrops.css';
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

const OBJECTS_DROPS_TITLE = 'VEYN-OBJECTS All Drops | Watches, Shades & Accessories – VEYNCORE';
const OBJECTS_DROPS_DESC =
  'Browse all curated pieces in VEYN-OBJECTS by VEYNCORE — distinctive watches, shades (sunglasses), and lifestyle accessories built around individual expression.';

export const metadata = {
  title: {
    absolute: OBJECTS_DROPS_TITLE,
  },
  description: OBJECTS_DROPS_DESC,
  alternates: {
    canonical: `${SITE_URL}/collections/objects-drops`,
  },
  openGraph: {
    title: OBJECTS_DROPS_TITLE,
    description: OBJECTS_DROPS_DESC,
    url: `${SITE_URL}/collections/objects-drops`,
    siteName: 'VEYNCORE',
    locale: 'en_IN',
    type: 'website',
    images: [{ url: OG_IMAGE_URL, width: 1200, height: 630, alt: 'VEYN-OBJECTS – VEYNCORE' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: OBJECTS_DROPS_TITLE,
    description: OBJECTS_DROPS_DESC,
    images: [OG_IMAGE_URL],
  },
};

function ObjectsDropsFallback({ initialProducts = null }) {
  const list = Array.isArray(initialProducts) ? initialProducts.filter((p) => p?.handle) : [];
  return (
    <section className="obj-all">
      <div className="obj-all__container">
        <div className="obj-all__header">
          <div className="obj-all__header-title-row">
            <h1 className="obj-all__title">OBJECT DROPS</h1>
          </div>
        </div>
        {list.length > 0 ? (
          <div className="obj-all__grid obj-all__grid--4col obj-all__grid--m2col">
            {list.map((p) => (
              <article key={p._id || p.handle} className="obj-all-card">
                <div className="obj-all-card__media">
                  <Link href={`/products/${p.handle}`} prefetch={false} className="obj-all-card__image-link">
                    <div className="obj-all-card__image-wrapper">
                      <img
                        src={optimizeImageUrl(
                          p.thumbnail || p.images?.[0] || '/images/hero/hero-card-3.jpg',
                          500
                        )}
                        alt={p.title || p.handle}
                        width={300}
                        height={400}
                        className="obj-all-card__image obj-all-card__image--primary"
                        loading="lazy"
                      />
                    </div>
                  </Link>
                </div>
                <div className="obj-all-card__info">
                  <h3 className="obj-all-card__title">
                    <Link href={`/products/${p.handle}`} prefetch={false} className="obj-all-card__title-link">
                      {p.title}
                    </Link>
                  </h3>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <ProductGridSkeleton count={12} desktopColumns="4" mobileColumns="2" />
        )}
      </div>
    </section>
  );
}

export default async function ObjectsDropsPage() {
  const [productsRes, launchSalesRes] = await Promise.allSettled([
    fetchInitialJson('/api/products?category=VEYN-OBJECTS&limit=100&view=cards'),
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
    name: 'VEYN-OBJECTS All Drops',
    url: `${SITE_URL}/collections/objects-drops`,
    description: OBJECTS_DROPS_DESC,
    breadcrumbItems: [
      { name: 'Home', url: `${SITE_URL}/` },
      { name: 'VEYN-OBJECTS', url: `${SITE_URL}/veyn-objects` },
      { name: 'Object Drops', url: `${SITE_URL}/collections/objects-drops` },
    ],
  });

  return (
    <main className="objects-drops-page">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }}
      />
      {/* 1. Header with VEYN-OBJECTS pre-selected */}
      <StoreHeader initialCategory="VEYN-OBJECTS" />

      {/* 2. Collection View */}
      <Suspense fallback={<ObjectsDropsFallback initialProducts={initialProducts} />}>
        <ObjectsAllDrops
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
