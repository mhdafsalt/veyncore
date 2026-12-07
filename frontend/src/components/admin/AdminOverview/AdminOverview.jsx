'use client';

import React from 'react';
import './AdminOverview.css';

export default function AdminOverview({
  metrics,
  products = [],
  siteContent,
  onAddProduct,
  onNavigateTab,
}) {
  const totalProducts = products.length;
  const selectsCount = products.filter((p) => p.category === 'VEYN-SELECTS').length;
  const objectsCount = products.filter((p) => p.category === 'VEYN-OBJECTS').length;

  const totalUsers = metrics?.totalUsers ?? 0;
  const vipUsers = metrics?.vipUsers ?? 0;

  const hasOrderTotals = metrics?.totalOrders !== undefined && metrics?.totalOrders > 0;
  const ordersValue = hasOrderTotals ? metrics.totalOrders : metrics?.whatsappClicks ?? 0;

  const totalAnnouncements = siteContent?.announcements?.length || 0;
  const activeAnnouncements =
    siteContent?.announcements?.filter((a) => a.active)?.length || 0;

  const handleCardKeyDown = (e, tab) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onNavigateTab(tab);
    }
  };

  const kpiCards = [
    {
      id: 'products',
      tab: 'products',
      label: 'Total Products',
      value: totalProducts,
      unit: `${selectsCount}S · ${objectsCount}O`,
      featured: false,
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
          <path d="M3 6h18" />
          <path d="M16 10a4 4 0 0 1-8 0" />
        </svg>
      ),
    },
    {
      id: 'users',
      tab: 'users',
      label: 'Registered Users',
      value: totalUsers,
      unit: vipUsers > 0 ? `${vipUsers} VIP` : 'accounts',
      featured: true,
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      ),
    },
    {
      id: 'whatsappOrders',
      tab: 'whatsappOrders',
      label: 'WhatsApp Orders',
      value: ordersValue,
      unit: hasOrderTotals
        ? `${metrics.pendingOrders || 0} pend · ${metrics.confirmedOrders || 0} conf`
        : 'clicks',
      featured: false,
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
        </svg>
      ),
    },
    {
      id: 'announcements',
      tab: 'announcements',
      label: 'Announcements',
      value: activeAnnouncements,
      unit: totalAnnouncements > 0 ? `of ${totalAnnouncements} active` : 'ticker',
      featured: false,
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m3 11 18-5v12L3 14v-3Z" />
          <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
        </svg>
      ),
    },
  ];

  const quickActions = [
    {
      id: 'create',
      label: 'Add Product',
      featured: true,
      onClick: onAddProduct,
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 5v14" />
          <path d="M5 12h14" />
        </svg>
      ),
    },
    {
      id: 'hero',
      label: 'Hero Slides',
      featured: false,
      onClick: () => onNavigateTab('hero'),
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
          <circle cx="9" cy="9" r="2" />
          <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
        </svg>
      ),
    },
    {
      id: 'subcategories',
      label: 'Categories',
      featured: false,
      onClick: () => onNavigateTab('subcategories'),
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect width="7" height="7" x="3" y="3" rx="1" />
          <rect width="7" height="7" x="14" y="3" rx="1" />
          <rect width="7" height="7" x="14" y="14" rx="1" />
          <rect width="7" height="7" x="3" y="14" rx="1" />
        </svg>
      ),
    },
    {
      id: 'coupons',
      label: 'Coupons',
      featured: false,
      onClick: () => onNavigateTab('coupons'),
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
          <path d="M13 5v2" />
          <path d="M13 17v2" />
          <path d="M13 11v2" />
        </svg>
      ),
    },
  ];

  const shortcuts = [
    {
      id: 'products',
      tab: 'products',
      title: 'Manage Products',
      desc: 'Add, edit price, images, sizes, and stock status.',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
          <path d="M3 6h18" />
          <path d="M16 10a4 4 0 0 1-8 0" />
        </svg>
      ),
    },
    {
      id: 'hero',
      tab: 'hero',
      title: 'Hero Carousel',
      desc: 'Update homepage slides, hero copy, and links.',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
          <circle cx="9" cy="9" r="2" />
          <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
        </svg>
      ),
    },
    {
      id: 'subcategories',
      tab: 'subcategories',
      title: 'Subcategories Bar',
      desc: 'Manage sticky navigation tabs and display order.',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
        </svg>
      ),
    },
    {
      id: 'bottomBanner',
      tab: 'bottomBanner',
      title: 'Selects Banner',
      desc: 'Customize the editorial denim campaign banner.',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m3 11 18-5v12L3 14v-3Z" />
          <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
        </svg>
      ),
    },
    {
      id: 'objectsBanner',
      tab: 'objectsBanner',
      title: 'Objects Banner',
      desc: 'Customize the editorial artifacts campaign banner.',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 2L2 7l10 5 10-5-10-5Z" />
          <path d="m2 17 10 5 10-5" />
          <path d="m2 12 10 5 10-5" />
        </svg>
      ),
    },
    {
      id: 'launchSale',
      tab: 'launchSale',
      title: 'Flash Launch Sale',
      desc: 'Configure flash sale timers and featured drops.',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </svg>
      ),
    },
  ];

  return (
    <div className="admin-view admin-overview">
      <div className="admin-view__header">
        <div>
          <h1 className="admin-view__title">COMMAND CENTER OVERVIEW</h1>
          <p className="admin-view__subtitle">
            Real-time database analytics and store configuration summary.
          </p>
        </div>
        <div className="admin-view__actions admin-overview__desktop-actions">
          <button
            type="button"
            className="admin-btn admin-btn--black"
            onClick={onAddProduct}
          >
            + ADD NEW PRODUCT
          </button>
        </div>
      </div>

      {/* 2x2 KPI Cards Grid */}
      <div className="admin-overview__kpi-grid">
        {kpiCards.map((card) => (
          <div
            key={card.id}
            className={`admin-overview__kpi-card ${
              card.featured ? 'admin-overview__kpi-card--featured' : ''
            }`}
            onClick={() => onNavigateTab(card.tab)}
            onKeyDown={(e) => handleCardKeyDown(e, card.tab)}
            role="button"
            tabIndex={0}
          >
            <div className="admin-overview__kpi-top">
              <span className="admin-overview__kpi-icon">{card.icon}</span>
            </div>

            <span className="admin-overview__kpi-label">{card.label}</span>

            <div className="admin-overview__kpi-metric-row">
              <span className="admin-overview__kpi-val">{card.value}</span>
              <span className="admin-overview__kpi-unit">{card.unit}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Quick Actions Tiles */}
      <section className="admin-overview__quick-section" aria-label="Quick Actions">
        <h2 className="admin-overview__section-title">Quick Actions</h2>
        <div className="admin-overview__quick-grid">
          {quickActions.map((action) => (
            <button
              key={action.id}
              type="button"
              className={`admin-overview__quick-tile ${
                action.featured ? 'admin-overview__quick-tile--featured' : ''
              }`}
              onClick={action.onClick}
            >
              <span className="admin-overview__quick-icon">{action.icon}</span>
              <span className="admin-overview__quick-label">{action.label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Quick Management Shortcuts */}
      <section className="admin-shortcuts admin-overview__shortcuts" aria-label="Quick Management Shortcuts">
        <h3 className="admin-overview__section-title">Quick Management</h3>
        <div className="admin-overview__shortcuts-grid">
          {shortcuts.map((item) => (
            <button
              key={item.id}
              type="button"
              className="admin-overview__shortcut-card"
              onClick={() => onNavigateTab(item.tab)}
            >
              <div className="admin-overview__shortcut-top">
                <span className="admin-overview__shortcut-icon">{item.icon}</span>
                <span className="admin-overview__shortcut-arrow" aria-hidden="true">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M7 17 17 7" />
                    <path d="M7 7h10v10" />
                  </svg>
                </span>
              </div>
              <div className="admin-overview__shortcut-copy">
                <h4>{item.title}</h4>
                <p>{item.desc}</p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Recent Users preview */}
      <div className="admin-card">
        <div className="admin-card__header">
          <h3 className="admin-card__title">RECENT USER REGISTRATIONS</h3>
          <button
            type="button"
            className="admin-btn admin-btn--xs admin-btn--outline"
            onClick={() => onNavigateTab('users')}
          >
            VIEW ALL USERS
          </button>
        </div>
        <div className="admin-table-responsive">
          <table className="admin-table">
            <thead>
              <tr>
                <th>NAME</th>
                <th>EMAIL</th>
                <th>MOBILE</th>
                <th>ROLE</th>
                <th>VIP</th>
                <th>JOINED</th>
              </tr>
            </thead>
            <tbody>
              {metrics?.recentUsers && metrics.recentUsers.length > 0 ? (
                metrics.recentUsers.slice(0, 5).map((u) => (
                  <tr key={u._id || u.id}>
                    <td style={{ fontWeight: 600 }}>{u.name}</td>
                    <td>{u.email}</td>
                    <td>{u.mobileNumber || '—'}</td>
                    <td>
                      <span className={`admin-badge admin-badge--${u.role}`}>
                        {u.role}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`admin-badge admin-badge--${
                          u.vipNotifications ? 'vip' : 'standard'
                        }`}
                      >
                        {u.vipNotifications ? 'YES' : 'NO'}
                      </span>
                    </td>
                    <td style={{ color: '#64748b' }}>
                      {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', color: '#64748b', padding: '24px' }}>
                    No users registered yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
