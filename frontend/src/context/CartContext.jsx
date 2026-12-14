'use client';

import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { parseNumericPrice } from '@/lib/priceUtils';
import { toCategorySlug } from '@/lib/categoryFilterUtils';
import { API_BASE_URL, WHATSAPP_NUMBER } from '@/lib/constants';
import {
  getSizeInventoryStatus,
  getVariantInventoryStatus,
  normalizeSizeName,
  normalizeColorName,
  buildCartLineId,
  resolveValidItemColorName,
  normalizeStoredCartItem,
} from '@/lib/inventoryUtils';
import {
  getAccessorySelectionSignature,
  resolveSelectedAccessoriesFromEnabled,
  getCartItemLinePricing,
} from '@/lib/shadesAccessories';

const CartContext = createContext(null);

export const UPSELL_PRODUCTS = [];

export function buildCouponItemsSignature(items = []) {
  if (!Array.isArray(items) || items.length === 0) return '';
  return items
    .map((item) => {
      const ref = String(item.productId || item.handle || item.id || item.title || '').trim();
      const pricing = getCartItemLinePricing(item, parseNumericPrice);
      const accSig = getAccessorySelectionSignature(item.selectedAccessories || []);
      return `${ref}:${pricing.productQty}:${pricing.basePrice}:${pricing.lineTotal}${accSig ? `:${accSig}` : ''}`;
    })
    .join('|');
}

function formatCouponValidationItems(items = []) {
  if (!Array.isArray(items)) return [];
  return items.map((item) => {
    const pricing = getCartItemLinePricing(item, parseNumericPrice);
    return {
      productId: item.productId || item.id || '',
      id: item.id || '',
      handle: item.handle || item.productId || '',
      title: item.title || '',
      category: item.category || '',
      subCategory: item.subCategory || '',
      fit: item.fit || '',
      swipeCategory: item.swipeCategory || '',
      isObject: Boolean(item.isObject),
      quantity: pricing.productQty,
      price: pricing.basePrice,
      basePrice: pricing.basePrice,
      itemTotal: pricing.lineTotal,
      selectedAccessories: pricing.selectedAccessories.map((a) => ({
        key: a.key,
        quantity: a.quantity,
      })),
    };
  });
}

/**
 * Shared client-side preview discount calculator mirroring backend 3-type Coupon rules.
 * Final authoritative discount is always validated and calculated on the backend.
 */
