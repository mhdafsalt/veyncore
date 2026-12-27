'use client';

import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCart } from '@/context/CartContext';
import { API_BASE_URL } from '@/lib/constants';
import { trackWhatsAppClick } from '@/lib/trackWhatsApp';
import { parseNumericPrice, formatINR } from '@/lib/priceUtils';
import { generateDynamicMeasurements, isTopCategory } from '@/lib/sizeChartUtils';
import { DEFAULT_SELECT_STORY, DEFAULT_DETAILS } from '@/data/productsData';
import { OBJECTS_BRAND_STORY, OBJECTS_DETAILS } from '@/data/objectsData';
import { resolveProductShippingDisplay } from '@/lib/shippingPolicies';
import { optimizeImageUrl, isGifUrl, isMp4Url, getProductMediaType } from '@/lib/imageUtils';
import {
  setCachedProduct,
  getCachedProduct,
  preloadProductImage,
  getCachedPreviewImage,
} from '@/lib/productCache';
import { fetchProducts, getCachedProducts } from '@/lib/productsApi';
import { warmProductNavigation } from '@/lib/cardInteractionUtils';
import { filterAndRankRelatedProducts } from '@/lib/categoryFilterUtils';
import {
  prepareYmalForwardNavigation,
  notifyProductDetailCommitted,
} from '@/lib/ymalScrollNavigation';
import {
  computeInventorySummary,
  getFirstAvailableSize,
  getFirstAvailableColor,
  getColorVariants,
  resolveColorVariant,
  getProductDisplaySizes,
  getSizeInventoryStatus,
  buildCartLineId,
  buildCartItemFromVariantStatus,
  getColorVariantMedia,
  getColorVideoPosterUrl,
} from '@/lib/inventoryUtils';
import ProductBadgeContent from '@/components/Common/ProductBadgeContent';
import {
  isShadesProduct,
  getEnabledShadesAccessories,
  clampAccessoryQuantitiesMap,
  resolveSelectedAccessoriesFromQuantities,
} from '@/lib/shadesAccessories';
import { getEffectiveProductBadge, resolveCardDisplayBadge } from '@/lib/newTagUtils';
import {
  useActiveLaunchSales,
  buildLaunchSaleLookupMap,
  resolveProductLaunchSale,
  buildProductWithLaunchSale,
} from '@/lib/launchSaleUtils';
import '@/components/Common/LaunchSaleCardControls.css';
import EstimatedDeliveryTimeline from './EstimatedDeliveryTimeline';
import './ProductDetail.css';

const LEGACY_DEFAULT_DETAILS_SET = new Set([
  'handpicked by veyncore',
  'not manufactured by veyncore',
  'carefully selected from trusted suppliers',
  'premium quality standards',
  'quality checked before dispatch',
  'designed for everyday comfort and style',
  'easy 7-day returns and exchanges on eligible products',
]);

/**
 * Format price to ensure Rs. and amount stay joined by non-breaking space
 */
const formatPrice = (str) => (!str ? '' : str.replace(/Rs\.\s*/g, 'Rs.\u00A0'));

const DESCRIPTION_SECTION_HEADING_RE =
  /^(Details|Fit\s*&\s*Styling|Fit\s*&\s*Sizing|Specifications|Features|Material\s*&\s*Care|Fabric\s*&\s*Care|Care Instructions|Please Note)$/i;

/**
 * Parses editorial product descriptions into structured headings, bullet lists,
 * paragraphs, and notes (handles both newline-separated and inline * / • bullets).
 */
