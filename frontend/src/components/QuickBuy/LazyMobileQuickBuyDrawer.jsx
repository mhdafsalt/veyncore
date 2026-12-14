'use client';

import React, { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';

const DynamicMobileQuickBuyDrawer = dynamic(
  () => import('@/components/QuickBuy/MobileQuickBuyDrawer'),
  { ssr: false }
);

/**
 * Defers downloading Quick Buy drawer JS/CSS until first mobile Quick Buy trigger.
 * Keeps drawer mounted once opened so close slide-down transition completes smoothly.
 */
export default function LazyMobileQuickBuyDrawer({ isOpen, onClose, product }) {
  const [hasOpened, setHasOpened] = useState(Boolean(isOpen));

  useEffect(() => {
    if (isOpen && !hasOpened) {
      setHasOpened(true);
    }
  }, [isOpen, hasOpened]);

  if (!hasOpened) return null;

  return <DynamicMobileQuickBuyDrawer isOpen={isOpen} onClose={onClose} product={product} />;
}
