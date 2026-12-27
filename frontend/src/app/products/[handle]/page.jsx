import React, { cache } from 'react';
import { unstable_noStore as noStore } from 'next/cache';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import StoreHeader from '@/components/StoreHeader/StoreHeader';
import Footer from '@/components/Footer/Footer';
import ProductDetail from '@/components/ProductDetail/ProductDetail';
import { API_BASE_URL } from '@/lib/constants';
import { computeInventorySummary } from '@/lib/inventoryUtils';
import {
  SITE_URL,
  ORGANIZATION_ID,
  OG_IMAGE_URL,
  toAbsoluteSiteUrl,
  isRasterOrVectorImageUrl,
  buildBreadcrumbSchema,
} from '@/lib/seoSchema';

function isLaunchSaleCurrentlyActive(sale) {
  if (!sale || typeof sale !== 'object') return false;
  if (sale.status && sale.status !== 'active') return false;
  const nowMs = Date.now();
  if (sale.startDateTime && new Date(sale.startDateTime).getTime() > nowMs) return false;
  if (sale.endDateTime && new Date(sale.endDateTime).getTime() <= nowMs) return false;
  return true;
}

function toNumericRupeePrice(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[^0-9.]/g, '');
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function buildProductSeoText(product, isObject) {
  const collectionName = isObject ? 'VEYN-OBJECTS' : 'VEYN-SELECTS';
  const subLabel = String(
    product?.subCategory || (isObject ? 'Lifestyle Accessory' : product?.fit || 'Contemporary Fashion')
  ).trim();
  const rawDesc = String(product?.description || '')
    .replace(/[•⁠]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (rawDesc && rawDesc.length >= 40 && !/^HANDPICKED BY VEYNCORE/i.test(rawDesc)) {
    return rawDesc.length > 260 ? `${rawDesc.slice(0, 257).trim()}...` : rawDesc;
  }

  const sizeList = Array.isArray(product?.availableSizes)
    ? product.availableSizes.filter(Boolean)
    : [];
  const sizeText =
    sizeList.length > 0 && !(sizeList.length === 1 && sizeList[0] === 'ONE SIZE')
      ? ` Available sizes: ${sizeList.join(', ')}.`
      : '';

  return isObject
    ? `${product.title} (${subLabel}) from VEYNCORE ${collectionName}. Curated watches, shades, and lifestyle accessories in India.${sizeText} Shop online via UPI or Cash on Delivery.`
    : `${product.title} (${subLabel}) from VEYNCORE ${collectionName}. Curated contemporary denim and streetwear in India.${sizeText} Shop online via UPI or Cash on Delivery.`;
}

export const revalidate = 15;
export const dynamicParams = true;

/**
 * Helper to resolve product from backend MongoDB API with retry and exact status discrimination.
 * Wrapped in React cache to prevent duplicate requests between generateMetadata and ProductDetailPage.
 */
const resolveProduct = cache(async (handle) => {
  if (!handle) return { product: null, isNotFound: true, status: 400 };

  const rawHandle = String(handle).trim();
  const normalizedTag = `product:${rawHandle.toLowerCase()}`;
  const candidates = [API_BASE_URL];
  if (API_BASE_URL !== 'https://api.veyncore.in') {
    candidates.push('https://api.veyncore.in');
  }

  for (let attempt = 1; attempt <= candidates.length; attempt++) {
    const base = candidates[attempt - 1];
    try {
      const res = await fetch(`${base}/api/products/${encodeURIComponent(rawHandle)}`, {
        next: { revalidate: 15, tags: ['products', normalizedTag] },
        signal: AbortSignal.timeout(4500),
      });

      if (res.status === 404 || res.status === 400) {
        // Genuine 404/400: do not retry permanent client/missing status
        return { product: null, isNotFound: res.status === 404, status: res.status };
      }

      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          return { product: json.data, isNotFound: false, status: 200 };
        }
      }
    } catch {
      // Transient network/timeout: try fallback or one brief backoff retry on single-base config
    }

    if (candidates.length === 1) {
      await new Promise((r) => setTimeout(r, 150));
      try {
        const retryRes = await fetch(`${base}/api/products/${encodeURIComponent(rawHandle)}`, {
          next: { revalidate: 15, tags: ['products', normalizedTag] },
          signal: AbortSignal.timeout(4500),
        });
        if (retryRes.status === 404 || retryRes.status === 400) {
          return { product: null, isNotFound: retryRes.status === 404, status: retryRes.status };
        }
        if (retryRes.ok) {
          const json = await retryRes.json();
          if (json.success && json.data) {
            return { product: json.data, isNotFound: false, status: 200 };
          }
        }
      } catch {
        // Fall through to temporary server error recovery
      }
    }
  }

  // Temporary server/network delay, NOT a 404
  return { product: null, isNotFound: false, isServerError: true, status: 503 };
});

