'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { API_BASE_URL } from '@/lib/constants';
import { resolveValidItemColorName } from '@/lib/inventoryUtils';
import './AdminWhatsAppOrders.css';
import OrderDetailsModal from './OrderDetailsModal';

const ALLOWED_ORDER_TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  whatsapp_opened: ['pending', 'confirmed', 'cancelled'],
  contacted: ['pending', 'confirmed', 'cancelled'],
  confirmed: ['pending', 'processing', 'shipped', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered', 'cancelled'],
  delivered: ['cancelled'],
  cancelled: ['pending', 'confirmed'],
};

const STATUS_LABELS = {
  pending: 'Pending',
  whatsapp_opened: 'WhatsApp Opened',
  contacted: 'Contacted',
  confirmed: 'Confirmed',
  processing: 'Processing',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

const getPaymentMethodInfo = (ord) => {
  const method = String(ord?.paymentMethod || '').toLowerCase();
  if (method === 'whatsapp_upi') {
    return {
      key: 'upi',
      label: 'UPI / Prepaid',
      badgeStyle: { backgroundColor: '#eff6ff', color: '#1d4ed8', borderColor: '#bfdbfe' },
    };
  }
  if (method === 'whatsapp_cod') {
    return {
      key: 'cod',
      label: 'Cash on Delivery',
      badgeStyle: { backgroundColor: '#fef3c7', color: '#92400e', borderColor: '#fde68a' },
    };
  }
  if (method === 'razorpay' || method === 'razorpay_link' || method === 'razorpay_qr') {
    return {
      key: 'upi',
      label: 'Razorpay Online',
      badgeStyle: { backgroundColor: '#eff6ff', color: '#1d4ed8', borderColor: '#bfdbfe' },
    };
  }
  if (method === 'manual') {
    return {
      key: 'manual',
      label: 'Manual',
      badgeStyle: { backgroundColor: '#f1f5f9', color: '#334155', borderColor: '#cbd5e1' },
    };
  }
  return {
    key: 'standard',
    label: method ? method.toUpperCase() : 'Standard',
    badgeStyle: { backgroundColor: '#f1f5f9', color: '#334155', borderColor: '#cbd5e1' },
  };
};

const getPaymentStatusLabel = (ord) => {
  const status = String(ord?.paymentStatus || '').toLowerCase();
  if (status === 'paid') return 'PAID';
  if (status === 'cod_pending') return 'COD PENDING';
  if (status === 'failed') return 'PAYMENT FAILED';
  if (status === 'refunded') return 'REFUNDED';
  return 'PAYMENT PENDING';
};

const formatOrderSourceLabel = (source) => {
  if (!source) return 'ONLINE';
  if (source === 'whatsapp_checkout') return 'WHATSAPP DIRECT';
  if (source === 'quick_buy') return 'QUICK_BUY';
  return String(source).toUpperCase();
};

const ORDER_STATUS_CARDS = [
  { key: 'ALL', label: 'Total Orders', tone: 'total' },
  { key: 'pending', label: 'Pending', tone: 'pending' },
  { key: 'confirmed', label: 'Confirmed', tone: 'confirmed' },
  { key: 'processing', label: 'Processing', tone: 'processing' },
  { key: 'shipped', label: 'Shipped', tone: 'shipped' },
  { key: 'delivered', label: 'Delivered', tone: 'delivered' },
  { key: 'cancelled', label: 'Cancelled', tone: 'cancelled' },
];

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

const getOrderRetentionSummary = (order) => {
  if (!order) return null;
  const expiryRaw = order.deleteAt
    ? new Date(order.deleteAt)
    : order.createdAt
    ? new Date(new Date(order.createdAt).getTime() + SEVEN_DAYS_MS)
    : null;
  if (!expiryRaw || Number.isNaN(expiryRaw.getTime())) return null;

  const remainingMs = expiryRaw.getTime() - Date.now();
  const expiryLabel = expiryRaw.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  if (remainingMs <= 0) {
    return `Auto-deletion due (${expiryLabel})`;
  }

  const totalHours = Math.floor(remainingMs / (60 * 60 * 1000));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) {
    return `Auto-deletes in ${days}d ${hours}h (${expiryLabel})`;
  }
  const mins = Math.max(1, Math.floor(remainingMs / (60 * 1000)));
  return hours > 0
    ? `Auto-deletes in ${hours}h (${expiryLabel})`
    : `Auto-deletes in ${mins}m (${expiryLabel})`;
};

