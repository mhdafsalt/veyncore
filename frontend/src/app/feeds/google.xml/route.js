import { NextResponse } from 'next/server';
import { API_BASE_URL } from '@/lib/constants';
import { SITE_URL, BRAND_NAME } from '@/lib/seoSchema';
import { isRetiredDemoHandle } from '@/lib/retiredDemoHandles';
import {
  computeInventorySummary,
  getColorVariantMedia,
  hasActiveColorVariants,
} from '@/lib/inventoryUtils';

export const dynamic = 'force-dynamic';

const FETCH_TIMEOUT_MS = 5000;
const PAGE_LIMIT = 500;
const MAX_CATALOG_PAGES = 10;

const GOOGLE_TAXONOMY_BY_SUBCATEGORY = {
  TOPS: 'Apparel & Accessories > Clothing > Shirts & Tops',
  BAGGY: 'Apparel & Accessories > Clothing > Pants',
  WIDE: 'Apparel & Accessories > Clothing > Pants',
  STRAIGHT: 'Apparel & Accessories > Clothing > Pants',
  BOOTCUT: 'Apparel & Accessories > Clothing > Pants',
  SHADES: 'Apparel & Accessories > Clothing Accessories > Sunglasses',
};

const EXCLUDED_FEED_SUBCATEGORIES = new Set(['WATCHES']);

function isExcludedFeedCategory(product) {
  for (const field of [product?.subCategory, product?.fit, product?.swipeCategory]) {
    const normalized = String(field || '').trim().toUpperCase();
    if (EXCLUDED_FEED_SUBCATEGORIES.has(normalized)) return true;
  }
  return false;
}

/**
 * Strip XML 1.0 illegal control characters and escape reserved XML entities.
 */
