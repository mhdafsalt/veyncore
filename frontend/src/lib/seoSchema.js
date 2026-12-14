/**
 * Shared Server-Safe Schema.org & Canonical SEO Constants for VEYNCORE
 */

export const SITE_URL = 'https://www.veyncore.in';
export const BRAND_NAME = 'VEYNCORE';
export const BRAND_ALTERNATE_NAME = 'Veyncore';
export const BRAND_TAGLINE = 'IDENTITY RUNS DEEP.';
export const BRAND_DESCRIPTION =
  'VEYNCORE is a curated fashion and lifestyle brand offering distinctive contemporary styles, carefully selected fashion pieces and accessories. IDENTITY RUNS DEEP.';
export const OG_IMAGE_URL = `${SITE_URL}/images/og-veyncore.png`;

export const ORGANIZATION_ID = `${SITE_URL}/#organization`;
export const WEBSITE_ID = `${SITE_URL}/#website`;

export function toAbsoluteSiteUrl(rawUrl = '') {
  const str = String(rawUrl || '').trim();
  if (!str) return OG_IMAGE_URL;
  if (str.startsWith('https://veyncore.in/')) {
    return str.replace('https://veyncore.in/', `${SITE_URL}/`);
  }
  if (str.startsWith('http://') || str.startsWith('https://')) {
    return str;
  }
  return `${SITE_URL}${str.startsWith('/') ? '' : '/'}${str}`;
}

export function isRasterOrVectorImageUrl(url = '') {
  const lower = String(url || '').toLowerCase().split('?')[0];
  return !(/\.(mp4|mov|webm|m4v)$/i.test(lower));
}

export function buildBreadcrumbSchema(items = []) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

export function buildCollectionPageSchema({ name, url, description, breadcrumbItems = [] }) {
  const graph = [
    {
      '@type': 'CollectionPage',
      '@id': `${url}#collection`,
      url,
      name,
      description,
      inLanguage: 'en-IN',
      isPartOf: { '@id': WEBSITE_ID },
      about: { '@id': ORGANIZATION_ID },
    },
  ];
  if (breadcrumbItems.length > 0) {
    graph.push(buildBreadcrumbSchema(breadcrumbItems));
  }
  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}