const parseStructuredDescription = (rawText) => {
  const input = String(rawText || '').trim();
  if (!input) return [];

  // Preserve intentional line breaks and split inline section headings / inline bullet markers (*, •)
  let normalized = input
    .replace(/\r\n?/g, '\n')
    .replace(
      /(?:^|\n|\s+)(Details|Fit\s*&\s*Styling|Fit\s*&\s*Sizing|Specifications|Features|Material\s*&\s*Care|Fabric\s*&\s*Care|Care Instructions|Please Note)\s*:?(?=\s+[•*]|\s+[A-Z]|\s*$|\n)/gi,
      '\n$1\n'
    );

  // Split inline bullet markers like " * Classic ... *240 GSM" or " • Lenses ... • Free size"
  const rawLines = normalized.split('\n');
  const lines = [];
  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    if (/[•*]/.test(trimmed)) {
      const splitInline = trimmed
        .replace(/\s*([•*])\s*(?=[A-Za-z0-9"'(\[])/g, '\n• ')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      lines.push(...splitInline);
    } else {
      lines.push(trimmed);
    }
  }

  const blocks = [];
  let pendingBullets = [];
  let inNoteSection = false;

  const flushBullets = () => {
    if (pendingBullets.length > 0) {
      blocks.push({ type: 'list', items: pendingBullets });
      pendingBullets = [];
    }
  };

  for (const line of lines) {
    const cleanHeading = line.replace(/:$/, '').trim();
    if (DESCRIPTION_SECTION_HEADING_RE.test(cleanHeading)) {
      flushBullets();
      inNoteSection = /^please note$/i.test(cleanHeading);
      blocks.push({ type: 'heading', text: cleanHeading });
      continue;
    }

    const bulletMatch = line.match(/^(?:[•*]|-\s+)\s*(.+)$/);
    if (bulletMatch) {
      inNoteSection = false;
      const itemText = bulletMatch[1].trim();
      if (itemText) pendingBullets.push(itemText);
      continue;
    }

    flushBullets();
    blocks.push({ type: inNoteSection ? 'note' : 'paragraph', text: line });
  }

  flushBullets();
  return blocks;
};

const StructuredDescription = ({ text }) => {
  const blocks = useMemo(() => parseStructuredDescription(text), [text]);
  if (blocks.length === 0) return null;

  return (
    <div className="product-description-structured">
      {blocks.map((block, idx) => {
        if (block.type === 'heading') {
          return (
            <h4 key={idx} className="product-description__heading">
              {block.text}
            </h4>
          );
        }
        if (block.type === 'list') {
          return (
            <ul key={idx} className="product-tabs__list product-description__list">
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx} className="product-tabs__list-item">
                  <span className="product-tabs__bullet" aria-hidden="true">&bull;</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === 'note') {
          return (
            <p key={idx} className="product-description__note">
              {block.text}
            </p>
          );
        }
        return (
          <p key={idx} className="product-tabs__description-text">
            {block.text}
          </p>
        );
      })}
    </div>
  );
};

const EMPTY_ARRAY = [];

const PDP_CRITICAL_LAYOUT_CSS = `
:where(.product-page){width:100%;min-height:100vh;background-color:#ffffff;color:#111111;padding-bottom:44px;}
:where(.product-page__container){max-width:1360px;margin:0 auto;padding:0 24px;box-sizing:border-box;}
:where(.product-layout){display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,0.85fr);gap:56px;align-items:start;padding-top:24px;}
:where(.product-layout__media,.product-layout__info){width:100%;min-width:0;}
:where(.product-gallery){position:sticky;top:calc(var(--navbar-height,56px) + var(--maincat-height,44px) + var(--subcat-height,41px) + 12px);display:flex;flex-direction:column;gap:16px;}
:where(.product-gallery__viewer){position:relative;width:100%;aspect-ratio:3/4;background-color:#f6f6f6;border-radius:4px;overflow:hidden;}
:where(.product-gallery__track){position:relative;width:100%;height:100%;}
:where(.product-gallery__slide){display:none;position:absolute;inset:0;width:100%;height:100%;}
:where(.product-gallery__slide--active){display:block;}
:where(.product-gallery__shimmer){position:absolute;inset:0;z-index:0;background:linear-gradient(90deg,#f6f6f6 25%,#ececec 50%,#f6f6f6 75%);background-size:200% 100%;pointer-events:none;}
:where(.product-gallery__badge){position:absolute;top:14px;left:14px;z-index:4;display:inline-flex;align-items:center;gap:6px;padding:5px 10px;background-color:#000000;color:#ffffff;font-size:10px;font-weight:700;line-height:1;border-radius:2px;}
:where(.product-gallery__counter){position:absolute;top:14px;right:14px;z-index:4;background-color:rgba(0,0,0,0.76);color:#ffffff;font-size:11px;font-weight:600;padding:4px 10px;border-radius:20px;}
:where(.product-gallery__mobile-share-btn){display:none;}
:where(.product-details){display:flex;flex-direction:column;}
:where(.product-details__vendor){font-size:13px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#111111;margin-bottom:8px;}
:where(.product-details__title){font-size:26px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#000000;line-height:1.25;margin:0 0 14px;}
:where(.product-details__pricing){display:flex;align-items:baseline;flex-wrap:nowrap;gap:12px;margin-bottom:20px;white-space:nowrap;}
:where(.product-details__sale-price){font-size:20px;font-weight:700;color:#000000;letter-spacing:0.02em;white-space:nowrap;}
:where(.product-details__compare-price){font-size:15px;color:#888888;text-decoration:line-through;white-space:nowrap;}
@media (max-width:991px){:where(.product-page__container){padding:0 20px;}:where(.product-layout){grid-template-columns:1fr;gap:28px;padding-top:16px;}:where(.product-gallery){position:static;}}
@media (min-width:1200px){:where(.product-details__title){font-size:30px;}}
@media (max-width:768px){:where(.product-page){padding-bottom:8px;}:where(.product-page__container){padding:0 8px;}:where(.product-layout){gap:22px;padding-top:8px;}:where(.product-layout__media){padding:0 8px;box-sizing:border-box;}:where(.product-layout__info){padding:0 6px;}:where(.product-gallery__track){display:flex;flex-direction:row;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain;scrollbar-width:none;touch-action:pan-x pan-y pinch-zoom;}:where(.product-gallery__slide){position:relative;flex:0 0 100%;width:100%;min-width:100%;height:100%;display:block;scroll-snap-align:start;scroll-snap-stop:always;overflow:hidden;}:where(.product-gallery__thumbnails,.product-gallery__arrow,.product-gallery__zoom-btn){display:none;}:where(.product-gallery__mobile-share-btn){display:flex;position:absolute;top:14px;right:14px;z-index:5;width:38px;height:38px;align-items:center;justify-content:center;background:transparent;border:none;}:where(.product-gallery__counter){top:auto;right:auto;bottom:14px;left:14px;background-color:rgba(255,255,255,0.72);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);color:#111111;font-size:13px;padding:5px 12px;border-radius:4px;}}
`;

const RELATED_PRODUCTS_LIMIT = 4;

const isRelatedCandidateAvailable = (cand) => {
  const inv = computeInventorySummary(cand);
  return Boolean(inv.inStock && inv.totalAvailableStock > 0);
};

const getRelatedEndpointUrl = (product) => {
  const lookup = product?.handle || product?._id || product?.id;
  if (!lookup) return '';
  return `${API_BASE_URL}/api/products/${encodeURIComponent(lookup)}/related?limit=${RELATED_PRODUCTS_LIMIT}`;
};

const getCachedRelatedState = (product) => {
  if (!product) return { exactHit: false, items: [] };
  const exactUrl = getRelatedEndpointUrl(product);
  const exactCached = exactUrl ? getCachedProducts(exactUrl) : null;
  if (Array.isArray(exactCached)) {
    return {
      exactHit: true,
      items: filterAndRankRelatedProducts(
        product,
        exactCached,
        RELATED_PRODUCTS_LIMIT,
        isRelatedCandidateAvailable
      ),
    };
  }

  const cat = product.category || (product.isObject ? 'VEYN-OBJECTS' : 'VEYN-SELECTS');
  const catalogCardUrl = `${API_BASE_URL}/api/products?category=${encodeURIComponent(cat)}&limit=100&view=cards`;
  const catalogFullUrl = `${API_BASE_URL}/api/products?category=${encodeURIComponent(cat)}&limit=100`;
  const catalogCached = getCachedProducts(catalogCardUrl) || getCachedProducts(catalogFullUrl);
  if (Array.isArray(catalogCached) && catalogCached.length > 0) {
    return {
      exactHit: false,
      items: filterAndRankRelatedProducts(
        product,
        catalogCached,
        RELATED_PRODUCTS_LIMIT,
        isRelatedCandidateAvailable
      ),
    };
  }
  return { exactHit: false, items: [] };
};

const lockPageScroll = () => {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }
  const scrollY = window.scrollY;
  const htmlEl = document.documentElement;
  const bodyEl = document.body;

  const prevHtmlOverflow = htmlEl.style.overflow;
  const prevHtmlOverscroll = htmlEl.style.overscrollBehavior;
  const prevBodyOverflow = bodyEl.style.overflow;
  const prevBodyPosition = bodyEl.style.position;
  const prevBodyTop = bodyEl.style.top;
  const prevBodyLeft = bodyEl.style.left;
  const prevBodyRight = bodyEl.style.right;
  const prevBodyWidth = bodyEl.style.width;
  const prevBodyOverscroll = bodyEl.style.overscrollBehavior;

  htmlEl.style.overflow = 'hidden';
  htmlEl.style.overscrollBehavior = 'none';
  bodyEl.style.overflow = 'hidden';
  bodyEl.style.position = 'fixed';
  bodyEl.style.top = `-${scrollY}px`;
  bodyEl.style.left = '0';
  bodyEl.style.right = '0';
  bodyEl.style.width = '100%';
  bodyEl.style.overscrollBehavior = 'none';

  return () => {
    htmlEl.style.overflow = prevHtmlOverflow;
    htmlEl.style.overscrollBehavior = prevHtmlOverscroll;
    bodyEl.style.overflow = prevBodyOverflow;
    bodyEl.style.position = prevBodyPosition;
    bodyEl.style.top = prevBodyTop;
    bodyEl.style.left = prevBodyLeft;
    bodyEl.style.right = prevBodyRight;
    bodyEl.style.width = prevBodyWidth;
    bodyEl.style.overscrollBehavior = prevBodyOverscroll;
    window.scrollTo({ top: scrollY, left: 0, behavior: 'instant' });
  };
};

/**
 * Isolated, memoized Product Gallery & Lightbox section.
 * Keeps slide navigation & zoom transitions scoped so unrelated product details never re-render,
 * preloads adjacent + lookahead images, and asynchronously pre-decodes images off the main thread.
 */
const ProductGallerySection = React.memo(function ProductGallerySection({
  productKey,
  productHandle,
  productTitle,
  productBadge,
  isAllSoldOut = false,
  productGif,
  productMediaType,
  productMedia,
  productImages,
  productThumbnail,
  onShare,
}) {
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [prevProductKey, setPrevProductKey] = useState(productKey);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);

  if (prevProductKey !== productKey) {
    setPrevProductKey(productKey);
    if (currentImageIndex !== 0) {
      setCurrentImageIndex(0);
    }
  }

  const touchStartXRef = useRef(null);
  const touchStartYRef = useRef(null);
  const inlineMultiTouchAtRef = useRef(0);
  const galleryViewerRef = useRef(null);
  const galleryTrackRef = useRef(null);
  const scrollRafRef = useRef(0);
  const lastTrackScrollAtRef = useRef(0);
  const activeIndexRef = useRef(0);
  const mainImgRef = useRef(null);
  const galleryVideoRef = useRef(null);
  const lightboxVideoRef = useRef(null);
  const lightboxModalRef = useRef(null);
  const lightboxContentRef = useRef(null);
  const lightboxImageRef = useRef(null);
  const zoomStateRef = useRef({ scale: 1, x: 0, y: 0 });
  const suppressLightboxClickRef = useRef(false);
  const lastTouchEndAtRef = useRef(0);
  const lastDesktopZoomInAtRef = useRef(0);
  const videoLoadingTimerRef = useRef(null);
  const decodedImagesRef = useRef(new Map());

  const [failedMediaUrls, setFailedMediaUrls] = useState([]);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [isGalleryVideoLoading, setIsGalleryVideoLoading] = useState(false);
  const [mainImageReady, setMainImageReady] = useState(false);
  const [dismissedPreviewKey, setDismissedPreviewKey] = useState('');

  const clearVideoLoading = useCallback(() => {
    if (videoLoadingTimerRef.current) {
      clearTimeout(videoLoadingTimerRef.current);
      videoLoadingTimerRef.current = null;
    }
    setIsGalleryVideoLoading(false);
  }, []);

  const scheduleVideoLoading = useCallback(() => {
    if (videoLoadingTimerRef.current) return;
    videoLoadingTimerRef.current = setTimeout(() => {
      videoLoadingTimerRef.current = null;
      setIsGalleryVideoLoading(true);
    }, 180);
  }, []);

  const configuredGifUrl =
    typeof productGif === 'string' ? productGif.trim() : '';
  const configuredMediaType = configuredGifUrl
    ? getProductMediaType(configuredGifUrl, productMediaType)
    : '';

  const configuredMediaItems = useMemo(() => {
    const items = [];
    const seen = new Set();
    if (configuredGifUrl) {
      seen.add(configuredGifUrl);
      items.push({ url: configuredGifUrl, mediaType: configuredMediaType });
    }
    if (Array.isArray(productMedia)) {
      for (const entry of productMedia) {
        const url = typeof entry === 'string' ? entry.trim() : String(entry?.url || '').trim();
        if (!url || seen.has(url)) continue;
        seen.add(url);
        const explicitType = typeof entry === 'object' && entry ? entry.mediaType : '';
        items.push({ url, mediaType: getProductMediaType(url, explicitType) });
      }
    }
    return items;
  }, [configuredGifUrl, configuredMediaType, productMedia]);

  const configuredMediaTypeByUrl = useMemo(() => {
    const map = new Map();
    for (const item of configuredMediaItems) {
      map.set(item.url, item.mediaType);
    }
    return map;
  }, [configuredMediaItems]);

  const configuredMediaSignature = useMemo(
    () => configuredMediaItems.map((m) => `${m.url}:${m.mediaType}`).join('|'),
    [configuredMediaItems]
  );

  const baseStaticImages = useMemo(() => {
    const cleaned = Array.isArray(productImages)
      ? productImages.filter((src) => typeof src === 'string' && src.trim().length > 0)
      : [];
    return cleaned.length > 0
      ? cleaned
      : typeof productThumbnail === 'string' && productThumbnail.trim().length > 0
      ? [productThumbnail.trim()]
      : ['/images/products/artic-blue-wide.jpg'];
  }, [productImages, productThumbnail]);

  const images = useMemo(() => {
    const extraMediaUrls = configuredMediaItems
      .map((item) => item.url)
      .filter((url) => !baseStaticImages.includes(url) && !failedMediaUrls.includes(url));
    return [...baseStaticImages, ...extraMediaUrls];
  }, [baseStaticImages, configuredMediaItems, failedMediaUrls]);

  const firstVisualStatic = baseStaticImages.find(
    (u) => !isMp4Url(u) && configuredMediaTypeByUrl.get(u) !== 'mp4'
  );
  const videoPosterUrl =
    firstVisualStatic ||
    (typeof productThumbnail === 'string' && productThumbnail.trim() && !isMp4Url(productThumbnail)
      ? productThumbnail.trim()
      : '') ||
    getColorVideoPosterUrl(baseStaticImages[0] || configuredGifUrl || '') ||
    '/images/products/artic-blue-wide.jpg';
  const safeImageIndex = currentImageIndex >= images.length ? 0 : currentImageIndex;
  const activeMediaUrl = images[safeImageIndex];
  const isActiveVideo = Boolean(
    activeMediaUrl &&
      (isMp4Url(activeMediaUrl) || configuredMediaTypeByUrl.get(activeMediaUrl) === 'mp4')
  );
  activeIndexRef.current = safeImageIndex;
  const isActiveGif = Boolean(
    !isActiveVideo &&
      activeMediaUrl &&
      (isGifUrl(activeMediaUrl) || configuredMediaTypeByUrl.get(activeMediaUrl) === 'gif')
  );

  const getStaticGalleryUrl = useCallback(
    (url, width) => {
      if (!url) return null;
      if (isMp4Url(url) || configuredMediaTypeByUrl.get(url) === 'mp4') return null;
      if (isGifUrl(url) || configuredMediaTypeByUrl.get(url) === 'gif' || url === configuredGifUrl) {
        return null;
      }
      return optimizeImageUrl(url, width);
    },
    [configuredGifUrl, configuredMediaTypeByUrl]
  );

  const preloadAndDecodeImage = useCallback((src, { highPriority = false } = {}) => {
    if (typeof window === 'undefined' || !src) return Promise.resolve(false);
    const cache = decodedImagesRef.current;
    const existing = cache.get(src);
    if (existing) {
      return existing.promise;
    }

    if (cache.size >= 40) {
      const oldestKey = cache.keys().next().value;
      cache.delete(oldestKey);
    }

    const img = new window.Image();
    img.decoding = 'async';
    if (highPriority && 'fetchPriority' in img) {
      try {
        img.fetchPriority = 'high';
      } catch (_) {}
    }

    const entry = { img, status: 'loading', promise: null };
    entry.promise = new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        entry.status = ok ? 'ready' : 'error';
        resolve(ok);
      };

      const runDecode = () => {
        if (typeof img.decode === 'function') {
          img
            .decode()
            .then(() => finish(true))
            .catch(() => finish(true));
        } else {
          finish(true);
        }
      };

      img.onload = runDecode;
      img.onerror = () => finish(false);
      img.src = src;

      if (img.complete && img.naturalWidth > 0) {
        runDecode();
      }
    });

    cache.set(src, entry);
    return entry.promise;
  }, []);

  const preloadGalleryIndex = useCallback(
    (idx, width = 1200, highPriority = true) => {
      const targetUrl = images[idx];
      const optimizedUrl = getStaticGalleryUrl(targetUrl, width);
      if (optimizedUrl) {
        preloadAndDecodeImage(optimizedUrl, { highPriority });
      }
    },
    [images, getStaticGalleryUrl, preloadAndDecodeImage]
  );

  // Reset gallery index & failed media state when product or active Product Media changes
  useEffect(() => {
    setFailedMediaUrls([]);
    setAutoplayBlocked(false);
    clearVideoLoading();
    if (galleryVideoRef.current && !galleryVideoRef.current.paused) {
      galleryVideoRef.current.pause();
    }
    if (lightboxVideoRef.current && !lightboxVideoRef.current.paused) {
      lightboxVideoRef.current.pause();
    }
  }, [productKey, configuredMediaSignature, clearVideoLoading]);

  useLayoutEffect(() => {
    setCurrentImageIndex(0);
    if (galleryTrackRef.current) {
      galleryTrackRef.current.scrollLeft = 0;
    }
  }, [productKey]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current && typeof window !== 'undefined') {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = 0;
      }
    };
  }, []);

  // Sync mobile scroll-snap position when slide index changes outside touch scroll (e.g., closing Lightbox)
  useEffect(() => {
    const trackEl = galleryTrackRef.current;
    if (!trackEl || trackEl.clientWidth <= 0) return;
    if (trackEl.scrollWidth <= trackEl.clientWidth + 2) return;
    if (Date.now() - lastTrackScrollAtRef.current < 260) return;

    const targetLeft = safeImageIndex * trackEl.clientWidth;
    if (Math.abs(trackEl.scrollLeft - targetLeft) > 4) {
      trackEl.scrollTo({
        left: targetLeft,
        behavior: isLightboxOpen ? 'auto' : 'smooth',
      });
    }
  }, [safeImageIndex, isLightboxOpen]);

  // Preload & async-decode adjacent gallery slides ONLY after primary image is ready
  // so slide preloads never steal Slow-4G bandwidth from the initial hero image.
  useEffect(() => {
    const total = images.length;
    if (total <= 1) return undefined;
    if (!isLightboxOpen && safeImageIndex === 0 && !mainImageReady) {
      return undefined;
    }

    const targetWidth = isLightboxOpen ? 1600 : 960;
    const prevIdx = safeImageIndex === 0 ? total - 1 : safeImageIndex - 1;
    const nextIdx = (safeImageIndex + 1) % total;

    const runPreload = () => {
      if (isLightboxOpen) {
        preloadGalleryIndex(safeImageIndex, 1600, true);
      }
      preloadGalleryIndex(nextIdx, targetWidth, isLightboxOpen || safeImageIndex > 0);
      if (prevIdx !== nextIdx) {
        preloadGalleryIndex(prevIdx, targetWidth, false);
      }
    };

    if (!isLightboxOpen && safeImageIndex === 0 && typeof window !== 'undefined') {
      if (typeof window.requestIdleCallback === 'function') {
        const idleId = window.requestIdleCallback(runPreload, { timeout: 900 });
        return () => window.cancelIdleCallback?.(idleId);
      }
      const timerId = setTimeout(runPreload, 250);
      return () => clearTimeout(timerId);
    }

    runPreload();
    return undefined;
  }, [safeImageIndex, images.length, isLightboxOpen, mainImageReady, preloadGalleryIndex]);

  // Autoplay active gallery MP4 & pause videos when switching slides, toggling lightbox, leaving tab, or scrolling out of view
  useEffect(() => {
    if (isActiveVideo && !isLightboxOpen && galleryVideoRef.current) {
      const vid = galleryVideoRef.current;
      vid.muted = true;
      const playPromise = vid.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.then(() => setAutoplayBlocked(false)).catch(() => setAutoplayBlocked(true));
      }
    } else if ((!isActiveVideo || isLightboxOpen) && galleryVideoRef.current) {
      clearVideoLoading();
      if (!galleryVideoRef.current.paused) {
        galleryVideoRef.current.pause();
      }
    }
    if (!isLightboxOpen || !isActiveVideo) {
      if (lightboxVideoRef.current && !lightboxVideoRef.current.paused) {
        lightboxVideoRef.current.pause();
      }
    }
  }, [safeImageIndex, isActiveVideo, isLightboxOpen, activeMediaUrl, clearVideoLoading]);

  useEffect(() => {
    const pauseAllVideos = () => {
      if (galleryVideoRef.current && !galleryVideoRef.current.paused) {
        galleryVideoRef.current.pause();
      }
      if (lightboxVideoRef.current && !lightboxVideoRef.current.paused) {
        lightboxVideoRef.current.pause();
      }
      clearVideoLoading();
    };

    const handleVisibilityChange = () => {
      if (document.hidden) pauseAllVideos();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    let observer = null;
    if (typeof IntersectionObserver !== 'undefined' && galleryViewerRef.current) {
      observer = new IntersectionObserver(
        (entries) => {
          const isVisible = entries.some((entry) => entry.isIntersecting);
          if (!isVisible && galleryVideoRef.current && !galleryVideoRef.current.paused) {
            galleryVideoRef.current.pause();
          } else if (
            isVisible &&
            isActiveVideo &&
            !isLightboxOpen &&
            galleryVideoRef.current &&
            galleryVideoRef.current.paused
          ) {
            galleryVideoRef.current.play()?.catch(() => {});
          }
        },
        { threshold: 0.15 }
      );
      observer.observe(galleryViewerRef.current);
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearVideoLoading();
      if (observer) observer.disconnect();
    };
  }, [clearVideoLoading, isActiveVideo, isLightboxOpen]);

  const clampZoomPan = useCallback((scale, x, y) => {
    const imgEl = lightboxImageRef.current;
    const contentEl = lightboxContentRef.current;
    if (!imgEl || !contentEl || scale <= 1) {
      return { scale: 1, x: 0, y: 0 };
    }
    const baseW = imgEl.offsetWidth || imgEl.clientWidth || 0;
    const baseH = imgEl.offsetHeight || imgEl.clientHeight || 0;
    const boxW = contentEl.clientWidth || 0;
    const boxH = contentEl.clientHeight || 0;
    const maxX = Math.max(0, (baseW * scale - boxW) / 2);
    const maxY = Math.max(0, (baseH * scale - boxH) / 2);
    return {
      scale,
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    };
  }, []);

  const applyZoomTransform = useCallback(
    (rawScale, rawX, rawY, animate = false) => {
      const clampedScale = Math.min(4, Math.max(1, rawScale));
      const normalizedScale = clampedScale <= 1.02 ? 1 : clampedScale;
      const next =
        normalizedScale === 1
          ? { scale: 1, x: 0, y: 0 }
          : clampZoomPan(normalizedScale, rawX, rawY);

      zoomStateRef.current = next;

      const imgEl = lightboxImageRef.current;
      const contentEl = lightboxContentRef.current;
      if (imgEl) {
        imgEl.style.transition = animate
          ? 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.16s ease'
          : 'opacity 0.16s ease';
        imgEl.style.transform =
          next.scale === 1
            ? 'translate3d(0px, 0px, 0) scale(1)'
            : `translate3d(${next.x.toFixed(2)}px, ${next.y.toFixed(2)}px, 0) scale(${next.scale.toFixed(4)})`;
        imgEl.setAttribute('data-zoom-scale', next.scale.toFixed(2));
      }
      if (contentEl) {
        contentEl.classList.toggle('lightbox-modal__content--zoomed', next.scale > 1.02);
        if (next.scale <= 1.02) {
          contentEl.classList.remove('lightbox-modal__content--dragging');
        }
      }
    },
    [clampZoomPan]
  );

  const zoomAtPoint = useCallback(
    (targetScale, clientX, clientY, animate = true) => {
      const contentEl = lightboxContentRef.current;
      const clampedTarget = Math.min(4, Math.max(1, targetScale));
      if (clampedTarget <= 1.02 || !contentEl) {
        applyZoomTransform(1, 0, 0, animate);
        return;
      }

      const rect = contentEl.getBoundingClientRect();
      const originX = rect.left + rect.width / 2;
      const originY = rect.top + rect.height / 2;
      const px = typeof clientX === 'number' ? clientX - originX : 0;
      const py = typeof clientY === 'number' ? clientY - originY : 0;

      const { scale: curScale, x: curX, y: curY } = zoomStateRef.current;
      const ix = (px - curX) / (curScale || 1);
      const iy = (py - curY) / (curScale || 1);

      const nextX = px - ix * clampedTarget;
      const nextY = py - iy * clampedTarget;
      applyZoomTransform(clampedTarget, nextX, nextY, animate);
    },
    [applyZoomTransform]
  );

  const resetLightboxZoom = useCallback(
    (animate = false) => {
      applyZoomTransform(1, 0, 0, animate);
    },
    [applyZoomTransform]
  );

  const closeLightbox = useCallback(() => {
    resetLightboxZoom(false);
    setIsLightboxOpen(false);
  }, [resetLightboxZoom]);

  const handlePrevImage = useCallback(() => {
    if (images.length <= 1) return;
    resetLightboxZoom(false);
    setCurrentImageIndex((prev) => {
      const normalized = prev >= images.length ? 0 : prev;
      return normalized === 0 ? images.length - 1 : normalized - 1;
    });
  }, [images.length, resetLightboxZoom]);

  const handleNextImage = useCallback(() => {
    if (images.length <= 1) return;
    resetLightboxZoom(false);
    setCurrentImageIndex((prev) => {
      const normalized = prev >= images.length ? 0 : prev;
      return normalized >= images.length - 1 ? 0 : normalized + 1;
    });
  }, [images.length, resetLightboxZoom]);

  // Ensure lightbox zoom always starts centered at 1x on open, close, slide switch, or product switch
  useLayoutEffect(() => {
    resetLightboxZoom(false);
  }, [isLightboxOpen, safeImageIndex, productKey, isActiveVideo, resetLightboxZoom]);

  // Keyboard navigation, lightbox zoom shortcuts & escape
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        closeLightbox();
        return;
      }

      const activeTag = document.activeElement?.tagName;
      const isFormField = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';

      if (isLightboxOpen && !isActiveVideo) {
        if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          zoomAtPoint(zoomStateRef.current.scale + 0.6, undefined, undefined, true);
          return;
        }
        if (e.key === '-' || e.key === '_') {
          e.preventDefault();
          zoomAtPoint(zoomStateRef.current.scale - 0.6, undefined, undefined, true);
          return;
        }
        if (e.key === '0') {
          e.preventDefault();
          resetLightboxZoom(true);
          return;
        }
      }

      if (isLightboxOpen || !isFormField) {
        if (images.length <= 1) return;
        if (e.key === 'ArrowLeft') {
          if (isLightboxOpen) e.preventDefault();
          handlePrevImage();
        } else if (e.key === 'ArrowRight') {
          if (isLightboxOpen) e.preventDefault();
          handleNextImage();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isLightboxOpen,
    isActiveVideo,
    images.length,
    handlePrevImage,
    handleNextImage,
    closeLightbox,
    zoomAtPoint,
    resetLightboxZoom,
  ]);

  // Lock background scroll while lightbox modal is open
  useEffect(() => {
    if (!isLightboxOpen) return undefined;
    return lockPageScroll();
  }, [isLightboxOpen]);

  // Cross-device Lightbox Zoom & Pan Controller (non-passive wheel, touch pinch/pan/double-tap, mouse drag)
  useEffect(() => {
    if (!isLightboxOpen) return undefined;
    const modalEl = lightboxModalRef.current;
    if (!modalEl) return undefined;

    let pinchStart = null;
    let panStart = null;
    let touchSwipeStart = null;
    let hadMultiTouch = false;
    let lastTapTime = 0;
    let lastTapX = 0;
    let lastTapY = 0;
    let mouseDrag = null;
    let swipeSlideLocked = false;

    const isControlTarget = (target) =>
      target instanceof Element && Boolean(target.closest('button, video'));

    const onWheel = (e) => {
      if (isActiveVideo || isControlTarget(e.target)) return;
      e.preventDefault();
      const rawDelta =
        e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * window.innerHeight : e.deltaY;
      if (!Number.isFinite(rawDelta) || rawDelta === 0) return;

      // Trackpad pinch gestures emit wheel events with ctrlKey=true and smaller delta values
      const sensitivity = e.ctrlKey ? 0.01 : 0.0022;
      const factor = Math.exp(-rawDelta * sensitivity);
      const nextScale = zoomStateRef.current.scale * factor;
      zoomAtPoint(nextScale, e.clientX, e.clientY, false);
    };

    const onTouchStart = (e) => {
      if (isControlTarget(e.target)) return;

      if (!isActiveVideo && e.touches.length >= 2) {
        e.preventDefault();
        hadMultiTouch = true;
        swipeSlideLocked = false;
        touchSwipeStart = null;
        panStart = null;
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY) || 1;
        const midX = (t1.clientX + t2.clientX) / 2;
        const midY = (t1.clientY + t2.clientY) / 2;
        pinchStart = {
          dist,
          midX,
          midY,
          scale: zoomStateRef.current.scale,
          x: zoomStateRef.current.x,
          y: zoomStateRef.current.y,
        };
        return;
      }

      if (e.touches.length === 1) {
        const t = e.touches[0];
        hadMultiTouch = false;
        swipeSlideLocked = false;
        pinchStart = null;

        if (!isActiveVideo && zoomStateRef.current.scale > 1.02) {
          panStart = {
            clientX: t.clientX,
            clientY: t.clientY,
            x: zoomStateRef.current.x,
            y: zoomStateRef.current.y,
            moved: false,
          };
          touchSwipeStart = null;
        } else {
          panStart = null;
          touchSwipeStart = {
            clientX: t.clientX,
            clientY: t.clientY,
            moved: false,
          };
        }
      }
    };

    const onTouchMove = (e) => {
      if (isControlTarget(e.target)) return;

      if (!isActiveVideo && e.touches.length >= 2 && pinchStart) {
        e.preventDefault();
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const curDist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY) || 1;
        const curMidX = (t1.clientX + t2.clientX) / 2;
        const curMidY = (t1.clientY + t2.clientY) / 2;

        const nextScale = Math.min(4, Math.max(1, pinchStart.scale * (curDist / pinchStart.dist)));
        const contentEl = lightboxContentRef.current;
        if (contentEl) {
          const rect = contentEl.getBoundingClientRect();
          const originX = rect.left + rect.width / 2;
          const originY = rect.top + rect.height / 2;
          const p0x = pinchStart.midX - originX;
          const p0y = pinchStart.midY - originY;
          const p1x = curMidX - originX;
          const p1y = curMidY - originY;
          const ix = (p0x - pinchStart.x) / (pinchStart.scale || 1);
          const iy = (p0y - pinchStart.y) / (pinchStart.scale || 1);
          applyZoomTransform(nextScale, p1x - ix * nextScale, p1y - iy * nextScale, false);
        }
        return;
      }

      if (!isActiveVideo && e.touches.length === 1 && panStart && zoomStateRef.current.scale > 1.02) {
        e.preventDefault();
        const t = e.touches[0];
        const dx = t.clientX - panStart.clientX;
        const dy = t.clientY - panStart.clientY;
        if (Math.hypot(dx, dy) > 4) panStart.moved = true;
        applyZoomTransform(zoomStateRef.current.scale, panStart.x + dx, panStart.y + dy, false);
        return;
      }

      if (e.touches.length === 1 && touchSwipeStart) {
        if (!isActiveVideo) {
          e.preventDefault();
        }
        const t = e.touches[0];
        const dx = t.clientX - touchSwipeStart.clientX;
        const dy = t.clientY - touchSwipeStart.clientY;
        if (Math.hypot(dx, dy) > 10) {
          touchSwipeStart.moved = true;
        }
      }
    };

    const onTouchEnd = (e) => {
      lastTouchEndAtRef.current = Date.now();
      if (isControlTarget(e.target)) return;

      // Transition smoothly from 2-finger pinch to 1-finger pan if user keeps 1 finger down while zoomed
      if (!isActiveVideo && pinchStart && e.touches.length === 1) {
        pinchStart = null;
        if (zoomStateRef.current.scale > 1.05) {
          const remaining = e.touches[0];
          panStart = {
            clientX: remaining.clientX,
            clientY: remaining.clientY,
            x: zoomStateRef.current.x,
            y: zoomStateRef.current.y,
            moved: true,
          };
        } else {
          resetLightboxZoom(true);
        }
        return;
      }

      if (e.touches.length > 0) return;

      if (hadMultiTouch || pinchStart) {
        pinchStart = null;
        panStart = null;
        touchSwipeStart = null;
        if (zoomStateRef.current.scale <= 1.05) {
          resetLightboxZoom(true);
        }
        suppressLightboxClickRef.current = true;
        setTimeout(() => {
          suppressLightboxClickRef.current = false;
        }, 350);
        return;
      }

      if (panStart) {
        const wasMoved = panStart.moved;
        panStart = null;
        if (wasMoved) {
          suppressLightboxClickRef.current = true;
          setTimeout(() => {
            suppressLightboxClickRef.current = false;
          }, 120);
          return;
        }
      }

      const touch = e.changedTouches && e.changedTouches[0];
      if (!touch) return;

      // Double-tap to zoom in/out on touch screens (images & GIFs)
      if (!isActiveVideo && (!touchSwipeStart || !touchSwipeStart.moved)) {
        const isImageArea =
          e.target === lightboxImageRef.current || e.target === lightboxContentRef.current;
        if (isImageArea) {
          const now = Date.now();
          const tapDist = Math.hypot(touch.clientX - lastTapX, touch.clientY - lastTapY);
          if (now - lastTapTime < 300 && tapDist < 38) {
            lastTapTime = 0;
            suppressLightboxClickRef.current = true;
            setTimeout(() => {
              suppressLightboxClickRef.current = false;
            }, 350);
            touchSwipeStart = null;
            if (zoomStateRef.current.scale > 1.05) {
              resetLightboxZoom(true);
            } else {
              zoomAtPoint(2.5, touch.clientX, touch.clientY, true);
            }
            return;
          }
          lastTapTime = now;
          lastTapX = touch.clientX;
          lastTapY = touch.clientY;
        }
      }

      // Single-finger horizontal slide swipe when not zoomed in
      if (
        touchSwipeStart &&
        !swipeSlideLocked &&
        zoomStateRef.current.scale <= 1.02 &&
        images.length > 1
      ) {
        const diffX = touchSwipeStart.clientX - touch.clientX;
        const diffY = touchSwipeStart.clientY - touch.clientY;
        if (Math.abs(diffX) > Math.abs(diffY) && Math.abs(diffX) > 45) {
          swipeSlideLocked = true;
          suppressLightboxClickRef.current = true;
          setTimeout(() => {
            suppressLightboxClickRef.current = false;
          }, 200);
          if (diffX > 0) {
            handleNextImage();
          } else {
            handlePrevImage();
          }
        }
      }
      touchSwipeStart = null;
    };

    const onTouchCancel = () => {
      pinchStart = null;
      panStart = null;
      touchSwipeStart = null;
      hadMultiTouch = false;
      if (zoomStateRef.current.scale <= 1.05) {
        resetLightboxZoom(false);
      }
    };

    const onWindowMouseMove = (e) => {
      if (!mouseDrag) return;
      const dx = e.clientX - mouseDrag.clientX;
      const dy = e.clientY - mouseDrag.clientY;
      if (!mouseDrag.moved && Math.hypot(dx, dy) > 4) {
        mouseDrag.moved = true;
        if (zoomStateRef.current.scale > 1.02) {
          lightboxContentRef.current?.classList.add('lightbox-modal__content--dragging');
        }
      }
      if (mouseDrag.moved && zoomStateRef.current.scale > 1.02) {
        e.preventDefault();
        applyZoomTransform(zoomStateRef.current.scale, mouseDrag.x + dx, mouseDrag.y + dy, false);
      }
    };

    const onWindowMouseUp = () => {
      if (!mouseDrag) return;
      const wasMoved = mouseDrag.moved;
      mouseDrag = null;
      lightboxContentRef.current?.classList.remove('lightbox-modal__content--dragging');
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
      if (wasMoved) {
        suppressLightboxClickRef.current = true;
        setTimeout(() => {
          suppressLightboxClickRef.current = false;
        }, 120);
      }
    };

    const onMouseDown = (e) => {
      if (e.button !== 0 || isActiveVideo || isControlTarget(e.target)) return;
      if (Date.now() - lastTouchEndAtRef.current < 500) return;
      if (zoomStateRef.current.scale <= 1.02) return;
      e.preventDefault();
      mouseDrag = {
        clientX: e.clientX,
        clientY: e.clientY,
        x: zoomStateRef.current.x,
        y: zoomStateRef.current.y,
        moved: false,
      };
      window.addEventListener('mousemove', onWindowMouseMove);
      window.addEventListener('mouseup', onWindowMouseUp);
    };

    const onResize = () => {
      if (zoomStateRef.current.scale > 1.02) {
        applyZoomTransform(
          zoomStateRef.current.scale,
          zoomStateRef.current.x,
          zoomStateRef.current.y,
          false
        );
      }
    };

    modalEl.addEventListener('wheel', onWheel, { passive: false });
    modalEl.addEventListener('touchstart', onTouchStart, { passive: false });
    modalEl.addEventListener('touchmove', onTouchMove, { passive: false });
    modalEl.addEventListener('touchend', onTouchEnd, { passive: true });
    modalEl.addEventListener('touchcancel', onTouchCancel, { passive: true });
    modalEl.addEventListener('mousedown', onMouseDown);
    window.addEventListener('resize', onResize);

    return () => {
      modalEl.removeEventListener('wheel', onWheel);
      modalEl.removeEventListener('touchstart', onTouchStart);
      modalEl.removeEventListener('touchmove', onTouchMove);
      modalEl.removeEventListener('touchend', onTouchEnd);
      modalEl.removeEventListener('touchcancel', onTouchCancel);
      modalEl.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
      window.removeEventListener('resize', onResize);
    };
  }, [
    isLightboxOpen,
    isActiveVideo,
    images.length,
    applyZoomTransform,
    zoomAtPoint,
    resetLightboxZoom,
    handlePrevImage,
    handleNextImage,
  ]);

  const isNativeMobileTrackActive = () => {
    const trackEl = galleryTrackRef.current;
    return Boolean(trackEl && trackEl.clientWidth > 0 && trackEl.scrollWidth > trackEl.clientWidth + 2);
  };

  const handleGalleryTrackScroll = useCallback(() => {
    const trackEl = galleryTrackRef.current;
    if (!trackEl || trackEl.clientWidth <= 0 || images.length <= 1) return;
    lastTrackScrollAtRef.current = Date.now();
    if (scrollRafRef.current || typeof window === 'undefined') return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = 0;
      const el = galleryTrackRef.current;
      if (!el || el.clientWidth <= 0) return;
      const maxIdx = Math.max(0, images.length - 1);
      const nextIdx = Math.max(0, Math.min(maxIdx, Math.round(el.scrollLeft / el.clientWidth)));
      if (nextIdx !== activeIndexRef.current) {
        activeIndexRef.current = nextIdx;
        setCurrentImageIndex(nextIdx);
      }
    });
  }, [images.length]);

  const handleTouchStart = (e) => {
    if (isNativeMobileTrackActive()) return;
    if (!e.touches || e.touches.length !== 1) {
      if (e.touches && e.touches.length >= 2) {
        inlineMultiTouchAtRef.current = Date.now();
      }
      touchStartXRef.current = null;
      touchStartYRef.current = null;
      return;
    }
    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchCancel = () => {
    touchStartXRef.current = null;
    touchStartYRef.current = null;
  };

  const handleTouchEnd = (e) => {
    if (isNativeMobileTrackActive()) {
      touchStartXRef.current = null;
      touchStartYRef.current = null;
      return;
    }
    if (touchStartXRef.current === null || !e.changedTouches || e.changedTouches.length === 0) return;
    if (images.length <= 1) {
      touchStartXRef.current = null;
      touchStartYRef.current = null;
      return;
    }
    const diffX = touchStartXRef.current - e.changedTouches[0].clientX;
    const diffY = touchStartYRef.current - e.changedTouches[0].clientY;

    if (Math.abs(diffX) > Math.abs(diffY) && Math.abs(diffX) > 40) {
      if (diffX > 0) {
        handleNextImage();
      } else {
        handlePrevImage();
      }
    }
    touchStartXRef.current = null;
    touchStartYRef.current = null;
  };

  const prefetchZoomTargets = useCallback(() => {
    if (images.length === 0) return;
    preloadGalleryIndex(safeImageIndex, 1600, true);
  }, [images.length, safeImageIndex, preloadGalleryIndex]);

  const mainImageSrc = isActiveGif ? activeMediaUrl : optimizeImageUrl(activeMediaUrl, 960);
  const mobileImageSrcSet = useMemo(() => {
    if (isActiveGif || isActiveVideo || !activeMediaUrl) return undefined;
    const w480 = optimizeImageUrl(activeMediaUrl, 480);
    const w960 = optimizeImageUrl(activeMediaUrl, 960);
    return w480 !== w960 ? `${w480} 480w, ${w960} 960w` : undefined;
  }, [isActiveGif, isActiveVideo, activeMediaUrl]);
  const mainImageSrcSet = useMemo(() => {
    if (isActiveGif || isActiveVideo || !activeMediaUrl) return undefined;
    const w480 = optimizeImageUrl(activeMediaUrl, 480);
    const w960 = optimizeImageUrl(activeMediaUrl, 960);
    const w1200 = optimizeImageUrl(activeMediaUrl, 1200);
    return w480 !== w960
      ? `${w480} 480w, ${w960} 960w, ${w1200} 1200w`
      : undefined;
  }, [isActiveGif, isActiveVideo, activeMediaUrl]);
  const lightboxImageSrc = isActiveGif ? activeMediaUrl : optimizeImageUrl(activeMediaUrl, 1600);

  const primaryMediaUrl = images[0] || activeMediaUrl;
  const primaryIsVideo = Boolean(
    primaryMediaUrl &&
      (isMp4Url(primaryMediaUrl) || configuredMediaTypeByUrl.get(primaryMediaUrl) === 'mp4')
  );
  const primaryIsGif = Boolean(
    !primaryIsVideo &&
      primaryMediaUrl &&
      (isGifUrl(primaryMediaUrl) || configuredMediaTypeByUrl.get(primaryMediaUrl) === 'gif')
  );
  const primaryImageSrc = primaryIsGif ? primaryMediaUrl : optimizeImageUrl(primaryMediaUrl, 960);

  const cachedPreviewSrc = useMemo(() => {
    if (primaryIsGif || primaryIsVideo || !primaryMediaUrl) return '';
    const hit = getCachedPreviewImage(productHandle, primaryMediaUrl);
    if (!hit || hit === primaryImageSrc) return '';
    return hit;
  }, [primaryIsGif, primaryIsVideo, primaryMediaUrl, productHandle, primaryImageSrc]);

  const activeImageKey = `${productKey}::0::${primaryImageSrc || primaryMediaUrl || ''}`;
  const [prevImageStateKey, setPrevImageStateKey] = useState(activeImageKey);
  if (prevImageStateKey !== activeImageKey) {
    setPrevImageStateKey(activeImageKey);
    if (mainImageReady) {
      setMainImageReady(false);
    }
  }

  useLayoutEffect(() => {
    if (primaryIsVideo) return;
    const imgEl = mainImgRef.current;
    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
      setMainImageReady(true);
      setDismissedPreviewKey(activeImageKey);
    } else if (primaryImageSrc && decodedImagesRef.current.get(primaryImageSrc)?.status === 'ready') {
      setMainImageReady(true);
      setDismissedPreviewKey(activeImageKey);
    }
  }, [activeImageKey, primaryIsVideo, primaryImageSrc]);

  useEffect(() => {
    if (!mainImageReady || dismissedPreviewKey === activeImageKey) return undefined;
    const timer = setTimeout(() => {
      setDismissedPreviewKey(activeImageKey);
    }, 220);
    return () => clearTimeout(timer);
  }, [mainImageReady, dismissedPreviewKey, activeImageKey]);

  const showPreviewUnderlay = Boolean(
    cachedPreviewSrc && dismissedPreviewKey !== activeImageKey
  );

  return (
    <>
      <div className="product-layout__media">
        <div className="product-gallery">
          {/* Main Viewer */}
          <div
            ref={galleryViewerRef}
            className="product-gallery__viewer"
            style={{
              position: 'relative',
              width: '100%',
              aspectRatio: '3 / 4',
              backgroundColor: '#f6f6f6',
              borderRadius: '4px',
              overflow: 'hidden',
            }}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchCancel}
          >
            {/* Product Badge */}
            {resolveCardDisplayBadge(productBadge, isAllSoldOut) && (
              <div
                className={`product-gallery__badge ${
                  isAllSoldOut ? 'product-gallery__badge--sold-out' : ''
                }`.trim()}
              >
                <ProductBadgeContent
                  badge={resolveCardDisplayBadge(productBadge, isAllSoldOut)}
                  newIconSize={12}
                  saleIconSize={14}
                  showStarForOther={true}
                  otherIconClassName="product-gallery__badge-icon"
                />
              </div>
            )}

            {/* Mobile Floating Share Button */}
            <button
              type="button"
              className="product-gallery__mobile-share-btn"
              onClick={onShare}
              aria-label="Share this product"
              title="Share"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="18" cy="5" r="3" />
                <circle cx="6" cy="12" r="3" />
                <circle cx="18" cy="19" r="3" />
                <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
              </svg>
            </button>

            {/* Counter Pill */}
            <div className={`product-gallery__counter ${isActiveVideo ? 'product-gallery__counter--video' : ''}`}>
              {safeImageIndex + 1}/{images.length}
            </div>

            {/* Main Image / Animated GIF / Autoplaying MP4 Video */}
            <div
              ref={galleryTrackRef}
              className={`product-gallery__track${images.length > 1 ? ' product-gallery__track--multi' : ''}`}
              onScroll={images.length > 1 ? handleGalleryTrackScroll : undefined}
            >
              {images.map((slideMediaUrl, idx) => {
                const isSlideActive = idx === safeImageIndex;
                const isSlideVideo = Boolean(
                  slideMediaUrl &&
                    (isMp4Url(slideMediaUrl) || configuredMediaTypeByUrl.get(slideMediaUrl) === 'mp4')
                );
                const isSlideGif = Boolean(
                  !isSlideVideo &&
                    slideMediaUrl &&
                    (isGifUrl(slideMediaUrl) || configuredMediaTypeByUrl.get(slideMediaUrl) === 'gif')
                );
                const slideMainSrc = isSlideGif
                  ? slideMediaUrl
                  : optimizeImageUrl(slideMediaUrl, 960);
                let slideMobileSrcSet;
                let slideMainSrcSet;
                if (!isSlideGif && !isSlideVideo && slideMediaUrl) {
                  const w480 = optimizeImageUrl(slideMediaUrl, 480);
                  const w960 = slideMainSrc;
                  const w1200 = optimizeImageUrl(slideMediaUrl, 1200);
                  if (w480 !== w960) {
                    slideMobileSrcSet = `${w480} 480w, ${w960} 960w`;
                    slideMainSrcSet = `${w480} 480w, ${w960} 960w, ${w1200} 1200w`;
                  }
                }
                const slideKey = `${productKey}::${idx}::${slideMainSrc || slideMediaUrl || ''}`;
                const isPrimaryHeroSlide = idx === 0;
                const isAdjacentToActive = Math.abs(idx - safeImageIndex) <= 1;

                return (
                  <div
                    key={slideKey}
                    className={`product-gallery__image-wrap product-gallery__slide${
                      isSlideActive ? ' product-gallery__slide--active' : ''
                    }${isSlideVideo ? ' product-gallery__image-wrap--video' : ''}`}
                    onMouseEnter={isSlideActive ? prefetchZoomTargets : undefined}
                    onClick={(e) => {
                      if (e.target && e.target.tagName === 'VIDEO') return;
                      if (Date.now() - inlineMultiTouchAtRef.current < 450) return;
                      if (Date.now() - lastTrackScrollAtRef.current < 240) return;
                      setIsLightboxOpen(true);
                    }}
                    title={
                      isSlideVideo
                        ? `${productTitle} video showcase — click to zoom`
                        : 'Click to zoom in'
                    }
                  >
                    {isSlideVideo ? (
                      isSlideActive ? (
                        <>
                          <video
                            key={slideMediaUrl}
                            ref={galleryVideoRef}
                            src={slideMediaUrl}
                            poster={getColorVideoPosterUrl(slideMediaUrl) || videoPosterUrl}
                            controls
                            autoPlay
                            loop
                            muted
                            playsInline
                            preload="metadata"
                            disablePictureInPicture
                            aria-label={`${productTitle} - MP4 Product Video`}
                            className="product-gallery__main-video"
                            style={{
                              position: 'absolute',
                              inset: 0,
                              display: 'block',
                              width: '100%',
                              height: '100%',
                              objectFit: 'cover',
                              objectPosition: 'center',
                            }}
                            onPlay={() => {
                              setAutoplayBlocked(false);
                              clearVideoLoading();
                            }}
                            onPlaying={clearVideoLoading}
                            onLoadedData={clearVideoLoading}
                            onCanPlay={clearVideoLoading}
                            onCanPlayThrough={clearVideoLoading}
                            onPause={clearVideoLoading}
                            onEnded={clearVideoLoading}
                            onLoadStart={() => {
                              if ((galleryVideoRef.current?.readyState || 0) < 2) {
                                scheduleVideoLoading();
                              }
                            }}
                            onWaiting={scheduleVideoLoading}
                            onError={() => {
                              clearVideoLoading();
                              setAutoplayBlocked(false);
                              if (configuredMediaTypeByUrl.has(slideMediaUrl)) {
                                setFailedMediaUrls((prev) =>
                                  prev.includes(slideMediaUrl) ? prev : [...prev, slideMediaUrl]
                                );
                              }
                            }}
                          />
                          {isGalleryVideoLoading && (
                            <div
                              className={`product-gallery__video-status ${
                                productBadge ? 'product-gallery__video-status--with-badge' : ''
                              }`}
                              aria-live="polite"
                            >
                              <span className="product-gallery__video-spinner" aria-hidden="true" />
                              <span>Loading...</span>
                            </div>
                          )}
                          {autoplayBlocked && (
                            <button
                              type="button"
                              className="product-gallery__video-play-btn"
                              aria-label="Play product video"
                              onClick={(e) => {
                                e.stopPropagation();
                                galleryVideoRef.current
                                  ?.play()
                                  ?.then(() => setAutoplayBlocked(false))
                                  .catch(() => {});
                              }}
                            >
                              <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                <polygon points="7 4 20 12 7 20 7 4" />
                              </svg>
                            </button>
                          )}
                        </>
                      ) : (
                        <img
                          src={getColorVideoPosterUrl(slideMediaUrl) || videoPosterUrl}
                          alt={`${productTitle} - Video Poster`}
                          className="product-gallery__main-image product-gallery__main-image--visible"
                          style={{
                            position: 'absolute',
                            inset: 0,
                            display: 'block',
                            width: '100%',
                            height: '100%',
                            maxWidth: '100%',
                            objectFit: 'cover',
                            objectPosition: 'center top',
                          }}
                          loading="lazy"
                          decoding="async"
                          width={800}
                          height={1067}
                        />
                      )
                    ) : (
                      <>
                        {isPrimaryHeroSlide && !mainImageReady && !showPreviewUnderlay && (
                          <div className="product-gallery__shimmer" aria-hidden="true" />
                        )}
                        {isPrimaryHeroSlide && showPreviewUnderlay && (
                          <img
                            src={cachedPreviewSrc}
                            alt=""
                            aria-hidden="true"
                            className="product-gallery__preview-image"
                            style={{
                              position: 'absolute',
                              inset: 0,
                              display: 'block',
                              width: '100%',
                              height: '100%',
                              maxWidth: '100%',
                              objectFit: 'cover',
                              objectPosition: 'center top',
                            }}
                            loading="eager"
                            decoding="sync"
                          />
                        )}
                        <picture style={{ display: 'contents' }}>
                          {slideMobileSrcSet && (
                            <source
                              media="(max-width: 767px)"
                              srcSet={slideMobileSrcSet}
                              sizes="(max-width: 767px) 96vw, 50vw"
                            />
                          )}
                          <img
                            ref={isPrimaryHeroSlide ? mainImgRef : undefined}
                            src={slideMainSrc}
                            srcSet={slideMainSrcSet}
                            sizes={slideMainSrcSet ? '(max-width: 767px) 96vw, 50vw' : undefined}
                            alt={`${productTitle} - ${isSlideGif ? 'Animated GIF' : `View ${idx + 1}`}`}
                            className={`product-gallery__main-image ${
                              isPrimaryHeroSlide && showPreviewUnderlay && !mainImageReady
                                ? 'product-gallery__main-image--pending-preview'
                                : 'product-gallery__main-image--visible'
                            }`}
                            style={{
                              position: 'absolute',
                              inset: 0,
                              display: 'block',
                              width: '100%',
                              height: '100%',
                              maxWidth: '100%',
                              objectFit: 'cover',
                              objectPosition: 'center top',
                            }}
                            loading={isPrimaryHeroSlide || isAdjacentToActive ? 'eager' : 'lazy'}
                            fetchPriority={isPrimaryHeroSlide ? 'high' : 'auto'}
                            decoding="async"
                            width={800}
                            height={1067}
                            onLoad={() => {
                              if (isPrimaryHeroSlide || isSlideActive) {
                                setMainImageReady(true);
                              }
                            }}
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              if (isSlideGif && configuredMediaTypeByUrl.has(slideMediaUrl)) {
                                setFailedMediaUrls((prev) =>
                                  prev.includes(slideMediaUrl) ? prev : [...prev, slideMediaUrl]
                                );
                              } else {
                                e.currentTarget.src = '/images/products/artic-blue-wide.jpg';
                              }
                              if (isPrimaryHeroSlide || isSlideActive) {
                                setMainImageReady(true);
                              }
                            }}
                          />
                        </picture>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Prev / Next Arrows */}
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  className="product-gallery__arrow product-gallery__arrow--prev"
                  onMouseEnter={() => {
                    const prevIdx = safeImageIndex === 0 ? images.length - 1 : safeImageIndex - 1;
                    preloadGalleryIndex(prevIdx, 960, true);
                  }}
                  onClick={handlePrevImage}
                  aria-label="Previous product image"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="15 18 9 12 15 6" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="product-gallery__arrow product-gallery__arrow--next"
                  onMouseEnter={() => {
                    const nextIdx = (safeImageIndex + 1) % images.length;
                    preloadGalleryIndex(nextIdx, 960, true);
                  }}
                  onClick={handleNextImage}
                  aria-label="Next product image"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </button>
              </>
            )}

            {/* Lightbox Trigger Button */}
            <button
              type="button"
              className="product-gallery__zoom-btn"
              onMouseEnter={prefetchZoomTargets}
              onClick={() => setIsLightboxOpen(true)}
              aria-label="Enlarge image"
              title="Zoom In"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
                <line x1="11" y1="8" x2="11" y2="14" />
                <line x1="8" y1="11" x2="14" y2="11" />
              </svg>
            </button>
          </div>

          {/* Thumbnails Strip */}
          {images.length > 1 && (
            <div className="product-gallery__thumbnails" role="tablist" aria-label="Product thumbnails">
              {images.map((imgUrl, idx) => {
                const isThumbVideo = Boolean(
                  imgUrl &&
                    (isMp4Url(imgUrl) || configuredMediaTypeByUrl.get(imgUrl) === 'mp4')
                );
                const isThumbGif = Boolean(
                  !isThumbVideo &&
                    imgUrl &&
                    (isGifUrl(imgUrl) || configuredMediaTypeByUrl.get(imgUrl) === 'gif')
                );
                const cloudinaryThumbPoster = isThumbVideo ? getColorVideoPosterUrl(imgUrl) : '';
                const thumbSrc = isThumbVideo
                  ? cloudinaryThumbPoster || ''
                  : isThumbGif
                  ? imgUrl
                  : optimizeImageUrl(imgUrl, 240);

                return (
                  <button
                    key={`${imgUrl}-${idx}`}
                    type="button"
                    role="tab"
                    aria-selected={idx === safeImageIndex}
                    className={`product-gallery__thumb ${
                      idx === safeImageIndex ? 'product-gallery__thumb--active' : ''
                    }`}
                    onMouseEnter={() => preloadGalleryIndex(idx, 1200, true)}
                    onFocus={() => preloadGalleryIndex(idx, 1200, true)}
                    onClick={() => setCurrentImageIndex(idx)}
                    aria-label={
                      isThumbVideo
                        ? `Select product video view ${idx + 1}`
                        : isThumbGif
                        ? `Select animated GIF view ${idx + 1}`
                        : `Select photo ${idx + 1}`
                    }
                  >
                    {isThumbVideo && !thumbSrc ? (
                      <video
                        src={imgUrl}
                        muted
                        playsInline
                        preload="metadata"
                        className="product-gallery__thumb-image"
                        style={{
                          display: 'block',
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover',
                          objectPosition: 'center top',
                        }}
                        aria-label={`${productTitle} Video Thumbnail`}
                      />
                    ) : (
                      <img
                        src={thumbSrc}
                        alt={
                          isThumbVideo
                            ? `${productTitle} Video Thumbnail`
                            : isThumbGif
                            ? `${productTitle} GIF Thumbnail`
                            : `Thumbnail ${idx + 1}`
                        }
                        className="product-gallery__thumb-image"
                        style={{
                          display: 'block',
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover',
                          objectPosition: 'center top',
                        }}
                        loading="lazy"
                        fetchPriority="low"
                        decoding="async"
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          if (isThumbGif && configuredMediaTypeByUrl.has(imgUrl)) {
                            setFailedMediaUrls((prev) =>
                              prev.includes(imgUrl) ? prev : [...prev, imgUrl]
                            );
                          } else {
                            e.currentTarget.src = '/images/products/artic-blue-wide.jpg';
                          }
                        }}
                      />
                    )}
                    {isThumbVideo && (
                      <span className="product-gallery__thumb-gif-badge" aria-hidden="true">
                        ▶ MP4
                      </span>
                    )}
                    {isThumbGif && (
                      <span className="product-gallery__thumb-gif-badge" aria-hidden="true">
                        GIF
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {isLightboxOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={lightboxModalRef}
            className={`lightbox-modal ${images.length <= 1 ? 'lightbox-modal--single' : ''} ${
              isActiveVideo ? 'lightbox-modal--video' : ''
            }`.trim()}
            role="dialog"
            aria-modal="true"
            aria-label={`${productTitle} full screen image gallery`}
          >
            <div
              className="lightbox-modal__backdrop"
              onClick={() => {
                if (suppressLightboxClickRef.current) return;
                closeLightbox();
              }}
            />

            <button
              type="button"
              className="lightbox-modal__close-btn"
              onClick={closeLightbox}
              aria-label="Close zoom modal"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>

            <div
              ref={lightboxContentRef}
              className="lightbox-modal__content"
              onClick={(e) => {
                if (suppressLightboxClickRef.current) return;
                if (e.target === e.currentTarget) {
                  closeLightbox();
                }
              }}
            >
              {isActiveVideo ? (
                <video
                  key={activeMediaUrl}
                  ref={lightboxVideoRef}
                  src={activeMediaUrl}
                  poster={videoPosterUrl}
                  controls
                  autoPlay
                  loop
                  muted
                  playsInline
                  preload="auto"
                  controlsList="nodownload"
                  aria-label={`${productTitle} - Fullscreen Video View ${safeImageIndex + 1} of ${images.length}`}
                  className="lightbox-modal__video"
                  onError={() => {
                    if (configuredMediaTypeByUrl.has(activeMediaUrl)) {
                      setFailedMediaUrls((prev) =>
                        prev.includes(activeMediaUrl) ? prev : [...prev, activeMediaUrl]
                      );
                    }
                  }}
                />
              ) : (
                <img
                  ref={lightboxImageRef}
                  src={lightboxImageSrc}
                  alt={`${productTitle} - ${isActiveGif ? 'Animated GIF' : `View ${safeImageIndex + 1}`} of ${images.length}`}
                  className="lightbox-modal__image"
                  data-zoom-scale="1.00"
                  decoding="async"
                  draggable={false}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (suppressLightboxClickRef.current) return;
                    if (Date.now() - lastTouchEndAtRef.current < 500) return;

                    if (zoomStateRef.current.scale <= 1.05) {
                      lastDesktopZoomInAtRef.current = Date.now();
                      zoomAtPoint(2.25, e.clientX, e.clientY, true);
                    } else if (Date.now() - lastDesktopZoomInAtRef.current > 280) {
                      resetLightboxZoom(true);
                    }
                  }}
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    if (isActiveGif && configuredMediaTypeByUrl.has(activeMediaUrl)) {
                      setFailedMediaUrls((prev) =>
                        prev.includes(activeMediaUrl) ? prev : [...prev, activeMediaUrl]
                      );
                    } else {
                      e.currentTarget.src = '/images/products/artic-blue-wide.jpg';
                    }
                  }}
                />
              )}
            </div>

            {images.length > 1 && (
              <>
                <button
                  type="button"
                  className="lightbox-modal__nav lightbox-modal__nav--prev"
                  onClick={handlePrevImage}
                  aria-label="Previous image"
                >
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="15 18 9 12 15 6" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="lightbox-modal__nav lightbox-modal__nav--next"
                  onClick={handleNextImage}
                  aria-label="Next image"
                >
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </button>
              </>
            )}

            <div className="lightbox-modal__counter" aria-live="polite">
              {safeImageIndex + 1} / {images.length}
            </div>
          </div>,
          document.body
        )}
    </>
  );
});

