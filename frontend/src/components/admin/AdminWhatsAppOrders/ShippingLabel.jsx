'use client';

import React from 'react';
import { WHATSAPP_NUMBER } from '@/lib/constants';
import { resolveValidItemColorName } from '@/lib/inventoryUtils';

const formatCurrency = (val) => {
  const num = Number(val || 0);
  return `Rs. ${num.toLocaleString('en-IN')}.00`;
};

const formatDateTime = (dateValue) => {
  if (!dateValue) return '—';
  const dt = new Date(dateValue);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatIndianPhone = (rawPhone) => {
  const cleaned = String(rawPhone || '').trim();
  if (!cleaned) return '';
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 10) return `+91 ${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+91 ${digits.slice(2)}`;
  return cleaned;
};

export const getDefaultStorePhone = () => formatIndianPhone(WHATSAPP_NUMBER);

export default function ShippingLabel({
  order,
  sender = {},
  format = '4x6',
  isPrintView = false,
}) {
  if (!order) return null;

  const items = Array.isArray(order.items) ? order.items : [];
  const totalQty = items.reduce((sum, item) => sum + Math.max(1, Number(item.quantity || 1)), 0);

  // Sender details: reuse verified brand name & WhatsApp number when phone not explicitly overridden,
  // but never invent address, city, state, or PIN code.
  const senderName = String(sender.name || '').trim() || 'VEYNCORE';
  const senderPhone = formatIndianPhone(sender.phone) || getDefaultStorePhone();
  const senderAddress = String(sender.addressLine || '').trim();
  const senderCity = String(sender.cityDistrict || '').trim();
  const senderState = String(sender.state || '').trim();
  const senderPincode = String(sender.pincode || '').trim();
  const hasSenderLocation = Boolean(senderAddress || senderCity || senderState || senderPincode);

  // Customer destination details: render stored values faithfully without inventing missing fields
  const addr = order.shippingAddress || {};
  const customerName = String(order.customer?.name || '').trim() || 'Customer';
  const customerPhone = formatIndianPhone(order.customer?.phone);
  const addressLine = String(addr.addressLine || addr.address || '').trim();
  const landmark = String(addr.landmark || '').trim();
  const cityDistrict = String(addr.city || addr.district || addr.cityDistrict || '').trim();
  const state = String(addr.state || (addr.isKerala === true ? 'Kerala' : '')).trim();
  const pincode = String(addr.pincode || '').trim();

  // Authoritative payment & collection state from backend order record
  const isCod = order.paymentMethod === 'whatsapp_cod';
  const isPaid = order.paymentStatus === 'paid';
  const isRefunded = order.paymentStatus === 'refunded';
  const totalAmount = Number(order.totalAmount || 0);

  const methodText =
    order.paymentMethod === 'whatsapp_cod'
      ? 'COD'
      : order.paymentMethod === 'whatsapp_upi'
      ? 'UPI / PREPAID'
      : order.paymentMethod === 'razorpay' ||
        order.paymentMethod === 'razorpay_link' ||
        order.paymentMethod === 'razorpay_qr'
      ? 'RAZORPAY PREPAID'
      : 'PREPAID';

  const statusText = isPaid
    ? 'PAID (VERIFIED)'
    : isRefunded
    ? 'REFUNDED'
    : order.paymentStatus === 'cod_pending'
    ? 'COD PENDING'
    : 'PAYMENT PENDING (UNVERIFIED)';

  const formatClass = format === 'a4' ? 'veyncore-label--a4' : 'veyncore-label--4x6';

  return (
    <article
      className={`veyncore-label ${formatClass} ${isPrintView ? 'veyncore-label--print' : ''}`}
      aria-label={`Shipping label for order ${order.orderNumber}`}
    >
      {/* Top Carrier Header Strip */}
      <header className="veyncore-label__header">
        <div className="veyncore-label__brand-block">
          <img
            src="/images/veyncoreLogo_black.svg"
            alt="VEYNCORE"
            className="veyncore-label__brand-logo"
            width={136}
            height={18}
            loading="eager"
            decoding="sync"
          />
          <span className="veyncore-label__doc-type">DISPATCH SHIPPING LABEL</span>
        </div>
        <div className="veyncore-label__badge-col">
          <span className="veyncore-label__pay-tag">
            {isCod ? 'COD' : 'PREPAID'}
          </span>
          <span className="veyncore-label__ref">REF #{order.orderNumber}</span>
        </div>
      </header>

      {/* Primary Routing: TO (Prominent Customer) & FROM (Sender) */}
      <section className="veyncore-label__routing">
        {/* TO – CUSTOMER DETAILS */}
        <div className="veyncore-label__to">
          <div className="veyncore-label__section-tag">TO — DELIVER TO</div>
          <div className="veyncore-label__to-name">{customerName}</div>
          {customerPhone && (
            <div className="veyncore-label__to-phone">MOBILE: {customerPhone}</div>
          )}
          {addressLine && (
            <div className="veyncore-label__to-address">
              {addressLine}
              {landmark ? ` (Landmark: ${landmark})` : ''}
            </div>
          )}
          {(cityDistrict || state) && (
            <div className="veyncore-label__to-region">
              {[cityDistrict, state].filter(Boolean).join(', ')}
            </div>
          )}
          {pincode && (
            <div className="veyncore-label__pin-row">
              <span className="veyncore-label__pin-box">PIN: {pincode}</span>
              {typeof addr.isKerala === 'boolean' && (
                <span className="veyncore-label__zone-tag">
                  {addr.isKerala ? 'KERALA ZONE' : 'OUTSIDE KERALA'}
                </span>
              )}
            </div>
          )}
        </div>

        {/* FROM – SENDER DETAILS */}
        <div className="veyncore-label__from">
          <div className="veyncore-label__section-tag">FROM — SENDER / RETURN ADDRESS</div>
          <div className="veyncore-label__from-name">{senderName}</div>
          {senderPhone && (
            <div className="veyncore-label__from-line">Mob: {senderPhone}</div>
          )}
          {senderAddress && (
            <div className="veyncore-label__from-line">{senderAddress}</div>
          )}
          {(senderCity || senderState || senderPincode) && (
            <div className="veyncore-label__from-line">
              {[senderCity, senderState].filter(Boolean).join(', ')}
              {senderPincode
                ? `${senderCity || senderState ? ' — ' : ''}PIN: ${senderPincode}`
                : ''}
            </div>
          )}
          {!hasSenderLocation && !isPrintView && (
            <div className="veyncore-label__from-missing no-print">
              Sender address not configured yet. Click &ldquo;Edit Sender Details&rdquo; above to add return address &amp; PIN.
            </div>
          )}
        </div>
      </section>

      {/* ORDER INFORMATION BAR */}
      <section className="veyncore-label__meta-grid">
        <div className="veyncore-label__meta-cell">
          <span className="veyncore-label__meta-key">ORDER REF</span>
          <span className="veyncore-label__meta-val">#{order.orderNumber}</span>
        </div>
        <div className="veyncore-label__meta-cell">
          <span className="veyncore-label__meta-key">ORDER DATE</span>
          <span className="veyncore-label__meta-val">{formatDateTime(order.createdAt)}</span>
        </div>
        <div className="veyncore-label__meta-cell">
          <span className="veyncore-label__meta-key">ITEMS / QTY</span>
          <span className="veyncore-label__meta-val">
            {items.length} {items.length === 1 ? 'Item' : 'Items'} / {totalQty} {totalQty === 1 ? 'Unit' : 'Units'}
          </span>
        </div>
      </section>

      {/* PRODUCT / PACKAGE DETAILS TABLE */}
      <section className="veyncore-label__items-wrap">
        <div className="veyncore-label__section-tag">PACKAGE CONTENTS</div>
        <table className="veyncore-label__items-table">
          <thead>
            <tr>
              <th className="veyncore-label__col-idx">#</th>
              <th className="veyncore-label__col-product">PRODUCT</th>
              <th className="veyncore-label__col-size">SIZE</th>
              <th className="veyncore-label__col-color">COLOR</th>
              <th className="veyncore-label__col-qty">QTY</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, idx) => {
              const colorLabel = resolveValidItemColorName(item) || '—';
              const accessories = Array.isArray(item.selectedAccessories)
                ? item.selectedAccessories.filter((acc) => Number(acc?.quantity || 0) > 0)
                : [];
              return (
                <tr key={idx}>
                  <td className="veyncore-label__col-idx">{idx + 1}</td>
                  <td className="veyncore-label__col-product">
                    <span className="veyncore-label__item-title">{item.title || 'Product'}</span>
                    {accessories.length > 0 && (
                      <span className="veyncore-label__item-sub">
                        Add-ons: {accessories.map((a) => `${a.label || a.key} ×${a.quantity}`).join(', ')}
                      </span>
                    )}
                  </td>
                  <td className="veyncore-label__col-size">{item.size || 'STD'}</td>
                  <td className="veyncore-label__col-color">{colorLabel}</td>
                  <td className="veyncore-label__col-qty">{Number(item.quantity || 1)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* PAYMENT / COLLECTION INFORMATION */}
      <footer className="veyncore-label__payment">
        {isCod ? (
          <div className="veyncore-label__payment-box veyncore-label__payment-box--cod">
            <div className="veyncore-label__payment-left">
              <div className="veyncore-label__payment-mode">PAYMENT MODE: COD</div>
              <div className="veyncore-label__payment-status">Status: {statusText}</div>
            </div>
            <div className="veyncore-label__payment-right">
              <span className="veyncore-label__collect-label">
                {isPaid ? 'COD COLLECTED' : isRefunded ? 'ORDER REFUNDED' : 'COLLECT CASH AMOUNT'}
              </span>
              {!isRefunded && (
                <span className="veyncore-label__collect-amount">
                  {formatCurrency(totalAmount)}
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="veyncore-label__payment-box veyncore-label__payment-box--prepaid">
            <div className="veyncore-label__payment-left">
              <div className="veyncore-label__payment-mode">
                PAYMENT MODE: PREPAID ({methodText})
              </div>
              <div className="veyncore-label__payment-status">
                Payment Status: <strong>{statusText}</strong>
              </div>
            </div>
            <div className="veyncore-label__payment-right">
              {isPaid ? (
                <>
                  <span className="veyncore-label__collect-label">VERIFIED PAID AMOUNT</span>
                  <span className="veyncore-label__collect-amount">
                    {formatCurrency(totalAmount)}
                  </span>
                </>
              ) : (
                <>
                  <span className="veyncore-label__collect-label">DO NOT COLLECT COD</span>
                  <span className="veyncore-label__prepaid-unverified">
                    {isRefunded ? 'REFUNDED' : 'AWAITING VERIFICATION'}
                  </span>
                </>
              )}
            </div>
          </div>
        )}
      </footer>
    </article>
  );
}
