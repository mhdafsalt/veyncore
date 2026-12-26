'use client';

import React, { useState, useMemo, useCallback, useEffect } from 'react';
import AdminImageUploader from '../AdminImageUploader/AdminImageUploader';
import {
  buildDestinationCatalog,
  sanitizeBannerDestinationPath,
} from '@/lib/bannerDestinationUtils';
import './AdminPromotionalBanners.css';

const POSITION_OPTIONS = [
  { value: 'center center', label: 'Center (Default)' },
  { value: 'center top', label: 'Top' },
  { value: 'center 25%', label: 'Upper Focus (25%)' },
  { value: 'center bottom', label: 'Bottom' },
  { value: 'left center', label: 'Left' },
  { value: 'right center', label: 'Right' },
];

const createEmptyBannerForm = (existingBanners = []) => {
  const maxOrder = existingBanners.reduce((max, item) => {
    const num = Number(item?.displayOrder);
    return Number.isFinite(num) && num >= max ? num + 1 : max;
  }, 0);

  return {
    id: '',
    desktopImage: '',
    mobileImage: '',
    heading: '',
    description: '',
    buttonText: '',
    buttonLink: '/collections/all-drops',
    desktopPosition: 'center center',
    mobilePosition: 'center center',
    isActive: true,
    displayOrder: maxOrder,
  };
};

