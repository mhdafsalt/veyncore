'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { API_BASE_URL } from '@/lib/constants';
import {
  getCachedPromotionalBanners,
  seedPromotionalBannersCache,
  normalizePromotionalBannersList,
  getPromoBannerResponsiveImageSources,
} from '@/lib/siteContentCache';
import {
  sanitizeBannerDestinationPath,
  isExternalDestinationUrl,
} from '@/lib/bannerDestinationUtils';
import './PromoBannerSection.css';

function PromoBannerCard({ banner, index }) {
  const { desktopSources, mobileSources, hasIndependentMobile } =
    getPromoBannerResponsiveImageSources(banner);

  if (!desktopSources?.src) return null;

  const heading = String(banner.heading || '').trim();
  const description = String(banner.description || '').trim();
  const buttonText = String(banner.buttonText || '').trim();
  const resolvedHref = sanitizeBannerDestinationPath(banner.buttonLink || '');
  const isExternal = Boolean(resolvedHref && isExternalDestinationUrl(resolvedHref));
  const hasOverlayContent = Boolean(heading || description || buttonText);
  const altLabel = heading || description || `VEYNCORE Promotional Campaign ${index + 1}`;

  const innerContent = (
    <div
      className="promo-banner__frame"
      style={{
        '--promo-pos-desktop': banner.desktopPosition || 'center center',
        '--promo-pos-mobile': banner.mobilePosition || 'center center',
      }}
    >
      <picture className="promo-banner__picture">
        {hasIndependentMobile && (
          <source
            media="(max-width: 767px)"
            srcSet={mobileSources.srcSet || mobileSources.src}
            sizes={mobileSources.sizes}
          />
        )}
        <img
          src={desktopSources.src}
          srcSet={desktopSources.srcSet}
          sizes={desktopSources.sizes}
          alt={altLabel}
          className="promo-banner__img"
          width={1920}
          height={700}
          loading="lazy"
          decoding="async"
          fetchPriority="low"
          draggable={false}
        />
      </picture>

      {hasOverlayContent && (
        <>
          <div className="promo-banner__scrim" aria-hidden="true" />
          <div className="promo-banner__overlay">
            <div className="promo-banner__content">
              {heading && <h2 className="promo-banner__heading">{heading}</h2>}
              {description && <p className="promo-banner__description">{description}</p>}
              {buttonText && (
                <span className="promo-banner__cta">{buttonText}</span>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );

  if (resolvedHref && isExternal) {
    return (
      <a
        href={resolvedHref}
        target="_blank"
        rel="noopener noreferrer"
        className="promo-banner__card"
        aria-label={altLabel}
      >
        {innerContent}
      </a>
    );
  }

  if (resolvedHref) {
    return (
      <Link
        href={resolvedHref}
        prefetch={false}
        className="promo-banner__card"
        aria-label={altLabel}
      >
        {innerContent}
      </Link>
    );
  }

  return (
    <div className="promo-banner__card promo-banner__card--static">
      {innerContent}
    </div>
  );
}

export default function PromoBannerSection({
  initialBanners = null,
  canFetch = false,
}) {
  const sectionRef = useRef(null);
  const [inView, setInView] = useState(false);

  const [banners, setBanners] = useState(() => {
    if (typeof window !== 'undefined') {
      const cached = getCachedPromotionalBanners({ activeOnly: true });
      if (Array.isArray(cached) && cached.length > 0) return cached;
    }
    if (Array.isArray(initialBanners) && initialBanners.length > 0) {
      return normalizePromotionalBannersList(initialBanners, { activeOnly: true });
    }
    return [];
  });

  useEffect(() => {
    if (Array.isArray(initialBanners)) {
      seedPromotionalBannersCache(initialBanners);
      setBanners(normalizePromotionalBannersList(initialBanners, { activeOnly: true }));
    }
  }, [initialBanners]);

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
      { rootMargin: '400px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [canFetch, inView]);

  const shouldFetch = canFetch || inView;

  useEffect(() => {
    if (!shouldFetch) return undefined;

    const cached = getCachedPromotionalBanners({ activeOnly: true });
    if (Array.isArray(cached)) {
      setBanners(cached);
      return undefined;
    }

    let isMounted = true;
    const controller = new AbortController();

    const fetchPromotionalBanners = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/content/promotionalBanners`, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        const json = await res.json();
        if (isMounted && res.ok && json?.success && Array.isArray(json.data)) {
          seedPromotionalBannersCache(json.data);
          setBanners(normalizePromotionalBannersList(json.data, { activeOnly: true }));
        }
      } catch {
        // Preserve current banners on transient errors
      }
    };

    fetchPromotionalBanners();
    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [shouldFetch]);

  if (!banners || banners.length === 0) {
    return (
      <div
        ref={sectionRef}
        style={{ height: 1, overflow: 'hidden' }}
        aria-hidden="true"
      />
    );
  }

  return (
    <section
      ref={sectionRef}
      className="promo-banner-section"
      aria-label="Promotional Campaign Banners"
    >
      <div className="promo-banner-section__list">
        {banners.map((banner, idx) => (
          <PromoBannerCard
            key={banner.id || `promo-banner-${idx}`}
            banner={banner}
            index={idx}
          />
        ))}
      </div>
    </section>
  );
}
