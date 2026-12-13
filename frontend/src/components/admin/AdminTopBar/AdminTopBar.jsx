'use client';

import React from 'react';
import Link from 'next/link';
import './AdminTopBar.css';

export default function AdminTopBar({
  user,
  mobileMenuOpen,
  setMobileMenuOpen,
}) {
  return (
    <header className="admin-topbar">
      <div className="admin-topbar__right">
        <div className="admin-topbar__user">
          <span className="admin-topbar__user-email">{user?.email || 'admin@veyncore.in'}</span>
          <span className="admin-topbar__user-role">ADMINISTRATOR</span>
        </div>

        <Link
          href="/"
          className="admin-topbar__btn admin-topbar__btn--outline admin-hide-mobile"
          target="_blank"
          rel="noopener noreferrer"
        >
          VIEW STORE ↗
        </Link>

        <span className="admin-topbar__divider admin-hide-mobile" aria-hidden="true" />

        <div className="admin-topbar__brand-group">
          <img
            src="/images/veyncoreLogo_black.svg"
            alt="VEYNCORE"
            className="admin-topbar__logo"
            width={121}
            height={16}
          />

          <button
            type="button"
            className="admin-mobile-menu-btn"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label="Toggle navigation menu"
            aria-expanded={Boolean(mobileMenuOpen)}
          >
            <span className={`admin-mobile-burger ${mobileMenuOpen ? 'admin-mobile-burger--open' : ''}`}>
              <span />
              <span />
              <span />
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
