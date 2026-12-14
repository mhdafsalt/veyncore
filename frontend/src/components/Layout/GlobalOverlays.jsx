'use client';

import React, { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useCart } from '@/context/CartContext';
import { useAuth } from '@/context/AuthContext';
import { syncNavigationPathname } from '@/lib/navigationIntroState';

const CartDrawer = dynamic(() => import('@/components/CartDrawer/CartDrawer'), {
  ssr: false,
});
const WhatsAppCheckoutModal = dynamic(
  () => import('@/components/Checkout/WhatsAppCheckoutModal'),
  { ssr: false }
);
const AuthModal = dynamic(() => import('@/components/Account/AuthModal'), {
  ssr: false,
});
const FloatingOfferWidget = dynamic(
  () => import('@/components/FloatingOffer/FloatingOfferWidget'),
  { ssr: false }
);

/**
 * Splits secondary overlays and modal CSS/JS out of initial FCP/LCP critical path.
 * Each overlay mounts cleanly on first open (or post-paint idle for FloatingOfferWidget)
 * and remains mounted afterward so open/close animations work uninterrupted.
 */
export default function GlobalOverlays() {
  const pathname = usePathname();
  syncNavigationPathname(pathname);
  const isAdminRoute = Boolean(pathname && pathname.startsWith('/admin'));

  const { isCartOpen, isCheckoutOpen } = useCart();
  const { isAuthModalOpen } = useAuth();

  const [hasCartOpened, setHasCartOpened] = useState(false);
  const [hasCheckoutOpened, setHasCheckoutOpened] = useState(false);
  const [hasAuthOpened, setHasAuthOpened] = useState(false);
  const [canMountOffer, setCanMountOffer] = useState(false);

  useEffect(() => {
    if (isCartOpen && !hasCartOpened) setHasCartOpened(true);
  }, [isCartOpen, hasCartOpened]);

  useEffect(() => {
    if (isCheckoutOpen && !hasCheckoutOpened) setHasCheckoutOpened(true);
  }, [isCheckoutOpen, hasCheckoutOpened]);

  useEffect(() => {
    if (isAuthModalOpen && !hasAuthOpened) setHasAuthOpened(true);
  }, [isAuthModalOpen, hasAuthOpened]);

  useEffect(() => {
    if (isAdminRoute || canMountOffer) return undefined;

    let mounted = false;
    const mount = () => {
      if (!mounted) {
        mounted = true;
        setCanMountOffer(true);
      }
    };

    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(mount, { timeout: 900 });
      return () => {
        mounted = true;
        if (typeof window.cancelIdleCallback === 'function') {
          window.cancelIdleCallback(idleId);
        }
      };
    }

    const timerId = setTimeout(mount, 250);
    return () => {
      mounted = true;
      clearTimeout(timerId);
    };
  }, [isAdminRoute, canMountOffer]);

  return (
    <>
      {hasCartOpened && <CartDrawer />}
      {hasCheckoutOpened && <WhatsAppCheckoutModal />}
      {hasAuthOpened && <AuthModal />}
      {!isAdminRoute && canMountOffer && <FloatingOfferWidget />}
    </>
  );
}
