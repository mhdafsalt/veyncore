'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { API_BASE_URL } from '@/lib/constants';
import ImageBanner from '@/components/ImageBanner/ImageBanner';
import './Footer.css';

const FOOTER_LINK_COLUMNS = [
  [
    { label: 'Shipping', href: '/pages/shipping-policy' },
    { label: 'Terms & Conditions', href: '/pages/terms-of-service' },
    { label: 'Contact', href: '/pages/contact' },
  ],
  [
    { label: 'Returns & Refunds', href: '/pages/refund-policy' },
    { label: 'Privacy Policy', href: '/pages/privacy-policy' },
    {
      label: 'Track Order',
      href: 'https://www.dtdc.com/track-your-shipment/',
      external: true,
    },
  ],
];

const INDIAN_MOBILE_PATTERN = /^[6-9]\d{9}$/;

function extractIndianMobileInput(rawValue) {
  let digits = String(rawValue || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits.slice(0, 10);
}

export default function Footer({ showBanner = false, activeMainCategory = 'VEYN-SELECTS' }) {
  const [phoneDigits, setPhoneDigits] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [subscribeState, setSubscribeState] = useState({ status: 'idle', message: '' });
  const successTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (successTimerRef.current) {
        clearTimeout(successTimerRef.current);
      }
    };
  }, []);

  const handlePhoneChange = (e) => {
    const cleaned = extractIndianMobileInput(e.target.value);
    setPhoneDigits(cleaned);
    if (subscribeState.status !== 'idle') {
      if (successTimerRef.current) {
        clearTimeout(successTimerRef.current);
        successTimerRef.current = null;
      }
      setSubscribeState({ status: 'idle', message: '' });
    }
  };

  const handleSubscribe = async (e) => {
    e.preventDefault();
    if (isSubmitting || subscribeState.status === 'success') return;

    const digits = extractIndianMobileInput(phoneDigits);
    if (!INDIAN_MOBILE_PATTERN.test(digits)) {
      setSubscribeState({
        status: 'error',
        message: 'Please enter a valid 10-digit Indian mobile number.',
      });
      return;
    }

    setIsSubmitting(true);
    setSubscribeState({ status: 'idle', message: '' });

    try {
      const res = await fetch(`${API_BASE_URL}/api/subscribers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber: digits,
          countryCode: '+91',
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.status === 201 && data.success) {
        if (successTimerRef.current) {
          clearTimeout(successTimerRef.current);
        }
        setSubscribeState({ status: 'success', message: '' });
        setPhoneDigits('');
        successTimerRef.current = setTimeout(() => {
          setSubscribeState({ status: 'idle', message: '' });
          successTimerRef.current = null;
        }, 2500);
      } else if (res.status === 409 || data.code === 'DUPLICATE_SUBSCRIBER') {
        setSubscribeState({
          status: 'duplicate',
          message: 'This number is already subscribed.',
        });
      } else if (res.status === 400 && data.message) {
        setSubscribeState({
          status: 'error',
          message: data.message,
        });
      } else if (res.status === 429 && data.message) {
        setSubscribeState({
          status: 'error',
          message: data.message,
        });
      } else {
        setSubscribeState({
          status: 'error',
          message: 'Something went wrong. Please try again.',
        });
      }
    } catch {
      setSubscribeState({
        status: 'error',
        message: 'Something went wrong. Please try again.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <footer className="modern-footer" id="modern-footer">
      {/* Optional storefront banner slot if passed explicitly by caller */}
      {showBanner && <ImageBanner targetSection={activeMainCategory} />}

      <div className="modern-footer__container">
        <div className="modern-footer__surface">
          {/* Top Editorial Grid: Brand + Newsletter (left) & Minimal Policy Links (right) */}
          <div className="modern-footer__main">
            <div className="modern-footer__brand-col">
              <Link
                href="/"
                prefetch={false}
                className="modern-footer__logo-link"
                aria-label="VEYNCORE Home"
              >
                <img
                  src="/images/veyncoreLogo_black.svg"
                  alt="VEYNCORE"
                  width={2798}
                  height={369}
                  className="modern-footer__logo-img"
                  loading="lazy"
                  decoding="async"
                />
              </Link>

              <div className="modern-footer__newsletter">
                <h2 className="modern-footer__heading">IDENTITY RUNS DEEP.</h2>
                <p className="modern-footer__subtext">
                  Get new drops and exclusive offers straight to your WhatsApp.
                </p>

                <form
                  className="modern-footer__form"
                  onSubmit={handleSubscribe}
                  noValidate
                  aria-label="WhatsApp phone subscription"
                >
                  <div className="modern-footer__form-row">
                    <div
                      className={`modern-footer__phone-box ${
                        subscribeState.status === 'error' ? 'modern-footer__phone-box--error' : ''
                      }`}
                    >
                      <span className="modern-footer__country-code" aria-hidden="true">
                        +91
                      </span>
                      <input
                        type="tel"
                        inputMode="numeric"
                        pattern="[6-9][0-9]{9}"
                        autoComplete="tel-national"
                        maxLength={10}
                        value={phoneDigits}
                        disabled={isSubmitting}
                        onChange={handlePhoneChange}
                        placeholder="WhatsApp number"
                        aria-label="10-digit WhatsApp mobile number"
                        className="modern-footer__input"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      aria-live="polite"
                      className={`modern-footer__submit ${
                        subscribeState.status === 'success' ? 'modern-footer__submit--success' : ''
                      }`}
                    >
                      {isSubmitting
                        ? 'JOINING...'
                        : subscribeState.status === 'success'
                        ? '✓ JOINED'
                        : 'JOIN NOW'}
                    </button>
                  </div>
                </form>

                {subscribeState.message && subscribeState.status !== 'success' && (
                  <p
                    className={`modern-footer__feedback ${
                      subscribeState.status === 'duplicate'
                        ? 'modern-footer__feedback--duplicate'
                        : 'modern-footer__feedback--error'
                    }`}
                    role="alert"
                  >
                    {subscribeState.message}
                  </p>
                )}
              </div>
            </div>

            <div className="modern-footer__nav-col">
              <nav className="modern-footer__links-grid" aria-label="Footer navigation">
                {FOOTER_LINK_COLUMNS.map((column, colIdx) => (
                  <ul key={colIdx} className="modern-footer__link-col">
                    {column.map((item) => (
                      <li key={item.label} className="modern-footer__link-item">
                        {item.external ? (
                          <a
                            href={item.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="modern-footer__link"
                          >
                            {item.label}
                          </a>
                        ) : (
                          <Link href={item.href} prefetch={false} className="modern-footer__link">
                            {item.label}
                          </Link>
                        )}
                      </li>
                    ))}
                  </ul>
                ))}
              </nav>

              <div className="modern-footer__socials" aria-label="VEYNCORE channels">
                <a
                  href="https://www.instagram.com/veyncore.in"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="modern-footer__social-link"
                  aria-label="Instagram"
                  title="Instagram"
                >
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
                    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                    <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
                  </svg>
                </a>
                <a
                  href="https://youtube.com/@veyncorein"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="modern-footer__social-link"
                  aria-label="YouTube"
                  title="YouTube"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M23.5 6.2a3.01 3.01 0 0 0-2.12-2.13C19.5 3.56 12 3.56 12 3.56s-7.5 0-9.38.51A3.01 3.01 0 0 0 .5 6.2 31.4 31.4 0 0 0 0 12a31.4 31.4 0 0 0 .5 5.8 3.01 3.01 0 0 0 2.12 2.13c1.88.51 9.38.51 9.38.51s7.5 0 9.38-.51a3.01 3.01 0 0 0 2.12-2.13A31.4 31.4 0 0 0 24 12a31.4 31.4 0 0 0-.5-5.8zM9.6 15.6V8.4L15.8 12l-6.2 3.6z" />
                  </svg>
                </a>
                <a
                  href="https://pin.it/1bxJr9Grd"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="modern-footer__social-link"
                  aria-label="Pinterest"
                  title="Pinterest"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12 0C5.373 0 0 5.372 0 12c0 5.084 3.163 9.426 7.627 11.174-.105-.949-.2-2.405.042-3.441.218-.937 1.407-5.965 1.407-5.965s-.359-.719-.359-1.782c0-1.668.967-2.914 2.171-2.914 1.023 0 1.518.769 1.518 1.69 0 1.029-.655 2.568-.994 3.995-.283 1.194.599 2.169 1.777 2.169 2.133 0 3.772-2.249 3.772-5.495 0-2.873-2.064-4.882-5.012-4.882-3.414 0-5.418 2.561-5.418 5.207 0 1.031.397 2.138.893 2.738.098.119.112.224.083.345-.09.377-.291 1.199-.332 1.366-.053.225-.177.271-.409.165-1.523-.71-2.474-2.937-2.474-4.73 0-3.854 2.8-7.396 8.077-7.396 4.241 0 7.537 3.023 7.537 7.063 0 4.215-2.657 7.608-6.347 7.608-1.239 0-2.404-.645-2.803-1.408l-.763 2.909c-.275 1.058-1.02 2.384-1.522 3.193C9.914 23.86 10.938 24 12 24c6.627 0 12-5.373 12-12 0-6.628-5.373-12-12-12z" />
                  </svg>
                </a>
                <a
                  href="https://wa.me/919446391166"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="modern-footer__social-link"
                  aria-label="WhatsApp Support"
                  title="WhatsApp Support"
                >
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12.03 2C6.51 2 2.04 6.46 2.04 11.98c0 1.76.46 3.48 1.34 5l-1.42 5.2 5.32-1.39a9.95 9.95 0 0 0 4.75 1.21h.01c5.51 0 9.98-4.46 9.98-9.98C22.02 6.47 17.55 2 12.03 2zm5.81 14.17c-.24.69-1.42 1.31-1.97 1.39-.51.07-1.15.1-1.85-.12-.42-.14-.97-.32-1.66-.62-2.92-1.26-4.83-4.2-4.97-4.4-.15-.19-1.18-1.57-1.18-3 0-1.42.75-2.12 1.01-2.41.27-.29.58-.36.78-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.59.83 2.03.9 2.18.07.15.12.32.02.51-.09.2-.14.32-.29.49-.15.17-.31.38-.44.51-.15.14-.3.3-.13.59.17.29.76 1.25 1.63 2.02 1.12 1 2.06 1.31 2.35 1.46.29.15.46.12.63-.07.17-.2.73-.85.92-1.14.2-.3.39-.25.66-.15.27.1 1.71.81 2 .95.29.15.49.22.56.34.07.12.07.7-.17 1.39z" />
                  </svg>
                </a>
                <a
                  href="mailto:veyncore.in@gmail.com"
                  className="modern-footer__social-link"
                  aria-label="Email Support"
                  title="veyncore.in@gmail.com"
                >
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="2" y="4" width="20" height="16" rx="2" />
                    <path d="M22 6l-10 7L2 6" />
                  </svg>
                </a>
              </div>
            </div>
          </div>




          {/* Bottom Legal Row */}
          <div className="modern-footer__bottom">
            <div className="modern-footer__legal">
              <p className="modern-footer__copy">
                <span>&copy; {new Date().getFullYear()}</span>
                <strong className="modern-footer__copy-brand">VEYNCORE</strong>
                <span className="modern-footer__legal-sep" aria-hidden="true" />
                <span className="modern-footer__tagline">IDENTITY RUNS DEEP.</span>
              </p>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
