'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { API_BASE_URL } from '@/lib/constants';
import { getCachedBottomBanner, seedBottomBannerCache } from '@/lib/siteContentCache';
import {
  optimizeImageUrl,
  getBannerFallbackImage,
  sanitizeBannerImageUrl,
} from '@/lib/imageUtils';
import {
  isExternalDestinationUrl,
  normalizeDestinationType,
  sanitizeBannerDestinationPath,
} from '@/lib/bannerDestinationUtils';
import './ImageBanner.css';

const MAX_BANNER_GALLERY_IMAGES = 5;

function normalizeBannerPayload(
  b,
  { customImageDesktop, customImageMobile, customAltText, customButtonLink, defaultHeading, isObjects }
) {
  if (!b || typeof b !== 'object') return null;

  const normalizedGallery = [];
  const seen = new Set();

  if (Array.isArray(b.galleryImages) && b.galleryImages.length > 0) {
    const sorted = [...b.galleryImages]
      .map((entry, idx) => ({
        raw: entry,
        url: sanitizeBannerImageUrl(typeof entry === 'string' ? entry : entry?.image),
        order:
          typeof entry === 'object' && entry !== null && Number.isFinite(Number(entry.order))
            ? Number(entry.order)
            : idx,
        idx,
      }))
      .filter((entry) => entry.url)
      .sort((a, bItem) => (a.order !== bItem.order ? a.order - bItem.order : a.idx - bItem.idx));

    for (const entry of sorted) {
      if (seen.has(entry.url) || normalizedGallery.length >= MAX_BANNER_GALLERY_IMAGES) continue;
      seen.add(entry.url);
      const rawObj = typeof entry.raw === 'object' && entry.raw !== null ? entry.raw : null;
      const rawType = rawObj ? normalizeDestinationType(rawObj.destinationType) : 'none';
      const cleanPath = rawObj ? sanitizeBannerDestinationPath(rawObj.destinationPath) : '';
      const destinationPath = rawType !== 'none' && cleanPath ? cleanPath : '';
      const destinationType = destinationPath ? rawType : 'none';
      normalizedGallery.push({
        image: entry.url,
        order: normalizedGallery.length,
        destinationType,
        destinationPath,
      });
    }
  } else {
    // Backward compatibility fallback for legacy single desktop/mobile records
    const legacyCandidates = [
      sanitizeBannerImageUrl(b.imageDesktop),
      sanitizeBannerImageUrl(b.imageMobile),
      sanitizeBannerImageUrl(customImageDesktop),
      sanitizeBannerImageUrl(customImageMobile),
    ];
    for (const url of legacyCandidates) {
      if (url && !seen.has(url) && normalizedGallery.length < MAX_BANNER_GALLERY_IMAGES) {
        seen.add(url);
        normalizedGallery.push({
          image: url,
          order: normalizedGallery.length,
          destinationType: 'none',
          destinationPath: '',
        });
      }
    }
  }

  const hasExplicitHeadingEnabled = typeof b.headingEnabled === 'boolean';
  const headingEnabled = hasExplicitHeadingEnabled ? b.headingEnabled : true;
  const hasExplicitHeadingText = b.headingText !== undefined && b.headingText !== null;
  const headingText = hasExplicitHeadingText
    ? String(b.headingText).trim()
    : String(defaultHeading || '').trim();

  return {
    galleryImages: normalizedGallery,
    altText: b.altText || customAltText || (isObjects ? 'VEYN-OBJECTS Campaign' : 'VEYNCORE Campaign'),
    headingEnabled,
    headingText,
    active: b.active !== false && normalizedGallery.length > 0,
  };
}

function buildResponsiveBannerSrcSet(url) {
  if (!url || !url.includes('res.cloudinary.com')) return undefined;
  const w600 = optimizeImageUrl(url, 600);
  const w900 = optimizeImageUrl(url, 900);
  const w1200 = optimizeImageUrl(url, 1200);
  return `${w600} 600w, ${w900} 900w, ${w1200} 1200w`;
}

