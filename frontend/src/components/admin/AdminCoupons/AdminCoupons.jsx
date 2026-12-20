'use client';

import React, { useState, useMemo } from 'react';
import { FiCheck, FiTrash2 } from 'react-icons/fi';
import CouponModal from './CouponModal';
import { PROMOTION_TYPES, ALL_PROMOTION_TYPE_OPTIONS } from './promotionTypes';
import DeleteConfirmModal from '../AdminCommon/DeleteConfirmModal';
import { buildOfferDisplayProps, getTemplateById } from '@/lib/couponTemplates';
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
  percentage: 'Percentage (%)',
  fixed: 'Fixed Amount (₹)',
  free_shipping: 'Free Shipping',
  bogo: 'Buy X Get Y (BOGO)',
  tiered: 'Tiered Savings',
  custom: 'Custom Promotion',
  category: 'Category-Based',
  product: 'Product-Based',
  cart_value: 'Cart Value-Based',
  first_order: 'First Order / Welcome',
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
  onPreviewMarketing = null,
  isSaving = false,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterType, setFilterType] = useState('ALL');
  const [selectedPromoType, setSelectedPromoType] = useState('percentage');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [togglingId, setTogglingId] = useState('');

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
        } else if (
          c.usageLimit &&
          Number(c.usageLimit) > 0 &&
          (Number(c.usageCount) || 0) >= Number(c.usageLimit)
        ) {
          liveStatus = 'exhausted';
        }
      }

      const cType = COUPON_TYPE_LABELS[c.couponType] ? c.couponType : 'cart_value';

      let targetDisplay = 'All Catalog';
      if (cType === 'category') {
        if (Array.isArray(c.targetCategories) && c.targetCategories.length > 1) {
          targetDisplay = `${c.targetCategories.length} Categories (${c.targetCategories
            .slice(0, 2)
            .map((tc) => tc.categoryName || tc.categorySlug)
            .join(', ')})`;
        } else {
          const liveCat = (subcategories || []).find(
            (s) =>
              c.targetCategoryId &&
              (String(s._id || '') === String(c.targetCategoryId) ||
                String(s.id || '') === String(c.targetCategoryId)) &&
              (!c.targetMainCategory || (s.mainCategory || 'VEYN-SELECTS') === c.targetMainCategory)
          );
          const catLabel = (liveCat?.label || c.targetCategoryName || c.targetCategorySlug || '')
            .replace(/⚡|⚡️/g, '')
            .trim();
          targetDisplay = c.targetMainCategory ? `${c.targetMainCategory}: ${catLabel}` : catLabel || '—';
        }
      } else if (cType === 'product') {
        const count = Array.isArray(c.targetProductIds) ? c.targetProductIds.length : 0;
        targetDisplay =
          count > 1
            ? `${count} Selected Products`
            : c.targetProduct?.title || c.targetProductTitle || 'Selected Product';
      } else if (cType === 'free_shipping' || c.discountType === 'free_shipping') {
        const reg = c.shippingConfig?.applicableRegions || 'all';
        targetDisplay =
          reg === 'outside_kerala'
            ? 'Free Delivery (Outside Kerala)'
            : reg === 'kerala'
            ? 'Free Delivery (Kerala)'
            : 'Free Delivery (All India)';
      } else if (cType === 'bogo') {
        const cfg = c.bogoConfig || {};
        targetDisplay = `Buy ${cfg.buyQuantity || 1} Get ${cfg.getQuantity || 1} (${
          cfg.rewardType === 'free' || !cfg.rewardType
            ? 'Free'
            : cfg.rewardType === 'percentage_discount'
            ? `${cfg.rewardValue}% OFF`
            : `₹${cfg.rewardValue}`
        })`;
      } else if (cType === 'tiered') {
        const tiers = c.tieredConfig?.tiers || [];
        targetDisplay =
          tiers.length > 0
            ? `${tiers.length} Tiers (${c.tieredConfig?.tierBasis === 'subtotal' ? '₹' : 'Qty'})`
            : 'Tiered Rules';
      } else if (cType === 'custom' || c.marketingHeadline || c.customOfferTitle) {
        targetDisplay = String(c.marketingHeadline || c.customOfferTitle || '').trim() || 'Storewide';
      } else if (Number(c.minOrderValue) > 0) {
        targetDisplay = `Subtotal ≥ ₹${Number(c.minOrderValue).toLocaleString('en-IN')}`;
      }

      return { ...c, couponType: cType, liveStatus, targetDisplay };
    });
  }, [coupons, subcategories]);

  const counts = useMemo(() => {
    const res = { all: 0, active: 0, scheduled: 0, paused: 0, expired: 0, exhausted: 0 };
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
        String(c.customOfferTitle || '').toLowerCase().includes(q) ||
        String(c.customOfferDescription || '').toLowerCase().includes(q)
      );
    });
  }, [couponsWithStatus, filterStatus, filterType, searchQuery]);

  const handleOpenAdd = (promoType = selectedPromoType) => {
    const resolvedType = ALL_PROMOTION_TYPE_OPTIONS.some((t) => t.value === promoType)
      ? promoType
      : 'percentage';
    setSelectedPromoType(resolvedType);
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

  const handleToggleRowStatus = async (couponId) => {
    if (!onToggleStatus || togglingId === couponId) return;
    setTogglingId(couponId);
    try {
      await onToggleStatus(couponId);
    } finally {
      setTogglingId('');
    }
  };

  return (
    <div className="admin-view admin-coupons">
      <div className="admin-view__header">
        <div>
          <h1 className="admin-view__title">COUPONS &amp; PROMOTIONS</h1>
          <p className="admin-view__subtitle">
            Manage discount codes, automatic offers, Buy X Get Y (BOGO) deals, tiered volume savings, and floating campaigns.
          </p>
        </div>
        <div className="admin-view__actions">
          <button
            type="button"
            className="admin-btn admin-btn--black admin-coupons__add-btn"
            onClick={() => handleOpenAdd()}
          >
            + CREATE PROMOTION
          </button>
          {onRefresh && (
            <button
              type="button"
              className="admin-btn admin-btn--outline admin-coupons__refresh-btn"
              onClick={onRefresh}
              disabled={loading}
              title="Refresh promotions from database"
              aria-label="Refresh promotions"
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

      {/* SELECT PROMOTION TYPE (8-Card Quick Builder Grid on Coupons Page) */}
      <section className="admin-coupon-section-card admin-promo-selector-section admin-promo-selector-section--page">
        <div className="admin-coupon-section-head">
          <span className="admin-coupon-step-num">1</span>
          <div>
            <h2 className="admin-coupon-section-title">SELECT PROMOTION TYPE</h2>
            <p className="admin-coupon-section-sub">
              Choose the type of offer you want to create. We&apos;ll open only the settings needed for your promotion.
            </p>
          </div>
        </div>

        <div
          className="admin-promo-type-grid admin-promo-type-grid--six"
          role="radiogroup"
          aria-label="Select Promotion Type"
        >
          {PROMOTION_TYPES.map((card) => {
            const IconComponent = card.Icon;
            const isSelected = selectedPromoType === card.value;
            return (
              <button
                key={card.value}
                type="button"
                role="radio"
                aria-checked={isSelected}
                data-testid={`promo-type-card-${card.value}`}
                className={`admin-promo-type-card ${isSelected ? 'is-selected' : ''}`}
                onClick={() => handleOpenAdd(card.value)}
              >
                <div className="admin-promo-type-card__top">
                  <span className="admin-promo-type-card__icon" aria-hidden="true">
                    <IconComponent size={16} />
                  </span>
                  <span
                    className={`admin-promo-type-card__check ${isSelected ? 'is-visible' : ''}`}
                    aria-hidden="true"
                  >
                    <FiCheck size={12} />
                  </span>
                </div>
                <div className="admin-promo-type-card__title">{card.title}</div>
                <p className="admin-promo-type-card__desc">{card.description}</p>
                {card.example ? (
                  <div className="admin-promo-type-card__example">e.g. {card.example}</div>
                ) : (
                  <div className="admin-promo-type-card__example admin-promo-type-card__example--muted">
                    Custom poster &amp; rule
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Filter Pills, Type Filter & Search */}
      <div className="admin-coupons-toolbar">
        <div className="admin-filter-pills">
          {['ALL', 'ACTIVE', 'SCHEDULED', 'PAUSED', 'EXPIRED', 'EXHAUSTED'].map((tab) => (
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
            aria-label="Filter by promotion type"
          >
            <option value="ALL">All Types</option>
            {Object.entries(COUPON_TYPE_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>

          <div className="admin-coupons-search">
            <input
              type="text"
              placeholder="Search code or target..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search promotions"
            />
          </div>
        </div>
      </div>

      {/* Coupons Responsive Cards Grid */}
      {loading ? (
        <div className="admin-card admin-coupons-empty-card">
          <p className="admin-coupons-empty-card__title">Loading promotions...</p>
        </div>
      ) : filteredCoupons.length > 0 ? (
        <div className="admin-coupons-grid">
          {filteredCoupons.map((coupon) => {
            const statusClass =
              coupon.liveStatus === 'active'
                ? 'admin-badge--active'
                : coupon.liveStatus === 'paused'
                ? 'admin-badge--paused'
                : coupon.liveStatus === 'scheduled'
                ? 'admin-badge--objects'
                : 'admin-badge--inactive';

            const tpl = getTemplateById(
              coupon.customOfferDesign?.templateId || coupon.customOfferTemplate
            );

            const syncedCardProps = buildOfferDisplayProps(coupon, null, coupon.marketingSummary);
            const benefitLabel = syncedCardProps.fullHeadlineLabel || `${coupon.discountValue}% OFF`;

            const capLabel =
              coupon.maxDiscountAmount && Number(coupon.maxDiscountAmount) > 0
                ? coupon.maxDiscountType === 'fixed' ||
                  (!coupon.maxDiscountType && Number(coupon.maxDiscountAmount) > 100)
                  ? `Max ₹${Number(coupon.maxDiscountAmount).toLocaleString('en-IN')} cap`
                  : `Max ${Number(coupon.maxDiscountAmount)}% cap`
                : '';

            const rawTitleCandidate = String(
              coupon.marketingEyebrow || coupon.customOfferTitle || ''
            ).trim();
            const offerTitle =
              rawTitleCandidate && rawTitleCandidate !== coupon.targetDisplay
                ? rawTitleCandidate
                : '';

            const offerDesc = String(coupon.customOfferDescription || '').trim();

            return (
              <article key={coupon._id} className="admin-coupon-card">
                <div className="admin-coupon-card__top">
                  <div className="admin-coupon-code-cell">
                    <span className="admin-coupon-code-pill">{coupon.code}</span>
                    {coupon.applicationMode === 'automatic' && (
                      <span className="admin-coupon-mode-pill">AUTO</span>
                    )}
                    {coupon.showAsFloatingOffer && (
                      <span className="admin-coupon-floating-pill">FLOATING</span>
                    )}
                  </div>
                  <span className={`admin-badge ${statusClass}`}>
                    {coupon.liveStatus.toUpperCase()}
                  </span>
                </div>

                <div className="admin-coupon-card__hero">
                  <div className="admin-coupon-card__benefit-row">
                    <span className="admin-coupon-card__benefit">{benefitLabel}</span>
                    {capLabel && <span className="admin-coupon-card__cap">{capLabel}</span>}
                  </div>
                  <span className="admin-coupon-type-badge">
                    {COUPON_TYPE_LABELS[coupon.couponType] || 'Discount'}
                  </span>
                </div>

                <div className="admin-coupon-card__details">
                  <div className="admin-coupon-card__target">
                    <span className="admin-coupon-card__detail-label">TARGET / RULE</span>
                    <span className="admin-coupon-card__target-val">{coupon.targetDisplay}</span>
                    {offerTitle && (
                      <span className="admin-coupon-card__offer-title">{offerTitle}</span>
                    )}
                    {offerDesc && (
                      <span className="admin-coupon-card__offer-desc">{offerDesc}</span>
                    )}
                    {(coupon.firstOrderOnly || coupon.couponType === 'first_order') && (
                      <span className="admin-coupon-card__tag">First-Order Exclusive</span>
                    )}
                  </div>

                  <div className="admin-coupon-card__meta-grid">
                    <div className="admin-coupon-card__meta-item">
                      <span className="admin-coupon-card__detail-label">MIN CART</span>
                      <span className="admin-coupon-card__meta-val">
                        {coupon.minOrderValue && Number(coupon.minOrderValue) > 0
                          ? `₹${Number(coupon.minOrderValue).toLocaleString('en-IN')}`
                          : 'None'}
                      </span>
                    </div>
                    <div className="admin-coupon-card__meta-item">
                      <span className="admin-coupon-card__detail-label">USAGE</span>
                      <span className="admin-coupon-card__meta-val">
                        {Number(coupon.usageCount) || 0}
                        {coupon.usageLimit ? ` / ${coupon.usageLimit}` : ' / ∞'}
                        {Number(coupon.reservedUsageCount) > 0
                          ? ` (+${coupon.reservedUsageCount} pending)`
                          : ''}
                      </span>
                    </div>
                    <div className="admin-coupon-card__meta-item admin-coupon-card__meta-item--full">
                      <span className="admin-coupon-card__detail-label">VALIDITY</span>
                      <span className="admin-coupon-card__meta-val">
                        {formatCouponDate(coupon.startDate)} → {formatCouponDate(coupon.expiryDate)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="admin-coupon-card__footer">
                  <div className="admin-coupon-card__footer-meta">
                    {tpl ? (
                      <span className="admin-coupon-template-badge">{tpl.name}</span>
                    ) : (
                      <span className="admin-coupon-card__mode-hint">
                        {coupon.applicationMode === 'automatic' ? 'Auto-applied' : 'Checkout code'}
                      </span>
                    )}
                  </div>
                  <div className="admin-row-actions">
                    <button
                      type="button"
                      className="admin-icon-btn"
                      disabled={togglingId === coupon._id}
                      onClick={() => handleToggleRowStatus(coupon._id)}
                      title={coupon.status === 'paused' ? 'Activate Promotion' : 'Pause Promotion'}
                      aria-label={
                        coupon.status === 'paused'
                          ? `Activate ${coupon.code}`
                          : `Pause ${coupon.code}`
                      }
                    >
                      {coupon.status === 'paused' ? '▶' : '⏸'}
                    </button>
                    <button
                      type="button"
                      className="admin-icon-btn"
                      onClick={() => handleOpenEdit(coupon)}
                      title="Edit Promotion"
                      aria-label={`Edit ${coupon.code}`}
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      className="admin-icon-btn admin-icon-btn--danger"
                      onClick={() => setDeleteTarget(coupon)}
                      title="Delete Promotion"
                      aria-label={`Delete ${coupon.code}`}
                    >
                      <FiTrash2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="admin-card admin-coupons-empty-card">
          <div style={{ maxWidth: '420px', margin: '0 auto' }}>
            <p className="admin-coupons-empty-card__title">No promotions found</p>
            <p className="admin-coupons-empty-card__desc">
              {searchQuery
                ? `No promotions match "${searchQuery}".`
                : 'Create Standard Coupons, Automatic Offers, BOGO, or Tiered Volume Promotions.'}
            </p>
            <button type="button" className="admin-btn admin-btn--black" onClick={() => handleOpenAdd()}>
              + Create First Promotion
            </button>
          </div>
        </div>
      )}

      <CouponModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingCoupon(null);
        }}
        isEdit={Boolean(editingCoupon)}
        couponData={editingCoupon}
        initialCouponType={selectedPromoType}
        activeFloatingCoupon={activeFloatingCoupon}
        subcategories={subcategories}
        products={products}
        onSubmit={handleModalSubmit}
        onPreviewMarketing={onPreviewMarketing}
        isSaving={isSaving}
      />

      <DeleteConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        isDeleting={isSaving}
        title="Delete Promotion"
        message={`Are you sure you want to delete promotion "${deleteTarget?.code || ''}"? Historical orders remain completely intact.`}
      />
    </div>
  );
}
