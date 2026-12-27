'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import { useCart } from '@/context/CartContext';
import { useAuth } from '@/context/AuthContext';
import { fetchProducts } from '@/lib/productsApi';
import { fetchSubcategoriesCached } from '@/lib/siteContentCache';
import { optimizeImageUrl } from '@/lib/imageUtils';
import { setCachedProduct } from '@/lib/productCache';
import { warmProductNavigation } from '@/lib/cardInteractionUtils';
import { sanitizeBannerDestinationPath } from '@/lib/bannerDestinationUtils';
import { API_BASE_URL } from '@/lib/constants';
import {
  useActiveLaunchSales,
  buildLaunchSaleLookupMap,
  resolveProductLaunchSale,
} from '@/lib/launchSaleUtils';
import './Navbar.css';

const searchQueryCache = new Map();

function formatQuickLinkLabel(tag) {
  return String(tag || '')
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function SearchQuickLinks({ tags, centered = false, onSelect }) {
  return (
    <div className={`navbar__search-tags ${centered ? 'navbar__search-tags--centered' : ''}`}>
      {tags.map((tag) => (
        <button
          key={tag}
          type="button"
          className="navbar__search-tag"
          onClick={() => onSelect(tag)}
        >
          <svg
            className="navbar__search-tag-icon"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
            <polyline points="16 7 22 7 22 13" />
          </svg>
          <span>{formatQuickLinkLabel(tag)}</span>
        </button>
      ))}
    </div>
  );
}

export default function Navbar({ activeMainCategory = 'VEYN-SELECTS', onSelectCategory }) {
  const router = useRouter();
  const pathname = usePathname();
  const { openCart, totalCount } = useCart();
  const { user, isAuthenticated, openAuthModal } = useAuth();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [openSubmenu, setOpenSubmenu] = useState(null);
  const [currentSearch, setCurrentSearch] = useState('');

  // Synchronize client-side search query string safely after mount (prevents hydration mismatch)
  useEffect(() => {
    if (typeof window !== 'undefined') {
      setCurrentSearch(window.location.search.toLowerCase());
    }
  }, [pathname]);

  // Dynamic Subcategories for Menu Drawer
  const [dynamicSubcategories, setDynamicSubcategories] = useState([]);

  // Dynamic Search States
  const [popularTags, setPopularTags] = useState(['BAGGY', 'BOOTCUT', 'WIDE', 'STRAIGHT', 'CARGO', 'DENIMS', 'TOPS']);
  const [trendingProducts, setTrendingProducts] = useState([]);
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);

  const { launchSales: searchLaunchSales } = useActiveLaunchSales({
    enabled: isSearchOpen,
  });
  const searchLaunchSaleLookup = useMemo(
    () => buildLaunchSaleLookupMap(searchLaunchSales),
    [searchLaunchSales]
  );

  const resolveSearchDisplayProduct = (product) => {
    const activeSale = resolveProductLaunchSale(product, searchLaunchSaleLookup);
    if (!activeSale) return product;
    return {
      ...product,
      originalPrice: activeSale.regularPriceText,
      salePrice: activeSale.salePriceText,
      launchSaleBadge: `${activeSale.discountPercentage}% OFF`,
    };
  };

  const searchInputRef = useRef(null);
  const searchCatalogLoadedRef = useRef(false);
  const drawerSubcatsLoadedRef = useRef(false);

  // Fetch search catalog products & dynamic tags lazily when Search overlay is first opened
  useEffect(() => {
    if (!isSearchOpen || searchCatalogLoadedRef.current) return undefined;
    let isMounted = true;
    const abortController = new AbortController();

    const fetchSearchData = async () => {
      try {
        const prodData = await fetchProducts(`${API_BASE_URL}/api/products?limit=16&view=cards`, {
          timeoutMs: 10000,
          maxAttempts: 3,
          retryOnEmpty: false,
          signal: abortController.signal,
        });

        if (isMounted && Array.isArray(prodData) && prodData.length > 0) {
          searchCatalogLoadedRef.current = true;
          const formatted = prodData.map((p) => {
            const rawPrice = p.price ?? p.salePrice ?? 1299;
            const rawCompare = p.comparePrice ?? p.regularPrice ?? null;
            return {
              id: p._id || p.id,
              _id: p._id || p.id,
              title: p.title,
              handle: p.handle || String(p.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-'),
              price: Number(rawPrice) || 0,
              comparePrice: rawCompare ? Number(rawCompare) : null,
              originalPrice: rawCompare ? `Rs. ${Number(rawCompare).toLocaleString('en-IN')}.00` : null,
              salePrice: `Rs. ${Number(rawPrice).toLocaleString('en-IN')}.00`,
              image: p.thumbnail || (p.images && p.images[0]) || '/images/products/artic-blue-wide.jpg',
              href: `/products/${p.handle || p._id}`,
              subCategory: p.subCategory || p.fit,
            };
          });

          setTrendingProducts(formatted.slice(0, 4));

          // Derive dynamic popular tags from real products
          const tags = new Set();
          formatted.forEach((p) => {
            if (p.subCategory) tags.add(p.subCategory.toUpperCase().trim());
          });
          if (tags.size > 0) {
            setPopularTags(Array.from(tags).slice(0, 8));
          }
        }
      } catch (e) {
        // Fallback silently if aborted or error
      }
    };

    fetchSearchData();
    return () => {
      isMounted = false;
      abortController.abort();
    };
  }, [isSearchOpen]);

  // Live dynamic search debouncer (AbortController + query cache + clean debounce)
  useEffect(() => {
    const query = searchQuery.trim();
    if (!query) {
      setSearchResults([]);
      setIsSearching(false);
      return undefined;
    }

    const cacheKey = query.toLowerCase();
    if (searchQueryCache.has(cacheKey)) {
      setSearchResults(searchQueryCache.get(cacheKey));
      setIsSearching(false);
      return undefined;
    }

    let active = true;
    const controller = new AbortController();

    const timer = setTimeout(async () => {
      if (!active) return;
      setIsSearching(true);
      try {
        const res = await fetch(
          `${API_BASE_URL}/api/products?search=${encodeURIComponent(query)}&limit=12&view=cards`,
          { signal: controller.signal, headers: { Accept: 'application/json' } }
        );
        const json = await res.json();
        if (!active) return;
        if (res.ok && json.success && Array.isArray(json.data)) {
          const formatted = json.data.map((p) => {
            const rawPrice = p.price ?? p.salePrice ?? 1299;
            const rawCompare = p.comparePrice ?? p.regularPrice ?? null;
            const handle = p.handle || String(p.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
            if (handle) setCachedProduct(handle, p);
            return {
              id: p._id || p.id,
              _id: p._id || p.id,
              title: p.title,
              handle,
              price: Number(rawPrice) || 0,
              comparePrice: rawCompare ? Number(rawCompare) : null,
              originalPrice: rawCompare ? `Rs. ${Number(rawCompare).toLocaleString('en-IN')}.00` : null,
              salePrice: `Rs. ${Number(rawPrice).toLocaleString('en-IN')}.00`,
              image: p.thumbnail || (p.images && p.images[0]) || '/images/products/artic-blue-wide.jpg',
              href: `/products/${p.handle || p._id}`,
            };
          });
          if (searchQueryCache.size > 40) searchQueryCache.clear();
          searchQueryCache.set(cacheKey, formatted);
          setSearchResults(formatted);
        } else {
          setSearchResults([]);
        }
      } catch (err) {
        if (err?.name !== 'AbortError' && active) {
          setSearchResults([]);
        }
      } finally {
        if (active) setIsSearching(false);
      }
    }, 220);

    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  // Close drawers on Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsMenuOpen(false);
        setIsSearchOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Prevent body scroll when drawer is open
  useEffect(() => {
    if (isMenuOpen || isSearchOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isMenuOpen, isSearchOpen]);

  // Focus input when search opens
  useEffect(() => {
    if (isSearchOpen && searchInputRef.current) {
      setTimeout(() => {
        searchInputRef.current.focus();
      }, 150);
    }
  }, [isSearchOpen]);

  // Fetch dynamic categories using shared deduplicated cache only when drawer opens
  useEffect(() => {
    if (!isMenuOpen || drawerSubcatsLoadedRef.current) return undefined;
    let isMounted = true;
    const controller = new AbortController();
    const fetchDrawerCategories = async () => {
      try {
        const list = await fetchSubcategoriesCached({ signal: controller.signal });
        if (isMounted && Array.isArray(list) && list.length > 0) {
          drawerSubcatsLoadedRef.current = true;
          setDynamicSubcategories(list);
        }
      } catch (err) {
        // Fallback silently to defaults
      }
    };
    fetchDrawerCategories();
    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [isMenuOpen]);

  // When drawer opens, automatically expand matching submenu based on current page
  useEffect(() => {
    if (isMenuOpen && pathname) {
      if (pathname.startsWith('/pages/')) {
        setOpenSubmenu('policies');
      } else if (pathname === '/veyn-objects' || pathname.startsWith('/collections/objects')) {
        setOpenSubmenu('veyn-objects');
      } else if (pathname.startsWith('/collections/all')) {
        setOpenSubmenu('veyn-selects');
      }
    }
  }, [isMenuOpen, pathname]);

  // Dynamic Collections items (VEYN-SELECTS)
  const collectionItems = useMemo(() => {
    const defaults = [
      { id: 'denims', label: 'DENIMS', href: '/collections/all-drops?category=denims' },
      { id: 'cargo', label: 'CARGO', href: '/collections/all-drops?category=cargo' },
      { id: 'baggy', label: 'BAGGY', href: '/collections/all-drops?category=baggy' },
      { id: 'bootcut', label: 'BOOTCUT', href: '/collections/all-drops?category=bootcut' },
      { id: 'wide', label: 'WIDE', href: '/collections/all-drops?category=wide' },
      { id: 'straight', label: 'STRAIGHT', href: '/collections/all-drops?category=straight' },
      { id: 'tops', label: 'TOPS', href: '/collections/all-drops?category=tops' },
      { id: 'accessories', label: 'ACCESSORIES', href: '/collections/all-drops?category=accessories' },
    ];

    if (!dynamicSubcategories || dynamicSubcategories.length === 0) {
      return defaults;
    }

    const filtered = dynamicSubcategories.filter(
      (s) =>
        (s.mainCategory === 'VEYN-SELECTS' || !s.mainCategory) &&
        s.active !== false &&
        s.id !== 'home' &&
        s.id !== 'all-drops' &&
        s.id !== 'launch-sale'
    );

    if (filtered.length === 0) return defaults;

    return filtered.map((s) => {
      const slug = (s.id || s.label || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const safeCustom = s.href && !s.href.startsWith('#') ? sanitizeBannerDestinationPath(s.href) : '';
      const href = safeCustom || `/collections/all-drops?category=${encodeURIComponent(slug)}`;
      return {
        id: slug,
        label: (s.label || slug).toUpperCase(),
        href,
      };
    });
  }, [dynamicSubcategories]);

  // Dynamic Objects items (VEYN-OBJECTS)
  const objectItems = useMemo(() => {
    const defaults = [
      { id: 'bags', label: 'BAGS', href: '/collections/objects-drops?category=bags' },
      { id: 'chains', label: 'CHAINS & HARDWARE', href: '/collections/objects-drops?category=chains' },
      { id: 'caps', label: 'CAPS & HEADWEAR', href: '/collections/objects-drops?category=caps' },
      { id: 'hardware', label: 'HARDWARE', href: '/collections/objects-drops?category=hardware' },
    ];

    if (!dynamicSubcategories || dynamicSubcategories.length === 0) {
      return defaults;
    }

    const filtered = dynamicSubcategories.filter(
      (s) =>
        s.mainCategory === 'VEYN-OBJECTS' &&
        s.active !== false &&
        s.id !== 'home' &&
        s.id !== 'all-drops'
    );

    if (filtered.length === 0) return defaults;

    return filtered.map((s) => {
      const slug = (s.id || s.label || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const safeCustom = s.href && !s.href.startsWith('#') ? sanitizeBannerDestinationPath(s.href) : '';
      const href = safeCustom || `/collections/objects-drops?category=${encodeURIComponent(slug)}`;
      return {
        id: slug,
        label: (s.label || slug).toUpperCase(),
        href,
      };
    });
  }, [dynamicSubcategories]);

  // Policy items list
  const policyItems = [
    { label: 'Terms and Conditions', href: '/pages/terms-of-service' },
    { label: 'Privacy Policy', href: '/pages/privacy-policy' },
    { label: 'Refund Policy', href: '/pages/refund-policy' },
    { label: 'Shipping Policy', href: '/pages/shipping-policy' },
  ];

  const toggleSubmenu = (menuName) => {
    setOpenSubmenu((prev) => (prev === menuName ? null : menuName));
  };

  const handleCategoryClick = (categoryName) => {
    if (onSelectCategory) {
      onSelectCategory(categoryName);
    }
    setIsMenuOpen(false);

    const targetUrl = categoryName === 'VEYN-OBJECTS' ? '/veyn-objects' : '/';
    const isStorefront = pathname === '/' || pathname === '/veyn-objects';

    if (isStorefront) {
      if (!onSelectCategory && typeof window !== 'undefined' && window.location.pathname !== targetUrl) {
        router.push(targetUrl);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      router.push(targetUrl);
    }
  };

  const handleSearchSubmit = (e) => {
    if (e) e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    setIsSearchOpen(false);
    const target = activeMainCategory === 'VEYN-OBJECTS'
      ? `/collections/objects-drops?search=${encodeURIComponent(q)}`
      : `/collections/all-drops?search=${encodeURIComponent(q)}`;
    router.push(target);
  };

  const handleTagClick = (tag) => {
    setSearchQuery(tag);
    if (searchInputRef.current) {
      searchInputRef.current.focus();
    }
  };

  return (
    <header className={`navbar ${isMenuOpen || isSearchOpen ? 'navbar--drawer-open' : ''}`}>
      <div className="navbar__container">
        {/* Left: Hamburger menu toggle & Account button */}
        <div className="navbar__left-actions">
          <button
            type="button"
            className="navbar__toggle-button"
            onClick={() => setIsMenuOpen(true)}
            aria-label="Toggle navigation menu"
            aria-expanded={isMenuOpen}
          >
            <svg
              className="navbar__icon navbar__icon--menu"
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="3" y1="8" x2="21" y2="8" />
              <line x1="3" y1="16" x2="21" y2="16" />
            </svg>
          </button>

          {/* Account Button */}
          <button
            type="button"
            onClick={() => openAuthModal(isAuthenticated ? 'account' : 'login')}
            className="navbar__action-button navbar__action-button--account"
            aria-label={isAuthenticated && user ? `My Account (${user.name})` : "Sign In / Sign Up"}
          >
            {isAuthenticated && user ? (
              <span className="navbar__user-initial">
                {user.name?.trim()?.[0]?.toUpperCase() || user.firstName?.trim()?.[0]?.toUpperCase() || user.email?.trim()?.[0]?.toUpperCase() || 'V'}
              </span>
            ) : (
              <svg
                className="navbar__icon navbar__icon--account"
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="7" r="4.2" />
                <path d="M5 21a7 7 0 0 1 14 0" />
              </svg>
            )}
          </button>
        </div>

        {/* Center: Brand Logo */}
        <div className="navbar__logo-wrapper">
          <Link
            href="/"
            className="navbar__logo"
            aria-label="veyncore Home"
            onClick={(e) => {
              if (
                onSelectCategory &&
                typeof window !== 'undefined' &&
                window.location.pathname === '/veyn-objects'
              ) {
                e.preventDefault();
                onSelectCategory('VEYN-SELECTS');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
          >
            <img
              src="/images/veyncoreLogo_black.svg"
              alt="VEYNCORE – IDENTITY RUNS DEEP."
              className="navbar__logo-img"
              width="121"
              height="16"
              fetchPriority="high"
              decoding="sync"
            />
          </Link>
        </div>

        {/* Right: Actions (Search & Cart) */}
        <div className="navbar__actions">
          {/* Search Button */}
          <button
            type="button"
            className="navbar__action-button navbar__action-button--search"
            onClick={() => setIsSearchOpen(true)}
            aria-label="Search store"
          >
            <svg
              className="navbar__icon navbar__icon--search"
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7.2" />
              <line x1="21" y1="21" x2="16.3" y2="16.3" />
            </svg>
          </button>

          {/* Cart Button with Count Badge */}
          <button
            type="button"
            className="navbar__action-button navbar__action-button--cart"
            onClick={openCart}
            aria-label={`Cart with ${totalCount} items`}
          >
            <div className="navbar__cart-icon-wrapper">
              <svg
                className="navbar__icon navbar__icon--cart"
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M6 9h12l1.2 11.2a1 1 0 0 1-1 1.1H5.8a1 1 0 0 1-1-1.1L6 9z" />
                <path d="M9 9V6.5a3 3 0 0 1 6 0V9" />
              </svg>
              {totalCount > 0 && (
                <span className="navbar__badge" aria-hidden="true">
                  {totalCount}
                </span>
              )}
            </div>
          </button>
        </div>
      </div>

      {/* Navigation Drawer (Mobile & Desktop Slide Drawer) */}
      <div
        className={`navbar__drawer-backdrop ${
          isMenuOpen ? 'navbar__drawer-backdrop--active' : ''
        }`}
        onClick={() => setIsMenuOpen(false)}
        aria-hidden="true"
      />

      <nav
        className={`navbar__drawer ${
          isMenuOpen ? 'navbar__drawer--open' : ''
        }`}
        aria-label="Side menu"
      >
        <div className="navbar__drawer-header">
          <span className="navbar__drawer-title">MENU</span>
          <button
            type="button"
            className="navbar__drawer-close"
            onClick={() => setIsMenuOpen(false)}
            aria-label="Close menu"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path
                d="M1 1L13 13M1 13L13 1"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <div className="navbar__drawer-body">
          <ul className="navbar__drawer-menu">
            {/* 1. Accordion: VEYN-SELECTS */}
            <li className="navbar__drawer-item navbar__drawer-item--accordion">
              <button
                type="button"
                className={`navbar__drawer-accordion-header ${
                  (activeMainCategory === 'VEYN-SELECTS' &&
                    Boolean(pathname && (pathname === '/' || pathname.startsWith('/collections/all') || pathname === '/collections/launch-sale'))) ||
                  openSubmenu === 'veyn-selects'
                    ? 'navbar__drawer-accordion-header--active'
                    : ''
                }`}
                onClick={() => toggleSubmenu('veyn-selects')}
                aria-expanded={openSubmenu === 'veyn-selects'}
              >
                <span>VEYN-SELECTS</span>
                <svg
                  className={`navbar__drawer-chevron ${
                    openSubmenu === 'veyn-selects' ? 'navbar__drawer-chevron--rotated' : ''
                  }`}
                  width="10"
                  height="6"
                  viewBox="0 0 10 6"
                  fill="none"
                >
                  <path
                    d="M1 1L5 5L9 1"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              <ul
                className={`navbar__drawer-submenu ${
                  openSubmenu === 'veyn-selects' ? 'navbar__drawer-submenu--open' : ''
                }`}
              >
                {collectionItems.map((item) => {
                  const isItemActive =
                    pathname === '/collections/all-drops' &&
                    currentSearch.includes(item.id.toLowerCase());
                  return (
                    <li key={item.id} className="navbar__drawer-subitem">
                      <Link
                        href={item.href}
                        prefetch={false}
                        className={`navbar__drawer-sublink ${
                          isItemActive ? 'navbar__drawer-sublink--active' : ''
                        }`}
                        onClick={() => {
                          setIsMenuOpen(false);
                        }}
                      >
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
                <li className="navbar__drawer-subitem navbar__drawer-subitem--view-all">
                  <Link
                    href="/collections/all-drops"
                    prefetch={false}
                    className="navbar__drawer-sublink navbar__drawer-sublink--view-all"
                    onClick={() => {
                      setIsMenuOpen(false);
                    }}
                  >
                    VIEW ALL SELECTS &rarr;
                  </Link>
                </li>
              </ul>
            </li>

            {/* 2. Accordion: VEYN-OBJECTS */}
            <li className="navbar__drawer-item navbar__drawer-item--accordion">
              <button
                type="button"
                className={`navbar__drawer-accordion-header ${
                  activeMainCategory === 'VEYN-OBJECTS' ||
                  pathname === '/veyn-objects' ||
                  (pathname && pathname.startsWith('/collections/objects')) ||
                  openSubmenu === 'veyn-objects'
                    ? 'navbar__drawer-accordion-header--active'
                    : ''
                }`}
                onClick={() => toggleSubmenu('veyn-objects')}
                aria-expanded={openSubmenu === 'veyn-objects'}
              >
                <span>VEYN-OBJECTS</span>
                <svg
                  className={`navbar__drawer-chevron ${
                    openSubmenu === 'veyn-objects' ? 'navbar__drawer-chevron--rotated' : ''
                  }`}
                  width="10"
                  height="6"
                  viewBox="0 0 10 6"
                  fill="none"
                >
                  <path
                    d="M1 1L5 5L9 1"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              <ul
                className={`navbar__drawer-submenu ${
                  openSubmenu === 'veyn-objects' ? 'navbar__drawer-submenu--open' : ''
                }`}
              >
                {objectItems.map((item) => {
                  const isItemActive =
                    pathname === '/collections/objects-drops' &&
                    currentSearch.includes(item.id.toLowerCase());
                  return (
                    <li key={item.id} className="navbar__drawer-subitem">
                      <Link
                        href={item.href}
                        prefetch={false}
                        className={`navbar__drawer-sublink ${
                          isItemActive ? 'navbar__drawer-sublink--active' : ''
                        }`}
                        onClick={() => {
                          setIsMenuOpen(false);
                        }}
                      >
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
                <li className="navbar__drawer-subitem navbar__drawer-subitem--view-all">
                  <Link
                    href="/collections/objects-drops"
                    prefetch={false}
                    className="navbar__drawer-sublink navbar__drawer-sublink--view-all"
                    onClick={() => {
                      setIsMenuOpen(false);
                    }}
                  >
                    VIEW ALL OBJECTS &rarr;
                  </Link>
                </li>
              </ul>
            </li>

            {/* 6. LAUNCH SALE */}
            <li className="navbar__drawer-item">
              <Link
                href="/collections/launch-sale"
                prefetch={false}
                className={`navbar__drawer-link navbar__drawer-link--highlight ${
                  pathname === '/collections/launch-sale'
                    ? 'navbar__drawer-link--active'
                    : ''
                }`}
                onClick={() => setIsMenuOpen(false)}
              >
                LAUNCH SALE ⚡️
              </Link>
            </li>

            {/* 7. ALL DROPS */}
            <li className="navbar__drawer-item">
              <Link
                href="/collections/all-drops"
                prefetch={false}
                className={`navbar__drawer-link navbar__drawer-link--highlight ${
                  pathname === '/collections/all-drops'
                    ? 'navbar__drawer-link--active'
                    : ''
                }`}
                onClick={() => setIsMenuOpen(false)}
              >
                ALL DROPS
              </Link>
            </li>

            {/* 8. TRACK ORDER */}
            <li className="navbar__drawer-item">
              <a
                href="https://www.dtdc.com/track-your-shipment/"
                target="_blank"
                rel="noopener noreferrer"
                className="navbar__drawer-link"
                onClick={() => setIsMenuOpen(false)}
              >
                TRACK ORDER
              </a>
            </li>

            {/* 9. Accordion: POLICIES */}
            <li className="navbar__drawer-item navbar__drawer-item--accordion">
              <button
                type="button"
                className={`navbar__drawer-accordion-header ${
                  pathname && pathname.startsWith('/pages/')
                    ? 'navbar__drawer-accordion-header--active'
                    : ''
                }`}
                onClick={() => toggleSubmenu('policies')}
                aria-expanded={openSubmenu === 'policies'}
              >
                <span>POLICIES</span>
                <svg
                  className={`navbar__drawer-chevron ${
                    openSubmenu === 'policies'
                      ? 'navbar__drawer-chevron--rotated'
                      : ''
                  }`}
                  width="10"
                  height="6"
                  viewBox="0 0 10 6"
                  fill="none"
                >
                  <path
                    d="M1 1L5 5L9 1"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              <ul
                className={`navbar__drawer-submenu ${
                  openSubmenu === 'policies'
                    ? 'navbar__drawer-submenu--open'
                    : ''
                }`}
              >
                {policyItems.map((policy) => {
                  const isPolicyActive =
                    pathname === policy.href ||
                    (policy.href.includes('terms') && pathname && pathname.startsWith('/pages/terms'));
                  return (
                    <li key={policy.href} className="navbar__drawer-subitem">
                      <Link
                        href={policy.href}
                        prefetch={false}
                        className={`navbar__drawer-sublink ${
                          isPolicyActive ? 'navbar__drawer-sublink--active' : ''
                        }`}
                        onClick={() => setIsMenuOpen(false)}
                      >
                        {policy.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </li>

            {/* 10. CONTACT US */}
            <li className="navbar__drawer-item">
              <Link
                href="/pages/contact"
                prefetch={false}
                className={`navbar__drawer-link ${
                  pathname === '/pages/contact' || pathname === '/contact' || pathname === '/pages/contact-us'
                    ? 'navbar__drawer-link--active'
                    : ''
                }`}
                onClick={() => setIsMenuOpen(false)}
              >
                CONTACT US
              </Link>
            </li>

            {/* 11. ABOUT VEYNCORE */}
            <li className="navbar__drawer-item">
              <Link
                href="/pages/about"
                prefetch={false}
                className={`navbar__drawer-link ${
                  pathname === '/pages/about' || pathname === '/about'
                    ? 'navbar__drawer-link--active'
                    : ''
                }`}
                onClick={() => setIsMenuOpen(false)}
              >
                ABOUT VEYNCORE
              </Link>
            </li>
          </ul>
        </div>

        <div className="navbar__drawer-footer">
          <button
            type="button"
            className="navbar__drawer-account-link"
            onClick={() => {
              setIsMenuOpen(false);
              openAuthModal(isAuthenticated ? 'account' : 'login');
            }}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 22 22"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M20.7234 20.0751C19.6588 18.2845 18.2153 16.8151 16.5209 15.7975C14.8265 14.7798 12.9335 14.2452 11.0099 14.2412C9.08637 14.2372 7.19164 14.7639 5.49382 15.7744C3.79601 16.785 2.29912 18.2968 1.22855 20.083"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <circle
                cx="10.9992"
                cy="6.24623"
                r="4.32143"
                stroke="currentColor"
                strokeWidth="1.8"
              />
            </svg>
            <span>{isAuthenticated && user ? user.name || 'Account' : 'Log in / Sign up'}</span>
          </button>
        </div>
      </nav>

      {/* Search Modal Panel - Exact Reference Replication */}
      <div
        className={`navbar__search-backdrop ${
          isSearchOpen ? 'navbar__search-backdrop--active' : ''
        }`}
        onClick={() => setIsSearchOpen(false)}
        aria-hidden="true"
      />

      <div
        className={`navbar__search-modal ${
          isSearchOpen ? 'navbar__search-modal--open' : ''
        }`}
        role="dialog"
        aria-modal="true"
        aria-label="Search Store"
      >
        {/* Top Search Input Row (Active live search & submit form) */}
        <form onSubmit={handleSearchSubmit} className="navbar__search-input-row">
          <span className="navbar__search-input-icon">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7.5" />
              <line x1="21" y1="21" x2="16.5" y2="16.5" />
            </svg>
          </span>

          <input
            ref={searchInputRef}
            type="text"
            inputMode="search"
            enterKeyHint="search"
            className="navbar__search-input"
            placeholder="Search products, fits, collections..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            maxLength={128}
            autoComplete="off"
            aria-label="Search products"
          />

          {searchQuery && (
            <button
              type="button"
              className="navbar__search-clear-btn"
              onClick={() => {
                setSearchQuery('');
                if (searchInputRef.current) searchInputRef.current.focus();
              }}
              aria-label="Clear search query"
              title="Clear"
            >
              <svg
                width="11"
                height="11"
                viewBox="0 0 14 14"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <line x1="2" y1="2" x2="12" y2="12" />
                <line x1="12" y1="2" x2="2" y2="12" />
              </svg>
            </button>
          )}

          <button
            type="button"
            className="navbar__search-close-btn"
            onClick={() => setIsSearchOpen(false)}
            aria-label="Close search"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 14 14"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="1" y1="1" x2="13" y2="13" />
              <line x1="1" y1="13" x2="13" y2="1" />
            </svg>
          </button>
        </form>

        {/* Search Results / Products Section */}
        <div className="navbar__search-products-section">
          {!searchQuery.trim() ? (
            /* 1. INITIAL EMPTY SEARCH STATE: POPULAR SEARCHES & TRENDING DROPS */
            <div className="navbar__search-empty-content">
              {popularTags.length > 0 && (
                <div className="navbar__search-popular-wrap">
                  <p className="navbar__search-section-title">Popular Searches</p>
                  <SearchQuickLinks tags={popularTags} onSelect={handleTagClick} />
                </div>
              )}

              {trendingProducts.length > 0 && (
                <div className="navbar__search-trending-wrap">
                  <p className="navbar__search-section-title">Trending Now</p>
                  <div className="navbar__search-products-grid">
                    {trendingProducts.map((rawProduct) => {
                      const product = resolveSearchDisplayProduct(rawProduct);
                      return (
                      <Link
                        key={product.id}
                        href={product.href}
                        prefetch={false}
                        className="navbar__search-product-card"
                        onPointerDown={(e) => {
                          const handle = String(product.href || '').replace(/^\/products\//, '');
                          const previewSrc = e.currentTarget.querySelector('img')?.currentSrc || '';
                          warmProductNavigation(router, handle, null, product.image, {
                            onIntent: true,
                            previewSrc,
                          });
                        }}
                        onMouseEnter={(e) => {
                          const handle = String(product.href || '').replace(/^\/products\//, '');
                          const previewSrc = e.currentTarget.querySelector('img')?.currentSrc || '';
                          warmProductNavigation(router, handle, null, product.image, {
                            previewSrc,
                          });
                        }}
                        onClick={() => setIsSearchOpen(false)}
                      >
                        <div className="navbar__search-product-image-wrap">
                          {product.launchSaleBadge && (
                            <span className="navbar__search-product-badge">
                              {product.launchSaleBadge}
                            </span>
                          )}
                          <img
                            src={optimizeImageUrl(product.image, 240)}
                            alt={product.title}
                            className="navbar__search-product-image"
                            loading="lazy"
                            decoding="async"
                            onError={(e) => {
                              e.target.onerror = null;
                              e.target.src = '/images/products/artic-blue-wide.jpg';
                            }}
                          />
                        </div>
                        <div className="navbar__search-product-info">
                          <h4 className="navbar__search-product-name">
                            {product.title}
                          </h4>
                          <div className="navbar__search-product-prices">
                            {product.originalPrice && (
                              <span className="navbar__search-product-original-price">
                                {product.originalPrice}
                              </span>
                            )}
                            <span
                              className={`navbar__search-product-sale-price ${
                                product.launchSaleBadge ? 'navbar__search-product-sale-price--launch' : ''
                              }`.trim()}
                            >
                              {product.salePrice}
                            </span>
                          </div>
                        </div>
                      </Link>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : isSearching ? (
            /* 2. LOADING STATE */
            <div className="navbar__search-loading">
              <div className="navbar__search-spinner" />
              <p>Searching catalog for &ldquo;{searchQuery}&rdquo;...</p>
            </div>
          ) : searchResults.length > 0 ? (
            /* 3. DYNAMIC SEARCH RESULTS */
            <div className="navbar__search-results-wrap">
              <div className="navbar__search-results-header">
                <p className="navbar__search-section-title">
                  Results for &ldquo;{searchQuery}&rdquo; ({searchResults.length})
                </p>
              </div>

              <div className="navbar__search-products-grid">
                {searchResults.map((rawProduct) => {
                  const product = resolveSearchDisplayProduct(rawProduct);
                  return (
                  <Link
                    key={product.id}
                    href={product.href}
                    prefetch={false}
                    className="navbar__search-product-card"
                    onPointerDown={(e) => {
                      const handle = String(product.href || '').replace(/^\/products\//, '');
                      const previewSrc = e.currentTarget.querySelector('img')?.currentSrc || '';
                      warmProductNavigation(router, handle, null, product.image, {
                        onIntent: true,
                        previewSrc,
                      });
                    }}
                    onMouseEnter={(e) => {
                      const handle = String(product.href || '').replace(/^\/products\//, '');
                      const previewSrc = e.currentTarget.querySelector('img')?.currentSrc || '';
                      warmProductNavigation(router, handle, null, product.image, {
                        previewSrc,
                      });
                    }}
                    onClick={() => setIsSearchOpen(false)}
                  >
                    <div className="navbar__search-product-image-wrap">
                      {product.launchSaleBadge && (
                        <span className="navbar__search-product-badge">
                          {product.launchSaleBadge}
                        </span>
                      )}
                      <img
                        src={optimizeImageUrl(product.image, 240)}
                        alt={product.title}
                        className="navbar__search-product-image"
                        loading="lazy"
                        decoding="async"
                        onError={(e) => {
                          e.target.onerror = null;
                          e.target.src = '/images/products/artic-blue-wide.jpg';
                        }}
                      />
                    </div>
                    <div className="navbar__search-product-info">
                      <h4 className="navbar__search-product-name">
                        {product.title}
                      </h4>
                      <div className="navbar__search-product-prices">
                        {product.originalPrice && (
                          <span className="navbar__search-product-original-price">
                            {product.originalPrice}
                          </span>
                        )}
                        <span
                          className={`navbar__search-product-sale-price ${
                            product.launchSaleBadge ? 'navbar__search-product-sale-price--launch' : ''
                          }`.trim()}
                        >
                          {product.salePrice}
                        </span>
                      </div>
                    </div>
                  </Link>
                  );
                })}
              </div>

              <div className="navbar__search-footer">
                <button
                  type="button"
                  className="navbar__search-view-all-btn"
                  onClick={handleSearchSubmit}
                >
                  View all results for &ldquo;{searchQuery}&rdquo; &rarr;
                </button>
              </div>
            </div>
          ) : (
            /* 4. NO RESULTS MATCHING QUERY */
            <div className="navbar__search-no-results">
              <p className="navbar__search-no-results-text">
                No products found matching &ldquo;{searchQuery}&rdquo;
              </p>
              <p className="navbar__search-no-results-hint">
                Try searching fits, categories, or select from popular tags:
              </p>
              <SearchQuickLinks
                tags={popularTags.slice(0, 6)}
                centered
                onSelect={handleTagClick}
              />
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