export function calculateDiscountForSubtotal(coupon, subtotal, items = null) {
  const numericSubtotal = Math.max(0, Math.round(Number(subtotal) || 0));
  if (!coupon || numericSubtotal <= 0) {
    return { valid: false, discountAmount: 0, eligibleSubtotal: 0, message: '' };
  }

  const couponType = coupon.couponType || 'cart_value';
  let baseEligibleSubtotal = numericSubtotal;

  if (couponType === 'category' || couponType === 'product') {
    const itemsSig = Array.isArray(items) ? buildCouponItemsSignature(items) : null;
    const signatureMatches =
      !Array.isArray(items) ||
      !coupon._evaluatedSignature ||
      coupon._evaluatedSignature === itemsSig;

    if (signatureMatches && typeof coupon.eligibleSubtotal === 'number') {
      baseEligibleSubtotal = Math.min(
        numericSubtotal,
        Math.max(0, Math.round(coupon.eligibleSubtotal))
      );
    } else if (couponType === 'product' && Array.isArray(items)) {
      const targetHandle = String(coupon.targetProductHandle || '').trim().toLowerCase();
      const targetId = String(coupon.targetProductId || '').trim();
      baseEligibleSubtotal = items.reduce((sum, item) => {
        const itemHandle = String(item.handle || item.productId || '').trim().toLowerCase();
        const itemId = String(item.productId || item.id || '').trim();
        const matches =
          (targetId && itemId && targetId === itemId) ||
          (targetHandle && (itemHandle === targetHandle || itemId.toLowerCase() === targetHandle));
        if (!matches) return sum;
        return sum + getCartItemLinePricing(item, parseNumericPrice).lineTotal;
      }, 0);
    } else if (couponType === 'category' && Array.isArray(items)) {
      const targetMain = String(coupon.targetMainCategory || 'VEYN-SELECTS').trim().toUpperCase();
      const targetSlug = toCategorySlug(coupon.targetCategorySlug || coupon.targetCategoryName || '');
      const hasAnyCategoryMeta = items.some((item) => item.subCategory || item.fit || item.swipeCategory);

      if (hasAnyCategoryMeta && targetSlug) {
        baseEligibleSubtotal = items.reduce((sum, item) => {
          const itemIsObj = Boolean(item.isObject) || String(item.category || '').toUpperCase() === 'VEYN-OBJECTS';
          const itemMain = itemIsObj ? 'VEYN-OBJECTS' : 'VEYN-SELECTS';
          const itemSub = toCategorySlug(item.subCategory || item.fit || item.swipeCategory || '');
          if (itemMain !== targetMain || itemSub !== targetSlug) return sum;
          return sum + getCartItemLinePricing(item, parseNumericPrice).lineTotal;
        }, 0);
      } else if (typeof coupon.eligibleSubtotal === 'number' && Math.round(Number(coupon.cartSubtotal) || 0) === numericSubtotal) {
        baseEligibleSubtotal = Math.min(numericSubtotal, Math.max(0, Math.round(coupon.eligibleSubtotal)));
      }
    }

    if (baseEligibleSubtotal <= 0) {
      return {
        valid: false,
        discountAmount: 0,
        eligibleSubtotal: 0,
        message:
          couponType === 'product'
            ? `Coupon "${coupon.code}" applies only to ${coupon.targetProductTitle || 'the selected product'}.`
            : `Coupon "${coupon.code}" applies only to ${coupon.targetCategoryName || 'the selected category'} products.`,
      };
    }
  }

  const minOrderValue = Number(coupon.minOrderValue) || 0;
  if (minOrderValue > 0 && baseEligibleSubtotal < minOrderValue) {
    const thresholdLabel = couponType === 'cart_value' ? 'Minimum order value' : 'Minimum eligible amount';
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal: baseEligibleSubtotal,
      message: `${thresholdLabel} of ₹${minOrderValue.toLocaleString('en-IN')} is required for "${coupon.code}".`,
    };
  }

  let rawDiscount = 0;
  if (coupon.discountType === 'percentage') {
    const pct = Number(coupon.discountValue) || 0;
    if (pct <= 0 || pct > 100) {
      return { valid: false, discountAmount: 0, eligibleSubtotal: baseEligibleSubtotal, message: 'Invalid coupon percentage.' };
    }
    rawDiscount = Math.round((baseEligibleSubtotal * pct) / 100);
  } else if (coupon.discountType === 'fixed') {
    rawDiscount = Math.round(Number(coupon.discountValue) || 0);
  } else {
    return { valid: false, discountAmount: 0, eligibleSubtotal: baseEligibleSubtotal, message: 'Invalid coupon format.' };
  }

  const maxCapValue = Number(coupon.maxDiscountAmount) || 0;
  if (maxCapValue > 0) {
    const maxCapAmount =
      maxCapValue <= 100
        ? Math.round((baseEligibleSubtotal * maxCapValue) / 100)
        : Math.round(maxCapValue);
    rawDiscount = Math.min(rawDiscount, maxCapAmount);
  }

  const discountAmount = Math.min(baseEligibleSubtotal, Math.max(0, rawDiscount));
  return {
    valid: discountAmount > 0,
    discountAmount,
    eligibleSubtotal: baseEligibleSubtotal,
    message: '',
  };
}

