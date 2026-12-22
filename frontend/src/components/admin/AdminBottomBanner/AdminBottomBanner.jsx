'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { uploadMediaFilesBatch } from '@/lib/mediaUploadUtils';
import { getBannerFallbackImage, optimizeImageUrl, sanitizeBannerImageUrl } from '@/lib/imageUtils';
import {
  buildDestinationCatalog,
  formatDestinationSummary,
  isValidInternalDestinationPath,
  normalizeDestinationType,
  resolveDestinationSelectValue,
  sanitizeBannerDestinationPath,
} from '@/lib/bannerDestinationUtils';
import './AdminBottomBanner.css';

const MIN_GALLERY_IMAGES = 4;
const MAX_GALLERY_IMAGES = 5;

const createGalleryItem = (
  image,
  order = 0,
  { destinationType = 'none', destinationPath = '', destinationLabel = '' } = {}
) => {
  const normalizedType = normalizeDestinationType(destinationType);
  const cleanPath = sanitizeBannerDestinationPath(destinationPath);
  const hasDest = normalizedType !== 'none' && (cleanPath || normalizedType === 'custom');
  return {
    id: `bgi-${Date.now()}-${order}-${Math.random().toString(36).slice(2, 7)}`,
    image,
    order,
    destinationType: hasDest ? normalizedType : 'none',
    destinationPath: hasDest ? (cleanPath || String(destinationPath || '').trim()) : '',
    destinationLabel: hasDest ? String(destinationLabel || '').trim() : '',
  };
};

const isValidImageUrlInput = (rawUrl) => {
  const val = String(rawUrl || '').trim();
  if (!val) return false;
  return /^(\/(?!\/)|https?:\/\/|data:image\/)/i.test(val);
};

const DEFAULT_BANNER_HEADING = 'THE VEYN EDIT.';

function buildInitialSectionForm(data, isObjects) {
  const fallbackAlt = isObjects ? 'VEYN-OBJECTS Artifacts Campaign' : 'VEYNCORE Denim Campaign';

  if (!data || typeof data !== 'object') {
    return {
      galleryImages: [],
      isLegacyImported: false,
      altText: fallbackAlt,
      buttonLink: '',
      headingEnabled: true,
      headingText: DEFAULT_BANNER_HEADING,
      active: true,
    };
  }

  let items = [];
  let isLegacyImported = false;

  if (Array.isArray(data.galleryImages) && data.galleryImages.length > 0) {
    const seen = new Set();
    const sorted = [...data.galleryImages]
      .map((entry, idx) => ({
        raw: entry,
        url: sanitizeBannerImageUrl(typeof entry === 'string' ? entry : entry?.image),
        order:
          typeof entry === 'object' && entry !== null && Number.isFinite(Number(entry.order))
            ? Number(entry.order)
            : idx,
        idx,
      }))
      .filter((entry) => entry.url)
      .sort((a, b) => (a.order !== b.order ? a.order - b.order : a.idx - b.idx));

    for (const entry of sorted) {
      if (seen.has(entry.url) || items.length >= MAX_GALLERY_IMAGES) continue;
      seen.add(entry.url);
      const rawObj = typeof entry.raw === 'object' && entry.raw !== null ? entry.raw : {};
      items.push(
        createGalleryItem(entry.url, items.length, {
          destinationType: rawObj.destinationType,
          destinationPath: rawObj.destinationPath,
          destinationLabel: rawObj.destinationLabel,
        })
      );
    }
  } else {
    // Backward-compatible prefill from legacy single desktop/mobile fields without modifying DB until admin saves
    const legacySeen = new Set();
    const desk = sanitizeBannerImageUrl(data.imageDesktop);
    const mob = sanitizeBannerImageUrl(data.imageMobile);
    [desk, mob].forEach((url) => {
      if (url && !legacySeen.has(url) && items.length < MAX_GALLERY_IMAGES) {
        legacySeen.add(url);
        items.push(createGalleryItem(url, items.length));
      }
    });
    isLegacyImported = items.length > 0;
  }

  const hasHeadingText = data.headingText !== undefined && data.headingText !== null;

  return {
    galleryImages: items,
    isLegacyImported,
    altText: data.altText || fallbackAlt,
    buttonLink: data.buttonLink || '',
    headingEnabled: data.headingEnabled !== undefined ? Boolean(data.headingEnabled) : true,
    headingText: hasHeadingText ? String(data.headingText) : DEFAULT_BANNER_HEADING,
    active: data.active !== false,
  };
}