function escapeXml(value = '') {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlTag(name, value) {
  if (value === undefined || value === null) return '';
  const str = String(value).trim();
  if (!str) return '';
  return `      <${name}>${escapeXml(str)}</${name}>`;
}

function toSafeHttpsImageUrl(rawUrl = '') {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  const cleanPath = trimmed.split(/[?#]/)[0].toLowerCase();
  if (/\.(mp4|mov|webm|m4v|svg)$/i.test(cleanPath)) return '';

  if (trimmed.startsWith('https://veyncore.in/')) {
    return trimmed.replace('https://veyncore.in/', `${SITE_URL}/`);
  }
  if (trimmed.startsWith('https://')) {
    return trimmed;
  }
  if (trimmed.startsWith('/')) {
    return `${SITE_URL}${trimmed}`;
  }
  return '';
}

function collectValidImages(rawUrls = []) {
  const seen = new Set();
  const result = [];
  for (const raw of rawUrls) {
    const valid = toSafeHttpsImageUrl(raw);
    if (!valid || seen.has(valid)) continue;
    seen.add(valid);
    result.push(valid);
  }
  return result;
}

const PRESERVED_UPPER_TOKENS = new Set([
  'VEYNCORE',
  'VEYN-SELECTS',
  'VEYN-OBJECTS',
  'MBA',
  'MB',
  'C-TR',
  'TF',
  'BL',
  'Y2K',
  'UV400',
  'GSM',
]);

const BOILERPLATE_LINE_PATTERNS = [
  /^handpicked\s+by\s+veyncore\b/i,
  /^sourced\s+from\s+trusted\s+(?:partners|suppliers)\b/i,
  /^quality\s+checked\s+before\s+dispatch\b/i,
  /^limited\s+stock\s+availability\b/i,
  /^easy\s+7[- ]day\s+(?:exchanges?|returns?(?:\s+and\s+exchanges?)?)\b/i,
  /^export\s+surplus\s+selection\b/i,
  /^not\s+manufactured\s+by\s+veyncore\b/i,
  /^carefully\s+selected\s+from\s+trusted\s+suppliers\b/i,
  /^premium\s+quality\s+standards\b/i,
  /^designed\s+for\s+everyday\s+comfort\s+and\s+style\b/i,
  /^slight\s+colou?r\s+variations\s+may\s+occur\b/i,
  /^slight\s+measurement\s+variations\s+may\s+occur\b/i,
  /^please\s+note\s*:?\s*$/i,
  /^(?:please\s+note\s*:\s*)?actual\s+product\s+colou?rs\b/i,
];

function formatTitleWordSegment(seg) {
  if (!seg) return '';
  const upper = seg.toUpperCase();
  if (PRESERVED_UPPER_TOKENS.has(upper)) return upper;
  if (/^\d+$/.test(seg)) return seg;
  return seg.charAt(0).toUpperCase() + seg.slice(1).toLowerCase();
}

function formatGmcTitle(rawTitle = '') {
  const clean = String(rawTitle || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean !== clean.toUpperCase()) return clean;

  return clean
    .split(' ')
    .map((word) => {
      const upperWord = word.toUpperCase();
      if (PRESERVED_UPPER_TOKENS.has(upperWord)) return upperWord;
      if (word.includes('-')) {
        return word.split('-').map(formatTitleWordSegment).join('-');
      }
      return formatTitleWordSegment(word);
    })
    .join(' ');
}

function toSentenceCaseIfAllCaps(text = '') {
  const clean = String(text || '').trim();
  if (!clean) return '';
  const letters = clean.replace(/[^A-Za-z]/g, '');
  if (!letters || letters !== letters.toUpperCase()) return clean;

  const lower = clean.toLowerCase();
  const sentenceCased = lower.replace(/(^|[.!?]\s+)([a-z])/g, (_, prefix, ch) => `${prefix}${ch.toUpperCase()}`);
  return sentenceCased.replace(/\b[A-Za-z0-9-]+\b/g, (token) => {
    const upper = token.toUpperCase();
    return PRESERVED_UPPER_TOKENS.has(upper) ? upper : token;
  });
}

function isBoilerplateOrHeadingLine(line) {
  const stripped = String(line || '').trim();
  if (!stripped) return true;
  if (/^(?:details|fit\s*&\s*styling|please\s+note)\s*:?$/i.test(stripped)) return true;
  return BOILERPLATE_LINE_PATTERNS.some((rx) => rx.test(stripped));
}

function formatGmcPrice(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) return null;
  return `${num.toFixed(2)} INR`;
}

function buildProductDescription(product, isObject, formattedTitle) {
  const raw = String(product?.description || '')
    .replace(/[\u2060\u200B]+/g, '')
    .trim();

  if (raw) {
    const factualLines = raw
      .split(/\r?\n+/)
      .map((line) =>
        line
          .replace(/^[•*\-\s]+/, '')
          .replace(/\s*(?:please\s+note\s*:\s*)?actual\s+product\s+colou?rs[^.]*\.?/gi, '')
          .replace(/^please\s+note\s*:\s*/i, '')
          .trim()
      )
      .filter((line) => !isBoilerplateOrHeadingLine(line))
      .map((line) => toSentenceCaseIfAllCaps(line));

    if (factualLines.length > 0) {
      const joined = factualLines
        .map((line) => (/[.!?]$/.test(line) ? line : `${line}.`))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (joined) return joined.slice(0, 5000);
    }
  }

  const detailsList = Array.isArray(product?.details)
    ? product.details
        .map((d) => String(d || '').replace(/^[•*\-\s]+/, '').trim())
        .filter((d) => !isBoilerplateOrHeadingLine(d))
        .map((d) => toSentenceCaseIfAllCaps(d))
    : [];
  if (detailsList.length > 0) {
    return detailsList
      .map((d) => (/[.!?]$/.test(d) ? d : `${d}.`))
      .join(' ')
      .slice(0, 5000);
  }

  // Matches factual PDP fields when DB description is empty or disclaimer-only (zero fabricated specs)
  const collectionName = isObject ? 'VEYN-OBJECTS' : 'VEYN-SELECTS';
  const rawSub = String(
    product?.subCategory || (isObject ? 'Lifestyle Accessory' : product?.fit || 'Contemporary Fashion')
  ).trim();
  const subLabel = rawSub === rawSub.toUpperCase() ? formatGmcTitle(rawSub) : rawSub;
  const sizes = Array.isArray(product?.availableSizes) ? product.availableSizes.filter(Boolean) : [];
  const sizeSuffix =
    sizes.length > 0 && !(sizes.length === 1 && sizes[0] === 'ONE SIZE')
      ? ` Available sizes: ${sizes.join(', ')}.`
      : '';

  return `${formattedTitle} (${subLabel}) from ${BRAND_NAME} ${collectionName}.${sizeSuffix}`;
}

function isEligibleProduct(product, nowMs) {
  if (!product || typeof product !== 'object') return false;
  if (product.isDeleted === true || product.isActive === false) return false;
  if (isExcludedFeedCategory(product)) return false;

  const status = product.publishStatus || 'published';
  if (status === 'draft') return false;
  if (status === 'scheduled') {
    const scheduledMs = product.scheduledPublishAt ? new Date(product.scheduledPublishAt).getTime() : NaN;
    if (!Number.isFinite(scheduledMs) || scheduledMs > nowMs) return false;
  }

  const handle = String(product.handle || '').trim();
  const title = String(product.title || '').trim();
  if (!handle || !title) return false;
  if (isRetiredDemoHandle(handle.toLowerCase())) return false;

  const basePrice = Number(product.price);
  if (!Number.isFinite(basePrice) || basePrice <= 0) return false;

  return true;
}

function resolvePricingTags(product, activeSale, nowMs) {
  const basePrice = Number(product.price);
  if (activeSale) {
    const orig = Number(activeSale.originalPrice ?? basePrice);
    const disc = Number(activeSale.price ?? activeSale.discountedPrice);
    const startMs = activeSale.startDateTime ? new Date(activeSale.startDateTime).getTime() : NaN;
    const endMs = activeSale.endDateTime ? new Date(activeSale.endDateTime).getTime() : NaN;
    if (
      Number.isFinite(orig) &&
      orig > 0 &&
      Number.isFinite(disc) &&
      disc > 0 &&
      disc < orig &&
      (!Number.isFinite(startMs) || startMs <= nowMs) &&
      (!Number.isFinite(endMs) || endMs > nowMs)
    ) {
      const effectiveDate =
        Number.isFinite(startMs) && Number.isFinite(endMs)
          ? `${new Date(startMs).toISOString()}/${new Date(endMs).toISOString()}`
          : null;
      return {
        price: formatGmcPrice(orig),
        salePrice: formatGmcPrice(disc),
        salePriceEffectiveDate: effectiveDate,
      };
    }
  }

  return {
    price: formatGmcPrice(basePrice),
    salePrice: null,
    salePriceEffectiveDate: null,
  };
}

function sanitizeFeedId(raw, fallbackMax = 50) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/(^-|-$)+/g, '');
  return cleaned.slice(0, fallbackMax);
}