export default function AdminPromotionalBanners({
  banners = [],
  subcategories = [],
  products = [],
  loading = false,
  isSaving = false,
  onRefresh,
  onSaveBanners,
  onRequestDelete,
  onTrackSessionUpload,
  onRemoveSessionUpload,
}) {
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingIndex, setEditingIndex] = useState(-1);
  const [formData, setFormData] = useState(() => createEmptyBannerForm(banners));
  const [formError, setFormError] = useState('');
  const [previewDevice, setPreviewDevice] = useState('desktop');
  const modalSessionUploadsRef = React.useRef(new Set());

  const sortedEntries = useMemo(() => {
    return (Array.isArray(banners) ? banners : [])
      .map((banner, rawIdx) => ({ banner, rawIdx }))
      .sort((a, b) => {
        const ordA = Number.isFinite(Number(a.banner?.displayOrder))
          ? Number(a.banner.displayOrder)
          : a.rawIdx;
        const ordB = Number.isFinite(Number(b.banner?.displayOrder))
          ? Number(b.banner.displayOrder)
          : b.rawIdx;
        return ordA !== ordB ? ordA - ordB : a.rawIdx - b.rawIdx;
      });
  }, [banners]);

  const filteredEntries = useMemo(() => {
    return sortedEntries.filter(({ banner }) => {
      const active = banner.isActive !== false;
      if (statusFilter === 'ACTIVE') return active;
      if (statusFilter === 'INACTIVE') return !active;
      return true;
    });
  }, [sortedEntries, statusFilter]);

  const activeCount = useMemo(
    () => (Array.isArray(banners) ? banners.filter((b) => b?.isActive !== false).length : 0),
    [banners]
  );

  const destinationCatalog = useMemo(
    () => buildDestinationCatalog({ subcategories, products }),
    [subcategories, products]
  );

  const allQuickDestinations = useMemo(
    () => [...destinationCatalog.selectsOptions, ...destinationCatalog.objectsOptions],
    [destinationCatalog]
  );

  const openAddModal = () => {
    setEditingIndex(-1);
    setFormData(createEmptyBannerForm(banners));
    setFormError('');
    setPreviewDevice('desktop');
    setIsModalOpen(true);
  };

  const openEditModal = (rawIdx) => {
    const target = banners?.[rawIdx];
    if (!target) return;
    setEditingIndex(rawIdx);
    setFormData({
      id: target.id || target._id || '',
      desktopImage: target.desktopImage || '',
      mobileImage: target.mobileImage || '',
      heading: target.heading || '',
      description: target.description || '',
      buttonText: target.buttonText || '',
      buttonLink: target.buttonLink || '',
      desktopPosition: target.desktopPosition || 'center center',
      mobilePosition: target.mobilePosition || 'center center',
      isActive: target.isActive !== false,
      displayOrder: Number.isFinite(Number(target.displayOrder)) ? Number(target.displayOrder) : rawIdx,
    });
    setFormError('');
    setPreviewDevice('desktop');
    setIsModalOpen(true);
  };

  const closeModal = useCallback(() => {
    if (isSaving) return;
    if (modalSessionUploadsRef.current.size > 0 && typeof onRemoveSessionUpload === 'function') {
      modalSessionUploadsRef.current.forEach((url) => onRemoveSessionUpload(url));
    }
    modalSessionUploadsRef.current.clear();
    setIsModalOpen(false);
    setFormError('');
  }, [isSaving, onRemoveSessionUpload]);

  useEffect(() => {
    if (!isModalOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalOpen, closeModal]);

  const handleImageFieldChange = (field, nextUrl) => {
    const prevUrl = String(formData[field] || '').trim();
    const cleaned = String(nextUrl || '').trim();
    if (prevUrl && prevUrl !== cleaned && typeof onRemoveSessionUpload === 'function') {
      onRemoveSessionUpload(prevUrl);
    }
    setFormError('');
    setFormData((prev) => ({ ...prev, [field]: cleaned }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanDesktop = String(formData.desktopImage || '').trim();
    const cleanMobile = String(formData.mobileImage || '').trim();
    if (!cleanDesktop && !cleanMobile) {
      setFormError('Please upload or provide at least a Desktop Image or Mobile Image.');
      return;
    }

    const rawLink = String(formData.buttonLink || '').trim();
    if (rawLink) {
      const sanitizedLink = sanitizeBannerDestinationPath(rawLink);
      if (!sanitizedLink && !rawLink.startsWith('#')) {
        setFormError('CTA Destination URL must start with "/", "#", "http://", or "https://".');
        return;
      }
    }

    const parsedOrder = Number(formData.displayOrder);
    const nextItem = {
      id:
        formData.id ||
        `promo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      desktopImage: cleanDesktop,
      mobileImage: cleanMobile,
      heading: String(formData.heading || '').trim(),
      description: String(formData.description || '').trim(),
      buttonText: String(formData.buttonText || '').trim(),
      buttonLink: rawLink,
      desktopPosition: formData.desktopPosition || 'center center',
      mobilePosition: formData.mobilePosition || 'center center',
      isActive: Boolean(formData.isActive),
      displayOrder: Number.isFinite(parsedOrder) ? parsedOrder : 0,
    };

    const currentList = [...(Array.isArray(banners) ? banners : [])];
    if (editingIndex >= 0 && editingIndex < currentList.length) {
      currentList[editingIndex] = { ...currentList[editingIndex], ...nextItem };
    } else {
      currentList.push(nextItem);
    }

    const res = await onSaveBanners(currentList);
    if (res?.ok) {
      modalSessionUploadsRef.current.clear();
      setIsModalOpen(false);
    } else if (res?.message) {
      setFormError(res.message);
    }
  };

  const handleToggleActive = async (rawIdx) => {
    const currentList = [...(Array.isArray(banners) ? banners : [])];
    if (!currentList[rawIdx]) return;
    currentList[rawIdx] = {
      ...currentList[rawIdx],
      isActive: currentList[rawIdx].isActive === false,
    };
    await onSaveBanners(currentList);
  };

  const previewDesktopImg = formData.desktopImage || formData.mobileImage || '';
  const previewMobileImg = formData.mobileImage || formData.desktopImage || '';
  const hasOverlayText = Boolean(
    String(formData.heading || '').trim() ||
      String(formData.description || '').trim() ||
      String(formData.buttonText || '').trim()
  );

  return (
    <div className="admin-view admin-promo-banners">
      <div className="admin-view__header">
        <div>
          <h1 className="admin-view__title">PROMOTIONAL BANNERS</h1>
          <p className="admin-view__subtitle">
            Displayed directly after SHOP NEW ARRIVALS on the Homepage. Recommended: Desktop 1920 × 700 px · Mobile 1080 × 1200 px.
          </p>
        </div>
        <div className="admin-view__actions">
          <button
            type="button"
            className="admin-btn admin-btn--black"
            onClick={openAddModal}
          >
            + ADD PROMO BANNER
          </button>
          {onRefresh && (
            <button
              type="button"
              className="admin-btn admin-btn--outline admin-promo-banners__refresh-btn"
              onClick={onRefresh}
              disabled={loading}
              title="Refresh promotional banners"
              aria-label="Refresh promotional banners"
            >
              <svg
                className={loading ? 'admin-promo-spin' : ''}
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

      {/* Status Filter Bar */}
      <div className="admin-filters-bar admin-promo-banners__filters">
        <div className="admin-filter-pills">
          <button
            type="button"
            className={`admin-filter-pill ${statusFilter === 'ALL' ? 'admin-filter-pill--active' : ''}`}
            onClick={() => setStatusFilter('ALL')}
          >
            ALL ({banners.length})
          </button>
          <button
            type="button"
            className={`admin-filter-pill ${statusFilter === 'ACTIVE' ? 'admin-filter-pill--active' : ''}`}
            onClick={() => setStatusFilter('ACTIVE')}
          >
            ACTIVE ({activeCount})
          </button>
          <button
            type="button"
            className={`admin-filter-pill ${statusFilter === 'INACTIVE' ? 'admin-filter-pill--active' : ''}`}
            onClick={() => setStatusFilter('INACTIVE')}
          >
            INACTIVE ({Math.max(0, banners.length - activeCount)})
          </button>
        </div>
      </div>

      {/* Cards Grid */}
      <div className="admin-promo-cards-grid">
        {loading ? (
          <div className="admin-promo-banners__empty">
            <span>Loading promotional banners...</span>
          </div>
        ) : filteredEntries.length > 0 ? (
          filteredEntries.map(({ banner, rawIdx }, visibleIdx) => {
            const isActive = banner.isActive !== false;
            const resolvedDesk = banner.desktopImage || banner.mobileImage || '';
            const resolvedMob = banner.mobileImage || banner.desktopImage || '';
            const hasMobileFallback = !banner.mobileImage && Boolean(resolvedMob);
            const hasDesktopFallback = !banner.desktopImage && Boolean(resolvedDesk);

            return (
              <article
                key={banner.id || rawIdx}
                className={`admin-promo-card ${!isActive ? 'admin-promo-card--inactive' : ''}`}
              >
                <div className="admin-promo-card__media">
                  <div className="admin-promo-card__dual-previews">
                    <div className="admin-promo-card__slot admin-promo-card__slot--desktop">
                      {resolvedDesk ? (
                        <img
                          src={resolvedDesk}
                          alt={banner.heading || `Promo Banner ${visibleIdx + 1} Desktop`}
                          className="admin-promo-card__img"
                          style={{ objectPosition: banner.desktopPosition || 'center center' }}
                          loading="lazy"
                        />
                      ) : (
                        <div className="admin-promo-card__placeholder">NO IMAGE</div>
                      )}
                      <span className="admin-promo-card__device-pill">
                        DESKTOP 1920×700{hasDesktopFallback ? ' · FALLBACK' : ''}
                      </span>
                    </div>

                    <div className="admin-promo-card__slot admin-promo-card__slot--mobile">
                      {resolvedMob ? (
                        <img
                          src={resolvedMob}
                          alt={banner.heading || `Promo Banner ${visibleIdx + 1} Mobile`}
                          className="admin-promo-card__img"
                          style={{ objectPosition: banner.mobilePosition || 'center center' }}
                          loading="lazy"
                        />
                      ) : (
                        <div className="admin-promo-card__placeholder">NO IMAGE</div>
                      )}
                      <span className="admin-promo-card__device-pill">
                        MOBILE 1080×1200{hasMobileFallback ? ' · AUTO' : ''}
                      </span>
                    </div>
                  </div>

                  <div className="admin-promo-card__top-overlay">
                    <span className={`admin-promo-card__status ${isActive ? 'admin-promo-card__status--active' : ''}`}>
                      {isActive ? 'ACTIVE' : 'INACTIVE'}
                    </span>
                    <span className="admin-promo-card__order-pill">
                      ORDER {Number.isFinite(Number(banner.displayOrder)) ? banner.displayOrder : rawIdx}
                    </span>
                  </div>
                </div>

                <div className="admin-promo-card__body">
                  <h3 className="admin-promo-card__title">
                    {banner.heading || 'Untitled Campaign Banner'}
                  </h3>
                  {banner.description && (
                    <p className="admin-promo-card__desc">{banner.description}</p>
                  )}
                  <div className="admin-promo-card__meta">
                    {banner.buttonText && (
                      <span className="admin-promo-card__cta-chip">CTA: {banner.buttonText}</span>
                    )}
                    {banner.buttonLink && (
                      <code className="admin-promo-card__route">{banner.buttonLink}</code>
                    )}
                  </div>

                  <div className="admin-promo-card__actions">
                    <button
                      type="button"
                      className="admin-btn admin-btn--outline admin-btn--sm"
                      onClick={() => handleToggleActive(rawIdx)}
                      disabled={isSaving}
                    >
                      {isActive ? 'PAUSE' : 'ACTIVATE'}
                    </button>
                    <button
                      type="button"
                      className="admin-btn admin-btn--outline admin-btn--sm"
                      onClick={() => openEditModal(rawIdx)}
                    >
                      EDIT
                    </button>
                    <button
                      type="button"
                      className="admin-btn admin-btn--danger admin-btn--sm"
                      onClick={() => onRequestDelete(rawIdx, banner.heading || `Promo Banner #${visibleIdx + 1}`)}
                      disabled={isSaving}
                    >
                      DELETE
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        ) : (
          <div className="admin-promo-banners__empty">
            <p>No promotional banners configured yet.</p>
            <button type="button" className="admin-btn admin-btn--black" onClick={openAddModal}>
              + CREATE FIRST PROMO BANNER
            </button>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div className="admin-modal-overlay" onClick={closeModal}>
          <div
            className="admin-modal admin-promo-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={editingIndex >= 0 ? 'Edit Promotional Banner' : 'Add Promotional Banner'}
          >
            <div className="admin-modal__header">
              <h2 className="admin-modal__title">
                {editingIndex >= 0 ? 'EDIT PROMOTIONAL BANNER' : 'ADD PROMOTIONAL BANNER'}
              </h2>
              <button
                type="button"
                className="admin-modal__close"
                onClick={closeModal}
                aria-label="Close modal"
              >
                ×
              </button>
            </div>

            <form className="admin-modal__form admin-promo-modal__form" onSubmit={handleSubmit}>
              {formError && (
                <div className="admin-promo-modal__error" role="alert">
                  {formError}
                </div>
              )}

              {/* A. Desktop Image Upload */}
              <div className="admin-promo-modal__section">
                <AdminImageUploader
                  label="A. DESKTOP PROMOTIONAL IMAGE (1920 × 700 PX)"
                  value={formData.desktopImage}
                  onChange={(url) => handleImageFieldChange('desktopImage', url)}
                  onUploadComplete={(url) => {
                    if (url) modalSessionUploadsRef.current.add(url);
                    onTrackSessionUpload?.(url);
                  }}
                  onRemove={() => handleImageFieldChange('desktopImage', '')}
                  aspectRatio="1920/700"
                  allowReplace={true}
                  previewBadgeText="DESKTOP 1920×700"
                  placeholder="https://... or /images/..."
                  helpText="Recommended: 1920 × 700 px landscape campaign image for Desktop & Tablet (768px+)."
                />
                <div className="admin-form-group" style={{ marginTop: '10px' }}>
                  <label className="admin-form-label">DESKTOP IMAGE POSITION</label>
                  <select
                    className="admin-form-select"
                    value={formData.desktopPosition}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, desktopPosition: e.target.value }))
                    }
                  >
                    {POSITION_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* B. Mobile Image Upload */}
              <div className="admin-promo-modal__section">
                <AdminImageUploader
                  label="B. MOBILE PROMOTIONAL IMAGE (1080 × 1200 PX)"
                  value={formData.mobileImage}
                  onChange={(url) => handleImageFieldChange('mobileImage', url)}
                  onUploadComplete={(url) => {
                    if (url) modalSessionUploadsRef.current.add(url);
                    onTrackSessionUpload?.(url);
                  }}
                  onRemove={() => handleImageFieldChange('mobileImage', '')}
                  aspectRatio="1080/1200"
                  allowReplace={true}
                  previewBadgeText="MOBILE 1080×1200"
                  placeholder="https://... or /images/..."
                  helpText="Recommended: 1080 × 1200 px portrait campaign image for Mobile (<768px). Falls back to Desktop image if left empty."
                />
                <div className="admin-form-group" style={{ marginTop: '10px' }}>
                  <label className="admin-form-label">MOBILE IMAGE POSITION</label>
                  <select
                    className="admin-form-select"
                    value={formData.mobilePosition}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, mobilePosition: e.target.value }))
                    }
                  >
                    {POSITION_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* C. Dynamic Content & Controls */}
              <div className="admin-promo-modal__grid-2">
                <div className="admin-form-group">
                  <label className="admin-form-label">BANNER HEADING (OPTIONAL)</label>
                  <input
                    type="text"
                    className="admin-form-input"
                    maxLength={140}
                    value={formData.heading}
                    onChange={(e) => setFormData((prev) => ({ ...prev, heading: e.target.value }))}
                    placeholder="e.g. THE MONOCHROME CAPSULE"
                  />
                </div>
                <div className="admin-form-group">
                  <label className="admin-form-label">CTA BUTTON TEXT (OPTIONAL)</label>
                  <input
                    type="text"
                    className="admin-form-input"
                    maxLength={60}
                    value={formData.buttonText}
                    onChange={(e) => setFormData((prev) => ({ ...prev, buttonText: e.target.value }))}
                    placeholder="e.g. SHOP THE DROP"
                  />
                </div>
              </div>

              <div className="admin-form-group">
                <label className="admin-form-label">DESCRIPTION (OPTIONAL)</label>
                <textarea
                  className="admin-form-textarea"
                  rows={2}
                  maxLength={400}
                  value={formData.description}
                  onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
                  placeholder="Optional concise campaign subtitle..."
                />
              </div>

              <div className="admin-promo-modal__grid-2">
                <div className="admin-form-group">
                  <label className="admin-form-label">CTA DESTINATION QUICK PICK</label>
                  <select
                    className="admin-form-select"
                    value={
                      allQuickDestinations.some((d) => d.path === formData.buttonLink)
                        ? formData.buttonLink
                        : ''
                    }
                    onChange={(e) => {
                      if (e.target.value) {
                        setFormData((prev) => ({ ...prev, buttonLink: e.target.value }));
                      }
                    }}
                  >
                    <option value="">-- Select Storefront Destination --</option>
                    {allQuickDestinations.map((dest) => (
                      <option key={dest.path} value={dest.path}>
                        {dest.displayLabel}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="admin-form-group">
                  <label className="admin-form-label">CTA DESTINATION URL</label>
                  <input
                    type="text"
                    className="admin-form-input"
                    maxLength={500}
                    value={formData.buttonLink}
                    onChange={(e) => setFormData((prev) => ({ ...prev, buttonLink: e.target.value }))}
                    placeholder="/collections/all-drops or https://..."
                  />
                </div>
              </div>

              <div className="admin-promo-modal__grid-2">
                <div className="admin-form-group">
                  <label className="admin-form-label">DISPLAY ORDER</label>
                  <input
                    type="number"
                    className="admin-form-input"
                    value={formData.displayOrder}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, displayOrder: e.target.value }))
                    }
                  />
                </div>

                <div className="admin-form-group admin-promo-modal__active-wrap">
                  <label className="admin-checkbox-label">
                    <input
                      type="checkbox"
                      checked={Boolean(formData.isActive)}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, isActive: e.target.checked }))
                      }
                    />
                    <span>Active on Storefront</span>
                  </label>
                </div>
              </div>

              {/* D. Live Desktop & Mobile Layout Preview */}
              {(previewDesktopImg || previewMobileImg) && (
                <div className="admin-promo-preview-box">
                  <div className="admin-promo-preview-box__bar">
                    <span className="admin-promo-preview-box__title">LIVE LAYOUT PREVIEW</span>
                    <div className="admin-promo-preview-box__tabs">
                      <button
                        type="button"
                        className={`admin-promo-preview-tab ${previewDevice === 'desktop' ? 'admin-promo-preview-tab--active' : ''}`}
                        onClick={() => setPreviewDevice('desktop')}
                      >
                        Desktop (1920×700)
                      </button>
                      <button
                        type="button"
                        className={`admin-promo-preview-tab ${previewDevice === 'mobile' ? 'admin-promo-preview-tab--active' : ''}`}
                        onClick={() => setPreviewDevice('mobile')}
                      >
                        Mobile (1080×1200)
                      </button>
                    </div>
                  </div>

                  <div className={`admin-promo-preview-stage admin-promo-preview-stage--${previewDevice}`}>
                    <img
                      src={previewDevice === 'mobile' ? previewMobileImg : previewDesktopImg}
                      alt="Promotional banner preview"
                      className="admin-promo-preview-stage__img"
                      style={{
                        objectPosition:
                          previewDevice === 'mobile'
                            ? formData.mobilePosition
                            : formData.desktopPosition,
                      }}
                    />
                    {hasOverlayText && (
                      <>
                        <div className="admin-promo-preview-stage__scrim" />
                        <div className="admin-promo-preview-stage__overlay">
                          {formData.heading && (
                            <h4 className="admin-promo-preview-stage__heading">{formData.heading}</h4>
                          )}
                          {formData.description && (
                            <p className="admin-promo-preview-stage__desc">{formData.description}</p>
                          )}
                          {formData.buttonText && (
                            <span className="admin-promo-preview-stage__cta">{formData.buttonText}</span>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              <div className="admin-modal__footer">
                <button
                  type="button"
                  className="admin-btn admin-btn--outline"
                  onClick={closeModal}
                  disabled={isSaving}
                >
                  CANCEL
                </button>
                <button
                  type="submit"
                  className="admin-btn admin-btn--black"
                  disabled={isSaving}
                >
                  {isSaving ? 'SAVING...' : editingIndex >= 0 ? 'UPDATE BANNER' : 'SAVE BANNER'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
