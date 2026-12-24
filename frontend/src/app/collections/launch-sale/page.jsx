import React, { Suspense } from 'react';
import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader/StoreHeader';
import Footer from '@/components/Footer/Footer';
import LaunchSale from '@/components/LaunchSale/LaunchSale';
import ProductGridSkeleton from '@/components/ProductCardSkeleton/ProductCardSkeleton';
import '@/components/AllDrops/AllDrops.css';
import '@/components/LaunchSale/LaunchSale.css';
import { SITE_URL, OG_IMAGE_URL, buildCollectionPageSchema } from '@/lib/seoSchema';
import { API_BASE_URL } from '@/lib/constants';
import { optimizeImageUrl } from '@/lib/imageUtils';

export const revalidate = 15;

async function fetchInitialLaunchSales() {
  const candidates = [];
  if (typeof window === 'undefined' && process.env.SSR_API_URL) {
    candidates.push(process.env.SSR_API_URL.replace(/\/+$/, ''));
  }
  if (!candidates.includes(API_BASE_URL)) {
    candidates.push(API_BASE_URL);
  }
  if (!candidates.includes('https://api.veyncore.in')) {
    candidates.push('https://api.veyncore.in');
  }
  for (const base of candidates) {
    try {
      const res = await fetch(`${base}/api/launch-sales/active`, {
        next: { revalidate: 15, tags: ['products'] },
        signal: AbortSignal.timeout(4500),
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) continue;
      const json = await res.json();
      if (json?.success && Array.isArray(json.data)) {
        return { items: json.data, fetchedAt: Date.now() };
      }
    } catch {
      // Fallback to next candidate or client fetch
    }
  }
  return null;
}

const LAUNCH_SALE_TITLE = 'LAUNCH SALE | VEYNCORE – Curated Limited-Time Offers';
const LAUNCH_SALE_DESC =
  'Explore limited-time promotional drops and featured deals across VEYNCORE curated fashion, denim, and accessories.';

export const metadata = {
  title: {
    absolute: LAUNCH_SALE_TITLE,
  },
  description: LAUNCH_SALE_DESC,
  alternates: {
    canonical: `${SITE_URL}/collections/launch-sale`,
  },
  openGraph: {
    title: LAUNCH_SALE_TITLE,
    description: LAUNCH_SALE_DESC,
    url: `${SITE_URL}/collections/launch-sale`,
    siteName: 'VEYNCORE',
    locale: 'en_IN',
    type: 'website',
    images: [{ url: OG_IMAGE_URL, width: 1200, height: 630, alt: 'VEYNCORE Launch Sale' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: LAUNCH_SALE_TITLE,
    description: LAUNCH_SALE_DESC,
    images: [OG_IMAGE_URL],
  },
};

function LaunchSaleFallback({ initialSales = null }) {
  const list = Array.isArray(initialSales) ? initialSales.filter((p) => p?.handle || p?.productId) : [];
  return (
    <div className="all-drops">
      <div className="all-drops__container">
        <div className="all-drops__header launch-sale__header">
          <div className="all-drops__header-title-row">
            <h1 className="all-drops__title">LAUNCH SALE</h1>
            {list.length > 0 && (
              <span className="all-drops__count-badge">
                {list.length} {list.length === 1 ? 'PRODUCT' : 'PRODUCTS'}
              </span>
            )}
          </div>
        </div>
        {list.length > 0 ? (
          <div className="all-drops__grid all-drops__grid--4col all-drops__grid--m2col">
            {list.map((p, idx) => {
              const targetHandle = p.handle || p.productId || p._id;
              const imgSrc = optimizeImageUrl(
                p.thumbnail || p.images?.[0] || '/images/products/artic-blue-wide.jpg',
                500
              );
              const salePriceNum = Number(p.price) || 0;
              const originalPriceNum = Number(p.originalPrice) || salePriceNum;
              return (
                <article key={p._id || targetHandle} className="all-drops-card">
                  <div className="all-drops-card__media">
                    <Link href={`/products/${targetHandle}`} prefetch={false} className="all-drops-card__image-link">
                      <div className="all-drops-card__image-wrapper">
                        <img
                          src={imgSrc}
                          alt={p.title || targetHandle}
                          width={300}
                          height={400}
                          className="all-drops-card__image all-drops-card__image--primary"
                          loading={idx < 4 ? 'eager' : 'lazy'}
                          fetchPriority={idx < 4 ? 'high' : 'auto'}
                        />
                      </div>
                    </Link>
                    {p.discountPercentage ? (
                      <span className="all-drops-card__badge all-drops-card__badge--launch-sale">
                        {p.discountPercentage}% OFF
                      </span>
                    ) : null}
                  </div>
                  <div className="all-drops-card__info">
                    <Link href={`/products/${targetHandle}`} prefetch={false} className="all-drops-card__title-link">
                      <h2 className="all-drops-card__title">{p.title}</h2>
                    </Link>
                    <div className="all-drops-card__price-row">
                      <span className="all-drops-card__sale-price">
                        Rs.&#160;{salePriceNum.toLocaleString('en-IN')}.00
                      </span>
                      {originalPriceNum > salePriceNum && (
                        <span className="all-drops-card__compare-price">
                          Rs.&#160;{originalPriceNum.toLocaleString('en-IN')}.00
                        </span>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <ProductGridSkeleton
            count={4}
            desktopColumns="4"
            mobileColumns="2"
            className="launch-sale__skeleton-grid"
          />
        )}
      </div>
    </div>
  );
}

export default async function LaunchSalePage() {
  const initialLaunchData = await fetchInitialLaunchSales();
  const schema = buildCollectionPageSchema({
    name: 'VEYNCORE Launch Sale',
    url: `${SITE_URL}/collections/launch-sale`,
    description: LAUNCH_SALE_DESC,
    breadcrumbItems: [
      { name: 'Home', url: `${SITE_URL}/` },
      { name: 'VEYN-SELECTS', url: `${SITE_URL}/` },
      { name: 'Launch Sale', url: `${SITE_URL}/collections/launch-sale` },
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
      <Suspense fallback={<LaunchSaleFallback initialSales={initialLaunchData?.items ?? null} />}>
        <LaunchSale
          initialSales={initialLaunchData?.items ?? null}
          initialNowMs={initialLaunchData?.fetchedAt ?? null}
        />
      </Suspense>

      {/* 3. Footer */}
      <Footer />
    </main>
  );
}
