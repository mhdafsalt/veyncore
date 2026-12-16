'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { API_BASE_URL } from '@/lib/constants';
import DeleteConfirmModal from '../AdminCommon/DeleteConfirmModal';
import './AdminSubscribers.css';

function formatSubscriberDisplay(phoneNumber = '', countryCode = '+91') {
  const cleanPhone = String(phoneNumber || '').trim();
  const cleanCode = String(countryCode || '+91').trim();
  if (cleanCode && cleanPhone.startsWith(cleanCode) && cleanPhone.length > cleanCode.length) {
    return `${cleanCode} ${cleanPhone.slice(cleanCode.length)}`;
  }
  return cleanPhone || '—';
}

function formatSubscriptionDate(rawDate) {
  if (!rawDate) return '—';
  const d = new Date(rawDate);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function buildWhatsAppChatUrl(phoneNumber = '') {
  const digits = String(phoneNumber || '').replace(/\D/g, '');
  return digits ? `https://wa.me/${digits}` : 'https://wa.me/';
}

export default function AdminSubscribers({ token, showToast, onSummaryChange }) {
  const [subscribers, setSubscribers] = useState([]);
  const [summary, setSummary] = useState({ total: 0, active: 0, unsubscribed: 0 });
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    totalFiltered: 0,
    totalPages: 1,
  });

  const [statusFilter, setStatusFilter] = useState('all');
  const [sortOrder, setSortOrder] = useState('newest');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [updatingId, setUpdatingId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const copyTimerRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const fetchSubscribers = useCallback(
    async (targetPage = 1) => {
      const authToken =
        token || (typeof window !== 'undefined' ? localStorage.getItem('veyncore_token') : '');
      if (!authToken) return;

      setLoading(true);
      setErrorMsg('');

      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          limit: '20',
          status: statusFilter,
          sort: sortOrder,
        });
        if (debouncedSearch) {
          params.set('search', debouncedSearch);
        }

        const res = await fetch(`${API_BASE_URL}/api/subscribers?${params.toString()}`, {
          headers: {
            Authorization: `Bearer ${authToken}`,
            'Content-Type': 'application/json',
          },
        });
        const data = await res.json().catch(() => ({}));

        if (res.ok && data.success) {
          const nextSummary = {
            total: data.summary?.total ?? 0,
            active: data.summary?.active ?? 0,
            unsubscribed: data.summary?.unsubscribed ?? 0,
          };
          setSubscribers(Array.isArray(data.subscribers) ? data.subscribers : []);
          setSummary(nextSummary);
          setPagination({
            page: data.pagination?.page ?? targetPage,
            limit: data.pagination?.limit ?? 20,
            totalFiltered: data.pagination?.totalFiltered ?? 0,
            totalPages: data.pagination?.totalPages ?? 1,
          });
          if (typeof onSummaryChange === 'function') {
            onSummaryChange(nextSummary);
          }
        } else {
          setErrorMsg(data.message || 'Could not load subscribers.');
        }
      } catch {
        setErrorMsg('Network error loading subscribers.');
      } finally {
        setLoading(false);
      }
    },
    [token, statusFilter, sortOrder, debouncedSearch, onSummaryChange]
  );

  useEffect(() => {
    fetchSubscribers(1);
  }, [fetchSubscribers]);

  const handleCopyNumber = async (sub) => {
    const value = String(sub.phoneNumber || '').trim();
    if (!value) return;

    try {
      let copied = false;
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try {
          await navigator.clipboard.writeText(value);
          copied = true;
        } catch {
          copied = false;
        }
      }
      if (!copied) {
        const tempInput = document.createElement('input');
        tempInput.value = value;
        tempInput.setAttribute('readonly', '');
        tempInput.style.position = 'fixed';
        tempInput.style.opacity = '0';
        document.body.appendChild(tempInput);
        tempInput.select();
        document.execCommand('copy');
        document.body.removeChild(tempInput);
      }
      setCopiedId(sub._id);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedId(null), 1800);
      showToast?.('Mobile number copied to clipboard', 'success');
    } catch {
      showToast?.('Could not copy mobile number', 'error');
    }
  };

  const handleToggleStatus = async (sub) => {
    const authToken =
      token || (typeof window !== 'undefined' ? localStorage.getItem('veyncore_token') : '');
    if (!authToken || !sub?._id) return;

    const nextStatus = sub.status === 'active' ? 'unsubscribed' : 'active';
    setUpdatingId(sub._id);

    try {
      const res = await fetch(`${API_BASE_URL}/api/subscribers/${sub._id}/status`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        showToast?.(
          nextStatus === 'unsubscribed'
            ? 'Subscriber marked as Unsubscribed'
            : 'Subscriber reactivated',
          'success'
        );
        fetchSubscribers(pagination.page);
      } else {
        showToast?.(data.message || 'Failed to update status', 'error');
      }
    } catch {
      showToast?.('Network error updating subscriber status', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget?._id) return;
    const authToken =
      token || (typeof window !== 'undefined' ? localStorage.getItem('veyncore_token') : '');
    if (!authToken) return;

    setIsDeleting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/subscribers/${deleteTarget._id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        showToast?.('Subscriber removed permanently', 'success');
        setDeleteTarget(null);
        const nextPage =
          subscribers.length === 1 && pagination.page > 1
            ? pagination.page - 1
            : pagination.page;
        fetchSubscribers(nextPage);
      } else {
        showToast?.(data.message || 'Failed to delete subscriber', 'error');
      }
    } catch {
      showToast?.('Network error deleting subscriber', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="admin-view admin-subscribers">
      <div className="admin-view__header">
        <div>
          <h1 className="admin-view__title">WHATSAPP SUBSCRIBERS</h1>
          <p className="admin-view__subtitle">
            Opted-in mobile numbers collected from the VEYNCORE storefront footer for manual WhatsApp drop updates.
          </p>
        </div>
        <div className="admin-view__actions">
          <button
            type="button"
            className="admin-btn admin-btn--outline"
            onClick={() => fetchSubscribers(pagination.page)}
            disabled={loading}
          >
            {loading ? 'Refreshing...' : '↻ Refresh'}
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="admin-kpi-grid admin-subscribers__summary">
        <div className="admin-kpi-card">
          <div className="admin-subscribers__kpi-label">Total Subscribers</div>
          <div className="admin-subscribers__kpi-value">{summary.total}</div>
        </div>
        <div className="admin-kpi-card">
          <div className="admin-subscribers__kpi-label">Active Subscribers</div>
          <div className="admin-subscribers__kpi-value admin-subscribers__kpi-value--active">
            {summary.active}
          </div>
        </div>
        <div className="admin-kpi-card">
          <div className="admin-subscribers__kpi-label">Unsubscribed Numbers</div>
          <div className="admin-subscribers__kpi-value admin-subscribers__kpi-value--muted">
            {summary.unsubscribed}
          </div>
        </div>
      </div>

      {/* Search, Filter & Sort Toolbar */}
      <div className="admin-filters-bar admin-subscribers__toolbar">
        <div className="admin-subscribers__search-wrap">
          <input
            type="search"
            inputMode="numeric"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search mobile number (e.g. 98765...)"
            aria-label="Search subscribers by mobile number"
            className="admin-form-input admin-subscribers__search-input"
          />
          {searchInput && (
            <button
              type="button"
              className="admin-subscribers__clear-btn"
              onClick={() => setSearchInput('')}
              aria-label="Clear search"
            >
              ✕
            </button>
          )}
        </div>

        <div className="admin-subscribers__controls">
          <div className="admin-filter-pills" role="group" aria-label="Filter by status">
            {[
              { id: 'all', label: 'All' },
              { id: 'active', label: 'Active' },
              { id: 'unsubscribed', label: 'Unsubscribed' },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                className={`admin-filter-pill ${
                  statusFilter === pill.id ? 'admin-filter-pill--active' : ''
                }`}
                onClick={() => setStatusFilter(pill.id)}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <select
            className="admin-subscribers__sort-select"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value)}
            aria-label="Sort subscribers"
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
          </select>
        </div>
      </div>

      {errorMsg && (
        <div className="admin-subscribers__error" role="alert">
          {errorMsg}
        </div>
      )}

      {/* Subscribers Table */}
      <div className="admin-card">
        <div className="admin-table-responsive">
          <table className="admin-table admin-subscribers__table">
            <thead>
              <tr>
                <th>SUBSCRIBER NUMBER</th>
                <th>COUNTRY CODE</th>
                <th>SUBSCRIPTION DATE</th>
                <th>SUBSCRIPTION STATUS</th>
                <th>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {loading && subscribers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="admin-subscribers__empty-cell">
                    Loading subscribers...
                  </td>
                </tr>
              ) : subscribers.length > 0 ? (
                subscribers.map((sub) => {
                  const isActive = sub.status === 'active';
                  const isRowBusy = updatingId === sub._id;
                  const formattedNumber = formatSubscriberDisplay(
                    sub.phoneNumber,
                    sub.countryCode
                  );

                  return (
                    <tr key={sub._id}>
                      <td className="admin-subscribers__number-cell">
                        {formattedNumber}
                      </td>
                      <td>{sub.countryCode || '+91'}</td>
                      <td style={{ color: '#64748b' }}>
                        {formatSubscriptionDate(sub.subscribedAt || sub.createdAt)}
                      </td>
                      <td>
                        <span
                          className={`admin-subscribers__status-badge ${
                            isActive
                              ? 'admin-subscribers__status-badge--active'
                              : 'admin-subscribers__status-badge--unsubscribed'
                          }`}
                        >
                          {isActive ? 'Active' : 'Unsubscribed'}
                        </span>
                      </td>
                      <td>
                        <div className="admin-subscribers__actions">
                          <button
                            type="button"
                            className="admin-btn admin-btn--outline admin-btn--xs"
                            onClick={() => handleCopyNumber(sub)}
                          >
                            {copiedId === sub._id ? 'Copied ✓' : 'Copy'}
                          </button>
                          <a
                            href={buildWhatsAppChatUrl(sub.phoneNumber)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="admin-btn admin-btn--outline admin-btn--xs admin-subscribers__wa-btn"
                            title={`Open WhatsApp chat with ${formattedNumber}`}
                          >
                            WhatsApp
                          </a>
                          <button
                            type="button"
                            className="admin-btn admin-btn--outline admin-btn--xs"
                            disabled={isRowBusy}
                            onClick={() => handleToggleStatus(sub)}
                          >
                            {isRowBusy
                              ? 'Updating...'
                              : isActive
                              ? 'Unsubscribe'
                              : 'Reactivate'}
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn--danger admin-btn--xs"
                            disabled={isRowBusy}
                            onClick={() => setDeleteTarget(sub)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={5} className="admin-subscribers__empty-cell">
                    No subscribers match your current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="admin-subscribers__pagination">
          <span className="admin-subscribers__page-info">
            Page {pagination.page} of {pagination.totalPages} · {pagination.totalFiltered} record
            {pagination.totalFiltered === 1 ? '' : 's'}
          </span>
          <div className="admin-subscribers__page-buttons">
            <button
              type="button"
              className="admin-btn admin-btn--outline admin-btn--xs"
              disabled={loading || pagination.page <= 1}
              onClick={() => fetchSubscribers(pagination.page - 1)}
            >
              Previous
            </button>
            <button
              type="button"
              className="admin-btn admin-btn--outline admin-btn--xs"
              disabled={loading || pagination.page >= pagination.totalPages}
              onClick={() => fetchSubscribers(pagination.page + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </div>

      <DeleteConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => !isDeleting && setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Subscriber"
        message={
          deleteTarget
            ? `Permanently delete ${formatSubscriberDisplay(
                deleteTarget.phoneNumber,
                deleteTarget.countryCode
              )} from your WhatsApp subscribers list?`
            : ''
        }
        isDeleting={isDeleting}
      />
    </div>
  );
}