export function CartProvider({ children }) {
  // Start empty on SSR and load real persistent items from localStorage on client mount
  const [cartItems, setCartItems] = useState([]);
  const [isCartLoaded, setIsCartLoaded] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [whatsappNumber, setWhatsappNumber] = useState(WHATSAPP_NUMBER);

  // Single Shared Applied Coupon State (synchronized across Cart Drawer & Delivery Details)
  const [appliedDiscount, setAppliedDiscount] = useState(null);
  const [isCouponValidating, setIsCouponValidating] = useState(false);
  const [couponNotice, setCouponNotice] = useState(null);
  const [stockNotice, setStockNotice] = useState(null);

  // WhatsApp Checkout Modal State
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [checkoutItems, setCheckoutItems] = useState([]);
  const [checkoutSource, setCheckoutSource] = useState('product_detail');

  const hasHydratedRevalidatedRef = useRef(false);
  const prevCartSignatureRef = useRef(null);
  const lastInventoryCheckRef = useRef({ key: '', ts: 0 });
  const couponAbortRef = useRef(null);
  const couponReqSeqRef = useRef(0);

  // Hydrate cart and valid coupon shape from localStorage on client mount
  useEffect(() => {
    try {
      const storedCart = localStorage.getItem('veyncore_cart');
      if (storedCart) {
        const parsed = JSON.parse(storedCart);
        if (Array.isArray(parsed)) {
          setCartItems(parsed.map((entry) => normalizeStoredCartItem(entry)).filter(Boolean));
        }
      }
      const storedDiscount = localStorage.getItem('veyncore_discount');
      if (storedDiscount) {
        const parsedDiscount = JSON.parse(storedDiscount);
        // Only retain DB-backed coupons (with explicit discountType & discountValue)
        if (
          parsedDiscount &&
          parsedDiscount.code &&
          ['percentage', 'fixed'].includes(parsedDiscount.discountType) &&
          Number(parsedDiscount.discountValue) > 0
        ) {
          setAppliedDiscount(parsedDiscount);
        } else {
          localStorage.removeItem('veyncore_discount');
        }
      }
    } catch (e) {
      console.warn('[CartContext] Failed to load cart from localStorage:', e);
    } finally {
      setIsCartLoaded(true);
    }
  }, []);

  // Persist cart to localStorage whenever it changes (only after initial load)
  useEffect(() => {
    if (!isCartLoaded) return;
    try {
      localStorage.setItem('veyncore_cart', JSON.stringify(cartItems));
    } catch (e) {
      console.warn('[CartContext] Failed to save cart to localStorage:', e);
    }
  }, [cartItems, isCartLoaded]);

  // Persist applied coupon
  useEffect(() => {
    if (!isCartLoaded) return;
    try {
      if (appliedDiscount) {
        localStorage.setItem('veyncore_discount', JSON.stringify(appliedDiscount));
      } else {
        localStorage.removeItem('veyncore_discount');
      }
    } catch (e) {
      console.warn('[CartContext] Failed to save discount to localStorage:', e);
    }
  }, [appliedDiscount, isCartLoaded]);

  const revalidateCartInventory = useCallback(async (itemsSnapshot, { force = false } = {}) => {
    const targetItems = Array.isArray(itemsSnapshot) ? itemsSnapshot : cartItems;
    if (!targetItems || targetItems.length === 0) return { ok: true, issues: [] };

    const uniqueHandles = Array.from(
      new Set(
        targetItems
          .map((i) => String(i.handle || i.productId || '').trim())
          .filter(Boolean)
      )
    );
    if (uniqueHandles.length === 0) return { ok: true, issues: [] };

    const checkKey = uniqueHandles.join('|');
    if (!force && lastInventoryCheckRef.current.key === checkKey && Date.now() - lastInventoryCheckRef.current.ts < 8000) {
      return { ok: true, issues: [] };
    }
    lastInventoryCheckRef.current = { key: checkKey, ts: Date.now() };

    const productMap = new Map();
    await Promise.all(
      uniqueHandles.map(async (key) => {
        try {
          const res = await fetch(`${API_BASE_URL}/api/products/${encodeURIComponent(key)}`, {
            headers: { Accept: 'application/json' },
          });
          if (res.ok) {
            const json = await res.json();
            if (json?.success && json?.data) {
              productMap.set(key, json.data);
            }
          }
        } catch (err) {}
      })
    );

    if (productMap.size === 0) return { ok: true, issues: [] };

    const issues = [];
    setCartItems((prev) =>
      prev.map((cartItem) => {
        const key = String(cartItem.handle || cartItem.productId || '').trim();
        const freshProd = productMap.get(key);
        if (!freshProd) return cartItem;

        const isColorProd =
          freshProd.inventoryMode === 'color_size' ||
          (freshProd.hasColorVariants &&
            Array.isArray(freshProd.colorVariants) &&
            freshProd.colorVariants.length > 0);
        const status = isColorProd
          ? getVariantInventoryStatus(freshProd, {
              colorId: cartItem.colorId || '',
              colorName: cartItem.colorName || cartItem.color || '',
              variantId: cartItem.variantId || '',
              size: cartItem.size,
            })
          : getSizeInventoryStatus(freshProd, cartItem.size);
        const avail = Math.max(0, Math.floor(Number(status.availableStock) || 0));
        const label = isColorProd && (status.colorName || cartItem.colorName || cartItem.color)
          ? `${status.colorName || cartItem.colorName || cartItem.color} / Size ${cartItem.size}`
          : `Size ${cartItem.size}`;
        if (avail === 0) {
          issues.push(`"${cartItem.title}" (${label}) is currently sold out.`);
        } else if (cartItem.quantity > avail) {
          issues.push(
            `Only ${avail} unit(s) available for "${cartItem.title}" (${label}). Quantity adjusted.`
          );
        }

        const nextQty = avail > 0 ? Math.min(cartItem.quantity, avail) : cartItem.quantity;
        const prevAccs = Array.isArray(cartItem.selectedAccessories) ? cartItem.selectedAccessories : [];
        let accUpdate = {};
        if (prevAccs.length > 0) {
          const resolvedAcc = resolveSelectedAccessoriesFromEnabled(freshProd, prevAccs, nextQty);
          const existingPricing = getCartItemLinePricing(cartItem, parseNumericPrice);
          const baseUnit =
            cartItem.basePrice !== undefined && cartItem.basePrice !== null
              ? parseNumericPrice(cartItem.basePrice, freshProd.price)
              : existingPricing.basePrice || parseNumericPrice(freshProd.price, 0);
          if (resolvedAcc.selectedAccessories.length < prevAccs.length) {
            issues.push(
              `One or more optional accessories for "${cartItem.title}" are no longer available and were removed.`
            );
          }
          accUpdate = {
            basePrice: baseUnit,
            selectedAccessories: resolvedAcc.selectedAccessories,
            accessoriesTotal: resolvedAcc.accessoriesTotal,
            price: baseUnit,
            itemTotal: Math.round(baseUnit * nextQty + resolvedAcc.accessoriesTotal),
          };
        }

        return {
          ...cartItem,
          ...accUpdate,
          productId: freshProd._id || cartItem.productId,
          ...(isColorProd && status.colorId
            ? {
                colorId: status.colorId,
                colorName: status.colorName || cartItem.colorName,
                color: status.colorName || cartItem.color,
                variant: status.colorName || cartItem.colorName || '',
                colorHex: status.colorHex || cartItem.colorHex || '',
                variantId: status.variantId || cartItem.variantId || '',
                sku: status.sku || cartItem.sku || '',
              }
            : {
                colorId: '',
                colorName: '',
                color: '',
                variant: '',
                colorHex: '',
                ...(status.sku ? { sku: status.sku } : {}),
              }),
          availableStock: avail,
          maxStock: avail,
          quantity: nextQty,
        };
      })
    );

    if (issues.length > 0) {
      setStockNotice({ type: 'warning', message: issues[0] });
    }
    return { ok: issues.length === 0, issues };
  }, [cartItems]);

  const openCart = useCallback(() => {
    setIsCartOpen(true);
    revalidateCartInventory();
  }, [revalidateCartInventory]);
  const closeCart = useCallback(() => setIsCartOpen(false), []);
  const toggleCart = useCallback(() => setIsCartOpen((prev) => !prev), []);

  const clearCart = useCallback(() => {
    setCartItems([]);
    setAppliedDiscount(null);
    setCouponNotice(null);
    setStockNotice(null);
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('veyncore_cart');
        localStorage.removeItem('veyncore_discount');
      } catch (e) {}
    }
  }, []);

  const clearStockNotice = useCallback(() => {
    setStockNotice(null);
  }, []);

  const addItem = useCallback((item, quantity = 1) => {
    const normalizedSize = normalizeSizeName(item.size || 'ONE SIZE') || 'ONE SIZE';
    const itemColorId = String(item.colorId || '').trim();
    const itemColorName = resolveValidItemColorName(item);
    const baseKey = item.productId || item.handle || item.id || 'item';
    const itemAccList = Array.isArray(item.selectedAccessories) ? item.selectedAccessories : [];
    const itemAccSig = getAccessorySelectionSignature(itemAccList);
    const compositeId = buildCartLineId(baseKey, {
      colorId: itemColorId,
      colorName: itemColorName,
      size: normalizedSize,
      selectedAccessories: itemAccList,
    });
    const incomingHandle = String(item.handle || '').trim().toLowerCase();
    const incomingPid = String(item.productId || '').trim();
    const variantLabel = itemColorName
      ? `${itemColorName} / Size ${normalizedSize}`
      : `Size ${normalizedSize}`;

    const matchesSameVariant = (entry) => {
      const entrySize = normalizeSizeName(entry.size || 'ONE SIZE') || 'ONE SIZE';
      if (entrySize !== normalizedSize) return false;

      const entryColorId = String(entry.colorId || '').trim();
      const entryColorName = resolveValidItemColorName(entry).toLowerCase();
      const hasAnyColor = Boolean(itemColorId || itemColorName || entryColorId || entryColorName);
      if (hasAnyColor) {
        if (itemColorId && entryColorId) {
          if (itemColorId !== entryColorId) return false;
        } else if (itemColorName.toLowerCase() !== entryColorName) {
          return false;
        }
      }

      if (entry.id === compositeId) return true;
      const entryHandle = String(entry.handle || '').trim().toLowerCase();
      const entryPid = String(entry.productId || '').trim();
      if (incomingHandle && entryHandle && incomingHandle === entryHandle) return true;
      if (incomingPid && entryPid && incomingPid === entryPid) return true;
      return false;
    };

    const matchesTargetLine = (entry) => {
      if (!matchesSameVariant(entry)) return false;
      return getAccessorySelectionSignature(entry.selectedAccessories || []) === itemAccSig;
    };
    const addQty = Math.max(1, Math.floor(Number(item.quantity || quantity || 1)));
    const rawMax =
      item.availableStock !== undefined && item.availableStock !== null
        ? item.availableStock
        : item.maxStock;
    const maxAvail =
      rawMax !== undefined && rawMax !== null && Number.isFinite(Number(rawMax))
        ? Math.max(0, Math.floor(Number(rawMax)))
        : null;

    if (maxAvail === 0) {
      const msg = `"${item.title || 'Item'}" (${variantLabel}) is currently sold out.`;
      setStockNotice({ type: 'error', message: msg });
      return { ok: false, message: msg };
    }

    const existingQtyNow = cartItems
      .filter(matchesSameVariant)
      .reduce((sum, entry) => sum + Math.max(0, Number(entry.quantity) || 0), 0);
    if (maxAvail !== null && existingQtyNow >= maxAvail) {
      const msg = `Only ${maxAvail} unit(s) available for "${item.title || 'Item'}" (${variantLabel}). Maximum stock already in cart.`;
      setStockNotice({ type: 'warning', message: msg });
      setIsCartOpen(true);
      return { ok: false, message: msg };
    }

    let resultNotice = null;
    if (maxAvail !== null && existingQtyNow + addQty > maxAvail) {
      resultNotice = `Only ${maxAvail} unit(s) available for "${item.title || 'Item'}" (${variantLabel}). Adjusted to ${maxAvail}.`;
      setStockNotice({ type: 'warning', message: resultNotice });
    } else {
      setStockNotice(null);
    }

    setCartItems((prevItems) => {
      const incomingPricing = getCartItemLinePricing(
        { ...item, quantity: addQty },
        parseNumericPrice
      );
      const cleanBasePrice = incomingPricing.basePrice || parseNumericPrice(item.price ?? item.salePrice, 1299);
      const cleanComparePrice =
        item.comparePrice || item.regularPrice
          ? parseNumericPrice(item.comparePrice || item.regularPrice, null)
          : null;
      const existingIndex = prevItems.findIndex(matchesTargetLine);

      if (existingIndex > -1) {
        const updated = [...prevItems];
        const current = updated[existingIndex];
        const currentPricing = getCartItemLinePricing(current, parseNumericPrice);
        const prevMax =
          maxAvail !== null
            ? maxAvail
            : current.availableStock !== undefined && current.availableStock !== null
            ? Math.max(0, Math.floor(Number(current.availableStock)))
            : null;
        const uncappedQty = currentPricing.productQty + addQty;
        const nextQty = Math.max(1, prevMax !== null ? Math.min(prevMax, uncappedQty) : uncappedQty);
        const mergedAccMap = {};
        currentPricing.selectedAccessories.forEach((a) => {
          mergedAccMap[a.key] = { ...a, quantity: a.quantity };
        });
        incomingPricing.selectedAccessories.forEach((a) => {
          const prevAccQty = mergedAccMap[a.key]?.quantity || 0;
          mergedAccMap[a.key] = {
            ...a,
            quantity: Math.min(nextQty, prevAccQty + a.quantity),
          };
        });
        const mergedAccs = Object.values(mergedAccMap).filter((a) => a.quantity > 0);
        const mergedAccTotal = mergedAccs.reduce(
          (sum, a) => sum + (Number(a.price) || 0) * (Number(a.quantity) || 1),
          0
        );
        const baseUnit = currentPricing.basePrice || cleanBasePrice;
        updated[existingIndex] = {
          ...current,
          quantity: nextQty,
          basePrice: baseUnit,
          price: baseUnit,
          selectedAccessories: mergedAccs,
          accessoriesTotal: mergedAccTotal,
          itemTotal: Math.round(baseUnit * nextQty + mergedAccTotal),
          ...(prevMax !== null ? { availableStock: prevMax, maxStock: prevMax } : {}),
        };
        return updated;
      }

      const initialQty = Math.max(1, maxAvail !== null ? Math.min(maxAvail, addQty) : addQty);
      const clampedAccs = incomingPricing.selectedAccessories
        .map((a) => ({
          ...a,
          quantity: Math.min(initialQty, a.quantity),
        }))
        .filter((a) => a.quantity > 0);
      const clampedAccTotal = clampedAccs.reduce(
        (sum, a) => sum + (Number(a.price) || 0) * (Number(a.quantity) || 1),
        0
      );
      return [
        ...prevItems,
        {
          ...item,
          id: compositeId,
          size: normalizedSize,
          colorId: itemColorId,
          colorName: itemColorName,
          colorHex: itemColorName || itemColorId ? item.colorHex || '' : '',
          color: itemColorName,
          variant: itemColorName,
          variantId: item.variantId || '',
          sku: item.sku || '',
          handle: item.handle || item.productId || item.id,
          productId: item.productId || item.id,
          price: cleanBasePrice,
          basePrice: cleanBasePrice,
          accessoriesTotal: clampedAccTotal,
          selectedAccessories: clampedAccs,
          itemTotal: Math.round(cleanBasePrice * initialQty + clampedAccTotal),
          comparePrice: cleanComparePrice,
          ...(maxAvail !== null ? { availableStock: maxAvail, maxStock: maxAvail } : {}),
          quantity: initialQty,
        },
      ];
    });

    setIsCartOpen(true);
    return { ok: true, message: resultNotice || '' };
  }, []);

  const removeItem = useCallback((itemId) => {
    setStockNotice(null);
    setCartItems((prevItems) => prevItems.filter((i) => i.id !== itemId));
  }, []);

  const updateQuantity = useCallback((itemId, delta) => {
    setCartItems((prevItems) =>
      prevItems
        .map((item) => {
          if (item.id === itemId) {
            const newQty = item.quantity + delta;
            if (newQty <= 0) {
              setStockNotice(null);
              return null;
            }
            const rawMax =
              item.availableStock !== undefined && item.availableStock !== null
                ? item.availableStock
                : item.maxStock;
            const maxAvail =
              rawMax !== undefined && rawMax !== null && Number.isFinite(Number(rawMax))
                ? Math.max(0, Math.floor(Number(rawMax)))
                : null;

            let finalQty = newQty;
            if (delta > 0 && maxAvail !== null && newQty > maxAvail) {
              setStockNotice({
                type: 'warning',
                message:
                  maxAvail === 0
                    ? `"${item.title}" (Size ${item.size}) is currently sold out.`
                    : `Only ${maxAvail} unit(s) available for "${item.title}" (Size ${item.size}).`,
              });
              if (maxAvail === 0) return item;
              finalQty = maxAvail;
            } else {
              setStockNotice(null);
            }

            const currentPricing = getCartItemLinePricing(item, parseNumericPrice);
            const nextAccs = currentPricing.selectedAccessories
              .map((a) => ({
                ...a,
                quantity: Math.min(finalQty, Math.max(0, Math.floor(Number(a.quantity) || 0))),
              }))
              .filter((a) => a.key && a.quantity > 0);
            const nextAccTotal = nextAccs.reduce(
              (sum, a) => sum + (Number(a.price) || 0) * (Number(a.quantity) || 1),
              0
            );
            const nextItemTotal = Math.round(currentPricing.basePrice * finalQty + nextAccTotal);

            return {
              ...item,
              quantity: finalQty,
              basePrice: currentPricing.basePrice,
              price: currentPricing.basePrice,
              selectedAccessories: nextAccs,
              accessoriesTotal: nextAccTotal,
              itemTotal: nextItemTotal,
            };
          }
          return item;
        })
        .filter(Boolean)
    );
  }, []);

  const totalCount = useMemo(() => {
    return cartItems.reduce((acc, item) => acc + item.quantity, 0);
  }, [cartItems]);

  const subtotal = useMemo(() => {
    return cartItems.reduce(
      (acc, item) => acc + getCartItemLinePricing(item, parseNumericPrice).lineTotal,
      0
    );
  }, [cartItems]);

  const clearCouponNotice = useCallback(() => {
    setCouponNotice(null);
  }, []);

  // Keep checkoutItems synced if checkout was opened from cart drawer and cart changed
  useEffect(() => {
    if (isCheckoutOpen && checkoutSource === 'cart_drawer') {
      const rawOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://www.veyncore.in';
      const origin = rawOrigin === 'https://veyncore.in' ? 'https://www.veyncore.in' : rawOrigin;
      setCheckoutItems(
        cartItems.map((item) => {
          const pricing = getCartItemLinePricing(item, parseNumericPrice);
          const cleanColor = resolveValidItemColorName(item);
          return {
            productId: item.productId || item.id,
            id: item.id,
            title: item.title,
            handle: item.handle || item.productId || item.id,
            category: item.category || '',
            subCategory: item.subCategory || '',
            fit: item.fit || '',
            swipeCategory: item.swipeCategory || '',
            isObject: Boolean(item.isObject),
            variant: cleanColor,
            color: cleanColor,
            colorName: cleanColor,
            colorHex: cleanColor || item.colorId ? item.colorHex || '' : '',
            colorId: item.colorId || '',
            variantId: item.variantId || '',
            sku: item.sku || '',
            size: item.size || 'ONE SIZE',
            quantity: pricing.productQty,
            price: pricing.basePrice,
            basePrice: pricing.basePrice,
            accessoriesTotal: pricing.accessoriesTotal,
            selectedAccessories: pricing.selectedAccessories,
            itemTotal: pricing.lineTotal,
            image: item.image,
            url: `${origin}/products/${item.handle || item.productId || item.id}`,
          };
        })
      );
    }
  }, [cartItems, isCheckoutOpen, checkoutSource]);

  /**
   * Authoritative Backend Coupon Validation & Application
   */
  const applyDiscount = useCallback(
    async (code, eligibleSubtotal = subtotal, eligibleItems = cartItems) => {
      if (!code || !String(code).trim()) {
        return { success: false, message: 'Please enter a valid discount code.' };
      }

      const cleanCode = String(code).trim().toUpperCase();
      const targetSubtotal = Math.max(0, Math.round(Number(eligibleSubtotal) || 0));
      const formattedItems = formatCouponValidationItems(eligibleItems);

      if (targetSubtotal <= 0) {
        return { success: false, message: 'Add items to your order before applying a coupon.' };
      }

      setIsCouponValidating(true);
      if (couponAbortRef.current) {
        couponAbortRef.current.abort();
      }
      const ctrl = new AbortController();
      couponAbortRef.current = ctrl;
      const reqId = ++couponReqSeqRef.current;

      try {
        const res = await fetch(`${API_BASE_URL}/api/coupons/validate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            code: cleanCode,
            items: formattedItems,
            subtotal: targetSubtotal,
          }),
        });
        const data = await res.json();
        if (reqId !== couponReqSeqRef.current) {
          return { success: false, aborted: true, message: '' };
        }

        if (res.ok && data.success && data.valid && data.data) {
          const enrichedDiscount = {
            ...data.data,
            _evaluatedSignature: buildCouponItemsSignature(eligibleItems),
          };
          setAppliedDiscount(enrichedDiscount);
          setCouponNotice({ type: 'success', text: data.message });
          return {
            success: true,
            message: data.message || `Coupon "${cleanCode}" applied!`,
            discount: enrichedDiscount,
          };
        }

        return {
          success: false,
          message: data.message || `Coupon "${cleanCode}" is not valid.`,
        };
      } catch (err) {
        if (err?.name === 'AbortError' || reqId !== couponReqSeqRef.current) {
          return { success: false, aborted: true, message: '' };
        }
        return {
          success: false,
          message: 'Unable to validate coupon right now. Please try again.',
        };
      } finally {
        if (reqId === couponReqSeqRef.current) {
          setIsCouponValidating(false);
        }
      }
    },
    [subtotal, cartItems]
  );

  /**
   * Revalidate currently applied coupon against backend for given items & subtotal
   */
  const revalidateCoupon = useCallback(
    async (eligibleSubtotal = subtotal, eligibleItems = cartItems) => {
      if (!appliedDiscount?.code) {
        return { valid: false, discountAmount: 0, message: '' };
      }

      const targetSubtotal = Math.max(0, Math.round(Number(eligibleSubtotal) || 0));
      if (targetSubtotal <= 0) {
        setAppliedDiscount(null);
        return { valid: false, discountAmount: 0, message: '' };
      }

      const formattedItems = formatCouponValidationItems(eligibleItems);
      if (couponAbortRef.current) {
        couponAbortRef.current.abort();
      }
      const ctrl = new AbortController();
      couponAbortRef.current = ctrl;
      const reqId = ++couponReqSeqRef.current;

      try {
        const res = await fetch(`${API_BASE_URL}/api/coupons/validate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            code: appliedDiscount.code,
            items: formattedItems,
            subtotal: targetSubtotal,
          }),
        });
        const data = await res.json();
        if (reqId !== couponReqSeqRef.current) {
          return { valid: true, aborted: true, discountAmount: appliedDiscount.discountAmount || 0, message: '' };
        }

        if (res.ok && data.success && data.valid && data.data) {
          const enrichedDiscount = {
            ...data.data,
            _evaluatedSignature: buildCouponItemsSignature(eligibleItems),
          };
          setAppliedDiscount(enrichedDiscount);
          return {
            valid: true,
            discount: enrichedDiscount,
            discountAmount: enrichedDiscount.discountAmount,
            message: '',
          };
        }

        // Backend rejected (paused, expired, deleted, unavailable product, or eligibility/minOrder not met)
        setAppliedDiscount(null);
        const reasonMsg = data.message || `Coupon "${appliedDiscount.code}" is no longer valid.`;
        setCouponNotice({ type: 'error', text: reasonMsg });
        return { valid: false, discountAmount: 0, message: reasonMsg };
      } catch (err) {
        if (err?.name === 'AbortError' || reqId !== couponReqSeqRef.current) {
          return { valid: true, aborted: true, discountAmount: appliedDiscount.discountAmount || 0, message: '' };
        }
        // Fallback to local rule calculation only if offline
        const localEval = calculateDiscountForSubtotal(appliedDiscount, targetSubtotal, eligibleItems);
        if (!localEval.valid) {
          setAppliedDiscount(null);
          if (localEval.message) setCouponNotice({ type: 'error', text: localEval.message });
        }
        return localEval;
      }
    },
    [appliedDiscount, subtotal, cartItems]
  );

  const cartItemsSignature = useMemo(() => buildCouponItemsSignature(cartItems), [cartItems]);

  // Automatically revalidate coupon when cart hydrates or cart items/quantities change
  useEffect(() => {
    if (!isCartLoaded) return;

    const currentSig = `${subtotal}::${cartItemsSignature}`;
    const prevSig = prevCartSignatureRef.current;
    prevCartSignatureRef.current = currentSig;

    if (!appliedDiscount?.code) {
      hasHydratedRevalidatedRef.current = true;
      return;
    }

    // Do not wipe a coupon being used for a direct product-detail checkout if cart is empty
    if (cartItems.length === 0 && isCheckoutOpen && checkoutSource === 'product_detail') {
      hasHydratedRevalidatedRef.current = true;
      return;
    }

    if (cartItems.length === 0) {
      setAppliedDiscount(null);
      hasHydratedRevalidatedRef.current = true;
      return;
    }

    const shouldRevalidateOnMount = !hasHydratedRevalidatedRef.current;
    const signatureChanged = prevSig !== null && prevSig !== currentSig;
    hasHydratedRevalidatedRef.current = true;

    if (!shouldRevalidateOnMount && !signatureChanged) return;

    const timer = setTimeout(() => {
      revalidateCoupon(subtotal, cartItems);
    }, 120);

    return () => clearTimeout(timer);
  }, [
    isCartLoaded,
    cartItems,
    cartItemsSignature,
    subtotal,
    appliedDiscount?.code,
    isCheckoutOpen,
    checkoutSource,
    revalidateCoupon,
  ]);

  const removeDiscount = useCallback(() => {
    setAppliedDiscount(null);
    setCouponNotice(null);
  }, []);

  const discountAmount = useMemo(() => {
    return calculateDiscountForSubtotal(appliedDiscount, subtotal, cartItems).discountAmount;
  }, [appliedDiscount, subtotal, cartItems]);

  const finalTotal = useMemo(() => {
    return Math.max(0, subtotal - discountAmount);
  }, [subtotal, discountAmount]);

  const openCheckout = useCallback(
    (items = [], source = 'product_detail') => {
      const rawItems = items && items.length > 0 ? items : cartItems;
      const sanitizedItems = rawItems.map((item) => ({
        ...item,
        price: parseNumericPrice(item.price ?? item.salePrice, 1299),
      }));
      setCheckoutItems(sanitizedItems);
      setCheckoutSource(source);
      setIsCheckoutOpen(true);
    },
    [cartItems]
  );

  const closeCheckout = useCallback(() => {
    setIsCheckoutOpen(false);
  }, []);

  const contextValue = useMemo(
    () => ({
      cartItems,
      isCartOpen,
      openCart,
      closeCart,
      toggleCart,
      addItem,
      removeItem,
      updateQuantity,
      clearCart,
      totalCount,
      subtotal,
      appliedDiscount,
      discountAmount,
      finalTotal,
      isCouponValidating,
      couponNotice,
      clearCouponNotice,
      stockNotice,
      clearStockNotice,
      revalidateCartInventory,
      applyDiscount,
      revalidateCoupon,
      removeDiscount,
      whatsappNumber,
      setWhatsappNumber,
      isCheckoutOpen,
      checkoutItems,
      checkoutSource,
      openCheckout,
      closeCheckout,
    }),
    [
      cartItems,
      isCartOpen,
      openCart,
      closeCart,
      toggleCart,
      addItem,
      removeItem,
      updateQuantity,
      clearCart,
      totalCount,
      subtotal,
      appliedDiscount,
      discountAmount,
      finalTotal,
      isCouponValidating,
      couponNotice,
      clearCouponNotice,
      stockNotice,
      clearStockNotice,
      revalidateCartInventory,
      applyDiscount,
      revalidateCoupon,
      removeDiscount,
      whatsappNumber,
      isCheckoutOpen,
      checkoutItems,
      checkoutSource,
      openCheckout,
      closeCheckout,
    ]
  );

  return (
    <CartContext.Provider value={contextValue}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
}
