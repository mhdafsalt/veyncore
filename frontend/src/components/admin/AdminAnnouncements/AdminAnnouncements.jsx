'use client';

import React from 'react';
import { FiTrash2 } from 'react-icons/fi';
import './AdminAnnouncements.css';

export default function AdminAnnouncements({
  announcements = [],
  loading = false,
  onRefresh,
  onAddAnnouncement,
  onEditAnnouncement,
  onDeleteAnnouncement,
  onToggleAnnouncement,
}) {
  return (
    <div className="admin-view admin-announcements">
      <div className="admin-view__header">
        <div>
          <h1 className="admin-view__title">ANNOUNCEMENT TOP BAR TICKER</h1>
          <p className="admin-view__subtitle">
            Configure the infinite animated announcements streaming across the top header banner.
          </p>
        </div>
        <div className="admin-view__actions">
          <button
            type="button"
            className="admin-btn admin-btn--black admin-announcements__add-btn"
            onClick={onAddAnnouncement}
          >
            + ADD TICKER MESSAGE
          </button>
          {onRefresh && (
            <button
              type="button"
              className="admin-btn admin-btn--outline admin-announcements__refresh-btn"
              onClick={onRefresh}
              disabled={loading}
              title="Refresh announcements from database"
              aria-label="Refresh announcements"
            >
              <svg
                className={`admin-announcements__refresh-icon ${
                  loading ? 'admin-announcements__refresh-icon--spinning' : ''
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
            </button>
          )}
        </div>
      </div>

      <div className="admin-card">
        <div className="admin-table-responsive">
          <table className="admin-table">
            <thead>
              <tr>
                <th style={{ width: '60px' }}>INDEX</th>
                <th>ANNOUNCEMENT TEXT</th>
                <th>STREAM STATUS</th>
                <th style={{ textAlign: 'right' }}>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={4} style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                      <span className="admin-loading-spinner" style={{ width: '16px', height: '16px', borderWidth: '2px' }} />
                      <span>Loading announcements from database...</span>
                    </div>
                  </td>
                </tr>
              ) : announcements && announcements.length > 0 ? (
                announcements.map((item, idx) => (
                  <tr key={item.id || idx}>
                    <td style={{ fontWeight: 700, color: '#94a3b8' }}>#{idx + 1}</td>
                    <td style={{ fontWeight: 600, color: '#0f172a' }}>{item.text}</td>
                    <td>
                      <button
                        type="button"
                        onClick={() => onToggleAnnouncement(idx, 'active')}
                        className={`admin-badge admin-badge--${
                          item.active !== false ? 'active' : 'inactive'
                        } admin-announcements__toggle-btn`}
                      >
                        {item.active !== false ? 'STREAMING LIVE' : 'PAUSED'}
                      </button>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div className="admin-row-actions">
                        <button
                          type="button"
                          className="admin-icon-btn"
                          title="Edit Message"
                          onClick={() => onEditAnnouncement(idx)}
                        >
                          ✎
                        </button>
                        <button
                          type="button"
                          className="admin-icon-btn admin-icon-btn--danger"
                          title="Delete Message"
                          aria-label="Delete Message"
                          onClick={() => onDeleteAnnouncement(idx)}
                        >
                          <FiTrash2 size={15} aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
                    No announcements configured. Default ticker will run.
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