function buildFeedItemsForProduct(product, activeSale, nowMs, stats) {
  if (!isEligibleProduct(product, nowMs)) {
    stats.excluded.push({ handle: product?.handle || String(product?._id || 'unknown'), reason: 'ineligible_status_or_price' });
    return [];
  }

  const handle = String(product.handle).trim();
  const title = formatGmcTitle(product.title);
  const link = `${SITE_URL}/products/${encodeURIComponent(handle)}`;
  const isObject = Boolean(product.isObject || product.category === 'VEYN-OBJECTS');
  const collectionName = isObject ? 'VEYN-OBJECTS' : 'VEYN-SELECTS';
  const subCatUpper = String(product.subCategory || '').trim().toUpperCase();
  const gender = isObject || subCatUpper === 'SHADES' ? 'unisex' : 'male';
  const ageGroup = 'adult';
  const productType = product.subCategory ? `${collectionName} > ${String(product.subCategory).trim()}` : collectionName;
  const googleCategory = GOOGLE_TAXONOMY_BY_SUBCATEGORY[subCatUpper] || '';
  const description = buildProductDescription(product, isObject, title);
  if (!description) {
    stats.excluded.push({ handle, reason: 'missing_description' });
    return [];
  }

  const defaultImages = collectValidImages([
    ...(Array.isArray(product.images) ? product.images : []),
    product.thumbnail,
  ]);
  if (defaultImages.length === 0) {
    stats.excluded.push({ handle, reason: 'missing_https_image' });
    return [];
  }

  const pricing = resolvePricingTags(product, activeSale, nowMs);
  if (!pricing.price) {
    stats.excluded.push({ handle, reason: 'invalid_price' });
    return [];
  }

  const summary = computeInventorySummary(product);
  const groupId = sanitizeFeedId(handle, 50);

  // Build normalized variant entries using verified repository inventory rules
  const rawEntries = [];

  if (hasActiveColorVariants(product) && Array.isArray(summary.colorVariants) && summary.colorVariants.length > 0) {
    const activeVariants = summary.variants.filter((v) => v.isActive !== false);
    const colorMediaMap = new Map();
    for (const c of product.colorVariants || []) {
      if (!c) continue;
      const cid = String(c.colorId || '');
      const imgs = collectValidImages(getColorVariantMedia(c).map((m) => m.url));
      if (imgs.length > 0) colorMediaMap.set(cid, imgs);
    }

    for (const v of activeVariants) {
      const imgs = colorMediaMap.get(v.colorId) || defaultImages;
      const variantId = sanitizeFeedId(
        v.sku || `${handle}-${v.colorName}-${v.size}`.toLowerCase(),
        50
      );
      rawEntries.push({
        id: variantId,
        availability: v.availableStock > 0 ? 'in_stock' : 'out_of_stock',
        size: v.size || '',
        color: v.colorName || '',
        images: imgs,
      });
    }
  } else if (product.inventoryMode === 'size' && Array.isArray(summary.variants) && summary.variants.length > 0) {
    for (const v of summary.variants) {
      const sizeStr = String(v.size || '').trim();
      const variantId = sanitizeFeedId(
        v.sku || (summary.variants.length > 1 && sizeStr ? `${handle}-${sizeStr.toLowerCase()}` : handle),
        50
      );
      rawEntries.push({
        id: variantId,
        availability: v.availableStock > 0 ? 'in_stock' : 'out_of_stock',
        size: sizeStr,
        color: '',
        images: defaultImages,
      });
    }
  } else {
    const sizes = Array.isArray(product.availableSizes) ? product.availableSizes.filter(Boolean) : [];
    rawEntries.push({
      id: groupId,
      availability: summary.inStock ? 'in_stock' : 'out_of_stock',
      size: sizes.length === 1 ? String(sizes[0]).trim() : '',
      color: '',
      images: defaultImages,
    });
  }

  if (rawEntries.length === 0) {
    stats.excluded.push({ handle, reason: 'no_active_variants' });
    return [];
  }

  const useGroupId = rawEntries.length > 1;
  return rawEntries.map((entry) => ({
    id: entry.id,
    itemGroupId: useGroupId ? groupId : '',
    title,
    description,
    link,
    imageLink: entry.images[0],
    additionalImageLinks: entry.images.slice(1, 11),
    availability: entry.availability,
    price: pricing.price,
    salePrice: pricing.salePrice,
    salePriceEffectiveDate: pricing.salePriceEffectiveDate,
    condition: 'new',
    brand: BRAND_NAME,
    identifierExists: 'no',
    productType,
    googleProductCategory: googleCategory,
    gender,
    ageGroup,
    size: entry.size,
    color: entry.color,
  }));
}

