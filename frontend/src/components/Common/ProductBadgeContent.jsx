'use client';

import React from 'react';

export const isNewProductBadge = (badge) =>
  typeof badge === 'string' && badge.trim().toUpperCase() === 'NEW';

/**
 * 4-point sparkle star icon displayed on the left side of NEW product badges.
 */
export function FourPointStarIcon({
  size = 11,
  className = 'product-badge__new-star',
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      style={{ flexShrink: 0, display: 'block' }}
    >
      <path d="M12 0C12.35 9.2 14.8 11.65 24 12C14.8 12.35 12.35 14.8 12 24C11.65 14.8 9.2 12.35 0 12C9.2 11.65 11.65 9.2 12 0Z" />
    </svg>
  );
}

/**
 * 5-point star icon preserved for SALE and legacy gallery badges.
 */
export function FivePointSaleStarIcon({
  size = 10,
  className = '',
}) {
  return (
    <svg
      className={className || undefined}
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
 * Shared badge inner content: renders a crisp white 4-point star on the left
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
  const isNew = upper === 'NEW';
  const isSale = upper === 'SALE';

  return (
    <>
      {isNew && <FourPointStarIcon size={newIconSize} />}
      {!isNew && isSale && (
        <FivePointSaleStarIcon
          size={saleIconSize}
          className={showStarForOther ? otherIconClassName : ''}
        />
      )}
      {!isNew && !isSale && showStarForOther && (
        <FivePointSaleStarIcon size={saleIconSize} className={otherIconClassName} />
      )}
      <span>{badge}</span>
    </>
  );
}
