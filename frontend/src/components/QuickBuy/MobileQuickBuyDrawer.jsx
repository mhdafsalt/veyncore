'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { FaWhatsapp } from 'react-icons/fa';
import { useCart } from '@/context/CartContext';
import { API_BASE_URL } from '@/lib/constants';
import { parseNumericPrice } from '@/lib/priceUtils';
import {
  computeInventorySummary,
  getProductDisplaySizes,
  getSizeInventoryStatus,
  getFirstAvailableSize,
  getColorVariants,
  getFirstAvailableColor,
  resolveColorVariant,
  buildCartItemFromVariantStatus,
} from '@/lib/inventoryUtils';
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

export default function MobileQuickBuyDrawer({ isOpen, onClose, product }) {
  const { addItem, openCart, openCheckout } = useCart();
  const [mounted, setMounted] = useState(false);
  const [liveProduct, setLiveProduct] = useState(null);
  const [selectedColorId, setSelectedColorId] = useState('');
  const [selectedSize, setSelectedSize] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [stockFeedback, setStockFeedback] = useState('');

  // SSR portal mount check
  useEffect(() => {
    setMounted(true);
  }, []);

  // Silently fetch live inventory when Quick Buy opens so stock counts are always current
  useEffect(() => {
    if (!isOpen || !product) {
      setLiveProduct(null);
      return;
    }

    const lookup = product.handle || product._id || product.id;
    if (!lookup) {
      setLiveProduct(product);
      return;
    }

    let isMounted = true;
    const controller = new AbortController();
    setLiveProduct(product);

    fetch(`${API_BASE_URL}/api/products/${encodeURIComponent(lookup)}?t=${Date.now()}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!isMounted || !json?.success || !json?.data) return;
        const fresh = json.data;
        setLiveProduct((prev) => ({
          ...(prev || product),
          ...fresh,
          id: fresh._id || fresh.id || (prev || product)?.id,
          // Keep sale discount price if drawer was launched from LaunchSale card
          price: product.discountPercentage ? product.price : (fresh.price ?? product.price),
          comparePrice: product.discountPercentage
            ? product.comparePrice
            : (fresh.comparePrice ?? product.comparePrice),
        }));
      })
      .catch(() => {});

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [isOpen, product]);

  const activeProduct = liveProduct || product;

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

  const isAllSoldOut = useMemo(() => {
    if (!activeProduct) return true;
    if (!inventorySummary.inStock || inventorySummary.totalAvailableStock <= 0) return true;
    return sizes.every((s) => !getSizeInventoryStatus(activeProduct, s, activeColorRef).canPurchase);
  }, [activeProduct, inventorySummary, sizes, activeColorRef]);

  const selectedSizeStatus = useMemo(() => {
    if (!activeProduct || !selectedSize) return null;
    return getSizeInventoryStatus(activeProduct, selectedSize, activeColorRef);
  }, [activeProduct, selectedSize, activeColorRef]);

  const maxSelectableQty =
    selectedSizeStatus && selectedSizeStatus.canPurchase ? selectedSizeStatus.availableStock : 0;

  // Reset state when drawer opens or sync safely if stock changes
  useEffect(() => {
    if (!isOpen || !activeProduct) return;
    setStockFeedback('');
    const currentStatus = selectedSize
      ? getSizeInventoryStatus(activeProduct, selectedSize, activeColorRef)
      : null;
    if (!selectedSize || !currentStatus?.canPurchase) {
      setSelectedSize(getFirstAvailableSize(activeProduct, activeColorRef) || '');
      setQuantity(1);
      return;
    }
    const maxQty = currentStatus.availableStock;
    setQuantity((prev) => Math.max(1, Math.min(prev, maxQty)));
  }, [isOpen, activeProduct, selectedSize, activeColorRef]);

  // Reset initial selection freshly each time drawer opens on a product
  useEffect(() => {
    if (isOpen && product) {
      const defCol = getFirstAvailableColor(product);
      setSelectedColorId(defCol?.colorId || '');
      setSelectedSize(getFirstAvailableSize(product, defCol?.colorId || null) || '');
      setQuantity(1);
      setStockFeedback('');
    }
  }, [isOpen, product]);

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

  if (!mounted || !isOpen || !activeProduct) return null;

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

  const handleQtyDecrease = () => {
    setStockFeedback('');
    setQuantity((q) => Math.max(1, q - 1));
  };

  const handleQtyIncrease = () => {
    if (isAllSoldOut || !selectedSizeStatus?.canPurchase) {
      setStockFeedback('Selected size is currently sold out.');
      return;
    }
    if (quantity >= maxSelectableQty) {
      setStockFeedback(`Only ${maxSelectableQty} unit(s) available for size ${selectedSize}.`);
      return;
    }
    setStockFeedback('');
    setQuantity((q) => Math.min(maxSelectableQty, q + 1));
  };

  const handleAddToCart = (e) => {
    e.preventDefault();
    e.stopPropagation();

    if (isAllSoldOut || !selectedSize || !selectedSizeStatus?.canPurchase) {
      setStockFeedback('This item is currently sold out.');
      return;
    }

    const avail = selectedSizeStatus.availableStock;
    if (quantity > avail) {
      setQuantity(Math.max(1, avail));
      setStockFeedback(`Only ${avail} unit(s) available for size ${selectedSize}.`);
      return;
    }

    const addResult = addItem(
      buildCartItemFromVariantStatus(activeProduct, selectedSizeStatus, selectedSize, {
        price: numSalePrice,
        comparePrice: numRegularPrice,
        image: thumbnail,
        quantity: Math.min(quantity, avail),
      })
    );

    if (addResult && addResult.ok === false && addResult.message) {
      setStockFeedback(addResult.message);
      return;
    }

    setStockFeedback('');
    onClose();
    openCart();
  };

  // Direct WhatsApp Order - Opens Delivery Details checkout modal
  const handleDirectWhatsAppClick = (e) => {
    e.preventDefault();
    if (isAllSoldOut || !selectedSize || !selectedSizeStatus?.canPurchase) {
      setStockFeedback('This item is currently sold out.');
      return;
    }

    const avail = selectedSizeStatus.availableStock;
    if (quantity > avail) {
      setQuantity(Math.max(1, avail));
      setStockFeedback(`Only ${avail} unit(s) available for size ${selectedSize}.`);
      return;
    }

    const productUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/products/${activeProduct?.handle || activeProduct?.id}`
        : '';

    setStockFeedback('');
    onClose();
    if (openCheckout) {
      openCheckout(
        [
          buildCartItemFromVariantStatus(activeProduct, selectedSizeStatus, selectedSize, {
            price: numSalePrice,
            comparePrice: numRegularPrice,
            image: thumbnail,
            quantity: Math.min(quantity, avail),
            url: productUrl,
          }),
        ],
        'quick_buy'
      );
    }
  };

  const content = (
    <div className="mobile-quick-buy" role="dialog" aria-modal="true" aria-label="Quick Buy">
      {/* Dimmed backdrop */}
      <div
        className="mobile-quick-buy__backdrop"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-up Bottom Sheet Drawer */}
      <div className="mobile-quick-buy__drawer" onClick={(e) => e.stopPropagation()}>
        {/* Drawer Pull Handle / Indicator */}
        <div className="mobile-quick-buy__handle" />

        {/* Header: Product Thumbnail + Title + Price + Close Button */}
        <div className="mobile-quick-buy__header">
          <div className="mobile-quick-buy__thumbnail-wrapper">
            <img
              src={thumbnail}
              alt={activeProduct.title}
              className="mobile-quick-buy__thumbnail"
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
            onClick={onClose}
            aria-label="Close"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* Color Selection Section (when colorVariants configured) */}
        {hasColorVariants && (
          <div className="mobile-quick-buy__color-section">
            <div className="mobile-quick-buy__size-header">
              <label className="mobile-quick-buy__size-label">
                <span>Color:</span>{' '}
                <strong className="mobile-quick-buy__selected-value">
                  {selectedColorObj?.name || 'Select'}
                </strong>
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
                    }}
                  >
                    <span
                      className="mobile-quick-buy__color-dot"
                      style={{ backgroundColor: col.hex || '#111827' }}
                      aria-hidden="true"
                    />
                    <span>{col.name}</span>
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

        {isAllSoldOut && (
          <div className="mobile-quick-buy__soldout-banner" role="status">
            SOLD OUT — All sizes of this item are currently out of stock.
          </div>
        )}

        {stockFeedback && (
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
              isAllSoldOut ? 'mobile-quick-buy__add-cart-btn--sold-out' : ''
            }`}
            onClick={handleAddToCart}
            disabled={isAllSoldOut || !selectedSizeStatus?.canPurchase}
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
            <span>{isAllSoldOut ? 'Sold Out' : 'Add to cart'}</span>
          </button>
        </div>

        {/* Direct WhatsApp Order Button */}
        <button
          type="button"
          className={`mobile-quick-buy__whatsapp-btn ${
            isAllSoldOut ? 'mobile-quick-buy__whatsapp-btn--disabled' : ''
          }`}
          onClick={handleDirectWhatsAppClick}
          disabled={isAllSoldOut || !selectedSizeStatus?.canPurchase}
          aria-label="Direct WhatsApp Order"
        >
          <FaWhatsapp className="mobile-quick-buy__whatsapp-icon" size={20} aria-hidden="true" />
          <span>{isAllSoldOut ? 'Currently Sold Out' : 'Direct WhatsApp Order'}</span>
        </button>
      </div>
    </div>
  );

  return createPortal(content, document.body);
}