const LaunchSaleCountdown = React.memo(function LaunchSaleCountdown({ endDateTime, onExpired }) {
  const [countdownString, setCountdownString] = useState('');

  useEffect(() => {
    if (!endDateTime) {
      setCountdownString('');
      return undefined;
    }
    const endMs = new Date(endDateTime).getTime();
    const updateCountdown = () => {
      const remaining = Math.max(0, endMs - Date.now());
      if (remaining <= 0) {
        setCountdownString('');
        if (typeof onExpired === 'function') onExpired();
        return;
      }
      const totalSec = Math.floor(remaining / 1000);
      const d = Math.floor(totalSec / 86400);
      const h = Math.floor((totalSec % 86400) / 3600);
      const m = Math.floor((totalSec % 3600) / 60);
      const s = totalSec % 60;
      const pad = (n) => String(n).padStart(2, '0');
      setCountdownString(
        d > 0
          ? `${pad(d)}d : ${pad(h)}h : ${pad(m)}m : ${pad(s)}s`
          : `${pad(h)}h : ${pad(m)}m : ${pad(s)}s`
      );
    };
    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, [endDateTime, onExpired]);

  if (!countdownString) return null;
  return (
    <div className="product-details__sale-timer-banner">
      <span className="product-details__sale-timer-label">
        ⚡️ LAUNCH SALE ENDS IN:
      </span>
      <span className="product-details__sale-timer-countdown">
        {countdownString}
      </span>
    </div>
  );
});

/**
 * High-performance Product Details Page (PDP) Component
 * Humanized BEM classnames, responsive media gallery, size chart modal,
 * pincode estimator, collapsible accordions, social sharing, and related denims.
 */
export default function ProductDetail({ product: initialProduct, activeLaunchSale = null }) {
  const router = useRouter();
  const [product, setProduct] = useState(() => {
    const key = initialProduct?.handle || initialProduct?._id || initialProduct?.id;
    const cached = key ? getCachedProduct(key) : null;
    if (cached && (!initialProduct || cached.updatedAt === initialProduct.updatedAt)) {
      return { ...cached, ...initialProduct };
    }
    return initialProduct;
  });

  useEffect(() => {
    setProduct(initialProduct);
    const key = initialProduct?.handle || initialProduct?._id || initialProduct?.id;
    if (key && initialProduct) {
      setCachedProduct(key, initialProduct);
    }
  }, [initialProduct]);

  // Notify root YMAL scroll controller once the destination product has actually committed
  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    const committedHandle = product?.handle || initialProduct?.handle;
    if (!committedHandle) return;
    const isSynced =
      (!initialProduct?._id || product?._id === initialProduct._id) &&
      (!initialProduct?.handle || product?.handle === initialProduct.handle);
    if (!isSynced) return;
    notifyProductDetailCommitted(committedHandle);
  }, [product?._id, product?.handle, initialProduct?._id, initialProduct?.handle]);

  useEffect(() => {
    const lookupKey = initialProduct?.handle || initialProduct?._id || initialProduct?.id;
    if (!lookupKey) return undefined;

    // Seed client cache immediately from SSR initialProduct while keeping non-blocking
    // background SWR revalidation active so real-time stock/price/policy edits stay fresh.
    if (initialProduct?._id) {
      setCachedProduct(lookupKey, initialProduct);
    }

    let active = true;
    const controller = new AbortController();

    const runSwrRevalidate = () => {
      if (!active) return;
      fetch(`${API_BASE_URL}/api/products/${encodeURIComponent(lookupKey)}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((json) => {
          if (!active || !json?.success || !json?.data) return;
          const fresh = json.data;
          setCachedProduct(lookupKey, fresh);
          if (Object.prototype.hasOwnProperty.call(fresh, 'activeLaunchSale')) {
            setLiveSale(fresh.activeLaunchSale || null);
          }
          setProduct((prev) => {
            if (!prev) return fresh;
            const changed =
              prev.updatedAt !== fresh.updatedAt ||
              prev.price !== fresh.price ||
              prev.inStock !== fresh.inStock ||
              prev.stock !== fresh.stock ||
              prev.reservedStock !== fresh.reservedStock ||
              prev.availableStock !== fresh.availableStock ||
              prev.inventoryMode !== fresh.inventoryMode ||
              (prev.productGif || '') !== (fresh.productGif || '') ||
              (prev.productMediaType || '') !== (fresh.productMediaType || '') ||
              (prev.thumbnail || '') !== (fresh.thumbnail || '') ||
              (prev.images?.length || 0) !== (fresh.images?.length || 0) ||
              (prev.productMedia?.length || 0) !== (fresh.productMedia?.length || 0) ||
              (prev.sizeVariants?.length || 0) !== (fresh.sizeVariants?.length || 0);
            return changed ? fresh : prev;
          });
        })
        .catch(() => {});
    };

    let idleId = null;
    let timerId = null;
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(runSwrRevalidate, { timeout: 1100 });
    } else {
      timerId = setTimeout(runSwrRevalidate, 550);
    }

    return () => {
      active = false;
      if (idleId !== null && typeof window !== 'undefined') {
        window.cancelIdleCallback?.(idleId);
      }
      if (timerId !== null) clearTimeout(timerId);
      controller.abort();
    };
  }, [initialProduct?._id, initialProduct?.id, initialProduct?.handle]);

  const { addItem, whatsappNumber, openCheckout, cartItems } = useCart();
  const isObject = Boolean(product?.isObject || product?.category === 'VEYN-OBJECTS');

  // Launch Sale dynamic discount state
  const [liveSale, setLiveSale] = useState(activeLaunchSale || null);
  const handleSaleExpired = useCallback(() => setLiveSale(null), []);

  // Revalidate or client-fetch active sale only when server product did not embed activeLaunchSale status
  useEffect(() => {
    const hasEmbeddedSaleStatus =
      activeLaunchSale !== undefined && activeLaunchSale !== null
        ? true
        : Boolean(initialProduct && Object.prototype.hasOwnProperty.call(initialProduct, 'activeLaunchSale'));
    if (hasEmbeddedSaleStatus) {
      setLiveSale(activeLaunchSale || initialProduct?.activeLaunchSale || null);
      return undefined;
    }
    let isMounted = true;
    async function checkSale() {
      if (!product?._id && !product?.handle) return;
      try {
        const idOrHandle = product._id || product.handle;
        const res = await fetch(
          `${API_BASE_URL}/api/launch-sales/product/${encodeURIComponent(idOrHandle)}`
        );
        if (res.ok) {
          const json = await res.json();
          if (isMounted && json.success && json.hasActiveSale && json.data) {
            setLiveSale(json.data);
          } else if (isMounted) {
            setLiveSale(null);
          }
        }
      } catch (err) {}
    }
    checkSale();
    return () => {
      isMounted = false;
    };
  }, [product?._id, product?.handle, activeLaunchSale, initialProduct]);

  // Dynamic Effective Pricing
  const effectivePrice = liveSale
    ? liveSale.discountedPrice
    : parseNumericPrice(product?.price ?? product?.salePrice ?? 1299);

  const effectiveComparePrice = liveSale
    ? liveSale.originalPrice
    : parseNumericPrice(product?.comparePrice ?? product?.regularPrice ?? null);

  const effectiveDiscount = liveSale
    ? `${liveSale.discountPercentage}% OFF`
    : product?.discount;

  // State Management
  const [selectedColorId, setSelectedColorId] = useState(
    () => getFirstAvailableColor(initialProduct)?.colorId || ''
  );
  const [selectedSize, setSelectedSize] = useState(() => {
    const defaultCol = getFirstAvailableColor(initialProduct);
    return getFirstAvailableSize(initialProduct, defaultCol?.colorId || null) || '';
  });
  const [quantity, setQuantity] = useState(1);
  const [stockFeedback, setStockFeedback] = useState('');
  const [isSizeModalOpen, setIsSizeModalOpen] = useState(false);
  const [sizeUnit, setSizeUnit] = useState('inches'); // 'inches' | 'cm'
  const [addedAnimation, setAddedAnimation] = useState(false);
  const [accessoryQuantities, setAccessoryQuantities] = useState({});

  useEffect(() => {
    setAccessoryQuantities({});
  }, [product?._id, product?.handle]);

  const isShades = useMemo(() => isShadesProduct(product), [product]);
  const enabledShadesAccessories = useMemo(
    () => getEnabledShadesAccessories(product),
    [product]
  );

  const { selectedAccessories, accessoriesTotal } = useMemo(
    () => resolveSelectedAccessoriesFromQuantities(product, accessoryQuantities, quantity),
    [product, accessoryQuantities, quantity]
  );

  const baseTotalPrice = effectivePrice * quantity;
  const finalTotalPrice = baseTotalPrice + accessoriesTotal;
  const finalUnitPrice =
    quantity > 0 ? Math.round(finalTotalPrice / quantity) : effectivePrice;

  const handleAccessoryQuantityChange = (accKey, delta) => {
    if (isAllSoldOut || isSelectedColorSoldOut) return;
    setAccessoryQuantities((prev) => {
      const currentQty = Math.max(0, Math.floor(Number(prev?.[accKey]) || 0));
      const maxAllowed = Math.max(1, quantity);
      const nextQty = Math.min(maxAllowed, Math.max(0, currentQty + delta));
      if (nextQty === currentQty) return prev;
      const updated = { ...prev };
      if (nextQty === 0) {
        delete updated[accKey];
      } else {
        updated[accKey] = nextQty;
      }
      return updated;
    });
  };

  // Collapsible accordion state: all collapsed by default; single-open on desktop/laptop, multi-open on mobile (<= 768px)
  const [openAccordions, setOpenAccordions] = useState({
    description: false,
    shippingReturns: false,
    veynSelects: false,
  });

  // Toast notification for clipboard copy / share
  const [copyToast, setCopyToast] = useState(false);
  const [toastMessage, setToastMessage] = useState('Link copied to clipboard!');

  const activeColors = useMemo(
    () => getColorVariants(product, { includeInactive: false }),
    [product]
  );
  const hasColorVariants = activeColors.length > 0;

  const selectedColorObj = useMemo(() => {
    if (!hasColorVariants) return null;
    return resolveColorVariant(product, selectedColorId) || getFirstAvailableColor(product) || activeColors[0];
  }, [hasColorVariants, product, selectedColorId, activeColors]);

  const activeColorRef = selectedColorObj?.colorId || null;

  // Keep selectedColorId synchronized cleanly when switching products (e.g. via You May Also Like)
  const lastProductKeyRef = useRef(initialProduct?._id || initialProduct?.handle || '');
  useEffect(() => {
    const nextKey = product?._id || product?.handle || '';
    const changedProduct = nextKey && lastProductKeyRef.current !== nextKey;
    if (changedProduct) {
      lastProductKeyRef.current = nextKey;
      const defaultCol = getFirstAvailableColor(product);
      setSelectedColorId(defaultCol?.colorId || '');
      setSelectedSize(getFirstAvailableSize(product, defaultCol?.colorId || null) || '');
      setQuantity(1);
      setAccessoryQuantities((prev) => clampAccessoryQuantitiesMap(prev, 1));
      setStockFeedback('');
      return;
    }

    if (hasColorVariants && (!selectedColorId || !resolveColorVariant(product, selectedColorId))) {
      setSelectedColorId(getFirstAvailableColor(product)?.colorId || '');
    }
  }, [product, hasColorVariants, selectedColorId]);

  const sizes = useMemo(
    () => getProductDisplaySizes(product, activeColorRef),
    [product, activeColorRef]
  );
  const inventorySummary = useMemo(() => computeInventorySummary(product), [product]);
  const isSelectedColorSoldOut = useMemo(() => {
    if (!inventorySummary.inStock || inventorySummary.totalAvailableStock <= 0) return true;
    return sizes.every((s) => !getSizeInventoryStatus(product, s, activeColorRef).canPurchase);
  }, [inventorySummary, sizes, product, activeColorRef]);
  const isAllSoldOut = !inventorySummary.inStock || inventorySummary.totalAvailableStock <= 0;

  const selectedSizeStatus = useMemo(
    () => (selectedSize ? getSizeInventoryStatus(product, selectedSize, activeColorRef) : null),
    [product, selectedSize, activeColorRef]
  );

  const maxSelectableQty =
    selectedSizeStatus && selectedSizeStatus.canPurchase ? selectedSizeStatus.availableStock : 0;

  // Ensure selected size never remains on a sold-out size and quantity respects real stock limit
  useEffect(() => {
    const currentStatus = selectedSize
      ? getSizeInventoryStatus(product, selectedSize, activeColorRef)
      : null;
    if (!selectedSize || !currentStatus?.canPurchase) {
      const nextAvailable = getFirstAvailableSize(product, activeColorRef) || '';
      if (nextAvailable !== selectedSize) {
        setSelectedSize(nextAvailable);
      }
      setQuantity(1);
      setAccessoryQuantities((prev) => clampAccessoryQuantitiesMap(prev, 1));
      setStockFeedback('');
      return;
    }

    const maxQty = currentStatus.availableStock;
    const resolvedQty = maxQty <= 0 ? 1 : Math.min(maxQty, Math.max(1, quantity));
    if (resolvedQty !== quantity) {
      setQuantity(resolvedQty);
      setAccessoryQuantities((prev) => clampAccessoryQuantitiesMap(prev, resolvedQty));
    }
  }, [product, selectedSize, activeColorRef, quantity]);

  const handleSelectColorVariant = (color) => {
    if (!color || color.colorId === selectedColorObj?.colorId) return;
    setSelectedColorId(color.colorId);
    setStockFeedback('');
    const currentStillValid =
      selectedSize && getSizeInventoryStatus(product, selectedSize, color.colorId).canPurchase;
    if (!currentStillValid) {
      const nextAvail = getFirstAvailableSize(product, color.colorId) || '';
      setSelectedSize(nextAvail);
    }
    setQuantity(1);
    setAccessoryQuantities((prev) => clampAccessoryQuantitiesMap(prev, 1));
  };
  const isTop = Boolean(isTopCategory(product?.subCategory));
  const measurements = useMemo(() => {
    if (
      product?.measurements?.[sizeUnit] &&
      Array.isArray(product.measurements[sizeUnit]) &&
      product.measurements[sizeUnit].length > 0
    ) {
      return product.measurements[sizeUnit];
    }
    return generateDynamicMeasurements(
      sizes,
      sizeUnit,
      product?.subCategory,
      product?.category
    );
  }, [product?.measurements, sizeUnit, sizes, product?.subCategory, product?.category]);

  // Brand story, details, and shipping content with requested defaults
  const rawSelectStory =
    typeof product?.selectStory === 'string' ? product.selectStory.trim() : '';
  const brandStoryText =
    rawSelectStory && !(isObject && rawSelectStory === DEFAULT_SELECT_STORY)
      ? rawSelectStory
      : isObject
      ? OBJECTS_BRAND_STORY || DEFAULT_SELECT_STORY
      : DEFAULT_SELECT_STORY;

  const productDetails = useMemo(() => {
    const raw =
      product?.details && Array.isArray(product.details) && product.details.length > 0
        ? product.details
        : isObject
        ? OBJECTS_DETAILS || DEFAULT_DETAILS
        : DEFAULT_DETAILS;
    return (raw || []).filter(
      (item) =>
        typeof item === 'string' &&
        item.trim() &&
        !LEGACY_DEFAULT_DETAILS_SET.has(item.replace(/^[•\s-]+/, '').trim().toLowerCase())
    );
  }, [product?.details, isObject]);

  const productShipping = useMemo(
    () => resolveProductShippingDisplay(product),
    [
      product?.category,
      product?.isObject,
      product?.collection,
      product?.collectionId,
      product?.shipping,
    ]
  );

  const toggleAccordionSection = useCallback((key) => {
    const isMobileViewport =
      typeof window !== 'undefined' &&
      window.matchMedia('(max-width: 768px)').matches;

    setOpenAccordions((prev) => {
      if (isMobileViewport) {
        return {
          ...prev,
          [key]: !prev[key],
        };
      }
      const nextOpen = !prev[key];
      return {
        description: false,
        shippingReturns: false,
        veynSelects: false,
        [key]: nextOpen,
      };
    });
  }, []);

  // Get Related Products dynamically from category-matched backend endpoint using shared memory cache
  const [relatedProducts, setRelatedProducts] = useState(
    () => getCachedRelatedState(initialProduct).items
  );
  const { launchSales: relatedLaunchSales } = useActiveLaunchSales({
    enabled: relatedProducts.length > 0,
  });
  const relatedLaunchSaleLookup = useMemo(
    () => buildLaunchSaleLookupMap(relatedLaunchSales),
    [relatedLaunchSales]
  );

  useEffect(() => {
    if (!product) return undefined;
    let isMounted = true;

    const cachedState = getCachedRelatedState(product);
    setRelatedProducts(cachedState.items);

    if (cachedState.exactHit) {
      return undefined;
    }

    const relatedUrl = getRelatedEndpointUrl(product);
    if (!relatedUrl) return undefined;

    const lookup = product.handle || product._id || product.id;
    const fallbackUrl = `https://api.veyncore.in/api/products/${encodeURIComponent(lookup)}/related?limit=${RELATED_PRODUCTS_LIMIT}`;
    const controller = new AbortController();

    const fetchRelatedDeferred = () => {
      if (!isMounted) return;
      fetchProducts(relatedUrl, {
        maxAttempts: 2,
        backoffDelays: [600],
        retryOnEmpty: false,
        signal: controller.signal,
        fallbackUrl,
      })
        .then((list) => {
          if (!isMounted || !Array.isArray(list)) return;
          const matched = filterAndRankRelatedProducts(
            product,
            list,
            RELATED_PRODUCTS_LIMIT,
            isRelatedCandidateAvailable
          );
          setRelatedProducts(matched);
        })
        .catch(() => {
          // Silently ignore abort/network errors
        });
    };

    let idleId = null;
    let timerId = null;
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(fetchRelatedDeferred, { timeout: 900 });
    } else {
      timerId = setTimeout(fetchRelatedDeferred, 450);
    }

    return () => {
      isMounted = false;
      if (idleId !== null && typeof window !== 'undefined') {
        window.cancelIdleCallback?.(idleId);
      }
      if (timerId !== null) clearTimeout(timerId);
      controller.abort();
    };
  }, [
    product?._id,
    product?.id,
    product?.handle,
    product?.category,
    product?.isObject,
    product?.subCategory,
    product?.fit,
    product?.swipeCategory,
  ]);

  // Keyboard escape for Size Modal
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsSizeModalOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Lock background scroll & preserve exact scroll position when size modal opens
  useEffect(() => {
    if (!isSizeModalOpen) return undefined;
    return lockPageScroll();
  }, [isSizeModalOpen]);

  // Quantity Stepper Handlers
  const handleQuantityDecrease = () => {
    setStockFeedback('');
    const nextQty = quantity > 1 ? quantity - 1 : 1;
    setQuantity(nextQty);
    setAccessoryQuantities((prev) => clampAccessoryQuantitiesMap(prev, nextQty));
  };

  const handleQuantityIncrease = () => {
    if (!selectedSizeStatus?.canPurchase || maxSelectableQty <= 0) return;
    if (quantity >= maxSelectableQty) {
      setStockFeedback(
        `Only ${maxSelectableQty} unit(s) available for size ${selectedSize}.`
      );
      if (quantity !== maxSelectableQty) {
        setQuantity(maxSelectableQty);
        setAccessoryQuantities((prev) => clampAccessoryQuantitiesMap(prev, maxSelectableQty));
      }
      return;
    }
    setStockFeedback('');
    setQuantity(quantity + 1);
  };

  // Add to Cart
  const handleAddToCart = () => {
    if (isAllSoldOut || isSelectedColorSoldOut || !selectedSize || !selectedSizeStatus?.canPurchase) {
      setStockFeedback(
        selectedSize
          ? `${selectedColorObj ? `${selectedColorObj.name} / ` : ''}Size ${selectedSize} is currently sold out.`
          : 'This product is currently sold out.'
      );
      return;
    }

    const prodKey = product._id || product.id || product.handle;
    const compositeId = buildCartLineId(prodKey, {
      colorId: selectedColorObj?.colorId || '',
      colorName: selectedColorObj?.name || '',
      size: selectedSize,
      selectedAccessories,
    });
    const existingCartItem = (cartItems || []).find((c) => c.id === compositeId);
    const alreadyInCart = existingCartItem ? Number(existingCartItem.quantity) || 0 : 0;
    const avail = selectedSizeStatus.availableStock;
    const variantLabel = `${selectedColorObj ? `${selectedColorObj.name} / ` : ''}Size ${selectedSize}`;

    if (alreadyInCart + quantity > avail) {
      const remaining = Math.max(0, avail - alreadyInCart);
      setStockFeedback(
        remaining === 0
          ? `You already have all ${avail} available unit(s) of ${variantLabel} in your cart.`
          : `Only ${avail} unit(s) available for ${variantLabel} (${alreadyInCart} already in cart).`
      );
      if (remaining === 0) return;
    } else {
      setStockFeedback('');
    }

    const numPrice = finalUnitPrice;
    const numCompare = effectiveComparePrice;

    const addQty = Math.min(quantity, avail);
    const {
      selectedAccessories: clampedAccessories,
      accessoriesTotal: clampedAccTotal,
    } = resolveSelectedAccessoriesFromQuantities(product, accessoryQuantities, addQty);
    const lineItemTotal = effectivePrice * addQty + clampedAccTotal;

    const addResult = addItem(
      buildCartItemFromVariantStatus(product, selectedSizeStatus, selectedSize, {
        price: effectivePrice,
        basePrice: effectivePrice,
        accessoriesTotal: clampedAccTotal,
        selectedAccessories: clampedAccessories,
        itemTotal: lineItemTotal,
        comparePrice: numCompare,
        image: colorAwarePrimaryImage,
        quantity: addQty,
      })
    );

    if (addResult && addResult.ok === false && addResult.message) {
      setStockFeedback(addResult.message);
      return;
    }

    setAddedAnimation(true);
    setTimeout(() => setAddedAnimation(false), 1800);
  };

  // Direct WhatsApp Order - Opens modern Delivery Details checkout modal
  const handleDirectWhatsAppClick = (e) => {
    e.preventDefault();
    if (isAllSoldOut || isSelectedColorSoldOut || !selectedSize || !selectedSizeStatus?.canPurchase) {
      setStockFeedback('This item is currently sold out.');
      return;
    }

    const avail = selectedSizeStatus.availableStock;
    if (quantity > avail) {
      const clampedAvail = Math.max(1, avail);
      setStockFeedback(`Only ${avail} unit(s) available for size ${selectedSize}.`);
      setQuantity(clampedAvail);
      setAccessoryQuantities((prev) => clampAccessoryQuantitiesMap(prev, clampedAvail));
      return;
    }
    setStockFeedback('');

    const orderQty = quantity || 1;
    const productUrl = typeof window !== 'undefined' ? window.location.href : '';

    if (openCheckout) {
      openCheckout(
        [
          buildCartItemFromVariantStatus(product, selectedSizeStatus, selectedSize, {
            price: effectivePrice,
            basePrice: effectivePrice,
            accessoriesTotal,
            selectedAccessories,
            itemTotal: effectivePrice * orderQty + accessoriesTotal,
            comparePrice: effectiveComparePrice,
            image: colorAwarePrimaryImage || product?.thumbnail || '/images/hero/hero-card-3.jpg',
            quantity: orderQty,
            url: productUrl,
          }),
        ],
        'product_detail'
      );
    }
  };

  // Build Direct WhatsApp Order Link (legacy fallback)
  const buildDirectWhatsAppLink = () => {
    const itemTotal = finalTotalPrice;
    const productUrl = typeof window !== 'undefined' ? window.location.href : '';

    const accLines =
      selectedAccessories.length > 0
        ? [
            `  Base Price: Rs. ${effectivePrice.toLocaleString('en-IN')}.00 INR`,
            ...selectedAccessories.map(
              (acc) =>
                `  + ${acc.label}: ${acc.quantity} × Rs. ${acc.price.toLocaleString('en-IN')}.00 INR = Rs. ${(
                  acc.price * acc.quantity
                ).toLocaleString('en-IN')}.00 INR`
            ),
          ]
        : [`  Price: Rs. ${effectivePrice.toLocaleString('en-IN')}.00 INR`];

    const lines = [
      '*New Order Request - VEYNCORE*',
      '--------------------------------',
      '*Item Details:*',
      `• *${product?.title || 'Product'}*`,
      `  Size: ${selectedSize}`,
      `  Quantity: ${quantity}`,
      ...accLines,
      productUrl ? `  Product Link: ${productUrl}` : '',
      '--------------------------------',
      `*Total Amount:* Rs. ${itemTotal.toLocaleString('en-IN')}.00 INR`,
      '*Shipping:* Free Shipping in Select Locations',
      '--------------------------------',
      'Please confirm my order and share payment instructions. Thank you!'
    ].filter(Boolean);

    const message = lines.join('\n');
    const WHATSAPP_NUMBER = '919446391166';
    return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
  };

  // Social Sharing
  const handleCopyLink = () => {
    if (typeof window !== 'undefined') {
      if (navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(window.location.href).catch(() => {});
      }
      setToastMessage('Link copied to clipboard!');
      setCopyToast(true);
      setTimeout(() => setCopyToast(false), 2500);
    }
  };

  // Instagram Share (uses Web Share API when supported; copies link & opens Instagram otherwise)
  const handleInstagramShare = async (e) => {
    e.preventDefault();
    if (typeof window === 'undefined') return;
    const shareUrl = window.location.href;
    const message = `Check out ${product.title} on VEYNCORE`;

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: product.title,
          text: message,
          url: shareUrl,
        });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }

    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(shareUrl).catch(() => {});
    }
    setToastMessage('Link copied! Paste to share on Instagram.');
    setCopyToast(true);
    setTimeout(() => setCopyToast(false), 3000);
    window.open('https://www.instagram.com/', '_blank', 'noopener,noreferrer');
  };

  // Mobile Native Share (memoized so countdown ticks do not re-render ProductGallerySection)
  const handleMobileShare = useCallback(
    async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (typeof navigator !== 'undefined' && navigator.share) {
        try {
          await navigator.share({
            title: product.title,
            text: `Check out ${product.title} on VEYNCORE`,
            url: window.location.href,
          });
          return;
        } catch (err) {
          // user dismissed
        }
      }
      if (typeof navigator !== 'undefined' && navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(window.location.href).catch(() => {});
      }
      setToastMessage('Link copied to clipboard!');
      setCopyToast(true);
      setTimeout(() => setCopyToast(false), 3000);
    },
    [product?.title]
  );

  const primaryProductImage = useMemo(() => {
    const firstValid = Array.isArray(product?.images)
      ? product.images.find((src) => typeof src === 'string' && src.trim().length > 0)
      : '';
    if (firstValid) return firstValid.trim();
    if (typeof product?.thumbnail === 'string' && product.thumbnail.trim().length > 0) {
      return product.thumbnail.trim();
    }
    return '/images/products/artic-blue-wide.jpg';
  }, [product?.images, product?.thumbnail]);

  const selectedColorMedia = useMemo(
    () => (selectedColorObj ? getColorVariantMedia(selectedColorObj) : EMPTY_ARRAY),
    [selectedColorObj]
  );
  const hasColorSpecificImages = Boolean(
    hasColorVariants && selectedColorObj && selectedColorMedia.length > 0
  );
  const colorAwarePrimaryImage = hasColorSpecificImages
    ? selectedColorMedia.find((m) => m.isPrimary && m.type === 'image')?.url ||
      selectedColorMedia.find((m) => m.type === 'image')?.url ||
      selectedColorMedia.find((m) => m.type !== 'video')?.url ||
      getColorVideoPosterUrl(selectedColorMedia[0]?.url) ||
      primaryProductImage
    : primaryProductImage;
  const galleryProductKey = `${product?._id || product?.handle || product?.id || ''}::${selectedColorObj?.colorId || 'default'}`;
  const galleryProductImages = useMemo(
    () =>
      hasColorSpecificImages
        ? selectedColorMedia.map((m) => m.url)
        : product?.images || EMPTY_ARRAY,
    [hasColorSpecificImages, selectedColorMedia, product?.images]
  );
  const galleryProductThumbnail = hasColorSpecificImages
    ? colorAwarePrimaryImage
    : product?.thumbnail;
  const galleryProductMedia = useMemo(() => {
    if (!hasColorSpecificImages) {
      return product?.productMedia || EMPTY_ARRAY;
    }
    return selectedColorMedia
      .filter((m) => m.type === 'gif' || m.type === 'video')
      .map((m) => ({
        url: m.url,
        mediaType: m.type === 'video' ? 'mp4' : 'gif',
      }));
  }, [hasColorSpecificImages, selectedColorMedia, product?.productMedia]);

  const [currentUrl, setCurrentUrl] = useState('');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setCurrentUrl(encodeURIComponent(window.location.href));
    }
  }, [product?.handle]);
  const effectiveProductBadge = useMemo(
    () => getEffectiveProductBadge(product),
    [product]
  );

  const shareText = encodeURIComponent(`Check out ${product.title} on VEYNCORE`);

  return (
    <div className="product-page">
      <style dangerouslySetInnerHTML={{ __html: PDP_CRITICAL_LAYOUT_CSS }} />
      {/* Toast Notification */}
      {copyToast && (
        <div className="product-page__toast" role="status">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <polyline points="20 6 9 17 4 12" />
          </svg>
          {toastMessage}
        </div>
      )}

      <div className="product-page__container">
        {/* Main Product Layout (2 Columns) */}
        <div className="product-layout">
          {/* =========================================================
              LEFT COLUMN: RESPONSIVE MEDIA GALLERY
              ========================================================= */}
          <ProductGallerySection
            productKey={galleryProductKey}
            productHandle={product?.handle}
            productTitle={product?.title}
            productBadge={effectiveProductBadge}
            isAllSoldOut={isAllSoldOut}
            productGif={hasColorSpecificImages ? '' : product?.productGif}
            productMediaType={hasColorSpecificImages ? '' : product?.productMediaType}
            productMedia={galleryProductMedia}
            productImages={galleryProductImages}
            productThumbnail={galleryProductThumbnail}
            onShare={handleMobileShare}
          />

          {/* =========================================================
              RIGHT COLUMN: PRODUCT DETAILS & ACTIONS
              ========================================================= */}
          <div className="product-layout__info">
            <div className="product-details">
              {/* Collection Tag */}
              <div className="product-details__vendor">
                {product.category || 'VEYN-SELECTS'}
              </div>

              {/* Product Title */}
              <h1 className="product-details__title">{product.title}</h1>

              {/* Pricing Row */}
              <div className="product-details__pricing">
                <span className="product-details__sale-price" data-testid="pdp-display-price">
                  {formatPrice(formatINR(accessoriesTotal > 0 ? finalTotalPrice : effectivePrice))}
                </span>
                {accessoriesTotal === 0 && (effectiveComparePrice > effectivePrice || product.comparePrice) && (
                  <span className="product-details__compare-price">
                    {formatPrice(formatINR(effectiveComparePrice || product.comparePrice))}
                  </span>
                )}
                {accessoriesTotal === 0 && effectiveDiscount && (
                  <span className="product-details__discount-badge">
                    {effectiveDiscount}
                  </span>
                )}
              </div>

              {/* Live Launch Sale Individual Countdown Banner (isolated from PDP tree re-renders) */}
              {liveSale?.endDateTime && (
                <LaunchSaleCountdown
                  endDateTime={liveSale.endDateTime}
                  onExpired={handleSaleExpired}
                />
              )}

              {/* Taxes & Shipping Note */}
              <p className="product-details__tax-note">
                Tax included. Shipping Calculated at Checkout
              </p>

              <hr className="product-details__divider" />

              {/* Color Selector (Only shown when product has configured Color Variants) */}
              {hasColorVariants && (
                <div className="product-color-selector" data-testid="pdp-color-selector">
                  <div className="product-color-selector__header">
                    <div className="product-color-selector__label">
                      <span>Color:</span>
                      <strong className="product-color-selector__selected-value">
                        {selectedColorObj?.name || 'Select Color'}
                      </strong>
                      {isSelectedColorSoldOut && (
                        <span className="product-color-selector__soldout-tag">SOLD OUT</span>
                      )}
                    </div>
                  </div>

                  <div className="product-color-options" role="radiogroup" aria-label="Select Color">
                    {activeColors.map((col) => {
                      const isSelected = selectedColorObj?.colorId === col.colorId;
                      const colorOut = col.totalAvailableStock <= 0;
                      return (
                        <button
                          key={col.colorId}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          aria-label={`${col.name}${colorOut ? ' (Sold Out)' : ''}`}
                          className={`product-color-swatch ${
                            isSelected ? 'product-color-swatch--active' : ''
                          } ${colorOut ? 'product-color-swatch--sold-out' : ''}`}
                          onClick={() => handleSelectColorVariant(col)}
                          title={`${col.name}${colorOut ? ' — Sold Out' : ` (${col.totalAvailableStock} available)`}`}
                        >
                          <span
                            className="product-color-swatch__dot"
                            style={{ backgroundColor: col.hex || '#111827' }}
                            aria-hidden="true"
                          />
                          <span className="product-color-swatch__name">{col.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Size & Quantity Controls (Single horizontal row for VEYN-OBJECTS only) */}
              <div className={isObject ? 'product-object-controls-row' : undefined}>
                {/* Size Selector & Size Chart Trigger */}
                <div className="product-size-selector">
                  <div className="product-size-selector__header">
                    <div className="product-size-selector__label">
                      <span>Size:</span>
                      <strong className="product-size-selector__selected-value">
                        {isAllSoldOut || isSelectedColorSoldOut ? 'SOLD OUT' : selectedSize || '—'}
                      </strong>
                      {!isAllSoldOut &&
                        !isSelectedColorSoldOut &&
                        selectedSizeStatus?.canPurchase &&
                        selectedSizeStatus.availableStock <= 5 && (
                          <span className="product-size-selector__low-stock">
                            Only {selectedSizeStatus.availableStock} left
                          </span>
                        )}
                    </div>

                    {!isObject && (
                      <button
                        type="button"
                        className="product-size-chart-btn"
                        onClick={() => setIsSizeModalOpen(true)}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <rect x="2" y="7" width="20" height="10" rx="2" />
                          <line x1="6" y1="7" x2="6" y2="11" />
                          <line x1="10" y1="7" x2="10" y2="13" />
                          <line x1="14" y1="7" x2="14" y2="11" />
                          <line x1="18" y1="7" x2="18" y2="13" />
                        </svg>
                        <span>SIZE CHART</span>
                      </button>
                    )}
                  </div>

                  {/* Size Swatches */}
                  <div className="product-size-options" role="radiogroup" aria-label="Select Size">
                    {sizes.map((size) => {
                      const sizeStatus = getSizeInventoryStatus(product, size, activeColorRef);
                      const isSizeSoldOut = !sizeStatus.canPurchase;
                      const isSelected = !isSizeSoldOut && size === selectedSize;
                      return (
                        <button
                          key={size}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          aria-disabled={isSizeSoldOut}
                          disabled={isSizeSoldOut}
                          tabIndex={isSizeSoldOut ? -1 : 0}
                          className={`product-size-swatch ${
                            isSelected ? 'product-size-swatch--active' : ''
                          } ${isSizeSoldOut ? 'product-size-swatch--sold-out' : ''}`}
                          onClick={() => {
                            if (isSizeSoldOut) return;
                            setStockFeedback('');
                            setSelectedSize(size);
                          }}
                          title={
                            isSizeSoldOut
                              ? `Size ${size} — Sold Out`
                              : `Size ${size} (${sizeStatus.availableStock} available)`
                          }
                        >
                          <span className="product-size-swatch__label">{size}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* SHADES ONLY: Optional Accessories Add-ons */}
              {isShades && enabledShadesAccessories.length > 0 && (
                <div className="product-accessories" data-testid="shades-accessories-section">
                  <div className="product-accessories__header">
                    <h2 className="product-accessories__title">COMPLETE YOUR LOOK</h2>
                    <p className="product-accessories__subtitle">
                      Add optional accessories to your sunglasses{' '}
                      <span className="product-accessories__subtitle-sep" aria-hidden="true">|</span>{' '}
                      <span className="product-accessories__subtitle-note">Images shown above.</span>
                    </p>
                  </div>

                  <div className="product-accessories__list" role="group" aria-label="Optional accessories">
                    {enabledShadesAccessories.map((acc) => {
                      const rawQty = Number(accessoryQuantities?.[acc.key]) || 0;
                      const accQty = Math.min(Math.max(1, quantity), Math.max(0, rawQty));
                      const isSelected = accQty > 0;
                      const isDisabled = isAllSoldOut || isSelectedColorSoldOut;
                      return (
                        <div
                          key={acc.key}
                          className={`product-accessories__option ${
                            isSelected ? 'product-accessories__option--selected' : ''
                          }`}
                          data-testid={`accessory-option-${acc.key}`}
                        >
                          <div className="product-accessories__option-info">
                            <span className="product-accessories__option-name">{acc.label}</span>
                            <span className="product-accessories__option-price">
                              Price: +₹{acc.price.toLocaleString('en-IN')}
                            </span>
                          </div>

                          <div
                            className="product-accessory-stepper"
                            role="group"
                            aria-label={`${acc.label} quantity`}
                          >
                            <button
                              type="button"
                              className="product-accessory-stepper__btn"
                              onClick={() => handleAccessoryQuantityChange(acc.key, -1)}
                              disabled={isDisabled || accQty <= 0}
                              aria-label={`Decrease ${acc.label} quantity`}
                              data-testid={`accessory-dec-${acc.key}`}
                            >
                              −
                            </button>
                            <span
                              className="product-accessory-stepper__value"
                              aria-live="polite"
                              data-testid={`accessory-qty-${acc.key}`}
                            >
                              {isDisabled ? 0 : accQty}
                            </span>
                            <button
                              type="button"
                              className="product-accessory-stepper__btn"
                              onClick={() => handleAccessoryQuantityChange(acc.key, 1)}
                              disabled={isDisabled || accQty >= quantity}
                              aria-label={`Increase ${acc.label} quantity`}
                              data-testid={`accessory-inc-${acc.key}`}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="product-accessories__breakdown" data-testid="shades-price-breakdown">
                    <div className="product-accessories__breakdown-row">
                      <span>{quantity > 1 ? `Base Price (×${quantity})` : 'Base Price'}</span>
                      <span>₹{baseTotalPrice.toLocaleString('en-IN')}</span>
                    </div>
                    {selectedAccessories.map((acc) => (
                      <div key={acc.key} className="product-accessories__breakdown-row product-accessories__breakdown-row--addon">
                        <span>{acc.label} ({acc.quantity} × ₹{acc.price.toLocaleString('en-IN')})</span>
                        <span>+₹{(acc.price * acc.quantity).toLocaleString('en-IN')}</span>
                      </div>
                    ))}
                    <div className="product-accessories__breakdown-row product-accessories__breakdown-row--total">
                      <span>Final Price</span>
                      <span data-testid="shades-final-price">
                        ₹{finalTotalPrice.toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {(isAllSoldOut || isSelectedColorSoldOut) && (
                <div className="product-soldout-banner" role="status">
                  {isAllSoldOut
                    ? 'SOLD OUT — All colors and sizes of this item are currently out of stock.'
                    : `SOLD OUT — ${selectedColorObj?.name || 'Selected color'} is currently out of stock.`}
                </div>
              )}

              {stockFeedback && !isAllSoldOut && !isSelectedColorSoldOut && (
                <div className="product-stock-feedback" role="alert">
                  {stockFeedback}
                </div>
              )}

              {/* CTA Action Buttons */}
              <div className="product-actions">
                <div className="product-cart-row">
                  <div className="product-quantity-stepper" role="group" aria-label="Quantity">
                    <button
                      type="button"
                      className="product-quantity-stepper__btn"
                      onClick={handleQuantityDecrease}
                      aria-label="Decrease quantity"
                      disabled={isAllSoldOut || isSelectedColorSoldOut || quantity <= 1}
                    >
                      −
                    </button>
                    <span className="product-quantity-stepper__value" id="pdp-quantity" aria-live="polite">
                      {isAllSoldOut || isSelectedColorSoldOut ? 0 : quantity}
                    </span>
                    <button
                      type="button"
                      className="product-quantity-stepper__btn"
                      onClick={handleQuantityIncrease}
                      aria-label="Increase quantity"
                      disabled={
                        isAllSoldOut ||
                        isSelectedColorSoldOut ||
                        !selectedSizeStatus?.canPurchase ||
                        quantity >= maxSelectableQty
                      }
                    >
                      +
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={isAllSoldOut || isSelectedColorSoldOut || !selectedSizeStatus?.canPurchase}
                    className={`product-btn product-btn--add ${
                      addedAnimation ? 'product-btn--added' : ''
                    } ${
                      isAllSoldOut || isSelectedColorSoldOut || !selectedSizeStatus?.canPurchase
                        ? 'product-btn--disabled'
                        : ''
                    }`}
                    onClick={handleAddToCart}
                  >
                    {isAllSoldOut || isSelectedColorSoldOut || !selectedSizeStatus?.canPurchase ? (
                      <span>SOLD OUT</span>
                    ) : addedAnimation ? (
                      <span className="product-btn__content">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                        Added to Cart!
                      </span>
                    ) : (
                      <span>Add to Cart &bull; {formatPrice(formatINR(finalTotalPrice))}</span>
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  disabled={isAllSoldOut || isSelectedColorSoldOut || !selectedSizeStatus?.canPurchase}
                  className={`product-btn product-btn--whatsapp ${
                    isAllSoldOut || isSelectedColorSoldOut || !selectedSizeStatus?.canPurchase
                      ? 'product-btn--disabled'
                      : ''
                  }`}
                  aria-label="Order via WhatsApp"
                  onClick={handleDirectWhatsAppClick}
                >
                  <svg className="product-btn__whatsapp-icon" width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12.03 2C6.51 2 2.04 6.46 2.04 11.98c0 1.76.46 3.48 1.34 5l-1.42 5.2 5.32-1.39a9.95 9.95 0 0 0 4.75 1.21h.01c5.51 0 9.98-4.46 9.98-9.98C22.02 6.47 17.55 2 12.03 2zm5.81 14.17c-.24.69-1.42 1.31-1.97 1.39-.51.07-1.15.1-1.85-.12-.42-.14-.97-.32-1.66-.62-2.92-1.26-4.83-4.2-4.97-4.4-.15-.19-1.18-1.57-1.18-3 0-1.42.75-2.12 1.01-2.41.27-.29.58-.36.78-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.59.83 2.03.9 2.18.07.15.12.32.02.51-.09.2-.14.32-.29.49-.15.17-.31.38-.44.51-.15.14-.3.3-.13.59.17.29.76 1.25 1.63 2.02 1.12 1 2.06 1.31 2.35 1.46.29.15.46.12.63-.07.17-.2.73-.85.92-1.14.2-.3.39-.25.66-.15.27.1 1.71.81 2 .95.29.15.49.22.56.34.07.12.07.7-.17 1.39z" />
                  </svg>
                  <span className="product-btn__text">
                    {isAllSoldOut || isSelectedColorSoldOut ? 'Currently Sold Out' : 'Order via WhatsApp'}
                  </span>
                </button>
              </div>

              {/* Dynamic Estimated Delivery Timeline */}
              <EstimatedDeliveryTimeline />

              {/* Unified Collapsible Accordions (Desktop, Laptop, Tablet & Mobile) */}
              <div className="product-accordions" aria-label="Product Information" data-testid="pdp-accordions">
                {/* 1. DESCRIPTION */}
                <div className="product-accordion-item" data-accordion-key="description">
                  <button
                    type="button"
                    className="product-accordion__header"
                    onClick={() => toggleAccordionSection('description')}
                    aria-expanded={openAccordions.description}
                    aria-controls="pdp-accordion-description"
                  >
                    <span className="product-accordion__title">DESCRIPTION</span>
                    <span
                      className={`product-accordion__icon ${
                        openAccordions.description ? 'product-accordion__icon--open' : ''
                      }`}
                      aria-hidden="true"
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </span>
                  </button>

                  <div
                    id="pdp-accordion-description"
                    role="region"
                    aria-hidden={!openAccordions.description}
                    className={`product-accordion__panel ${
                      openAccordions.description ? 'product-accordion__panel--open' : ''
                    }`}
                  >
                    <div className="product-accordion__panel-inner">
                      <div className="product-accordion__content">
                        {product.description ? (
                          <StructuredDescription text={product.description} />
                        ) : productDetails.length === 0 ? (
                          <p className="product-tabs__description-text">{brandStoryText}</p>
                        ) : null}

                        {product.specs && product.specs.length > 0 && (
                          <div className="product-tabs__specs-grid">
                            {product.specs.map((item, idx) => (
                              <div key={idx} className="product-tabs__spec-row">
                                <span className="product-tabs__spec-key">{item.label}:</span>
                                <span className="product-tabs__spec-val">{item.value}</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {productDetails.length > 0 && (
                          <ul className="product-tabs__list">
                            {productDetails.map((item, idx) => (
                              <li key={idx} className="product-tabs__list-item">
                                <span className="product-tabs__bullet">&bull;</span>
                                <span>{item.replace(/^[•\s-]+/, '')}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. SHIPPING & RETURN */}
                <div className="product-accordion-item" data-accordion-key="shippingReturns">
                  <button
                    type="button"
                    className="product-accordion__header"
                    onClick={() => toggleAccordionSection('shippingReturns')}
                    aria-expanded={openAccordions.shippingReturns}
                    aria-controls="pdp-accordion-shipping"
                  >
                    <span className="product-accordion__title">SHIPPING &amp; RETURN</span>
                    <span
                      className={`product-accordion__icon ${
                        openAccordions.shippingReturns ? 'product-accordion__icon--open' : ''
                      }`}
                      aria-hidden="true"
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </span>
                  </button>

                  <div
                    id="pdp-accordion-shipping"
                    role="region"
                    aria-hidden={!openAccordions.shippingReturns}
                    className={`product-accordion__panel ${
                      openAccordions.shippingReturns ? 'product-accordion__panel--open' : ''
                    }`}
                  >
                    <div className="product-accordion__panel-inner">
                      <div className="product-accordion__content">
                        <ul className="product-tabs__list" data-testid="pdp-shipping-list">
                          {(productShipping || []).map((item, idx) => (
                            <li key={idx} className="product-tabs__list-item">
                              <span className="product-tabs__bullet">&bull;</span>
                              <span>{item.replace(/^[•\s-]+/, '')}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. WHAT IS VEYN-SELECTS / VEYN-OBJECTS? */}
                {Boolean(brandStoryText) && (
                  <div className="product-accordion-item" data-accordion-key="veynSelects">
                    <button
                      type="button"
                      className="product-accordion__header"
                      onClick={() => toggleAccordionSection('veynSelects')}
                      aria-expanded={openAccordions.veynSelects}
                      aria-controls="pdp-accordion-brand"
                    >
                      <span className="product-accordion__title">
                        {isObject ? 'WHAT IS VEYN-OBJECTS?' : 'WHAT IS VEYN-SELECTS?'}
                      </span>
                      <span
                        className={`product-accordion__icon ${
                          openAccordions.veynSelects ? 'product-accordion__icon--open' : ''
                        }`}
                        aria-hidden="true"
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                      </span>
                    </button>

                    <div
                      id="pdp-accordion-brand"
                      role="region"
                      aria-hidden={!openAccordions.veynSelects}
                      className={`product-accordion__panel ${
                        openAccordions.veynSelects ? 'product-accordion__panel--open' : ''
                      }`}
                    >
                      <div className="product-accordion__panel-inner">
                        <div className="product-accordion__content">
                          <p className="product-accordion__text">
                            {brandStoryText.startsWith('VEYN OBJECTS:') ? (
                              <>
                                <strong>VEYN OBJECTS:</strong>
                                {brandStoryText.slice('VEYN OBJECTS:'.length)}
                              </>
                            ) : (
                              brandStoryText
                            )}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Social Share Strip */}
              <div className="product-share">
                <span className="product-share__label">Share this piece:</span>
                <div className="product-share__links">
                  {/* WhatsApp */}
                  <a
                    href={`https://api.whatsapp.com/send?text=${shareText}%20${currentUrl}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="product-share__btn"
                    title="Share on WhatsApp"
                    aria-label="Share on WhatsApp"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d="M12.03 2C6.51 2 2.04 6.46 2.04 11.98c0 1.76.46 3.48 1.34 5l-1.42 5.2 5.32-1.39a9.95 9.95 0 0 0 4.75 1.21h.01c5.51 0 9.98-4.46 9.98-9.98C22.02 6.47 17.55 2 12.03 2zm5.81 14.17c-.24.69-1.42 1.31-1.97 1.39-.51.07-1.15.1-1.85-.12-.42-.14-.97-.32-1.66-.62-2.92-1.26-4.83-4.2-4.97-4.4-.15-.19-1.18-1.57-1.18-3 0-1.42.75-2.12 1.01-2.41.27-.29.58-.36.78-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.59.83 2.03.9 2.18.07.15.12.32.02.51-.09.2-.14.32-.29.49-.15.17-.31.38-.44.51-.15.14-.3.3-.13.59.17.29.76 1.25 1.63 2.02 1.12 1 2.06 1.31 2.35 1.46.29.15.46.12.63-.07.17-.2.73-.85.92-1.14.2-.3.39-.25.66-.15.27.1 1.71.81 2 .95.29.15.49.22.56.34.07.12.07.7-.17 1.39z" />
                    </svg>
                  </a>

                  {/* Instagram */}
                  <button
                    type="button"
                    onClick={handleInstagramShare}
                    className="product-share__btn"
                    title="Share on Instagram"
                    aria-label="Share on Instagram"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
                      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                      <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
                    </svg>
                  </button>

                  {/* Pinterest */}
                  <a
                    href={`https://pinterest.com/pin/create/button/?url=${currentUrl}&media=${encodeURIComponent(primaryProductImage)}&description=${shareText}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="product-share__btn"
                    title="Pin on Pinterest"
                    aria-label="Pin on Pinterest"
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M12.017 0C5.396 0 .029 5.367.029 11.987c0 5.079 3.158 9.417 7.618 11.162-.105-.949-.199-2.403.041-3.439.219-.937 1.406-5.957 1.406-5.957s-.359-.72-.359-1.781c0-1.663.967-2.911 2.168-2.911 1.024 0 1.518.769 1.518 1.69 0 1.029-.655 2.568-.994 3.995-.283 1.194.599 2.169 1.777 2.169 2.133 0 3.772-2.249 3.772-5.495 0-2.873-2.064-4.882-5.012-4.882-3.414 0-5.418 2.561-5.418 5.207 0 1.031.397 2.138.893 2.738a.36.36 0 0 1 .083.345l-.333 1.36c-.053.22-.174.267-.402.161-1.499-.698-2.436-2.889-2.436-4.649 0-3.785 2.75-7.262 7.929-7.262 4.163 0 7.398 2.967 7.398 6.931 0 4.136-2.607 7.464-6.227 7.464-1.216 0-2.359-.631-2.75-1.378l-.748 2.853c-.271 1.043-1.002 2.35-1.492 3.146 1.124.347 2.317.535 3.554.535 6.627 0 12-5.373 12-12C24.017 5.367 18.644 0 12.017 0z" />
                    </svg>
                  </a>

                  {/* Copy Link */}
                  <button
                    type="button"
                    className="product-share__btn product-share__btn--copy"
                    onClick={handleCopyLink}
                    title="Copy Link to Clipboard"
                    aria-label="Copy Link"
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* =========================================================
            YOU MAY ALSO LIKE: RELATED DENIM GRID
            ========================================================= */}
        {relatedProducts.length > 0 && (
          <section className="product-related">
            <div className="product-related__header">
              <h2 className="product-related__heading">YOU MAY ALSO LIKE</h2>
              <div className="product-related__bar" />
            </div>

            <div className="product-related__grid">
              {relatedProducts.map((rel) => {
                const relInv = computeInventorySummary(rel);
                const isRelSoldOut = !relInv.inStock || relInv.totalAvailableStock <= 0;
                const relSale = !isRelSoldOut
                  ? resolveProductLaunchSale(rel, relatedLaunchSaleLookup)
                  : null;
                const effectiveRel = relSale ? buildProductWithLaunchSale(rel, relSale) : rel;
                const relBadge = resolveCardDisplayBadge(
                  getEffectiveProductBadge(effectiveRel),
                  isRelSoldOut
                );
                return (
                <article key={effectiveRel.handle} className="product-related-card">
                  <Link
                    href={`/products/${effectiveRel.handle}`}
                    prefetch={false}
                    className="product-related-card__media"
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      prepareYmalForwardNavigation(effectiveRel.handle);
                    }}
                    onPointerDown={(e) => {
                      const previewSrc = e.currentTarget.querySelector('img')?.currentSrc || '';
                      warmProductNavigation(router, effectiveRel.handle, effectiveRel, effectiveRel.images?.[0], {
                        onIntent: true,
                        previewSrc,
                      });
                    }}
                    onMouseEnter={(e) => {
                      const previewSrc = e.currentTarget.querySelector('img')?.currentSrc || '';
                      warmProductNavigation(router, effectiveRel.handle, effectiveRel, effectiveRel.images?.[0], {
                        previewSrc,
                      });
                    }}
                  >
                    <img
                      src={optimizeImageUrl(
                        effectiveRel.images?.[0] || effectiveRel.thumbnail || '/images/products/artic-blue-wide.jpg',
                        700
                      )}
                      alt={effectiveRel.title}
                      width={300}
                      height={400}
                      className="product-related-card__image"
                      loading="lazy"
                      decoding="async"
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src =
                          effectiveRel.isObject || effectiveRel.category === 'VEYN-OBJECTS'
                            ? '/images/hero/hero-card-3.jpg'
                            : '/images/products/artic-blue-wide.jpg';
                      }}
                    />
                    {isRelSoldOut ? (
                      <span className="product-related-card__badge product-related-card__badge--sold-out">
                        <ProductBadgeContent badge="SOLD OUT" />
                      </span>
                    ) : relSale ? (
                      <span className="product-related-card__badge launch-sale-card__badge">
                        <ProductBadgeContent badge={`${relSale.discountPercentage}% OFF`} />
                      </span>
                    ) : (
                      relBadge && (
                        <span className="product-related-card__badge">
                          <ProductBadgeContent badge={relBadge} />
                        </span>
                      )
                    )}
                  </Link>

                  <div className="product-related-card__content">
                    <h3 className="product-related-card__title">
                      <Link
                        href={`/products/${effectiveRel.handle}`}
                        prefetch={false}
                        className="product-related-card__title-link"
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                          prepareYmalForwardNavigation(effectiveRel.handle);
                        }}
                        onPointerDown={(e) => {
                          const previewSrc = e.currentTarget.closest('article')?.querySelector('img')?.currentSrc || '';
                          warmProductNavigation(router, effectiveRel.handle, effectiveRel, effectiveRel.images?.[0], {
                            onIntent: true,
                            previewSrc,
                          });
                        }}
                        onMouseEnter={(e) => {
                          const previewSrc = e.currentTarget.closest('article')?.querySelector('img')?.currentSrc || '';
                          warmProductNavigation(router, effectiveRel.handle, effectiveRel, effectiveRel.images?.[0], {
                            previewSrc,
                          });
                        }}
                      >
                        {effectiveRel.title}
                      </Link>
                    </h3>
                    <div className="product-related-card__prices">
                      <span
                        className={`product-related-card__price ${
                          relSale ? 'product-related-card__price--launch-sale' : ''
                        }`.trim()}
                      >
                        {effectiveRel.salePrice}
                      </span>
                      {(effectiveRel.comparePrice > effectiveRel.price || (relSale && effectiveRel.regularPrice)) && (
                        <span className="product-related-card__compare">{effectiveRel.regularPrice}</span>
                      )}
                    </div>
                  </div>
                </article>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* =========================================================
          SIZE CHART / SPECIFICATIONS MODAL
          ========================================================= */}
      {isSizeModalOpen && !isObject && (
        <div className="size-modal" role="dialog" aria-modal="true" aria-labelledby="size-modal-title">
          <div className="size-modal__backdrop" onClick={() => setIsSizeModalOpen(false)} />

          <div className="size-modal__container">
            {/* Modal Header */}
            <div className="size-modal__header">
              <div className="size-modal__title-group">
                <h3 className="size-modal__title" id="size-modal-title">
                  {isObject ? 'ARTIFACT SPECIFICATIONS & FIT' : 'SIZE GUIDE & MEASUREMENTS'}
                </h3>
                <p className="size-modal__subtitle">
                  {isObject
                    ? `${product.subCategory || 'HARDWARE'} DIMENSION & ENGINEERING GUIDE`
                    : isTop
                    ? 'Tops & T-Shirts Fit Specification'
                    : 'Pants & Jeans Fit Specification'}
                </p>
              </div>

              {/* Unit Toggle & Close Button (for jeans) or Close Button (for objects) */}
              <div className="size-modal__actions">
                {!isObject && (
                  <div className="size-modal__unit-toggle" role="radiogroup" aria-label="Measurement Units">
                    <button
                      type="button"
                      className={`size-modal__unit-btn ${sizeUnit === 'inches' ? 'size-modal__unit-btn--active' : ''}`}
                      onClick={() => setSizeUnit('inches')}
                    >
                      IN
                    </button>
                    <button
                      type="button"
                      className={`size-modal__unit-btn ${sizeUnit === 'cm' ? 'size-modal__unit-btn--active' : ''}`}
                      onClick={() => setSizeUnit('cm')}
                    >
                      CM
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  className="size-modal__close-btn"
                  onClick={() => setIsSizeModalOpen(false)}
                  aria-label="Close modal"
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="size-modal__body">
              {isObject ? (
                /* Object Specifications & Sizing */
                <div className="size-modal__object-body">
                  {product.subCategory === 'CHAINS' && (
                    <div className="size-modal__table-wrap">
                      <table className="size-modal__table">
                        <thead>
                          <tr>
                            <th>Size</th>
                            <th>Length (IN)</th>
                            <th>Length (CM)</th>
                            <th>Drape / Resting Position</th>
                            <th>Link Profile</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr className={selectedSize === '50CM' ? 'size-modal__row--selected' : ''}>
                            <td className="size-modal__cell-size">50CM</td>
                            <td>20 in</td>
                            <td>50.8 cm</td>
                            <td>High Collarbone / Choker Stance</td>
                            <td>10-12mm Flat Curb</td>
                          </tr>
                          <tr className={selectedSize === '55CM' ? 'size-modal__row--selected' : ''}>
                            <td className="size-modal__cell-size">55CM</td>
                            <td>22 in</td>
                            <td>55.9 cm</td>
                            <td>Mid-Chest Classic Streetwear Drape</td>
                            <td>10-12mm Flat Curb</td>
                          </tr>
                          <tr className={selectedSize === '60CM' ? 'size-modal__row--selected' : ''}>
                            <td className="size-modal__cell-size">60CM</td>
                            <td>24 in</td>
                            <td>61.0 cm</td>
                            <td>Longline Drop (Over Hoodies / Sweaters)</td>
                            <td>10-12mm Flat Curb</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}

                  {product.subCategory === 'BAGS' && (
                    <div className="size-modal__table-wrap">
                      <table className="size-modal__table">
                        <thead>
                          <tr>
                            <th>Specification</th>
                            <th>Technical Detail</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td className="size-modal__cell-size">Dimensions</td>
                            <td>{product.dimensions || 'Structured Streetwear Utility Volume'}</td>
                          </tr>
                          <tr>
                            <td className="size-modal__cell-size">Materials</td>
                            <td>{product.materials || '1000D Ballistic Cordura / Heavy Canvas'}</td>
                          </tr>
                          <tr>
                            <td className="size-modal__cell-size">Hardware</td>
                            <td>Matte Black Zinc Alloy Buckles & YKK Reverse Zips</td>
                          </tr>
                          <tr>
                            <td className="size-modal__cell-size">Water Resistance</td>
                            <td>Water-Repellent DWR Finish / Weather-Proof</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}

                  {product.subCategory === 'CAPS' && (
                    <div className="size-modal__table-wrap">
                      <table className="size-modal__table">
                        <thead>
                          <tr>
                            <th>Specification</th>
                            <th>Measurement</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr className="size-modal__row--selected">
                            <td className="size-modal__cell-size">Head Circumference</td>
                            <td>54cm - 60cm (Fully Adjustable Strapback)</td>
                          </tr>
                          <tr>
                            <td className="size-modal__cell-size">Visor Length</td>
                            <td>7.2 cm Pre-curved with raw distressed edging</td>
                          </tr>
                          <tr>
                            <td className="size-modal__cell-size">Crown Depth</td>
                            <td>12 cm Relaxed Low-Profile Unstructured Fit</td>
                          </tr>
                          <tr>
                            <td className="size-modal__cell-size">Closure</td>
                            <td>Antique Silver Solid Metal Buckle + Strap Recess</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="size-modal__tip" style={{ marginTop: '20px' }}>
                    <span>
                      🛡️ <strong>VEYN-OBJECTS Material Guarantee:</strong> Solid surgical-grade 316L stainless steel & high-tenacity canvas. 100% waterproof, rust-proof, and hypoallergenic.
                    </span>
                  </div>
                </div>
              ) : (
                /* Dynamic Apparel / Denim Pants Size Chart */
                <>
                  {product?.sizeChartImage && (
                    <div style={{ marginBottom: '16px', textAlign: 'center' }}>
                      <img
                        src={product.sizeChartImage}
                        alt="Size Chart Guide"
                        style={{
                          maxWidth: '100%',
                          maxHeight: '300px',
                          borderRadius: '8px',
                          border: '1px solid #e2e8f0',
                          objectFit: 'contain',
                        }}
                      />
                    </div>
                  )}

                  <div className="size-modal__table-wrap">
                    <table className="size-modal__table size-modal__table--measurements">
                      <thead>
                        {isTop ? (
                          <tr>
                            <th>Size</th>
                            <th>Chest ({sizeUnit === 'inches' ? 'in' : 'cm'})</th>
                            <th>Length ({sizeUnit === 'inches' ? 'in' : 'cm'})</th>
                            <th>Shoulder ({sizeUnit === 'inches' ? 'in' : 'cm'})</th>
                            <th>Sleeve ({sizeUnit === 'inches' ? 'in' : 'cm'})</th>
                          </tr>
                        ) : (
                          <tr>
                            <th>Size</th>
                            <th>Waist ({sizeUnit === 'inches' ? 'in' : 'cm'})</th>
                            <th>Rise ({sizeUnit === 'inches' ? 'in' : 'cm'})</th>
                            <th>Thighs ({sizeUnit === 'inches' ? 'in' : 'cm'})</th>
                            <th>Length ({sizeUnit === 'inches' ? 'in' : 'cm'})</th>
                            <th>Leg Opening ({sizeUnit === 'inches' ? 'in' : 'cm'})</th>
                          </tr>
                        )}
                      </thead>
                      <tbody>
                        {measurements.map((row) => (
                          <tr
                            key={row.size}
                            className={row.size === selectedSize ? 'size-modal__row--selected' : ''}
                          >
                            <td className="size-modal__cell-size">{row.size}</td>
                            {isTop ? (
                              <>
                                <td>{row.chest || row.waist}</td>
                                <td>{row.length}</td>
                                <td>{row.shoulder || row.rise}</td>
                                <td>{row.sleeve || row.thighs}</td>
                              </>
                            ) : (
                              <>
                                <td>{row.waist}</td>
                                <td>{row.rise}</td>
                                <td>{row.thighs}</td>
                                <td>{row.length}</td>
                                <td>{row.legOpening}</td>
                              </>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className={`size-modal__guide ${isTop ? 'size-modal__guide--top' : ''}`}>
                    <div className="size-modal__guide-illustration">
                      {isTop ? (
                        <img
                          src="/images/tshirt-measure-guide.png"
                          alt="How to Measure Tops & T-Shirts diagram showing Shoulder, Sleeve, Chest, and Length"
                          className="size-modal__tshirt-img"
                        />
                      ) : (
                        <img
                          src="/images/pants-measure-guide.svg"
                          alt="How to Measure Pants & Jeans diagram showing Waist, Rise, Thighs, Length, and Leg Opening"
                          className="size-modal__pants-img"
                        />
                      )}
                    </div>

                    <div className="size-modal__guide-text">
                      <h4 className="size-modal__guide-title">
                        {isTop ? 'How to Measure Tops & T-Shirts' : 'How to Measure Pants & Jeans'}
                      </h4>
                      <ul className="size-modal__guide-list">
                        {isTop ? (
                          <>
                            <li>
                              <strong>Chest:</strong> Measure horizontally across the fullest part of the chest under arms.
                            </li>
                            <li>
                              <strong>Length:</strong> Measure from the highest point of the shoulder seam to the bottom hem.
                            </li>
                            <li>
                              <strong>Shoulder:</strong> Measure straight across the back from shoulder seam to shoulder seam.
                            </li>
                            <li>
                              <strong>Sleeve:</strong> Measure from the shoulder seam down to the sleeve cuff opening.
                            </li>
                          </>
                        ) : (
                          <>
                            <li>
                              <strong>Waist:</strong> Measure straight across the top of the waistband and double the measurement.
                            </li>
                            <li>
                              <strong>Rise:</strong> Measure vertically from the bottom of the crotch seam up to the top waistband.
                            </li>
                            <li>
                              <strong>Thighs:</strong> Measure straight across the leg 1 inch below the crotch seam.
                            </li>
                            <li>
                              <strong>Length:</strong> Measure from the top waistband along the outer seam down to the bottom hem.
                            </li>
                            <li>
                              <strong>Leg Opening:</strong> Measure straight across the bottom hem of one leg.
                            </li>
                          </>
                        )}
                      </ul>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
