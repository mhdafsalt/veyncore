'use client';

import React, { useState, useRef, useCallback, useEffect } from 'react';
import { API_BASE_URL } from '@/lib/constants';
import {
  isGifUrl,
  isMp4Url,
  isExplicitNonGifUrl,
  isUnsupportedProductMediaUrl,
  getProductMediaType,
} from '@/lib/imageUtils';
import './AdminImageUploader.css';

const MP4_BRANDS = new Set([
  'isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6',
  'mp41', 'mp42', 'avc1', 'hvc1', 'hev1', 'm4v ',
  'f4v ', 'msnv', 'ndas', 'ndsc', 'dash',
]);

const hasGifHeaderBytes = async (file) => {
  try {
    if (!file || typeof file.slice !== 'function') return true;
    const buf = await file.slice(0, 6).arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes.length < 6) return false;
    const sig = String.fromCharCode(...bytes);
    return sig === 'GIF87a' || sig === 'GIF89a';
  } catch {
    return true;
  }
};

const hasMp4HeaderBytes = async (file) => {
  try {
    if (!file || typeof file.slice !== 'function') return true;
    const buf = await file.slice(0, 64).arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes.length < 12) return false;
    const boxSize =
      ((bytes[0] << 24) >>> 0) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3];
    const boxType = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
    if (boxType !== 'ftyp' || boxSize < 12) return false;

    const inspectLimit = Math.min(bytes.length, Math.max(16, boxSize));
    const major = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
    if (MP4_BRANDS.has(major)) return true;

    for (let i = 16; i + 4 <= inspectLimit; i += 4) {
      const brand = String.fromCharCode(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]).toLowerCase();
      if (MP4_BRANDS.has(brand)) return true;
    }
    return false;
  } catch {
    return true;
  }
};

/**
 * AdminImageUploader Component
 * Provides complete support for both:
 * 1. File Upload (Native drag-and-drop or device file chooser with instant upload)
 * 2. URL Upload (Direct image URL input)
 * Optionally restricts strictly to animated GIF uploads when acceptGifOnly={true}.
 */
