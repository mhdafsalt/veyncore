import React, { Suspense } from 'react';
import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader/StoreHeader';
import Footer from '@/components/Footer/Footer';
import AllDrops from '@/components/AllDrops/AllDrops';
import ProductGridSkeleton from '@/components/ProductCardSkeleton/ProductCardSkeleton';
import '@/components/AllDrops/AllDrops.css';
import { SITE_URL, OG_IMAGE_URL, buildCollectionPageSchema } from '@/lib/seoSchema';
import { optimizeImageUrl } from '@/lib/imageUtils';
import { fetchCollectionPageData } from '@/lib/serverStorefrontData';

export const revalidate = 30;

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
  const {
    initialProducts,
    initialLaunchSales,
    initialSubcategories,
    initialNowMs,
  } = await fetchCollectionPageData('VEYN-SELECTS', { revalidateSeconds: 30 });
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
          initialSubcategories={initialSubcategories}
          initialNowMs={initialNowMs}
        />
      </Suspense>

      {/* 3. Footer */}
      <Footer />
    </main>
  );
}