export default function ImageBanner({
  targetSection = 'VEYN-SELECTS',
  heading = 'THE VEYN EDIT.',
  initialBanner = null,
  buttonLink: customButtonLink,
  imageDesktop: customImageDesktop,
  imageMobile: customImageMobile,
  altText: customAltText,
  canFetch = true,
}) {
  const isObjects = targetSection === 'VEYN-OBJECTS';
  const fallbackBannerImg = getBannerFallbackImage(isObjects);
  const sectionRef = useRef(null);
  const [inView, setInView] = useState(false);

  const [banner, setBanner] = useState(() => {
    const cachedRaw = typeof window !== 'undefined' ? getCachedBottomBanner(targetSection) : null;
    if (cachedRaw) {
      const normalized = normalizeBannerPayload(cachedRaw, {
        customImageDesktop,
        customImageMobile,
        customAltText,
        customButtonLink,
        defaultHeading: heading,
        isObjects,
      });
      if (normalized) return normalized;
    }
    if (initialBanner && typeof initialBanner === 'object') {
      const normalizedSsr = normalizeBannerPayload(initialBanner, {
        customImageDesktop,
        customImageMobile,
        customAltText,
        customButtonLink,
        defaultHeading: heading,
        isObjects,
      });
      if (normalizedSsr) return normalizedSsr;
    }
    const cleanDesk = sanitizeBannerImageUrl(customImageDesktop);
    const cleanMob = sanitizeBannerImageUrl(customImageMobile);
    const seedList = [cleanDesk, cleanMob].filter(Boolean);
    if (seedList.length > 0) {
      return {
        galleryImages: [...new Set(seedList)].map((url, idx) => ({ image: url, order: idx })),
        altText: customAltText || 'Campaign Banner',
        buttonLink: customButtonLink || (isObjects ? '/collections/objects-drops' : '/collections/all-drops'),
        headingEnabled: Boolean(String(heading || '').trim()),
        headingText: String(heading || '').trim(),
        active: true,
      };
    }
    return null;
  });

  useEffect(() => {
    if (initialBanner && typeof initialBanner === 'object') {
      seedBottomBannerCache(targetSection, initialBanner);
    }
  }, [targetSection, initialBanner]);

  useEffect(() => {
    if (canFetch || inView) return undefined;
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '500px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [canFetch, inView]);

  const shouldFetch = canFetch || inView;

  useEffect(() => {
    if (!shouldFetch) return undefined;
    const cachedRaw = getCachedBottomBanner(targetSection);
    if (cachedRaw) {
      const normalized = normalizeBannerPayload(cachedRaw, {
        customImageDesktop,
        customImageMobile,
        customAltText,
        customButtonLink,
        defaultHeading: heading,
        isObjects,
      });
      if (normalized) {
        setBanner(normalized);
        return undefined;
      }
    }

    let isMounted = true;
    const controller = new AbortController();

    const fetchBanner = async () => {
      try {
        const endpoint = isObjects
          ? `${API_BASE_URL}/api/content/bottomBannerObjects`
          : `${API_BASE_URL}/api/content/bottomBanner`;

        const res = await fetch(endpoint, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        const data = await res.json();
        if (res.ok && data.success && data.data) {
          seedBottomBannerCache(targetSection, data.data);
          const bannerObj = normalizeBannerPayload(data.data, {
            customImageDesktop,
            customImageMobile,
            customAltText,
            customButtonLink,
            defaultHeading: heading,
            isObjects,
          });

          if (isMounted) {
            setBanner(bannerObj);
          }
        }
      } catch {
        // Silently preserve current state
      }
    };

    fetchBanner();
    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [shouldFetch, targetSection, isObjects, customImageDesktop, customImageMobile, customAltText, customButtonLink, heading]);

  if (!banner || !banner.active || !Array.isArray(banner.galleryImages) || banner.galleryImages.length === 0) {
    return <div ref={sectionRef} style={{ height: 1, overflow: 'hidden' }} aria-hidden="true" />;
  }

  const galleryItems = banner.galleryImages;
  const count = galleryItems.length;
  const desktopSizes = count >= 5 ? '20vw' : count === 4 ? '25vw' : `${Math.round(100 / count)}vw`;
  const responsiveSizes = count === 1 ? '100vw' : `(max-width: 768px) 70vw, ${desktopSizes}`;
  const resolvedHeading = banner.headingEnabled !== false ? String(banner.headingText || '').trim() : '';

  return (
    <section
      ref={sectionRef}
      className="image-banner"
      aria-label={resolvedHeading || banner.altText || 'VEYNCORE Campaign Gallery'}
    >
      {resolvedHeading ? (
        <div className="image-banner__header">
          <h2 className="image-banner__heading">{resolvedHeading}</h2>
        </div>
      ) : null}

      <div
        className={`image-banner__track ${count === 1 ? 'image-banner__track--single' : ''}`}
        style={{ '--banner-count': count }}
      >
        {galleryItems.map((item, idx) => {
          const srcSet = buildResponsiveBannerSrcSet(item.image);
          const itemHref =
            item.destinationType !== 'none'
              ? sanitizeBannerDestinationPath(item.destinationPath)
              : '';

          const imgElement = (
            <img
              src={optimizeImageUrl(item.image, 900)}
              srcSet={srcSet}
              sizes={srcSet ? responsiveSizes : undefined}
              alt={`${banner.altText || 'VEYNCORE Campaign'} ${idx + 1}`}
              className="image-banner__img"
              loading="lazy"
              decoding="async"
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = fallbackBannerImg;
              }}
            />
          );

          if (!itemHref) {
            return (
              <div
                key={`${item.image}-${idx}`}
                className="image-banner__item image-banner__item--static"
              >
                {imgElement}
              </div>
            );
          }

          if (isExternalDestinationUrl(itemHref)) {
            return (
              <a
                key={`${item.image}-${idx}`}
                href={itemHref}
                target="_blank"
                rel="noopener noreferrer"
                className="image-banner__item"
                aria-label={`${banner.altText || 'Campaign Gallery'} — Image ${idx + 1} of ${count}`}
              >
                {imgElement}
              </a>
            );
          }

          return (
            <Link
              key={`${item.image}-${idx}`}
              href={itemHref}
              prefetch={false}
              className="image-banner__item"
              aria-label={`${banner.altText || 'Campaign Gallery'} — Image ${idx + 1} of ${count}`}
            >
              {imgElement}
            </Link>
          );
        })}
      </div>
    </section>
  );
}
