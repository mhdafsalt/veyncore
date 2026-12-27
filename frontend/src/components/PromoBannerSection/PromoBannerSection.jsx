'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import {
  PROMO_BANNERS_UPDATED_EVENT,
  getCachedPromotionalBanners,
  seedPromotionalBannersCache,
  normalizePromotionalBannersList,
  arePromotionalBannerListsEqual,
  fetchPromotionalBannersCached,
  getPromoBannerResponsiveImageSources,
} from '@/lib/siteContentCache';
import {
  sanitizeBannerDestinationPath,
  isExternalDestinationUrl,
} from '@/lib/bannerDestinationUtils';
import './PromoBannerSection.css';

function PromoBannerCard({ banner, index }) {
  const { desktopUrl, mobileUrl, desktopSources, mobileSources, hasIndependentMobile } =
    getPromoBannerResponsiveImageSources(banner);

  const [failedState, setFailedState] = useState({
    key: '',
    mobileFallbackFailed: false,
    allFailed: false,
  });

  const mediaKey = `${desktopUrl}|${mobileUrl}`;
  const isMobileErrored = failedState.key === mediaKey && failedState.mobileFallbackFailed;
  const isCardErrored = failedState.key === mediaKey && failedState.allFailed;

  if (!desktopSources?.src || isCardErrored) return null;

  const useMobileSource = Boolean(hasIndependentMobile && !isMobileErrored);

  const handleImageError = () => {
    if (
      useMobileSource &&
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(max-width: 767px)').matches
    ) {
      setFailedState({
        key: mediaKey,
        mobileFallbackFailed: true,
        allFailed: false,
      });
      return;
    }
    setFailedState({
      key: mediaKey,
      mobileFallbackFailed: isMobileErrored,
      allFailed: true,
    });
  };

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
        {useMobileSource && (
          <source
            media="(max-width: 767px)"
            srcSet={mobileSources.srcSet || mobileSources.src}
            sizes={mobileSources.sizes}
            width={900}
            height={1200}
          />
        )}
        <img
          src={desktopSources.src}
          srcSet={desktopSources.srcSet}
          sizes={desktopSources.sizes}
          alt={altLabel}
          className="promo-banner__img"
          width={1200}
          height={1600}
          loading="lazy"
          decoding="async"
          fetchPriority="low"
          draggable={false}
          onError={handleImageError}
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

  // Seed non-empty SSR payloads without ever allowing stale or empty SSR props to wipe fresher API state
  useEffect(() => {
    if (Array.isArray(initialBanners) && initialBanners.length > 0) {
      seedPromotionalBannersCache(initialBanners, { source: 'ssr' });
      const verified = getCachedPromotionalBanners({
        activeOnly: true,
        requireApiVerified: true,
      });
      if (!verified) {
        const nextSsr = normalizePromotionalBannersList(initialBanners, { activeOnly: true });
        setBanners((prev) => (arePromotionalBannerListsEqual(prev, nextSsr) ? prev : nextSsr));
      }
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
      { rootMargin: '600px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [canFetch, inView]);

  const shouldFetch = canFetch || inView;

  const syncBannersFromApi = useCallback(async ({ forceRefresh = false, signal = null } = {}) => {
    try {
      const latest = await fetchPromotionalBannersCached({
        activeOnly: true,
        forceRefresh,
        signal,
      });
      if (Array.isArray(latest)) {
        setBanners((prev) => (arePromotionalBannerListsEqual(prev, latest) ? prev : latest));
      }
    } catch {
      // Preserve currently rendered valid banners on transient abort/network errors
    }
  }, []);

  useEffect(() => {
    if (!shouldFetch) return undefined;

    const controller = new AbortController();
    const verified = getCachedPromotionalBanners({
      activeOnly: true,
      requireApiVerified: true,
    });
    if (Array.isArray(verified)) {
      setBanners((prev) => (arePromotionalBannerListsEqual(prev, verified) ? prev : verified));
    } else {
      syncBannersFromApi({ signal: controller.signal });
    }

    return () => controller.abort();
  }, [shouldFetch, syncBannersFromApi]);

  // Cross-tab & in-tab live refresh when Admin updates, activates, or deactivates banners
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handleLiveUpdate = () => {
      syncBannersFromApi({ forceRefresh: true });
    };

    window.addEventListener(PROMO_BANNERS_UPDATED_EVENT, handleLiveUpdate);
    let channel = null;
    if (typeof window.BroadcastChannel === 'function') {
      try {
        channel = new window.BroadcastChannel('veyncore_promobanners_sync');
        channel.onmessage = handleLiveUpdate;
      } catch {}
    }

    return () => {
      window.removeEventListener(PROMO_BANNERS_UPDATED_EVENT, handleLiveUpdate);
      if (channel) {
        try {
          channel.close();
        } catch {}
      }
    };
  }, [syncBannersFromApi]);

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