function renderItemXml(item) {
  const lines = [
    '    <item>',
    xmlTag('g:id', item.id),
    item.itemGroupId ? xmlTag('g:item_group_id', item.itemGroupId) : '',
    xmlTag('g:title', item.title),
    xmlTag('g:description', item.description),
    xmlTag('g:link', item.link),
    xmlTag('g:image_link', item.imageLink),
    ...item.additionalImageLinks.map((img) => xmlTag('g:additional_image_link', img)),
    xmlTag('g:availability', item.availability),
    xmlTag('g:price', item.price),
    item.salePrice ? xmlTag('g:sale_price', item.salePrice) : '',
    item.salePriceEffectiveDate
      ? xmlTag('g:sale_price_effective_date', item.salePriceEffectiveDate)
      : '',
    xmlTag('g:condition', item.condition),
    xmlTag('g:brand', item.brand),
    xmlTag('g:identifier_exists', item.identifierExists),
    xmlTag('g:product_type', item.productType),
    item.googleProductCategory ? xmlTag('g:google_product_category', item.googleProductCategory) : '',
    xmlTag('g:gender', item.gender),
    xmlTag('g:age_group', item.ageGroup),
    item.size ? xmlTag('g:size', item.size) : '',
    item.color ? xmlTag('g:color', item.color) : '',
    '    </item>',
  ].filter(Boolean);

  return lines.join('\n');
}

