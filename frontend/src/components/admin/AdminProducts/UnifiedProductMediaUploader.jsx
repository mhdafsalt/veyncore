'use client';

import React, { useState, useRef, useMemo, useCallback, useEffect } from 'react';
import { getProductMediaType, optimizeImageUrl } from '@/lib/imageUtils';
import { uploadMediaFilesBatch } from '@/lib/mediaUploadUtils';

const SECTION_KEYS = ['image', 'gif', 'video'];

const getReadableFilename = (url = '', nameMap = {}) => {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) return 'media';
  if (nameMap[cleanUrl]) return nameMap[cleanUrl];
  try {
    const pathname = new URL(cleanUrl, 'http://localhost').pathname;
    const base = pathname.split('/').filter(Boolean).pop() || cleanUrl;
    return decodeURIComponent(base);
  } catch {
    return cleanUrl.split('/').pop() || cleanUrl;
  }
};

const getVideoPosterThumbnailUrl = (videoUrl = '') => {
  const cleanUrl = String(videoUrl || '').trim();
  if (!cleanUrl) return '';
  const cloudinaryVideoMatch = cleanUrl.match(
    /^(https?:\/\/res\.cloudinary\.com\/[^/]+\/video\/upload\/)(?:[^/]+,[^/]+\/)?(.+?)\.(mp4|mov|webm)(?:\?.*)?$/i
  );
  if (!cloudinaryVideoMatch) return '';
  return `${cloudinaryVideoMatch[1]}so_0,w_320,h_320,c_fill,f_jpg/${cloudinaryVideoMatch[2]}.jpg`;
};

const createEmptyMap = (defaultValue) => ({
  image: defaultValue,
  gif: defaultValue,
  video: defaultValue,
});

