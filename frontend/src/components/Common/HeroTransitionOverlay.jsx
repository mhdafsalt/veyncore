'use client';

import React from 'react';
import { buildHeroImageSources } from '@/lib/siteContentCache';
import { completeCategoryHeroTransitionOnEnd } from '@/lib/categoryHeroTransition';
import './HeroTransitionOverlay.css';

/**
 * Renders the outgoing Hero's visible slides on top of the incoming Hero slot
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
        if (e.propertyName === 'opacity' && transition.isCrossfading) {
          completeCategoryHeroTransitionOnEnd(transition.id);
        }
      }}
    >
      <div className="hero-transition-overlay__track">
        {transition.outgoingSlides.map((slide, idx) => {
          const { src, srcSet, sizes } = buildHeroImageSources(slide?.image);
          return (
            <div key={`${slide?.id || 'outgoing'}-${idx}`} className="hero-transition-overlay__slide">
              <div className="hero-transition-overlay__frame">
                {src && (
                  <img
                    src={src}
                    srcSet={srcSet}
                    sizes={sizes}
                    alt=""
                    className="hero-transition-overlay__image"
                    width={341}
                    height={405}
                    loading="eager"
                    decoding="sync"
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
