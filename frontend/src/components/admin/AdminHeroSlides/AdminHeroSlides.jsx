'use client';

import React, { useState } from 'react';
import './AdminHeroSlides.css';

export default function AdminHeroSlides({
  heroSlides = [],
  loading = false,
  onRefresh,
  onAddSlide,
  onEditSlide,
  onDeleteSlide,
  onToggleSlide,
}) {
  const [filterSection, setFilterSection] = useState('ALL');

  const indexedSlides = (heroSlides || []).map((slide, rawIdx) => ({ slide, rawIdx }));

  const filteredSlides = indexedSlides.filter(({ slide }) => {
    if (filterSection === 'ALL') return true;
    return (slide.targetSection || 'VEYN-SELECTS') === filterSection;
  });

  const selectsCount = (heroSlides || []).filter(
    (s) => (s.targetSection || 'VEYN-SELECTS') === 'VEYN-SELECTS'
  ).length;
  const objectsCount = (heroSlides || []).filter(
    (s) => s.targetSection === 'VEYN-OBJECTS'
  ).length;

  return (
    <div className="admin-view admin-hero-slides">
      <div className="admin-view__header">
        <div>
          <h1 className="admin-view__title">HOMEPAGE HERO CAROUSEL</h1>
          <p className="admin-view__subtitle">
            Manage full-width Desktop (1920×800) &amp; Mobile (1080×1920) carousel banners for VEYN-SELECTS &amp; VEYN-OBJECTS.
          </p>
        </div>
        <div className="admin-view__actions">
          <button
            type="button"
            className="admin-btn admin-btn--black admin-hero-slides__add-btn"
            onClick={onAddSlide}
          >
            + ADD HERO SLIDE
          </button>
          {onRefresh && (
            <button
              type="button"
              className="admin-btn admin-btn--outline admin-hero-slides__refresh-btn"
              onClick={onRefresh}
              disabled={loading}
              title="Refresh hero slides from database"
              aria-label="Refresh hero slides"
            >
              <svg
                className={`admin-hero-slides__refresh-icon ${
                  loading ? 'admin-hero-slides__refresh-icon--spinning' : ''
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

      {/* Filter Tabs */}
      <div className="admin-filters-bar admin-hero-slides__filters">
        <div className="admin-filter-pills">
          <button
            type="button"
            className={`admin-filter-pill ${
              filterSection === 'ALL' ? 'admin-filter-pill--active' : ''
            }`}
            onClick={() => setFilterSection('ALL')}
          >
            ALL  ({heroSlides.length})
          </button>
          <button
            type="button"
            className={`admin-filter-pill ${
              filterSection === 'VEYN-SELECTS' ? 'admin-filter-pill--active' : ''
            }`}
            onClick={() => setFilterSection('VEYN-SELECTS')}
          >
            VEYN-SELECTS ({selectsCount})
          </button>
          <button
            type="button"
            className={`admin-filter-pill ${
              filterSection === 'VEYN-OBJECTS' ? 'admin-filter-pill--active' : ''
            }`}
            onClick={() => setFilterSection('VEYN-OBJECTS')}
          >
            VEYN-OBJECTS ({objectsCount})
          </button>
        </div>
      </div>

      {/* Hero Visual Cards Grid */}
      <div className="admin-hero-cards-grid">
        {loading ? (
          <div className="admin-hero-slides__empty" style={{ gridColumn: '1 / -1' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <span className="admin-loading-spinner" style={{ width: '16px', height: '16px', borderWidth: '2px' }} />
              <span>Loading hero slides from database...</span>
            </div>
          </div>
        ) : filteredSlides.length > 0 ? (
          filteredSlides.map(({ slide, rawIdx }, visibleIdx) => {
            const sectionLabel = slide.targetSection || 'VEYN-SELECTS';
            const isObjectsSection = sectionLabel === 'VEYN-OBJECTS';
            const isActiveSlide = slide.active !== false;
            const slideHref = slide.href || '/collections/all-drops';
            const resolvedDesktopImg = slide.desktopImage || slide.image || '';
            const resolvedMobileImg = slide.mobileImage || slide.desktopImage || slide.image || '';
            const isDesktopLegacy = !slide.desktopImage && Boolean(slide.image);
            const isMobileFallback = !slide.mobileImage && Boolean(resolvedMobileImg);

            return (
              <article
                key={slide.id || rawIdx}
                className={`admin-hero-card ${
                  !isActiveSlide ? 'admin-hero-card--inactive' : ''
                }`}
              >
                <div className="admin-hero-card__media">
                  <div className="admin-hero-card__dual-previews">
                    <div className="admin-hero-card__preview-slot admin-hero-card__preview-slot--desktop">
                      <img
                        src={resolvedDesktopImg || '/images/hero/heroimg01.jpg'}
                        alt={slide.title ? `${slide.title} (Desktop)` : `Hero Slide ${visibleIdx + 1} Desktop`}
                        className="admin-hero-card__img"
                        loading="lazy"
                        onError={(e) => {
                          e.target.onerror = null;
                          e.target.src = '/images/hero/heroimg01.jpg';
                        }}
                      />
                      <span className="admin-hero-card__device-pill">
                        DESKTOP{isDesktopLegacy ? ' · LEGACY' : ''}
                      </span>
                    </div>

                    <div className="admin-hero-card__preview-slot admin-hero-card__preview-slot--mobile">
                      <img
                        src={resolvedMobileImg || '/images/hero/heroimg01.jpg'}
                        alt={slide.title ? `${slide.title} (Mobile)` : `Hero Slide ${visibleIdx + 1} Mobile`}
                        className="admin-hero-card__img"
                        loading="lazy"
                        onError={(e) => {
                          e.target.onerror = null;
                          e.target.src = '/images/hero/heroimg01.jpg';
                        }}
                      />
                      <span className="admin-hero-card__device-pill">
                        MOBILE{isMobileFallback ? ' · AUTO' : ''}
                      </span>
                    </div>
                  </div>
                  <div className="admin-hero-card__scrim" aria-hidden="true" />
                  <div className="admin-hero-card__top-overlay">
                    <span
                      className={`admin-hero-card__section-badge ${
                        isObjectsSection
                          ? 'admin-hero-card__section-badge--objects'
                          : 'admin-hero-card__section-badge--selects'
                      }`}
                    >
                      {sectionLabel}
                    </span>
                    <span className="admin-hero-card__index-pill" aria-label={`Slide ${visibleIdx + 1}`}>
                      #{String(visibleIdx + 1).padStart(2, '0')}
                    </span>
                  </div>
                  {slide.tag && (
                    <span className="admin-hero-card__tag-badge">{slide.tag}</span>
                  )}
                </div>

                <div className="admin-hero-card__body">
                  {(slide.title || slide.subtitle) && (
                    <div className="admin-hero-card__heading-group">
                      {slide.title && (
                        <h3 className="admin-hero-card__title">{slide.title}</h3>
                      )}
                      {slide.subtitle && (
                        <p className="admin-hero-card__sub">{slide.subtitle}</p>
                      )}
                    </div>
                  )}

                  <div className="admin-hero-card__href-row" title={slideHref}>
                    <span className="admin-hero-card__href-icon" aria-hidden="true">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                      </svg>
                    </span>
                    <span className="admin-hero-card__href-text">{slideHref}</span>
                  </div>
                </div>

                <div className="admin-hero-card__footer">
                  <button
                    type="button"
                    onClick={() => onToggleSlide(rawIdx, 'active')}
                    className={`admin-hero-card__status-btn ${
                      isActiveSlide
                        ? 'admin-hero-card__status-btn--active'
                        : 'admin-hero-card__status-btn--inactive'
                    }`}
                    title={isActiveSlide ? 'Click to hide slide from storefront' : 'Click to publish slide on storefront'}
                  >
                    <span className="admin-hero-card__status-dot" aria-hidden="true" />
                    <span>{isActiveSlide ? 'ACTIVE' : 'INACTIVE'}</span>
                  </button>

                  <div className="admin-hero-card__actions">
                    <button
                      type="button"
                      className="admin-hero-card__action-btn"
                      title="Edit Slide"
                      aria-label={`Edit ${slide.title || `slide ${visibleIdx + 1}`}`}
                      onClick={() => onEditSlide(rawIdx)}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M12 20h9" />
                        <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      className="admin-hero-card__action-btn admin-hero-card__action-btn--danger"
                      title="Delete Slide"
                      aria-label={`Delete ${slide.title || `slide ${visibleIdx + 1}`}`}
                      onClick={() => onDeleteSlide(rawIdx)}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <polyline points="3 6 5 6 21 6" />
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                      </svg>
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        ) : (
          <div className="admin-hero-slides__empty">
            <p>No hero slides added yet.</p>
            <button
              type="button"
              className="admin-btn admin-btn--sm admin-btn--black"
              onClick={onAddSlide}
            >
              + Create First Slide
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
