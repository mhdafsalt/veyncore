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
    if (isAdminRoute || canMountOffer || typeof window === 'undefined') return undefined;

    let mounted = false;
    let fallbackTimer = null;
    let deferTimer = null;
    let idleId = null;

    const commitMount = () => {
      if (mounted) return;
      mounted = true;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      if (deferTimer) clearTimeout(deferTimer);
      setCanMountOffer(true);
    };

    const scheduleAfterGesture = () => {
      if (mounted) return;
      window.removeEventListener('scroll', scheduleAfterGesture);
      window.removeEventListener('pointerdown', scheduleAfterGesture);
      window.removeEventListener('touchstart', scheduleAfterGesture);
      window.removeEventListener('keydown', scheduleAfterGesture);

      // Defer chunk load + mount briefly so active mobile touch scroll completes unblocked
      deferTimer = setTimeout(() => {
        if (typeof window.requestIdleCallback === 'function') {
          idleId = window.requestIdleCallback(commitMount, { timeout: 1200 });
        } else {
          commitMount();
        }
      }, 450);
    };

    window.addEventListener('scroll', scheduleAfterGesture, { passive: true, once: true });
    window.addEventListener('pointerdown', scheduleAfterGesture, { passive: true, once: true });
    window.addEventListener('touchstart', scheduleAfterGesture, { passive: true, once: true });
    window.addEventListener('keydown', scheduleAfterGesture, { passive: true, once: true });
    fallbackTimer = setTimeout(commitMount, 5500);

    return () => {
      mounted = true;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      if (deferTimer) clearTimeout(deferTimer);
      if (idleId !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
      window.removeEventListener('scroll', scheduleAfterGesture);
      window.removeEventListener('pointerdown', scheduleAfterGesture);
      window.removeEventListener('touchstart', scheduleAfterGesture);
      window.removeEventListener('keydown', scheduleAfterGesture);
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
