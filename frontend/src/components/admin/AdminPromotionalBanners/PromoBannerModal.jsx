'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import AdminImageUploader from '../AdminImageUploader/AdminImageUploader';
import {
  buildDestinationCatalog,
  sanitizeBannerDestinationPath,
} from '@/lib/bannerDestinationUtils';

const POSITION_OPTIONS = [
  { value: 'center center', label: 'Center (Default)' },
  { value: 'center top', label: 'Top' },
  { value: 'center 25%', label: 'Upper Focus (25%)' },
  { value: 'center bottom', label: 'Bottom' },
  { value: 'left center', label: 'Left' },
  { value: 'right center', label: 'Right' },
];

export const createEmptyBannerForm = (existingBanners = []) => {
  const maxOrder = (Array.isArray(existingBanners) ? existingBanners : []).reduce((max, item) => {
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

const buildBannerFormFromInitial = (initialData, existingBanners = []) => {
  if (!initialData || typeof initialData !== 'object') {
    return createEmptyBannerForm(existingBanners);
  }
  const resolvedActive =
    initialData.isActive !== undefined
      ? Boolean(initialData.isActive)
      : initialData.active !== false;
  const resolvedOrder = Number.isFinite(Number(initialData.displayOrder))
    ? Number(initialData.displayOrder)
    : 0;

  return {
    id: String(initialData.id || initialData._id || '').trim(),
    desktopImage: String(initialData.desktopImage || '').trim(),
    mobileImage: String(initialData.mobileImage || '').trim(),
    heading: String(initialData.heading || ''),
    description: String(initialData.description || ''),
    buttonText: String(initialData.buttonText || ''),
    buttonLink: String(initialData.buttonLink || ''),
    desktopPosition: initialData.desktopPosition || 'center center',
    mobilePosition: initialData.mobilePosition || 'center center',
    isActive: resolvedActive,
    displayOrder: resolvedOrder,
  };
};

const normalizeSnapshot = (data) =>
  JSON.stringify({
    id: String(data?.id || ''),
    desktopImage: String(data?.desktopImage || '').trim(),
    mobileImage: String(data?.mobileImage || '').trim(),
    heading: String(data?.heading || '').trim(),
    description: String(data?.description || '').trim(),
    buttonText: String(data?.buttonText || '').trim(),
    buttonLink: String(data?.buttonLink || '').trim(),
    desktopPosition: String(data?.desktopPosition || 'center center'),
    mobilePosition: String(data?.mobilePosition || 'center center'),
    isActive: Boolean(data?.isActive !== false),
    displayOrder:
      String(data?.displayOrder ?? '').trim() !== '' && Number.isFinite(Number(data?.displayOrder))
        ? Number(data.displayOrder)
        : 0,
  });

export default function PromoBannerModal({
  isOpen,
  sessionKey = 0,
  isEdit = false,
  initialData = null,
  existingBanners = [],
  subcategories = [],
  products = [],
  isSaving = false,
  onClose,
  onSubmitBanner,
  onTrackSessionUpload,
  onRemoveSessionUpload,
}) {
  const [formData, setFormData] = useState(() =>
    isEdit && initialData
      ? buildBannerFormFromInitial(initialData, existingBanners)
      : createEmptyBannerForm(existingBanners)
  );
  const [formError, setFormError] = useState('');
  const [previewDevice, setPreviewDevice] = useState('desktop');
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  const modalRef = useRef(null);
  const bodyRef = useRef(null);
  const initialSnapshotRef = useRef('');
  const initializedSessionRef = useRef(-1);
  const sessionUploadsRef = useRef(new Set());
  const submittingRef = useRef(false);

  // Initialize cleanly ONLY when modal opens or sessionKey advances — background list refreshes never overwrite edits
  useEffect(() => {
    if (!isOpen) {
      initializedSessionRef.current = -1;
      submittingRef.current = false;
      setShowDiscardConfirm(false);
      setFormError('');
      return;
    }

    if (initializedSessionRef.current === sessionKey) {
      return;
    }
    initializedSessionRef.current = sessionKey;

    const nextInitial =
      isEdit && initialData
        ? buildBannerFormFromInitial(initialData, existingBanners)
        : createEmptyBannerForm(existingBanners);

    setFormData(nextInitial);
    initialSnapshotRef.current = normalizeSnapshot(nextInitial);
    sessionUploadsRef.current.clear();
    setFormError('');
    setShowDiscardConfirm(false);
    setPreviewDevice('desktop');
    submittingRef.current = false;

    if (bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
    const raf = window.requestAnimationFrame(() => {
      modalRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isOpen, sessionKey, isEdit, initialData, existingBanners]);

  // Reset duplicate submit guard when save cycle completes
  useEffect(() => {
    if (!isSaving) {
      submittingRef.current = false;
    }
  }, [isSaving]);

  const isDirty = useMemo(() => {
    if (!isOpen) return false;
    return normalizeSnapshot(formData) !== initialSnapshotRef.current;
  }, [isOpen, formData]);

  const performClose = useCallback(() => {
    if (isSaving || submittingRef.current) return;
    if (sessionUploadsRef.current.size > 0 && typeof onRemoveSessionUpload === 'function') {
      sessionUploadsRef.current.forEach((url) => onRemoveSessionUpload(url));
    }
    sessionUploadsRef.current.clear();
    setShowDiscardConfirm(false);
    setFormError('');
    onClose?.();
  }, [isSaving, onClose, onRemoveSessionUpload]);

  const handleRequestClose = useCallback(
    ({ fromBackdrop = false } = {}) => {
      if (isSaving || submittingRef.current) return;
      if (fromBackdrop && isDirty) {
        setShowDiscardConfirm(true);
        if (bodyRef.current) bodyRef.current.scrollTop = 0;
        return;
      }
      performClose();
    },
    [isDirty, isSaving, performClose]
  );

  // Lock background page scrolling while modal is open + handle Escape key cleanly
  useEffect(() => {
    if (!isOpen) return undefined;

    const prevOverflow = document.body.style.overflow;
    const prevOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (showDiscardConfirm) {
          setShowDiscardConfirm(false);
        } else {
          handleRequestClose({ fromBackdrop: isDirty });
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.overscrollBehavior = prevOverscroll;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isDirty, showDiscardConfirm, handleRequestClose]);

  const destinationCatalog = useMemo(
    () => buildDestinationCatalog({ subcategories, products }),
    [subcategories, products]
  );

  const allQuickDestinations = useMemo(
    () => [...destinationCatalog.selectsOptions, ...destinationCatalog.objectsOptions],
    [destinationCatalog]
  );

  const handleImageFieldChange = useCallback(
    (field, nextUrl) => {
      const cleaned = String(nextUrl || '').trim();
      setFormError('');
      setShowDiscardConfirm(false);
      setFormData((prev) => {
        const prevUrl = String(prev?.[field] || '').trim();
        if (
          prevUrl &&
          prevUrl !== cleaned &&
          sessionUploadsRef.current.has(prevUrl) &&
          typeof onRemoveSessionUpload === 'function'
        ) {
          sessionUploadsRef.current.delete(prevUrl);
          onRemoveSessionUpload(prevUrl);
        }
        return { ...prev, [field]: cleaned };
      });
    },
    [onRemoveSessionUpload]
  );

  const handleUploadComplete = useCallback(
    (url) => {
      const clean = String(url || '').trim();
      if (clean) {
        sessionUploadsRef.current.add(clean);
        onTrackSessionUpload?.(clean);
      }
    },
    [onTrackSessionUpload]
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSaving || submittingRef.current) return;

    const cleanDesktop = String(formData.desktopImage || '').trim();
    const cleanMobile = String(formData.mobileImage || '').trim();
    if (!cleanDesktop && !cleanMobile) {
      setFormError('Please upload or provide at least a Desktop Image or Mobile Image.');
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
      return;
    }

    const rawLink = String(formData.buttonLink || '').trim();
    if (rawLink) {
      const sanitizedLink = sanitizeBannerDestinationPath(rawLink);
      if (!sanitizedLink && !rawLink.startsWith('#')) {
        setFormError('Button Destination URL must start with "/", "#", "http://", or "https://".');
        if (bodyRef.current) bodyRef.current.scrollTop = 0;
        return;
      }
    }

    submittingRef.current = true;
    setFormError('');
    setShowDiscardConfirm(false);

    const rawOrderStr = String(formData.displayOrder ?? '').trim();
    const fallbackOrder =
      isEdit && initialData && Number.isFinite(Number(initialData.displayOrder))
        ? Number(initialData.displayOrder)
        : 0;
    const parsedOrder = rawOrderStr === '' ? fallbackOrder : Number(rawOrderStr);

    const preservedId = isEdit
      ? String(formData.id || initialData?.id || initialData?._id || '').trim()
      : '';

    const payloadItem = {
      ...(preservedId
        ? { id: preservedId }
        : { id: `promo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` }),
      desktopImage: cleanDesktop,
      mobileImage: cleanMobile,
      heading: String(formData.heading || '').trim(),
      description: String(formData.description || '').trim(),
      buttonText: String(formData.buttonText || '').trim(),
      buttonLink: rawLink,
      desktopPosition: formData.desktopPosition || 'center center',
      mobilePosition: formData.mobilePosition || 'center center',
      isActive: Boolean(formData.isActive),
      displayOrder: Number.isFinite(parsedOrder) ? parsedOrder : fallbackOrder,
    };

    try {
      const res = await onSubmitBanner(payloadItem);
      if (res?.ok) {
        sessionUploadsRef.current.clear();
      } else if (res?.message) {
        submittingRef.current = false;
        setFormError(res.message);
        if (bodyRef.current) bodyRef.current.scrollTop = 0;
      } else {
        submittingRef.current = false;
      }
    } catch (err) {
      submittingRef.current = false;
      setFormError(err?.message || 'Unable to save promotional banner. Please try again.');
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
    }
  };

  if (!isOpen) return null;

  const previewDesktopImg = formData.desktopImage || formData.mobileImage || '';
  const previewMobileImg = formData.mobileImage || formData.desktopImage || '';
  const hasOverlayText = Boolean(
    String(formData.heading || '').trim() ||
      String(formData.description || '').trim() ||
      String(formData.buttonText || '').trim()
  );

  return (
    <div
      className="admin-modal-backdrop"
      onClick={() => handleRequestClose({ fromBackdrop: true })}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className="admin-modal admin-modal--lg admin-promo-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="promo-banner-modal-title"
      >
        {/* Fixed Header */}
        <div className="admin-modal__header">
          <div className="admin-promo-modal__title-wrap">
            <h2 id="promo-banner-modal-title" className="admin-modal__title">
              {isEdit ? 'EDIT PROMOTIONAL BANNER' : 'ADD PROMOTIONAL BANNER'}
            </h2>
            <p className="admin-promo-modal__subtitle">
              Appears after SHOP NEW ARRIVALS on the homepage in 3:4 portrait aspect ratio (Desktop 1200×1600 · Mobile 900×1200).
            </p>
          </div>
          <button
            type="button"
            className="admin-modal__close"
            onClick={() => handleRequestClose({ fromBackdrop: false })}
            disabled={isSaving}
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>

        {/* Scrollable Body + Fixed Footer Form Shell */}
        <form className="admin-promo-modal__form-shell" onSubmit={handleSubmit} noValidate>
          <div ref={bodyRef} className="admin-promo-modal__body">
            {showDiscardConfirm && (
              <div className="admin-promo-discard-bar" role="alert">
                <span>You have unsaved changes. Discard them and close?</span>
                <div className="admin-promo-discard-bar__actions">
                  <button
                    type="button"
                    className="admin-btn admin-btn--outline admin-btn--xs"
                    onClick={() => setShowDiscardConfirm(false)}
                  >
                    Keep Editing
                  </button>
                  <button
                    type="button"
                    className="admin-btn admin-btn--danger admin-btn--xs"
                    onClick={performClose}
                  >
                    Discard Changes
                  </button>
                </div>
              </div>
            )}

            {formError && (
              <div className="admin-promo-modal__error" role="alert">
                <span>{formError}</span>
              </div>
            )}

            {/* A. GENERAL INFORMATION */}
            <fieldset className="admin-promo-section-card">
              <legend className="admin-promo-section-card__legend">A. GENERAL INFORMATION</legend>

              <div className="admin-promo-modal__grid-2">
                <div className="admin-form-group">
                  <label className="admin-form-label" htmlFor="promo-heading-input">
                    BANNER HEADING (OPTIONAL)
                  </label>
                  <input
                    id="promo-heading-input"
                    type="text"
                    className="admin-form-input"
                    maxLength={140}
                    value={formData.heading}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, heading: e.target.value }))
                    }
                    placeholder="e.g. THE MONOCHROME CAPSULE"
                  />
                </div>

                <div className="admin-form-group">
                  <label className="admin-form-label" htmlFor="promo-btn-text-input">
                    BUTTON TEXT (OPTIONAL)
                  </label>
                  <input
                    id="promo-btn-text-input"
                    type="text"
                    className="admin-form-input"
                    maxLength={60}
                    value={formData.buttonText}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, buttonText: e.target.value }))
                    }
                    placeholder="e.g. SHOP THE DROP"
                  />
                </div>
              </div>

              <div className="admin-form-group">
                <label className="admin-form-label" htmlFor="promo-description-input">
                  DESCRIPTION (OPTIONAL)
                </label>
                <textarea
                  id="promo-description-input"
                  className="admin-form-textarea admin-promo-modal__textarea"
                  rows={2}
                  maxLength={400}
                  value={formData.description}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, description: e.target.value }))
                  }
                  placeholder="Optional concise campaign subtitle..."
                />
              </div>

              <div className="admin-promo-modal__grid-2">
                <div className="admin-form-group">
                  <label className="admin-form-label" htmlFor="promo-dest-select">
                    QUICK DESTINATION PICKER
                  </label>
                  <select
                    id="promo-dest-select"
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
                  <label className="admin-form-label" htmlFor="promo-btn-link-input">
                    BUTTON DESTINATION URL
                  </label>
                  <input
                    id="promo-btn-link-input"
                    type="text"
                    className="admin-form-input"
                    maxLength={500}
                    value={formData.buttonLink}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, buttonLink: e.target.value }))
                    }
                    placeholder="/collections/all-drops or https://..."
                  />
                </div>
              </div>

              <div className="admin-promo-modal__grid-2 admin-promo-modal__status-row">
                <div className="admin-form-group">
                  <label className="admin-form-label" htmlFor="promo-display-order-input">
                    DISPLAY ORDER
                  </label>
                  <input
                    id="promo-display-order-input"
                    type="number"
                    className="admin-form-input"
                    value={formData.displayOrder}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, displayOrder: e.target.value }))
                    }
                  />
                </div>

                <div className="admin-form-group admin-promo-modal__toggle-group">
                  <span className="admin-form-label">VISIBILITY STATUS</span>
                  <label className="admin-toggle-label">
                    <input
                      type="checkbox"
                      style={{ position: 'absolute', opacity: 0, width: 0, height: 0 }}
                      checked={Boolean(formData.isActive)}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, isActive: e.target.checked }))
                      }
                    />
                    <span className="admin-toggle-switch__thumb" aria-hidden="true" />
                    <span>{formData.isActive ? 'Active on Homepage' : 'Inactive (Hidden)'}</span>
                  </label>
                </div>
              </div>
            </fieldset>

            {/* B. DESKTOP IMAGE */}
            <fieldset className="admin-promo-section-card">
              <legend className="admin-promo-section-card__legend">
                B. DESKTOP IMAGE · 3:4 PORTRAIT (1200 × 1600 PX)
              </legend>

              <AdminImageUploader
                label="DESKTOP CAMPAIGN ARTWORK (3:4)"
                value={formData.desktopImage}
                onChange={(url) => handleImageFieldChange('desktopImage', url)}
                onUploadComplete={handleUploadComplete}
                onRemove={() => handleImageFieldChange('desktopImage', '')}
                aspectRatio="3/4"
                allowReplace={true}
                previewBadgeText="DESKTOP 3:4 · 1200×1600"
                placeholder="https://... or /images/..."
                helpText="Required 3:4 portrait aspect ratio (e.g. 1200 × 1600 px). Shown on Desktop & Tablet (768px+)."
              />

              <div className="admin-form-group admin-promo-modal__position-group">
                <label className="admin-form-label" htmlFor="promo-desktop-pos-select">
                  DESKTOP IMAGE FOCUS POSITION
                </label>
                <select
                  id="promo-desktop-pos-select"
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
            </fieldset>

            {/* C. MOBILE IMAGE */}
            <fieldset className="admin-promo-section-card">
              <legend className="admin-promo-section-card__legend">
                C. MOBILE IMAGE · 3:4 PORTRAIT (900 × 1200 PX)
              </legend>

              <AdminImageUploader
                label="MOBILE CAMPAIGN ARTWORK (3:4)"
                value={formData.mobileImage}
                onChange={(url) => handleImageFieldChange('mobileImage', url)}
                onUploadComplete={handleUploadComplete}
                onRemove={() => handleImageFieldChange('mobileImage', '')}
                aspectRatio="3/4"
                allowReplace={true}
                previewBadgeText="MOBILE 3:4 · 900×1200"
                placeholder="https://... or /images/..."
                helpText="Required 3:4 portrait aspect ratio (e.g. 900 × 1200 px). Shown on Mobile (<768px); falls back to Desktop image if omitted."
              />

              <div className="admin-form-group admin-promo-modal__position-group">
                <label className="admin-form-label" htmlFor="promo-mobile-pos-select">
                  MOBILE IMAGE FOCUS POSITION
                </label>
                <select
                  id="promo-mobile-pos-select"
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
            </fieldset>

            {/* LIVE LAYOUT PREVIEW */}
            {(previewDesktopImg || previewMobileImg) && (
              <div className="admin-promo-preview-box">
                <div className="admin-promo-preview-box__bar">
                  <span className="admin-promo-preview-box__title">LIVE STOREFRONT PREVIEW</span>
                  <div className="admin-promo-preview-box__tabs">
                    <button
                      type="button"
                      className={`admin-promo-preview-tab ${
                        previewDevice === 'desktop' ? 'admin-promo-preview-tab--active' : ''
                      }`}
                      onClick={() => setPreviewDevice('desktop')}
                    >
                      Desktop 3:4 (1200×1600)
                    </button>
                    <button
                      type="button"
                      className={`admin-promo-preview-tab ${
                        previewDevice === 'mobile' ? 'admin-promo-preview-tab--active' : ''
                      }`}
                      onClick={() => setPreviewDevice('mobile')}
                    >
                      Mobile 3:4 (900×1200)
                    </button>
                  </div>
                </div>

                <div
                  className={`admin-promo-preview-stage admin-promo-preview-stage--${previewDevice}`}
                >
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
                          <h4 className="admin-promo-preview-stage__heading">
                            {formData.heading}
                          </h4>
                        )}
                        {formData.description && (
                          <p className="admin-promo-preview-stage__desc">
                            {formData.description}
                          </p>
                        )}
                        {formData.buttonText && (
                          <span className="admin-promo-preview-stage__cta">
                            {formData.buttonText}
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Sticky Fixed Footer */}
          <div className="admin-modal__footer">
            <button
              type="button"
              className="admin-btn admin-btn--outline"
              onClick={() => handleRequestClose({ fromBackdrop: false })}
              disabled={isSaving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="admin-btn admin-btn--black"
              disabled={isSaving}
            >
              {isSaving ? 'Saving...' : isEdit ? 'Update Banner' : 'Save Banner'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
