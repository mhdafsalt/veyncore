'use client';

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { resolveValidItemColorName } from '@/lib/inventoryUtils';
import ShippingLabel, { getDefaultStorePhone } from './ShippingLabel';

const formatPrice = (val) => `Rs. ${Number(val || 0).toLocaleString('en-IN')}.00`;

const formatPhoneDisplay = (raw) => {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `+91 ${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+91 ${digits.slice(2)}`;
  return String(raw || '—');
};

export default function OrderDetailsModal({
  selectedOrder,
  onClose,
  STATUS_LABELS,
  ALLOWED_ORDER_TRANSITIONS,
  updatingOrderId,
  onUpdateStatus,
  statusError = '',
  onDismissStatusError,
  getPaymentMethodInfo,
  getPaymentStatusLabel,
  getOrderRetentionSummary,
  senderDetails,
  onSaveSenderDetails,
  savingSender = false,
}) {
  const [activeModalTab, setActiveModalTab] = useState('details');
  const [labelFormat, setLabelFormat] = useState('4x6');
  const [editingSender, setEditingSender] = useState(false);
  const [copiedAddress, setCopiedAddress] = useState(false);
  const [senderError, setSenderError] = useState('');
  const [mounted, setMounted] = useState(false);

  const [senderForm, setSenderForm] = useState({
    name: 'VEYNCORE',
    phone: '',
    addressLine: '',
    cityDistrict: '',
    state: '',
    pincode: '',
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!selectedOrder) return undefined;
    setActiveModalTab('details');
    setEditingSender(false);
    setCopiedAddress(false);
    setSenderError('');

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedOrder?._id, selectedOrder?.orderNumber, onClose]);

  useEffect(() => {
    setSenderForm({
      name: senderDetails?.name || 'VEYNCORE',
      phone: senderDetails?.phone || getDefaultStorePhone(),
      addressLine: senderDetails?.addressLine || '',
      cityDistrict: senderDetails?.cityDistrict || '',
      state: senderDetails?.state || '',
      pincode: senderDetails?.pincode || '',
    });
  }, [senderDetails]);

  if (!selectedOrder) return null;

  const paymentMethodInfo = getPaymentMethodInfo(selectedOrder);
  const paymentStatusLabel = getPaymentStatusLabel(selectedOrder);
  const retentionSummary = getOrderRetentionSummary(selectedOrder);

  const addr = selectedOrder.shippingAddress || {};
  const addressLine = String(addr.addressLine || addr.address || '').trim();
  const landmark = String(addr.landmark || '').trim();
  const cityDistrict = String(addr.city || addr.district || addr.cityDistrict || '').trim();
  const state = String(addr.state || (addr.isKerala === true ? 'Kerala' : '')).trim();
  const pincode = String(addr.pincode || '').trim();
  const hasAnySenderAddress = Boolean(
    senderDetails?.addressLine ||
      senderDetails?.cityDistrict ||
      senderDetails?.state ||
      senderDetails?.pincode
  );

  const handleCopyAddress = async () => {
    const lines = [
      selectedOrder.customer?.name,
      selectedOrder.customer?.phone ? formatPhoneDisplay(selectedOrder.customer.phone) : '',
      addressLine ? `${addressLine}${landmark ? ` (Landmark: ${landmark})` : ''}` : '',
      [cityDistrict, state].filter(Boolean).join(', '),
      pincode ? `PIN: ${pincode}` : '',
    ].filter(Boolean);

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedAddress(true);
      setTimeout(() => setCopiedAddress(false), 1800);
    } catch (_) {
      setCopiedAddress(false);
    }
  };

  const handlePrintLabel = async () => {
    if (typeof window === 'undefined' || typeof window.print !== 'function') return;
    try {
      const printRoot = document.getElementById('veyncore-print-root');
      if (printRoot) {
        const imgs = Array.from(printRoot.querySelectorAll('img'));
        await Promise.race([
          Promise.all(
            imgs.map((img) => {
              if (img.complete && img.naturalWidth > 0) {
                return typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve();
              }
              return new Promise((res) => {
                img.addEventListener('load', res, { once: true });
                img.addEventListener('error', res, { once: true });
              });
            })
          ),
          new Promise((res) => setTimeout(res, 600)),
        ]);
      }
    } catch (_) {
      // Never block printing on image decode edge cases
    }
    window.print();
  };

  const handleSaveSenderSubmit = async (e) => {
    e.preventDefault();
    setSenderError('');

    const cleanPin = String(senderForm.pincode || '').replace(/\s/g, '').trim();
    if (cleanPin && !/^[1-9][0-9]{5}$/.test(cleanPin)) {
      setSenderError('PIN code must be a valid 6-digit Indian postal code.');
      return;
    }

    const cleanPhoneVal = String(senderForm.phone || '').trim();
    if (cleanPhoneVal && cleanPhoneVal.replace(/\D/g, '').length < 10) {
      setSenderError('Sender mobile number must contain at least 10 digits.');
      return;
    }

    const ok = await onSaveSenderDetails({
      ...senderForm,
      pincode: cleanPin,
    });
    if (ok) {
      setEditingSender(false);
    } else {
      setSenderError('Failed to save sender details. Please try again.');
    }
  };

  const pageCssRule =
    labelFormat === 'a4'
      ? '@page { size: A4 portrait; margin: 10mm; }'
      : '@page { size: 4in 6in; margin: 0.15in; }';

  return (
    <>
      <style>{`@media print { ${pageCssRule} }`}</style>

      <div className="admin-modal-backdrop" onClick={onClose}>
        <div
          className="admin-modal admin-modal--order-detail admin-modal--order-dispatch"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="order-detail-modal-title"
        >
          {/* A. ORDER HEADER */}
          <div className="admin-modal__header admin-order-modal-header">
            <div className="admin-order-modal-header__left">
              <div className="admin-order-modal-title-row">
                <h3 id="order-detail-modal-title" className="admin-modal__title">
                  ORDER #{selectedOrder.orderNumber}
                </h3>
                <span
                  className={`admin-order-status-badge admin-order-status-badge--${selectedOrder.status}`}
                >
                  {STATUS_LABELS[selectedOrder.status] || selectedOrder.status}
                </span>
                <span className={paymentMethodInfo.badgeStyle}>
                  {paymentMethodInfo.label}
                </span>
              </div>

              <div className="admin-order-modal-submeta">
                <span>
                  Placed on {new Date(selectedOrder.createdAt).toLocaleString('en-IN')}
                </span>
                {retentionSummary && (
                  <span className="admin-order-detail-retention">
                    {retentionSummary}
                  </span>
                )}
              </div>

              {/* View Switcher Tabs */}
              <div className="admin-order-modal-tabs" role="tablist" aria-label="Order view mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeModalTab === 'details'}
                  className={`admin-order-modal-tab ${
                    activeModalTab === 'details' ? 'admin-order-modal-tab--active' : ''
                  }`}
                  onClick={() => setActiveModalTab('details')}
                >
                  Order Details
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeModalTab === 'label'}
                  className={`admin-order-modal-tab ${
                    activeModalTab === 'label' ? 'admin-order-modal-tab--active' : ''
                  }`}
                  onClick={() => setActiveModalTab('label')}
                >
                  Shipping Label
                </button>
              </div>
            </div>

            <button
              type="button"
              className="admin-modal__close"
              onClick={onClose}
              aria-label="Close modal"
            >
              ✕
            </button>
          </div>

          {/* MODAL BODY */}
          <div className="admin-modal__body admin-order-modal-body">
            {activeModalTab === 'details' ? (
              <>
                {/* B. CUSTOMER INFORMATION */}
                <section className="admin-order-detail-card" aria-label="Customer information">
                  <div className="admin-order-detail-card__header-row">
                    <h4 className="admin-order-detail-card__heading">CUSTOMER INFORMATION</h4>
                    <button
                      type="button"
                      className="admin-btn admin-btn--xs admin-btn--outline"
                      onClick={handleCopyAddress}
                    >
                      {copiedAddress ? 'Address Copied' : 'Copy Address'}
                    </button>
                  </div>

                  <div className="admin-order-detail-grid">
                    <div>
                      <span className="admin-order-detail-label">Customer Name</span>
                      <span className="admin-order-detail-val">
                        {selectedOrder.customer?.name || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="admin-order-detail-label">Mobile Number</span>
                      <span className="admin-order-detail-val">
                        {selectedOrder.customer?.phone
                          ? formatPhoneDisplay(selectedOrder.customer.phone)
                          : '—'}
                      </span>
                    </div>
                    {selectedOrder.customer?.email && (
                      <div>
                        <span className="admin-order-detail-label">Email</span>
                        <span className="admin-order-detail-val">
                          {selectedOrder.customer.email}
                        </span>
                      </div>
                    )}
                    <div>
                      <span className="admin-order-detail-label">PIN Code</span>
                      <span className="admin-order-detail-val">
                        {pincode || '—'}{' '}
                        {typeof addr.isKerala === 'boolean' && (
                          <span
                            className={`admin-order-geo-badge ${
                              addr.isKerala
                                ? 'admin-order-geo-badge--kerala'
                                : 'admin-order-geo-badge--national'
                            }`}
                          >
                            {addr.isKerala ? 'Kerala' : 'Outside Kerala'}
                          </span>
                        )}
                      </span>
                    </div>
                    {(cityDistrict || state) && (
                      <div>
                        <span className="admin-order-detail-label">City / District / State</span>
                        <span className="admin-order-detail-val">
                          {[cityDistrict, state].filter(Boolean).join(', ')}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="admin-order-address-block">
                    <span className="admin-order-detail-label">Complete Delivery Address</span>
                    <div className="admin-order-address-text">
                      {addressLine || '—'}
                      {landmark ? ` (Landmark: ${landmark})` : ''}
                    </div>
                  </div>
                </section>

                {/* C. ORDERED PRODUCTS */}
                <section className="admin-order-detail-card" aria-label="Ordered products">
                  <h4 className="admin-order-detail-card__heading">
                    ORDERED PRODUCTS ({selectedOrder.items?.length || 0})
                  </h4>
                  <div className="admin-order-detail-items-list">
                    {selectedOrder.items?.map((item, idx) => {
                      const itemThumb = item.thumbnail || item.image;
                      const itemColor = resolveValidItemColorName(item);
                      const unitPrice = Number(item.unitPrice ?? item.price ?? 0);
                      const qty = Math.max(1, Number(item.quantity || 1));
                      const lineTotal =
                        Number(item.itemTotal) > 0 ? Number(item.itemTotal) : unitPrice * qty;
                      const accessories = Array.isArray(item.selectedAccessories)
                        ? item.selectedAccessories.filter((acc) => Number(acc?.quantity || 0) > 0)
                        : [];

                      return (
                        <div key={idx} className="admin-order-detail-item-row">
                          {itemThumb && (
                            <img
                              src={itemThumb}
                              alt={item.title}
                              className="admin-product-thumb"
                              onError={(e) => {
                                e.target.onerror = null;
                                e.target.src = '/images/products/artic-blue-wide.jpg';
                              }}
                            />
                          )}
                          <div className="admin-order-detail-item-main">
                            <div className="admin-order-detail-item-title">{item.title}</div>
                            <div className="admin-order-detail-item-meta">
                              {itemColor && (
                                <span className="admin-order-detail-item-color">
                                  {item.colorHex && (
                                    <span
                                      className="admin-order-detail-item-swatch"
                                      style={{ backgroundColor: item.colorHex }}
                                      aria-hidden="true"
                                    />
                                  )}
                                  Color: {itemColor}
                                  <span>|</span>
                                </span>
                              )}
                              <span>Size: {item.size || 'STD'}</span>
                              {item.sku && <span>| SKU: {item.sku}</span>}
                              <span>| Qty: {qty}</span>
                            </div>
                            {accessories.length > 0 && (
                              <div className="admin-order-detail-item-addons">
                                Add-ons:{' '}
                                {accessories
                                  .map(
                                    (a) =>
                                      `${a.label || a.key} ×${a.quantity} (+Rs. ${
                                        Number(a.price || 0) * Number(a.quantity || 1)
                                      })`
                                  )
                                  .join(', ')}
                              </div>
                            )}
                          </div>
                          <div className="admin-order-detail-item-price">
                            {formatPrice(lineTotal)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* D. FINANCIAL BREAKDOWN & STATUS */}
                <section className="admin-order-detail-card" aria-label="Financial breakdown">
                  <h4 className="admin-order-detail-card__heading">
                    FINANCIAL BREAKDOWN &amp; STATUS
                  </h4>
                  <div className="admin-order-detail-grid">
                    <div>
                      <span className="admin-order-detail-label">Subtotal</span>
                      <span className="admin-order-detail-val">
                        {formatPrice(selectedOrder.subtotal)}
                      </span>
                    </div>
                    <div>
                      <span className="admin-order-detail-label">Shipping Fee</span>
                      <span className="admin-order-detail-val">
                        {Number(selectedOrder.shippingFee || 0) === 0
                          ? 'FREE (Kerala)'
                          : formatPrice(selectedOrder.shippingFee)}
                      </span>
                    </div>
                    {Number(selectedOrder.codFee) > 0 && (
                      <div>
                        <span className="admin-order-detail-label">COD Fee</span>
                        <span className="admin-order-detail-val" style={{ color: '#92400e' }}>
                          {formatPrice(selectedOrder.codFee)}
                        </span>
                      </div>
                    )}
                    <div>
                      <span className="admin-order-detail-label">Discount Applied</span>
                      <span
                        className="admin-order-detail-val"
                        style={{
                          color: Number(selectedOrder.discountAmount) > 0 ? '#059669' : '#64748b',
                        }}
                      >
                        {Number(selectedOrder.discountAmount) > 0
                          ? `-${formatPrice(selectedOrder.discountAmount)}${
                              selectedOrder.discountCode ? ` (${selectedOrder.discountCode})` : ''
                            }`
                          : 'None'}
                      </span>
                    </div>
                    <div>
                      <span className="admin-order-detail-label">Payment Method</span>
                      <span className="admin-order-detail-val">{paymentMethodInfo.label}</span>
                    </div>
                    <div>
                      <span className="admin-order-detail-label">Payment Status</span>
                      <span className="admin-order-detail-val">{paymentStatusLabel}</span>
                    </div>
                    <div>
                      <span className="admin-order-detail-label">Final Order Total</span>
                      <span className="admin-order-detail-val admin-order-detail-total-val">
                        {formatPrice(selectedOrder.totalAmount)}
                      </span>
                    </div>
                  </div>

                  <div className="admin-order-detail-status-row">
                    <div>
                      <span className="admin-order-detail-label">Current Order Status</span>
                      <span
                        className={`admin-order-status-badge admin-order-status-badge--${selectedOrder.status}`}
                      >
                        {STATUS_LABELS[selectedOrder.status] || selectedOrder.status}
                      </span>
                    </div>

                    {ALLOWED_ORDER_TRANSITIONS[selectedOrder.status]?.length > 0 && (
                      <div className="admin-order-detail-transitions">
                        <span style={{ fontSize: '11px', color: '#64748b' }}>Transition to:</span>
                        {ALLOWED_ORDER_TRANSITIONS[selectedOrder.status].map((nextSt) => (
                          <button
                            key={nextSt}
                            type="button"
                            className={`admin-btn admin-btn--xs ${
                              nextSt === 'cancelled' ? 'admin-btn--danger' : 'admin-btn--black'
                            }`}
                            disabled={updatingOrderId === selectedOrder._id}
                            onClick={() => onUpdateStatus(selectedOrder._id, nextSt)}
                          >
                            Mark as {STATUS_LABELS[nextSt] || nextSt}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {statusError && (
                    <div className="admin-order-card__error admin-order-card__error--modal" role="alert">
                      <span>{statusError}</span>
                      {typeof onDismissStatusError === 'function' && (
                        <button
                          type="button"
                          className="admin-order-card__error-close"
                          onClick={() => onDismissStatusError(selectedOrder._id)}
                          aria-label="Dismiss status error"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  )}
                </section>
              </>
            ) : (
              /* SHIPPING LABEL DISPATCH VIEW */
              <div className="admin-shipping-label-view">
                {/* Screen-only print format & sender config controls */}
                <div className="admin-shipping-label-toolbar no-print">
                  <div className="admin-shipping-format-group" role="group" aria-label="Print layout format">
                    <span className="admin-shipping-toolbar-label">Label Format:</span>
                    <button
                      type="button"
                      className={`admin-btn admin-btn--xs ${
                        labelFormat === '4x6' ? 'admin-btn--black' : 'admin-btn--outline'
                      }`}
                      onClick={() => setLabelFormat('4x6')}
                    >
                      4 × 6 in (Thermal)
                    </button>
                    <button
                      type="button"
                      className={`admin-btn admin-btn--xs ${
                        labelFormat === 'a4' ? 'admin-btn--black' : 'admin-btn--outline'
                      }`}
                      onClick={() => setLabelFormat('a4')}
                    >
                      A4 Paper
                    </button>
                  </div>

                  <div className="admin-shipping-action-group">
                    <button
                      type="button"
                      className="admin-btn admin-btn--xs admin-btn--outline"
                      onClick={() => {
                        setSenderError('');
                        setEditingSender((prev) => !prev);
                      }}
                    >
                      {editingSender
                        ? 'Cancel Sender Edit'
                        : hasAnySenderAddress
                        ? 'Edit Sender Details'
                        : 'Configure Sender Address'}
                    </button>
                    <button
                      type="button"
                      className="admin-btn admin-btn--xs admin-btn--black"
                      onClick={handlePrintLabel}
                    >
                      PRINT SHIPPING LABEL
                    </button>
                  </div>
                </div>

                {/* Inline Sender Settings Editor (saved to backend SiteContent) */}
                {editingSender && (
                  <form
                    className="admin-sender-form no-print"
                    onSubmit={handleSaveSenderSubmit}
                  >
                    <div className="admin-sender-form__header">
                      <h5>SENDER / RETURN ADDRESS DETAILS</h5>
                      <span>Saved once for all future VEYNCORE shipping labels</span>
                    </div>

                    {senderError && (
                      <div className="admin-sender-form__error">{senderError}</div>
                    )}

                    <div className="admin-sender-form__grid">
                      <div>
                        <label className="admin-order-detail-label" htmlFor="sender-name">
                          Brand / Sender Name
                        </label>
                        <input
                          id="sender-name"
                          type="text"
                          className="admin-form-input"
                          value={senderForm.name}
                          onChange={(e) =>
                            setSenderForm((prev) => ({ ...prev, name: e.target.value }))
                          }
                          placeholder="VEYNCORE"
                          required
                        />
                      </div>
                      <div>
                        <label className="admin-order-detail-label" htmlFor="sender-phone">
                          Sender Mobile Number
                        </label>
                        <input
                          id="sender-phone"
                          type="tel"
                          className="admin-form-input"
                          value={senderForm.phone}
                          onChange={(e) =>
                            setSenderForm((prev) => ({ ...prev, phone: e.target.value }))
                          }
                          placeholder="+91 9446391166"
                        />
                      </div>
                      <div className="admin-sender-form__full">
                        <label className="admin-order-detail-label" htmlFor="sender-address">
                          Complete Sender / Return Address
                        </label>
                        <textarea
                          id="sender-address"
                          rows={2}
                          className="admin-form-textarea"
                          value={senderForm.addressLine}
                          onChange={(e) =>
                            setSenderForm((prev) => ({ ...prev, addressLine: e.target.value }))
                          }
                          placeholder="Building, Street, Area, Landmark"
                        />
                      </div>
                      <div>
                        <label className="admin-order-detail-label" htmlFor="sender-city">
                          City / District
                        </label>
                        <input
                          id="sender-city"
                          type="text"
                          className="admin-form-input"
                          value={senderForm.cityDistrict}
                          onChange={(e) =>
                            setSenderForm((prev) => ({ ...prev, cityDistrict: e.target.value }))
                          }
                          placeholder="e.g. Kochi, Ernakulam"
                        />
                      </div>
                      <div>
                        <label className="admin-order-detail-label" htmlFor="sender-state">
                          State
                        </label>
                        <input
                          id="sender-state"
                          type="text"
                          className="admin-form-input"
                          value={senderForm.state}
                          onChange={(e) =>
                            setSenderForm((prev) => ({ ...prev, state: e.target.value }))
                          }
                          placeholder="e.g. Kerala"
                        />
                      </div>
                      <div>
                        <label className="admin-order-detail-label" htmlFor="sender-pin">
                          Sender PIN Code
                        </label>
                        <input
                          id="sender-pin"
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          className="admin-form-input"
                          value={senderForm.pincode}
                          onChange={(e) =>
                            setSenderForm((prev) => ({
                              ...prev,
                              pincode: e.target.value.replace(/\D/g, '').slice(0, 6),
                            }))
                          }
                          placeholder="6-digit PIN"
                        />
                      </div>
                    </div>

                    <div className="admin-sender-form__actions">
                      <button
                        type="button"
                        className="admin-btn admin-btn--xs admin-btn--outline"
                        onClick={() => setEditingSender(false)}
                        disabled={savingSender}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="admin-btn admin-btn--xs admin-btn--black"
                        disabled={savingSender}
                      >
                        {savingSender ? 'Saving...' : 'Save Sender Details'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Screen Preview Wrapper */}
                <div className="admin-shipping-label-stage">
                  <ShippingLabel
                    order={selectedOrder}
                    sender={senderDetails}
                    format={labelFormat}
                    isPrintView={false}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="admin-modal__footer admin-order-modal-footer no-print">
            <button
              type="button"
              className="admin-btn admin-btn--outline"
              onClick={onClose}
            >
              Close
            </button>
            <button
              type="button"
              className="admin-btn admin-btn--black"
              onClick={handlePrintLabel}
            >
              PRINT SHIPPING LABEL
            </button>
          </div>
        </div>
      </div>

      {/* Isolated Print-Only DOM Portal mounted directly under document.body */}
      {mounted &&
        createPortal(
          <div id="veyncore-print-root" className="veyncore-print-root">
            <ShippingLabel
              order={selectedOrder}
              sender={senderDetails}
              format={labelFormat}
              isPrintView
            />
          </div>,
          document.body
        )}
    </>
  );
}
