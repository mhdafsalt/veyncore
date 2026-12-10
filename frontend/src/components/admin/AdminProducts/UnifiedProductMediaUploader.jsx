'use client';

import React, { useState, useRef, useMemo, useCallback, useEffect } from 'react';
import { getProductMediaType, optimizeImageUrl } from '@/lib/imageUtils';
import { uploadMediaFilesBatch } from '@/lib/mediaUploadUtils';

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
  return `${cloudinaryVideoMatch[1]}so_0,w_120,h_120,c_fill,f_jpg/${cloudinaryVideoMatch[2]}.jpg`;
};

const sendFormDataWithProgress = (
  url,
  formData,
  token,
  onProgress,
  registerXhr,
  timeoutMs = 120000
) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    if (registerXhr) registerXhr(xhr);
    xhr.open('POST', url, true);
    xhr.timeout = timeoutMs;
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }
    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && typeof onProgress === 'function') {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };
    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText || '{}');
        resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, json });
      } catch {
        reject(new Error(`Invalid server response (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error('Network error while uploading media.'));
    xhr.ontimeout = () => reject(new Error('Upload timed out. Check your connection and retry.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    xhr.send(formData);
  });

const tryDirectCloudinaryUpload = async (entry, token, onProgress, registerXhr) => {
  const sigResp = await fetch(`${API_BASE_URL}/api/upload/cloudinary-signature`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      originalName: entry.file.name || 'media',
      mediaCategory: entry.mediaCategory,
      sourceFormat: entry.sourceFormat,
      size: entry.file.size,
    }),
  });
  const sigJson = await sigResp.json().catch(() => ({}));
  if (!sigResp.ok) {
    throw new Error(sigJson?.message || 'Failed to prepare direct upload.');
  }
  if (!sigJson?.directUploadSupported) {
    return { supported: false };
  }

  const cloudForm = new FormData();
  Object.entries(sigJson.fields || {}).forEach(([k, v]) => {
    cloudForm.append(k, String(v));
  });
  cloudForm.append('file', entry.file);

  const cloudResp = await sendFormDataWithProgress(
    sigJson.uploadUrl,
    cloudForm,
    '',
    onProgress,
    registerXhr,
    entry.mediaCategory === 'mp4' ? 180000 : 120000
  );

  if (!cloudResp.ok || !cloudResp.json?.secure_url) {
    throw new Error(
      cloudResp.json?.error?.message || `${entry.file.name}: Cloud media conversion failed.`
    );
  }

  const regResp = await fetch(`${API_BASE_URL}/api/upload/register-cloudinary`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      public_id: cloudResp.json.public_id,
      version: cloudResp.json.version,
      signature: cloudResp.json.signature,
      secure_url: cloudResp.json.secure_url,
      format: cloudResp.json.format,
      resource_type: cloudResp.json.resource_type,
      bytes: cloudResp.json.bytes,
      pages: cloudResp.json.pages,
      originalName: entry.file.name || 'media',
      mediaCategory: entry.mediaCategory,
    }),
  });
  const regJson = await regResp.json().catch(() => ({}));
  if (!regResp.ok || !regJson?.success || !regJson?.data?.url) {
    throw new Error(regJson?.message || `${entry.file.name}: Could not verify uploaded asset.`);
  }

  return { supported: true, data: regJson.data };
};

export default function UnifiedProductMediaUploader({
  formData,
  setFormData,
  onUploadStateChange,
  onTrackSessionUpload,
  onRemoveSessionUpload,
  submitError = '',
  onClearSubmitError,
}) {
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [fileErrors, setFileErrors] = useState([]);
  const [statusNotice, setStatusNotice] = useState(null);
  const [uploadedNamesMap, setUploadedNamesMap] = useState({});
  const [failedVideoThumbs, setFailedVideoThumbs] = useState({});

  const fileInputRef = useRef(null);
  const processedFingerprintsRef = useRef(new Set());
  const fingerprintByUrlRef = useRef(new Map());
  const localPreviewUrlsRef = useRef(new Map());
  const activeUploadLockRef = useRef(false);
  const activeXhrRef = useRef(null);

  useEffect(() => {
    if (typeof onUploadStateChange === 'function') {
      onUploadStateChange({ isUploading });
    }
  }, [isUploading, onUploadStateChange]);

  useEffect(() => {
    const localPreviewMap = localPreviewUrlsRef.current;
    return () => {
      if (activeXhrRef.current) {
        try {
          activeXhrRef.current.abort();
        } catch {}
      }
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

  const counts = useMemo(() => {
    const gifCount = dynamicMediaItems.filter((m) => m.mediaType === 'gif').length;
    const mp4Count = dynamicMediaItems.filter((m) => m.mediaType === 'mp4').length;
    return {
      total: staticImages.length + dynamicMediaItems.length,
      images: staticImages.length,
      gif: gifCount,
      mp4: mp4Count,
    };
  }, [staticImages, dynamicMediaItems]);

  const processSelectedFiles = useCallback(
    async (rawFileList) => {
      if (!rawFileList || rawFileList.length === 0) return;
      if (activeUploadLockRef.current) return;

      activeUploadLockRef.current = true;
      setIsUploading(true);
      setUploadProgress(0);
      setFileErrors([]);
      setStatusNotice(null);
      if (onClearSubmitError) onClearSubmitError();

      try {
        const { uploadedEntries, errors } = await uploadMediaFilesBatch({
          files: rawFileList,
          allowGif: true,
          allowVideo: true,
          isDuplicateFingerprint: (fp) => processedFingerprintsRef.current.has(fp),
          onProgress: (pct) => setUploadProgress(pct),
          onStatusLabel: (label) => setProgressLabel(label),
          onRegisterXhr: (xhr) => {
            activeXhrRef.current = xhr;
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
            const cat =
              asset.mediaCategory ||
              (asset.mediaType === 'mp4' ? 'mp4' : asset.mediaType === 'gif' ? 'gif' : 'image');
            if (cat === 'mp4' || cat === 'gif') {
              addedDynamicItems.push({ url, mediaType: cat });
            } else {
              addedStaticUrls.push(url);
            }
          }

          setUploadedNamesMap((prev) => ({ ...prev, ...newNameMap }));

          setFormData((prev) => {
            // Preserve existing static images & thumbnail first; append newly uploaded images in exact order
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

            // Preserve existing GIF/MP4 items in order; append newly uploaded GIF/MP4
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

        setFileErrors(errors);
        if (errors.length > 0 && uploadedAssets.length > 0) {
          setStatusNotice({
            type: 'warning',
            text: `${uploadedAssets.length} uploaded, ${errors.length} failed.`,
          });
        } else if (errors.length > 0) {
          setStatusNotice({
            type: 'error',
            text:
              uploadedAssets.length === 0 && errors.length > 0
                ? errors.length === 1
                  ? 'Upload failed (1 file error).'
                  : `Upload failed (${errors.length} file errors).`
                : 'Upload failed.',
          });
        } else {
          setStatusNotice({
            type: 'success',
            text: `✓ ${uploadedAssets.length} file${uploadedAssets.length > 1 ? 's' : ''} uploaded`,
          });
        }
      } finally {
        activeUploadLockRef.current = false;
        activeXhrRef.current = null;
        setIsUploading(false);
        setProgressLabel('');
        setUploadProgress(0);
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
      }
    },
    [onClearSubmitError, onTrackSessionUpload, setFormData]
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

  const handleRemoveDynamicMedia = (targetIndex) => {
    const removedItem = dynamicMediaItems[targetIndex];
    if (onClearSubmitError) onClearSubmitError();
    if (removedItem?.url) {
      const fp = fingerprintByUrlRef.current.get(removedItem.url);
      if (fp) {
        processedFingerprintsRef.current.delete(fp);
        fingerprintByUrlRef.current.delete(removedItem.url);
      }
      const localPreview = localPreviewUrlsRef.current.get(removedItem.url);
      if (localPreview) {
        try {
          URL.revokeObjectURL(localPreview);
        } catch {}
        localPreviewUrlsRef.current.delete(removedItem.url);
      }
    }
    setFormData((prev) => {
      const nextList = dynamicMediaItems.filter((_, idx) => idx !== targetIndex);
      const nextPrimary = nextList[0] || null;
      return {
        ...prev,
        productGif: nextPrimary ? nextPrimary.url : '',
        productMediaType: nextPrimary ? nextPrimary.mediaType : '',
        productMedia: nextList.slice(1),
      };
    });
    if (removedItem?.url && onRemoveSessionUpload) {
      onRemoveSessionUpload(removedItem.url);
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      processSelectedFiles(e.dataTransfer.files);
    }
  };

  return (
    <div className="unified-media-box" id="unified-product-media-section">
      <div className="unified-media-box__header">
        <label className="admin-form-label unified-media-box__title" htmlFor="unified-media-file-input">
          PRODUCT MEDIA (IMAGES / GIF / MP4) *
        </label>
        <span className="unified-media-box__counts-badge">
          {counts.total > 0 ? `${counts.total} READY` : 'MAIN IMAGE REQUIRED'}
        </span>
      </div>

      {/* Single Unified Dropzone & File Input (iOS Safari, Android & Desktop Compatible) */}
      <div
        className={`unified-media-dropzone ${isDragging ? 'unified-media-dropzone--dragging' : ''} ${
          isUploading ? 'unified-media-dropzone--uploading' : ''
        }`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <input
          id="unified-media-file-input"
          ref={fileInputRef}
          type="file"
          multiple
          disabled={isUploading}
          accept="image/*,video/*,.jpg,.jpeg,.png,.webp,.heic,.heif,.gif,.mp4,.mov"
          className="unified-media-dropzone__input"
          onChange={(e) => {
            const pickedFiles = e.target.files ? Array.from(e.target.files) : [];
            try {
              e.target.value = '';
            } catch {}
            if (pickedFiles.length > 0) {
              processSelectedFiles(pickedFiles);
            }
          }}
        />

        <div className="unified-media-dropzone__content">
          <label
            htmlFor="unified-media-file-input"
            className="unified-media-dropzone__text"
          >
            <strong>{isUploading ? progressLabel || 'Uploading files...' : 'Select or drop product media files'}</strong>
            <span>
              JPG, JPEG, PNG, WEBP, HEIC, HEIF, GIF (max 10MB) &amp; MP4, MOV (max 15MB) • Photos &amp; Files supported
            </span>
          </label>

          <button
            type="button"
            className="unified-media-dropzone__btn"
            disabled={isUploading}
            onClick={() => {
              if (!isUploading && !activeUploadLockRef.current) {
                fileInputRef.current?.click();
              }
            }}
          >
            {isUploading ? `Uploading (${uploadProgress}%)` : 'Upload Files'}
          </button>
        </div>

        {isUploading && (
          <div className="unified-media-progress" aria-label="Upload progress">
            <div
              className="unified-media-progress__bar"
              style={{ width: `${Math.min(100, Math.max(5, uploadProgress))}%` }}
            />
          </div>
        )}
      </div>

      {/* Compact Classified Summary Bar (No Large Previews) */}
      {(counts.total > 0 || statusNotice) && (
        <div
          className={`unified-media-summary ${
            statusNotice?.type === 'warning'
              ? 'unified-media-summary--warning'
              : statusNotice?.type === 'error'
              ? 'unified-media-summary--error'
              : ''
          }`}
          id="unified-media-summary"
        >
          <span className="unified-media-summary__status">
            {statusNotice ? statusNotice.text : `✓ ${counts.total} file${counts.total === 1 ? '' : 's'} attached`}
          </span>
          <div className="unified-media-summary__metrics">
            <span>Images: <strong>{counts.images}</strong></span>
            <span>GIF: <strong>{counts.gif}</strong></span>
            <span>MP4: <strong>{counts.mp4}</strong></span>
          </div>
        </div>
      )}

      {/* Compact File Rows with Small Media Thumbnail Previews */}
      {counts.total > 0 && (
        <ul className="unified-media-list" aria-label="Uploaded product media files">
          {staticImages.map((imgUrl, idx) => {
            const thumbSrc = localPreviewUrlsRef.current.get(imgUrl) || optimizeImageUrl(imgUrl, 120);
            return (
              <li key={`img-${imgUrl}`} className="unified-media-item" data-media-type="image">
                <img
                  src={thumbSrc}
                  alt=""
                  className="unified-media-item__thumb"
                  loading="lazy"
                  decoding="async"
                />
                <span
                  className={`unified-media-item__badge ${
                    idx === 0 ? 'unified-media-item__badge--primary' : 'unified-media-item__badge--image'
                  }`}
                >
                  {idx === 0 ? 'MAIN THUMBNAIL' : `IMAGE #${idx + 1}`}
                </span>
                <span className="unified-media-item__name" title={imgUrl}>
                  {getReadableFilename(imgUrl, uploadedNamesMap)}
                </span>
                <div className="unified-media-item__actions">
                  {idx > 0 && (
                    <button
                      type="button"
                      className="unified-media-item__action-btn"
                      onClick={() => handleSetPrimaryImage(idx)}
                      title="Set as Main Product Thumbnail"
                    >
                      Set Main
                    </button>
                  )}
                  <button
                    type="button"
                    className="unified-media-item__remove-btn"
                    onClick={() => handleRemoveStaticImage(idx)}
                    aria-label={`Remove ${getReadableFilename(imgUrl, uploadedNamesMap)}`}
                    title="Remove file"
                  >
                    ×
                  </button>
                </div>
              </li>
            );
          })}

          {dynamicMediaItems.map((mediaItem, idx) => {
            const isMp4 = mediaItem.mediaType === 'mp4';
            const mp4PosterUrl = isMp4 ? getVideoPosterThumbnailUrl(mediaItem.url) : '';
            const showMp4Poster = Boolean(isMp4 && mp4PosterUrl && !failedVideoThumbs[mediaItem.url]);
            const gifThumbSrc = !isMp4
              ? localPreviewUrlsRef.current.get(mediaItem.url) || mediaItem.url
              : '';

            return (
              <li
                key={`dyn-${mediaItem.url}`}
                className="unified-media-item"
                data-media-type={mediaItem.mediaType}
              >
                {isMp4 ? (
                  showMp4Poster ? (
                    <img
                      src={mp4PosterUrl}
                      alt=""
                      className="unified-media-item__thumb"
                      loading="lazy"
                      decoding="async"
                      onError={() =>
                        setFailedVideoThumbs((prev) => ({ ...prev, [mediaItem.url]: true }))
                      }
                    />
                  ) : (
                    <span
                      className="unified-media-item__thumb unified-media-item__thumb--video-icon"
                      aria-hidden="true"
                      title="MP4 Video"
                    >
                      <svg
                        width="20"
                        height="20"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <rect x="2" y="4" width="20" height="16" rx="3" />
                        <polygon points="10 9 16 12 10 15 10 9" fill="currentColor" stroke="none" />
                      </svg>
                    </span>
                  )
                ) : (
                  <img
                    src={gifThumbSrc}
                    alt=""
                    className="unified-media-item__thumb"
                    loading="lazy"
                    decoding="async"
                  />
                )}
                <span
                  className={`unified-media-item__badge ${
                    isMp4
                      ? 'unified-media-item__badge--mp4'
                      : 'unified-media-item__badge--gif'
                  }`}
                >
                  {isMp4 ? 'MP4' : 'GIF'}
                </span>
                <span className="unified-media-item__name" title={mediaItem.url}>
                  {getReadableFilename(mediaItem.url, uploadedNamesMap)}
                </span>
                <div className="unified-media-item__actions">
                  <button
                    type="button"
                    className="unified-media-item__remove-btn"
                    onClick={() => handleRemoveDynamicMedia(idx)}
                    aria-label={`Remove ${getReadableFilename(mediaItem.url, uploadedNamesMap)}`}
                    title="Remove file"
                  >
                    ×
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Validation / Partial Failure Errors */}
      {(fileErrors.length > 0 || submitError) && (
        <div className="unified-media-errors" id="unified-media-errors" role="alert">
          {submitError && <div className="unified-media-errors__line">⚠️ {submitError}</div>}
          {fileErrors.map((errMsg, idx) => (
            <div key={idx} className="unified-media-errors__line">
              ⚠️ {errMsg}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
