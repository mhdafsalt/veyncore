'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import ImageBanner from '@/components/ImageBanner/ImageBanner';
import './Footer.css';

export default function Footer({ showBanner = false, activeMainCategory = 'VEYN-SELECTS' }) {
  const [openSections, setOpenSections] = useState({
    quickLinks: false,
    policies: false,
    channels: false
  });

  const toggleSection = (key) => {
    setOpenSections((prev) => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  return (
    <footer className="modern-footer" id="modern-footer">
      {/* 1. Image Banner Section (at the top of the footer on Homepage) */}
      {showBanner && <ImageBanner targetSection={activeMainCategory} />}

      {/* 2. Collapsible Navigation Accordions (QUICK LINKS, POLICIES, CHANNELS) */}
      <div className="modern-footer__nav-wrapper">
        <div className="modern-footer__container">
          <div className="modern-footer__accordions">
            {/* QUICK LINKS */}
            <div className="modern-footer__accordion">
              <button
                type="button"
                className="modern-footer__accordion-trigger"
                onClick={() => toggleSection('quickLinks')}
                aria-expanded={openSections.quickLinks}
              >
                <span className="modern-footer__accordion-title">QUICK LINKS</span>
                <svg
                  className={`modern-footer__accordion-chevron ${
                    openSections.quickLinks ? 'modern-footer__accordion-chevron--rotated' : ''
                  }`}
                  width="12"
                  height="7"
                  viewBox="0 0 12 7"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M1 1L6 6L11 1"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              {openSections.quickLinks && (
                <div className="modern-footer__accordion-content">
                  <ul className="modern-footer__accordion-list">
                    <li>
                      <Link href="/" prefetch={false} className="modern-footer__accordion-link">
                        HOME
                      </Link>
                    </li>
                    <li>
                      <Link href="/pages/about" prefetch={false} className="modern-footer__accordion-link">
                        ABOUT VEYNCORE
                      </Link>
                    </li>
                    <li>
                      <Link href="/collections/all-drops" prefetch={false} className="modern-footer__accordion-link">
                        ALL DROPS
                      </Link>
                    </li>
                    <li>
                      <Link href="/collections/launch-sale" prefetch={false} className="modern-footer__accordion-link">
                        LAUNCH SALE
                      </Link>
                    </li>
                    <li>
                      <Link href="/collections/all-drops" prefetch={false} className="modern-footer__accordion-link">
                        NEW DROPS
                      </Link>
                    </li>
                    <li>
                      <Link href="/pages/contact" prefetch={false} className="modern-footer__accordion-link">
                        CONTACT US
                      </Link>
                    </li>
                    <li>
                      <Link href="#track-order" prefetch={false} className="modern-footer__accordion-link">
                        TRACK YOUR ORDER
                      </Link>
                    </li>
                  </ul>
                </div>
              )}
            </div>

            {/* POLICIES */}
            <div className="modern-footer__accordion">
              <button
                type="button"
                className="modern-footer__accordion-trigger"
                onClick={() => toggleSection('policies')}
                aria-expanded={openSections.policies}
              >
                <span className="modern-footer__accordion-title">POLICIES</span>
                <svg
                  className={`modern-footer__accordion-chevron ${
                    openSections.policies ? 'modern-footer__accordion-chevron--rotated' : ''
                  }`}
                  width="12"
                  height="7"
                  viewBox="0 0 12 7"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M1 1L6 6L11 1"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              {openSections.policies && (
                <div className="modern-footer__accordion-content">
                  <ul className="modern-footer__accordion-list">
                    <li>
                      <Link href="/pages/terms-of-service" prefetch={false} className="modern-footer__accordion-link">
                        TERMS & CONDITIONS
                      </Link>
                    </li>
                    <li>
                      <Link href="/pages/privacy-policy" prefetch={false} className="modern-footer__accordion-link">
                        PRIVACY POLICY
                      </Link>
                    </li>
                    <li>
                      <Link href="/pages/refund-policy" prefetch={false} className="modern-footer__accordion-link">
                        REFUND POLICY
                      </Link>
                    </li>
                    <li>
                      <Link href="/pages/shipping-policy" prefetch={false} className="modern-footer__accordion-link">
                        SHIPPING POLICY
                      </Link>
                    </li>
                  </ul>
                </div>
              )}
            </div>

            {/* CHANNELS */}
            <div className="modern-footer__accordion">
              <button
                type="button"
                className="modern-footer__accordion-trigger"
                onClick={() => toggleSection('channels')}
                aria-expanded={openSections.channels}
              >
                <span className="modern-footer__accordion-title">CHANNELS</span>
                <svg
                  className={`modern-footer__accordion-chevron ${
                    openSections.channels ? 'modern-footer__accordion-chevron--rotated' : ''
                  }`}
                  width="12"
                  height="7"
                  viewBox="0 0 12 7"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M1 1L6 6L11 1"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              {openSections.channels && (
                <div className="modern-footer__accordion-content">
                  <div className="modern-footer__channels-icons" role="list">
                    <a
                      href="https://www.instagram.com/veyncore.in"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="modern-footer__channel-icon-btn"
                      aria-label="Instagram"
                      title="Instagram"
                    >
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
                        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                        <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
                      </svg>
                    </a>
                    <a
                      href="https://youtube.com/@veyncorein"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="modern-footer__channel-icon-btn"
                      aria-label="YouTube"
                      title="YouTube"
                    >
                      <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M23.5 6.2a3.01 3.01 0 0 0-2.12-2.13C19.5 3.56 12 3.56 12 3.56s-7.5 0-9.38.51A3.01 3.01 0 0 0 .5 6.2 31.4 31.4 0 0 0 0 12a31.4 31.4 0 0 0 .5 5.8 3.01 3.01 0 0 0 2.12 2.13c1.88.51 9.38.51 9.38.51s7.5 0 9.38-.51a3.01 3.01 0 0 0 2.12-2.13A31.4 31.4 0 0 0 24 12a31.4 31.4 0 0 0-.5-5.8zM9.6 15.6V8.4L15.8 12l-6.2 3.6z" />
                      </svg>
                    </a>
                    <a
                      href="https://pin.it/1bxJr9Grd"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="modern-footer__channel-icon-btn"
                      aria-label="Pinterest"
                      title="Pinterest"
                    >
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M12 0C5.373 0 0 5.372 0 12c0 5.084 3.163 9.426 7.627 11.174-.105-.949-.2-2.405.042-3.441.218-.937 1.407-5.965 1.407-5.965s-.359-.719-.359-1.782c0-1.668.967-2.914 2.171-2.914 1.023 0 1.518.769 1.518 1.69 0 1.029-.655 2.568-.994 3.995-.283 1.194.599 2.169 1.777 2.169 2.133 0 3.772-2.249 3.772-5.495 0-2.873-2.064-4.882-5.012-4.882-3.414 0-5.418 2.561-5.418 5.207 0 1.031.397 2.138.893 2.738.098.119.112.224.083.345-.09.377-.291 1.199-.332 1.366-.053.225-.177.271-.409.165-1.523-.71-2.474-2.937-2.474-4.73 0-3.854 2.8-7.396 8.077-7.396 4.241 0 7.537 3.023 7.537 7.063 0 4.215-2.657 7.608-6.347 7.608-1.239 0-2.404-.645-2.803-1.408l-.763 2.909c-.275 1.058-1.02 2.384-1.522 3.193C9.914 23.86 10.938 24 12 24c6.627 0 12-5.373 12-12 0-6.628-5.373-12-12-12z" />
                      </svg>
                    </a>
                    <a
                      href="https://wa.me/919446391166"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="modern-footer__channel-icon-btn"
                      aria-label="WhatsApp Support"
                      title="WhatsApp Support"
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M12.03 2C6.51 2 2.04 6.46 2.04 11.98c0 1.76.46 3.48 1.34 5l-1.42 5.2 5.32-1.39a9.95 9.95 0 0 0 4.75 1.21h.01c5.51 0 9.98-4.46 9.98-9.98C22.02 6.47 17.55 2 12.03 2zm5.81 14.17c-.24.69-1.42 1.31-1.97 1.39-.51.07-1.15.1-1.85-.12-.42-.14-.97-.32-1.66-.62-2.92-1.26-4.83-4.2-4.97-4.4-.15-.19-1.18-1.57-1.18-3 0-1.42.75-2.12 1.01-2.41.27-.29.58-.36.78-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.59.83 2.03.9 2.18.07.15.12.32.02.51-.09.2-.14.32-.29.49-.15.17-.31.38-.44.51-.15.14-.3.3-.13.59.17.29.76 1.25 1.63 2.02 1.12 1 2.06 1.31 2.35 1.46.29.15.46.12.63-.07.17-.2.73-.85.92-1.14.2-.3.39-.25.66-.15.27.1 1.71.81 2 .95.29.15.49.22.56.34.07.12.07.7-.17 1.39z" />
                      </svg>
                    </a>
                    <a
                      href="mailto:veyncore.in@gmail.com"
                      className="modern-footer__channel-icon-btn"
                      aria-label="Email Support"
                      title="veyncore.in@gmail.com"
                    >
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <rect x="2" y="4" width="20" height="16" rx="2" />
                        <path d="M22 6l-10 7L2 6" />
                      </svg>
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Monumental Large Brand Banner */}
      <div className="modern-footer__banner-wrapper">
        <div className="modern-footer__container">
          <div className="modern-footer__monogram">
            <img
              src="/images/veyncoreLogo_f3f3f5.svg"
              alt="VEYNCORE"
              width={2798}
              height={369}
              className="modern-footer__monogram-img"
              loading="lazy"
              decoding="async"
            />
          </div>
        </div>
      </div>

      {/* 4. Bottom Copyright Bar */}
      <div className="modern-footer__bottom-wrapper">
        <div className="modern-footer__container">
          <div className="modern-footer__bottom-inner">
            <p className="modern-footer__copyright">
              &copy; {new Date().getFullYear()} VEYNCORE. ALL RIGHTS RESERVED.
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}