export default function AdminWhatsAppOrders({ metrics, getAuthHeaders }) {
  // Mode: 'orders' (real customer orders) | 'clicks' (raw button interaction analytics)
  const [activeMode, setActiveMode] = useState('orders');

  // Real Orders State
  const [orders, setOrders] = useState([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [orderStatusFilter, setOrderStatusFilter] = useState('ALL');
  const [orderSearchQuery, setOrderSearchQuery] = useState('');
  const [orderSortBy, setOrderSortBy] = useState('newest');
  const [updatingOrderId, setUpdatingOrderId] = useState(null);
  const [statusErrorMap, setStatusErrorMap] = useState({});
  const [cancelPromptOrder, setCancelPromptOrder] = useState(null);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [senderDetails, setSenderDetails] = useState({
    name: 'VEYNCORE',
    phone: '',
    addressLine: '',
    cityDistrict: '',
    state: '',
    pincode: '',
  });
  const [savingSender, setSavingSender] = useState(false);

  // Load persisted shipping sender details once when Orders view mounts
  useEffect(() => {
    let active = true;
    const loadSenderSettings = async () => {
      try {
        const headers = typeof getAuthHeaders === 'function' ? getAuthHeaders() : {};
        let res = await fetch(`${API_BASE_URL}/api/orders/sender-settings`, { headers });
        if (!res.ok) {
          const fb = await fetch('/api/orders/sender-settings', { headers });
          if (fb.ok) res = fb;
        }
        const json = await res.json();
        if (active && json?.success && json?.data) {
          setSenderDetails(json.data);
        }
      } catch (_) {
        // Non-blocking: falls back to empty sender address until configured by Admin
      }
    };
    loadSenderSettings();
    return () => {
      active = false;
    };
  }, [getAuthHeaders]);

  const handleSaveSenderDetails = async (nextSender) => {
    setSavingSender(true);
    try {
      const headers = {
        ...(typeof getAuthHeaders === 'function' ? getAuthHeaders() : {}),
        'Content-Type': 'application/json',
      };
      let res = await fetch(`${API_BASE_URL}/api/orders/sender-settings`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(nextSender),
      });
      if (!res.ok && res.status === 404) {
        res = await fetch('/api/orders/sender-settings', {
          method: 'PUT',
          headers,
          body: JSON.stringify(nextSender),
        });
      }
      const json = await res.json();
      if (json?.success && json?.data) {
        setSenderDetails(json.data);
        return true;
      }
      return false;
    } catch (_) {
      return false;
    } finally {
      setSavingSender(false);
    }
  };

  // Click Logs State
  const [clicks, setClicks] = useState(metrics?.recentWhatsAppClicks || []);
  const [totalClicks, setTotalClicks] = useState(metrics?.whatsappClicks || 0);
  const [loadingClicks, setLoadingClicks] = useState(false);
  const [clickSearchQuery, setClickSearchQuery] = useState('');
  const [clickSourceFilter, setClickSourceFilter] = useState('ALL');

  // Fetch Real Customer Orders
  const fetchOrders = useCallback(async () => {
    try {
      setLoadingOrders(true);
      const headers = getAuthHeaders ? getAuthHeaders() : { 'Content-Type': 'application/json' };
      const res = await fetch(`${API_BASE_URL}/api/orders?limit=100`, {
        headers,
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setOrders(json.data);
        }
      }
    } catch (err) {
      console.warn('Failed to load customer orders:', err);
    } finally {
      setLoadingOrders(false);
    }
  }, [getAuthHeaders]);

  // Fetch Click Logs
  const fetchClicks = useCallback(async () => {
    try {
      setLoadingClicks(true);
      const headers = getAuthHeaders ? getAuthHeaders() : { 'Content-Type': 'application/json' };
      const res = await fetch(`${API_BASE_URL}/api/analytics/whatsapp-clicks?limit=100`, {
        headers,
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          setClicks(json.data.clicks || []);
          setTotalClicks(json.data.totalClicks ?? json.data.clicks?.length ?? 0);
        }
      }
    } catch (err) {
      console.warn('Failed to load WhatsApp clicks log:', err);
    } finally {
      setLoadingClicks(false);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    fetchOrders();
    fetchClicks();
  }, [fetchOrders, fetchClicks]);

  const dismissOrderError = useCallback((orderId) => {
    setStatusErrorMap((prev) => {
      if (!prev[orderId]) return prev;
      const next = { ...prev };
      delete next[orderId];
      return next;
    });
  }, []);

  // Persistent Order Status Update with atomic state merge & non-blocking per-card feedback
  const executeStatusUpdate = async (orderId, newStatus) => {
    if (!orderId || !newStatus || updatingOrderId === orderId) return false;

    try {
      setUpdatingOrderId(orderId);
      dismissOrderError(orderId);
      const headers = getAuthHeaders ? getAuthHeaders() : { 'Content-Type': 'application/json' };
      const res = await fetch(`${API_BASE_URL}/api/orders/${orderId}/status`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status: newStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        const updatedFields = data.data && typeof data.data === 'object' ? data.data : {};
        setOrders((prev) =>
          prev.map((ord) =>
            ord._id === orderId
              ? { ...ord, ...updatedFields, status: updatedFields.status || newStatus }
              : ord
          )
        );
        setSelectedOrder((prev) =>
          prev && prev._id === orderId
            ? { ...prev, ...updatedFields, status: updatedFields.status || newStatus }
            : prev
        );
        return true;
      }

      setStatusErrorMap((prev) => ({
        ...prev,
        [orderId]: data?.message || 'Status update rejected by server.',
      }));
      return false;
    } catch (_) {
      setStatusErrorMap((prev) => ({
        ...prev,
        [orderId]: 'Network error updating order status. Previous status retained.',
      }));
      return false;
    } finally {
      setUpdatingOrderId(null);
    }
  };

  // Routes Admin status change selections with confirmation guard on cancellation
  const handleStatusChangeRequest = (orderOrId, newStatus) => {
    const targetOrder =
      typeof orderOrId === 'string'
        ? orders.find((o) => o._id === orderOrId) || selectedOrder
        : orderOrId;

    if (!targetOrder || !newStatus || newStatus === targetOrder.status) return;
    if (updatingOrderId === targetOrder._id) return;

    if (newStatus === 'cancelled') {
      setCancelPromptOrder(targetOrder);
      return;
    }

    executeStatusUpdate(targetOrder._id, newStatus);
  };

  const handleCloseDetailsModal = useCallback(() => {
    setSelectedOrder(null);
  }, []);

  // Filtered & Sorted Orders
  const filteredOrders = useMemo(() => {
    const q = orderSearchQuery.toLowerCase().trim();
    const list = orders.filter((ord) => {
      const matchQuery =
        !q ||
        ord.orderNumber?.toLowerCase().includes(q) ||
        ord.customer?.name?.toLowerCase().includes(q) ||
        ord.customer?.phone?.includes(q) ||
        ord.shippingAddress?.pincode?.includes(q) ||
        ord.shippingAddress?.city?.toLowerCase().includes(q) ||
        ord.items?.some((it) => it.title?.toLowerCase().includes(q));

      const matchStatus =
        orderStatusFilter === 'ALL' || ord.status === orderStatusFilter;

      return matchQuery && matchStatus;
    });

    if (orderSortBy === 'oldest') {
      return [...list].sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
    }
    if (orderSortBy === 'total_desc') {
      return [...list].sort((a, b) => (Number(b.totalAmount) || 0) - (Number(a.totalAmount) || 0));
    }
    if (orderSortBy === 'total_asc') {
      return [...list].sort((a, b) => (Number(a.totalAmount) || 0) - (Number(b.totalAmount) || 0));
    }
    return list;
  }, [orders, orderSearchQuery, orderStatusFilter, orderSortBy]);

  // Filtered Clicks
  const filteredClicks = useMemo(() => {
    return clicks.filter((item) => {
      const q = clickSearchQuery.toLowerCase().trim();
      const matchQuery =
        !q ||
        (item.productTitle && item.productTitle.toLowerCase().includes(q)) ||
        (item.productHandle && item.productHandle.toLowerCase().includes(q)) ||
        (item.size && item.size.toLowerCase().includes(q)) ||
        (item.source && item.source.toLowerCase().includes(q));

      const matchSource =
        clickSourceFilter === 'ALL' || item.source === clickSourceFilter;

      return matchQuery && matchSource;
    });
  }, [clicks, clickSearchQuery, clickSourceFilter]);

  // Single-pass Order Summary Counts (strictly consistent with status filter tabs)
  const orderSummary = useMemo(() => {
    const counts = {
      ALL: orders.length,
      pending: 0,
      confirmed: 0,
      processing: 0,
      shipped: 0,
      delivered: 0,
      cancelled: 0,
    };
    let confirmedRevenue = 0;

    for (const o of orders) {
      if (o.status && Object.prototype.hasOwnProperty.call(counts, o.status)) {
        counts[o.status] += 1;
      }
      if (['confirmed', 'processing', 'shipped', 'delivered'].includes(o.status)) {
        confirmedRevenue += Number(o.totalAmount) || 0;
      }
    }

    return { counts, confirmedRevenue };
  }, [orders]);

  return (
    <div className="admin-view admin-whatsapp-orders">
      <div className="admin-view__header">
        <div>
          <h1 className="admin-view__title">ORDER COMMAND CENTER</h1>
          <p className="admin-view__subtitle">
            Manage real customer orders, verify delivery details, and inspect direct WhatsApp checkout interactions.
          </p>
        </div>
        <div className="admin-view__actions">
          {/* Mode Switcher */}
          <div className="admin-whatsapp-mode-switch" role="tablist" aria-label="Order view mode">
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === 'orders'}
              className={`admin-mode-pill ${activeMode === 'orders' ? 'admin-mode-pill--active' : ''}`}
              onClick={() => setActiveMode('orders')}
            >
              <span>Orders ({orders.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === 'clicks'}
              className={`admin-mode-pill ${activeMode === 'clicks' ? 'admin-mode-pill--active' : ''}`}
              onClick={() => setActiveMode('clicks')}
            >
              <span>Click Logs ({clicks.length})</span>
            </button>
          </div>

          <button
            type="button"
            className="admin-btn admin-btn--outline admin-whatsapp-refresh-btn"
            onClick={activeMode === 'orders' ? fetchOrders : fetchClicks}
            disabled={loadingOrders || loadingClicks}
            title="Refresh orders and click logs"
            aria-label="Refresh orders and click logs"
          >
            <svg
              className={`admin-whatsapp-refresh-icon ${
                loadingOrders || loadingClicks ? 'admin-whatsapp-refresh-icon--spinning' : ''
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
            <span className="admin-whatsapp-refresh-label">
              {loadingOrders || loadingClicks ? 'Refreshing...' : 'Refresh'}
            </span>
          </button>
        </div>
      </div>

      {/* =========================================================================
          VIEW 1: REAL CUSTOMER ORDERS
          ========================================================================= */}
      {activeMode === 'orders' && (
        <>
          {/* Section A: Order Summary Dashboard */}
          <div className="admin-orders-summary-grid" aria-label="Order status summary">
            {ORDER_STATUS_CARDS.map((card) => {
              const count = orderSummary.counts[card.key] ?? 0;
              const isSelected = orderStatusFilter === card.key;
              return (
                <button
                  key={card.key}
                  type="button"
                  onClick={() => setOrderStatusFilter(card.key)}
                  className={`admin-orders-summary-card admin-orders-summary-card--${card.tone} ${
                    isSelected ? 'admin-orders-summary-card--active' : ''
                  }`}
                  aria-pressed={isSelected}
                >
                  <span className="admin-orders-summary-card__top">
                    <span className="admin-orders-summary-card__dot" aria-hidden="true" />
                    <span className="admin-orders-summary-card__label">{card.label}</span>
                  </span>
                  <span className="admin-orders-summary-card__val">{count}</span>
                </button>
              );
            })}
          </div>

          {/* Filter, Search & Sort Controls */}
          <div className="admin-orders-controls">
            <div className="admin-orders-controls__row">
              <div className="admin-search-wrap admin-orders-search-wrap">
                <svg
                  className="admin-orders-search-icon"
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  type="text"
                  className="admin-search-input admin-orders-search-input"
                  placeholder="Search order #, customer, phone, PIN, item..."
                  value={orderSearchQuery}
                  onChange={(e) => setOrderSearchQuery(e.target.value)}
                />
                {orderSearchQuery && (
                  <button
                    type="button"
                    className="admin-search-clear"
                    onClick={() => setOrderSearchQuery('')}
                    aria-label="Clear search"
                  >
                    ✕
                  </button>
                )}
              </div>

              <div className="admin-orders-sort-wrap">
                <label htmlFor="admin-orders-sort" className="admin-orders-sort-label">
                  Sort
                </label>
                <select
                  id="admin-orders-sort"
                  className="admin-orders-sort-select"
                  value={orderSortBy}
                  onChange={(e) => setOrderSortBy(e.target.value)}
                >
                  <option value="newest">Newest First</option>
                  <option value="oldest">Oldest First</option>
                  <option value="total_desc">Highest Total</option>
                  <option value="total_asc">Lowest Total</option>
                </select>
              </div>
            </div>

            <div className="admin-whatsapp-filter-buttons" role="tablist" aria-label="Filter orders by status">
              {ORDER_STATUS_CARDS.map((st) => {
                const count = orderSummary.counts[st.key] ?? 0;
                return (
                  <button
                    key={st.key}
                    type="button"
                    role="tab"
                    aria-selected={orderStatusFilter === st.key}
                    className={`admin-whatsapp-filter-btn ${
                      orderStatusFilter === st.key ? 'admin-whatsapp-filter-btn--active' : ''
                    }`}
                    onClick={() => setOrderStatusFilter(st.key)}
                  >
                    <span>{st.key === 'ALL' ? 'All Orders' : st.label}</span>
                    <span className="admin-whatsapp-filter-count">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Orders List Header + Retention Banner */}
          <div className="admin-orders-list-header">
            <div className="admin-orders-list-title-group">
              <h2 className="admin-orders-list-title">
                CUSTOMER ORDERS <span className="admin-orders-list-title-count">({filteredOrders.length})</span>
              </h2>
              <span className="admin-orders-revenue-chip">
                Confirmed Revenue: <strong>Rs. {orderSummary.confirmedRevenue.toLocaleString('en-IN')}</strong>
              </span>
            </div>

            <div className="admin-orders-retention-banner" role="note">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
              <span>Orders are automatically deleted after 7 days.</span>
            </div>
          </div>

          {/* Structured Order Cards Feed */}
          {loadingOrders ? (
            <div className="admin-orders-empty-state">
              <div className="admin-orders-empty-title">Loading customer orders...</div>
              <p className="admin-orders-empty-sub">Syncing latest orders from database.</p>
            </div>
          ) : filteredOrders.length > 0 ? (
            <div className="admin-orders-list">
              {filteredOrders.map((ord) => {
                const cleanPhone = ord.customer?.phone ? String(ord.customer.phone).replace(/\D/g, '') : '';
                const addr = ord.shippingAddress || {};
                const isKerala = Boolean(addr.isKerala);
                const allowedNext = ALLOWED_ORDER_TRANSITIONS[ord.status] || [];
                const isUpdating = updatingOrderId === ord._id;
                const payMethod = getPaymentMethodInfo(ord);
                const payStatusText = getPaymentStatusLabel(ord);
                const payStatusRaw = String(ord.paymentStatus || '').toLowerCase();
                const invStatus = ord.inventoryStatus && ord.inventoryStatus !== 'none' ? String(ord.inventoryStatus).toLowerCase() : '';
                const retentionText = getOrderRetentionSummary(ord);
                const items = Array.isArray(ord.items) ? ord.items : [];
                const totalUnits = items.reduce((sum, it) => sum + (Number(it.quantity) || 1), 0);

                const currentStatus = ord.status || 'pending';
                const statusOptions = [
                  currentStatus,
                  ...allowedNext.filter((st) => st !== currentStatus),
                ];
                const statusError = statusErrorMap[ord._id];

                return (
                  <article key={ord._id || ord.orderNumber} className="admin-order-card">
                    {/* Section 1: Order Header + Status Dropdown */}
                    <header className="admin-order-card__header">
                      <div className="admin-order-card__header-left">
                        <span className="admin-order-card__ref">#{ord.orderNumber}</span>
                        <span className="admin-order-card__date">
                          {ord.createdAt
                            ? new Date(ord.createdAt).toLocaleString('en-IN', {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })
                            : 'Recent'}
                        </span>
                        <span className="admin-order-card__source">
                          {formatOrderSourceLabel(ord.source)}
                        </span>
                      </div>

                      <div className="admin-order-card__header-right">
                        <span className={`admin-order-status-badge admin-order-status-badge--${currentStatus}`}>
                          {STATUS_LABELS[currentStatus] || currentStatus}
                        </span>

                        <div className="admin-order-header-control">
                          <select
                            className={`admin-order-status-select admin-order-header-select admin-order-header-select--${currentStatus}`}
                            value={currentStatus}
                            disabled={isUpdating}
                            onChange={(e) => handleStatusChangeRequest(ord, e.target.value)}
                            aria-label={`Change status for order ${ord.orderNumber}`}
                          >
                            {statusOptions.map((st) => (
                              <option key={st} value={st}>
                                {STATUS_LABELS[st] || st}
                              </option>
                            ))}
                          </select>
                          {isUpdating && (
                            <span className="admin-order-saving-hint" aria-live="polite">
                              Saving...
                            </span>
                          )}
                        </div>
                      </div>
                    </header>

                    {statusError && (
                      <div className="admin-order-card__error" role="alert">
                        <span>{statusError}</span>
                        <button
                          type="button"
                          className="admin-order-card__error-close"
                          onClick={() => dismissOrderError(ord._id)}
                          aria-label="Dismiss status error"
                        >
                          ×
                        </button>
                      </div>
                    )}

                    {/* Main 3-Column Information Grid */}
                    <div className="admin-order-card__grid">
                      {/* Section 2: Customer Information */}
                      <section className="admin-order-card__section admin-order-card__section--customer" aria-label="Customer information">
                        <h3 className="admin-order-card__section-title">Customer &amp; Delivery</h3>

                        <div className="admin-order-card__customer-name">
                          {ord.customer?.name || 'Customer'}
                        </div>

                        {cleanPhone && (
                          <a
                            href={`https://wa.me/91${cleanPhone}?text=${encodeURIComponent(
                              `Hello ${ord.customer?.name || ''}, regarding your VEYNCORE order #${ord.orderNumber}:`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="admin-order-wa-link admin-order-card__phone-link"
                            title="Open chat on WhatsApp"
                          >
                            <svg
                              width="13"
                              height="13"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.1"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                            </svg>
                            <span>+91 {cleanPhone}</span>
                          </a>
                        )}

                        <div className="admin-order-card__address">
                          {addr.addressLine || addr.address || '—'}
                          {addr.city ? `, ${addr.city}` : ''}
                        </div>

                        <div className="admin-order-card__geo-row">
                          {addr.pincode && (
                            <span className="admin-order-card__pin">PIN: {addr.pincode}</span>
                          )}
                          <span
                            className={`admin-order-geo-badge ${
                              isKerala ? 'admin-order-geo-badge--kerala' : 'admin-order-geo-badge--national'
                            }`}
                          >
                            {isKerala ? 'Kerala • Free Ship' : 'Outside Kerala Shipping'}
                          </span>
                        </div>
                      </section>

                      {/* Section 3: Product Information */}
                      <section className="admin-order-card__section admin-order-card__section--products" aria-label="Ordered items">
                        <h3 className="admin-order-card__section-title">
                          Products ({items.length > 0 ? `${items.length} ${items.length === 1 ? 'item' : 'items'}, ${totalUnits} qty` : '1 item'})
                        </h3>

                        <div className="admin-order-card__items-list">
                          {items.length > 0 ? (
                            items.map((it, i) => {
                              const colorDisplay = resolveValidItemColorName(it);
                              const unitQty = Number(it.quantity) || 1;
                              const unitPrice = it.unitPrice !== undefined && it.unitPrice !== null ? Number(it.unitPrice) : null;
                              const lineTotal = it.itemTotal !== undefined && it.itemTotal !== null ? Number(it.itemTotal) : null;

                              return (
                                <div key={i} className="admin-order-item-row">
                                  {it.thumbnail ? (
                                    <img
                                      src={it.thumbnail}
                                      alt={it.title || 'Product'}
                                      className="admin-order-item-row__thumb"
                                      loading="lazy"
                                    />
                                  ) : (
                                    <div className="admin-order-item-row__thumb-fallback" aria-hidden="true">
                                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                                        <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                                        <line x1="3" y1="6" x2="21" y2="6" />
                                      </svg>
                                    </div>
                                  )}

                                  <div className="admin-order-item-row__main">
                                    <div className="admin-order-item-row__top">
                                      <span className="admin-order-item-row__title">{it.title || 'Product'}</span>
                                      {lineTotal !== null ? (
                                        <span className="admin-order-item-row__price">
                                          Rs. {lineTotal.toLocaleString('en-IN')}
                                        </span>
                                      ) : unitPrice !== null ? (
                                        <span className="admin-order-item-row__price">
                                          Rs. {unitPrice.toLocaleString('en-IN')}
                                        </span>
                                      ) : null}
                                    </div>

                                    <div className="admin-order-item-row__meta">
                                      {colorDisplay && (
                                        <span className="admin-order-item-row__chip">
                                          {it.colorHex && (
                                            <span
                                              className="admin-order-item-row__swatch"
                                              style={{ backgroundColor: it.colorHex }}
                                              aria-hidden="true"
                                            />
                                          )}
                                          {colorDisplay}
                                        </span>
                                      )}
                                      <span className="admin-order-item-row__chip">Size: {it.size || 'STD'}</span>
                                      <span className="admin-order-item-row__chip">Qty: {unitQty}</span>
                                      {unitPrice !== null && (
                                        <span className="admin-order-item-row__chip admin-order-item-row__chip--muted">
                                          @ Rs. {unitPrice.toLocaleString('en-IN')}
                                        </span>
                                      )}
                                      {it.sku && (
                                        <span className="admin-order-item-row__chip admin-order-item-row__chip--muted">
                                          SKU: {it.sku}
                                        </span>
                                      )}
                                    </div>

                                    {Array.isArray(it.selectedAccessories) && it.selectedAccessories.length > 0 && (
                                      <div className="admin-order-item-row__addons">
                                        Add-ons:{' '}
                                        {it.selectedAccessories
                                          .map((a) => `${a.label}${Number(a.quantity) > 1 ? ` ×${a.quantity}` : ''} (+Rs. ${Number(a.price || 0)})`)
                                          .join(', ')}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })
                          ) : (
                            <span style={{ color: '#94a3b8', fontSize: '12px' }}>1 Item</span>
                          )}
                        </div>
                      </section>

                      {/* Section 4 & Section 5: Payment Summary + Payment & Inventory Status */}
                      <section className="admin-order-card__section admin-order-card__section--financials" aria-label="Payment and stock summary">
                        {/* Section 4: Payment Summary */}
                        <div className="admin-order-card__payment-summary">
                          <h3 className="admin-order-card__section-title">Payment Summary</h3>

                          <div className="admin-order-fin-rows">
                            <div className="admin-order-fin-row">
                              <span>Subtotal</span>
                              <span>Rs. {Number(ord.subtotal ?? ord.totalAmount ?? 0).toLocaleString('en-IN')}</span>
                            </div>

                            {ord.shippingFee !== undefined && (
                              <div className="admin-order-fin-row">
                                <span>Shipping</span>
                                <span className={ord.shippingFee === 0 ? 'admin-order-fin-row__free' : ''}>
                                  {ord.shippingFee === 0 ? 'FREE' : `Rs. ${Number(ord.shippingFee).toLocaleString('en-IN')}`}
                                </span>
                              </div>
                            )}

                            {Number(ord.codFee) > 0 && (
                              <div className="admin-order-fin-row admin-order-fin-row--cod">
                                <span>COD Fee</span>
                                <span>Rs. {Number(ord.codFee).toLocaleString('en-IN')}</span>
                              </div>
                            )}

                            {Number(ord.discountAmount) > 0 && (
                              <div className="admin-order-fin-row admin-order-fin-row--discount">
                                <span>
                                  Discount{ord.discountCode ? ` (${ord.discountCode})` : ''}
                                  {ord.promotionBreakdown?.rulesSummary
                                    ? ` · ${ord.promotionBreakdown.rulesSummary}`
                                    : ''}
                                </span>
                                <span>-Rs. {Number(ord.discountAmount).toLocaleString('en-IN')}</span>
                              </div>
                            )}
                            {Array.isArray(ord.promotionBreakdown?.rewardItems) &&
                              ord.promotionBreakdown.rewardItems.length > 0 && (
                                <div className="admin-order-fin-row" style={{ color: '#15803d', fontSize: '11.5px' }}>
                                  <span>
                                    Reward:{' '}
                                    {ord.promotionBreakdown.rewardItems
                                      .map((rw) => `${rw.title} × ${rw.quantity}`)
                                      .join(', ')}
                                  </span>
                                  <span>
                                    -Rs.{' '}
                                    {ord.promotionBreakdown.rewardItems
                                      .reduce((s, r) => s + (Number(r.totalSavings) || 0), 0)
                                      .toLocaleString('en-IN')}
                                  </span>
                                </div>
                              )}

                            <div className="admin-order-fin-row admin-order-fin-row--total">
                              <span>Order Total</span>
                              <span>Rs. {Number(ord.totalAmount || 0).toLocaleString('en-IN')}.00</span>
                            </div>
                          </div>
                        </div>

                        {/* Section 5: Payment and Inventory Status */}
                        <div className="admin-order-card__status-strip">
                          <h3 className="admin-order-card__section-title">Payment &amp; Inventory</h3>
                          <div className="admin-order-status-pills">
                            <span
                              className="admin-order-meta-pill"
                              style={payMethod.badgeStyle}
                            >
                              {payMethod.key === 'cod' ? 'CASH ON DELIVERY' : payMethod.label.toUpperCase()}
                            </span>

                            <span
                              className={`admin-order-meta-pill admin-order-meta-pill--pay-${
                                payStatusRaw === 'paid'
                                  ? 'paid'
                                  : payStatusRaw === 'cod_pending'
                                  ? 'cod-pending'
                                  : payStatusRaw === 'failed'
                                  ? 'failed'
                                  : payStatusRaw === 'refunded'
                                  ? 'refunded'
                                  : 'pending'
                              }`}
                            >
                              {payStatusText}
                            </span>

                            {invStatus && (
                              <span
                                className={`admin-order-meta-pill admin-order-meta-pill--inv-${invStatus}`}
                              >
                                STOCK {invStatus.toUpperCase()}
                              </span>
                            )}
                          </div>
                        </div>
                      </section>
                    </div>

                    {/* Section 6: Order Actions */}
                    <footer className="admin-order-card__footer">
                      <div className="admin-order-card__footer-meta">
                        {retentionText && (
                          <span className="admin-order-card__retention">{retentionText}</span>
                        )}
                      </div>

                      <div className="admin-order-actions-cell">
                        <button
                          type="button"
                          className="admin-btn admin-btn--outline admin-order-details-btn"
                          onClick={() => setSelectedOrder(ord)}
                          title="View full order details"
                        >
                          Details
                        </button>
                      </div>
                    </footer>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="admin-orders-empty-state">
              <div className="admin-orders-empty-title">
                {orderSearchQuery || orderStatusFilter !== 'ALL'
                  ? 'No matching orders'
                  : 'No customer orders yet'}
              </div>
              <p className="admin-orders-empty-sub">
                {orderSearchQuery || orderStatusFilter !== 'ALL'
                  ? 'Try clearing your search or selecting another status filter.'
                  : 'Orders placed via WhatsApp checkout will appear here in real-time.'}
              </p>
            </div>
          )}
        </>
      )}

      {/* =========================================================================
          VIEW 2: CLICK INTERACTIONS LOG
          ========================================================================= */}
      {activeMode === 'clicks' && (
        <>
          {/* Mini KPI Cards */}
          <div className="admin-whatsapp-kpi-grid">
            <div className="admin-whatsapp-kpi-card">
              <span className="admin-whatsapp-kpi-card__label">TOTAL BUTTON CLICKS</span>
              <div className="admin-whatsapp-kpi-card__val">{totalClicks}</div>
              <span className="admin-whatsapp-kpi-card__sub">All-time WhatsApp button interactions</span>
            </div>

            <div className="admin-whatsapp-kpi-card">
              <span className="admin-whatsapp-kpi-card__label">PAST 24 HOURS</span>
              <div className="admin-whatsapp-kpi-card__val">
                {clicks.filter((c) => new Date(c.createdAt).toDateString() === new Date().toDateString()).length}
              </div>
              <span className="admin-whatsapp-kpi-card__sub">Recent interaction attempts</span>
            </div>

            <div className="admin-whatsapp-kpi-card">
              <span className="admin-whatsapp-kpi-card__label">PRIMARY CONVERSION SOURCE</span>
              <div className="admin-whatsapp-kpi-card__val admin-whatsapp-kpi-card__val--source">
                Product Detail
              </div>
              <span className="admin-whatsapp-kpi-card__sub">PDP &bull; Quick-Buy &bull; Cart</span>
            </div>
          </div>

          {/* Filter Toolbar */}
          <div className="admin-whatsapp-toolbar">
            <div className="admin-search-wrap">
              <input
                type="text"
                className="admin-search-input"
                placeholder="Search by product, size, or handle..."
                value={clickSearchQuery}
                onChange={(e) => setClickSearchQuery(e.target.value)}
              />
              {clickSearchQuery && (
                <button
                  type="button"
                  className="admin-search-clear"
                  onClick={() => setClickSearchQuery('')}
                  aria-label="Clear search"
                >
                  ✕
                </button>
              )}
            </div>
            <div className="admin-whatsapp-filter-buttons">
              {['ALL', 'product_detail', 'cart_drawer', 'quick_buy'].map((src) => (
                <button
                  key={src}
                  type="button"
                  className={`admin-whatsapp-filter-btn ${
                    clickSourceFilter === src ? 'admin-whatsapp-filter-btn--active' : ''
                  }`}
                  onClick={() => setClickSourceFilter(src)}
                >
                  {src === 'ALL'
                    ? 'All Sources'
                    : src === 'product_detail'
                    ? 'PDP'
                    : src === 'cart_drawer'
                    ? 'Cart Drawer'
                    : 'Quick Buy'}
                </button>
              ))}
            </div>
          </div>

          {/* Clicks Table */}
          <div className="admin-card">
            <div className="admin-card__header admin-card__header--clicks">
              <h3 className="admin-card__title">
                LOGGED INTERACTIONS ({filteredClicks.length})
              </h3>
              <p className="admin-whatsapp-clicks-retention-note">
                Interaction logs are automatically refreshed weekly. Records older than 7 days are permanently removed.
              </p>
            </div>

            <div className="admin-table-responsive">
              <table className="admin-table admin-whatsapp-table admin-whatsapp-table--clicks">
                <thead>
                  <tr>
                    <th>TIMESTAMP</th>
                    <th>PRODUCT</th>
                    <th>SIZE</th>
                    <th>PRICE</th>
                    <th>SOURCE</th>
                    <th>STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredClicks.length > 0 ? (
                    filteredClicks.map((click, idx) => (
                      <tr key={click._id || click.id || idx}>
                        <td style={{ color: '#64748b', whiteSpace: 'nowrap' }}>
                          {click.createdAt
                            ? new Date(click.createdAt).toLocaleString('en-IN', {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })
                            : 'Just now'}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, color: 'var(--admin-text-main)' }}>
                            {click.productTitle || 'Product'}
                          </div>
                          {click.productHandle && (
                            <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                              /{click.productHandle}
                            </div>
                          )}
                        </td>
                        <td>
                          <span className="admin-badge admin-badge--standard">
                            {click.size || '—'}
                          </span>
                        </td>
                        <td style={{ fontWeight: 600 }}>
                          {click.price
                            ? `Rs. ${Number(click.price).toLocaleString('en-IN')}`
                            : '—'}
                        </td>
                        <td>
                          <span className="admin-whatsapp-badge-source">
                            {click.source === 'cart_drawer'
                              ? 'Cart Drawer'
                              : click.source === 'quick_buy'
                              ? 'Quick Buy'
                              : 'Product Page'}
                          </span>
                        </td>
                        <td>
                          <span className="admin-badge admin-badge--vip">
                            DIRECT WHATSAPP
                          </span>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan={6}
                        style={{ textAlign: 'center', color: '#64748b', padding: '36px' }}
                      >
                        {clickSearchQuery || clickSourceFilter !== 'ALL'
                          ? 'No WhatsApp clicks match your current filter.'
                          : 'No WhatsApp order button clicks recorded yet.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* =========================================================================
          CANCELLATION CONFIRMATION MODAL
          ========================================================================= */}
      {cancelPromptOrder && (
        <div
          className="admin-modal-backdrop admin-order-confirm-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-order-modal-title"
          onClick={() => {
            if (updatingOrderId !== cancelPromptOrder._id) {
              setCancelPromptOrder(null);
            }
          }}
        >
          <div
            className="admin-modal admin-order-confirm-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal__header">
              <h3 id="cancel-order-modal-title" className="admin-modal__title">
                Confirm Order Cancellation
              </h3>
              <button
                type="button"
                className="admin-modal__close"
                disabled={updatingOrderId === cancelPromptOrder._id}
                onClick={() => setCancelPromptOrder(null)}
                aria-label="Close cancellation dialog"
              >
                ×
              </button>
            </div>
            <div className="admin-modal__body admin-order-confirm-body">
              <p className="admin-order-confirm-text">
                Are you sure you want to cancel order <strong>#{cancelPromptOrder.orderNumber}</strong>{' '}
                for <strong>{cancelPromptOrder.customer?.name || 'Customer'}</strong>?
              </p>
              <div className="admin-order-confirm-note">
                Reserved or committed inventory for this order will be safely released back to
                available stock. Payment status ({getPaymentStatusLabel(cancelPromptOrder)}) remains
                unchanged.
              </div>
            </div>
            <div className="admin-modal__footer admin-order-confirm-footer">
              <button
                type="button"
                className="admin-btn admin-btn--outline"
                disabled={updatingOrderId === cancelPromptOrder._id}
                onClick={() => setCancelPromptOrder(null)}
              >
                Keep Order
              </button>
              <button
                type="button"
                className="admin-btn admin-btn--danger admin-order-confirm-cancel-btn"
                disabled={updatingOrderId === cancelPromptOrder._id}
                onClick={async () => {
                  const target = cancelPromptOrder;
                  const ok = await executeStatusUpdate(target._id, 'cancelled');
                  if (ok || !target._id) {
                    setCancelPromptOrder(null);
                  } else {
                    setCancelPromptOrder(null);
                  }
                }}
              >
                {updatingOrderId === cancelPromptOrder._id
                  ? 'Cancelling...'
                  : 'Confirm Cancellation'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          ORDER DETAILS & SHIPPING LABEL DISPATCH MODAL
          ========================================================================= */}
      <OrderDetailsModal
        selectedOrder={selectedOrder}
        onClose={handleCloseDetailsModal}
        STATUS_LABELS={STATUS_LABELS}
        ALLOWED_ORDER_TRANSITIONS={ALLOWED_ORDER_TRANSITIONS}
        updatingOrderId={updatingOrderId}
        onUpdateStatus={(orderId, nextStatus) => handleStatusChangeRequest(orderId, nextStatus)}
        statusError={selectedOrder ? statusErrorMap[selectedOrder._id] || '' : ''}
        onDismissStatusError={dismissOrderError}
        getPaymentMethodInfo={getPaymentMethodInfo}
        getPaymentStatusLabel={getPaymentStatusLabel}
        getOrderRetentionSummary={getOrderRetentionSummary}
        senderDetails={senderDetails}
        onSaveSenderDetails={handleSaveSenderDetails}
        savingSender={savingSender}
      />
    </div>
  );
}