export default function UnifiedProductMediaUploader({
  formData,
  setFormData,
  onUploadStateChange,
  onTrackSessionUpload,
  onRemoveSessionUpload,
  submitError = '',
  onClearSubmitError,
}) {
  const [draggingSection, setDraggingSection] = useState('');
  const [uploadingBySection, setUploadingBySection] = useState(() => createEmptyMap(false));
  const [progressBySection, setProgressBySection] = useState(() => createEmptyMap(0));
  const [labelBySection, setLabelBySection] = useState(() => createEmptyMap(''));
  const [errorsBySection, setErrorsBySection] = useState(() => createEmptyMap([]));
  const [noticeBySection, setNoticeBySection] = useState(() => createEmptyMap(null));
  const [retryFilesBySection, setRetryFilesBySection] = useState(() => createEmptyMap(null));
  const [uploadedNamesMap, setUploadedNamesMap] = useState({});
  const [failedImagePreviews, setFailedImagePreviews] = useState({});
  const [failedVideoPreviews, setFailedVideoPreviews] = useState({});

  const imageInputRef = useRef(null);
  const gifInputRef = useRef(null);
  const videoInputRef = useRef(null);
  const inputRefsBySection = useMemo(
    () => ({
      image: imageInputRef,
      gif: gifInputRef,
      video: videoInputRef,
    }),
    []
  );

  const processedFingerprintsRef = useRef(new Set());
  const fingerprintByUrlRef = useRef(new Map());
  const localPreviewUrlsRef = useRef(new Map());
  const activeLocksRef = useRef(createEmptyMap(false));
  const activeXhrsRef = useRef(createEmptyMap(null));

  const isAnyUploading = useMemo(
    () => SECTION_KEYS.some((key) => Boolean(uploadingBySection[key])),
    [uploadingBySection]
  );

  useEffect(() => {
    if (typeof onUploadStateChange === 'function') {
      onUploadStateChange({ isUploading: isAnyUploading });
    }
  }, [isAnyUploading, onUploadStateChange]);

  useEffect(() => {
    const localPreviewMap = localPreviewUrlsRef.current;
    const xhrsMap = activeXhrsRef.current;
    return () => {
      SECTION_KEYS.forEach((key) => {
        if (xhrsMap[key]) {
          try {
            xhrsMap[key].abort();
          } catch {}
        }
      });
      localPreviewMap.forEach((blobUrl) => {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {}
      });
      localPreviewMap.clear();
    };
  }, []);

  const staticImages = useMemo(() => {
    const raw = Array.isArray(formData?.images) ? formData.images : [];
    const seen = new Set();
    const clean = [];
    for (const url of raw) {
      const s = typeof url === 'string' ? url.trim() : '';
      if (!s || seen.has(s)) continue;
      seen.add(s);
      clean.push(s);
    }
    return clean;
  }, [formData?.images]);

  const dynamicMediaItems = useMemo(() => {
    const list = [];
    const seen = new Set();
    const primaryUrl = typeof formData?.productGif === 'string' ? formData.productGif.trim() : '';
    if (primaryUrl) {
      seen.add(primaryUrl);
      list.push({
        url: primaryUrl,
        mediaType: getProductMediaType(primaryUrl, formData?.productMediaType || ''),
      });
    }
    if (Array.isArray(formData?.productMedia)) {
      for (const entry of formData.productMedia) {
        const u = typeof entry === 'string' ? entry.trim() : String(entry?.url || '').trim();
        if (!u || seen.has(u)) continue;
        seen.add(u);
        const t = typeof entry === 'object' && entry ? entry.mediaType : '';
        list.push({ url: u, mediaType: getProductMediaType(u, t) });
      }
    }
    return list;
  }, [formData?.productGif, formData?.productMediaType, formData?.productMedia]);

  const gifItems = useMemo(
    () => dynamicMediaItems.filter((item) => item.mediaType === 'gif'),
    [dynamicMediaItems]
  );

  const videoItems = useMemo(
    () => dynamicMediaItems.filter((item) => item.mediaType === 'mp4'),
    [dynamicMediaItems]
  );

  const processSectionFiles = useCallback(
    async (sectionKey, rawFileList, { isRetry = false } = {}) => {
      const fileArray = Array.from(rawFileList || []);
      if (fileArray.length === 0) return;
      if (activeLocksRef.current[sectionKey]) return;

      activeLocksRef.current[sectionKey] = true;
      setUploadingBySection((prev) => ({ ...prev, [sectionKey]: true }));
      setProgressBySection((prev) => ({ ...prev, [sectionKey]: 5 }));
      setLabelBySection((prev) => ({
        ...prev,
        [sectionKey]:
          sectionKey === 'image'
            ? 'Checking selected images...'
            : sectionKey === 'gif'
            ? 'Checking GIF files...'
            : 'Checking video files...',
      }));
      setErrorsBySection((prev) => ({ ...prev, [sectionKey]: [] }));
      setNoticeBySection((prev) => ({ ...prev, [sectionKey]: null }));
      if (!isRetry) {
        setRetryFilesBySection((prev) => ({ ...prev, [sectionKey]: null }));
      }
      if (sectionKey === 'image' && onClearSubmitError) {
        onClearSubmitError();
      }

      const sectionRules =
        sectionKey === 'image'
          ? { allowImages: true, allowGif: false, allowVideo: false, sectionCategory: 'image' }
          : sectionKey === 'gif'
          ? { allowImages: false, allowGif: true, allowVideo: false, sectionCategory: 'gif' }
          : { allowImages: false, allowGif: false, allowVideo: true, sectionCategory: 'mp4' };

      try {
        const { uploadedEntries, errors, hasUploadFailure } = await uploadMediaFilesBatch({
          files: fileArray,
          ...sectionRules,
          limitProfile: 'unified',
          isDuplicateFingerprint: isRetry
            ? () => false
            : (fp) => processedFingerprintsRef.current.has(fp),
          onProgress: (pct) =>
            setProgressBySection((prev) => ({ ...prev, [sectionKey]: Math.max(5, pct) })),
          onStatusLabel: (label) =>
            setLabelBySection((prev) => ({ ...prev, [sectionKey]: label })),
          onRegisterXhr: (xhr) => {
            activeXhrsRef.current[sectionKey] = xhr;
          },
        });

        const uploadedAssets = [];
        for (const item of uploadedEntries) {
          const asset = item.asset;
          if (!asset?.url) continue;
          uploadedAssets.push(asset);
          if (item.fingerprint) {
            processedFingerprintsRef.current.add(item.fingerprint);
            fingerprintByUrlRef.current.set(asset.url, item.fingerprint);
          }
          if (
            item.canLocalPreview &&
            item.localFile &&
            (asset.mediaCategory === 'image' || asset.mediaCategory === 'gif') &&
            !localPreviewUrlsRef.current.has(asset.url)
          ) {
            try {
              localPreviewUrlsRef.current.set(asset.url, URL.createObjectURL(item.localFile));
            } catch {}
          }
        }

        if (uploadedAssets.length > 0) {
          const newNameMap = {};
          const addedStaticUrls = [];
          const addedDynamicItems = [];

          for (const asset of uploadedAssets) {
            const url = String(asset.url || '').trim();
            if (!url) continue;
            if (asset.originalName || asset.filename) {
              newNameMap[url] = asset.originalName || asset.filename;
            }
            if (onTrackSessionUpload) {
              onTrackSessionUpload(url);
            }
            if (sectionKey === 'image') {
              addedStaticUrls.push(url);
            } else {
              addedDynamicItems.push({
                url,
                mediaType: sectionKey === 'video' ? 'mp4' : 'gif',
              });
            }
          }

          setUploadedNamesMap((prev) => ({ ...prev, ...newNameMap }));

          setFormData((prev) => {
            const existingStatic = (Array.isArray(prev.images) ? prev.images : [])
              .map((u) => (typeof u === 'string' ? u.trim() : ''))
              .filter(Boolean);
            const seenStatic = new Set(existingStatic);
            const mergedImages = [...existingStatic];
            for (const url of addedStaticUrls) {
              if (!seenStatic.has(url)) {
                seenStatic.add(url);
                mergedImages.push(url);
              }
            }

            const existingDynamic = [];
            const seenDyn = new Set();
            const curPrimary = typeof prev.productGif === 'string' ? prev.productGif.trim() : '';
            if (curPrimary) {
              seenDyn.add(curPrimary);
              existingDynamic.push({
                url: curPrimary,
                mediaType: getProductMediaType(curPrimary, prev.productMediaType || ''),
              });
            }
            if (Array.isArray(prev.productMedia)) {
              for (const m of prev.productMedia) {
                const u = typeof m === 'string' ? m.trim() : String(m?.url || '').trim();
                if (!u || seenDyn.has(u)) continue;
                seenDyn.add(u);
                existingDynamic.push({ url: u, mediaType: getProductMediaType(u, m?.mediaType || '') });
              }
            }

            const mergedDynamic = [...existingDynamic];
            for (const item of addedDynamicItems) {
              if (!seenDyn.has(item.url)) {
                seenDyn.add(item.url);
                mergedDynamic.push(item);
              }
            }

            const nextPrimary = mergedDynamic[0] || null;
            return {
              ...prev,
              images: mergedImages,
              thumbnail: mergedImages[0] || '',
              productGif: nextPrimary ? nextPrimary.url : '',
              productMediaType: nextPrimary ? nextPrimary.mediaType : '',
              productMedia: mergedDynamic.slice(1),
            };
          });
        }

        setErrorsBySection((prev) => ({ ...prev, [sectionKey]: errors }));
        if (errors.length > 0 && uploadedAssets.length > 0) {
          setNoticeBySection((prev) => ({
            ...prev,
            [sectionKey]: {
              type: 'warning',
              text: `${uploadedAssets.length} uploaded cleanly, ${errors.length} could not be added.`,
            },
          }));
          setRetryFilesBySection((prev) => ({ ...prev, [sectionKey]: null }));
        } else if (errors.length > 0) {
          setNoticeBySection((prev) => ({
            ...prev,
            [sectionKey]: {
              type: 'error',
              text:
                errors.length === 1
                  ? 'Upload failed (1 error). Review the message below.'
                  : `Upload failed (${errors.length} errors). Review the messages below.`,
            },
          }));
          setRetryFilesBySection((prev) => ({
            ...prev,
            [sectionKey]: hasUploadFailure ? fileArray : null,
          }));
        } else if (uploadedAssets.length > 0) {
          setRetryFilesBySection((prev) => ({ ...prev, [sectionKey]: null }));
          const unitLabel =
            sectionKey === 'image' ? 'image' : sectionKey === 'gif' ? 'GIF' : 'video';
          setNoticeBySection((prev) => ({
            ...prev,
            [sectionKey]: {
              type: 'success',
              text: `✓ ${uploadedAssets.length} ${unitLabel}${uploadedAssets.length > 1 ? 's' : ''} uploaded`,
            },
          }));
        }
      } catch (err) {
        const msg = err?.message || 'Upload failed. Please try again.';
        setErrorsBySection((prev) => ({ ...prev, [sectionKey]: [msg] }));
        setNoticeBySection((prev) => ({
          ...prev,
          [sectionKey]: { type: 'error', text: msg },
        }));
        setRetryFilesBySection((prev) => ({ ...prev, [sectionKey]: fileArray }));
      } finally {
        activeLocksRef.current[sectionKey] = false;
        activeXhrsRef.current[sectionKey] = null;
        setUploadingBySection((prev) => ({ ...prev, [sectionKey]: false }));
        setProgressBySection((prev) => ({ ...prev, [sectionKey]: 0 }));
        setLabelBySection((prev) => ({ ...prev, [sectionKey]: '' }));
        const inputEl = inputRefsBySection[sectionKey]?.current;
        if (inputEl) {
          try {
            inputEl.value = '';
          } catch {}
        }
      }
    },
    [inputRefsBySection, onClearSubmitError, onTrackSessionUpload, setFormData]
  );

  const handleSetPrimaryImage = (targetIndex) => {
    if (targetIndex <= 0 || targetIndex >= staticImages.length) return;
    if (onClearSubmitError) onClearSubmitError();
    setFormData((prev) => {
      const current = (Array.isArray(prev.images) ? prev.images : [])
        .map((u) => (typeof u === 'string' ? u.trim() : ''))
        .filter(Boolean);
      if (targetIndex >= current.length) return prev;
      const chosen = current[targetIndex];
      const next = [chosen, ...current.filter((_, idx) => idx !== targetIndex)];
      return {
        ...prev,
        images: next,
        thumbnail: next[0] || '',
      };
    });
  };

  const handleRemoveStaticImage = (targetIndex) => {
    const removedUrl = staticImages[targetIndex];
    if (onClearSubmitError) onClearSubmitError();
    if (removedUrl) {
      const fp = fingerprintByUrlRef.current.get(removedUrl);
      if (fp) {
        processedFingerprintsRef.current.delete(fp);
        fingerprintByUrlRef.current.delete(removedUrl);
      }
      const localPreview = localPreviewUrlsRef.current.get(removedUrl);
      if (localPreview) {
        try {
          URL.revokeObjectURL(localPreview);
        } catch {}
        localPreviewUrlsRef.current.delete(removedUrl);
      }
    }
    setFormData((prev) => {
      const next = (Array.isArray(prev.images) ? prev.images : [])
        .map((u) => (typeof u === 'string' ? u.trim() : ''))
        .filter((u, idx) => Boolean(u) && idx !== targetIndex);
      return {
        ...prev,
        images: next,
        thumbnail: next[0] || '',
      };
    });
    if (removedUrl && onRemoveSessionUpload) {
      onRemoveSessionUpload(removedUrl);
    }
  };

  const handleRemoveDynamicMediaByUrl = (targetUrl) => {
    if (!targetUrl) return;
    if (onClearSubmitError) onClearSubmitError();
    const fp = fingerprintByUrlRef.current.get(targetUrl);
    if (fp) {
      processedFingerprintsRef.current.delete(fp);
      fingerprintByUrlRef.current.delete(targetUrl);
    }
    const localPreview = localPreviewUrlsRef.current.get(targetUrl);
    if (localPreview) {
      try {
        URL.revokeObjectURL(localPreview);
      } catch {}
      localPreviewUrlsRef.current.delete(targetUrl);
    }

    setFormData((prev) => {
      const nextList = dynamicMediaItems.filter((item) => item.url !== targetUrl);
      const nextPrimary = nextList[0] || null;
      return {
        ...prev,
        productGif: nextPrimary ? nextPrimary.url : '',
        productMediaType: nextPrimary ? nextPrimary.mediaType : '',
        productMedia: nextList.slice(1),
      };
    });
    if (onRemoveSessionUpload) {
      onRemoveSessionUpload(targetUrl);
    }
  };

  const makeDropHandlers = (sectionKey) => ({
    onDragOver: (e) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
        e.stopPropagation();
        if (draggingSection !== sectionKey) setDraggingSection(sectionKey);
      }
    },
    onDragLeave: (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (draggingSection === sectionKey) setDraggingSection('');
    },
    onDrop: (e) => {
      e.preventDefault();
      e.stopPropagation();
      setDraggingSection('');
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        processSectionFiles(sectionKey, e.dataTransfer.files);
      }
    },
  });

  const renderSectionFeedback = (sectionKey, extraSubmitError = '') => {
    const notice = noticeBySection[sectionKey];
    const errors = errorsBySection[sectionKey] || [];
    const retryFiles = retryFilesBySection[sectionKey];

    return (
      <>
        {notice && (
          <div
            className={`unified-media-summary ${
              notice.type === 'warning'
                ? 'unified-media-summary--warning'
                : notice.type === 'error'
                ? 'unified-media-summary--error'
                : ''
            }`}
            role="status"
          >
            <span className="unified-media-summary__status">{notice.text}</span>
          </div>
        )}

        {(errors.length > 0 || extraSubmitError) && (
          <div className="unified-media-errors" role="alert">
            {extraSubmitError && <div className="unified-media-errors__line">⚠️ {extraSubmitError}</div>}
            {errors.map((errMsg, idx) => (
              <div key={idx} className="unified-media-errors__line">
                ⚠️ {errMsg}
              </div>
            ))}
            {retryFiles && retryFiles.length > 0 && !uploadingBySection[sectionKey] && (
              <div className="unified-media-errors__actions">
                <button
                  type="button"
                  className="unified-media-retry-btn"
                  onClick={() => processSectionFiles(sectionKey, retryFiles, { isRetry: true })}
                >
                  Retry Upload
                </button>
              </div>
            )}
          </div>
        )}
      </>
    );
  };

  return (
    <div className="unified-media-sections" id="unified-product-media-section">
      {/* =====================================================================
          SECTION 1: PRODUCT IMAGES *
          ===================================================================== */}
      <section
        className="unified-media-box"
        data-testid="unified-section-images"
        aria-label="Product Images Upload Section"
      >
        <div className="unified-media-box__header">
          <label className="admin-form-label unified-media-box__title" htmlFor="unified-images-file-input">
            PRODUCT IMAGES *
          </label>
          <span className="unified-media-box__counts-badge">
            {staticImages.length > 0
              ? `${staticImages.length} ${staticImages.length === 1 ? 'IMAGE' : 'IMAGES'} UPLOADED`
              : 'MAIN IMAGE REQUIRED'}
          </span>
        </div>

        <div
          className={`unified-media-dropzone ${
            draggingSection === 'image' ? 'unified-media-dropzone--dragging' : ''
          } ${uploadingBySection.image ? 'unified-media-dropzone--uploading' : ''}`}
          {...makeDropHandlers('image')}
        >
          <input
            id="unified-images-file-input"
            ref={imageInputRef}
            type="file"
            multiple
            disabled={uploadingBySection.image}
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif"
            className="unified-media-dropzone__input"
            onChange={(e) => {
              const picked = e.target.files ? Array.from(e.target.files) : [];
              if (picked.length > 0) {
                processSectionFiles('image', picked);
              }
            }}
          />

          <div className="unified-media-dropzone__content">
            <label htmlFor="unified-images-file-input" className="unified-media-dropzone__text">
              <strong>
                {uploadingBySection.image
                  ? labelBySection.image || `Uploading images (${progressBySection.image}%)...`
                  : 'Select or drop product photos'}
              </strong>
              <span>
                JPG, JPEG, PNG, WEBP, HEIC, HEIF • Max 15MB per file • iPhone Photos, Android Gallery, Google Photos &amp; Files supported
              </span>
            </label>

            <label
              htmlFor="unified-images-file-input"
              data-testid="unified-upload-images-btn"
              className={`unified-media-dropzone__btn ${
                uploadingBySection.image ? 'unified-media-dropzone__btn--busy' : ''
              }`}
            >
              {uploadingBySection.image ? `Uploading (${progressBySection.image}%)` : 'Upload Images'}
            </label>
          </div>

          {uploadingBySection.image && (
            <div className="unified-media-progress" aria-label="Product images upload progress">
              <div
                className="unified-media-progress__bar"
                style={{ width: `${Math.min(100, Math.max(5, progressBySection.image))}%` }}
              />
            </div>
          )}
        </div>

        {renderSectionFeedback('image', submitError)}

        {staticImages.length > 0 ? (
          <div className="unified-media-preview-grid" aria-label="Uploaded product images">
            {staticImages.map((imgUrl, idx) => {
              const fileName = getReadableFilename(imgUrl, uploadedNamesMap);
              const thumbSrc =
                localPreviewUrlsRef.current.get(imgUrl) || optimizeImageUrl(imgUrl, 240);
              const previewFailed = Boolean(failedImagePreviews[imgUrl]);

              return (
                <div
                  key={`img-${imgUrl}`}
                  className={`unified-media-card ${idx === 0 ? 'unified-media-card--main' : ''}`}
                  data-media-type="image"
                >
                  <div className="unified-media-card__media-wrap">
                    {!previewFailed ? (
                      <img
                        src={thumbSrc}
                        alt={fileName}
                        className="unified-media-card__preview"
                        loading="lazy"
                        decoding="async"
                        onError={() =>
                          setFailedImagePreviews((prev) => ({ ...prev, [imgUrl]: true }))
                        }
                      />
                    ) : (
                      <div className="unified-media-card__fallback" aria-label={`${fileName} uploaded`}>
                        <span className="unified-media-card__fallback-ext">
                          {fileName.split('.').pop()?.toUpperCase() || 'IMG'}
                        </span>
                        <span className="unified-media-card__fallback-status">Uploaded</span>
                      </div>
                    )}
                    <span
                      className={`unified-media-card__badge ${
                        idx === 0 ? 'unified-media-card__badge--main' : 'unified-media-card__badge--img'
                      }`}
                    >
                      {idx === 0 ? '★ MAIN IMAGE' : `#${idx + 1}`}
                    </span>
                  </div>

                  <span className="unified-media-card__filename" title={fileName}>
                    {fileName}
                  </span>

                  <div className="unified-media-card__actions">
                    {idx > 0 ? (
                      <button
                        type="button"
                        data-testid={`unified-set-main-${idx}`}
                        className="unified-media-item__action-btn"
                        onClick={() => handleSetPrimaryImage(idx)}
                      >
                        Set as Main
                      </button>
                    ) : (
                      <span className="unified-media-card__main-label">Primary</span>
                    )}
                    <button
                      type="button"
                      className="unified-media-item__remove-btn"
                      onClick={() => handleRemoveStaticImage(idx)}
                      aria-label={`Remove ${fileName}`}
                      title="Remove image"
                    >
                      ×
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="unified-media-empty-hint">
            No product images uploaded yet. Tap Upload Images to select one or more photos.
          </p>
        )}
      </section>

      {/* =====================================================================
          SECTION 2: PRODUCT GIF
          ===================================================================== */}
      <section
        className="unified-media-box unified-media-box--gif"
        data-testid="unified-section-gif"
        aria-label="Product GIF Upload Section"
      >
        <div className="unified-media-box__header">
          <label className="admin-form-label unified-media-box__title" htmlFor="unified-gif-file-input">
            PRODUCT GIF
          </label>
          <span className="unified-media-box__counts-badge">
            {gifItems.length === 1 ? '1 GIF UPLOADED' : `${gifItems.length} GIFS UPLOADED`}
          </span>
        </div>

        <div
          className={`unified-media-dropzone ${
            draggingSection === 'gif' ? 'unified-media-dropzone--dragging' : ''
          } ${uploadingBySection.gif ? 'unified-media-dropzone--uploading' : ''}`}
          {...makeDropHandlers('gif')}
        >
          <input
            id="unified-gif-file-input"
            ref={gifInputRef}
            type="file"
            multiple
            disabled={uploadingBySection.gif}
            accept="image/gif,.gif"
            className="unified-media-dropzone__input"
            onChange={(e) => {
              const picked = e.target.files ? Array.from(e.target.files) : [];
              if (picked.length > 0) {
                processSectionFiles('gif', picked);
              }
            }}
          />

          <div className="unified-media-dropzone__content">
            <label htmlFor="unified-gif-file-input" className="unified-media-dropzone__text">
              <strong>
                {uploadingBySection.gif
                  ? labelBySection.gif || `Uploading GIF (${progressBySection.gif}%)...`
                  : 'Select or drop animated GIF files'}
              </strong>
              <span>GIF only • Max 15MB per GIF • Animation preserved across devices</span>
            </label>

            <label
              htmlFor="unified-gif-file-input"
              data-testid="unified-upload-gif-btn"
              className={`unified-media-dropzone__btn unified-media-dropzone__btn--gif ${
                uploadingBySection.gif ? 'unified-media-dropzone__btn--busy' : ''
              }`}
            >
              {uploadingBySection.gif ? `Uploading (${progressBySection.gif}%)` : 'Upload GIF'}
            </label>
          </div>

          {uploadingBySection.gif && (
            <div className="unified-media-progress" aria-label="Product GIF upload progress">
              <div
                className="unified-media-progress__bar"
                style={{ width: `${Math.min(100, Math.max(5, progressBySection.gif))}%` }}
              />
            </div>
          )}
        </div>

        {renderSectionFeedback('gif')}

        {gifItems.length > 0 ? (
          <div className="unified-media-preview-grid" aria-label="Uploaded product GIFs">
            {gifItems.map((gifItem) => {
              const fileName = getReadableFilename(gifItem.url, uploadedNamesMap);
              const gifSrc = localPreviewUrlsRef.current.get(gifItem.url) || gifItem.url;

              return (
                <div key={`gif-${gifItem.url}`} className="unified-media-card" data-media-type="gif">
                  <div className="unified-media-card__media-wrap">
                    <img
                      src={gifSrc}
                      alt={fileName}
                      className="unified-media-card__preview"
                      loading="lazy"
                      decoding="async"
                    />
                    <span className="unified-media-card__badge unified-media-card__badge--gif">GIF</span>
                  </div>

                  <span className="unified-media-card__filename" title={fileName}>
                    {fileName}
                  </span>

                  <div className="unified-media-card__actions">
                    <span className="unified-media-card__type-note">Animated</span>
                    <button
                      type="button"
                      className="unified-media-item__remove-btn"
                      onClick={() => handleRemoveDynamicMediaByUrl(gifItem.url)}
                      aria-label={`Remove ${fileName}`}
                      title="Remove GIF"
                    >
                      ×
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="unified-media-empty-hint">
            Optional: No GIF uploaded yet. Tap Upload GIF to select from Files or local storage.
          </p>
        )}
      </section>

      {/* =====================================================================
          SECTION 3: PRODUCT VIDEO
          ===================================================================== */}
      <section
        className="unified-media-box unified-media-box--video"
        data-testid="unified-section-video"
        aria-label="Product Video Upload Section"
      >
        <div className="unified-media-box__header">
          <label className="admin-form-label unified-media-box__title" htmlFor="unified-video-file-input">
            PRODUCT VIDEO
          </label>
          <span className="unified-media-box__counts-badge">
            {videoItems.length === 1 ? '1 VIDEO UPLOADED' : `${videoItems.length} VIDEOS UPLOADED`}
          </span>
        </div>

        <div
          className={`unified-media-dropzone ${
            draggingSection === 'video' ? 'unified-media-dropzone--dragging' : ''
          } ${uploadingBySection.video ? 'unified-media-dropzone--uploading' : ''}`}
          {...makeDropHandlers('video')}
        >
          <input
            id="unified-video-file-input"
            ref={videoInputRef}
            type="file"
            multiple
            disabled={uploadingBySection.video}
            accept="video/mp4,video/quicktime,.mp4,.mov"
            className="unified-media-dropzone__input"
            onChange={(e) => {
              const picked = e.target.files ? Array.from(e.target.files) : [];
              if (picked.length > 0) {
                processSectionFiles('video', picked);
              }
            }}
          />

          <div className="unified-media-dropzone__content">
            <label htmlFor="unified-video-file-input" className="unified-media-dropzone__text">
              <strong>
                {uploadingBySection.video
                  ? labelBySection.video || `Uploading video (${progressBySection.video}%)...`
                  : 'Select or drop MP4 / MOV product video'}
              </strong>
              <span>MP4, MOV only • Max 50MB per video • Gallery, Camera Roll, Files &amp; Desktop supported</span>
            </label>

            <label
              htmlFor="unified-video-file-input"
              data-testid="unified-upload-video-btn"
              className={`unified-media-dropzone__btn unified-media-dropzone__btn--video ${
                uploadingBySection.video ? 'unified-media-dropzone__btn--busy' : ''
              }`}
            >
              {uploadingBySection.video ? `Uploading (${progressBySection.video}%)` : 'Upload Video'}
            </label>
          </div>

          {uploadingBySection.video && (
            <div className="unified-media-progress" aria-label="Product video upload progress">
              <div
                className="unified-media-progress__bar"
                style={{ width: `${Math.min(100, Math.max(5, progressBySection.video))}%` }}
              />
            </div>
          )}
        </div>

        {renderSectionFeedback('video')}

        {videoItems.length > 0 ? (
          <div className="unified-media-preview-grid unified-media-preview-grid--video" aria-label="Uploaded product videos">
            {videoItems.map((videoItem) => {
              const fileName = getReadableFilename(videoItem.url, uploadedNamesMap);
              const posterUrl = getVideoPosterThumbnailUrl(videoItem.url);
              const isVideoFallback = Boolean(failedVideoPreviews[videoItem.url]);
              const isMovFile = /\.mov(?:\?|#|$)/i.test(fileName) || /\.mov(?:\?|#|$)/i.test(videoItem.url);

              return (
                <div
                  key={`vid-${videoItem.url}`}
                  className="unified-media-card unified-media-card--video"
                  data-media-type="mp4"
                >
                  <div className="unified-media-card__media-wrap unified-media-card__media-wrap--video">
                    {!isVideoFallback ? (
                      <video
                        src={videoItem.url}
                        poster={posterUrl || undefined}
                        controls
                        muted
                        playsInline
                        preload="metadata"
                        className="unified-media-card__preview unified-media-card__preview--video"
                        aria-label={`Preview ${fileName}`}
                        onError={() =>
                          setFailedVideoPreviews((prev) => ({ ...prev, [videoItem.url]: true }))
                        }
                      />
                    ) : (
                      <div className="unified-media-card__fallback" aria-label={`${fileName} uploaded`}>
                        <span className="unified-media-card__fallback-ext">
                          {isMovFile ? 'MOV' : 'MP4'}
                        </span>
                        <span className="unified-media-card__fallback-status">Preview unavailable</span>
                      </div>
                    )}
                    <span className="unified-media-card__badge unified-media-card__badge--video">
                      {isMovFile ? 'MOV' : 'MP4'}
                    </span>
                  </div>

                  <span className="unified-media-card__filename" title={fileName}>
                    {fileName}
                  </span>

                  <div className="unified-media-card__actions">
                    <span className="unified-media-card__type-note">Video ready</span>
                    <button
                      type="button"
                      className="unified-media-item__remove-btn"
                      onClick={() => handleRemoveDynamicMediaByUrl(videoItem.url)}
                      aria-label={`Remove ${fileName}`}
                      title="Remove video"
                    >
                      ×
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="unified-media-empty-hint">
            Optional: No video uploaded yet. Tap Upload Video to select MP4 or MOV files.
          </p>
        )}
      </section>
    </div>
  );
}
