'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { API_BASE_URL } from '@/lib/constants';
import { optimizeImageUrl } from '@/lib/imageUtils';
import './ImageBanner.css';

export default function ImageBanner({
  targetSection = 'VEYN-SELECTS',
  buttonLink: customButtonLink,
  imageDesktop: customImageDesktop,
  imageMobile: customImageMobile,
  altText: customAltText,
  canFetch = true,
}) {
  const isObjects = targetSection === 'VEYN-OBJECTS';
  const sectionRef = useRef(null);
  const [inView, setInView] = useState(false);

  const [banner, setBanner] = useState(() => {
    if (customImageDesktop || customImageMobile) {
      return {
        imageDesktop: customImageDesktop || '',
        imageMobile: customImageMobile || customImageDesktop || '',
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

  // Fetch dynamic bottom banner settings from backend once Hero/Viewport allows
  useEffect(() => {
    if (!shouldFetch) return undefined;
    let isMounted = true;
    const controller = new AbortController();

    const fetchBanner = async () => {
      try {
        const endpoint = isObjects
          ? `${API_BASE_URL}/api/content/bottomBannerObjects?t=${Date.now()}`
          : `${API_BASE_URL}/api/content/bottomBanner?t=${Date.now()}`;

        const res = await fetch(endpoint, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const data = await res.json();
        if (res.ok && data.success && data.data) {
          const b = data.data;
          const imgDesk = b.imageDesktop || customImageDesktop || '';
          const imgMob = b.imageMobile || customImageMobile || imgDesk;
          const hasImage = Boolean(imgDesk || imgMob);

          const bannerObj = {
            imageDesktop: imgDesk,
            imageMobile: imgMob,
            altText: b.altText || customAltText || (isObjects ? 'VEYN-OBJECTS Campaign' : 'VEYNCORE Campaign'),
            buttonLink: b.buttonLink || customButtonLink || (isObjects ? '/collections/objects-drops' : '/collections/all-drops'),
            active: b.active !== false && hasImage,
          };

          if (isMounted) {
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
  }, [shouldFetch, isObjects, customImageDesktop, customImageMobile, customAltText, customButtonLink]);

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
          {banner.imageMobile && (
            <source media="(max-width: 768px)" srcSet={optimizeImageUrl(banner.imageMobile, 800)} />
          )}
          <img
            src={optimizeImageUrl(banner.imageDesktop || banner.imageMobile, 1600)}
            alt={banner.altText || 'Campaign Banner'}
            width={1898}
            height={550}
            className="image-banner__img"
            loading="lazy"
            decoding="async"
          />
        </picture>
      </Link>
    </section>
  );
}