/**
 * Helper to resolve active launch sale from backend only when omitted from product payload
 */
const resolveActiveLaunchSale = cache(async (handleOrId) => {
  if (!handleOrId) return null;
  try {
    const normalizedSaleTag = `product:${String(handleOrId).toLowerCase()}`;
    const res = await fetch(`${API_BASE_URL}/api/launch-sales/product/${encodeURIComponent(handleOrId)}`, {
      next: { revalidate: 15, tags: ['products', normalizedSaleTag] },
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      const json = await res.json();
      if (json.success && json.hasActiveSale && json.data) {
        return json.data;
      }
    }
  } catch {
    // Non-fatal fallback
  }
  return null;
});

/**
 * Optional Static Params warmup for published products without failing offline builds.
 * Newly published products still resolve cleanly on demand via dynamicParams = true.
 */
export async function generateStaticParams() {
  const candidates = [API_BASE_URL];
  if (API_BASE_URL !== 'https://api.veyncore.in') {
    candidates.push('https://api.veyncore.in');
  }
  for (const base of candidates) {
    try {
      const res = await fetch(`${base}/api/products?limit=100&view=cards`, {
        signal: AbortSignal.timeout(1200),
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) continue;
      const json = await res.json();
      if (json?.success && Array.isArray(json.data) && json.data.length > 0) {
        return json.data
          .map((p) => String(p?.handle || '').trim())
          .filter(Boolean)
          .slice(0, 100)
          .map((handle) => ({ handle }));
      }
    } catch {
      // Offline build or timeout: return [] gracefully
    }
  }
  return [];
}

/**
 * Dynamic SEO & OpenGraph Metadata
 */
export async function generateMetadata({ params }) {
  const resolvedParams = await Promise.resolve(params);
  const handle = resolvedParams?.handle;
  const { product } = await resolveProduct(handle);

  if (!product) {
    return {
      title: {
        absolute: 'Product Not Found | VEYNCORE',
      },
      description:
        'Explore curated fashion pieces, denim styles, watches, shades, and accessories at VEYNCORE. IDENTITY RUNS DEEP.',
      robots: {
        index: false,
        follow: true,
      },
    };
  }

  const isObject = product?.isObject || product?.category === 'VEYN-OBJECTS';
  const canonicalUrl = `${SITE_URL}/products/${encodeURIComponent(product.handle || handle)}`;
  const rawImages = [product.thumbnail, ...(Array.isArray(product.images) ? product.images : [])].filter(
    (img) => Boolean(img) && isRasterOrVectorImageUrl(img)
  );
  const primaryImageUrl = rawImages.length > 0 ? toAbsoluteSiteUrl(rawImages[0]) : OG_IMAGE_URL;
  const validMetaSale = isLaunchSaleCurrentlyActive(product.activeLaunchSale)
    ? product.activeLaunchSale
    : null;
  const activePrice =
    toNumericRupeePrice(validMetaSale?.discountedPrice ?? product.price ?? product.salePrice) || 0;
  const description = buildProductSeoText(product, isObject);

  return {
    title: product.title,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    robots: {
      index: true,
      follow: true,
    },
    openGraph: {
      title: `${product.title} | VEYNCORE`,
      url: canonicalUrl,
      siteName: 'VEYNCORE',
      locale: 'en_IN',
      type: 'website',
      description: `${product.title} — Rs. ${activePrice}.00 at VEYNCORE (${isObject ? 'VEYN-OBJECTS' : 'VEYN-SELECTS'}).`,
      images: [
        {
          url: primaryImageUrl,
          width: 1200,
          height: 1200,
          alt: product.title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${product.title} | VEYNCORE`,
      description,
      images: [primaryImageUrl],
    },
  };
}

/**
 * Product Details Page Route
 */
export default async function ProductDetailPage({ params }) {
  const resolvedParams = await Promise.resolve(params);
  const handle = resolvedParams?.handle;

  // Primary product lookup already embeds activeLaunchSale; fall back only if omitted
  const productResult = await resolveProduct(handle);
  const { product, isNotFound, isServerError } = productResult;
  const initialSaleResult =
    product && !Object.prototype.hasOwnProperty.call(product, 'activeLaunchSale')
      ? await resolveActiveLaunchSale(handle)
      : null;

  if (isNotFound) {
    notFound();
  }

  if (isServerError || !product) {
    // Prevent ISR from caching a temporary 503 recovery view
    noStore();
    return (
      <main className="product-page-wrapper">
        <StoreHeader initialCategory="VEYN-SELECTS" />
        <div
          className="product-error-recovery"
          style={{
            minHeight: '60vh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '60px 24px',
            textAlign: 'center',
          }}
        >
          <span
            style={{
              fontSize: '11px',
              fontWeight: 600,
              letterSpacing: '0.1em',
              color: '#64748b',
              textTransform: 'uppercase',
              marginBottom: '12px',
            }}
          >
            TEMPORARY CONNECTION DELAY
          </span>
          <h1
            style={{
              fontSize: 'clamp(20px, 3vw, 26px)',
              fontWeight: 600,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: '#0f172a',
              marginBottom: '14px',
              maxWidth: '600px',
            }}
          >
            COULD NOT LOAD PRODUCT DETAILS
          </h1>
          <p
            style={{
              color: '#64748b',
              fontSize: '14px',
              maxWidth: '480px',
              marginBottom: '28px',
              lineHeight: 1.6,
            }}
          >
            We encountered a temporary connection delay while retrieving this piece. Please refresh or try again.
          </p>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
            <a
              href={`/products/${encodeURIComponent(handle || '')}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '12px 24px',
                backgroundColor: '#0f172a',
                color: '#ffffff',
                fontSize: '11.5px',
                fontWeight: 600,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                borderRadius: '4px',
                textDecoration: 'none',
              }}
            >
              RELOAD PRODUCT
            </a>
            <Link
              href="/collections/all-drops"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '12px 24px',
                backgroundColor: 'transparent',
                border: '1.5px solid #e2e8f0',
                color: '#0f172a',
                fontSize: '11.5px',
                fontWeight: 600,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                borderRadius: '4px',
                textDecoration: 'none',
              }}
            >
              BROWSE ALL DROPS
            </Link>
          </div>
        </div>
        <Footer />
      </main>
    );
  }

  // Use backend embedded sale if present and still active, otherwise parallel resolved active sale
  const rawLaunchSale = product?.activeLaunchSale || initialSaleResult;
  const activeLaunchSale = isLaunchSaleCurrentlyActive(rawLaunchSale) ? rawLaunchSale : null;
  const sanitizedProduct =
    product?.activeLaunchSale && !isLaunchSaleCurrentlyActive(product.activeLaunchSale)
      ? { ...product, activeLaunchSale: null }
      : product;

  const initialCat =
    product?.isObject || product?.category === 'VEYN-OBJECTS'
      ? 'VEYN-OBJECTS'
      : 'VEYN-SELECTS';

  const canonicalUrl = `${SITE_URL}/products/${encodeURIComponent(product.handle || handle)}`;
  const rawProductImages = [
    ...(Array.isArray(product.images) ? product.images : []),
    product.thumbnail,
  ].filter((img) => Boolean(img) && isRasterOrVectorImageUrl(img));
  const uniqueProductImages = Array.from(
    new Set(rawProductImages.map((img) => toAbsoluteSiteUrl(img)))
  );
  const schemaImages = uniqueProductImages.length > 0 ? uniqueProductImages : [OG_IMAGE_URL];

  const priceValue =
    toNumericRupeePrice(activeLaunchSale?.discountedPrice ?? product.price ?? product.salePrice) || 0;
  const inStock = computeInventorySummary(product).inStock;
  const categoryPath = product.subCategory ? `${initialCat} > ${product.subCategory}` : initialCat;
  const collectionUrl = initialCat === 'VEYN-OBJECTS' ? `${SITE_URL}/veyn-objects` : `${SITE_URL}/`;
  const schemaDescription = buildProductSeoText(product, initialCat === 'VEYN-OBJECTS');
  const activeColorNames =
    product.hasColorVariants && Array.isArray(product.colorVariants)
      ? product.colorVariants
          .filter((c) => c && c.isActive !== false && String(c.name || '').trim())
          .map((c) => String(c.name).trim())
      : [];
  const availableSizeList = Array.isArray(product.availableSizes)
    ? product.availableSizes.filter(Boolean).map(String)
    : [];
  const saleEndDate =
    activeLaunchSale?.endDateTime && !isNaN(new Date(activeLaunchSale.endDateTime).getTime())
      ? new Date(activeLaunchSale.endDateTime).toISOString().split('T')[0]
      : null;

  const productJsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Product',
        '@id': `${canonicalUrl}#product`,
        name: product.title,
        url: canonicalUrl,
        image: schemaImages,
        description: schemaDescription,
        sku: product.sku || String(product._id || ''),
        category: categoryPath,
        ...(activeColorNames.length > 0
          ? { color: activeColorNames.length === 1 ? activeColorNames[0] : activeColorNames.join(', ') }
          : {}),
        ...(availableSizeList.length > 0
          ? { size: availableSizeList.length === 1 ? availableSizeList[0] : availableSizeList.join(', ') }
          : {}),
        brand: {
          '@type': 'Brand',
          name: 'VEYNCORE',
        },
        offers: {
          '@type': 'Offer',
          url: canonicalUrl,
          priceCurrency: 'INR',
          price: priceValue,
          ...(saleEndDate ? { priceValidUntil: saleEndDate } : {}),
          itemCondition: 'https://schema.org/NewCondition',
          availability: inStock
            ? 'https://schema.org/InStock'
            : 'https://schema.org/OutOfStock',
          seller: {
            '@id': ORGANIZATION_ID,
          },
        },
      },
      buildBreadcrumbSchema([
        { name: 'Home', url: `${SITE_URL}/` },
        { name: initialCat, url: collectionUrl },
        { name: product.title, url: canonicalUrl },
      ]),
    ],
  };

  return (
    <main className="product-page-wrapper">
      {/* Schema.org Product Structured Data */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(productJsonLd).replace(/</g, '\\u003c'),
        }}
      />

      {/* 1. Header with AnnouncementBar, Navbar, MainCategories & SubCategories */}
      <StoreHeader initialCategory={initialCat} />

      {/* 2. Product Details Component */}
      <ProductDetail product={sanitizedProduct} activeLaunchSale={activeLaunchSale} />

      {/* 3. Modern VEYNCORE Footer */}
      <Footer />
    </main>
  );
}