async function fetchJsonWithTimeout(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return { ok: false, status: res.status, data: null };
    const json = await res.json();
    return { ok: true, status: res.status, data: json };
  } catch {
    return { ok: false, status: 503, data: null };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAllCatalogProducts() {
  const allProducts = [];
  for (let page = 1; page <= MAX_CATALOG_PAGES; page += 1) {
    const result = await fetchJsonWithTimeout(
      `${API_BASE_URL}/api/products?limit=${PAGE_LIMIT}&page=${page}`
    );
    if (!result.ok || !result.data?.success || !Array.isArray(result.data.data)) {
      if (page === 1) return { ok: false, products: [] };
      break;
    }
    const batch = result.data.data;
    allProducts.push(...batch);
    if (batch.length < PAGE_LIMIT) break;
  }
  return { ok: true, products: allProducts };
}

export async function GET() {
  const [catalogResult, launchSalesResult] = await Promise.all([
    fetchAllCatalogProducts(),
    fetchJsonWithTimeout(`${API_BASE_URL}/api/launch-sales/active`),
  ]);

  if (!catalogResult.ok) {
    return new NextResponse(
      '<?xml version="1.0" encoding="UTF-8"?>\n<error>Product catalog temporarily unavailable</error>\n',
      {
        status: 503,
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      }
    );
  }

  const nowMs = Date.now();
  const activeSalesByProductId = new Map();
  const activeSalesByHandle = new Map();
  if (launchSalesResult.ok && launchSalesResult.data?.success && Array.isArray(launchSalesResult.data.data)) {
    for (const sale of launchSalesResult.data.data) {
      if (sale?.productId) activeSalesByProductId.set(String(sale.productId), sale);
      if (sale?.handle) activeSalesByHandle.set(String(sale.handle).toLowerCase(), sale);
    }
  }

  const stats = { excluded: [] };
  const seenHandles = new Set();
  const seenItemIds = new Set();
  const itemsXml = [];

  for (const product of catalogResult.products) {
    const lowerHandle = String(product?.handle || '').trim().toLowerCase();
    if (!lowerHandle || seenHandles.has(lowerHandle)) {
      stats.excluded.push({ handle: lowerHandle || 'empty', reason: 'duplicate_or_empty_handle' });
      continue;
    }
    seenHandles.add(lowerHandle);

    const activeSale =
      activeSalesByProductId.get(String(product._id || '')) ||
      activeSalesByHandle.get(lowerHandle) ||
      null;

    const productItems = buildFeedItemsForProduct(product, activeSale, nowMs, stats);
    for (const item of productItems) {
      if (!item.id || seenItemIds.has(item.id)) continue;
      seenItemIds.add(item.id);
      itemsXml.push(renderItemXml(item));
    }
  }

  const xmlBody = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
    '  <channel>',
    xmlTag('title', `${BRAND_NAME} Product Feed`).replace(/^      /, '    '),
    xmlTag('link', SITE_URL).replace(/^      /, '    '),
    xmlTag(
      'description',
      'VEYNCORE curated fashion, contemporary apparel, and shades catalog.'
    ).replace(/^      /, '    '),
    ...itemsXml,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');

  return new NextResponse(xmlBody, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=1800',
      'X-Robots-Tag': 'noindex',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
