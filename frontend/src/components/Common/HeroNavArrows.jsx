'use client';

import React from 'react';
import './HeroNavArrows.css';

const ARROW_DIRECTIONS = [
  {
    key: 'prev',
    modifier: 'hero-nav-arrow--prev',
    points: '15 19 8 12 15 5',
    labelVerb: 'Previous',
  },
  {
    key: 'next',
    modifier: 'hero-nav-arrow--next',
    points: '9 19 16 12 9 5',
    labelVerb: 'Next',
  },
];

/**
 * Subtle desktop/laptop-only previous and next chevron controls for Hero carousels.
 * Automatically hidden on tablet/mobile and whenever there is at most one slide.
 */
export default function HeroNavArrows({
  slideCount = 0,
  onPrev,
  onNext,
  onWarmAdjacent,
  onHoverChange,
  sectionLabel = 'hero',
}) {
  if (slideCount <= 1) {
    return null;
  }

  const handleMouseEnter = () => {
    if (typeof onWarmAdjacent === 'function') onWarmAdjacent();
    if (typeof onHoverChange === 'function') onHoverChange(true);
  };

  const handleMouseLeave = () => {
    if (typeof onHoverChange === 'function') onHoverChange(false);
  };

  const stopBubble = (e) => {
    e.stopPropagation();
  };

  return (
    <>
      {ARROW_DIRECTIONS.map((dir) => {
        const handler = dir.key === 'prev' ? onPrev : onNext;
        return (
          <button
            key={dir.key}
            type="button"
            className={`hero-nav-arrow ${dir.modifier}`}
            aria-label={`${dir.labelVerb} ${sectionLabel} slide`}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
            onMouseDown={stopBubble}
            onTouchStart={stopBubble}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (typeof handler === 'function') handler();
            }}
          >
            <svg
              className="hero-nav-arrow__icon"
              viewBox="0 0 24 24"
              width="24"
              height="24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points={dir.points} />
            </svg>
          </button>
        );
      })}
    </>
  );
}
