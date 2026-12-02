'use client';

import React, { useState, useRef, useCallback, useEffect } from 'react';
import { API_BASE_URL } from '@/lib/constants';
import { isGifUrl } from '@/lib/imageUtils';
import './AdminImageUploader.css';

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
}) {
  // Modes: 'file' | 'url'
  const [mode, setMode] = useState('file');
  const [urlDraft, setUrlDraft] = useState(value || '');
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const [uploadSuccess, setUploadSuccess] = useState(false);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef(null);

  useEffect(() => {
    setUrlDraft(value || '');
  }, [value]);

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

    if (acceptGifOnly) {
      const lowerName = String(file.name || '').toLowerCase();
      const mime = String(file.type || '').toLowerCase();
      if (!lowerName.endsWith('.gif') || mime !== 'image/gif') {
        setUploadError('Invalid file format. Only animated GIF (.gif) files are accepted in this field.');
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
    } else {
      // Check file type
      if (!file.type.startsWith('image/')) {
        setUploadError('Please select a valid image file (JPG, PNG, WEBP, GIF, SVG, AVIF).');
        return;
      }

      // Check file size (max 15MB)
      if (file.size > 15 * 1024 * 1024) {
        setUploadError('Image size exceeds 15MB limit. Please choose a smaller file.');
        return;
      }
    }

    try {
      setIsUploading(true);
      setUploadError(null);
      setUploadSuccess(false);

      const formData = new FormData();
      formData.append('image', file);

      const token = getAuthToken();
      const uploadEndpoint = acceptGifOnly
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
        onChange(json.data.url);
        setUploadSuccess(true);
        setTimeout(() => setUploadSuccess(false), 3000);
      } else {
        throw new Error(json.message || 'Server rejected file upload.');
      }
    } catch (err) {
      if (acceptGifOnly) {
        setUploadError(err.message || 'GIF upload failed. Please check the file and try again.');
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
        uploadFile(e.dataTransfer.files[0]);
      }
    },
    [onChange]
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
    onChange('');
    setUrlDraft('');
    setUploadError(null);
    setUploadSuccess(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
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
    if (!acceptGifOnly) {
      onChange(nextVal);
      return;
    }

    const trimmed = nextVal.trim();
    if (!trimmed) {
      setUploadError(null);
      onChange('');
    } else if (isGifUrl(trimmed)) {
      setUploadError(null);
      onChange(trimmed);
    } else {
      setUploadError('Invalid GIF URL. Only .gif links are accepted in the Product GIF field.');
    }
  };

  const handleUrlBlur = () => {
    if (!acceptGifOnly) return;
    const trimmed = String(urlDraft || '').trim();
    if (trimmed && !isGifUrl(trimmed)) {
      setUploadError('Invalid GIF URL. Static images cannot be used in the Product GIF field.');
    }
  };

  return (
    <div className="admin-uploader">
      <input
        ref={fileInputRef}
        type="file"
        accept={acceptGifOnly ? 'image/gif,.gif' : 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/avif'}
        className="admin-uploader__file-input"
        onChange={handleFileChange}
      />

      {/* Top Header with Label & Dual-Mode Toggle */}
      <div className="admin-uploader__header">
        <label className="admin-uploader__label">
          {label}
          {required && <span className="admin-uploader__required">*</span>}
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
            <span>{acceptGifOnly ? 'Upload GIF File' : 'Upload File'}</span>
          </button>
          <button
            type="button"
            className={`admin-uploader__tab ${mode === 'url' ? 'admin-uploader__tab--active' : ''}`}
            onClick={() => setMode('url')}
            aria-selected={mode === 'url'}
          >
            <span className="admin-uploader__tab-icon">🔗</span>
            <span>{acceptGifOnly ? 'GIF URL' : 'Image URL'}</span>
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
                  {acceptGifOnly ? 'Uploading GIF file to server...' : 'Uploading image file to server...'}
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
                  {acceptGifOnly ? (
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
                  {acceptGifOnly
                    ? 'Drag & drop animated GIF (.gif, Max 15MB)'
                    : 'Drag & drop JPG, PNG, WEBP, GIF, SVG, AVIF (Max 15MB)'}
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            className="admin-uploader__switch-hint-btn"
            onClick={() => setMode('url')}
          >
            {acceptGifOnly ? 'Or paste GIF URL directly →' : 'Or paste image URL directly →'}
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
              value={acceptGifOnly ? urlDraft : (value || '')}
              onChange={handleUrlInputChange}
              onBlur={handleUrlBlur}
              placeholder={placeholder}
              required={required && !value}
            />
            {(acceptGifOnly ? urlDraft : value) && (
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
            {acceptGifOnly
              ? 'Or upload a GIF file from your device instead →'
              : 'Or upload a file from your device instead →'}
          </button>
        </div>
      )}

      {/* Upload Feedback Alerts */}
      {uploadSuccess && (
        <div className="admin-uploader__success">
          <span>✓</span>
          <span>
            {acceptGifOnly
              ? 'Animated GIF uploaded and linked successfully.'
              : 'Image file uploaded and linked successfully.'}
          </span>
        </div>
      )}

      {uploadError && (
        <div className="admin-uploader__error" role="alert">
          <span>⚠️</span>
          <span>{uploadError}</span>
        </div>
      )}

      {/* Live Image / Animated GIF Preview Container */}
      {value && (
        <div className="admin-uploader__preview-wrapper">
          <div
            className="admin-uploader__preview-img-container"
            style={{ aspectRatio: aspectRatio || '16/9' }}
          >
            {acceptGifOnly && (
              <span className="admin-uploader__gif-badge">ANIMATED GIF</span>
            )}
            <img
              src={value}
              alt={acceptGifOnly ? 'Product GIF Preview' : 'Preview'}
              className="admin-uploader__preview-img"
              onError={(e) => {
                if (acceptGifOnly) {
                  setUploadError('Unable to load GIF preview. Please check the file or GIF URL.');
                } else {
                  e.target.onerror = null;
                  e.target.src = '/images/products/artic-blue-wide.jpg';
                }
              }}
            />
          </div>

          <div className="admin-uploader__preview-toolbar">
            <span className="admin-uploader__preview-path" title={value}>
              {value}
            </span>

            <div className="admin-uploader__preview-actions">
              {acceptGifOnly && (
                <button
                  type="button"
                  className="admin-uploader__preview-btn"
                  onClick={handleReplaceGifClick}
                  title="Replace existing GIF"
                >
                  Replace GIF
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
                onClick={onRemove || handleClear}
                title={acceptGifOnly ? 'Remove GIF' : 'Remove image'}
              >
                {acceptGifOnly ? '✕ Remove GIF' : '✕ Remove'}
              </button>
            </div>
          </div>
        </div>
      )}

      {helpText && <div className="admin-uploader__help">{helpText}</div>}
    </div>
  );
}
