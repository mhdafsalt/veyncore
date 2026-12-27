'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { API_BASE_URL } from '@/lib/constants';
import { sanitizeBannerDestinationPath } from '@/lib/bannerDestinationUtils';
import './ObjectsCategories.css';

export default function ObjectsCategories() {
  const [categories, setCategories] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();

    const fetchCategories = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/content/swipeCategories?t=${Date.now()}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const json = await res.json();
        if (isMounted && res.ok && json.success && Array.isArray(json.data)) {
          const filtered = json.data
            .filter((c) => c.targetSection === 'VEYN-OBJECTS' && c.active !== false)
            .map((c) => ({
              id: c.id || c.key,
              title: c.label || c.key,
              href:
                sanitizeBannerDestinationPath(c.collectionPath) ||
                `/collections/objects-drops?category=${encodeURIComponent((c.key || c.id || '').toLowerCase().trim())}`,
              image: c.image || '/images/hero/hero-card-3.jpg',
              desc: c.desc || '',
              count: 'ARCHIVE',
            }));
          setCategories(filtered);
        }
      } catch (e) {
        // Silently catch error
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    fetchCategories();
    return () => {
      isMounted = false;
      controller.abort();
    };
  }, []);

  if (!isLoading && categories.length === 0) return null;

  return (
    <section className="objects-categories" id="objects-categories">
      <div className="objects-categories__container">
        {/* Section Header */}
        <div className="objects-categories__header">
          <div className="objects-categories__title-wrap">
            <span className="objects-categories__subtitle">TACTICAL ARTIFACTS</span>
            <h2 className="objects-categories__title">CURATED OBJECT ARCHIVES</h2>
          </div>
          <span className="objects-categories__count">
            {categories.length > 0 ? `${categories.length} ARCHIVES AVAILABLE` : 'ARCHIVES'}
          </span>
        </div>

        {/* Categories Grid */}
        <div className="objects-categories__grid">
          {categories.map((cat) => (
            <Link
              key={cat.id}
              href={cat.href}
              className="objects-cat-card"
              id={cat.id}
            >
              <div className="objects-cat-card__media">
                <img
                  src={cat.image}
                  alt={cat.title}
                  className="objects-cat-card__img"
                  loading="lazy"
                />
                <div className="objects-cat-card__overlay" />
                <span className="objects-cat-card__pill">{cat.count}</span>
              </div>

              <div className="objects-cat-card__content">
                <div className="objects-cat-card__heading-row">
                  <h3 className="objects-cat-card__title">{cat.title}</h3>
                  <span className="objects-cat-card__arrow">→</span>
                </div>
                {cat.desc && <p className="objects-cat-card__desc">{cat.desc}</p>}
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
