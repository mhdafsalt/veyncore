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

function extractCleanProductRef(item = {}) {
  const rawProdId = String(item.productId || item._id || '').trim();
  const rawHandle = String(item.handle || item.productHandle || '').trim();
  if (rawProdId) {
    const cleanId = rawProdId.split('::')[0].trim();
    return { productId: cleanId, handle: rawHandle || '' };
  }
  const rawLineId = String(item.id || '').trim();
  const baseLine = rawLineId.split('::')[0].trim();
  const oidMatch = baseLine.match(/^([a-f0-9]{24})(?:-|$)/i);
  if (oidMatch) {
    return { productId: oidMatch[1], handle: rawHandle || '' };
  }
  return { productId: baseLine, handle: rawHandle || baseLine };
}

function formatCouponValidationItems(items = []) {
  if (!Array.isArray(items)) return [];
  return items.map((item) => {
    const pricing = getCartItemLinePricing(item, parseNumericPrice);
    const cleanRef = extractCleanProductRef(item);
    return {
      productId: cleanRef.productId || item.id || '',
      id: item.id || '',
      handle: cleanRef.handle || item.productId || '',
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

const CATEGORY_ALIAS_GROUPS = [
  ['wide', 'wideleg', 'widefits'],
  ['baggy', 'baggies'],
  ['bootcut', 'boot'],
  ['straight', 'stright'],
  ['cargo', 'cargos'],
  ['cap', 'caps', 'capsheadwear', 'headwear'],
  ['chain', 'chains', 'chainshardware', 'hardware'],
  ['bag', 'bags', 'bagsutility'],
  ['shade', 'shades', 'shadeseyewear', 'eyewear'],
  ['watch', 'watches', 'timepiece', 'timepieces'],
  ['bracelet', 'bracelets'],
  ['top', 'tops', 'tee', 'tees'],
];

const toSingularSlug = (s = '') => {
  if (!s) return '';
  if (s.endsWith('ies')) return `${s.slice(0, -3)}y`;
  if (
    s.endsWith('es') &&
    (s.endsWith('shes') ||
      s.endsWith('ches') ||
      s.endsWith('xes') ||
      s.endsWith('zes') ||
      s.endsWith('sses') ||
      s.endsWith('tches'))
  ) {
    return s.slice(0, -2);
  }
  if (s.endsWith('s') && !s.endsWith('ss')) return s.slice(0, -1);
  return s;
};

const doesClientItemMatchCategory = (item, targetMain, targetSlug) => {
  if (!item || !targetSlug) return false;
  const itemIsObj =
    Boolean(item.isObject) ||
    String(item.category || '').toUpperCase().includes('OBJECT');
  const itemMain = itemIsObj ? 'VEYN-OBJECTS' : 'VEYN-SELECTS';
  if (targetMain && ['VEYN-OBJECTS', 'VEYN-SELECTS'].includes(targetMain) && itemMain !== targetMain) {
    return false;
  }

  const normalizedTarget = toCategorySlug(targetSlug);
  const targetSingular = toSingularSlug(normalizedTarget);
  const matchSet = new Set([normalizedTarget, targetSingular].filter(Boolean));
  for (const grp of CATEGORY_ALIAS_GROUPS) {
    if (grp.includes(normalizedTarget) || grp.includes(targetSingular)) {
      grp.forEach((a) => matchSet.add(a));
    }
  }

  const itemFields = [item.subCategory, item.fit, item.swipeCategory]
    .map((v) => toCategorySlug(v))
    .filter(Boolean);

  return itemFields.some(
    (pf) => matchSet.has(pf) || matchSet.has(toSingularSlug(pf))
  );
};

export function doesClientPromoGrantFreeShipping(promo, isKerala = null) {
  if (!promo) return false;
  const isFreeShipPromo =
    promo.grantsFreeShipping === true ||
    promo.couponType === 'free_shipping' ||
    promo.discountType === 'free_shipping';
  if (!isFreeShipPromo) return false;

  const region = String(promo.shippingConfig?.applicableRegions || 'all')
    .trim()
    .toLowerCase();
  if (typeof isKerala !== 'boolean' || region === 'all') return true;
  if (region === 'kerala') return isKerala === true;
  if (region === 'outside_kerala') return isKerala === false;
  return true;
}

/**
 * Shared client-side preview discount calculator mirroring backend promotion rules.
 * Final authoritative discount is always validated and calculated on the backend.
 */
export function calculateDiscountForSubtotal(coupon, subtotal, items = null) {
  const numericSubtotal = Math.max(0, Math.round(Number(subtotal) || 0));
  if (!coupon || numericSubtotal <= 0) {
    return { valid: false, discountAmount: 0, eligibleSubtotal: 0, freeQuantity: 0, rewardItems: [], message: '' };
  }

  const couponType = coupon.couponType || 'cart_value';
  const itemsSig = Array.isArray(items) ? buildCouponItemsSignature(items) : null;
  const signatureMatches =
    !Array.isArray(items) ||
    !coupon._evaluatedSignature ||
    coupon._evaluatedSignature === itemsSig;

  // BOGO / Tiered evaluations use backend-computed signature breakdown directly
  if (couponType === 'bogo' || couponType === 'tiered') {
    if (signatureMatches && typeof coupon.discountAmount === 'number') {
      const amt = Math.min(numericSubtotal, Math.max(0, Math.round(coupon.discountAmount)));
      return {
        valid: amt > 0,
        discountAmount: amt,
        eligibleSubtotal: Math.min(numericSubtotal, Math.max(0, Math.round(coupon.eligibleSubtotal || numericSubtotal))),
        freeQuantity: Number(coupon.freeQuantity) || 0,
        rewardItems: Array.isArray(coupon.rewardItems) ? coupon.rewardItems : [],
        message: '',
      };
    }
    return {
      valid: false,
      discountAmount: 0,
      eligibleSubtotal: 0,
      freeQuantity: 0,
      rewardItems: [],
      message: 'Recalculating promotional savings...',
    };
  }

  let baseEligibleSubtotal = numericSubtotal;
  const hasCategoryTargets = Boolean(
    couponType === 'category' ||
      (Array.isArray(coupon.targetCategories) && coupon.targetCategories.length > 0) ||
      coupon.targetCategorySlug ||
      coupon.targetCategoryId
  );
  const hasProductTargets = Boolean(
    couponType === 'product' ||
      (Array.isArray(coupon.targetProductIds) && coupon.targetProductIds.length > 0) ||
      coupon.targetProductId ||
      coupon.targetProductHandle ||
      (Array.isArray(coupon.targetProductHandles) && coupon.targetProductHandles.length > 0)
  );

  if (hasCategoryTargets || hasProductTargets) {
    if (signatureMatches && typeof coupon.eligibleSubtotal === 'number') {
      baseEligibleSubtotal = Math.min(
        numericSubtotal,
        Math.max(0, Math.round(coupon.eligibleSubtotal))
      );
    } else if (Array.isArray(items)) {
      const productIdList = new Set(
        [
          ...(Array.isArray(coupon.targetProductIds) ? coupon.targetProductIds : []),
          coupon.targetProductId,
        ]
          .filter(Boolean)
          .map((v) => String(v?._id || v))
      );
      const productHandleList = new Set(
        [
          coupon.targetProductHandle,
          ...(Array.isArray(coupon.targetProductHandles) ? coupon.targetProductHandles : []),
        ]
          .filter(Boolean)
          .map((h) => String(h).trim().toLowerCase())
      );

      const targetCats =
        Array.isArray(coupon.targetCategories) && coupon.targetCategories.length > 0
          ? coupon.targetCategories
          : coupon.targetCategorySlug || coupon.targetCategoryName
          ? [
              {
                mainCategory: coupon.targetMainCategory || '',
                categorySlug: coupon.targetCategorySlug || coupon.targetCategoryName || '',
              },
            ]
          : [];
      const hasAnyCategoryMeta = items.some((item) => item.subCategory || item.fit || item.swipeCategory);

      const itemMatchesProduct = (item) => {
        if (!hasProductTargets) return false;
        const cleanRef = extractCleanProductRef(item);
        const itemId = String(cleanRef.productId || item.productId || item._id || '').trim();
        const itemHandle = String(cleanRef.handle || item.handle || item.productHandle || '')
          .trim()
          .toLowerCase();
        return Boolean(
          (itemId && productIdList.has(itemId)) ||
            (itemHandle && productHandleList.has(itemHandle)) ||
            (itemId && productHandleList.has(itemId.toLowerCase()))
        );
      };

      const itemMatchesCategory = (item) => {
        if (!hasCategoryTargets || !hasAnyCategoryMeta || targetCats.length === 0) return false;
        return targetCats.some((tc) =>
          doesClientItemMatchCategory(
            item,
            String(tc.mainCategory || '').trim().toUpperCase(),
            tc.categorySlug || tc.categoryName || ''
          )
        );
      };

      if (couponType === 'product') {
        baseEligibleSubtotal = items.reduce((sum, item) => {
          if (!itemMatchesProduct(item)) return sum;
          return sum + getCartItemLinePricing(item, parseNumericPrice).lineTotal;
        }, 0);
      } else if (couponType === 'category') {
        if (hasAnyCategoryMeta && targetCats.some((c) => c.categorySlug || c.categoryName)) {
          baseEligibleSubtotal = items.reduce((sum, item) => {
            if (!itemMatchesCategory(item)) return sum;
            return sum + getCartItemLinePricing(item, parseNumericPrice).lineTotal;
          }, 0);
        } else if (
          typeof coupon.eligibleSubtotal === 'number' &&
          Math.round(Number(coupon.cartSubtotal) || 0) === numericSubtotal
        ) {
          baseEligibleSubtotal = Math.min(numericSubtotal, Math.max(0, Math.round(coupon.eligibleSubtotal)));
        }
      } else {
        // percentage, fixed, first_order, custom with targetCategories and/or targetProductIds
        const canEvaluateCatLocally = !hasCategoryTargets || hasAnyCategoryMeta;
        if (canEvaluateCatLocally) {
          baseEligibleSubtotal = items.reduce((sum, item) => {
            if (itemMatchesCategory(item) || itemMatchesProduct(item)) {
              return sum + getCartItemLinePricing(item, parseNumericPrice).lineTotal;
            }
            return sum;
          }, 0);
        } else if (
          typeof coupon.eligibleSubtotal === 'number' &&
          Math.round(Number(coupon.cartSubtotal) || 0) === numericSubtotal
        ) {
          baseEligibleSubtotal = Math.min(numericSubtotal, Math.max(0, Math.round(coupon.eligibleSubtotal)));
        }
      }
    }

    if (baseEligibleSubtotal <= 0) {
      return {
        valid: false,
        discountAmount: 0,
        eligibleSubtotal: 0,
        freeQuantity: 0,
        rewardItems: [],
        message:
          couponType === 'product'
            ? `Coupon "${coupon.code}" applies only to ${coupon.targetProductTitle || 'the selected product(s)'}.`
            : couponType === 'category'
            ? `Coupon "${coupon.code}" applies only to ${coupon.targetCategoryName || 'the selected category'} products.`
            : `Coupon "${coupon.code}" applies only to selected eligible products or collections.`,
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
      freeQuantity: 0,
      rewardItems: [],
      message: `${thresholdLabel} of ₹${minOrderValue.toLocaleString('en-IN')} is required for "${coupon.code}".`,
    };
  }

  let rawDiscount = 0;
  if (
    couponType === 'free_shipping' ||
    coupon.discountType === 'free_shipping' ||
    coupon.grantsFreeShipping === true
  ) {
    return {
      valid: true,
      discountAmount: 0,
      grantsFreeShipping: true,
      shippingConfig: coupon.shippingConfig || { applicableRegions: 'all' },
      eligibleSubtotal: baseEligibleSubtotal,
      freeQuantity: 0,
      rewardItems: [],
      message: '',
    };
  }
  if (couponType === 'custom' && coupon.discountType === 'none') {
    return {
      valid: true,
      discountAmount: 0,
      isNonDiscountCustom: true,
      grantsFreeShipping: false,
      eligibleSubtotal: baseEligibleSubtotal,
      freeQuantity: 0,
      rewardItems: [],
      message: '',
    };
  }
  if (coupon.discountType === 'percentage') {
    const pct = Number(coupon.discountValue) || 0;
    if (pct <= 0 || pct > 100) {
      return { valid: false, discountAmount: 0, eligibleSubtotal: baseEligibleSubtotal, freeQuantity: 0, rewardItems: [], message: 'Invalid coupon percentage.' };
    }
    rawDiscount = Math.round((baseEligibleSubtotal * pct) / 100);
  } else if (coupon.discountType === 'fixed') {
    rawDiscount = Math.round(Number(coupon.discountValue) || 0);
  } else {
    return { valid: false, discountAmount: 0, eligibleSubtotal: baseEligibleSubtotal, freeQuantity: 0, rewardItems: [], message: 'Invalid coupon format.' };
  }

  const maxCapValue = Number(coupon.maxDiscountAmount) || 0;
  if (maxCapValue > 0) {
    const capType = String(coupon.maxDiscountType || '').trim();
    const usePctCap = capType === 'percentage' ? true : capType === 'fixed' ? false : maxCapValue <= 100;
    const maxCapAmount = usePctCap
      ? Math.round((baseEligibleSubtotal * Math.min(100, maxCapValue)) / 100)
      : Math.round(maxCapValue);
    rawDiscount = Math.min(rawDiscount, maxCapAmount);
  }

  const discountAmount = Math.min(baseEligibleSubtotal, Math.max(0, rawDiscount));
  return {
    valid: discountAmount > 0,
    discountAmount,
    eligibleSubtotal: baseEligibleSubtotal,
    freeQuantity: 0,
    rewardItems: [],
    message: '',
  };
}

export function CartProvider({ children }) {
  // Start empty on SSR and load real persistent items from localStorage on client mount
  const [cartItems, setCartItems] = useState([]);
  const [isCartLoaded, setIsCartLoaded] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [whatsappNumber, setWhatsappNumber] = useState(WHATSAPP_NUMBER);

  // Single Shared Applied Coupon State + Active Automatic Promotion State
  const [appliedDiscount, setAppliedDiscount] = useState(null);
  const [automaticPromotion, setAutomaticPromotion] = useState(null);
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
        // Only retain DB-backed coupons (with explicit discountType or valid promotion type)
        if (
          parsedDiscount &&
          parsedDiscount.code &&
          (['percentage', 'fixed', 'free_shipping', 'none'].includes(parsedDiscount.discountType) ||
            ['bogo', 'tiered', 'free_shipping'].includes(parsedDiscount.couponType)) &&
          Number(parsedDiscount.discountValue || 0) >= 0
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
          const itemsSig = buildCouponItemsSignature(eligibleItems);
          const enrichedDiscount = {
            ...data.data,
            _evaluatedSignature: itemsSig,
          };
          setAppliedDiscount(enrichedDiscount);
          if (data.data.automaticPromotion) {
            setAutomaticPromotion({
              ...data.data.automaticPromotion,
              _evaluatedSignature: itemsSig,
            });
          } else {
            setAutomaticPromotion(null);
          }
          setCouponNotice({ type: 'success', text: data.message });
          return {
            success: true,
            message: data.message || `Coupon "${cleanCode}" applied!`,
            discount: enrichedDiscount,
          };
        }

        return {
          success: false,
          reason: data.reason || '',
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
   * Revalidate both automatic promotions and any applied manual coupon against backend
   */
  const revalidateCoupon = useCallback(
    async (eligibleSubtotal = subtotal, eligibleItems = cartItems) => {
      const targetSubtotal = Math.max(0, Math.round(Number(eligibleSubtotal) || 0));
      if (targetSubtotal <= 0) {
        setAppliedDiscount(null);
        setAutomaticPromotion(null);
        return { valid: false, discountAmount: 0, message: '' };
      }

      const formattedItems = formatCouponValidationItems(eligibleItems);
      const itemsSig = buildCouponItemsSignature(eligibleItems);
      if (couponAbortRef.current) {
        couponAbortRef.current.abort();
      }
      const ctrl = new AbortController();
      couponAbortRef.current = ctrl;
      const reqId = ++couponReqSeqRef.current;

      try {
        const res = await fetch(`${API_BASE_URL}/api/coupons/evaluate-cart`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            code: appliedDiscount?.code || '',
            items: formattedItems,
            subtotal: targetSubtotal,
          }),
        });
        const data = await res.json();
        if (reqId !== couponReqSeqRef.current) {
          return { valid: false, aborted: true, discountAmount: appliedDiscount?.discountAmount || 0, message: '' };
        }

        if (res.ok && data.success) {
          const nextAuto = data.automaticPromotion
            ? { ...data.automaticPromotion, _evaluatedSignature: itemsSig }
            : null;
          setAutomaticPromotion(nextAuto);

          if (appliedDiscount?.code) {
            if (data.manualCoupon) {
              const enrichedDiscount = {
                ...data.manualCoupon,
                _evaluatedSignature: itemsSig,
              };
              setAppliedDiscount(enrichedDiscount);
              return {
                valid: true,
                discount: enrichedDiscount,
                automaticPromotion: nextAuto,
                discountAmount: data.totalDiscountAmount || enrichedDiscount.discountAmount,
                message: '',
              };
            }

            setAppliedDiscount(null);
            const reasonMsg =
              data.manualCouponError?.message ||
              `Coupon "${appliedDiscount.code}" is no longer valid.`;
            setCouponNotice({ type: 'error', text: reasonMsg });
            return {
              valid: false,
              automaticPromotion: nextAuto,
              discountAmount: nextAuto ? nextAuto.discountAmount : 0,
              message: reasonMsg,
            };
          }

          return {
            valid: Boolean(nextAuto),
            automaticPromotion: nextAuto,
            discountAmount: nextAuto ? nextAuto.discountAmount : 0,
            message: '',
          };
        }

        return { valid: false, discountAmount: 0, message: data.message || '' };
      } catch (err) {
        if (err?.name === 'AbortError' || reqId !== couponReqSeqRef.current) {
          return { valid: false, aborted: true, discountAmount: appliedDiscount?.discountAmount || 0, message: '' };
        }
        const localEval = calculateDiscountForSubtotal(appliedDiscount, targetSubtotal, eligibleItems);
        if (!localEval.valid && appliedDiscount?.code) {
          setAppliedDiscount(null);
          if (localEval.message) setCouponNotice({ type: 'error', text: localEval.message });
        }
        return localEval;
      }
    },
    [appliedDiscount, subtotal, cartItems]
  );

  const cartItemsSignature = useMemo(() => buildCouponItemsSignature(cartItems), [cartItems]);

  // Automatically evaluate/revalidate promotions when cart hydrates or cart items/quantities change
  useEffect(() => {
    if (!isCartLoaded) return;

    const currentSig = `${subtotal}::${cartItemsSignature}`;
    const prevSig = prevCartSignatureRef.current;
    prevCartSignatureRef.current = currentSig;

    // Preserve coupon/promo state during direct ProductDetail / QuickBuy checkout with empty cart
    const isDirectCheckout =
      isCheckoutOpen && ['product_detail', 'quick_buy'].includes(checkoutSource);
    if (cartItems.length === 0 && isDirectCheckout) {
      hasHydratedRevalidatedRef.current = true;
      return;
    }

    if (cartItems.length === 0) {
      setAppliedDiscount(null);
      setAutomaticPromotion(null);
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
    isCheckoutOpen,
    checkoutSource,
    revalidateCoupon,
  ]);

  const removeDiscount = useCallback(() => {
    setAppliedDiscount(null);
    setCouponNotice(null);
  }, []);

  const manualDiscountEval = useMemo(
    () => calculateDiscountForSubtotal(appliedDiscount, subtotal, cartItems),
    [appliedDiscount, subtotal, cartItems]
  );

  const autoDiscountEval = useMemo(
    () => calculateDiscountForSubtotal(automaticPromotion, subtotal, cartItems),
    [automaticPromotion, subtotal, cartItems]
  );

  const manualDiscountAmount = manualDiscountEval.valid ? manualDiscountEval.discountAmount : 0;
  const automaticDiscountAmount = autoDiscountEval.valid ? autoDiscountEval.discountAmount : 0;

  const discountAmount = useMemo(
    () => Math.min(subtotal, automaticDiscountAmount + manualDiscountAmount),
    [subtotal, automaticDiscountAmount, manualDiscountAmount]
  );

  const freeQuantity = useMemo(
    () => (autoDiscountEval.freeQuantity || 0) + (manualDiscountEval.freeQuantity || 0),
    [autoDiscountEval.freeQuantity, manualDiscountEval.freeQuantity]
  );

  const rewardItems = useMemo(
    () => [...(autoDiscountEval.rewardItems || []), ...(manualDiscountEval.rewardItems || [])],
    [autoDiscountEval.rewardItems, manualDiscountEval.rewardItems]
  );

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
    if (cartItems.length > 0) {
      setTimeout(() => {
        revalidateCoupon(subtotal, cartItems);
      }, 60);
    } else {
      setAutomaticPromotion(null);
    }
  }, [cartItems, subtotal, revalidateCoupon]);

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
      automaticPromotion,
      manualDiscountAmount,
      automaticDiscountAmount,
      discountAmount,
      freeQuantity,
      rewardItems,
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
      automaticPromotion,
      manualDiscountAmount,
      automaticDiscountAmount,
      discountAmount,
      freeQuantity,
      rewardItems,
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
