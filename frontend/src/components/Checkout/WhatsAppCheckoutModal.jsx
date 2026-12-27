'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  useCart,
  calculateDiscountForSubtotal,
  doesClientPromoGrantFreeShipping,
  buildCouponItemsSignature,
} from '@/context/CartContext';
import { useAuth } from '@/context/AuthContext';
import { trackWhatsAppClick } from '@/lib/trackWhatsApp';
import { parseNumericPrice, formatINR } from '@/lib/priceUtils';
import { getCartItemLinePricing } from '@/lib/shadesAccessories';
import { resolveValidItemColorName } from '@/lib/inventoryUtils';
import { API_BASE_URL, WHATSAPP_NUMBER } from '@/lib/constants';
import CouponAccordion from '@/components/CouponAccordion/CouponAccordion';
import './WhatsAppCheckoutModal.css';

const PAYMENT_METHODS = {
  UPI: 'whatsapp_upi',
  COD: 'whatsapp_cod',
};
const COD_FEE = 50;

/**
 * Self-contained SVG WhatsApp icon to prevent dynamic chunking issues
 */
const WhatsAppIcon = ({ size = 20, className = '' }) => (
  <svg
    viewBox="0 0 448 512"
    fill="currentColor"
    width={size}
    height={size}
    className={className}
    aria-hidden="true"
  >
    <path d="M380.9 97.1C339 55.1 283.2 32 223.9 32c-122.4 0-222 99.6-222 222 0 39.1 10.2 77.3 29.6 111L0 480l117.7-30.9c32.4 17.7 68.9 27 106.1 27h.1c122.3 0 224.1-99.6 224.1-222 0-59.3-25.2-115-67.1-157zm-157 341.6c-33.2 0-65.7-8.9-94-25.7l-6.7-4-69.8 18.3L72 359.2l-4.4-7c-18.5-29.4-28.2-63.3-28.2-98.2 0-101.7 82.8-184.5 184.6-184.5 49.3 0 95.6 19.2 130.4 54.1 34.8 34.9 56.2 81.2 56.1 130.5 0 101.8-84.9 184.6-186.6 184.6zm101.2-138.2c-5.5-2.8-32.8-16.2-37.9-18-5.1-1.9-8.8-2.8-12.5 2.8-3.7 5.6-14.3 18-17.6 21.8-3.2 3.7-6.5 4.2-12 1.4-32.6-16.3-54-29.1-75.5-66-5.7-9.8 5.7-9.1 16.3-30.3 1.8-3.7.9-6.9-.5-9.7-1.4-2.8-12.5-30.1-17.1-41.2-4.5-10.8-9.1-9.3-12.5-9.5-3.2-.2-6.9-.2-10.6-.2-3.7 0-9.7 1.4-14.8 6.9-5.1 5.6-19.4 19-19.4 46.3 0 27.3 19.9 53.7 22.6 57.4 2.8 3.7 39.1 59.7 94.8 83.8 35.2 15.2 49 16.5 66.6 13.9 10.7-1.6 32.8-13.4 37.4-26.4 4.6-13 4.6-24.1 3.2-26.4-1.3-2.5-5-3.9-10.5-6.6z"/>
  </svg>
);

/**
 * Smooth CSS-grid accordion error message wrapper so validation feedback
 * animates smoothly on appear/disappear without re-animating on keystrokes.
 */
const FieldErrorMessage = React.memo(function FieldErrorMessage({ error }) {
  const [renderedError, setRenderedError] = useState(error || '');
  const isVisible = Boolean(error);

  useEffect(() => {
    if (error) {
      setRenderedError(error);
    }
  }, [error]);

  const handleTransitionEnd = (e) => {
    if (e.target === e.currentTarget && !isVisible && e.propertyName === 'grid-template-rows') {
      setRenderedError('');
    }
  };

  return (
    <div
      className={`wa-field__error-collapse ${isVisible ? 'wa-field__error-collapse--visible' : ''}`}
      onTransitionEnd={handleTransitionEnd}
      aria-hidden={!isVisible}
    >
      <div className="wa-field__error-inner">
        {renderedError ? (
          <span className="wa-field__error-msg" role={isVisible ? 'alert' : undefined}>
            {renderedError}
          </span>
        ) : null}
      </div>
    </div>
  );
});

/**
 * Clean any Indian phone string (+91, leading 0, spaces, dashes) to pure 10-digit number
 */
const cleanIndianMobileNumber = (phoneStr) => {
  if (!phoneStr) return '';
  const digitsOnly = String(phoneStr).replace(/\D/g, '');
  if (digitsOnly.length === 12 && digitsOnly.startsWith('91')) {
    return digitsOnly.slice(2);
  }
  if (digitsOnly.length === 11 && digitsOnly.startsWith('0')) {
    return digitsOnly.slice(1);
  }
  if (digitsOnly.length >= 10) {
    return digitsOnly.slice(-10);
  }
  return digitsOnly;
};

/**
 * Validate 6-digit Indian Pincode format (digits only, starting with 1-9)
 */
const isValidIndianPincode = (pincode) => {
  const cleaned = String(pincode || '').trim().replace(/\s/g, '');
  return /^[1-9][0-9]{5}$/.test(cleaned);
};

/**
 * Check if a 6-digit Indian Pincode belongs to Kerala (Prefixes 67, 68, 69)
 */
const isKeralaPincode = (pincode) => {
  const cleaned = String(pincode || '').trim().replace(/\s/g, '');
  if (!isValidIndianPincode(cleaned)) return false;
  return /^(67|68|69)/.test(cleaned);
};

/**
 * Calculate shipping details dynamically based on customer pincode:
 * - Uncalculated if incomplete or invalid pincode
 * - Kerala (Prefixes 67, 68, 69): ₹0 (FREE DELIVERY)
 * - Outside Kerala: ₹50
 */
const getShippingDetails = (pincode) => {
  if (!isValidIndianPincode(pincode)) {
    return {
      isCalculated: false,
      isKerala: false,
      charge: 0,
      label: 'Calculated at pincode',
      message: null,
    };
  }

  if (isKeralaPincode(pincode)) {
    return {
      isCalculated: true,
      isKerala: true,
      charge: 0,
      label: 'FREE (Kerala)',
      message: 'Congratulations! You get FREE delivery.',
    };
  }

  return {
    isCalculated: true,
    isKerala: false,
    charge: 50,
    label: '₹50 (Outside Kerala)',
    message: 'A delivery charge of ₹50 applies.',
  };
};

