'use client';

import React, { useState, useMemo } from 'react';
import { FiTrash2 } from 'react-icons/fi';
import CouponModal from './CouponModal';
import DeleteConfirmModal from '../AdminCommon/DeleteConfirmModal';
import { getTemplateById } from '@/lib/couponTemplates';
import './AdminCoupons.css';

const formatCouponDate = (dateStr) => {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const COUPON_TYPE_LABELS = {
  category: 'Category-Based',
  product: 'Product-Based',
  cart_value: 'Cart Value-Based',
  custom: 'Custom / Occasion-Based',
};

export default function AdminCoupons({
  coupons = [],
  subcategories = [],
  products = [],
  loading = false,
  onRefresh,
  onCreateCoupon,
  onUpdateCoupon,
  onToggleStatus,
  onDeleteCoupon,
  isSaving = false,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterType, setFilterType] = useState('ALL');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const activeFloatingCoupon = useMemo(
    () => (coupons || []).find((c) => Boolean(c.showAsFloatingOffer)) || null,
    [coupons]
  );

  const couponsWithStatus = useMemo(() => {
    const now = new Date();
    return (coupons || []).map((c) => {
      let liveStatus = c.status === 'paused' ? 'paused' : 'active';
      if (liveStatus !== 'paused') {
        if (c.startDate && now < new Date(c.startDate)) {
          liveStatus = 'scheduled';
        } else if (c.expiryDate && now > new Date(c.expiryDate)) {
          liveStatus = 'expired';
        }
      }
      const cType = ['category', 'product', 'cart_value', 'custom'].includes(c.couponType)
        ? c.couponType
        : 'cart_value';

      let targetDisplay = '—';
      if (cType === 'category') {
        const liveCat = (subcategories || []).find(
          (s) =>
            (c.targetCategoryId &&
              (String(s._id || '') === String(c.targetCategoryId) ||
                String(s.id || '') === String(c.targetCategoryId))) &&
            (!c.targetMainCategory || (s.mainCategory || 'VEYN-SELECTS') === c.targetMainCategory)
        );
        const catLabel = (liveCat?.label || c.targetCategoryName || c.targetCategorySlug || '').replace(/⚡|⚡️/g, '').trim();
        targetDisplay = c.targetMainCategory ? `${c.targetMainCategory}: ${catLabel}` : catLabel || '—';
      } else if (cType === 'product') {
        targetDisplay = c.targetProduct?.title || c.targetProductTitle || 'Selected Product';
      } else if (cType === 'custom') {
        targetDisplay = String(c.customOfferTitle || '').trim() || '—';
      } else {
        targetDisplay = `Subtotal ≥ ₹${Number(c.minOrderValue || 0).toLocaleString('en-IN')}`;
      }

      return { ...c, couponType: cType, liveStatus, targetDisplay };
    });
  }, [coupons, subcategories]);

  const counts = useMemo(() => {
    const res = { all: 0, active: 0, scheduled: 0, paused: 0, expired: 0 };
    couponsWithStatus.forEach((c) => {
      res.all += 1;
      if (res[c.liveStatus] !== undefined) res[c.liveStatus] += 1;
    });
    return res;
  }, [couponsWithStatus]);

  const filteredCoupons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return couponsWithStatus.filter((c) => {
      if (filterStatus !== 'ALL' && c.liveStatus !== filterStatus.toLowerCase()) {
        return false;
      }
      if (filterType !== 'ALL' && c.couponType !== filterType) {
        return false;
      }
      if (!q) return true;
      return (
        String(c.code || '').toLowerCase().includes(q) ||
        String(c.targetDisplay || '').toLowerCase().includes(q) ||
        String(c.customOfferDescription || '').toLowerCase().includes(q)
      );
    });
  }, [couponsWithStatus, filterStatus, filterType, searchQuery]);

  const handleOpenAdd = () => {
    setEditingCoupon(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (coupon) => {
    setEditingCoupon(coupon);
    setIsModalOpen(true);
  };

  const handleModalSubmit = async (payload) => {
    const result = editingCoupon
      ? await onUpdateCoupon(editingCoupon._id, payload)
      : await onCreateCoupon(payload);
    if (result && result.success !== false) {
      setIsModalOpen(false);
      setEditingCoupon(null);
    }
    return result;
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    await onDeleteCoupon(deleteTarget._id);
    setDeleteTarget(null);
  };

  return (
    <div className="admin-view admin-coupons">
      <div className="admin-view__header">
        <div>
          <h1 className="admin-view__title">COUPON MANAGEMENT</h1>
          <p className="admin-view__subtitle">
            Manage Category-Based, Product-Based, Cart Value-Based, or Custom / Occasion-Based discount codes.
          </p>
        </div>
        <div className="admin-view__actions">
          <button
            type="button"
            className="admin-btn admin-btn--black admin-coupons__add-btn"
            onClick={handleOpenAdd}
          >
            + ADD COUPON
          </button>
          {onRefresh && (
            <button
              type="button"
              className="admin-btn admin-btn--outline admin-coupons__refresh-btn"
              onClick={onRefresh}
              disabled={loading}
              title="Refresh coupons from database"
              aria-label="Refresh coupons"
            >
              <svg
                className={`admin-coupons__refresh-icon ${
                  loading ? 'admin-coupons__refresh-icon--spinning' : ''
                }`}
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                <path d="M21 3v5h-5" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Filter Pills, Type Filter & Search */}
      <div className="admin-coupons-toolbar">
        <div className="admin-filter-pills">
          {['ALL', 'ACTIVE', 'SCHEDULED', 'PAUSED', 'EXPIRED'].map((tab) => (
            <button
              key={tab}
              type="button"
              className={`admin-filter-pill ${filterStatus === tab ? 'admin-filter-pill--active' : ''}`}
              onClick={() => setFilterStatus(tab)}
            >
              {tab} ({counts[tab.toLowerCase()] ?? 0})
            </button>
          ))}
        </div>

        <div className="admin-coupons-controls">
          <select
            className="admin-form-select admin-coupons-type-filter"
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            aria-label="Filter by coupon type"
          >
            <option value="ALL">All Types</option>
            <option value="category">Category-Based</option>
            <option value="product">Product-Based</option>
            <option value="cart_value">Cart Value-Based</option>
            <option value="custom">Custom / Occasion-Based</option>
          </select>

          <div className="admin-coupons-search">
            <input
              type="text"
              placeholder="Search code or target..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search coupons"
            />
          </div>
        </div>
      </div>

      {/* Coupons Table */}
      <div className="admin-card">
        <div className="admin-table-responsive">
          <table className="admin-table">
            <thead>
              <tr>
                <th>COUPON CODE</th>
                <th>COUPON TYPE</th>
                <th>TARGET</th>
                <th>DISCOUNT TYPE</th>
                <th>VALUE</th>
                <th>MIN ELIGIBLE</th>
                <th>UPTO</th>
                <th>START DATE</th>
                <th>EXPIRY DATE</th>
                <th>STATUS</th>
                <th style={{ textAlign: 'right' }}>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={11} style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
                    Loading coupons...
                  </td>
                </tr>
              ) : filteredCoupons.length > 0 ? (
                filteredCoupons.map((coupon) => {
                  const statusClass =
                    coupon.liveStatus === 'active'
                      ? 'admin-badge--active'
                      : coupon.liveStatus === 'paused'
                      ? 'admin-badge--paused'
                      : coupon.liveStatus === 'scheduled'
                      ? 'admin-badge--objects'
                      : 'admin-badge--inactive';

                  return (
                    <tr key={coupon._id}>
                      <td>
                        <div className="admin-coupon-code-cell">
                          <span className="admin-coupon-code-pill">{coupon.code}</span>
                          {coupon.showAsFloatingOffer && (
                            <span className="admin-coupon-floating-pill">FLOATING OFFER</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className="admin-coupon-type-badge">
                          {COUPON_TYPE_LABELS[coupon.couponType] || 'Cart Value-Based'}
                        </span>
                      </td>
                      <td>
                        <div className="admin-coupon-target-wrap">
                          <span className="admin-coupon-target-text" title={coupon.targetDisplay}>
                            {coupon.targetDisplay}
                          </span>
                          {coupon.couponType === 'custom' && (() => {
                            const tpl = getTemplateById(
                              coupon.customOfferDesign?.templateId || coupon.customOfferTemplate
                            );
                            return tpl ? (
                              <span className="admin-coupon-template-badge">
                                {tpl.name}
                              </span>
                            ) : null;
                          })()}
                          {coupon.couponType === 'custom' && coupon.customOfferDescription && (
                            <span
                              className="admin-coupon-target-sub"
                              title={coupon.customOfferDescription}
                            >
                              {coupon.customOfferDescription}
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className="admin-coupon-type-label">
                          {coupon.discountType === 'percentage' ? 'Percentage (%)' : 'Fixed (₹)'}
                        </span>
                      </td>
                      <td>
                        <span className="admin-coupon-val-bold">
                          {coupon.discountType === 'percentage'
                            ? `${coupon.discountValue}%`
                            : `₹${Number(coupon.discountValue).toLocaleString('en-IN')}`}
                        </span>
                      </td>
                      <td>
                        {coupon.minOrderValue && Number(coupon.minOrderValue) > 0
                          ? `₹${Number(coupon.minOrderValue).toLocaleString('en-IN')}`
                          : '—'}
                      </td>
                      <td>
                        {coupon.maxDiscountAmount && Number(coupon.maxDiscountAmount) > 0
                          ? Number(coupon.maxDiscountAmount) <= 100
                            ? `${Number(coupon.maxDiscountAmount)}%`
                            : `₹${Number(coupon.maxDiscountAmount).toLocaleString('en-IN')}`
                          : '—'}
                      </td>
                      <td className="admin-coupon-date">{formatCouponDate(coupon.startDate)}</td>
                      <td className="admin-coupon-date">{formatCouponDate(coupon.expiryDate)}</td>
                      <td>
                        <span className={`admin-badge ${statusClass}`}>
                          {coupon.liveStatus.toUpperCase()}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div className="admin-row-actions">
                          <button
                            type="button"
                            className="admin-icon-btn"
                            onClick={() => onToggleStatus(coupon._id)}
                            title={coupon.status === 'paused' ? 'Activate Coupon' : 'Pause Coupon'}
                            aria-label={coupon.status === 'paused' ? `Activate ${coupon.code}` : `Pause ${coupon.code}`}
                          >
                            {coupon.status === 'paused' ? '▶' : '⏸'}
                          </button>
                          <button
                            type="button"
                            className="admin-icon-btn"
                            onClick={() => handleOpenEdit(coupon)}
                            title="Edit Coupon"
                            aria-label={`Edit ${coupon.code}`}
                          >
                            ✎
                          </button>
                          <button
                            type="button"
                            className="admin-icon-btn admin-icon-btn--danger"
                            onClick={() => setDeleteTarget(coupon)}
                            title="Delete Coupon"
                            aria-label={`Delete ${coupon.code}`}
                          >
                            <FiTrash2 size={15} aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={11} style={{ textAlign: 'center', padding: '52px 20px', color: '#64748b' }}>
                    <div style={{ maxWidth: '400px', margin: '0 auto' }}>
                      <p style={{ fontSize: '15px', fontWeight: 600, color: '#0f172a', marginBottom: '8px' }}>
                        No coupons found
                      </p>
                      <p style={{ fontSize: '13px', color: '#64748b', marginBottom: '18px' }}>
                        {searchQuery
                          ? `No coupons match "${searchQuery}".`
                          : 'Create Category-Based, Product-Based, Cart Value-Based, or Custom / Occasion-Based coupons.'}
                      </p>
                      <button
                        type="button"
                        className="admin-btn admin-btn--black"
                        onClick={handleOpenAdd}
                      >
                        + Create First Coupon
                      </button>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <CouponModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingCoupon(null);
        }}
        isEdit={Boolean(editingCoupon)}
        couponData={editingCoupon}
        activeFloatingCoupon={activeFloatingCoupon}
        subcategories={subcategories}
        products={products}
        onSubmit={handleModalSubmit}
        isSaving={isSaving}
      />

      <DeleteConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        isDeleting={isSaving}
        title="Delete Coupon"
        message={`Are you sure you want to delete coupon "${deleteTarget?.code || ''}"? Existing products, cart data, and orders will not be affected.`}
      />
    </div>
  );
}
