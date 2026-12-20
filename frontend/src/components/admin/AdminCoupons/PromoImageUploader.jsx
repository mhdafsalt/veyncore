'use client';

import React, { useRef, useState } from 'react';
import { FiImage, FiRefreshCw, FiTrash2, FiUploadCloud, FiAlertCircle } from 'react-icons/fi';
import { PROMO_IMAGE_DISPLAY_MODES } from '@/lib/couponTemplates';
import {
  formatPromoImageSize,
  inspectClientPromoImageFile,
  uploadPromoImageToServer,
} from '@/lib/promoImageUtils';

export default function PromoImageUploader({
  imageUrl = '',
  imagePublicId = '',
  displayMode = 'template',
  imageWidth = 0,
  imageHeight = 0,
  imageSize = 0,
  imageFilename = '',
  isUploading = false,
  uploadError = '',
  uploadStatus = '',
  onUploadStart,
  onUploadProgress,
  onUploadSuccess,
  onUploadError,
  onChangeDisplayMode,
  onRemoveImage,
}) {
  const fileInputRef = useRef(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [lastFailedFile, setLastFailedFile] = useState(null);

  const hasImage = Boolean(String(imageUrl || '').trim());
  const effectiveDisplayMode =
    !hasImage && displayMode !== 'template'
      ? 'template'
      : ['template', 'background', 'artwork'].includes(displayMode)
      ? displayMode
      : hasImage
      ? 'background'
      : 'template';

  const processSelectedFile = async (file) => {
    if (!file || isUploading) return;

    setLastFailedFile(null);
    setProgressPct(5);
    onUploadStart?.();

    const inspection = await inspectClientPromoImageFile(file);
    if (!inspection.valid) {
      setProgressPct(0);
      onUploadError?.(inspection.message);
      return;
    }

    setProgressPct(15);
    const result = await uploadPromoImageToServer(file, {
      onProgress: (pct) => {
        setProgressPct(pct);
        onUploadProgress?.(pct);
      },
    });

    if (!result.success || !result.data?.url) {
      setProgressPct(0);
      setLastFailedFile(file);
      onUploadError?.(result.message || 'Failed to upload promotional image.');
      return;
    }

    setProgressPct(100);
    setLastFailedFile(null);
    onUploadSuccess?.({
      url: result.data.url,
      publicId: result.data.publicId || '',
      width: Number(result.data.width) || inspection.width || 0,
      height: Number(result.data.height) || inspection.height || 0,
      size: Number(result.data.size) || inspection.size || file.size || 0,
      filename: result.data.filename || result.data.originalName || inspection.filename || file.name,
    });
  };

  const handleFileInputChange = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      processSelectedFile(file);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (isUploading) return;
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      processSelectedFile(file);
    }
  };

  const handleRetryUpload = () => {
    if (lastFailedFile) {
      processSelectedFile(lastFailedFile);
    } else {
      fileInputRef.current?.click();
    }
  };

  const metaParts = [
    imageFilename || (hasImage ? 'Promotional Image' : ''),
    imageWidth > 0 && imageHeight > 0 ? `${imageWidth}×${imageHeight}px` : '',
    imageSize > 0 ? formatPromoImageSize(imageSize) : '',
  ].filter(Boolean);

  return (
    <div className="admin-promo-uploader" data-testid="promo-image-uploader">
      <div className="admin-promo-uploader__header">
        <label className="admin-form-label" style={{ margin: 0 }}>
          Promotional Image &amp; Display Mode
        </label>
        <span className="admin-promo-uploader__hint">
          Optional · JPG, PNG, WEBP · Max 5 MB
        </span>
      </div>

      {/* Display Mode Selector */}
      <div
        className="admin-promo-mode-grid"
        role="radiogroup"
        aria-label="Promotional Image Display Mode"
      >
        {PROMO_IMAGE_DISPLAY_MODES.map((mode) => {
          const isSelected = effectiveDisplayMode === mode.id;
          const isDisabled = mode.id !== 'template' && !hasImage;
          return (
            <button
              key={mode.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={isDisabled}
              data-testid={`promo-image-mode-${mode.id}`}
              className={`admin-promo-mode-btn${isSelected ? ' is-active' : ''}${
                isDisabled ? ' is-disabled' : ''
              }`}
              onClick={() => onChangeDisplayMode?.(mode.id)}
              title={
                isDisabled
                  ? 'Upload an image below first to use this display mode'
                  : mode.description
              }
            >
              <span className="admin-promo-mode-btn__title">{mode.shortLabel}</span>
              <span className="admin-promo-mode-btn__desc">{mode.description}</span>
            </button>
          );
        })}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        className="admin-coupon-hidden-file-input"
        data-testid="promo-image-file-input"
        onChange={handleFileInputChange}
      />

      {/* Active Image Card or Dropzone */}
      {hasImage ? (
        <div className="admin-promo-uploader__card" data-testid="promo-image-preview-card">
          <div className="admin-promo-uploader__thumb-wrap">
            <img
              src={imageUrl}
              alt={imageFilename || 'Uploaded promotional graphic'}
              className="admin-promo-uploader__thumb"
            />
          </div>

          <div className="admin-promo-uploader__details">
            <div className="admin-promo-uploader__meta-title">
              {metaParts[0] || 'Promotional Image'}
            </div>
            <div className="admin-promo-uploader__meta-sub">
              {metaParts.slice(1).join(' · ') || 'Ready for desktop & mobile display'}
              {imagePublicId ? ' · Cloudinary (veyncore/promotions)' : ''}
            </div>
            {uploadStatus && !uploadError && !isUploading && (
              <div className="admin-promo-uploader__status">{uploadStatus}</div>
            )}
            <div className="admin-promo-uploader__actions">
              <button
                type="button"
                className="admin-btn admin-btn--outline admin-btn--sm"
                data-testid="promo-image-replace-btn"
                disabled={isUploading}
                onClick={() => fileInputRef.current?.click()}
              >
                <FiRefreshCw size={13} aria-hidden="true" />
                <span>{isUploading ? 'Uploading...' : 'Replace Image'}</span>
              </button>
              <button
                type="button"
                className="admin-btn admin-btn--outline admin-btn--sm admin-coupon-remove-img-btn"
                data-testid="promo-image-remove-btn"
                disabled={isUploading}
                onClick={() => {
                  setLastFailedFile(null);
                  setProgressPct(0);
                  onRemoveImage?.();
                }}
              >
                <FiTrash2 size={13} aria-hidden="true" />
                <span>Remove</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          className={`admin-promo-dropzone${isDragOver ? ' is-drag-over' : ''}${
            isUploading ? ' is-uploading' : ''
          }`}
          data-testid="promo-image-dropzone"
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!isUploading) setIsDragOver(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragOver(false);
          }}
          onDrop={handleDrop}
          onClick={() => {
            if (!isUploading) fileInputRef.current?.click();
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !isUploading) {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
        >
          <div className="admin-promo-dropzone__icon" aria-hidden="true">
            {isUploading ? <FiUploadCloud size={22} /> : <FiImage size={22} />}
          </div>
          <div className="admin-promo-dropzone__copy">
            <strong>
              {isUploading
                ? `Uploading promotional image (${progressPct}%)...`
                : 'Drag & drop promotional image or click to browse'}
            </strong>
            <span>
              Recommended portrait/square artwork (e.g. 1080×1350px) · JPG, PNG, WEBP up to 5 MB
            </span>
          </div>
        </div>
      )}

      {isUploading && (
        <div
          className="admin-promo-progress"
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          data-testid="promo-image-progress"
        >
          <div
            className="admin-promo-progress__fill"
            style={{ width: `${Math.max(6, progressPct)}%` }}
          />
        </div>
      )}

      {uploadError && (
        <div className="admin-promo-uploader__error" role="alert" data-testid="promo-image-error">
          <div className="admin-promo-uploader__error-text">
            <FiAlertCircle size={15} aria-hidden="true" />
            <span>{uploadError}</span>
          </div>
          <button
            type="button"
            className="admin-btn admin-btn--outline admin-btn--sm"
            data-testid="promo-image-retry-btn"
            disabled={isUploading}
            onClick={handleRetryUpload}
          >
            Retry Upload
          </button>
        </div>
      )}
    </div>
  );
}
