'use client';

import React, { useState, useRef, useMemo, useCallback, useEffect } from 'react';
import { getProductMediaType, optimizeImageUrl } from '@/lib/imageUtils';
import {
  uploadMediaFilesBatch,
  fetchLiveUploadLimits,
  FALLBACK_UPLOAD_LIMITS,
  formatFileSizeLabel,
  formatLimitMbLabel,
} from '@/lib/mediaUploadUtils';

const SECTION_KEYS = ['image', 'media'];

const getReadableFilename = (url = '', metaMap = {}) => {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) return 'media';
  if (metaMap[cleanUrl]?.name) return metaMap[cleanUrl].name;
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
  media: defaultValue,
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
  const [liveLimitsState, setLiveLimitsState] = useState({
    source: 'fallback',
    plan: '',
    loaded: false,
    limits: { ...FALLBACK_UPLOAD_LIMITS },
  });

  const [draggingSection, setDraggingSection] = useState('');
  const [uploadingBySection, setUploadingBySection] = useState(() => createEmptyMap(false));
  const [fileProgressBySection, setFileProgressBySection] = useState(() => createEmptyMap([]));
  const [errorsBySection, setErrorsBySection] = useState(() => createEmptyMap([]));
  const [noticeBySection, setNoticeBySection] = useState(() => createEmptyMap(null));
  const [retryFilesBySection, setRetryFilesBySection] = useState(() => createEmptyMap(null));
  const [uploadedMetaMap, setUploadedMetaMap] = useState({});
  const [failedImagePreviews, setFailedImagePreviews] = useState({});
  const [failedVideoPreviews, setFailedVideoPreviews] = useState({});

  const imageInputRef = useRef(null);
  const mediaInputRef = useRef(null);
  const inputRefsBySection = useMemo(
    () => ({
      image: imageInputRef,
      media: mediaInputRef,
    }),
    []
  );

  const processedFingerprintsRef = useRef(new Set());
  const fingerprintByUrlRef = useRef(new Map());
  const localPreviewUrlsRef = useRef(new Map());
  const activeLocksRef = useRef(createEmptyMap(false));
  const activeXhrsRef = useRef(createEmptyMap(null));

  useEffect(() => {
    let cancelled = false;
    fetchLiveUploadLimits().then((res) => {
      if (cancelled || !res?.limits) return;
      setLiveLimitsState({
        source: res.source || 'fallback',
        plan: res.plan || '',
        loaded: true,
        limits: res.limits,
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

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

  const mediaCounts = useMemo(() => {
    const gifCount = dynamicMediaItems.filter((item) => item.mediaType === 'gif').length;
    const videoCount = dynamicMediaItems.filter((item) => item.mediaType === 'mp4').length;
    return {
      total: dynamicMediaItems.length,
      gifCount,
      videoCount,
    };
  }, [dynamicMediaItems]);

  const imageLimitMb = formatLimitMbLabel(liveLimitsState.limits.imageMaxBytes);
  const gifLimitMb = formatLimitMbLabel(liveLimitsState.limits.gifMaxBytes);
  const videoLimitMb = formatLimitMbLabel(liveLimitsState.limits.videoMaxBytes);

  const processSectionFiles = useCallback(
    async (sectionKey, rawFileList, { isRetry = false } = {}) => {
      const fileArray = Array.from(rawFileList || []);
      if (fileArray.length === 0) return;
      if (activeLocksRef.current[sectionKey]) return;

      activeLocksRef.current[sectionKey] = true;
      setUploadingBySection((prev) => ({ ...prev, [sectionKey]: true }));
      setFileProgressBySection((prev) => ({ ...prev, [sectionKey]: [] }));
      setErrorsBySection((prev) => ({ ...prev, [sectionKey]: [] }));
      setNoticeBySection((prev) => ({ ...prev, [sectionKey]: null }));
      if (!isRetry) {
        setRetryFilesBySection((prev) => ({ ...prev, [sectionKey]: null }));
      }
      if (sectionKey === 'image' && onClearSubmitError) {
        onClearSubmitError();
      }

      const limits = liveLimitsState.limits || FALLBACK_UPLOAD_LIMITS;
      const sectionRules =
        sectionKey === 'image'
          ? {
              allowImages: true,
              allowGif: false,
              allowVideo: false,
              sectionCategory: 'image',
              maxImageBytes: limits.imageMaxBytes,
              preferPerFileProgress: true,
            }
          : {
              allowImages: false,
              allowGif: true,
              allowVideo: true,
              sectionCategory: 'media',
              maxGifBytes: limits.gifMaxBytes,
              maxVideoBytes: limits.videoMaxBytes,
              preferPerFileProgress: true,
            };

      try {
        const { uploadedEntries, errors, hasUploadFailure } = await uploadMediaFilesBatch({
          files: fileArray,
          ...sectionRules,
          limitProfile: 'live',
          isDuplicateFingerprint: isRetry
            ? () => false
            : (fp) => processedFingerprintsRef.current.has(fp),
          onFileProgress: (fileState) => {
            setFileProgressBySection((prev) => {
              const currentList = Array.isArray(prev[sectionKey]) ? prev[sectionKey] : [];
              const existingIdx = currentList.findIndex((item) => item.id === fileState.id);
              const nextList =
                existingIdx >= 0
                  ? currentList.map((item, idx) => (idx === existingIdx ? fileState : item))
                  : [...currentList, fileState];
              return { ...prev, [sectionKey]: nextList };
            });
          },
          onRegisterXhr: (xhr) => {
            activeXhrsRef.current[sectionKey] = xhr;
          },
        });

        const uploadedAssets = [];
        const compressedAssets = [];
        for (const item of uploadedEntries) {
          const asset = item.asset;
          if (!asset?.url) continue;
          uploadedAssets.push({ asset, item });
          if (item.wasCompressed) {
            compressedAssets.push({
              name: asset.originalName || asset.filename || 'GIF',
              originalSize: item.originalSize,
              compressedSize: item.compressedSize,
            });
          }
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
          const newMetaMap = {};
          const addedStaticUrls = [];
          const addedDynamicItems = [];

          for (const { asset, item } of uploadedAssets) {
            const url = String(asset.url || '').trim();
            if (!url) continue;
            newMetaMap[url] = {
              name: asset.originalName || asset.filename || '',
              size: Number(asset.size || item.compressedSize || 0),
              originalSize: Number(item.originalSize || 0),
              wasCompressed: Boolean(item.wasCompressed),
              convertedFrom: asset.convertedFrom || '',
            };
            if (onTrackSessionUpload) {
              onTrackSessionUpload(url);
            }
            if (sectionKey === 'image') {
              addedStaticUrls.push(url);
            } else {
              const detectedType =
                asset.mediaCategory === 'mp4' ||
                asset.mediaType === 'mp4' ||
                asset.resourceType === 'video'
                  ? 'mp4'
                  : 'gif';
              addedDynamicItems.push({ url, mediaType: detectedType });
            }
          }

          setUploadedMetaMap((prev) => ({ ...prev, ...newMetaMap }));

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
              text: `${uploadedAssets.length} uploaded cleanly, ${errors.length} failed — see details below.`,
            },
          }));
          setRetryFilesBySection((prev) => ({ ...prev, [sectionKey]: null }));
        } else if (errors.length > 0) {
          setNoticeBySection((prev) => ({
            ...prev,
            [sectionKey]:
              errors.length === 1
                ? null
                : {
                    type: 'error',
                    text: `${errors.length} files could not be uploaded:`,
                  },
          }));
          setRetryFilesBySection((prev) => ({
            ...prev,
            [sectionKey]: hasUploadFailure ? fileArray : null,
          }));
        } else if (uploadedAssets.length > 0) {
          setRetryFilesBySection((prev) => ({ ...prev, [sectionKey]: null }));
          const unitLabel = sectionKey === 'image' ? 'image' : 'media file';
          const compressedSuffix =
            compressedAssets.length === 1
              ? ` (optimized ${formatFileSizeLabel(compressedAssets[0].originalSize)} → ${formatFileSizeLabel(compressedAssets[0].compressedSize)})`
              : compressedAssets.length > 1
              ? ` (${compressedAssets.length} GIFs optimized)`
              : '';
          setNoticeBySection((prev) => ({
            ...prev,
            [sectionKey]: {
              type: 'success',
              text: `✓ ${uploadedAssets.length} ${unitLabel}${uploadedAssets.length > 1 ? 's' : ''} uploaded${compressedSuffix}`,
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
        const inputEl = inputRefsBySection[sectionKey]?.current;
        if (inputEl) {
          try {
            inputEl.value = '';
          } catch {}
        }
      }
    },
    [inputRefsBySection, liveLimitsState.limits, onClearSubmitError, onTrackSessionUpload, setFormData]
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

  const renderPerFileProgress = (sectionKey) => {
    const list = fileProgressBySection[sectionKey] || [];
    const showPostStatuses =
      !uploadingBySection[sectionKey] &&
      list.some((f) => f.wasCompressed || (list.length > 1 && f.status === 'error'));
    if (!uploadingBySection[sectionKey] && !showPostStatuses) return null;
    if (list.length === 0) {
      return (
        <div className="unified-media-progress" aria-label="Upload progress">
          <div className="unified-media-progress__bar" style={{ width: '10%' }} />
        </div>
      );
    }
    return (
      <div className="unified-media-file-progress-list" role="status" aria-live="polite">
        {list.map((f) => (
          <div key={f.id} className="unified-media-file-progress-item">
            <div className="unified-media-file-progress-meta">
              <span className="unified-media-file-progress-name" title={f.name}>
                {f.name}
              </span>
              <span className="unified-media-file-progress-pct">
                {f.status === 'compressing'
                  ? f.statusText || `Compressing (${f.pct}%)`
                  : f.status === 'done'
                  ? f.wasCompressed
                    ? `✓ ${formatFileSizeLabel(f.originalSize)} → ${formatFileSizeLabel(f.size)}`
                    : `✓ ${f.size > 0 ? formatFileSizeLabel(f.size) : '100%'}`
                  : f.status === 'error'
                  ? 'Failed'
                  : `${f.size > 0 ? `${formatFileSizeLabel(f.size)} · ` : ''}${f.pct}%`}
              </span>
            </div>
            <div className="unified-media-progress">
              <div
                className={`unified-media-progress__bar ${
                  f.status === 'error'
                    ? 'unified-media-progress__bar--error'
                    : f.status === 'done'
                    ? 'unified-media-progress__bar--done'
                    : f.status === 'compressing'
                    ? 'unified-media-progress__bar--compressing'
                    : ''
                }`}
                style={{ width: `${f.status === 'error' ? 100 : Math.min(100, Math.max(4, f.pct))}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    );
  };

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
          SECTION 1: PRODUCT IMAGES * (Images Only)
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
              ? `${staticImages.length} ${staticImages.length === 1 ? 'IMAGE' : 'IMAGES'}`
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
                {uploadingBySection.image ? 'Uploading product images...' : 'Select or drop product photos'}
              </strong>
              <span>
                JPG, JPEG, PNG, WEBP, HEIC, HEIF • Max {imageLimitMb} MB per image • Photos, Gallery &amp; Files supported
              </span>
            </label>

            <label
              htmlFor="unified-images-file-input"
              data-testid="unified-upload-images-btn"
              className={`unified-media-dropzone__btn ${
                uploadingBySection.image ? 'unified-media-dropzone__btn--busy' : ''
              }`}
            >
              {uploadingBySection.image ? 'Uploading...' : 'Upload Images'}
            </label>
          </div>

          {renderPerFileProgress('image')}
        </div>

        {renderSectionFeedback('image', submitError)}

        {staticImages.length > 0 ? (
          <div className="unified-media-preview-grid" aria-label="Uploaded product images">
            {staticImages.map((imgUrl, idx) => {
              const fileName = getReadableFilename(imgUrl, uploadedMetaMap);
              const fileSizeBytes = uploadedMetaMap[imgUrl]?.size || 0;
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
                  {fileSizeBytes > 0 && (
                    <span className="unified-media-card__filesize">
                      {uploadedMetaMap[mediaItem.url]?.wasCompressed &&
                      uploadedMetaMap[mediaItem.url]?.originalSize > fileSizeBytes
                        ? `${formatFileSizeLabel(fileSizeBytes)} (from ${formatFileSizeLabel(uploadedMetaMap[mediaItem.url].originalSize)})`
                        : formatFileSizeLabel(fileSizeBytes)}
                    </span>
                  )}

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
                      <span className="unified-media-card__main-label">Main Image</span>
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
            No images uploaded yet. Tap Upload Images to select one or more photos from your device.
          </p>
        )}
      </section>

      {/* =====================================================================
          SECTION 2: PRODUCT MEDIA (Combined GIF + MP4 + MOV)
          ===================================================================== */}
      <section
        className="unified-media-box unified-media-box--media"
        data-testid="unified-section-media"
        aria-label="Product Media Upload Section (GIF and Video)"
      >
        <div className="unified-media-box__header">
          <div className="unified-media-box__title-group">
            <label className="admin-form-label unified-media-box__title" htmlFor="unified-media-file-input">
              PRODUCT MEDIA
            </label>
            <span className="unified-media-box__sub-counts">
              GIF: <strong>{mediaCounts.gifCount}</strong> · Video: <strong>{mediaCounts.videoCount}</strong>
            </span>
          </div>
          <span className="unified-media-box__counts-badge">
            {mediaCounts.total > 0 ? `${mediaCounts.total} TOTAL` : 'GIF + MP4 + MOV'}
          </span>
        </div>

        <div
          className={`unified-media-dropzone ${
            draggingSection === 'media' ? 'unified-media-dropzone--dragging' : ''
          } ${uploadingBySection.media ? 'unified-media-dropzone--uploading' : ''}`}
          {...makeDropHandlers('media')}
        >
          <input
            id="unified-media-file-input"
            ref={mediaInputRef}
            type="file"
            multiple
            disabled={uploadingBySection.media}
            accept="image/gif,video/mp4,video/quicktime,.gif,.mp4,.mov"
            className="unified-media-dropzone__input"
            onChange={(e) => {
              const picked = e.target.files ? Array.from(e.target.files) : [];
              if (picked.length > 0) {
                processSectionFiles('media', picked);
              }
            }}
          />

          <div className="unified-media-dropzone__content">
            <label htmlFor="unified-media-file-input" className="unified-media-dropzone__text">
              <strong>
                {uploadingBySection.media
                  ? (fileProgressBySection.media || []).some((f) => f.status === 'compressing')
                    ? 'Optimizing GIF before upload...'
                    : 'Uploading media files...'
                  : 'Select or drop animated GIFs and videos'}
              </strong>
              <span>
                GIF (auto-compressed if &gt; {gifLimitMb} MB) &amp; MP4, MOV (max {videoLimitMb} MB) • Select GIFs &amp; videos together
              </span>
            </label>

            <label
              htmlFor="unified-media-file-input"
              data-testid="unified-upload-media-btn"
              className={`unified-media-dropzone__btn unified-media-dropzone__btn--media ${
                uploadingBySection.media ? 'unified-media-dropzone__btn--busy' : ''
              }`}
            >
              {uploadingBySection.media ? 'Uploading...' : 'Upload Media'}
            </label>
          </div>

          {renderPerFileProgress('media')}
        </div>

        {renderSectionFeedback('media')}

        {dynamicMediaItems.length > 0 ? (
          <div className="unified-media-preview-grid" aria-label="Uploaded product GIFs and videos">
            {dynamicMediaItems.map((mediaItem) => {
              const isVideo = mediaItem.mediaType === 'mp4';
              const fileName = getReadableFilename(mediaItem.url, uploadedMetaMap);
              const fileSizeBytes = uploadedMetaMap[mediaItem.url]?.size || 0;
              const posterUrl = isVideo ? getVideoPosterThumbnailUrl(mediaItem.url) : '';
              const isVideoFallback = isVideo && Boolean(failedVideoPreviews[mediaItem.url]);
              const isMovFile =
                /\.mov(?:\?|#|$)/i.test(fileName) ||
                /\.mov(?:\?|#|$)/i.test(mediaItem.url) ||
                uploadedMetaMap[mediaItem.url]?.convertedFrom === 'mov';
              const gifSrc = !isVideo ? localPreviewUrlsRef.current.get(mediaItem.url) || mediaItem.url : '';

              return (
                <div
                  key={`media-${mediaItem.url}`}
                  className={`unified-media-card ${isVideo ? 'unified-media-card--video' : ''}`}
                  data-media-type={mediaItem.mediaType}
                >
                  <div
                    className={`unified-media-card__media-wrap ${
                      isVideo ? 'unified-media-card__media-wrap--video' : ''
                    }`}
                  >
                    {isVideo ? (
                      !isVideoFallback ? (
                        <video
                          src={mediaItem.url}
                          poster={posterUrl || undefined}
                          controls
                          muted
                          playsInline
                          preload="metadata"
                          className="unified-media-card__preview unified-media-card__preview--video"
                          aria-label={`Preview ${fileName}`}
                          onError={() =>
                            setFailedVideoPreviews((prev) => ({ ...prev, [mediaItem.url]: true }))
                          }
                        />
                      ) : (
                        <div className="unified-media-card__fallback" aria-label={`${fileName} uploaded`}>
                          <span className="unified-media-card__fallback-ext">
                            {isMovFile ? 'MOV' : 'MP4'}
                          </span>
                          <span className="unified-media-card__fallback-status">Video uploaded</span>
                        </div>
                      )
                    ) : (
                      <img
                        src={gifSrc}
                        alt={fileName}
                        className="unified-media-card__preview"
                        loading="lazy"
                        decoding="async"
                      />
                    )}

                    <span
                      className={`unified-media-card__badge ${
                        isVideo ? 'unified-media-card__badge--video' : 'unified-media-card__badge--gif'
                      }`}
                    >
                      {isVideo ? (isMovFile ? 'VIDEO · MOV' : 'VIDEO · MP4') : 'GIF'}
                    </span>
                  </div>

                  <span className="unified-media-card__filename" title={fileName}>
                    {fileName}
                  </span>
                  {fileSizeBytes > 0 && (
                    <span className="unified-media-card__filesize">
                      {uploadedMetaMap[mediaItem.url]?.wasCompressed &&
                      uploadedMetaMap[mediaItem.url]?.originalSize > fileSizeBytes
                        ? `${formatFileSizeLabel(fileSizeBytes)} (from ${formatFileSizeLabel(uploadedMetaMap[mediaItem.url].originalSize)})`
                        : formatFileSizeLabel(fileSizeBytes)}
                    </span>
                  )}

                  <div className="unified-media-card__actions">
                    <span className="unified-media-card__type-note">
                      {isVideo ? 'Video' : 'Animated GIF'}
                    </span>
                    <button
                      type="button"
                      className="unified-media-item__remove-btn"
                      onClick={() => handleRemoveDynamicMediaByUrl(mediaItem.url)}
                      aria-label={`Remove ${fileName}`}
                      title={`Remove ${isVideo ? 'video' : 'GIF'}`}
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
            Optional: No GIFs or videos uploaded yet. Tap Upload Media to select GIF, MP4, or MOV files together.
          </p>
        )}
      </section>
    </div>
  );
}
