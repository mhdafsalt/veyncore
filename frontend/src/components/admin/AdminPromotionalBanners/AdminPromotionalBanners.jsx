'use client';

import React, { useState, useMemo, useCallback, useRef } from 'react';
import PromoBannerModal from './PromoBannerModal';
import './AdminPromotionalBanners.css';

const CLOSED_MODAL_STATE = {
  isOpen: false,
  isEdit: false,
  initialData: null,
  targetId: '',
  targetIndex: -1,
  sessionKey: 0,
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
  const [modalState, setModalState] = useState(CLOSED_MODAL_STATE);
  const sessionSeqRef = useRef(0);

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

  const openAddModal = useCallback(() => {
    sessionSeqRef.current += 1;
    setModalState({
      isOpen: true,
      isEdit: false,
      initialData: null,
      targetId: '',
      targetIndex: -1,
      sessionKey: sessionSeqRef.current,
    });
  }, []);

  const openEditModal = useCallback((banner, rawIdx) => {
    if (!banner || typeof banner !== 'object') return;
    sessionSeqRef.current += 1;
    setModalState({
      isOpen: true,
      isEdit: true,
      initialData: { ...banner },
      targetId: String(banner.id || banner._id || '').trim(),
      targetIndex: rawIdx,
      sessionKey: sessionSeqRef.current,
    });
  }, []);

  const handleCloseModal = useCallback(() => {
    setModalState((prev) => ({
      ...CLOSED_MODAL_STATE,
      sessionKey: prev.sessionKey,
    }));
  }, []);

  const handleSubmitBanner = useCallback(
    async (nextItem) => {
      const currentList = [...(Array.isArray(banners) ? banners : [])];

      if (modalState.isEdit) {
        let matchedIdx = -1;
        if (modalState.targetId) {
          matchedIdx = currentList.findIndex(
            (item) => String(item?.id || item?._id || '').trim() === modalState.targetId
          );
        }
        if (matchedIdx < 0 && modalState.targetIndex >= 0 && modalState.targetIndex < currentList.length) {
          matchedIdx = modalState.targetIndex;
        }
        if (matchedIdx < 0) {
          return {
            ok: false,
            message: 'Unable to locate the selected banner for update. Please refresh and try again.',
          };
        }

        const existingRecord = currentList[matchedIdx] || {};
        currentList[matchedIdx] = {
          ...existingRecord,
          ...nextItem,
          id:
            String(
              nextItem.id || modalState.targetId || existingRecord.id || existingRecord._id || ''
            ).trim() || nextItem.id,
        };
      } else {
        currentList.push(nextItem);
      }

      const res = await onSaveBanners(currentList);
      if (res?.ok) {
        setModalState((prev) => ({
          ...CLOSED_MODAL_STATE,
          sessionKey: prev.sessionKey,
        }));
      }
      return res;
    },
    [banners, modalState.isEdit, modalState.targetId, modalState.targetIndex, onSaveBanners]
  );

  const handleToggleActive = async (banner, rawIdx) => {
    const currentList = [...(Array.isArray(banners) ? banners : [])];
    const targetId = String(banner?.id || banner?._id || '').trim();
    const matchedIdx =
      targetId
        ? currentList.findIndex((item) => String(item?.id || item?._id || '').trim() === targetId)
        : rawIdx;
    if (matchedIdx < 0 || !currentList[matchedIdx]) return;

    currentList[matchedIdx] = {
      ...currentList[matchedIdx],
      isActive: currentList[matchedIdx].isActive === false,
    };
    await onSaveBanners(currentList);
  };

  return (
    <div className="admin-view admin-promo-banners">
      <div className="admin-view__header">
        <div>
          <h1 className="admin-view__title">PROMOTIONAL BANNERS</h1>
          <p className="admin-view__subtitle">
            Displayed directly after SHOP NEW ARRIVALS on the Homepage in 3:4 portrait aspect ratio. Recommended: Desktop 1200 × 1600 px (3:4) · Mobile 900 × 1200 px (3:4).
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
                        DESKTOP 3:4 · 1200×1600{hasDesktopFallback ? ' · FALLBACK' : ''}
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
                        MOBILE 3:4 · 900×1200{hasMobileFallback ? ' · AUTO' : ''}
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
                      onClick={() => handleToggleActive(banner, rawIdx)}
                      disabled={isSaving}
                    >
                      {isActive ? 'PAUSE' : 'ACTIVATE'}
                    </button>
                    <button
                      type="button"
                      className="admin-btn admin-btn--outline admin-btn--sm"
                      onClick={() => openEditModal(banner, rawIdx)}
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

      {/* Reusable Add / Edit Modal */}
      <PromoBannerModal
        isOpen={modalState.isOpen}
        sessionKey={modalState.sessionKey}
        isEdit={modalState.isEdit}
        initialData={modalState.initialData}
        existingBanners={banners}
        subcategories={subcategories}
        products={products}
        isSaving={isSaving}
        onClose={handleCloseModal}
        onSubmitBanner={handleSubmitBanner}
        onTrackSessionUpload={onTrackSessionUpload}
        onRemoveSessionUpload={onRemoveSessionUpload}
      />
    </div>
  );
}
