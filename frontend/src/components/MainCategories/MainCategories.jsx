'use client';

import React, { useState, useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import './MainCategories.css';

const CATEGORIES = [
  { id: 'VEYN-SELECTS', label: 'VEYN-SELECTS', path: '/' },
  { id: 'VEYN-OBJECTS', label: 'VEYN-OBJECTS', path: '/veyn-objects' }
];

export default function MainCategories({ activeCategory = null, onSelectCategory }) {
  const router = useRouter();
  const pathname = usePathname();
  const [selectedCat, setSelectedCat] = useState(activeCategory);

  // Prefetch storefront routes for 0ms latency transitions
  useEffect(() => {
    if (router && typeof router.prefetch === 'function') {
      router.prefetch('/');
      router.prefetch('/veyn-objects');
    }
  }, [router]);

  // Keep selectedCat synchronized with incoming activeCategory prop
  useEffect(() => {
    setSelectedCat(activeCategory || null);
  }, [activeCategory]);

  const handleClick = (e, cat) => {
    e.preventDefault();

    // 1. Instantly move the active indicator on click
    setSelectedCat(cat.id);

    // 2. Notify parent state handler immediately
    if (onSelectCategory) {
      onSelectCategory(cat.id);
    }

    const targetUrl = cat.id === 'VEYN-OBJECTS' ? '/veyn-objects' : '/';
    const isStorefront = pathname === '/' || pathname === '/veyn-objects';

    if (isStorefront) {
      // Navigate via Next.js router when not already handled by StoreFront.handleSelectCategory
      if (!onSelectCategory && typeof window !== 'undefined' && window.location.pathname !== targetUrl) {
        router.push(targetUrl);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      // From PDP, collection pages, or any other page, navigate directly to category homepage
      router.push(targetUrl);
    }
  };

  return (
    <nav className="main-categories" aria-label="Main category navigation">
      <div className="main-categories__list" role="tablist">
        {CATEGORIES.map((cat) => {
          const isActive = selectedCat === cat.id;
          return (
            <div
              key={cat.id}
              className={`main-categories__item ${
                isActive ? 'main-categories__item--active' : ''
              }`}
              role="presentation"
            >
              <button
                type="button"
                className={`main-categories__link ${
                  isActive ? 'main-categories__link--active' : ''
                }`}
                role="tab"
                aria-selected={isActive}
                onClick={(e) => handleClick(e, cat)}
              >
                <span className="main-categories__text">{cat.label}</span>
              </button>
            </div>
          );
        })}
      </div>
    </nav>
  );
}