export default function AdminBottomBanner({
  initialSection = 'VEYN-SELECTS',
  bannerData,
  bannerDataObjects,
  subcategories = [],
  products = [],
  onSaveBanner,
  isSaving = false,
}) {
  const [activeSection, setActiveSection] = useState(initialSection);

  useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection);
    }
  }, [initialSection]);

  const [selectsForm, setSelectsForm] = useState(() => buildInitialSectionForm(bannerData, false));
  const [objectsForm, setObjectsForm] = useState(() => buildInitialSectionForm(bannerDataObjects, true));

  const [isDraggingDropzone, setIsDraggingDropzone] = useState(false);
  const [draggedIdx, setDraggedIdx] = useState(null);
  const [dragOverIdx, setDragOverIdx] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStatusText, setUploadStatusText] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [replacingIndex, setReplacingIndex] = useState(null);
  const [feedbackError, setFeedbackError] = useState('');
  const [feedbackSuccess, setFeedbackSuccess] = useState('');

  const multiFileInputRef = useRef(null);
  const replaceFileInputRef = useRef(null);

  const selectsSyncKey = useMemo(() => JSON.stringify(bannerData || null), [bannerData]);
  const objectsSyncKey = useMemo(() => JSON.stringify(bannerDataObjects || null), [bannerDataObjects]);
  const prevSelectsSyncKeyRef = useRef(selectsSyncKey);
  const prevObjectsSyncKeyRef = useRef(objectsSyncKey);

  useEffect(() => {
    if (prevSelectsSyncKeyRef.current !== selectsSyncKey) {
      prevSelectsSyncKeyRef.current = selectsSyncKey;
      setSelectsForm(buildInitialSectionForm(bannerData, false));
    }
  }, [selectsSyncKey, bannerData]);

  useEffect(() => {
    if (prevObjectsSyncKeyRef.current !== objectsSyncKey) {
      prevObjectsSyncKeyRef.current = objectsSyncKey;
      setObjectsForm(buildInitialSectionForm(bannerDataObjects, true));
    }
  }, [objectsSyncKey, bannerDataObjects]);

  useEffect(() => {
    setFeedbackError('');
    setFeedbackSuccess('');
    setUrlInput('');
  }, [activeSection]);

  const destinationCatalog = useMemo(
    () => buildDestinationCatalog({ subcategories, products }),
    [subcategories, products]
  );

  const isObjects = activeSection === 'VEYN-OBJECTS';
  const currentForm = isObjects ? objectsForm : selectsForm;
  const setCurrentForm = isObjects ? setObjectsForm : setSelectsForm;
  const galleryImages = currentForm.galleryImages || [];
  const imageCount = galleryImages.length;
  const remainingSlots = Math.max(0, MAX_GALLERY_IMAGES - imageCount);
  const hasValidCount = imageCount >= MIN_GALLERY_IMAGES && imageCount <= MAX_GALLERY_IMAGES;

  const updateGalleryList = useCallback(
    (updater) => {
      setCurrentForm((prev) => {
        const nextRaw = typeof updater === 'function' ? updater(prev.galleryImages || []) : updater;
        const normalized = nextRaw.slice(0, MAX_GALLERY_IMAGES).map((item, idx) => ({
          ...item,
          order: idx,
        }));
        return {
          ...prev,
          galleryImages: normalized,
          isLegacyImported: false,
        };
      });
    },
    [setCurrentForm]
  );

  const handleUploadSelectedFiles = async (fileList, replaceSlotIndex = null) => {
    const rawFiles = Array.from(fileList || []);
    if (rawFiles.length === 0) return;

    setFeedbackError('');
    setFeedbackSuccess('');

    if (replaceSlotIndex === null && remainingSlots <= 0) {
      setFeedbackError(`Maximum ${MAX_GALLERY_IMAGES} images allowed. Remove or replace an existing image first.`);
      return;
    }

    const filesToUpload =
      replaceSlotIndex !== null ? [rawFiles[0]] : rawFiles.slice(0, remainingSlots);
    const truncatedCount = replaceSlotIndex === null ? rawFiles.length - filesToUpload.length : 0;

    setIsUploading(true);
    setUploadProgress(5);
    setUploadStatusText(`Validating ${filesToUpload.length} image(s)...`);

    try {
      const { uploadedEntries, errors } = await uploadMediaFilesBatch({
        files: filesToUpload,
        allowImages: true,
        allowGif: true,
        allowVideo: false,
        limitProfile: 'live',
        sectionCategory: activeSection,
        onProgress: (pct) => setUploadProgress(pct),
        onStatusLabel: (label) => setUploadStatusText(label),
      });

      const uploadedUrls = uploadedEntries
        .map((entry) => String(entry?.asset?.url || '').trim())
        .filter(Boolean);

      const errorMessages = [...errors];
      if (truncatedCount > 0) {
        errorMessages.unshift(
          `${truncatedCount} extra image(s) skipped: maximum ${MAX_GALLERY_IMAGES} gallery images allowed.`
        );
      }

      if (uploadedUrls.length > 0) {
        let skippedDuplicates = 0;

        if (replaceSlotIndex !== null) {
          const newUrl = uploadedUrls[0];
          const isDuplicateElsewhere = galleryImages.some(
            (item, idx) => idx !== replaceSlotIndex && item.image === newUrl
          );
          if (isDuplicateElsewhere) {
            errorMessages.push('Cannot replace with a duplicate image already present in the gallery.');
          } else {
            updateGalleryList((prev) =>
              prev.map((item, idx) =>
                idx === replaceSlotIndex
                  ? {
                      ...item,
                      image: newUrl,
                      order: idx,
                    }
                  : item
              )
            );
            setFeedbackSuccess(`Replaced gallery image #${replaceSlotIndex + 1}. Click Save to publish.`);
          }
        } else {
          updateGalleryList((prev) => {
            const existingSet = new Set(prev.map((item) => item.image));
            const next = [...prev];
            for (const url of uploadedUrls) {
              if (next.length >= MAX_GALLERY_IMAGES) break;
              if (existingSet.has(url)) {
                skippedDuplicates += 1;
                continue;
              }
              existingSet.add(url);
              next.push(createGalleryItem(url, next.length));
            }
            return next;
          });

          if (skippedDuplicates > 0) {
            errorMessages.push(`${skippedDuplicates} duplicate image URL(s) skipped.`);
          } else {
            setFeedbackSuccess(
              `Uploaded ${uploadedUrls.length} image(s). Remember to save your gallery configuration.`
            );
          }
        }
      }

      if (errorMessages.length > 0) {
        setFeedbackError(errorMessages.join(' | '));
      }
    } catch (err) {
      setFeedbackError(err?.message || 'Failed to upload gallery image(s).');
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
      setUploadStatusText('');
      setReplacingIndex(null);
      if (multiFileInputRef.current) multiFileInputRef.current.value = '';
      if (replaceFileInputRef.current) replaceFileInputRef.current.value = '';
    }
  };

  const handleAddImageUrl = () => {
    const cleanUrl = String(urlInput || '').trim();
    setFeedbackError('');
    setFeedbackSuccess('');

    if (imageCount >= MAX_GALLERY_IMAGES) {
      setFeedbackError(`Maximum ${MAX_GALLERY_IMAGES} images allowed. Remove or replace an image first.`);
      return;
    }
    if (!isValidImageUrlInput(cleanUrl)) {
      setFeedbackError('Enter a valid image URL starting with https://, http://, or /.');
      return;
    }
    if (galleryImages.some((item) => item.image === cleanUrl)) {
      setFeedbackError('This image URL is already in the gallery.');
      return;
    }

    updateGalleryList((prev) => [...prev, createGalleryItem(cleanUrl, prev.length)]);
    setUrlInput('');
    setFeedbackSuccess('Image URL added to gallery. Click Save to publish.');
  };

  const handleRemoveImage = (targetIdx) => {
    setFeedbackError('');
    setFeedbackSuccess('');
    updateGalleryList((prev) => prev.filter((_, idx) => idx !== targetIdx));
  };

  const handleMoveImage = (fromIdx, toIdx) => {
    if (toIdx < 0 || toIdx >= galleryImages.length || fromIdx === toIdx) return;
    setFeedbackError('');
    updateGalleryList((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const handleTriggerReplace = (idx) => {
    if (isUploading) return;
    setReplacingIndex(idx);
    replaceFileInputRef.current?.click();
  };

  const handleCardDrop = (targetIdx) => {
    if (draggedIdx !== null && draggedIdx !== targetIdx) {
      handleMoveImage(draggedIdx, targetIdx);
    }
    setDraggedIdx(null);
    setDragOverIdx(null);
  };

  const handleDestinationDropdownChange = (targetIdx, selectedValue) => {
    setFeedbackError('');
    setFeedbackSuccess('');

    updateGalleryList((prev) =>
      prev.map((item, idx) => {
        if (idx !== targetIdx) return item;

        if (!selectedValue || selectedValue === 'none') {
          return {
            ...item,
            destinationType: 'none',
            destinationPath: '',
            destinationLabel: '',
          };
        }

        if (selectedValue === 'custom') {
          const existingCustom =
            item.destinationType === 'custom' ? item.destinationPath : '';
          return {
            ...item,
            destinationType: 'custom',
            destinationPath: existingCustom,
            destinationLabel: existingCustom ? `Custom → ${existingCustom}` : '',
          };
        }

        const sepIdx = selectedValue.indexOf('::');
        const typePart = sepIdx !== -1 ? selectedValue.slice(0, sepIdx) : 'selects';
        const pathPart = sepIdx !== -1 ? selectedValue.slice(sepIdx + 2) : selectedValue;
        const matched = destinationCatalog.byPath.get(pathPart);

        return {
          ...item,
          destinationType: normalizeDestinationType(typePart),
          destinationPath: pathPart,
          destinationLabel: matched?.displayLabel || pathPart,
        };
      })
    );
  };

  const handleCustomDestinationChange = (targetIdx, rawCustomPath) => {
    setFeedbackError('');
    setFeedbackSuccess('');
    const nextPath = String(rawCustomPath || '');
    updateGalleryList((prev) =>
      prev.map((item, idx) =>
        idx === targetIdx
          ? {
              ...item,
              destinationType: 'custom',
              destinationPath: nextPath,
              destinationLabel: nextPath.trim() ? `Custom → ${nextPath.trim()}` : '',
            }
          : item
      )
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFeedbackError('');
    setFeedbackSuccess('');

    if (isUploading) {
      setFeedbackError('Please wait for image uploads to finish before saving.');
      return;
    }
    if (imageCount < MIN_GALLERY_IMAGES) {
      setFeedbackError(
        `Minimum ${MIN_GALLERY_IMAGES} gallery images are required before saving (currently ${imageCount}). Add ${MIN_GALLERY_IMAGES - imageCount} more image(s).`
      );
      return;
    }
    if (imageCount > MAX_GALLERY_IMAGES) {
      setFeedbackError(`Maximum ${MAX_GALLERY_IMAGES} gallery images allowed.`);
      return;
    }

    for (let idx = 0; idx < galleryImages.length; idx += 1) {
      const slot = galleryImages[idx];
      if (slot.destinationType !== 'none' && !isValidInternalDestinationPath(slot.destinationPath)) {
        setFeedbackError(
          `Image #${idx + 1}: Please enter a valid internal destination route starting with "/" (for example /collections/all-drops or /products/item-handle), or select "No Link (Default)".`
        );
        return;
      }
    }

    const trimmedHeadingText = String(currentForm.headingText ?? '').trim();
    if (trimmedHeadingText.length > 120) {
      setFeedbackError('Banner heading text must be 120 characters or fewer.');
      return;
    }

    const payload = {
      galleryImages: galleryImages.map((item, idx) => {
        const destType = normalizeDestinationType(item.destinationType);
        const destPath =
          destType === 'none' ? '' : sanitizeBannerDestinationPath(item.destinationPath);
        const isAssigned = destType !== 'none' && Boolean(destPath);
        return {
          image: item.image,
          order: idx,
          destinationType: isAssigned ? destType : 'none',
          destinationPath: isAssigned ? destPath : '',
          destinationLabel: isAssigned
            ? String(item.destinationLabel || '').trim()
            : '',
        };
      }),
      altText: currentForm.altText,
      buttonLink: currentForm.buttonLink || '',
      headingEnabled: currentForm.headingEnabled !== false,
      headingText: trimmedHeadingText,
      active: currentForm.active,
    };

    if (onSaveBanner) {
      const result = await onSaveBanner(payload, activeSection);
      if (result && result.ok === false) {
        setFeedbackError(result.message || 'Could not save banner gallery.');
      } else if (result && result.ok) {
        setFeedbackSuccess(
          `Saved ${payload.galleryImages.length} gallery images live for ${isObjects ? 'VEYN-OBJECTS' : 'VEYN-SELECTS'}.`
        );
      }
    }
  };

  const fallbackImg = getBannerFallbackImage(isObjects);

  return (
    <div className="admin-view">
      <div className="admin-view__header">
        <div>
          <h1 className="admin-view__title">
            {isObjects ? 'VEYN-OBJECTS IMAGE BANNER GALLERY' : 'VEYN-SELECTS IMAGE BANNER GALLERY'}
          </h1>
          <p className="admin-view__subtitle">
            Upload 4 to 5 editorial campaign images once. The exact same ordered gallery powers both the desktop multi-column strip and mobile horizontal swipe viewer.
          </p>
        </div>
      </div>

      {/* Category Tabs Switcher */}
      <div className="admin-filters-bar" style={{ marginBottom: '20px' }}>
        <div className="admin-filter-pills">
          <button
            type="button"
            className={`admin-filter-pill ${!isObjects ? 'admin-filter-pill--active' : ''}`}
            onClick={() => setActiveSection('VEYN-SELECTS')}
          >
            VEYN-SELECTS (DENIMS)
          </button>
          <button
            type="button"
            className={`admin-filter-pill ${isObjects ? 'admin-filter-pill--active' : ''}`}
            onClick={() => setActiveSection('VEYN-OBJECTS')}
          >
            VEYN-OBJECTS (ARTIFACTS)
          </button>
        </div>
      </div>

      <div className="admin-card">
        <form onSubmit={handleSubmit} className="admin-banner-editor">
          <div className="admin-banner-editor__top">
            <h3 className="admin-banner-editor__heading">
              {isObjects ? 'VEYN-OBJECTS Campaign Gallery' : 'VEYN-SELECTS Campaign Gallery'}
            </h3>
            <span className="admin-banner-editor__target">
              Target: {isObjects ? 'veyncore.in/veyn-objects' : 'veyncore.in/'}
            </span>
          </div>

          <div className="admin-form-group">
            <label className="admin-toggle-label">
              <input
                type="checkbox"
                checked={currentForm.active}
                onChange={(e) =>
                  setCurrentForm((prev) => ({ ...prev, active: e.target.checked }))
                }
                style={{ display: 'none' }}
              />
              <span className="admin-toggle-switch__thumb" />
              <span>
                Display Multi-Image Gallery Banner on {isObjects ? 'VEYN-OBJECTS' : 'VEYN-SELECTS'} Homepage
              </span>
            </label>
          </div>

          {/* Section Heading Management */}
          <div className="admin-banner-heading-box">
            <div className="admin-banner-heading-box__top">
              <div>
                <h4 className="admin-banner-gallery__title">
                  BANNER SECTION HEADING ({isObjects ? 'VEYN-OBJECTS' : 'VEYN-SELECTS'})
                </h4>
                <p className="admin-banner-gallery__hint">
                  Control whether a heading appears above this Image Banner gallery and customize its text.
                </p>
              </div>
              <label className="admin-toggle-label admin-banner-heading-box__toggle">
                <input
                  type="checkbox"
                  checked={currentForm.headingEnabled !== false}
                  onChange={(e) =>
                    setCurrentForm((prev) => ({ ...prev, headingEnabled: e.target.checked }))
                  }
                  style={{ display: 'none' }}
                  aria-label={`Show heading for ${isObjects ? 'VEYN-OBJECTS' : 'VEYN-SELECTS'} Image Banner`}
                />
                <span className="admin-toggle-switch__thumb" />
                <span>
                  Show Heading: {currentForm.headingEnabled !== false ? 'ON' : 'OFF'}
                </span>
              </label>
            </div>

            <div className="admin-form-group" style={{ marginBottom: 0 }}>
              <label className="admin-form-label" htmlFor={`banner-heading-input-${activeSection}`}>
                HEADING TEXT
              </label>
              <input
                id={`banner-heading-input-${activeSection}`}
                type="text"
                className="admin-form-input"
                value={currentForm.headingText ?? ''}
                maxLength={120}
                onChange={(e) =>
                  setCurrentForm((prev) => ({ ...prev, headingText: e.target.value }))
                }
                placeholder={isObjects ? 'THE OBJECT EDIT.' : 'THE VEYN EDIT.'}
              />
              <p className="admin-banner-gallery__hint" style={{ marginTop: '6px' }}>
                {currentForm.headingEnabled === false
                  ? 'Heading is OFF — storefront hides the heading without extra whitespace while keeping all banner images visible.'
                  : !String(currentForm.headingText ?? '').trim()
                  ? 'Heading text is blank — no empty heading or blank space will render on the storefront.'
                  : `Storefront preview text: "${String(currentForm.headingText).trim()}"`}
              </p>
            </div>
          </div>

          {/* Shared Multi-Image Gallery Manager */}
          <div className="admin-banner-gallery-section">
            <div className="admin-banner-gallery__header">
              <div>
                <h4 className="admin-banner-gallery__title">
                  SHARED GALLERY IMAGES (DESKTOP &amp; MOBILE)
                </h4>
                <p className="admin-banner-gallery__hint">
                  Minimum {MIN_GALLERY_IMAGES} images required, maximum {MAX_GALLERY_IMAGES} images allowed. Drag cards or use arrows to reorder.
                </p>
              </div>
              <span
                className={`admin-banner-gallery__count ${
                  hasValidCount ? 'admin-banner-gallery__count--valid' : 'admin-banner-gallery__count--invalid'
                }`}
              >
                {imageCount} / {MAX_GALLERY_IMAGES} Images
                {hasValidCount ? ' · Valid' : ` · Need ${MIN_GALLERY_IMAGES - imageCount} more`}
              </span>
            </div>

            {currentForm.isLegacyImported && (
              <div className="admin-banner-gallery__notice" role="status">
                Imported your existing banner image(s). Add at least {Math.max(0, MIN_GALLERY_IMAGES - imageCount)} more image(s) to save the new 4–5 image gallery.
              </div>
            )}

            {/* Upload Dropzone + Multi-Select */}
            <div
              className={`admin-banner-dropzone ${
                isDraggingDropzone ? 'admin-banner-dropzone--dragging' : ''
              } ${remainingSlots === 0 ? 'admin-banner-dropzone--disabled' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (remainingSlots > 0 && !isUploading) setIsDraggingDropzone(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDraggingDropzone(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDraggingDropzone(false);
                if (remainingSlots > 0 && !isUploading && e.dataTransfer?.files?.length) {
                  handleUploadSelectedFiles(e.dataTransfer.files);
                }
              }}
            >
              <input
                ref={multiFileInputRef}
                type="file"
                accept="image/jpeg,image/jpg,image/png,image/webp,image/heic,image/heif,image/gif"
                multiple
                disabled={isUploading || remainingSlots === 0}
                onChange={(e) => handleUploadSelectedFiles(e.target.files)}
                style={{ display: 'none' }}
              />
              <input
                ref={replaceFileInputRef}
                type="file"
                accept="image/jpeg,image/jpg,image/png,image/webp,image/heic,image/heif,image/gif"
                disabled={isUploading}
                onChange={(e) => handleUploadSelectedFiles(e.target.files, replacingIndex)}
                style={{ display: 'none' }}
              />

              <div className="admin-banner-dropzone__content">
                <button
                  type="button"
                  className="admin-btn admin-btn--black admin-banner-dropzone__btn"
                  disabled={isUploading || remainingSlots === 0}
                  onClick={() => multiFileInputRef.current?.click()}
                >
                  {isUploading
                    ? `Uploading... ${uploadProgress}%`
                    : remainingSlots === 0
                    ? `Maximum ${MAX_GALLERY_IMAGES} Images Reached`
                    : `Select or Drop Images (${remainingSlots} slot${remainingSlots === 1 ? '' : 's'} left)`}
                </button>
                <span className="admin-banner-dropzone__meta">
                  Supports JPG, PNG, WEBP, HEIC, HEIF, GIF · Single or multiple selection
                </span>
              </div>

              {isUploading && (
                <div className="admin-banner-upload-progress" aria-live="polite">
                  <div className="admin-banner-upload-progress__bar">
                    <div
                      className="admin-banner-upload-progress__fill"
                      style={{ width: `${Math.max(5, uploadProgress)}%` }}
                    />
                  </div>
                  <span className="admin-banner-upload-progress__label">{uploadStatusText}</span>
                </div>
              )}
            </div>

            {/* Optional Add by URL */}
            <div className="admin-banner-url-add">
              <input
                type="text"
                className="admin-form-input"
                value={urlInput}
                disabled={isUploading || remainingSlots === 0}
                onChange={(e) => setUrlInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddImageUrl();
                  }
                }}
                placeholder="Or paste an image URL (https://res.cloudinary.com/... or /images/...)"
              />
              <button
                type="button"
                className="admin-btn admin-btn--outline"
                disabled={isUploading || remainingSlots === 0 || !urlInput.trim()}
                onClick={handleAddImageUrl}
              >
                Add URL
              </button>
            </div>

            {/* Validation / Status Messages */}
            {feedbackError && (
              <div className="admin-banner-feedback admin-banner-feedback--error" role="alert">
                {feedbackError}
              </div>
            )}
            {feedbackSuccess && (
              <div className="admin-banner-feedback admin-banner-feedback--success" role="status">
                {feedbackSuccess}
              </div>
            )}

            {/* Uploaded Gallery Slots */}
            {galleryImages.length > 0 ? (
              <div className="admin-banner-slots">
                {galleryImages.map((item, idx) => (
                  <div
                    key={item.id}
                    draggable={!isUploading}
                    onDragStart={() => setDraggedIdx(idx)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragOverIdx !== idx) setDragOverIdx(idx);
                    }}
                    onDragLeave={() => {
                      if (dragOverIdx === idx) setDragOverIdx(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleCardDrop(idx);
                    }}
                    onDragEnd={() => {
                      setDraggedIdx(null);
                      setDragOverIdx(null);
                    }}
                    className={`admin-banner-slot ${
                      draggedIdx === idx ? 'admin-banner-slot--dragging' : ''
                    } ${dragOverIdx === idx ? 'admin-banner-slot--drag-over' : ''}`}
                  >
                    <div className="admin-banner-slot__media">
                      <span className="admin-banner-slot__order">#{idx + 1}</span>
                      <img
                        src={optimizeImageUrl(item.image, 480) || fallbackImg}
                        alt={`Gallery slot ${idx + 1}`}
                        className="admin-banner-slot__img"
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = fallbackImg;
                        }}
                      />
                    </div>
                    <div className="admin-banner-slot__actions">
                      <div className="admin-banner-slot__move">
                        <button
                          type="button"
                          className="admin-banner-slot__icon-btn"
                          disabled={idx === 0 || isUploading}
                          onClick={() => handleMoveImage(idx, idx - 1)}
                          aria-label={`Move image ${idx + 1} left`}
                          title="Move Left"
                        >
                          ←
                        </button>
                        <button
                          type="button"
                          className="admin-banner-slot__icon-btn"
                          disabled={idx === galleryImages.length - 1 || isUploading}
                          onClick={() => handleMoveImage(idx, idx + 1)}
                          aria-label={`Move image ${idx + 1} right`}
                          title="Move Right"
                        >
                          →
                        </button>
                      </div>
                      <button
                        type="button"
                        className="admin-banner-slot__text-btn"
                        disabled={isUploading}
                        onClick={() => handleTriggerReplace(idx)}
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        className="admin-banner-slot__text-btn admin-banner-slot__text-btn--danger"
                        disabled={isUploading}
                        onClick={() => handleRemoveImage(idx)}
                      >
                        Remove
                      </button>
                    </div>

                    {/* Per-Image Independent Destination Mapping */}
                    {(() => {
                      const selectId = `banner-dest-${activeSection}-${idx}`;
                      const selectVal = resolveDestinationSelectValue(item, destinationCatalog);
                      const isCustom = item.destinationType === 'custom';
                      const isCustomInvalid =
                        isCustom && !isValidInternalDestinationPath(item.destinationPath);
                      const destSummary = formatDestinationSummary(item, destinationCatalog);

                      return (
                        <div className="admin-banner-slot__dest">
                          <label htmlFor={selectId} className="admin-banner-slot__dest-label">
                            IMAGE DESTINATION
                          </label>
                          <select
                            id={selectId}
                            className="admin-banner-slot__dest-select"
                            value={selectVal}
                            disabled={isUploading}
                            onChange={(e) => handleDestinationDropdownChange(idx, e.target.value)}
                          >
                            <optgroup label="No Destination">
                              <option value="none">No Link (Default)</option>
                            </optgroup>
                            {destinationCatalog.selectsOptions.length > 0 && (
                              <optgroup label="VEYN-SELECTS">
                                {destinationCatalog.selectsOptions.map((opt) => (
                                  <option key={`sel-${opt.path}`} value={`selects::${opt.path}`}>
                                    {opt.label}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {destinationCatalog.objectsOptions.length > 0 && (
                              <optgroup label="VEYN-OBJECTS">
                                {destinationCatalog.objectsOptions.map((opt) => (
                                  <option key={`obj-${opt.path}`} value={`objects::${opt.path}`}>
                                    {opt.label}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            <optgroup label="Custom Route">
                              <option value="custom">Custom Destination...</option>
                            </optgroup>
                          </select>

                          {isCustom && (
                            <input
                              type="text"
                              className={`admin-banner-slot__dest-custom ${
                                isCustomInvalid && String(item.destinationPath || '').trim()
                                  ? 'admin-banner-slot__dest-custom--invalid'
                                  : ''
                              }`}
                              list="admin-banner-custom-routes"
                              value={item.destinationPath || ''}
                              disabled={isUploading}
                              onChange={(e) => handleCustomDestinationChange(idx, e.target.value)}
                              placeholder="/products/handle or /collections/..."
                              aria-label={`Custom route for gallery image ${idx + 1}`}
                            />
                          )}

                          <span
                            className={`admin-banner-slot__dest-status ${
                              item.destinationType === 'none'
                                ? 'admin-banner-slot__dest-status--none'
                                : isCustomInvalid
                                ? 'admin-banner-slot__dest-status--error'
                                : 'admin-banner-slot__dest-status--active'
                            }`}
                          >
                            {isCustom && isCustomInvalid && String(item.destinationPath || '').trim()
                              ? 'Must start with "/" (internal route)'
                              : destSummary}
                          </span>
                        </div>
                      );
                    })()}
                  </div>
                ))}
              </div>
            ) : (
              <div className="admin-banner-empty">
                No gallery images selected yet. Upload 4 to 5 images above.
              </div>
            )}
            {destinationCatalog.productSuggestions.length > 0 && (
              <datalist id="admin-banner-custom-routes">
                {destinationCatalog.productSuggestions.map((p) => (
                  <option key={p.path} value={p.path}>
                    {p.title}
                  </option>
                ))}
              </datalist>
            )}
          </div>

          <div className="admin-form-grid">
            <div className="admin-form-group">
              <label className="admin-form-label">ACCESSIBILITY ALT TEXT</label>
              <input
                type="text"
                className="admin-form-input"
                value={currentForm.altText}
                onChange={(e) =>
                  setCurrentForm((prev) => ({ ...prev, altText: e.target.value }))
                }
                placeholder={
                  isObjects ? 'VEYN-OBJECTS Artifacts Campaign' : 'VEYNCORE Denim Campaign'
                }
              />
            </div>

            <div className="admin-form-group">
              <label className="admin-form-label">IMAGE CLICK DESTINATIONS</label>
              <div className="admin-banner-dest-note">
                Destinations are set independently per image above. Images left on{' '}
                <strong>No Link (Default)</strong> stay non-clickable on desktop and mobile.
              </div>
            </div>
          </div>

          {/* Compact Gallery Summary */}
          <div className="admin-banner-summary" aria-label="Gallery configuration summary">
            <div className="admin-banner-summary__header">
              <span className="admin-banner-summary__title">GALLERY SUMMARY</span>
              <span
                className={`admin-banner-summary__status ${
                  hasValidCount
                    ? 'admin-banner-summary__status--complete'
                    : 'admin-banner-summary__status--incomplete'
                }`}
              >
                {hasValidCount ? 'Complete' : 'Incomplete'}
              </span>
            </div>
            <div className="admin-banner-summary__grid">
              <div className="admin-banner-summary__item">
                <span className="admin-banner-summary__label">Total Uploaded</span>
                <span className="admin-banner-summary__value">
                  {imageCount} {imageCount === 1 ? 'Image' : 'Images'}
                </span>
              </div>
              <div className="admin-banner-summary__item">
                <span className="admin-banner-summary__label">Minimum Required</span>
                <span className="admin-banner-summary__value">{MIN_GALLERY_IMAGES} Images</span>
              </div>
              <div className="admin-banner-summary__item">
                <span className="admin-banner-summary__label">Maximum Allowed</span>
                <span className="admin-banner-summary__value">{MAX_GALLERY_IMAGES} Images</span>
              </div>
              <div className="admin-banner-summary__item">
                <span className="admin-banner-summary__label">Gallery Status</span>
                <span className="admin-banner-summary__value">
                  {hasValidCount ? 'Complete' : 'Incomplete'}
                </span>
              </div>
              <div className="admin-banner-summary__item">
                <span className="admin-banner-summary__label">Desktop Display Mode</span>
                <span className="admin-banner-summary__value">Desktop – Horizontal Gallery</span>
              </div>
              <div className="admin-banner-summary__item">
                <span className="admin-banner-summary__label">Mobile Display Mode</span>
                <span className="admin-banner-summary__value">Mobile – Swipe Gallery</span>
              </div>
              <div className="admin-banner-summary__item">
                <span className="admin-banner-summary__label">Section Heading</span>
                <span className="admin-banner-summary__value">
                  {currentForm.headingEnabled === false
                    ? 'OFF (Hidden)'
                    : String(currentForm.headingText ?? '').trim()
                    ? `ON · ${String(currentForm.headingText).trim()}`
                    : 'Empty (Hidden)'}
                </span>
              </div>
            </div>
          </div>

          <div className="admin-banner-submit-row">
            <button
              type="submit"
              className="admin-btn admin-btn--black"
              disabled={isSaving || isUploading || !hasValidCount}
            >
              {isSaving
                ? 'Saving Gallery...'
                : `Save ${isObjects ? 'VEYN-OBJECTS' : 'VEYN-SELECTS'} Gallery (${imageCount}/${MAX_GALLERY_IMAGES})`}
            </button>
            {!hasValidCount && (
              <span className="admin-banner-submit-hint">
                {imageCount < MIN_GALLERY_IMAGES
                  ? `Add ${MIN_GALLERY_IMAGES - imageCount} more image(s) to enable saving`
                  : `Remove ${imageCount - MAX_GALLERY_IMAGES} image(s) to stay within limit`}
              </span>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