export default function AdminImageUploader({
  label = 'IMAGE',
  value = '',
  onChange,
  aspectRatio = '16/9',
  placeholder = 'https://... or /images/...',
  required = false,
  helpText = '',
  onRemove = null,
  acceptGifOnly = false,
  acceptProductMedia = false,
  mediaType = '',
  onValidationStateChange = null,
  compactPreview = false,
  previewBadgeText = 'HERO SLIDE',
  previewObjectFit = 'cover',
  allowReplace = false,
  onUploadComplete = null,
  uploadContext = '',
  maxFileSizeBytes = null,
}) {
  const allowMp4 = Boolean(acceptProductMedia);
  const isRestrictedMedia = Boolean(acceptGifOnly || acceptProductMedia);
  const isHeroUpload = uploadContext === 'hero';
  const effectiveMaxImageBytes =
    Number(maxFileSizeBytes) > 0
      ? Number(maxFileSizeBytes)
      : isHeroUpload
      ? 10 * 1024 * 1024
      : 15 * 1024 * 1024;
  const effectiveMaxImageLabel = `${Math.round(effectiveMaxImageBytes / (1024 * 1024))} MB`;
  const resolvedPreviewType = isRestrictedMedia ? getProductMediaType(value, mediaType) : '';

  // Modes: 'file' | 'url'
  const [mode, setMode] = useState('file');
  const [urlDraft, setUrlDraft] = useState(value || '');
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const [uploadSuccess, setUploadSuccess] = useState(false);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef(null);
  const verifiedUrlsRef = useRef(new Set());
  const verifyTimerRef = useRef(null);
  const verifyAbortRef = useRef(null);
  const onValidationRef = useRef(onValidationStateChange);
  const uploadFileRef = useRef(null);
  onValidationRef.current = onValidationStateChange;

  const notifyValidation = useCallback((state) => {
    if (typeof onValidationRef.current === 'function') {
      onValidationRef.current(state);
    }
  }, []);

  useEffect(() => {
    setUrlDraft(value || '');
    if (verifyTimerRef.current) {
      clearTimeout(verifyTimerRef.current);
      verifyTimerRef.current = null;
    }
    if (verifyAbortRef.current) {
      verifyAbortRef.current.abort();
      verifyAbortRef.current = null;
    }
    setIsVerifying(false);
    setUploadError(null);
    if (value && typeof value === 'string') {
      verifiedUrlsRef.current.add(value.trim());
    }
    notifyValidation({ isValid: true, isVerifying: false, error: null });
  }, [value, notifyValidation]);

  useEffect(() => {
    return () => {
      if (verifyTimerRef.current) clearTimeout(verifyTimerRef.current);
      if (verifyAbortRef.current) verifyAbortRef.current.abort();
    };
  }, []);

  // Get Auth Token from local storage
  const getAuthToken = () => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('veyncore_token') || '';
    }
    return '';
  };

  // Perform upload to Express backend /api/upload
  const uploadFile = async (file) => {
    if (!file) return;

    let detectedUploadMediaType = '';
    if (isRestrictedMedia) {
      const lowerName = String(file.name || '').toLowerCase();
      const mime = String(file.type || '').toLowerCase();

      if (allowMp4) {
        const isGifCandidate = lowerName.endsWith('.gif') && (!mime || mime === 'image/gif');
        const isMp4Candidate =
          lowerName.endsWith('.mp4') &&
          (!mime || mime === 'video/mp4' || mime === 'application/mp4');

        if (!isGifCandidate && !isMp4Candidate) {
          setUploadError(
            'Invalid file format. Only animated GIF (.gif) or MP4 video (.mp4) files are accepted in Product Media.'
          );
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }

        if (isGifCandidate) {
          const validMagic = await hasGifHeaderBytes(file);
          if (!validMagic) {
            setUploadError('Selected file is not a valid GIF image (invalid GIF signature).');
            if (fileInputRef.current) fileInputRef.current.value = '';
            return;
          }
          if (file.size > 15 * 1024 * 1024) {
            setUploadError('GIF size exceeds the 15MB limit. Please choose a smaller GIF.');
            if (fileInputRef.current) fileInputRef.current.value = '';
            return;
          }
          detectedUploadMediaType = 'gif';
        } else {
          const validMp4 = await hasMp4HeaderBytes(file);
          if (!validMp4) {
            setUploadError('Selected file is not a valid MP4 video (corrupted or unsupported container).');
            if (fileInputRef.current) fileInputRef.current.value = '';
            return;
          }
          if (file.size > 50 * 1024 * 1024) {
            setUploadError('MP4 video size exceeds the 50MB limit. Please choose a smaller video.');
            if (fileInputRef.current) fileInputRef.current.value = '';
            return;
          }
          detectedUploadMediaType = 'mp4';
        }
      } else {
        if (!lowerName.endsWith('.gif') || (mime && mime !== 'image/gif')) {
          setUploadError('Invalid file format. Only animated or static GIF (.gif) files are accepted in this field.');
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }

        const validMagic = await hasGifHeaderBytes(file);
        if (!validMagic) {
          setUploadError('Selected file is not a valid GIF image (invalid GIF signature). Static images are not accepted.');
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }

        if (file.size > 15 * 1024 * 1024) {
          setUploadError('GIF size exceeds the 15MB limit. Please choose a smaller GIF.');
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }
        detectedUploadMediaType = 'gif';
      }
    } else {
      const lowerName = String(file.name || '').toLowerCase();
      const mime = String(file.type || '').toLowerCase();
      const hasAllowedExt = /\.(jpe?g|png|webp|gif|svg|avif)$/i.test(lowerName);
      const isValidImageMime = mime ? mime.startsWith('image/') : hasAllowedExt;

      // Check file type
      if (!isValidImageMime || (isHeroUpload && !hasAllowedExt)) {
        setUploadError('Please select a valid image file (JPG, PNG, WEBP, GIF, SVG, AVIF).');
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }

      // Check file size (10 MB max for Hero Section images; 15 MB default otherwise)
      if (file.size > effectiveMaxImageBytes) {
        setUploadError(
          isHeroUpload
            ? 'Image size must not exceed 10 MB.'
            : `Image size exceeds ${effectiveMaxImageLabel} limit. Please choose a smaller file.`
        );
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }
    }

    try {
      setIsUploading(true);
      setUploadError(null);
      setUploadSuccess(false);

      const token = getAuthToken();

      if (isHeroUpload) {
        const isGifHero =
          String(file.name || '').toLowerCase().endsWith('.gif') ||
          String(file.type || '').toLowerCase() === 'image/gif';
        let uploadedData = null;

        // Try direct browser-to-Cloudinary upload first so 5 MB - 10 MB Hero images bypass serverless body limits with original quality intact
        try {
          const sigRes = await fetch(`${API_BASE_URL}/api/upload/cloudinary-signature`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              originalName: file.name || 'hero-image.jpg',
              mediaCategory: isGifHero ? 'gif' : 'image',
              size: file.size,
              uploadContext: 'hero',
            }),
          });
          const sigJson = await sigRes.json().catch(() => ({}));
          if (!sigRes.ok) {
            throw new Error(sigJson.message || 'Server rejected Hero image upload.');
          }

          if (sigJson?.directUploadSupported && sigJson?.uploadUrl && sigJson?.fields) {
            const cloudForm = new FormData();
            Object.entries(sigJson.fields).forEach(([k, v]) => {
              cloudForm.append(k, String(v));
            });
            cloudForm.append('file', file);

            const cloudRes = await fetch(sigJson.uploadUrl, {
              method: 'POST',
              body: cloudForm,
            });
            const cloudJson = await cloudRes.json().catch(() => ({}));
            if (!cloudRes.ok || !cloudJson?.secure_url) {
              const cloudErrMsg = String(cloudJson?.error?.message || '');
              if (/file size too large/i.test(cloudErrMsg) || /10485760/.test(cloudErrMsg)) {
                throw new Error('Image size must not exceed 10 MB.');
              }
              throw new Error(cloudErrMsg || 'Failed to upload Hero image to cloud storage.');
            }

            const regRes = await fetch(`${API_BASE_URL}/api/upload/register-cloudinary`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
              },
              body: JSON.stringify({
                public_id: cloudJson.public_id,
                version: cloudJson.version,
                signature: cloudJson.signature,
                secure_url: cloudJson.secure_url,
                format: cloudJson.format,
                resource_type: cloudJson.resource_type,
                bytes: cloudJson.bytes,
                pages: cloudJson.pages,
                originalName: file.name || 'hero-image.jpg',
                mediaCategory: isGifHero ? 'gif' : 'image',
                uploadContext: 'hero',
              }),
            });
            const regJson = await regRes.json().catch(() => ({}));
            if (!regRes.ok || !regJson?.success || !regJson?.data?.url) {
              throw new Error(regJson.message || 'Failed to verify uploaded Hero image.');
            }
            uploadedData = regJson.data;
          }
        } catch (directErr) {
          // Propagate explicit validation / size errors immediately without falling through
          if (
            directErr?.message &&
            !/Failed to fetch|NetworkError/i.test(directErr.message)
          ) {
            throw directErr;
          }
        }

        if (!uploadedData) {
          const heroFormData = new FormData();
          heroFormData.append('image', file);
          const heroRes = await fetch(`${API_BASE_URL}/api/upload/hero-image`, {
            method: 'POST',
            headers: {
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: heroFormData,
          });
          const heroJson = await heroRes.json().catch(() => ({}));
          if (!heroRes.ok || !heroJson?.success || !heroJson?.data?.url) {
            throw new Error(
              heroRes.status === 413
                ? heroJson.message || 'Image size must not exceed 10 MB.'
                : heroJson.message || 'Server rejected Hero image upload.'
            );
          }
          uploadedData = heroJson.data;
        }

        setUploadError(null);
        if (typeof onUploadComplete === 'function') {
          onUploadComplete(uploadedData.url, uploadedData.mediaType || '');
        }
        onChange(uploadedData.url, uploadedData.mediaType || '');
        setUploadSuccess(true);
        setTimeout(() => setUploadSuccess(false), 3000);
        return;
      }

      const formData = new FormData();
      formData.append('image', file);

      const uploadEndpoint = allowMp4
        ? `${API_BASE_URL}/api/upload?productMediaOnly=true`
        : acceptGifOnly
        ? `${API_BASE_URL}/api/upload?gifOnly=true`
        : `${API_BASE_URL}/api/upload`;

      const res = await fetch(uploadEndpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      });

      const json = await res.json();

      if (res.ok && json.success && json.data?.url) {
        const finalType = json.data.mediaType || detectedUploadMediaType || getProductMediaType(json.data.url);
        if (isRestrictedMedia) {
          verifiedUrlsRef.current.add(json.data.url);
          notifyValidation({ isValid: true, isVerifying: false, error: null });
        }
        setUploadError(null);
        if (typeof onUploadComplete === 'function') {
          onUploadComplete(json.data.url, finalType);
        }
        onChange(json.data.url, finalType);
        setUploadSuccess(true);
        setTimeout(() => setUploadSuccess(false), 3000);
      } else {
        throw new Error(json.message || 'Server rejected file upload.');
      }
    } catch (err) {
      if (isRestrictedMedia || isHeroUpload) {
        setUploadError(err.message || 'Image upload failed. Please check the file and try again.');
        if (fileInputRef.current) fileInputRef.current.value = '';
      } else {
        console.warn('[AdminImageUploader] Upload failed, converting to data URI fallback:', err);
        // Fallback: convert file to local data URL so admin is never blocked
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            onChange(reader.result);
            setUploadSuccess(true);
            setTimeout(() => setUploadSuccess(false), 3000);
          }
        };
        reader.readAsDataURL(file);
        setUploadError(err.message || 'Upload error. Converted to direct media format.');
      }
    } finally {
      setIsUploading(false);
    }
  };
  uploadFileRef.current = uploadFile;

  // Drag and Drop handlers
  const handleDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);

      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        uploadFileRef.current?.(e.dataTransfer.files[0]);
      }
    },
    []
  );

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      uploadFile(e.target.files[0]);
    }
  };

  const handleCopyUrl = () => {
    if (!value) return;
    navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleClear = () => {
    if (verifyTimerRef.current) clearTimeout(verifyTimerRef.current);
    if (verifyAbortRef.current) verifyAbortRef.current.abort();
    setIsVerifying(false);
    onChange('');
    setUrlDraft('');
    setUploadError(null);
    setUploadSuccess(false);
    notifyValidation({ isValid: true, isVerifying: false, error: null });
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleRemovePreview = () => {
    if (verifyTimerRef.current) clearTimeout(verifyTimerRef.current);
    if (verifyAbortRef.current) verifyAbortRef.current.abort();
    setIsVerifying(false);
    setUrlDraft('');
    setUploadError(null);
    setUploadSuccess(false);
    notifyValidation({ isValid: true, isVerifying: false, error: null });
    if (onRemove) {
      onRemove();
    } else {
      handleClear();
    }
  };

  const handleRestoreSavedGif = () => {
    if (verifyTimerRef.current) clearTimeout(verifyTimerRef.current);
    if (verifyAbortRef.current) verifyAbortRef.current.abort();
    setIsVerifying(false);
    setUrlDraft(value || '');
    setUploadError(null);
    notifyValidation({ isValid: true, isVerifying: false, error: null });
  };

  const verifyManualGifUrl = async (rawStr) => {
    const trimmed = String(rawStr || '').trim();

    if (verifyAbortRef.current) {
      verifyAbortRef.current.abort();
      verifyAbortRef.current = null;
    }

    if (!trimmed) {
      setIsVerifying(false);
      setUploadError(null);
      notifyValidation({ isValid: true, isVerifying: false, error: null });
      onChange('', '');
      return;
    }

    const isExplicitInvalid = allowMp4
      ? isUnsupportedProductMediaUrl(trimmed)
      : isExplicitNonGifUrl(trimmed);

    if (isExplicitInvalid) {
      const msg = allowMp4
        ? 'Only GIF (.gif) or MP4 (.mp4) media are accepted in Product Media. JPG, PNG, WEBP, WebM, and other formats are not supported.'
        : 'Only GIF images (.gif) are accepted in the Product GIF field. Video formats (MP4/WebM) and static images (JPG/PNG/WEBP) are not supported.';
      setIsVerifying(false);
      setUploadError(msg);
      notifyValidation({ isValid: false, isVerifying: false, error: msg });
      return;
    }

    if (trimmed.startsWith('data:')) {
      if (/^data:image\/gif(?:;charset=[^;,]+)?;base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
        setIsVerifying(false);
        setUploadError(null);
        notifyValidation({ isValid: true, isVerifying: false, error: null });
        onChange(trimmed, 'gif');
        return;
      }
      if (allowMp4 && /^data:video\/mp4(?:;charset=[^;,]+)?;base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
        setIsVerifying(false);
        setUploadError(null);
        notifyValidation({ isValid: true, isVerifying: false, error: null });
        onChange(trimmed, 'mp4');
        return;
      }
      const msg = allowMp4
        ? 'Invalid media data URI. Only GIF or MP4 base64 data URIs are supported.'
        : 'Invalid GIF data URI. Only image/gif base64 data URIs are supported.';
      setIsVerifying(false);
      setUploadError(msg);
      notifyValidation({ isValid: false, isVerifying: false, error: msg });
      return;
    }

    if (verifiedUrlsRef.current.has(trimmed)) {
      setIsVerifying(false);
      setUploadError(null);
      notifyValidation({ isValid: true, isVerifying: false, error: null });
      onChange(trimmed, getProductMediaType(trimmed));
      return;
    }

    if (trimmed.startsWith('/')) {
      if (isGifUrl(trimmed) || (allowMp4 && isMp4Url(trimmed))) {
        verifiedUrlsRef.current.add(trimmed);
        setIsVerifying(false);
        setUploadError(null);
        notifyValidation({ isValid: true, isVerifying: false, error: null });
        onChange(trimmed, isMp4Url(trimmed) ? 'mp4' : 'gif');
        return;
      }
      const msg = allowMp4
        ? 'Invalid local media path. Only .gif or .mp4 files are accepted.'
        : 'Invalid local GIF path. Only .gif files are accepted in the Product GIF field.';
      setIsVerifying(false);
      setUploadError(msg);
      notifyValidation({ isValid: false, isVerifying: false, error: msg });
      return;
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(trimmed);
    } catch {
      const msg = allowMp4 ? 'Please enter a valid https:// GIF or MP4 URL.' : 'Please enter a valid https:// GIF URL.';
      setIsVerifying(false);
      setUploadError(msg);
      notifyValidation({ isValid: false, isVerifying: false, error: msg });
      return;
    }

    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      const msg = allowMp4 ? 'Only HTTP/HTTPS GIF or MP4 URLs are supported.' : 'Only HTTP/HTTPS GIF URLs are supported.';
      setIsVerifying(false);
      setUploadError(msg);
      notifyValidation({ isValid: false, isVerifying: false, error: msg });
      return;
    }

    const abortController = new AbortController();
    verifyAbortRef.current = abortController;
    setIsVerifying(true);
    setUploadError(null);
    notifyValidation({ isValid: false, isVerifying: true, error: null });

    try {
      const token = getAuthToken();
      const verifyEndpoint = allowMp4
        ? `${API_BASE_URL}/api/upload/verify-media-url`
        : `${API_BASE_URL}/api/upload/verify-gif-url`;
      const res = await fetch(verifyEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ url: trimmed }),
        signal: abortController.signal,
      });

      if (abortController.signal.aborted) return;

      if (res.status === 404 || res.status === 405) {
        if (isGifUrl(trimmed) || (allowMp4 && isMp4Url(trimmed))) {
          verifiedUrlsRef.current.add(trimmed);
          setIsVerifying(false);
          setUploadError(null);
          notifyValidation({ isValid: true, isVerifying: false, error: null });
          onChange(trimmed, isMp4Url(trimmed) ? 'mp4' : 'gif');
          return;
        }
        const msg = allowMp4
          ? 'Invalid media URL. Only verified GIF or MP4 URLs are accepted.'
          : 'Invalid GIF URL. Only verified GIF image URLs are accepted in the Product GIF field.';
        setIsVerifying(false);
        setUploadError(msg);
        notifyValidation({ isValid: false, isVerifying: false, error: msg });
        return;
      }

      const json = await res.json().catch(() => ({}));
      if (res.ok && json.valid) {
        const verifiedUrl = json.url || trimmed;
        const verifiedType = json.mediaType || json.format || getProductMediaType(verifiedUrl);
        verifiedUrlsRef.current.add(trimmed);
        verifiedUrlsRef.current.add(verifiedUrl);
        setIsVerifying(false);
        setUploadError(null);
        notifyValidation({ isValid: true, isVerifying: false, error: null });
        onChange(verifiedUrl, verifiedType);
        setUploadSuccess(true);
        setTimeout(() => setUploadSuccess(false), 3000);
      } else {
        const msg = json.message || 'URL could not be verified as a supported GIF or MP4.';
        setIsVerifying(false);
        setUploadError(msg);
        notifyValidation({ isValid: false, isVerifying: false, error: msg });
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      const msg = 'Could not verify media URL right now. Check the link and try again.';
      setIsVerifying(false);
      setUploadError(msg);
      notifyValidation({ isValid: false, isVerifying: false, error: msg });
    }
  };

  const handleReplaceGifClick = () => {
    setMode('file');
    setUploadError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleUrlInputChange = (e) => {
    const nextVal = e.target.value;
    setUrlDraft(nextVal);
    if (!isRestrictedMedia) {
      onChange(nextVal);
      return;
    }

    const trimmed = nextVal.trim();
    if (verifyTimerRef.current) {
      clearTimeout(verifyTimerRef.current);
      verifyTimerRef.current = null;
    }

    if (!trimmed) {
      if (verifyAbortRef.current) verifyAbortRef.current.abort();
      setIsVerifying(false);
      setUploadError(null);
      notifyValidation({ isValid: true, isVerifying: false, error: null });
      onChange('', '');
      return;
    }

    const isExplicitInvalid = allowMp4
      ? isUnsupportedProductMediaUrl(trimmed)
      : isExplicitNonGifUrl(trimmed);

    if (isExplicitInvalid) {
      const msg = allowMp4
        ? 'Only GIF (.gif) or MP4 (.mp4) media are accepted in Product Media. JPG, PNG, WEBP, WebM, and other formats are not supported.'
        : 'Only GIF images (.gif) are accepted in the Product GIF field. Video formats (MP4/WebM) and static images (JPG/PNG/WEBP) are not supported.';
      setIsVerifying(false);
      setUploadError(msg);
      notifyValidation({ isValid: false, isVerifying: false, error: msg });
      return;
    }

    setUploadError(null);
    notifyValidation({ isValid: false, isVerifying: true, error: null });
    verifyTimerRef.current = setTimeout(() => {
      verifyManualGifUrl(trimmed);
    }, 350);
  };

  const handleUrlBlur = () => {
    if (!isRestrictedMedia) return;
    if (verifyTimerRef.current) {
      clearTimeout(verifyTimerRef.current);
      verifyTimerRef.current = null;
    }
    const trimmed = String(urlDraft || '').trim();
    if (!trimmed) return;
    if (!verifiedUrlsRef.current.has(trimmed)) {
      verifyManualGifUrl(trimmed);
    }
  };

  return (
    <div className="admin-uploader">
      <input
        ref={fileInputRef}
        type="file"
        accept={
          allowMp4
            ? 'image/gif,.gif,video/mp4,.mp4'
            : acceptGifOnly
            ? 'image/gif,.gif'
            : '.jpg,.jpeg,.png,.webp,.gif,.svg,.avif,image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/avif'
        }
        className="admin-uploader__file-input"
        onChange={handleFileChange}
      />

      {/* Top Header with Label & Dual-Mode Toggle */}
      <div className="admin-uploader__header">
        <label className="admin-uploader__label">
          {label}
          {required && !String(label || '').trim().endsWith('*') && (
            <span className="admin-uploader__required">*</span>
          )}
        </label>

        {/* High-visibility Mode Switcher */}
        <div className="admin-uploader__tabs" role="tablist">
          <button
            type="button"
            className={`admin-uploader__tab ${mode === 'file' ? 'admin-uploader__tab--active' : ''}`}
            onClick={() => setMode('file')}
            aria-selected={mode === 'file'}
          >
            <span className="admin-uploader__tab-icon">📁</span>
            <span>{allowMp4 ? 'Upload GIF / MP4' : acceptGifOnly ? 'Upload GIF File' : 'Upload File'}</span>
          </button>
          <button
            type="button"
            className={`admin-uploader__tab ${mode === 'url' ? 'admin-uploader__tab--active' : ''}`}
            onClick={() => setMode('url')}
            aria-selected={mode === 'url'}
          >
            <span className="admin-uploader__tab-icon">🔗</span>
            <span>{allowMp4 ? 'Media URL' : acceptGifOnly ? 'GIF URL' : 'Image URL'}</span>
          </button>
        </div>
      </div>

      {/* Mode 1: Drag & Drop File Upload */}
      {mode === 'file' && (
        <div className="admin-uploader__dropzone-wrap">
          <div
            className={`admin-uploader__dropzone ${
              isDragging ? 'admin-uploader__dropzone--dragging' : ''
            } ${isUploading ? 'admin-uploader__dropzone--disabled' : ''}`}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => !isUploading && fileInputRef.current?.click()}
          >
            {isUploading ? (
              <div className="admin-uploader__loading">
                <div className="admin-uploader__spinner" />
                <span className="admin-uploader__loading-text">
                  {allowMp4
                    ? 'Uploading media file to server...'
                    : acceptGifOnly
                    ? 'Uploading GIF file to server...'
                    : 'Uploading image file to server...'}
                </span>
              </div>
            ) : (
              <>
                <svg
                  className="admin-uploader__drop-icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                <div className="admin-uploader__drop-title">
                  {allowMp4 ? (
                    <>
                      Upload GIF or MP4 Video or <span className="admin-uploader__drop-browse">Browse Device</span>
                    </>
                  ) : acceptGifOnly ? (
                    <>
                      Upload GIF File or <span className="admin-uploader__drop-browse">Browse Device</span>
                    </>
                  ) : (
                    <>
                      Choose image file or <span className="admin-uploader__drop-browse">Browse Device</span>
                    </>
                  )}
                </div>
                <div className="admin-uploader__drop-hint">
                  {allowMp4
                    ? 'Drag & drop animated GIF (.gif, Max 15MB) or MP4 video (.mp4, Max 50MB)'
                    : acceptGifOnly
                    ? 'Drag & drop animated GIF (.gif, Max 15MB)'
                    : `Drag & drop JPG, PNG, WEBP, GIF, SVG, AVIF (Max ${effectiveMaxImageLabel})`}
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            className="admin-uploader__switch-hint-btn"
            onClick={() => setMode('url')}
          >
            {allowMp4
              ? 'Or paste GIF or MP4 URL directly →'
              : acceptGifOnly
              ? 'Or paste GIF URL directly →'
              : 'Or paste image URL directly →'}
          </button>
        </div>
      )}

      {/* Mode 2: Direct URL Input */}
      {mode === 'url' && (
        <div className="admin-uploader__url-wrap">
          <div className="admin-uploader__url-box">
            <input
              type="text"
              className="admin-uploader__url-input"
              value={isRestrictedMedia ? urlDraft : (value || '')}
              onChange={handleUrlInputChange}
              onBlur={handleUrlBlur}
              placeholder={placeholder}
              required={required && !value}
            />
            {(isRestrictedMedia ? urlDraft : value) && (
              <button
                type="button"
                className="admin-uploader__url-clear"
                onClick={handleClear}
                title="Clear input"
              >
                ✕
              </button>
            )}
          </div>

          <button
            type="button"
            className="admin-uploader__switch-hint-btn"
            onClick={() => setMode('file')}
          >
            {allowMp4
              ? 'Or upload a GIF or MP4 file from your device instead →'
              : acceptGifOnly
              ? 'Or upload a GIF file from your device instead →'
              : 'Or upload a file from your device instead →'}
          </button>
        </div>
      )}

      {/* Upload Feedback Alerts */}
      {isVerifying && (
        <div className="admin-uploader__help" style={{ color: '#0369a1', fontWeight: 600 }}>
          {allowMp4 ? 'Verifying media URL format...' : 'Verifying GIF URL format...'}
        </div>
      )}

      {uploadSuccess && (
        <div className="admin-uploader__success">
          <span>✓</span>
          <span>
            {allowMp4
              ? 'Product media verified and linked successfully.'
              : acceptGifOnly
              ? 'Animated GIF verified and linked successfully.'
              : 'Image file uploaded and linked successfully.'}
          </span>
        </div>
      )}

      {uploadError && (
        <div className="admin-uploader__error" role="alert">
          <span>⚠️</span>
          <span>{uploadError}</span>
          {isRestrictedMedia && value && urlDraft && urlDraft.trim() !== value && (
            <button
              type="button"
              onClick={handleRestoreSavedGif}
              style={{
                marginLeft: 'auto',
                background: 'none',
                border: '1px solid #fca5a5',
                borderRadius: '4px',
                color: '#991b1b',
                fontSize: '11px',
                fontWeight: 700,
                padding: '2px 7px',
                cursor: 'pointer',
              }}
            >
              Restore Saved Media
            </button>
          )}
        </div>
      )}

      {/* Live Image / Animated GIF / MP4 Video Preview Container */}
      {value && compactPreview ? (
        <div className="admin-uploader__compact-wrap">
          <div className="admin-uploader__compact-summary">
            <span>✓ 1 image attached</span>
            <span className="admin-uploader__compact-meta">Ready</span>
          </div>

          <div className="admin-uploader__compact-item">
            <img
              key={value}
              src={value}
              alt="Uploaded Preview"
              className="admin-uploader__compact-thumb"
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = '/images/products/artic-blue-wide.jpg';
              }}
            />

            <span className="admin-uploader__compact-badge">{previewBadgeText}</span>

            <span className="admin-uploader__compact-name" title={value}>
              {(() => {
                const raw = String(value || '').trim();
                if (raw.startsWith('data:')) return 'Uploaded local image';
                const clean = raw.split('?')[0].split('#')[0];
                const lastPart = clean.split('/').filter(Boolean).pop();
                return lastPart || raw;
              })()}
            </span>

            <div className="admin-uploader__compact-actions">
              <a
                href={value}
                target="_blank"
                rel="noreferrer"
                className="admin-uploader__compact-action-btn"
                title="Open full image in new tab"
              >
                Open ↗
              </a>
              <button
                type="button"
                className="admin-uploader__compact-remove-btn"
                onClick={handleRemovePreview}
                title="Remove image"
                aria-label="Remove uploaded image"
              >
                ×
              </button>
            </div>
          </div>
        </div>
      ) : value ? (
        <div className="admin-uploader__preview-wrapper">
          <div
            className={`admin-uploader__preview-img-container ${
              aspectRatio === '9/16' || aspectRatio === '3/4'
                ? 'admin-uploader__preview-img-container--portrait'
                : ''
            }`}
            style={
              aspectRatio &&
              aspectRatio !== 'auto' &&
              aspectRatio !== '9/16' &&
              aspectRatio !== '3/4'
                ? { aspectRatio }
                : undefined
            }
          >
            {isRestrictedMedia && (
              <span className="admin-uploader__gif-badge">
                {resolvedPreviewType === 'mp4' ? 'MP4 VIDEO' : 'ANIMATED GIF'}
              </span>
            )}
            {resolvedPreviewType === 'mp4' ? (
              <video
                key={value}
                src={value}
                controls
                muted
                loop
                playsInline
                preload="metadata"
                className="admin-uploader__preview-img"
                onError={() => {
                  setUploadError('Unable to load MP4 video preview. Please check the file or video URL.');
                }}
              />
            ) : (
              <img
                key={value}
                src={value}
                alt={isRestrictedMedia ? 'Product Media Preview' : 'Preview'}
                className={`admin-uploader__preview-img ${
                  aspectRatio === '9/16'
                    ? 'admin-uploader__preview-img--portrait'
                    : aspectRatio === '3/4'
                    ? 'admin-uploader__preview-img--portrait-3-4'
                    : ''
                }`}
                style={previewObjectFit && previewObjectFit !== 'cover' ? { objectFit: previewObjectFit } : undefined}
                onError={(e) => {
                  if (isRestrictedMedia) {
                    setUploadError('Unable to load GIF preview. Please check the file or URL.');
                  } else {
                    e.target.onerror = null;
                    e.target.src = '/images/products/artic-blue-wide.jpg';
                  }
                }}
              />
            )}
          </div>

          <div className="admin-uploader__preview-toolbar">
            <span className="admin-uploader__preview-path" title={value}>
              {value}
            </span>

            <div className="admin-uploader__preview-actions">
              {(isRestrictedMedia || allowReplace) && (
                <button
                  type="button"
                  className="admin-uploader__preview-btn"
                  onClick={handleReplaceGifClick}
                  title={
                    isRestrictedMedia
                      ? allowMp4
                        ? 'Replace existing media'
                        : 'Replace existing GIF'
                      : 'Replace image'
                  }
                >
                  {isRestrictedMedia
                    ? allowMp4
                      ? 'Replace Media'
                      : 'Replace GIF'
                    : 'Replace'}
                </button>
              )}

              <button
                type="button"
                className="admin-uploader__preview-btn"
                onClick={handleCopyUrl}
                title="Copy URL to clipboard"
              >
                {copied ? '✓ Copied' : 'Copy URL'}
              </button>

              <a
                href={value}
                target="_blank"
                rel="noreferrer"
                className="admin-uploader__preview-btn"
                title="Open full media in new tab"
              >
                Open ↗
              </a>

              <button
                type="button"
                className="admin-uploader__preview-btn admin-uploader__preview-btn--danger"
                onClick={handleRemovePreview}
                title={allowMp4 ? 'Remove Media' : acceptGifOnly ? 'Remove GIF' : 'Remove image'}
              >
                {allowMp4 ? '✕ Remove Media' : acceptGifOnly ? '✕ Remove GIF' : '✕ Remove'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {helpText && <div className="admin-uploader__help">{helpText}</div>}
    </div>
  );
}
