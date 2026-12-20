'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { FaWhatsapp } from 'react-icons/fa';
import { FiTrash2 } from 'react-icons/fi';
import { useCart, UPSELL_PRODUCTS } from '@/context/CartContext';
import { API_BASE_URL } from '@/lib/constants';
import { parseNumericPrice } from '@/lib/priceUtils';
import { getCartItemLinePricing } from '@/lib/shadesAccessories';
import { optimizeImageUrl } from '@/lib/imageUtils';
import {
  computeInventorySummary,
  getFirstAvailableSize,
  getFirstAvailableColor,
  getProductDisplaySizes,
  getSizeInventoryStatus,
  buildCartItemFromVariantStatus,
  resolveValidItemColorName,
} from '@/lib/inventoryUtils';
import CouponAccordion from '@/components/CouponAccordion/CouponAccordion';
import './CartDrawer.css';

const EMPTY_CART_LINKS = [
  {
    id: 'veyn-selects',
    label: 'VEYN-SELECTS',
    href: '/collections/all-drops',
  },
  {
    id: 'veyn-objects',
    label: 'VEYN-OBJECTS',
    href: '/collections/objects-drops',
  },
];

export default function CartDrawer() {
  const {
    cartItems,
    isCartOpen,
    closeCart,
    addItem,
    removeItem,
    updateQuantity,
    totalCount,
    subtotal,
    appliedDiscount,
    automaticPromotion,
    manualDiscountAmount,
    automaticDiscountAmount,
    discountAmount,
    freeQuantity,
    finalTotal,
    stockNotice,
    clearStockNotice,
    openCheckout,
  } = useCart();

  // Dynamic recommendations state (loaded from database lazily when cart is opened or populated)
  const [recommendations, setRecommendations] = useState([]);
  const [upsellIndex, setUpsellIndex] = useState(0);
  const catalogLoadedRef = useRef(false);

  // Fetch real catalog products from MongoDB backend only when cart opens or has items
  useEffect(() => {
    if (catalogLoadedRef.current || (!isCartOpen && cartItems.length === 0)) {
      return undefined;
    }
    let isMounted = true;
    const controller = new AbortController();

    const fetchDynamicCatalog = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/products?limit=24&view=cards`, {
          signal: controller.signal,
        });
        const json = await res.json();

        if (isMounted && res.ok && json.success && Array.isArray(json.data) && json.data.length > 0) {
          catalogLoadedRef.current = true;
          const prods = json.data.map((p) => {
            const rawPrice = parseNumericPrice(p.price ?? p.salePrice, 1299);
            const rawCompare = p.comparePrice || p.regularPrice ? parseNumericPrice(p.comparePrice || p.regularPrice, null) : null;
            const mainImg = p.thumbnail || (p.images && p.images[0]) || '/images/products/artic-blue-wide.jpg';
            const availableSizes = getProductDisplaySizes(p);
            const invSummary = computeInventorySummary(p);
            const defaultColor = getFirstAvailableColor(p);
            const firstAvailableSize =
              getFirstAvailableSize(p, defaultColor?.colorId || null) || availableSizes[0] || 'ONE SIZE';
            const firstSizeStatus = getSizeInventoryStatus(
              p,
              firstAvailableSize,
              defaultColor?.colorId || null
            );

            return {
              id: p._id || p.id,
              productId: p._id || p.id,
              handle: p.handle || String(p.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-'),
              title: p.title,
              size: firstAvailableSize,
              colorId: firstSizeStatus.colorId || '',
              colorName: firstSizeStatus.colorName || '',
              colorHex: firstSizeStatus.colorHex || '',
              color: firstSizeStatus.colorName || '',
              variantId: firstSizeStatus.variantId || '',
              sku: firstSizeStatus.sku || '',
              inventoryMode: invSummary.inventoryMode,
              availableSizes,
              availableStock: firstSizeStatus.availableStock,
              maxStock: firstSizeStatus.availableStock,
              isSoldOut: !invSummary.inStock || !firstSizeStatus.canPurchase,
              price: rawPrice,
              comparePrice: rawCompare,
              image: (firstSizeStatus.colorImages && firstSizeStatus.colorImages[0]) || mainImg,
              subCategory: p.subCategory || p.fit || p.category || 'DENIMS',
              _rawProduct: p,
              _defaultStatus: firstSizeStatus,
            };
          });

          setRecommendations(prods);
        }
      } catch (err) {
        // Fallback to static initial products
      }
    };

    fetchDynamicCatalog();
    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [isCartOpen, cartItems.length]);

  // Filter recommendations to exclude products already in the cart
  const availableUpsells = useMemo(() => {
    if (!recommendations || recommendations.length === 0) return [];
    const cartIdentifiers = new Set(
      cartItems.map((item) => String(item.handle || item.productId || item.id).toLowerCase())
    );
    const filtered = recommendations.filter(
      (p) => !cartIdentifiers.has(String(p.handle || p.id || p.productId).toLowerCase())
    );
    return filtered.length > 0 ? filtered : recommendations;
  }, [recommendations, cartItems]);

  const currentUpsell = availableUpsells.length > 0 ? availableUpsells[upsellIndex % availableUpsells.length] : null;

  const handleNextUpsell = () => {
    if (availableUpsells.length === 0) return;
    setUpsellIndex((prev) => (prev + 1) % availableUpsells.length);
  };

  const handlePrevUpsell = () => {
    if (availableUpsells.length === 0) return;
    setUpsellIndex((prev) => (prev - 1 + availableUpsells.length) % availableUpsells.length);
  };

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isCartOpen) {
        closeCart();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [isCartOpen, closeCart]);

  // Lock body scroll when drawer is open
  useEffect(() => {
    if (typeof document !== 'undefined') {
      if (isCartOpen) {
        document.body.style.overflow = 'hidden';
      } else {
        document.body.style.overflow = '';
      }
      return () => {
        document.body.style.overflow = '';
      };
    }
  }, [isCartOpen]);

  // Direct WhatsApp Order - Opens modern Delivery Details checkout modal
  const handleDirectWhatsAppClick = (e) => {
    e.preventDefault();
    closeCart();
    const rawOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://www.veyncore.in';
    const origin = rawOrigin === 'https://veyncore.in' ? 'https://www.veyncore.in' : rawOrigin;
    if (openCheckout) {
      openCheckout(
        cartItems.map((item) => {
          const cleanColor = resolveValidItemColorName(item);
          return {
            productId: item.productId || item._id || '',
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
            quantity: item.quantity || 1,
            availableStock: item.availableStock,
            maxStock: item.maxStock,
            price: parseNumericPrice(item.basePrice ?? item.price, 1299),
            basePrice: parseNumericPrice(item.basePrice ?? item.price, 1299),
            selectedAccessories: Array.isArray(item.selectedAccessories) ? item.selectedAccessories : [],
            accessoriesTotal: Number(item.accessoriesTotal) || 0,
            itemTotal: item.itemTotal,
            image: item.image,
            url: `${origin}/products/${item.handle || item.productId || item.id}`,
          };
        }),
        'cart_drawer'
      );
    }
  };

  return (
    <div
      className={`cart-drawer ${isCartOpen ? 'cart-drawer--open' : ''}`}
      aria-hidden={!isCartOpen}
      role="dialog"
      aria-modal="true"
      aria-label="Shopping Cart"
    >
      {/* Backdrop */}
      <div
        className="cart-drawer__backdrop"
        onClick={closeCart}
        aria-hidden="true"
      />

      {/* Drawer Container */}
      <div className="cart-drawer__content">
        {/* Header */}
        <div className="cart-drawer__header">
          <div className="cart-drawer__title-wrap">
            <h2 className="cart-drawer__title">CART</h2>
            <span className="cart-drawer__count-badge">{totalCount}</span>
          </div>

          <button
            type="button"
            className="cart-drawer__close-btn"
            onClick={closeCart}
            aria-label="Close cart drawer"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path
                d="M1 1L13 13M1 13L13 1"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        {/* Body Content */}
        <div className="cart-drawer__body">
          {stockNotice && stockNotice.message && (
            <div className="cart-drawer__stock-alert" role="alert">
              <span>{stockNotice.message}</span>
              <button
                type="button"
                className="cart-drawer__stock-alert-close"
                onClick={clearStockNotice}
                aria-label="Dismiss stock message"
              >
                ×
              </button>
            </div>
          )}

          {cartItems.length > 0 ? (
            /* =========================================
               FILLED CART STATE (Dynamic & Real-time)
               ========================================= */
            <div className="cart-drawer__filled">
              {/* Items List */}
              <div className="cart-drawer__items-list">
                {cartItems.map((item) => {
                  const productHref = `/products/${item.handle || item.productId || item.id}`;

                  return (
                    <div key={item.id} className="cart-drawer__item">
                      {/* Item Thumbnail */}
                      <div className="cart-drawer__item-media">
                        <Link href={productHref} onClick={closeCart} className="cart-drawer__item-media-link">
                          <img
                            src={optimizeImageUrl(item.image, 240) || '/images/products/artic-blue-wide.jpg'}
                            alt={item.title}
                            className="cart-drawer__item-image"
                            loading="lazy"
                            onError={(e) => {
                              e.target.onerror = null;
                              e.target.src = '/images/products/artic-blue-wide.jpg';
                            }}
                          />
                        </Link>
                      </div>

                      {/* Item Details */}
                      <div className="cart-drawer__item-info">
                        <div className="cart-drawer__item-top-row">
                          <Link href={productHref} onClick={closeCart} className="cart-drawer__item-title-link">
                            <h3 className="cart-drawer__item-title">{item.title}</h3>
                          </Link>
                          <button
                            type="button"
                            className="cart-drawer__item-remove"
                            onClick={() => removeItem(item.id)}
                            aria-label={`Remove ${item.title} from cart`}
                          >
                            <FiTrash2 size={16} aria-hidden="true" />
                          </button>
                        </div>

                        <p className="cart-drawer__item-variant">
                          {(() => {
                            const displayColor = resolveValidItemColorName(item);
                            if (!displayColor) return null;
                            return (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', marginRight: '8px' }}>
                                <span
                                  style={{
                                    width: '9px',
                                    height: '9px',
                                    borderRadius: '50%',
                                    backgroundColor: item.colorHex || '#111827',
                                    border: '1px solid rgba(0,0,0,0.2)',
                                    display: 'inline-block',
                                  }}
                                  aria-hidden="true"
                                />
                                Color: {displayColor} &bull;
                              </span>
                            );
                          })()}
                          Size: {item.size || 'ONE SIZE'}
                          {item.sku ? ` • SKU: ${item.sku}` : ''}
                        </p>

                        {(() => {
                          const itemPricing = getCartItemLinePricing(item, parseNumericPrice);
                          return (
                            <>
                              {itemPricing.selectedAccessories.length > 0 && (
                                <div className="cart-drawer__item-accessories">
                                  <span className="cart-drawer__accessory-base">
                                    Base: ₹{itemPricing.basePrice.toLocaleString('en-IN')}
                                    {itemPricing.productQty > 1 ? ` × ${itemPricing.productQty}` : ''}
                                  </span>
                                  {itemPricing.selectedAccessories.map((acc) => {
                                    const accUnit = Number(acc.price || 0);
                                    const accQty = Math.max(1, Number(acc.quantity || 1));
                                    return (
                                      <span key={acc.key || acc.label} className="cart-drawer__accessory-tag">
                                        + {acc.label} ({accQty} × ₹{accUnit.toLocaleString('en-IN')} = ₹
                                        {(accUnit * accQty).toLocaleString('en-IN')})
                                      </span>
                                    );
                                  })}
                                </div>
                              )}

                              <div className="cart-drawer__item-price-wrap">
                                <span className="cart-drawer__item-price">
                                  Rs. {itemPricing.lineTotal.toLocaleString('en-IN')}.00
                                </span>
                                {item.comparePrice && (
                                  <s className="cart-drawer__item-compare-price">
                                    Rs. {(parseNumericPrice(item.comparePrice) * itemPricing.productQty).toLocaleString('en-IN')}.00
                                  </s>
                                )}
                              </div>
                            </>
                          );
                        })()}

                        {/* Quantity Stepper */}
                        {(() => {
                          const rawMax =
                            item.availableStock !== undefined && item.availableStock !== null
                              ? item.availableStock
                              : item.maxStock;
                          const maxQty =
                            rawMax !== undefined && rawMax !== null && Number.isFinite(Number(rawMax))
                              ? Math.max(0, Math.floor(Number(rawMax)))
                              : null;
                          const atMax = maxQty !== null && item.quantity >= maxQty;
                          return (
                            <div className="cart-drawer__quantity-row">
                              <div className="cart-drawer__quantity">
                                <button
                                  type="button"
                                  className="cart-drawer__quantity-btn"
                                  onClick={() => updateQuantity(item.id, -1)}
                                  aria-label="Decrease quantity"
                                >
                                  −
                                </button>
                                <span className="cart-drawer__quantity-value">
                                  {item.quantity}
                                </span>
                                <button
                                  type="button"
                                  className="cart-drawer__quantity-btn"
                                  onClick={() => updateQuantity(item.id, 1)}
                                  aria-label="Increase quantity"
                                  disabled={atMax}
                                  title={
                                    atMax
                                      ? maxQty === 0
                                        ? 'This size is sold out'
                                        : `Only ${maxQty} unit(s) available`
                                      : 'Increase quantity'
                                  }
                                >
                                  +
                                </button>
                              </div>
                              {maxQty !== null && maxQty <= 5 && (
                                <span className="cart-drawer__stock-hint">
                                  {maxQty === 0 ? 'Sold out' : `${maxQty} avail`}
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Dynamic Cross-Sell ("You may also like...") */}
              {currentUpsell && (
                <div className="cart-drawer__recommendations">
                  <div className="cart-drawer__recommendations-header">
                    <h4 className="cart-drawer__recommendations-title">
                      You may also like...
                    </h4>
                    {availableUpsells.length > 1 && (
                      <div className="cart-drawer__recommendations-nav">
                        <button
                          type="button"
                          className="cart-drawer__recommendations-nav-btn"
                          onClick={handlePrevUpsell}
                          aria-label="Previous recommendation"
                        >
                          <svg width="6" height="10" viewBox="0 0 6 10" fill="none">
                            <path
                              d="M5 9L1 5L5 1"
                              stroke="currentColor"
                              strokeWidth="1.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className="cart-drawer__recommendations-nav-btn"
                          onClick={handleNextUpsell}
                          aria-label="Next recommendation"
                        >
                          <svg width="6" height="10" viewBox="0 0 6 10" fill="none">
                            <path
                              d="M1 9L5 5L1 1"
                              stroke="currentColor"
                              strokeWidth="1.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="cart-drawer__recommendations-card">
                    <div className="cart-drawer__recommendations-media">
                      <img
                        src={optimizeImageUrl(currentUpsell.image, 240) || '/images/products/brick-dark-wide.jpg'}
                        alt={currentUpsell.title}
                        className="cart-drawer__recommendations-image"
                        loading="lazy"
                        onError={(e) => {
                          e.target.onerror = null;
                          e.target.src = '/images/products/artic-blue-wide.jpg';
                        }}
                      />
                    </div>

                    <div className="cart-drawer__recommendations-info">
                      <h5 className="cart-drawer__recommendations-name">
                        {currentUpsell.title}
                      </h5>
                      <div className="cart-drawer__recommendations-price-wrap">
                        <span className="cart-drawer__recommendations-price">
                          Rs. {parseNumericPrice(currentUpsell.price).toLocaleString('en-IN')}.00
                        </span>
                        {currentUpsell.comparePrice && (
                          <s className="cart-drawer__recommendations-compare-price">
                            Rs. {parseNumericPrice(currentUpsell.comparePrice).toLocaleString('en-IN')}.00
                          </s>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      className="cart-drawer__recommendations-add-btn"
                      disabled={currentUpsell.isSoldOut}
                      onClick={() =>
                        addItem(
                          currentUpsell._rawProduct && currentUpsell._defaultStatus
                            ? buildCartItemFromVariantStatus(
                                currentUpsell._rawProduct,
                                currentUpsell._defaultStatus,
                                currentUpsell.size || 'ONE SIZE',
                                {
                                  price: currentUpsell.price,
                                  comparePrice: currentUpsell.comparePrice,
                                  image: currentUpsell.image,
                                  quantity: 1,
                                }
                              )
                            : {
                                ...currentUpsell,
                                size: currentUpsell.size || 'ONE SIZE',
                                quantity: 1,
                              }
                        )
                      }
                      aria-label={`Add ${currentUpsell.title} to cart`}
                    >
                      {currentUpsell.isSoldOut ? 'Sold Out' : 'Add'}
                    </button>
                  </div>
                </div>
              )}

              {/* Shared Discount Code Accordion */}
              <CouponAccordion eligibleSubtotal={subtotal} eligibleItems={cartItems} variant="cart" />
            </div>
          ) : (
            /* =========================================
               EMPTY CART STATE (Clean Minimal Luxury)
               ========================================= */
            <div className="cart-drawer__empty">
              <div className="cart-drawer__empty-content">
                <div className="cart-drawer__empty-icon-wrap" aria-hidden="true">
                  <svg
                    width="48"
                    height="48"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.35"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                    <line x1="3" y1="6" x2="21" y2="6" />
                    <path d="M16 10a4 4 0 0 1-8 0" />
                  </svg>
                </div>

                <h3 className="cart-drawer__empty-title">YOUR CART IS EMPTY</h3>
                <p className="cart-drawer__empty-subtitle">
                  Looks like you haven&apos;t added any pieces yet.
                </p>

                <div className="cart-drawer__empty-quick-links" aria-label="Collections">
                  {EMPTY_CART_LINKS.map((col) => (
                    <Link
                      key={col.id}
                      href={col.href}
                      prefetch={false}
                      className="cart-drawer__empty-quick-link"
                      onClick={closeCart}
                    >
                      {col.label}
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        {cartItems.length > 0 ? (() => {
          const hasFreeShippingInCart = Boolean(
            appliedDiscount?.grantsFreeShipping ||
              appliedDiscount?.couponType === 'free_shipping' ||
              automaticPromotion?.grantsFreeShipping ||
              automaticPromotion?.couponType === 'free_shipping'
          );
          const freeShippingCodeLabel =
            appliedDiscount?.grantsFreeShipping || appliedDiscount?.couponType === 'free_shipping'
              ? appliedDiscount.code
              : automaticPromotion?.code || '';
          return (
            <div className="cart-drawer__footer">
              {(discountAmount > 0 || hasFreeShippingInCart) ? (
                <>
                  <div className="cart-drawer__subtotal-row">
                    <span>Subtotal:</span>
                    <span>Rs. {subtotal.toLocaleString('en-IN')}.00</span>
                  </div>
                  {automaticDiscountAmount > 0 && (
                    <div className="cart-drawer__discount-row">
                      <span>
                        Auto Offer ({automaticPromotion?.rulesSummary || automaticPromotion?.code}):
                      </span>
                      <span>- Rs. {automaticDiscountAmount.toLocaleString('en-IN')}.00</span>
                    </div>
                  )}
                  {appliedDiscount && manualDiscountAmount > 0 && (
                    <div className="cart-drawer__discount-row">
                      <span>Discount ({appliedDiscount.code}):</span>
                      <span>- Rs. {manualDiscountAmount.toLocaleString('en-IN')}.00</span>
                    </div>
                  )}
                  {hasFreeShippingInCart && (
                    <div className="cart-drawer__discount-row">
                      <span>Shipping{freeShippingCodeLabel ? ` (${freeShippingCodeLabel})` : ''}:</span>
                      <span>FREE SHIPPING</span>
                    </div>
                  )}
                  {freeQuantity > 0 && (
                    <div className="cart-drawer__discount-row" style={{ fontSize: '11.5px', opacity: 0.9 }}>
                      <span>Free Reward Items:</span>
                      <span>{freeQuantity} × FREE</span>
                    </div>
                  )}
                  <div className="cart-drawer__total-row">
                    <span className="cart-drawer__total-label">Total:</span>
                    <span className="cart-drawer__total-amount">
                      Rs. {finalTotal.toLocaleString('en-IN')}.00 INR
                    </span>
                  </div>
                </>
              ) : (
                <div className="cart-drawer__total-row">
                  <span className="cart-drawer__total-label">Total:</span>
                  <span className="cart-drawer__total-amount">
                    Rs. {subtotal.toLocaleString('en-IN')}.00 INR
                  </span>
                </div>
              )}

              <p className="cart-drawer__tax-note">
                {hasFreeShippingInCart
                  ? 'Taxes included. Free shipping promotion applied.'
                  : <>Taxes included. <a href="#shipping-policy" className="cart-drawer__shipping-link">Shipping</a> calculated at checkout.</>}
              </p>

            {/* DIRECT WHATSAPP ORDER BUTTON */}
            <div className="cart-drawer__whatsapp-action">
              <button
                type="button"
                className="cart-drawer__whatsapp-btn"
                aria-label="Order via WhatsApp"
                onClick={handleDirectWhatsAppClick}
              >
                <FaWhatsapp className="cart-drawer__whatsapp-icon" size={24} aria-hidden="true" />
                <span className="cart-drawer__whatsapp-btn-text">
                  Order via WhatsApp
                </span>
              </button>
            </div>
          </div>
          );
        })() : (
          <div className="cart-drawer__empty-footer">
            <span className="cart-drawer__empty-shipping-note">
              Free Shipping in Select Locations
            </span>
            <Link
              href="/collections/all-drops"
              prefetch={false}
              className="cart-drawer__empty-show-all-btn"
              onClick={closeCart}
            >
              EXPLORE ALL DROPS
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
