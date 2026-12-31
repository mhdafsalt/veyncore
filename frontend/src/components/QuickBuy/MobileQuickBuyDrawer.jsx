'use client';

import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { FaWhatsapp } from 'react-icons/fa';
import { useCart } from '@/context/CartContext';
import { API_BASE_URL } from '@/lib/constants';
import { parseNumericPrice } from '@/lib/priceUtils';
import { optimizeImageUrl } from '@/lib/imageUtils';
import { getCachedProduct, setCachedProduct } from '@/lib/productCache';
import {
  computeInventorySummary,
  getProductDisplaySizes,
  getSizeInventoryStatus,
  getFirstAvailableSize,
  getColorVariants,
  getFirstAvailableColor,
  resolveColorVariant,
  buildCartItemFromVariantStatus,
  buildCartLineId,
} from '@/lib/inventoryUtils';
import {
  isShadesProduct,
  getEnabledShadesAccessories,
  clampAccessoryQuantitiesMap,
  resolveSelectedAccessoriesFromQuantities,
} from '@/lib/shadesAccessories';
import './MobileQuickBuyDrawer.css';

/**
 * Format price for clean display (e.g. Rs. 1,299.00)
 */
function formatPriceText(val) {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number') {
    return `Rs. ${val.toLocaleString('en-IN')}.00`;
  }
  return String(val).replace(/Rs\.\s*/g, 'Rs.\u00A0');
}

/**
 * Formats remaining Launch Sale duration as "X DAYS Y HOURS Z MINUTES"
 */
