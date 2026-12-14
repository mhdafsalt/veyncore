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
import './ImageBanner.css';

function normalizeBannerPayload(b, { customImageDesktop, customImageMobile, customAltText, customButtonLink, isObjects, fallbackBannerImg }) {
  if (!b || typeof b !== 'object') return null;
  const rawDesk = sanitizeBannerImageUrl(b.imageDesktop) || sanitizeBannerImageUrl(customImageDesktop);
  const rawMob = sanitizeBannerImageUrl(b.imageMobile) || sanitizeBannerImageUrl(customImageMobile);
  const hadConfiguredImage = Boolean(
    (typeof b.imageDesktop === 'string' && b.imageDesktop.trim()) ||
      (typeof b.imageMobile === 'string' && b.imageMobile.trim()) ||
      customImageDesktop ||
      customImageMobile
  );
  const imgDesk = rawDesk || rawMob || (hadConfiguredImage ? fallbackBannerImg : '');
  const imgMob = rawMob || imgDesk;
  const hasImage = Boolean(imgDesk || imgMob);
  return {
    imageDesktop: imgDesk,
    imageMobile: imgMob,
    altText: b.altText || customAltText || (isObjects ? 'VEYN-OBJECTS Campaign' : 'VEYNCORE Campaign'),
    buttonLink: b.buttonLink || customButtonLink || (isObjects ? '/collections/objects-drops' : '/collections/all-drops'),
    active: b.active !== false && hasImage,
  };
}

export default function ImageBanner({
  targetSection = 'VEYN-SELECTS',
  buttonLink: customButtonLink,
  imageDesktop: customImageDesktop,
  imageMobile: customImageMobile,
  altText: customAltText,
  canFetch = true,
}) {
  const isObjects = targetSection === 'VEYN-OBJECTS';
  const fallbackBannerImg = getBannerFallbackImage(isObjects);
  const sectionRef = useRef(null);
  const imgRef = useRef(null);
  const [inView, setInView] = useState(false);
  const [hasImageError, setHasImageError] = useState(false);
  const [isDesktopTall, setIsDesktopTall] = useState(false);

  const [banner, setBanner] = useState(() => {
    const cleanDesk = sanitizeBannerImageUrl(customImageDesktop);
    const cleanMob = sanitizeBannerImageUrl(customImageMobile);
    if (cleanDesk || cleanMob) {
      return {
        imageDesktop: cleanDesk || cleanMob,
        imageMobile: cleanMob || cleanDesk,
        altText: customAltText || 'Campaign Banner',
        buttonLink: customButtonLink || (isObjects ? '/collections/objects-drops' : '/collections/all-drops'),
        active: true,
      };
    }
    return null;
  });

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

  // Fetch dynamic bottom banner settings from backend only when not freshly SSR-seeded
  useEffect(() => {
    if (!shouldFetch) return undefined;
    const cachedRaw = getCachedBottomBanner(targetSection);
    if (cachedRaw) {
      const normalized = normalizeBannerPayload(cachedRaw, {
        customImageDesktop,
        customImageMobile,
        customAltText,
        customButtonLink,
        isObjects,
        fallbackBannerImg,
      });
      if (normalized) {
        setHasImageError(false);
        setIsDesktopTall(false);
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
            isObjects,
            fallbackBannerImg,
          });

          if (isMounted) {
            setHasImageError(false);
            setIsDesktopTall(false);
            setBanner(bannerObj);
          }
        }
      } catch (err) {
        // Silently preserve current state
      }
    };

    fetchBanner();
    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [shouldFetch, targetSection, isObjects, fallbackBannerImg, customImageDesktop, customImageMobile, customAltText, customButtonLink]);

  // Evaluate natural aspect ratio once loaded (for desktop portrait/square framing)
  const syncImageOrientation = (imgEl) => {
    if (!imgEl || !imgEl.naturalWidth || !imgEl.naturalHeight) return;
    setIsDesktopTall(imgEl.naturalWidth / imgEl.naturalHeight < 1.5);
  };

  useEffect(() => {
    const imgEl = imgRef.current;
    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
      syncImageOrientation(imgEl);
    }
  }, [banner?.imageDesktop, banner?.imageMobile, hasImageError]);

  // If no dynamic banner image is configured or banner is disabled, render lightweight sentinel container for IntersectionObserver until resolved
  if (!banner || !banner.active || (!banner.imageDesktop && !banner.imageMobile)) {
    return <div ref={sectionRef} style={{ height: 1, overflow: 'hidden' }} aria-hidden="true" />;
  }

  return (
    <section ref={sectionRef} className="image-banner" aria-label={banner.altText || 'VEYNCORE Campaign Banner'}>
      <Link
        href={banner.buttonLink || (isObjects ? '/collections/objects-drops' : '/collections/all-drops')}
        className="image-banner__link"
        aria-label={banner.altText || 'View campaign collection'}
      >
        <picture className="image-banner__picture">
          {!hasImageError && banner.imageMobile && (
            <source media="(max-width: 768px)" srcSet={optimizeImageUrl(banner.imageMobile, 800)} />
          )}
          <img
            ref={imgRef}
            src={hasImageError ? fallbackBannerImg : optimizeImageUrl(banner.imageDesktop || banner.imageMobile, 1600)}
            alt={banner.altText || 'Campaign Banner'}
            className={`image-banner__img${isDesktopTall ? ' image-banner__img--tall' : ''}`}
            loading="lazy"
            decoding="async"
            onLoad={(e) => syncImageOrientation(e.currentTarget)}
            onError={() => {
              setIsDesktopTall(false);
              setHasImageError(true);
            }}
          />
        </picture>
      </Link>
    </section>
  );
}
