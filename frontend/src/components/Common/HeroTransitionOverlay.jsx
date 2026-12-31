'use client';

import React from 'react';
import { getHeroResponsiveImageSources } from '@/lib/siteContentCache';
import { completeCategoryHeroTransitionOnEnd } from '@/lib/categoryHeroTransition';
import './HeroTransitionOverlay.css';

/**
 * Renders the outgoing Hero's visible slide on top of the incoming Hero slot
 * while incoming Hero slides/images finish loading, then smoothly crossfades out.
 */
export default function HeroTransitionOverlay({ transition }) {
  if (!transition || !Array.isArray(transition.outgoingSlides) || transition.outgoingSlides.length === 0) {
    return null;
  }

  return (
    <div
      className={`hero-transition-overlay ${
        transition.isCrossfading ? 'hero-transition-overlay--fading' : ''
      }`}
      aria-hidden="true"
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && e.propertyName === 'opacity' && transition.isCrossfading) {
          completeCategoryHeroTransitionOnEnd(transition.id);
        }
      }}
    >
      <div className="hero-transition-overlay__track">
        {transition.outgoingSlides.map((slide, idx) => {
          const {
            desktopSources,
            mobileSources,
            hasIndependentMobile,
          } = getHeroResponsiveImageSources(slide);
          const resolvedObjectPosition =
            slide?.objectPosition ||
            (transition.fromSection === 'VEYN-OBJECTS' ? 'center' : undefined);
          return (
            <div key={`${slide?.id || 'outgoing'}-${idx}`} className="hero-transition-overlay__slide">
              <div className="hero-transition-overlay__frame">
                {desktopSources?.src && (
                  <picture className="hero-transition-overlay__picture">
                    {hasIndependentMobile && (
                      <source
                        media="(max-width: 767px)"
                        srcSet={mobileSources.srcSet || mobileSources.src}
                        sizes={mobileSources.sizes}
                        width={1080}
                        height={1920}
                      />
                    )}
                    <img
                      src={desktopSources.src}
                      srcSet={desktopSources.srcSet}
                      sizes={desktopSources.sizes}
                      alt=""
                      className="hero-transition-overlay__image"
                      style={resolvedObjectPosition ? { objectPosition: resolvedObjectPosition } : undefined}
                      width={1920}
                      height={1080}
                      loading="eager"
                      fetchPriority="high"
                      decoding="sync"
                    />
                  </picture>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
