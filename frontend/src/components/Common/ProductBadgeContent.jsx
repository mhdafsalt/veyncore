'use client';

import React from 'react';
import './ProductBadgeContent.css';

export const isNewProductBadge = (badge) =>
  typeof badge === 'string' && badge.trim().toUpperCase() === 'NEW';

/**
 * Official VEYNCORE 6-point asterisk star icon displayed on the left side of NEW product badges.
 */
export function VeyncoreStarIcon({
  size = 11,
  className = 'product-badge__new-star',
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="1915 1290 186 185"
      fill="currentColor"
      aria-hidden="true"
      style={{ flexShrink: 0, display: 'block' }}
    >
      <path d="M1988.36,1349.48v-51.33h40.33c-.75,16.42-1.5,32.82-2.37,51.9l45.29-28.53,20.93,36.09-47.65,24.87,47.45,24.78-20.82,36-44.15-28.14V1467h-38.53v-52l-44.34,28.38L1923.22,1407l47.93-24.27-47.65-25.06c7.15-12.46,13.62-23.72,20.8-36.24Z" />
    </svg>
  );
}

export const FourPointStarIcon = VeyncoreStarIcon;

/**
 * 5-point star icon preserved for SALE and legacy gallery badges.
 */
export function FivePointSaleStarIcon({
  size = 10,
  className = 'product-badge__sale-star',
}) {
  return (
    <svg
      className={className || 'product-badge__sale-star'}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      style={{ flexShrink: 0, display: 'block' }}
    >
      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
    </svg>
  );
}

/**
 * Shared badge inner content: renders the white VEYNCORE 6-point star on the left
 * exclusively for NEW badges, preserves the 5-point star for SALE (and optional
 * other gallery badges), and leaves other labels unchanged.
 */
export default function ProductBadgeContent({
  badge,
  newIconSize = 11,
  saleIconSize = 10,
  showStarForOther = false,
  otherIconClassName = '',
}) {
  if (!badge) return null;

  const trimmed = String(badge).trim();
  const upper = trimmed.toUpperCase();
  const isSoldOut = upper === 'SOLD OUT';
  const isNew = upper === 'NEW';
  const isSale = upper === 'SALE';

  return (
    <>
      {!isSoldOut && isNew && <VeyncoreStarIcon size={newIconSize} />}
      {!isSoldOut && !isNew && isSale && (
        <FivePointSaleStarIcon
          size={saleIconSize}
          className={showStarForOther && otherIconClassName ? otherIconClassName : 'product-badge__sale-star'}
        />
      )}
      {!isSoldOut && !isNew && !isSale && showStarForOther && (
        <FivePointSaleStarIcon
          size={saleIconSize}
          className={otherIconClassName || 'product-badge__sale-star'}
        />
      )}
      <span className="product-badge__label">{badge}</span>
    </>
  );
}