/**
 * Generate a clean, unique order reference ID (e.g. VC-20261128-8472)
 */
const generateOrderReference = () => {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  return `VC-${dateStr}-${randomSuffix}`;
};

export default function WhatsAppCheckoutModal() {
  const {
    isCheckoutOpen,
    checkoutItems,
    checkoutSource,
    closeCheckout,
    appliedDiscount,
    automaticPromotion,
    revalidateCoupon,
    revalidateCartInventory,
  } = useCart();

  const { user, isAuthenticated, addresses } = useAuth();

  // Form Field States
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    address: '',
    pincode: '',
  });

  // Inline Validation Error State
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});

  // Submission / Loading / Fallback States
  const [paymentMethod, setPaymentMethod] = useState(PAYMENT_METHODS.UPI);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const [popupBlockedUrl, setPopupBlockedUrl] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [orderId, setOrderId] = useState('');
  const createdOrderRef = useRef({ orderNumber: '', verifiedSummary: null, whatsappUrl: '', signature: '' });

  const modalRef = useRef(null);
  const firstInputRef = useRef(null);

  // Generate / refresh order reference and prefill logged-in user data whenever checkout opens
  useEffect(() => {
    if (isCheckoutOpen) {
      setOrderId(generateOrderReference());
      setPaymentMethod(PAYMENT_METHODS.UPI);
      setErrors({});
      setTouched({});
      setPopupBlockedUrl('');
      setCheckoutError('');
      createdOrderRef.current = { orderNumber: '', verifiedSummary: null, whatsappUrl: '', signature: '' };
      isSubmittingRef.current = false;
      setIsSubmitting(false);
      if (checkoutSource === 'cart_drawer' && revalidateCartInventory) {
        revalidateCartInventory().then((res) => {
          if (res && res.ok === false && res.issues?.length > 0) {
            setCheckoutError(res.issues[0]);
          }
        });
      }

      // Pre-fill user data if logged in
      if (user) {
        const defaultAddr = addresses?.find((a) => a.isDefault) || addresses?.[0];
        const defaultName = (user.name || user.fullName || defaultAddr?.name || '').trim();
        const rawPhone = user.mobileNumber || user.phone || user.phoneNumber || defaultAddr?.phone || '';
        const cleanedPhone = cleanIndianMobileNumber(rawPhone);

        setFormData((prev) => ({
          name: prev.name ? prev.name : defaultName,
          phone: prev.phone ? prev.phone : cleanedPhone,
          address: prev.address
            ? prev.address
            : defaultAddr
            ? [defaultAddr.street, defaultAddr.city, defaultAddr.state].filter(Boolean).join(', ')
            : '',
          pincode: prev.pincode
            ? prev.pincode
            : defaultAddr?.postalCode
            ? String(defaultAddr.postalCode).replace(/\D/g, '').slice(0, 6)
            : '',
        }));
      }

      // Auto-focus the first empty field for frictionless checkout
      const timer = setTimeout(() => {
        const nameVal = (user?.name || user?.fullName || formData.name || '').trim();
        const rawPhone = user?.mobileNumber || user?.phone || user?.phoneNumber || formData.phone || '';
        const phoneVal = cleanIndianMobileNumber(rawPhone);
        const addrVal = (formData.address || '').trim();

        if (!nameVal && firstInputRef.current) {
          firstInputRef.current.focus();
        } else if (!phoneVal) {
          document.getElementById('checkout-phone')?.focus();
        } else if (!addrVal) {
          document.getElementById('checkout-address')?.focus();
        } else {
          document.getElementById('checkout-pincode')?.focus();
        }
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [isCheckoutOpen, user, addresses]);

  // Lock background scroll cleanly while preserving previous overflow state
  useEffect(() => {
    if (typeof document === 'undefined' || !isCheckoutOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isCheckoutOpen]);

  // Escape key listener to close modal (guarded while submitting)
  useEffect(() => {
    if (typeof window === 'undefined' || !isCheckoutOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isSubmittingRef.current) {
        closeCheckout();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isCheckoutOpen, closeCheckout]);

  // Validate individual field or entire form
  const validateField = (field, value) => {
    const trimmed = (value || '').trim();

    switch (field) {
      case 'name':
        if (!trimmed) {
          return 'Full Name is required.';
        }
        if (trimmed.length < 2) {
          return 'Name must be at least 2 characters.';
        }
        return '';

      case 'phone': {
        if (!trimmed) {
          return 'Phone Number is required.';
        }
        // Normalize: strip leading +91, 91, 0, spaces, and dashes
        const cleaned = trimmed.replace(/^(\+91|91|0)/, '').replace(/[\s-]/g, '');
        // Validate strictly 10 digits starting with 6, 7, 8, or 9
        const indianPhoneRegex = /^[6-9]\d{9}$/;
        if (!indianPhoneRegex.test(cleaned)) {
          return 'Please enter a valid 10-digit Indian mobile number (e.g. 9876543210).';
        }
        return '';
      }

      case 'address':
        if (!trimmed) {
          return 'Delivery Address is required.';
        }
        if (trimmed.length < 10) {
          return 'Please enter a complete address (Flat/House, Street, Area, City, State).';
        }
        return '';

      case 'pincode': {
        if (!trimmed) {
          return 'Pincode is required.';
        }
        const cleaned = trimmed.replace(/\s/g, '');
        // Indian pincode: 6 digits, first digit 1-9
        const pincodeRegex = /^[1-9][0-9]{5}$/;
        if (!pincodeRegex.test(cleaned)) {
          return 'Please enter a valid 6-digit postal pincode (e.g. 560001).';
        }
        return '';
      }

      default:
        return '';
    }
  };

  const handleInputChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (touched[field]) {
      const fieldError = validateField(field, value);
      setErrors((prev) => (prev[field] === fieldError ? prev : { ...prev, [field]: fieldError }));
    }
  };

  const handleBlur = (field) => {
    setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
    const fieldError = validateField(field, formData[field]);
    setErrors((prev) => (prev[field] === fieldError ? prev : { ...prev, [field]: fieldError }));
  };

  // Revalidate applied coupon and discover automatic promotions whenever checkout opens against actual checkout items
  const lastValidatedCheckoutKeyRef = useRef('');
  useEffect(() => {
    if (!isCheckoutOpen) {
      lastValidatedCheckoutKeyRef.current = '';
      return;
    }
    if (checkoutItems.length === 0) return;

    const checkoutSub = checkoutItems.reduce(
      (sum, item) => sum + getCartItemLinePricing(item, parseNumericPrice).lineTotal,
      0
    );
    const itemsSig = buildCouponItemsSignature(checkoutItems);
    const key = `${appliedDiscount?.code || 'AUTO'}::${checkoutSource}::${checkoutSub}::${itemsSig}`;

    if (lastValidatedCheckoutKeyRef.current === key) return;
    lastValidatedCheckoutKeyRef.current = key;

    const isDirect = ['product_detail', 'quick_buy'].includes(checkoutSource);
    const sigMismatch =
      appliedDiscount && appliedDiscount._evaluatedSignature !== itemsSig;
    if ((isDirect && !appliedDiscount) || !appliedDiscount || sigMismatch) {
      revalidateCoupon(checkoutSub, checkoutItems);
    }
  }, [isCheckoutOpen, checkoutSource, checkoutItems, appliedDiscount, revalidateCoupon]);

  // Safe items fallback (skip calculations while modal is closed)
  const items = useMemo(
    () => (isCheckoutOpen && Array.isArray(checkoutItems) && checkoutItems.length > 0 ? checkoutItems : []),
    [isCheckoutOpen, checkoutItems]
  );

  // Live Calculations (integer INR, synchronous)
  const totalQuantity = useMemo(
    () => items.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0),
    [items]
  );
  const subtotal = useMemo(
    () =>
      Math.max(
        0,
        Math.round(
          items.reduce((sum, item) => sum + getCartItemLinePricing(item, parseNumericPrice).lineTotal, 0)
        )
      ),
    [items]
  );

  // Dynamic Pincode-Based Shipping Calculation (Kerala = ₹0, Outside Kerala = ₹50) + Free Shipping Promo + Independent COD Fee (₹50)
  const shippingInfo = useMemo(() => getShippingDetails(formData.pincode), [formData.pincode]);
  const discountEval = useMemo(
    () => calculateDiscountForSubtotal(appliedDiscount, subtotal, items),
    [appliedDiscount, subtotal, items]
  );
  const autoDiscountEval = useMemo(
    () => calculateDiscountForSubtotal(automaticPromotion, subtotal, items),
    [automaticPromotion, subtotal, items]
  );
  const manualFreeShipping = Boolean(
    discountEval.valid &&
      doesClientPromoGrantFreeShipping(appliedDiscount, shippingInfo.isCalculated ? shippingInfo.isKerala : null)
  );
  const autoFreeShipping = Boolean(
    autoDiscountEval.valid &&
      doesClientPromoGrantFreeShipping(automaticPromotion, shippingInfo.isCalculated ? shippingInfo.isKerala : null)
  );
  const hasFreeShippingPromo = manualFreeShipping || autoFreeShipping;
  const freeShippingCode = manualFreeShipping
    ? appliedDiscount?.code || ''
    : autoFreeShipping
    ? automaticPromotion?.code || ''
    : '';
  const shippingCharge = hasFreeShippingPromo ? 0 : Math.round(shippingInfo.charge);
  const codFee = paymentMethod === PAYMENT_METHODS.COD ? COD_FEE : 0;
  const manualDiscountVal = discountEval.valid ? Math.max(0, Math.round(discountEval.discountAmount)) : 0;
  const autoDiscountVal = autoDiscountEval.valid ? Math.max(0, Math.round(autoDiscountEval.discountAmount)) : 0;
  const discountVal = Math.min(subtotal, manualDiscountVal + autoDiscountVal);
  const totalRewardItems = useMemo(
    () => [...(autoDiscountEval.rewardItems || []), ...(discountEval.rewardItems || [])],
    [autoDiscountEval.rewardItems, discountEval.rewardItems]
  );
  const totalFreeQty = (autoDiscountEval.freeQuantity || 0) + (discountEval.freeQuantity || 0);
  const grandTotal = Math.max(0, subtotal - discountVal + shippingCharge + codFee);

  /**
   * Builds the formatted WhatsApp order text with server-verified totals, payment method, COD fee, and promotion discount
   */
  const buildWhatsAppMessage = (currentRef, verifiedSummary = null) => {
    const msgSubtotal = Math.round(verifiedSummary?.subtotal ?? subtotal);
    const msgDiscountCode =
      verifiedSummary?.discountCode ??
      (discountVal > 0 || hasFreeShippingPromo
        ? (appliedDiscount?.code || automaticPromotion?.code || '')
        : '');
    const msgDiscountVal = Math.round(verifiedSummary?.discountAmount ?? discountVal);
    const msgFreeShipping = Boolean(
      verifiedSummary?.promotionBreakdown?.freeShipping ?? hasFreeShippingPromo
    );
    const msgCouponType =
      verifiedSummary?.couponType ?? (appliedDiscount?.couponType || automaticPromotion?.couponType || '');
    const msgTargetCategoryName =
      verifiedSummary?.targetCategoryName ?? (appliedDiscount?.targetCategoryName || '');
    const msgTargetProductTitle =
      verifiedSummary?.targetProductTitle ?? (appliedDiscount?.targetProductTitle || '');
    const msgMinOrderValue =
      verifiedSummary?.minOrderValue ?? (Number(appliedDiscount?.minOrderValue) || 0);
    const msgEligibleSubtotal =
      verifiedSummary?.eligibleSubtotal ??
      (discountEval.eligibleSubtotal || autoDiscountEval.eligibleSubtotal || appliedDiscount?.eligibleSubtotal || msgSubtotal);
    const msgPromoBreakdown = verifiedSummary?.promotionBreakdown || null;
    const msgRewardItems = msgPromoBreakdown?.rewardItems?.length
      ? msgPromoBreakdown.rewardItems
      : totalRewardItems;
    const msgFreeQty = msgPromoBreakdown?.freeQuantity ?? totalFreeQty;
    const msgShipping = Math.round(verifiedSummary?.shippingFee ?? shippingCharge);
    const msgPaymentMethod = verifiedSummary?.paymentMethod || paymentMethod;
    const isCodOrder = msgPaymentMethod === PAYMENT_METHODS.COD;
    const msgCodFee = Math.round(verifiedSummary?.codFee ?? (isCodOrder ? COD_FEE : 0));
    const msgFinalTotal = Math.round(
      verifiedSummary?.totalAmount ?? Math.max(0, msgSubtotal - msgDiscountVal + msgShipping + msgCodFee)
    );

    const typeLabelMap = {
      category: 'Category-Based',
      product: 'Product-Based',
      cart_value: 'Cart Value-Based',
      percentage: 'Percentage Discount',
      fixed: 'Fixed Discount',
      free_shipping: 'Free Shipping',
      first_order: 'First Order Exclusive',
      bogo: 'Buy X Get Y (BOGO)',
      tiered: 'Tiered Volume Offer',
      custom: 'Custom / Campaign Offer',
      mixed: 'Combined Promotion',
    };

    const lines = [
      '*Hello VEYNCORE!*',
      '',
      'I would like to place an order.',
      '',
      `*Order Reference:* ${currentRef}`,
      '*Order Source:* VEYNCORE Website',
      `*Total Products:* ${totalQuantity}`,
      ''
    ];

    // Repeat PRODUCT DETAILS for each product
    const summaryItems =
      Array.isArray(verifiedSummary?.items) && verifiedSummary.items.length > 0
        ? verifiedSummary.items
        : items;

    summaryItems.forEach((item, idx) => {
      const clientFallback = items[idx] || {};
      const pricing = getCartItemLinePricing(
        {
          ...clientFallback,
          ...item,
          price: item.basePrice ?? item.price ?? clientFallback.basePrice ?? clientFallback.price,
          basePrice: item.basePrice ?? clientFallback.basePrice,
          quantity: item.quantity ?? clientFallback.quantity,
          selectedAccessories: Array.isArray(item.selectedAccessories)
            ? item.selectedAccessories
            : Array.isArray(clientFallback.selectedAccessories)
            ? clientFallback.selectedAccessories
            : [],
        },
        parseNumericPrice
      );
      const lineTotal =
        item.itemTotal !== undefined && item.itemTotal !== null
          ? Math.round(Number(item.itemTotal))
          : pricing.lineTotal;
      const colour =
        resolveValidItemColorName(item) ||
        resolveValidItemColorName(clientFallback);
      const skuVal = item.sku || clientFallback.sku || '';
      const itemAccessories = pricing.selectedAccessories;

      lines.push('*PRODUCT DETAILS*');
      lines.push('');
      lines.push(`*Product:* ${item.title || clientFallback.title || 'Product'}`);
      if (colour) {
        lines.push(`*Colour:* ${colour}`);
      }
      lines.push(`*Size:* ${item.size || clientFallback.size || 'ONE SIZE'}`);
      if (skuVal) {
        lines.push(`*SKU:* ${skuVal}`);
      }
      if (itemAccessories.length > 0) {
        lines.push(`*Base Price:* ₹${pricing.basePrice.toLocaleString('en-IN')}`);
        lines.push(`*Product Quantity:* ${pricing.productQty}`);
        lines.push('*ADD-ONS:*');
        itemAccessories.forEach((acc) => {
          const accQty = Math.max(1, Number(acc.quantity || 1));
          const accUnit = Number(acc.price || 0);
          lines.push(
            `  • ${acc.label}: ${accQty} × ₹${accUnit.toLocaleString('en-IN')} = ₹${(accUnit * accQty).toLocaleString('en-IN')}`
          );
        });
      } else {
        lines.push(`*Quantity:* ${pricing.productQty}`);
        lines.push(`*Unit Price:* ₹${pricing.basePrice.toLocaleString('en-IN')}`);
      }
      lines.push(`*Item Total:* ₹${lineTotal.toLocaleString('en-IN')}`);
      lines.push(`*Product Link:* ${item.url || clientFallback.url || ''}`);
      lines.push('');
    });

    // ORDER SUMMARY
    lines.push('*ORDER SUMMARY*');
    lines.push('');
    lines.push(`*Subtotal:* ₹${msgSubtotal.toLocaleString('en-IN')}`);
    if (msgDiscountCode && (msgDiscountVal > 0 || msgFreeShipping)) {
      lines.push(`*Coupon:* ${msgDiscountCode}`);
      if (msgCouponType && typeLabelMap[msgCouponType]) {
        lines.push(`*Type:* ${typeLabelMap[msgCouponType]}`);
      }
      if (msgCouponType === 'category') {
        if (msgTargetCategoryName) {
          lines.push(`*Category:* ${msgTargetCategoryName}`);
        }
        lines.push(`*Eligible Subtotal:* ₹${Number(msgEligibleSubtotal).toLocaleString('en-IN')}`);
      } else if (msgCouponType === 'product') {
        if (msgTargetProductTitle) {
          lines.push(`*Product:* ${msgTargetProductTitle}`);
        }
        lines.push(`*Eligible Subtotal:* ₹${Number(msgEligibleSubtotal).toLocaleString('en-IN')}`);
      } else if (msgCouponType === 'cart_value') {
        if (msgMinOrderValue > 0) {
          lines.push(`*Minimum Cart Subtotal:* ₹${Number(msgMinOrderValue).toLocaleString('en-IN')}`);
        }
        lines.push(`*Cart Subtotal:* ₹${msgSubtotal.toLocaleString('en-IN')}`);
      }
      if (msgPromoBreakdown?.rulesSummary) {
        lines.push(`*Offer Rule:* ${msgPromoBreakdown.rulesSummary}`);
      } else if (msgCouponType === 'custom') {
        const customTitle = verifiedSummary?.customOfferTitle || appliedDiscount?.customOfferTitle || '';
        if (customTitle) {
          lines.push(`*Offer:* ${customTitle}`);
        }
      }
      if (msgRewardItems && msgRewardItems.length > 0) {
        lines.push(
          `*Reward Items:* ${msgRewardItems.map((rw) => `${rw.title} × ${rw.quantity}`).join(', ')}`
        );
      }
      if (msgFreeQty > 0) {
        lines.push(`*Free Items:* ${msgFreeQty}`);
      }
      if (msgDiscountVal > 0) {
        lines.push(`*Discount:* -₹${msgDiscountVal.toLocaleString('en-IN')}`);
      }
      if (msgFreeShipping) {
        lines.push(`*Shipping Benefit:* FREE SHIPPING`);
      }
    }
    lines.push(`*Delivery Charge:* ${msgShipping === 0 ? 'FREE (₹0)' : `₹${msgShipping.toLocaleString('en-IN')}`}`);
    if (isCodOrder || msgCodFee > 0) {
      lines.push(`*COD Fee:* ₹${msgCodFee.toLocaleString('en-IN')}`);
    }
    lines.push(`*Final Total:* ₹${msgFinalTotal.toLocaleString('en-IN')}`);
    lines.push('');

    // PAYMENT DETAILS
    lines.push('*PAYMENT DETAILS*');
    lines.push('');
    if (isCodOrder) {
      lines.push('*Payment Method:* Cash on Delivery (COD)');
      lines.push('*Payment Status:* Cash on Delivery');
      lines.push(`*COD Fee:* ₹${msgCodFee.toLocaleString('en-IN')}`);
    } else {
      lines.push('*Payment Method:* UPI / Prepaid');
      lines.push('*Payment Status:* Awaiting UPI Payment');
      lines.push('Payment instructions will be shared by the VEYNCORE team after order confirmation.');
    }
    lines.push('');

    // CUSTOMER DETAILS
    const cleanedPhone = (formData.phone || '').trim().replace(/^(\+91|91|0)/, '').replace(/[\s-]/g, '');

    lines.push('*CUSTOMER DETAILS*');
    lines.push('');
    lines.push(`*Name:* ${(formData.name || '').trim()}`);
    lines.push(`*Delivery Address:* ${(formData.address || '').trim()}`);
    lines.push(`*Pincode:* ${(formData.pincode || '').trim()}`);
    lines.push(`*Phone Number:* ${cleanedPhone}`);
    lines.push('');
    lines.push(
      isCodOrder
        ? '*Please confirm my Cash on Delivery order!*'
        : '*Please confirm my order and share payment instructions!*'
    );

    return lines.join('\n');
  };

  /**
   * Form submission handler
   * Persists the Order record to MongoDB via backend API,
   * then launches WhatsApp with the confirmed order reference.
   */
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmittingRef.current || isSubmitting) return;

    // Mark all as touched
    const newTouched = {
      name: true,
      phone: true,
      address: true,
      pincode: true,
    };
    setTouched(newTouched);

    // Validate all fields
    const newErrors = {
      name: validateField('name', formData.name),
      phone: validateField('phone', formData.phone),
      address: validateField('address', formData.address),
      pincode: validateField('pincode', formData.pincode),
    };
    setErrors(newErrors);

    const hasErrors = Object.values(newErrors).some((err) => Boolean(err));
    if (hasErrors) {
      // Focus the first invalid field
      const firstInvalidKey = Object.keys(newErrors).find((k) => Boolean(newErrors[k]));
      const el = document.getElementById(`checkout-${firstInvalidKey}`);
      if (el) el.focus();
      return;
    }

    if (items.length === 0) {
      alert('Your checkout list is empty.');
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setCheckoutError('');

    // Only reuse cached createdOrderRef if customer/items/payment/coupon signature has not changed since popup block
    const submitSignature = `${(formData.name || '').trim()}|${(formData.phone || '').trim()}|${(formData.address || '').trim()}|${(formData.pincode || '').trim()}|${paymentMethod}|${appliedDiscount?.code || ''}|${buildCouponItemsSignature(items)}`;
    if (
      createdOrderRef.current.orderNumber &&
      createdOrderRef.current.whatsappUrl &&
      createdOrderRef.current.signature === submitSignature
    ) {
      const retryWin = window.open(createdOrderRef.current.whatsappUrl, '_blank', 'noopener,noreferrer');
      if (!retryWin || retryWin.closed || typeof retryWin.closed === 'undefined') {
        setPopupBlockedUrl(createdOrderRef.current.whatsappUrl);
        isSubmittingRef.current = false;
        setIsSubmitting(false);
      } else {
        setTimeout(() => {
          isSubmittingRef.current = false;
          setIsSubmitting(false);
          closeCheckout();
        }, 500);
      }
      return;
    }

    try {
      // Revalidate applied coupon & automatic promotions against backend before generating final order
      let activeDiscountCode = appliedDiscount?.code || '';
      if (activeDiscountCode) {
        const recheck = await revalidateCoupon(subtotal, items);
        if (!recheck.valid && !recheck.aborted) {
          setCheckoutError(recheck.message || `Coupon "${activeDiscountCode}" is no longer valid for this order.`);
          isSubmittingRef.current = false;
          setIsSubmitting(false);
          return;
        }
        activeDiscountCode = recheck.discount?.code || activeDiscountCode;
      }

      let currentRef = orderId || generateOrderReference();
      let verifiedSummary = null;

      // 1. Prepare Order Payload for Server Persistence
      const orderPayload = {
        customer: {
          name: (formData.name || '').trim(),
          phone: (formData.phone || '').trim(),
          email: user?.email || '',
          userId: user?._id || user?.id || null,
        },
        shippingAddress: {
          addressLine: (formData.address || '').trim(),
          pincode: (formData.pincode || '').trim(),
        },
        items: items.map((item) => {
          const itemPricing = getCartItemLinePricing(item, parseNumericPrice);
          const cleanColor = resolveValidItemColorName(item);
          return {
            productId: item.productId || item._id || null,
            handle: item.handle || '',
            title: item.title || 'Product',
            color: cleanColor,
            colorName: cleanColor,
            colorHex: cleanColor || item.colorId ? item.colorHex || '' : '',
            colorId: item.colorId || '',
            variantId: item.variantId || '',
            sku: item.sku || '',
            size: item.size || 'ONE SIZE',
            quantity: itemPricing.productQty,
            price: itemPricing.basePrice,
            selectedAccessories: itemPricing.selectedAccessories.map((a) => ({
              key: a.key,
              quantity: a.quantity,
            })),
            url: item.url || '',
            thumbnail: item.image || item.thumbnail || '',
          };
        }),
        discountCode: activeDiscountCode,
        paymentMethod,
        source: checkoutSource || 'whatsapp_checkout',
        orderNumber: currentRef,
        orderRef: currentRef,
      };

      // 2. Authoritative Server-Side Stock Validation & Reservation in MongoDB before WhatsApp (bounded timeout)
      let orderRes;
      let orderJson;
      const orderController = new AbortController();
      const orderTimeout = window.setTimeout(() => orderController.abort(), 15000);
      try {
        const authToken =
          typeof window !== 'undefined' ? localStorage.getItem('veyncore_token') || '' : '';
        orderRes = await fetch(`${API_BASE_URL}/api/orders`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          signal: orderController.signal,
          body: JSON.stringify(orderPayload),
        });
        window.clearTimeout(orderTimeout);
        orderJson = await orderRes.json().catch(() => ({}));
      } catch (networkErr) {
        window.clearTimeout(orderTimeout);
        setCheckoutError(
          'Unable to verify live inventory right now. Please check your connection and try again.'
        );
        isSubmittingRef.current = false;
        setIsSubmitting(false);
        return;
      }

      if (!orderRes.ok || !orderJson?.success) {
        const errMessage =
          orderJson?.message ||
          'One or more items in your order are no longer available in the requested quantity.';
        setCheckoutError(errMessage);
        if (checkoutSource === 'cart_drawer' && revalidateCartInventory) {
          revalidateCartInventory().catch(() => {});
        }
        isSubmittingRef.current = false;
        setIsSubmitting(false);
        return;
      }

      if (orderJson.orderNumber) {
        currentRef = orderJson.orderNumber;
        setOrderId(currentRef);
      }
      if (orderJson.order) {
        verifiedSummary = {
          subtotal: orderJson.order.subtotal,
          discountCode: orderJson.order.discountCode,
          discountAmount: orderJson.order.discountAmount,
          couponType: orderJson.order.couponType,
          targetCategoryName: orderJson.order.targetCategoryName,
          targetProductTitle: orderJson.order.targetProductTitle,
          minOrderValue: orderJson.order.minOrderValue,
          eligibleSubtotal: orderJson.order.eligibleSubtotal,
          shippingFee: orderJson.order.shippingFee,
          codFee: orderJson.order.codFee,
          totalAmount: orderJson.order.totalAmount,
          customOfferTitle: orderJson.order.customOfferTitle || '',
          promotionBreakdown: orderJson.order.promotionBreakdown || null,
          paymentMethod: orderJson.order.paymentMethod,
          paymentStatus: orderJson.order.paymentStatus,
          items: orderJson.order.items,
        };
      }

      // 3. Construct WhatsApp Message with Order Reference & Verified Totals
      const finalPayable = verifiedSummary?.totalAmount ?? grandTotal;
      const message = buildWhatsAppMessage(currentRef, verifiedSummary);
      const targetNumber = WHATSAPP_NUMBER || '919446391166';
      const whatsappUrl = `https://wa.me/${targetNumber}?text=${encodeURIComponent(message)}`;

      // 4. Analytics Click Track
      trackWhatsAppClick({
        productHandle: items.map((i) => i.handle || i.id || '').join(', '),
        productTitle: items.map((i) => i.title || '').join(', '),
        size: items.map((i) => i.size || '').join(', '),
        price: finalPayable,
        quantity: totalQuantity,
        source: checkoutSource || 'product_detail',
        userPhone: formData.phone,
      });

      // 5. Cache persisted order details for safe retry if popup blocked, then open WhatsApp
      createdOrderRef.current = {
        orderNumber: currentRef,
        verifiedSummary,
        whatsappUrl,
        signature: submitSignature,
      };
      const win = window.open(whatsappUrl, '_blank', 'noopener,noreferrer');

      if (!win || win.closed || typeof win.closed === 'undefined') {
        // Popup was blocked by browser
        setPopupBlockedUrl(whatsappUrl);
        isSubmittingRef.current = false;
        setIsSubmitting(false);
      } else {
        // Short delay then close checkout modal
        setTimeout(() => {
          isSubmittingRef.current = false;
          setIsSubmitting(false);
          closeCheckout();
        }, 800);
      }
    } catch (err) {
      console.error('[Checkout Error]', err);
      isSubmittingRef.current = false;
      setIsSubmitting(false);
      alert('An error occurred while launching WhatsApp. Please try again.');
    }
  };

  if (!isCheckoutOpen) return null;

  return (
    <div
      className="wa-checkout-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-modal-title"
    >
      {/* Backdrop */}
      <div
        className="wa-checkout-modal__backdrop"
        onClick={() => {
          if (!isSubmitting) closeCheckout();
        }}
        aria-hidden="true"
      />

      {/* Main Modal Card */}
      <div className="wa-checkout-modal__card" ref={modalRef}>
        {/* Top Header */}
        <header className="wa-checkout-modal__header">
          <h2 id="checkout-modal-title" className="wa-checkout-modal__title">
            DELIVERY DETAILS
          </h2>

          <button
            type="button"
            className="wa-checkout-modal__close-btn"
            onClick={() => {
              if (!isSubmitting) closeCheckout();
            }}
            disabled={isSubmitting}
            aria-label="Close checkout modal"
          >
            ✕
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="wa-checkout-modal__body">
          {/* Order Items Preview Card */}
          <section className="wa-checkout-items">
            <div className="wa-checkout-items__header">
              <span className="wa-checkout-items__label">ORDER ITEMS</span>
              <span className="wa-checkout-items__count">
                {totalQuantity} {totalQuantity === 1 ? 'item' : 'items'}
              </span>
            </div>

            <div className="wa-checkout-items__list">
              {items.map((item, idx) => {
                const itemPricing = getCartItemLinePricing(item, parseNumericPrice);
                const displayColor = resolveValidItemColorName(item);

                return (
                  <div
                    key={item.id || `${item.handle || idx}-${item.colorId || displayColor}-${item.size || 'default'}`}
                    className="wa-checkout-item"
                  >
                    <div className="wa-checkout-item__thumb">
                      <img
                        src={item.image || '/images/hero/hero-card-3.jpg'}
                        alt={item.title || 'Product'}
                        loading="lazy"
                        onError={(e) => {
                          e.target.onerror = null;
                          e.target.src = '/images/hero/hero-card-3.jpg';
                        }}
                      />
                    </div>
                    <div className="wa-checkout-item__meta">
                      <h4 className="wa-checkout-item__title">{item.title}</h4>
                      <div className="wa-checkout-item__specs">
                        {displayColor && (
                          <span
                            className="wa-checkout-item__pill"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                          >
                            {item.colorHex && (
                              <span
                                style={{
                                  width: '8px',
                                  height: '8px',
                                  borderRadius: '50%',
                                  backgroundColor: item.colorHex,
                                  border: '1px solid rgba(0,0,0,0.2)',
                                  display: 'inline-block',
                                }}
                                aria-hidden="true"
                              />
                            )}
                            Color: {displayColor}
                          </span>
                        )}
                        <span className="wa-checkout-item__pill">Size: {item.size || 'ONE SIZE'}</span>
                        {item.sku && <span className="wa-checkout-item__pill">SKU: {item.sku}</span>}
                        <span className="wa-checkout-item__pill">Qty: {itemPricing.productQty}</span>
                      </div>
                      {itemPricing.selectedAccessories.length > 0 && (
                        <div className="wa-checkout-item__accessories">
                          <span className="wa-checkout-item__acc-pill wa-checkout-item__acc-pill--base">
                            Base: {formatINR(itemPricing.basePrice)}
                            {itemPricing.productQty > 1 ? ` × ${itemPricing.productQty}` : ''}
                          </span>
                          {itemPricing.selectedAccessories.map((acc) => {
                            const accQty = Math.max(1, Number(acc.quantity || 1));
                            const accUnit = Number(acc.price || 0);
                            return (
                              <span key={acc.key || acc.label} className="wa-checkout-item__acc-pill">
                                + {acc.label} ({accQty} × {formatINR(accUnit)} = {formatINR(accUnit * accQty)})
                              </span>
                            );
                          })}
                        </div>
                      )}
                      <div className="wa-checkout-item__price">
                        {formatINR(itemPricing.lineTotal)}
                        {itemPricing.productQty > 1 && (
                          <span className="wa-checkout-item__unit-price">
                            ({formatINR(itemPricing.basePrice)} each)
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Delivery Form */}
          <form id="wa-delivery-form" onSubmit={handleSubmit} className="wa-delivery-form" noValidate>
            <div className="wa-delivery-form__intro">
              <div className="wa-delivery-form__intro-row">
                <h3 className="wa-delivery-form__heading">Delivery Details</h3>
               
              </div>
            </div>

            {/* Full Name Floating Field */}
            <div className={`wa-floating-field ${formData.name ? 'wa-floating-field--filled' : ''} ${touched.name && errors.name ? 'wa-floating-field--error' : ''}`}>
              <input
                ref={firstInputRef}
                id="checkout-name"
                type="text"
                className="wa-floating-input"
                placeholder="e.g. Rahul Sharma"
                value={formData.name}
                onChange={(e) => handleInputChange('name', e.target.value)}
                onBlur={() => handleBlur('name')}
                autoComplete="name"
              />
              <label htmlFor="checkout-name" className="wa-floating-label">
                Full Name <span className="wa-field__required">*</span>
              </label>
              <FieldErrorMessage error={touched.name ? errors.name : ''} />
            </div>

            {/* Phone Number Floating Field */}
            <div className={`wa-floating-field ${formData.phone ? 'wa-floating-field--filled' : ''} ${touched.phone && errors.phone ? 'wa-floating-field--error' : ''}`}>
              <div className="wa-floating-phone-wrap">
                <span className="wa-floating-phone-prefix">+91</span>
                <div className="wa-floating-phone-input-box">
                  <input
                    id="checkout-phone"
                    type="tel"
                    className="wa-floating-input wa-floating-input--phone"
                    placeholder="10-digit mobile number"
                    maxLength={13}
                    value={formData.phone}
                    onChange={(e) => handleInputChange('phone', e.target.value)}
                    onBlur={() => handleBlur('phone')}
                    autoComplete="tel"
                  />
                  <label htmlFor="checkout-phone" className="wa-floating-label">
                    Phone Number (WhatsApp) <span className="wa-field__required">*</span>
                  </label>
                </div>
              </div>
              <FieldErrorMessage error={touched.phone ? errors.phone : ''} />
            </div>

            {/* Delivery Address Floating Field */}
            <div className={`wa-floating-field wa-floating-field--textarea ${formData.address ? 'wa-floating-field--filled' : ''} ${touched.address && errors.address ? 'wa-floating-field--error' : ''}`}>
              <textarea
                id="checkout-address"
                rows={3}
                className="wa-floating-textarea"
                placeholder="Flat / House No., Building, Street, Area, Landmark, City, State"
                value={formData.address}
                onChange={(e) => handleInputChange('address', e.target.value)}
                onBlur={() => handleBlur('address')}
                autoComplete="street-address"
              />
              <label htmlFor="checkout-address" className="wa-floating-label">
                Delivery Address <span className="wa-field__required">*</span>
              </label>
              <FieldErrorMessage error={touched.address ? errors.address : ''} />
            </div>

            {/* Pincode Floating Field */}
            <div className={`wa-floating-field ${formData.pincode ? 'wa-floating-field--filled' : ''} ${touched.pincode && errors.pincode ? 'wa-floating-field--error' : ''}`}>
              <input
                id="checkout-pincode"
                type="text"
                inputMode="numeric"
                maxLength={6}
                className="wa-floating-input wa-floating-input--pincode"
                placeholder="6-digit Pincode"
                value={formData.pincode}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/[^0-9]/g, '');
                  handleInputChange('pincode', cleaned);
                }}
                onBlur={() => handleBlur('pincode')}
                autoComplete="postal-code"
              />
              <label htmlFor="checkout-pincode" className="wa-floating-label">
                Pincode <span className="wa-field__required">*</span>
              </label>
              <FieldErrorMessage error={touched.pincode ? errors.pincode : ''} />
            </div>

            {/* Discount Code Accordion (Directly below Pincode, before Payment Method & Order Summary) */}
            <CouponAccordion eligibleSubtotal={subtotal} eligibleItems={items} variant="checkout" />

            {/* Payment Method Selection */}
            <section className="wa-payment-method" aria-labelledby="wa-payment-method-title">
              <h4 id="wa-payment-method-title" className="wa-payment-method__title">
                PAYMENT METHOD
              </h4>
              <div className="wa-payment-method__options" role="radiogroup" aria-label="Payment Method">
                <label
                  htmlFor="payment-method-upi"
                  className={`wa-payment-option ${
                    paymentMethod === PAYMENT_METHODS.UPI ? 'wa-payment-option--selected' : ''
                  }`}
                >
                  <input
                    id="payment-method-upi"
                    type="radio"
                    name="paymentMethod"
                    value={PAYMENT_METHODS.UPI}
                    checked={paymentMethod === PAYMENT_METHODS.UPI}
                    onChange={() => setPaymentMethod(PAYMENT_METHODS.UPI)}
                    className="wa-payment-option__radio"
                  />
                  <span className="wa-payment-option__indicator" aria-hidden="true" />
                  <div className="wa-payment-option__content">
                    <div className="wa-payment-option__top">
                      <span className="wa-payment-option__name">UPI / Prepaid</span>
                    </div>
                    <p className="wa-payment-option__desc">
                      Pay securely through UPI after order confirmation on WhatsApp.
                    </p>
                    <span className="wa-payment-option__note">
                      Our team will share the UPI payment details after confirming your order.
                    </span>
                  </div>
                </label>

                <label
                  htmlFor="payment-method-cod"
                  className={`wa-payment-option ${
                    paymentMethod === PAYMENT_METHODS.COD ? 'wa-payment-option--selected' : ''
                  }`}
                >
                  <input
                    id="payment-method-cod"
                    type="radio"
                    name="paymentMethod"
                    value={PAYMENT_METHODS.COD}
                    checked={paymentMethod === PAYMENT_METHODS.COD}
                    onChange={() => setPaymentMethod(PAYMENT_METHODS.COD)}
                    className="wa-payment-option__radio"
                  />
                  <span className="wa-payment-option__indicator" aria-hidden="true" />
                  <div className="wa-payment-option__content">
                    <div className="wa-payment-option__top">
                      <span className="wa-payment-option__name">Cash on Delivery (COD)</span>
                      <span className="wa-payment-option__fee">COD Fee: ₹50</span>
                    </div>
                    <p className="wa-payment-option__desc">
                      Pay for your order when it is delivered to your address.
                    </p>
                    <span className="wa-payment-option__note">
                      An additional COD service fee of ₹50 applies to Cash on Delivery orders.
                    </span>
                  </div>
                </label>
              </div>
            </section>

            {/* Order Summary Box */}
            <div className="wa-summary">
              <h4 className="wa-summary__title">ORDER SUMMARY</h4>
              <div className="wa-summary__rows">
                <div className="wa-summary__row">
                  <span>Subtotal</span>
                  <span>{formatINR(subtotal)}</span>
                </div>
                {autoDiscountVal > 0 && (
                  <div className="wa-summary__row wa-summary__row--discount">
                    <span>Auto Offer ({automaticPromotion?.rulesSummary || automaticPromotion?.code})</span>
                    <span>-{formatINR(autoDiscountVal)}</span>
                  </div>
                )}
                {manualDiscountVal > 0 && (
                  <div className="wa-summary__row wa-summary__row--discount">
                    <span>Discount ({appliedDiscount?.code})</span>
                    <span>-{formatINR(manualDiscountVal)}</span>
                  </div>
                )}
                {totalRewardItems.length > 0 && (
                  <div className="wa-summary__row wa-summary__row--discount" style={{ fontSize: '12px' }}>
                    <span>
                      Free / Reward Items:{' '}
                      {totalRewardItems.map((rw) => `${rw.title} × ${rw.quantity}`).join(', ')}
                    </span>
                    <span>{totalFreeQty > 0 ? `${totalFreeQty} FREE` : 'Included'}</span>
                  </div>
                )}
                <div className="wa-summary__row">
                  <span>Delivery</span>
                  {shippingInfo.isCalculated ? (
                    shippingInfo.isKerala ? (
                      <span className="wa-summary__shipping-kerala">FREE (Kerala)</span>
                    ) : hasFreeShippingPromo ? (
                      <span className="wa-summary__shipping-kerala">
                        FREE ({freeShippingCode || 'Promo Applied'})
                      </span>
                    ) : (
                      <span className="wa-summary__shipping-outside">₹50 (Outside Kerala)</span>
                    )
                  ) : hasFreeShippingPromo ? (
                    <span className="wa-summary__shipping-kerala">
                      FREE SHIPPING ({freeShippingCode || 'Applied'})
                    </span>
                  ) : (
                    <span className="wa-summary__shipping-pending">Enter 6-digit pincode</span>
                  )}
                </div>
                {codFee > 0 && (
                  <div className="wa-summary__row wa-summary__row--cod">
                    <span>COD Fee</span>
                    <span>{formatINR(codFee)}</span>
                  </div>
                )}
                <div className="wa-summary__divider" />
                <div className="wa-summary__row wa-summary__row--total">
                  <span>Total Payable</span>
                  <span>{formatINR(grandTotal)}</span>
                </div>
              </div>
            </div>

            {/* Server Stock / Checkout Error Banner */}
            {checkoutError && (
              <div className="wa-checkout-error-alert" role="alert" id="wa-checkout-error-alert">
                <strong>Order Cannot Be Placed</strong>
                <span>{checkoutError}</span>
              </div>
            )}

            {/* Pop-up Blocker Fallback Banner */}
            {popupBlockedUrl && (
              <div className="wa-checkout-blocked-alert">
                <p>Pop-up was blocked by your browser.</p>
                <a
                  href={popupBlockedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="wa-checkout-blocked-btn"
                >
                  <WhatsAppIcon size={16} />
                  <span>Click here to open WhatsApp</span>
                </a>
              </div>
            )}

            {/* Action Buttons */}
            <div className="wa-delivery-form__actions">
              <button
                type="submit"
                className="wa-submit-btn"
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <span className="wa-submit-btn__loading">
                    <span className="wa-submit-spinner" />
                    <span>Preparing WhatsApp Order...</span>
                  </span>
                ) : (
                  <div className="wa-submit-btn__content">
                    <WhatsAppIcon className="wa-submit-btn__icon" size={20} />
                    <span className="wa-submit-btn__label">
                      <span>Confirm Order on WhatsApp</span>
                      <span className="wa-submit-btn__divider">&bull;</span>
                      <span className="wa-submit-btn__price">{formatINR(grandTotal)}</span>
                    </span>
                  </div>
                )}
              </button>

              <div className="wa-checkout-guarantee">
                <span className="wa-checkout-guarantee__badge">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="wa-checkout-guarantee__icon" aria-hidden="true">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  </svg>
                  <span>Official Veyncore WhatsApp Business</span>
                </span>
                <span className="wa-checkout-guarantee__dot">&bull;</span>
                <span className="wa-checkout-guarantee__sub">Instant Confirmation</span>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