function formatModalLaunchSaleCountdown(remainingMs) {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return null;
  const totalMinutes = Math.max(1, Math.floor(remainingMs / 60000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  const dayLabel = days === 1 ? 'DAY' : 'DAYS';
  const hourLabel = hours === 1 ? 'HOUR' : 'HOURS';
  const minuteLabel = minutes === 1 ? 'MINUTE' : 'MINUTES';
  return `${days} ${dayLabel} ${hours} ${hourLabel} ${minutes} ${minuteLabel}`;
}

function mergeFreshProductSnapshot(baseProduct, freshProduct) {
  if (!freshProduct || typeof freshProduct !== 'object') return baseProduct;
  return {
    ...baseProduct,
    ...freshProduct,
    id: freshProduct._id || freshProduct.id || baseProduct?.id,
    // Keep sale discount price if drawer was launched from LaunchSale card
    price: baseProduct?.discountPercentage ? baseProduct.price : (freshProduct.price ?? baseProduct?.price),
    comparePrice: baseProduct?.discountPercentage
      ? baseProduct.comparePrice
      : (freshProduct.comparePrice ?? baseProduct?.comparePrice),
  };
}

export default function MobileQuickBuyDrawer({ isOpen, onClose, product }) {
  const { addItem, openCart, openCheckout, cartItems } = useCart();
  const [mounted, setMounted] = useState(false);
  const [isRendered, setIsRendered] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [displayProduct, setDisplayProduct] = useState(null);
  const [liveProduct, setLiveProduct] = useState(null);
  const [selectedColorId, setSelectedColorId] = useState('');
  const [selectedSize, setSelectedSize] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [accessoryQuantities, setAccessoryQuantities] = useState({});
  const [stockFeedback, setStockFeedback] = useState('');
  const [isValidatingStock, setIsValidatingStock] = useState(false);
  const [modalNowMs, setModalNowMs] = useState(() => Date.now());

  const closeTimerRef = useRef(null);
  const rafRef = useRef({ raf1: null, raf2: null });
  const productRef = useRef(product);
  productRef.current = product;
  const revalidatingRef = useRef(false);
  const productIdentity = product ? String(product._id || product.id || product.handle || '') : '';

  // SSR portal mount check
  useEffect(() => {
    setMounted(true);
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      if (rafRef.current.raf1) cancelAnimationFrame(rafRef.current.raf1);
      if (rafRef.current.raf2) cancelAnimationFrame(rafRef.current.raf2);
    };
  }, []);

  // Synchronously prepare product data before first paint when opening so
  // frame 1 of the slide-up animation already has pills, prices, and image ready.
  useLayoutEffect(() => {
    const openingProduct = productRef.current;
    if (isOpen && openingProduct) {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      if (rafRef.current.raf1) cancelAnimationFrame(rafRef.current.raf1);
      if (rafRef.current.raf2) cancelAnimationFrame(rafRef.current.raf2);

      const defCol = getFirstAvailableColor(openingProduct);
      setDisplayProduct(openingProduct);
      setLiveProduct(null);
      setSelectedColorId(defCol?.colorId || '');
      setSelectedSize(getFirstAvailableSize(openingProduct, defCol?.colorId || null) || '');
      setQuantity(1);
      setAccessoryQuantities({});
      setStockFeedback('');
      setIsValidatingStock(false);
      revalidatingRef.current = false;
      setIsRendered(true);

      rafRef.current.raf1 = requestAnimationFrame(() => {
        rafRef.current.raf2 = requestAnimationFrame(() => {
          setIsVisible(true);
        });
      });
      return;
    }

    setIsVisible(false);
  }, [isOpen, productIdentity]);

  // Fallback unmount timer after close transition finishes (handles reduced-motion/hidden tabs)
  useEffect(() => {
    if (isOpen || !isRendered) return undefined;
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setIsRendered(false);
      setDisplayProduct(null);
      setLiveProduct(null);
    }, 280);

    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [isOpen, isRendered]);

  // Silently fetch live inventory when Quick Buy opens so stock counts are always current
  useEffect(() => {
    const openProduct = productRef.current;
    if (!isOpen || !openProduct) {
      return undefined;
    }

    const lookup = openProduct.handle || openProduct._id || openProduct.id;
    if (!lookup) {
      return undefined;
    }

    const cached = getCachedProduct(lookup);
    if (cached && cached.sizeVariants) {
      setLiveProduct({
        ...openProduct,
        ...cached,
        id: cached._id || cached.id || openProduct?.id,
        price: openProduct.discountPercentage ? openProduct.price : (cached.price ?? openProduct.price),
        comparePrice: openProduct.discountPercentage
          ? openProduct.comparePrice
          : (cached.comparePrice ?? openProduct.comparePrice),
      });
    }

    let isMounted = true;
    const controller = new AbortController();

    fetch(`${API_BASE_URL}/api/products/${encodeURIComponent(lookup)}`, {
      signal: controller.signal,
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!isMounted || !json?.success || !json?.data) return;
        const fresh = json.data;
        setCachedProduct(lookup, fresh);
        setLiveProduct(mergeFreshProductSnapshot(openProduct, fresh));
      })
      .catch(() => {});

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [isOpen, productIdentity]);

  const activeProduct = liveProduct || displayProduct || (isOpen ? product : null);

  // Resolve active Launch Sale timing when Quick Buy is opened for a Launch Sale item
  const activeLaunchSaleTiming = useMemo(() => {
    if (!product?.activeLaunchSale?.endDateTime || !activeProduct) return null;
    const candidate = Object.prototype.hasOwnProperty.call(activeProduct, 'activeLaunchSale')
      ? activeProduct.activeLaunchSale
      : product.activeLaunchSale;
    if (!candidate || typeof candidate !== 'object') return null;
    if (candidate.status && candidate.status !== 'active') return null;
    if (!candidate.endDateTime) return null;
    const endMs = Date.parse(candidate.endDateTime);
    if (!Number.isFinite(endMs)) return null;
    const startMs = candidate.startDateTime ? Date.parse(candidate.startDateTime) : null;
    return {
      startMs: Number.isFinite(startMs) ? startMs : null,
      endMs,
    };
  }, [product, activeProduct]);

  useEffect(() => {
    if (!isOpen || !activeLaunchSaleTiming?.endMs) return undefined;
    const now = Date.now();
    setModalNowMs(now);
    const remaining = activeLaunchSaleTiming.endMs - now;
    if (remaining <= 0) return undefined;

    const minuteInterval = setInterval(() => {
      setModalNowMs(Date.now());
    }, 60000);

    let expiryTimeout = null;
    if (remaining < 60000) {
      expiryTimeout = setTimeout(() => {
        setModalNowMs(Date.now());
      }, remaining + 50);
    }

    return () => {
      clearInterval(minuteInterval);
      if (expiryTimeout) clearTimeout(expiryTimeout);
    };
  }, [isOpen, activeLaunchSaleTiming]);

  const launchSaleCountdownText = useMemo(() => {
    if (!activeLaunchSaleTiming) return null;
    if (activeLaunchSaleTiming.startMs && modalNowMs < activeLaunchSaleTiming.startMs) {
      return null;
    }
    const remainingMs = activeLaunchSaleTiming.endMs - modalNowMs;
    return formatModalLaunchSaleCountdown(remainingMs);
  }, [activeLaunchSaleTiming, modalNowMs]);

  const activeColors = useMemo(
    () => (activeProduct ? getColorVariants(activeProduct, { includeInactive: false }) : []),
    [activeProduct]
  );
  const hasColorVariants = activeColors.length > 0;
  const selectedColorObj = useMemo(() => {
    if (!hasColorVariants) return null;
    return (
      resolveColorVariant(activeProduct, selectedColorId) ||
      getFirstAvailableColor(activeProduct) ||
      activeColors[0]
    );
  }, [hasColorVariants, activeProduct, selectedColorId, activeColors]);
  const activeColorRef = selectedColorObj?.colorId || null;

  const sizes = useMemo(() => {
    if (!activeProduct) return [];
    return getProductDisplaySizes(activeProduct, activeColorRef);
  }, [activeProduct, activeColorRef]);

  const inventorySummary = useMemo(() => {
    if (!activeProduct) {
      return { inventoryMode: 'legacy', inStock: false, totalAvailableStock: 0, variants: [] };
    }
    return computeInventorySummary(activeProduct);
  }, [activeProduct]);

  const isProductSoldOut = useMemo(() => {
    if (!activeProduct) return true;
    return !inventorySummary.inStock || inventorySummary.totalAvailableStock <= 0;
  }, [activeProduct, inventorySummary]);

  const isSelectedColorSoldOut = useMemo(() => {
    if (!activeProduct) return true;
    if (isProductSoldOut) return true;
    if (!sizes || sizes.length === 0) return true;
    return sizes.every((s) => !getSizeInventoryStatus(activeProduct, s, activeColorRef).canPurchase);
  }, [activeProduct, isProductSoldOut, sizes, activeColorRef]);

  const isAllSoldOut = isProductSoldOut || isSelectedColorSoldOut;

  const selectedSizeStatus = useMemo(() => {
    if (!activeProduct || !selectedSize) return null;
    return getSizeInventoryStatus(activeProduct, selectedSize, activeColorRef);
  }, [activeProduct, selectedSize, activeColorRef]);

  const maxSelectableQty =
    selectedSizeStatus && selectedSizeStatus.canPurchase ? selectedSizeStatus.availableStock : 0;

  const isShades = useMemo(() => isShadesProduct(activeProduct), [activeProduct]);
  const enabledShadesAccessories = useMemo(
    () => getEnabledShadesAccessories(activeProduct),
    [activeProduct]
  );
  const { selectedAccessories, accessoriesTotal } = useMemo(
    () => resolveSelectedAccessoriesFromQuantities(activeProduct, accessoryQuantities, quantity),
    [activeProduct, accessoryQuantities, quantity]
  );

  // Reset state safely if live stock update changes availability
  useEffect(() => {
    if (!isOpen || !activeProduct) return;
    const currentStatus = selectedSize
      ? getSizeInventoryStatus(activeProduct, selectedSize, activeColorRef)
      : null;
    if (!selectedSize || !currentStatus?.canPurchase) {
      const nextAvailSize = getFirstAvailableSize(activeProduct, activeColorRef) || '';
      if (nextAvailSize !== selectedSize) {
        setSelectedSize(nextAvailSize);
      }
      setQuantity(1);
      setAccessoryQuantities((prev) => clampAccessoryQuantitiesMap(prev, 1));
      return;
    }
    const maxQty = currentStatus.availableStock;
    setQuantity((prev) => {
      const clamped = Math.max(1, Math.min(prev, maxQty));
      setAccessoryQuantities((prevAcc) => clampAccessoryQuantitiesMap(prevAcc, clamped));
      return clamped;
    });
  }, [isOpen, activeProduct, selectedSize, activeColorRef]);

  // Lock body scroll while drawer is open
  useEffect(() => {
    if (isOpen) {
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = prevOverflow;
      };
    }
  }, [isOpen]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!mounted || !isRendered || !activeProduct) return null;

  const images =
    hasColorVariants &&
    selectedColorObj &&
    Array.isArray(selectedColorObj.images) &&
    selectedColorObj.images.length > 0
      ? selectedColorObj.images
      : activeProduct.images && activeProduct.images.length > 0
      ? activeProduct.images
      : [activeProduct.image || activeProduct.thumbnail || '/images/products/artic-blue-wide.jpg'];
  const thumbnail = images[0] || activeProduct.thumbnail;

  const salePriceDisplay = formatPriceText(activeProduct.price ?? activeProduct.salePrice ?? 1299);
  const regularPriceDisplay = formatPriceText(
    activeProduct.comparePrice ?? activeProduct.regularPrice ?? activeProduct.compareAtPrice ?? null
  );

  const numSalePrice = parseNumericPrice(activeProduct.price ?? activeProduct.salePrice ?? 1299);
  const numRegularPrice =
    activeProduct.comparePrice || activeProduct.regularPrice || activeProduct.compareAtPrice
      ? parseNumericPrice(
          activeProduct.comparePrice ?? activeProduct.regularPrice ?? activeProduct.compareAtPrice
        )
      : null;

  const isObject = Boolean(
    activeProduct.isObject || activeProduct.category === 'VEYN-OBJECTS'
  );

  const baseTotalPrice = numSalePrice * quantity;
  const finalTotalPrice = baseTotalPrice + accessoriesTotal;

  const handleQtyDecrease = () => {
    setStockFeedback('');
    const nextQty = quantity > 1 ? quantity - 1 : 1;
    setQuantity(nextQty);
    setAccessoryQuantities((prev) => clampAccessoryQuantitiesMap(prev, nextQty));
  };

  const handleQtyIncrease = () => {
    if (isAllSoldOut || !selectedSizeStatus?.canPurchase) {
      setStockFeedback('Selected size is currently sold out.');
      return;
    }
    if (quantity >= maxSelectableQty) {
      setStockFeedback(`Only ${maxSelectableQty} unit(s) available for size ${selectedSize}.`);
      setQuantity(maxSelectableQty);
      setAccessoryQuantities((prev) => clampAccessoryQuantitiesMap(prev, maxSelectableQty));
      return;
    }
    setStockFeedback('');
    setQuantity((q) => Math.min(maxSelectableQty, q + 1));
  };

  const handleAccessoryQuantityChange = (accKey, delta) => {
    if (isAllSoldOut || !selectedSizeStatus?.canPurchase) return;
    setAccessoryQuantities((prev) => {
      const currentQty = Math.max(0, Math.floor(Number(prev?.[accKey]) || 0));
      const maxAllowed = Math.max(1, quantity);
      const nextQty = Math.min(maxAllowed, Math.max(0, currentQty + delta));
      if (nextQty === currentQty) return prev;
      const updated = { ...prev };
      if (nextQty === 0) {
        delete updated[accKey];
      } else {
        updated[accKey] = nextQty;
      }
      return updated;
    });
  };

  const revalidateLiveInventory = async (targetSize, targetColorId) => {
    const baseProd = productRef.current || activeProduct;
    let resolvedProduct = activeProduct;
    const lookup = baseProd?.handle || baseProd?._id || baseProd?.id;

    if (lookup) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);
      try {
        const res = await fetch(`${API_BASE_URL}/api/products/${encodeURIComponent(lookup)}`, {
          signal: controller.signal,
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        if (res.ok) {
          const json = await res.json();
          if (json?.success && json?.data) {
            setCachedProduct(lookup, json.data);
            resolvedProduct = mergeFreshProductSnapshot(baseProd, json.data);
            setLiveProduct(resolvedProduct);
          }
        }
      } catch {
        // Fallback to active client product snapshot; backend order validation still protects stock
      } finally {
        clearTimeout(timeoutId);
      }
    }

    const freshSummary = computeInventorySummary(resolvedProduct);
    const freshColors = getColorVariants(resolvedProduct, { includeInactive: false });
    const freshColorObj =
      freshColors.length > 0
        ? resolveColorVariant(resolvedProduct, targetColorId) ||
          getFirstAvailableColor(resolvedProduct) ||
          freshColors[0]
        : null;
    const freshColorRef = freshColorObj?.colorId || null;
    const freshSizes = getProductDisplaySizes(resolvedProduct, freshColorRef);
    const freshProductOut = !freshSummary.inStock || freshSummary.totalAvailableStock <= 0;
    const freshColorOut =
      freshProductOut ||
      freshSizes.length === 0 ||
      freshSizes.every((s) => !getSizeInventoryStatus(resolvedProduct, s, freshColorRef).canPurchase);
    const freshSizeStatus = targetSize
      ? getSizeInventoryStatus(resolvedProduct, targetSize, freshColorRef)
      : null;

    return {
      product: resolvedProduct,
      colorObj: freshColorObj,
      sizeStatus: freshSizeStatus,
      isProductOut: freshProductOut,
      isColorOut: freshColorOut,
    };
  };

  const handleAddToCart = async (e) => {
    e.preventDefault();
    e.stopPropagation();

    if (revalidatingRef.current) return;

    if (isAllSoldOut || !selectedSize || !selectedSizeStatus?.canPurchase) {
      setStockFeedback(
        selectedSize
          ? `${selectedColorObj ? `${selectedColorObj.name} / ` : ''}Size ${selectedSize} is currently sold out.`
          : 'This item is currently sold out.'
      );
      return;
    }

    revalidatingRef.current = true;
    setIsValidatingStock(true);
    try {
      const latest = await revalidateLiveInventory(selectedSize, activeColorRef);
      const latestStatus = latest.sizeStatus;

      if (latest.isProductOut || latest.isColorOut || !latestStatus?.canPurchase) {
        setStockFeedback(
          latest.isProductOut
            ? 'This item is currently sold out.'
            : latest.isColorOut
            ? `${latest.colorObj?.name || 'Selected color'} is currently sold out.`
            : `${latest.colorObj ? `${latest.colorObj.name} / ` : ''}Size ${selectedSize} just sold out. Please select an available size.`
        );
        return;
      }

      const avail = latestStatus.availableStock;
      if (quantity > avail) {
        const clampedAvail = Math.max(1, avail);
        setQuantity(clampedAvail);
        setAccessoryQuantities((prev) => clampAccessoryQuantitiesMap(prev, clampedAvail));
        setStockFeedback(`Only ${avail} unit(s) available for size ${selectedSize}.`);
        return;
      }

      const prodKey = latest.product._id || latest.product.id || latest.product.handle;
      const compositeId = buildCartLineId(prodKey, {
        colorId: latest.colorObj?.colorId || '',
        colorName: latest.colorObj?.name || '',
        size: selectedSize,
        selectedAccessories,
      });
      const existingCartItem = (cartItems || []).find((c) => c.id === compositeId);
      const alreadyInCart = existingCartItem ? Number(existingCartItem.quantity) || 0 : 0;
      const variantLabel = `${latest.colorObj ? `${latest.colorObj.name} / ` : ''}Size ${selectedSize}`;

      if (alreadyInCart + quantity > avail) {
        const remaining = Math.max(0, avail - alreadyInCart);
        setStockFeedback(
          remaining === 0
            ? `You already have all ${avail} available unit(s) of ${variantLabel} in your cart.`
            : `Only ${avail} unit(s) available for ${variantLabel} (${alreadyInCart} already in cart).`
        );
        return;
      }

      const addQty = Math.min(quantity, avail);
      const {
        selectedAccessories: clampedAccessories,
        accessoriesTotal: clampedAccTotal,
      } = resolveSelectedAccessoriesFromQuantities(latest.product, accessoryQuantities, addQty);
      const lineItemTotal = numSalePrice * addQty + clampedAccTotal;

      const addResult = addItem(
        buildCartItemFromVariantStatus(latest.product, latestStatus, selectedSize, {
          price: numSalePrice,
          basePrice: numSalePrice,
          accessoriesTotal: clampedAccTotal,
          selectedAccessories: clampedAccessories,
          itemTotal: lineItemTotal,
          comparePrice: numRegularPrice,
          image: thumbnail,
          quantity: addQty,
        })
      );

      if (addResult && addResult.ok === false && addResult.message) {
        setStockFeedback(addResult.message);
        return;
      }

      setStockFeedback('');
      onClose();
      openCart();
    } finally {
      revalidatingRef.current = false;
      setIsValidatingStock(false);
    }
  };

  // Direct WhatsApp Order - Opens Delivery Details checkout modal
  const handleDirectWhatsAppClick = async (e) => {
    e.preventDefault();
    if (revalidatingRef.current) return;

    if (isAllSoldOut || !selectedSize || !selectedSizeStatus?.canPurchase) {
      setStockFeedback(
        selectedSize
          ? `${selectedColorObj ? `${selectedColorObj.name} / ` : ''}Size ${selectedSize} is currently sold out.`
          : 'This item is currently sold out.'
      );
      return;
    }

    revalidatingRef.current = true;
    setIsValidatingStock(true);
    try {
      const latest = await revalidateLiveInventory(selectedSize, activeColorRef);
      const latestStatus = latest.sizeStatus;

      if (latest.isProductOut || latest.isColorOut || !latestStatus?.canPurchase) {
        setStockFeedback(
          latest.isProductOut
            ? 'This item is currently sold out.'
            : latest.isColorOut
            ? `${latest.colorObj?.name || 'Selected color'} is currently sold out.`
            : `${latest.colorObj ? `${latest.colorObj.name} / ` : ''}Size ${selectedSize} just sold out. Please select an available size.`
        );
        return;
      }

      const avail = latestStatus.availableStock;
      if (quantity > avail) {
        const clampedAvail = Math.max(1, avail);
        setQuantity(clampedAvail);
        setAccessoryQuantities((prev) => clampAccessoryQuantitiesMap(prev, clampedAvail));
        setStockFeedback(`Only ${avail} unit(s) available for size ${selectedSize}.`);
        return;
      }

      const orderQty = Math.min(quantity, avail);
      const {
        selectedAccessories: clampedAccessories,
        accessoriesTotal: clampedAccTotal,
      } = resolveSelectedAccessoriesFromQuantities(latest.product, accessoryQuantities, orderQty);
      const lineItemTotal = numSalePrice * orderQty + clampedAccTotal;

      const productUrl =
        typeof window !== 'undefined'
          ? `${window.location.origin}/products/${latest.product?.handle || latest.product?.id}`
          : '';

      setStockFeedback('');
      onClose();
      if (openCheckout) {
        openCheckout(
          [
            buildCartItemFromVariantStatus(latest.product, latestStatus, selectedSize, {
              price: numSalePrice,
              basePrice: numSalePrice,
              accessoriesTotal: clampedAccTotal,
              selectedAccessories: clampedAccessories,
              itemTotal: lineItemTotal,
              comparePrice: numRegularPrice,
              image: thumbnail,
              quantity: orderQty,
              url: productUrl,
            }),
          ],
          'quick_buy'
        );
      }
    } finally {
      revalidatingRef.current = false;
      setIsValidatingStock(false);
    }
  };

  const handleDrawerTransitionEnd = (e) => {
    if (e.target === e.currentTarget && e.propertyName === 'transform' && !isOpen) {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setIsRendered(false);
      setDisplayProduct(null);
      setLiveProduct(null);
    }
  };

  const handleDismiss = () => {
    if (!isOpen) return;
    onClose();
  };

  const content = (
    <div
      className={`mobile-quick-buy ${isVisible ? 'mobile-quick-buy--open' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Quick Buy"
    >
      {/* Dimmed backdrop */}
      <div
        className="mobile-quick-buy__backdrop"
        onClick={handleDismiss}
        aria-hidden="true"
      />

      {/* Slide-up Bottom Sheet Drawer */}
      <div
        className="mobile-quick-buy__drawer"
        onClick={(e) => e.stopPropagation()}
        onTransitionEnd={handleDrawerTransitionEnd}
      >
        {/* Drawer Pull Handle / Indicator */}
        <div className="mobile-quick-buy__handle" />

        {/* Header: Product Thumbnail + Title + Price + Close Button */}
        <div className="mobile-quick-buy__header">
          <div className="mobile-quick-buy__thumbnail-wrapper">
            <img
              src={optimizeImageUrl(thumbnail, 240)}
              alt={activeProduct.title}
              className="mobile-quick-buy__thumbnail"
              loading="eager"
              decoding="async"
            />
          </div>

          <div className="mobile-quick-buy__meta">
            <h3 className="mobile-quick-buy__title">{activeProduct.title}</h3>
            <div className="mobile-quick-buy__pricing">
              <span className="mobile-quick-buy__sale-price">{salePriceDisplay}</span>
              {regularPriceDisplay && (
                <span className="mobile-quick-buy__regular-price">{regularPriceDisplay}</span>
              )}
            </div>
          </div>

          <button
            type="button"
            className="mobile-quick-buy__close-btn"
            onClick={handleDismiss}
            aria-label="Close"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* Launch Sale Countdown Notice (Active Launch Sale products only) */}
        {launchSaleCountdownText && (
          <div className="mobile-quick-buy__sale-countdown" aria-live="polite">
            <span className="mobile-quick-buy__sale-countdown-dot" aria-hidden="true" />
            <div className="mobile-quick-buy__sale-countdown-content">
              <span className="mobile-quick-buy__sale-countdown-label">LAUNCH SALE ENDS IN</span>
              <span className="mobile-quick-buy__sale-countdown-value">{launchSaleCountdownText}</span>
            </div>
          </div>
        )}

        {/* Color Selection Section (when colorVariants configured) */}
        {hasColorVariants && (
          <div className="mobile-quick-buy__color-section">
            <div className="mobile-quick-buy__size-header">
              <label className="mobile-quick-buy__size-label">
                <span>Color:</span>{' '}
                <strong className="mobile-quick-buy__selected-value">
                  {selectedColorObj?.name || 'Select'}
                </strong>
                {isSelectedColorSoldOut && (
                  <span className="mobile-quick-buy__color-soldout-tag">SOLD OUT</span>
                )}
              </label>
            </div>
            <div className="mobile-quick-buy__color-list" role="radiogroup" aria-label="Select color">
              {activeColors.map((col) => {
                const isSelected = selectedColorObj?.colorId === col.colorId;
                const colorOut = col.totalAvailableStock <= 0;
                return (
                  <button
                    key={col.colorId}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    className={`mobile-quick-buy__color-pill ${
                      isSelected ? 'mobile-quick-buy__color-pill--selected' : ''
                    } ${colorOut ? 'mobile-quick-buy__color-pill--sold-out' : ''}`}
                    onClick={() => {
                      setSelectedColorId(col.colorId);
                      setStockFeedback('');
                      const stillOk =
                        selectedSize &&
                        getSizeInventoryStatus(activeProduct, selectedSize, col.colorId).canPurchase;
                      if (!stillOk) {
                        setSelectedSize(getFirstAvailableSize(activeProduct, col.colorId) || '');
                      }
                      setQuantity(1);
                      setAccessoryQuantities((prev) => clampAccessoryQuantitiesMap(prev, 1));
                    }}
                  >
                    <span
                      className="mobile-quick-buy__color-dot"
                      style={{ backgroundColor: col.hex || '#111827' }}
                      aria-hidden="true"
                    />
                    <span className="mobile-quick-buy__color-pill-name">{col.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Size Selection Section */}
        <div className="mobile-quick-buy__size-section">
          <div className="mobile-quick-buy__size-header">
            <label className="mobile-quick-buy__size-label">
              <span>Size:</span>{' '}
              <strong className="mobile-quick-buy__selected-value">
                {isAllSoldOut ? 'SOLD OUT' : selectedSize || '—'}
              </strong>
            </label>
            {!isAllSoldOut && selectedSizeStatus?.canPurchase && selectedSizeStatus.availableStock <= 5 && (
              <span className="mobile-quick-buy__low-stock">
                Only {selectedSizeStatus.availableStock} left
              </span>
            )}
          </div>

          <div className="mobile-quick-buy__size-list" role="radiogroup" aria-label="Select size">
            {sizes.map((size) => {
              const sizeStatus = getSizeInventoryStatus(activeProduct, size, activeColorRef);
              const isSizeSoldOut = !sizeStatus.canPurchase;
              const isSelected = !isSizeSoldOut && selectedSize === size;
              return (
                <button
                  key={size}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  aria-disabled={isSizeSoldOut}
                  disabled={isSizeSoldOut}
                  tabIndex={isSizeSoldOut ? -1 : 0}
                  className={`mobile-quick-buy__size-pill ${
                    isSelected ? 'mobile-quick-buy__size-pill--selected' : ''
                  } ${isSizeSoldOut ? 'mobile-quick-buy__size-pill--sold-out' : ''}`}
                  onClick={() => {
                    if (isSizeSoldOut) return;
                    setStockFeedback('');
                    setSelectedSize(size);
                  }}
                  title={
                    isSizeSoldOut
                      ? `Size ${size} — Sold Out`
                      : `Size ${size} (${sizeStatus.availableStock} available)`
                  }
                >
                  <span className="mobile-quick-buy__size-pill-text">{size}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* SHADES ONLY: Optional Accessories Add-ons */}
        {isShades && enabledShadesAccessories.length > 0 && (
          <div className="mobile-quick-buy__accessories" data-testid="quick-buy-shades-accessories">
            <div className="mobile-quick-buy__accessories-header">
              <span className="mobile-quick-buy__accessories-title">OPTIONAL ACCESSORIES</span>
              <span className="mobile-quick-buy__accessories-hint">Max {quantity} per add-on</span>
            </div>

            <div className="mobile-quick-buy__accessories-list" role="group" aria-label="Optional accessories">
              {enabledShadesAccessories.map((acc) => {
                const rawQty = Number(accessoryQuantities?.[acc.key]) || 0;
                const accQty = Math.min(Math.max(1, quantity), Math.max(0, rawQty));
                const isSelected = accQty > 0;
                const isAccDisabled = isAllSoldOut || !selectedSizeStatus?.canPurchase;
                return (
                  <div
                    key={acc.key}
                    className={`mobile-quick-buy__accessory-card ${
                      isSelected ? 'mobile-quick-buy__accessory-card--selected' : ''
                    }`}
                    data-testid={`qb-accessory-option-${acc.key}`}
                  >
                    <div className="mobile-quick-buy__accessory-info">
                      <span className="mobile-quick-buy__accessory-name">{acc.label}</span>
                      <span className="mobile-quick-buy__accessory-price">
                        +₹{acc.price.toLocaleString('en-IN')}
                      </span>
                    </div>

                    <div
                      className="mobile-quick-buy__accessory-stepper"
                      role="group"
                      aria-label={`${acc.label} quantity`}
                    >
                      <button
                        type="button"
                        className="mobile-quick-buy__acc-btn"
                        onClick={() => handleAccessoryQuantityChange(acc.key, -1)}
                        disabled={isAccDisabled || accQty <= 0}
                        aria-label={`Decrease ${acc.label} quantity`}
                        data-testid={`qb-accessory-dec-${acc.key}`}
                      >
                        −
                      </button>
                      <span
                        className="mobile-quick-buy__acc-val"
                        aria-live="polite"
                        data-testid={`qb-accessory-qty-${acc.key}`}
                      >
                        {isAccDisabled ? 0 : accQty}
                      </span>
                      <button
                        type="button"
                        className="mobile-quick-buy__acc-btn"
                        onClick={() => handleAccessoryQuantityChange(acc.key, 1)}
                        disabled={isAccDisabled || accQty >= quantity}
                        aria-label={`Increase ${acc.label} quantity`}
                        data-testid={`qb-accessory-inc-${acc.key}`}
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {accessoriesTotal > 0 && (
              <div className="mobile-quick-buy__accessories-breakdown" data-testid="qb-accessories-breakdown">
                <div className="mobile-quick-buy__acc-breakdown-row">
                  <span>{quantity > 1 ? `Base Price (×${quantity})` : 'Base Price'}</span>
                  <span>₹{baseTotalPrice.toLocaleString('en-IN')}</span>
                </div>
                {selectedAccessories.map((acc) => (
                  <div key={acc.key} className="mobile-quick-buy__acc-breakdown-row">
                    <span>{acc.label} ({acc.quantity} × ₹{acc.price.toLocaleString('en-IN')})</span>
                    <span>+₹{(acc.price * acc.quantity).toLocaleString('en-IN')}</span>
                  </div>
                ))}
                <div className="mobile-quick-buy__acc-breakdown-row mobile-quick-buy__acc-breakdown-row--total">
                  <span>Total</span>
                  <span data-testid="qb-final-price">₹{finalTotalPrice.toLocaleString('en-IN')}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {isAllSoldOut && (
          <div className="mobile-quick-buy__soldout-banner" role="status">
            {isProductSoldOut
              ? 'SOLD OUT — All sizes of this item are currently out of stock.'
              : `SOLD OUT — ${selectedColorObj?.name || 'Selected color'} is currently out of stock.`}
          </div>
        )}

        {stockFeedback && !isAllSoldOut && (
          <div className="mobile-quick-buy__stock-feedback" role="alert">
            {stockFeedback}
          </div>
        )}

        {/* Quantity Stepper + Add To Cart Row */}
        <div className="mobile-quick-buy__actions-row">
          <div className="mobile-quick-buy__quantity" aria-label="Quantity">
            <button
              type="button"
              className="mobile-quick-buy__qty-btn"
              onClick={handleQtyDecrease}
              disabled={isAllSoldOut || quantity <= 1}
              aria-label="Decrease quantity"
            >
              −
            </button>
            <span className="mobile-quick-buy__qty-value">{isAllSoldOut ? 0 : quantity}</span>
            <button
              type="button"
              className="mobile-quick-buy__qty-btn"
              onClick={handleQtyIncrease}
              disabled={isAllSoldOut || !selectedSizeStatus?.canPurchase || quantity >= maxSelectableQty}
              aria-label="Increase quantity"
            >
              +
            </button>
          </div>

          <button
            type="button"
            className={`mobile-quick-buy__add-cart-btn ${
              isAllSoldOut || !selectedSizeStatus?.canPurchase
                ? 'mobile-quick-buy__add-cart-btn--sold-out'
                : ''
            }`}
            onClick={handleAddToCart}
            disabled={isAllSoldOut || !selectedSizeStatus?.canPurchase || isValidatingStock}
          >
            <svg
              className="mobile-quick-buy__add-cart-icon"
              width="16"
              height="16"
              viewBox="0 0 20 20"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.5"
                d="M16.608 9.421V6.906H3.392v8.016c0 .567.224 1.112.624 1.513.4.402.941.627 1.506.627H8.63M8.818 3h2.333c.618 0 1.212.247 1.649.686a2.35 2.35 0 0 1 .683 1.658v1.562H6.486V5.344c0-.622.246-1.218.683-1.658A2.33 2.33 0 0 1 8.82 3"
              />
              <path
                stroke="currentColor"
                strokeLinecap="round"
                strokeWidth="1.5"
                d="M14.608 12.563v5m2.5-2.5h-5"
              />
            </svg>
            <span>{isAllSoldOut || !selectedSizeStatus?.canPurchase ? 'SOLD OUT' : 'Add to cart'}</span>
          </button>
        </div>

        {/* Direct WhatsApp Order Button */}
        <button
          type="button"
          className={`mobile-quick-buy__whatsapp-btn ${
            isAllSoldOut || !selectedSizeStatus?.canPurchase
              ? 'mobile-quick-buy__whatsapp-btn--disabled'
              : ''
          }`}
          onClick={handleDirectWhatsAppClick}
          disabled={isAllSoldOut || !selectedSizeStatus?.canPurchase || isValidatingStock}
          aria-label="Order via WhatsApp"
        >
          <FaWhatsapp className="mobile-quick-buy__whatsapp-icon" size={20} aria-hidden="true" />
          <span>{isAllSoldOut ? 'Currently Sold Out' : 'Order via WhatsApp'}</span>
        </button>
      </div>
    </div>
  );

  return createPortal(content, document.body);
}
