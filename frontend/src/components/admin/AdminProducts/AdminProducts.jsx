'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { FiTrash2 } from 'react-icons/fi';
import { formatIstDateParts } from '@/lib/istDateUtils';
import { computeInventorySummary } from '@/lib/inventoryUtils';
import { getEffectiveProductBadge } from '@/lib/newTagUtils';
import './AdminProducts.css';

export default function AdminProducts({
  products = [],
  loading = false,
  onAddProduct,
  onEditProduct,
  onDeleteProduct,
  onToggleStock,
  onPublishNow,
}) {
  const [categoryFilter, setCategoryFilter] = useState('ALL'); // 'ALL' | 'VEYN-SELECTS' | 'VEYN-OBJECTS' | 'SCHEDULED' | 'DRAFT'
  const [searchQuery, setSearchQuery] = useState('');

  const scheduledCount = useMemo(
    () => products.filter((p) => p.publishStatus === 'scheduled').length,
    [products]
  );

  const draftCount = useMemo(
    () => products.filter((p) => p.publishStatus === 'draft').length,
    [products]
  );

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const matchCat =
        categoryFilter === 'ALL'
          ? true
          : categoryFilter === 'SCHEDULED'
          ? p.publishStatus === 'scheduled'
          : categoryFilter === 'DRAFT'
          ? p.publishStatus === 'draft'
          : p.category === categoryFilter;
      const query = searchQuery.trim().toLowerCase();
      const matchSearch =
        !query ||
        p.title?.toLowerCase().includes(query) ||
        p.handle?.toLowerCase().includes(query) ||
        p.subCategory?.toLowerCase().includes(query) ||
        p.fit?.toLowerCase().includes(query);

      return matchCat && matchSearch;
    });
  }, [products, categoryFilter, searchQuery]);

  return (
    <div className="admin-view">
      <div className="admin-view__header">
        <div>
          <h1 className="admin-view__title">PRODUCTS INVENTORY</h1>
          <p className="admin-view__subtitle">
             VEYN-SELECTS  &amp; VEYN-OBJECTS 
          </p>
        </div>
        <div className="admin-view__actions">
          <button
            type="button"
            className="admin-btn admin-btn--black"
            onClick={onAddProduct}
          >
            + ADD PRODUCT
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="admin-filters-bar">
        <div className="admin-filter-pills">
          <button
            type="button"
            className={`admin-filter-pill ${
              categoryFilter === 'ALL' ? 'admin-filter-pill--active' : ''
            }`}
            onClick={() => setCategoryFilter('ALL')}
          >
            ALL PRODUCTS ({products.length})
          </button>
          <button
            type="button"
            className={`admin-filter-pill ${
              categoryFilter === 'VEYN-SELECTS' ? 'admin-filter-pill--active' : ''
            }`}
            onClick={() => setCategoryFilter('VEYN-SELECTS')}
          >
            VEYN-SELECTS ({products.filter((p) => p.category === 'VEYN-SELECTS').length})
          </button>
          <button
            type="button"
            className={`admin-filter-pill ${
              categoryFilter === 'VEYN-OBJECTS' ? 'admin-filter-pill--active' : ''
            }`}
            onClick={() => setCategoryFilter('VEYN-OBJECTS')}
          >
            VEYN-OBJECTS ({products.filter((p) => p.category === 'VEYN-OBJECTS').length})
          </button>
          <button
            type="button"
            className={`admin-filter-pill ${
              categoryFilter === 'SCHEDULED' ? 'admin-filter-pill--active' : ''
            }`}
            onClick={() => setCategoryFilter('SCHEDULED')}
          >
            SCHEDULED ({scheduledCount})
          </button>
          {draftCount > 0 && (
            <button
              type="button"
              className={`admin-filter-pill ${
                categoryFilter === 'DRAFT' ? 'admin-filter-pill--active' : ''
              }`}
              onClick={() => setCategoryFilter('DRAFT')}
            >
              DRAFTS ({draftCount})
            </button>
          )}
        </div>

        <div className="admin-search-wrap">
          <input
            type="text"
            placeholder="Search by title, handle, fit..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="admin-search-input"
          />
          {searchQuery && (
            <button
              type="button"
              className="admin-search-clear"
              onClick={() => setSearchQuery('')}
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Products Table Card */}
      <div className="admin-card">
        <div className="admin-table-responsive">
          <table className="admin-table">
            <thead>
              <tr>
                <th>IMAGE</th>
                <th>TITLE &amp; HANDLE</th>
                <th>CATEGORY</th>
                <th>SUBCATEGORY</th>
                <th>PRICE</th>
                <th>BADGE</th>
                <th>STOCK</th>
                <th>STATUS / SCHEDULE</th>
                <th style={{ textAlign: 'right' }}>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.length > 0 ? (
                filteredProducts.map((p) => {
                  const status = p.publishStatus || 'published';
                  const istParts =
                    status === 'scheduled' && p.scheduledPublishAt
                      ? formatIstDateParts(p.scheduledPublishAt)
                      : { dateLabel: '', timeLabel: '' };
                  const isUnreleased = status === 'scheduled' || status === 'draft';

                  return (
                  <tr key={p._id || p.handle}>
                    <td style={{ width: '64px' }}>
                      <img
                        src={p.thumbnail || p.images?.[0] || '/images/products/artic-blue-wide.jpg'}
                        alt={p.title}
                        className="admin-product-thumb"
                        onError={(e) => {
                          e.target.onerror = null;
                          e.target.src = '/images/products/artic-blue-wide.jpg';
                        }}
                      />
                    </td>
                    <td>
                      <div className="admin-products__title">{p.title}</div>
                      <div className="admin-products__handle">
                        /products/{p.handle}
                      </div>
                    </td>
                    <td>
                      <span
                        className={`admin-badge admin-badge--${
                          p.category === 'VEYN-OBJECTS' ? 'objects' : 'selects'
                        }`}
                      >
                        {p.category}
                      </span>
                    </td>
                    <td>
                      <span style={{ fontSize: '12px', fontWeight: 600 }}>
                        {p.subCategory || p.fit || '—'}
                      </span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 700 }}>
                        Rs. {Number(p.price || 0).toLocaleString('en-IN')}.00
                      </div>
                      {p.comparePrice && (
                        <div style={{ fontSize: '11px', color: '#64748b', textDecoration: 'line-through' }}>
                          Rs. {Number(p.comparePrice).toLocaleString('en-IN')}.00
                        </div>
                      )}
                    </td>
                    <td>
                      {(() => {
                        const effectiveBadge =
                          p.effectiveBadge !== undefined
                            ? p.effectiveBadge
                            : getEffectiveProductBadge(p);
                        return effectiveBadge ? (
                          <span className="admin-badge admin-badge--badge">
                            {effectiveBadge}
                          </span>
                        ) : (
                          <span style={{ color: '#94a3b8' }}>—</span>
                        );
                      })()}
                    </td>
                    <td>
                      {(() => {
                        const inv = computeInventorySummary(p);
                        if (inv.inventoryMode === 'color_size' && inv.colorVariants.length > 0) {
                          return (
                            <div className="admin-products__size-stock-wrap">
                              <button
                                type="button"
                                onClick={() => onEditProduct(p)}
                                className={`admin-badge admin-badge--${
                                  inv.inStock ? 'in-stock' : 'out-stock'
                                } admin-products__stock-btn`}
                                title="Color + size inventory — click to edit variant stock"
                              >
                                {inv.inStock
                                  ? `✓ AVAIL ${inv.totalAvailableStock} / ${inv.totalPhysicalStock}`
                                  : `✕ SOLD OUT (0 / ${inv.totalPhysicalStock})`}
                              </button>
                              <span className="admin-products__legacy-meta">
                                {inv.activeColorsCount} COLOR{inv.activeColorsCount === 1 ? '' : 'S'}
                                {inv.totalReservedStock > 0 ? ` • ${inv.totalReservedStock} res` : ''}
                              </span>
                              <div className="admin-products__size-chips">
                                {inv.colorVariants.map((col) => (
                                  <span
                                    key={col.colorId || col.name}
                                    className={`admin-products__size-chip ${
                                      !col.isActive || col.totalAvailableStock <= 0
                                        ? 'admin-products__size-chip--out'
                                        : 'admin-products__size-chip--ok'
                                    }`}
                                    title={`${col.name}: ${col.sizeVariants
                                      .map((sv) => `${sv.size}=${sv.availableStock}`)
                                      .join(', ')}`}
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                  >
                                    <span
                                      className="admin-products__color-dot"
                                      style={{ backgroundColor: col.hex || '#111827' }}
                                      aria-hidden="true"
                                    />
                                    {col.name}:{col.totalAvailableStock}
                                  </span>
                                ))}
                              </div>
                            </div>
                          );
                        }

                        if (inv.inventoryMode === 'size' && inv.variants.length > 0) {
                          return (
                            <div className="admin-products__size-stock-wrap">
                              <button
                                type="button"
                                onClick={() => onEditProduct(p)}
                                className={`admin-badge admin-badge--${
                                  inv.inStock ? 'in-stock' : 'out-stock'
                                } admin-products__stock-btn`}
                                title="Size-wise inventory — click to edit individual size stock"
                              >
                                {inv.inStock
                                  ? `✓ AVAIL ${inv.totalAvailableStock} / ${inv.totalPhysicalStock}`
                                  : `✕ SOLD OUT (0 / ${inv.totalPhysicalStock})`}
                              </button>
                              {inv.totalReservedStock > 0 && (
                                <span className="admin-products__reserved-meta">
                                  {inv.totalReservedStock} reserved
                                </span>
                              )}
                              <div className="admin-products__size-chips">
                                {inv.variants.map((v) => (
                                  <span
                                    key={v.size}
                                    className={`admin-products__size-chip ${
                                      v.availableStock <= 0
                                        ? 'admin-products__size-chip--out'
                                        : 'admin-products__size-chip--ok'
                                    }`}
                                    title={`Size ${v.size}: ${v.stock} physical, ${v.reservedStock} reserved, ${v.availableStock} available`}
                                  >
                                    {v.size}:{v.availableStock}
                                  </span>
                                ))}
                              </div>
                            </div>
                          );
                        }

                        return (
                          <div className="admin-products__size-stock-wrap">
                            <button
                              type="button"
                              onClick={() => onToggleStock(p)}
                              className={`admin-badge admin-badge--${
                                inv.inStock ? 'in-stock' : 'out-stock'
                              } admin-products__stock-btn`}
                              title="Legacy global stock — click to toggle stock or Edit Product to configure per-size stock"
                            >
                              {inv.inStock
                                ? `✓ IN STOCK (${inv.totalAvailableStock})`
                                : '✕ SOLD OUT'}
                            </button>
                            <span className="admin-products__legacy-meta">
                              LEGACY{inv.totalReservedStock > 0 ? ` • ${inv.totalReservedStock} res` : ''}
                            </span>
                          </div>
                        );
                      })()}
                    </td>
                    <td>
                      <div className="admin-products__status-col">
                        <span
                          className={`admin-products__status-pill admin-products__status-pill--${
                            status === 'scheduled'
                              ? 'scheduled'
                              : status === 'draft'
                              ? 'draft'
                              : 'published'
                          }`}
                        >
                          {status === 'scheduled'
                            ? 'SCHEDULED'
                            : status === 'draft'
                            ? 'DRAFT'
                            : 'PUBLISHED'}
                        </span>
                        {status === 'scheduled' && istParts.dateLabel && (
                          <span className="admin-products__schedule-meta">
                            {istParts.dateLabel} • {istParts.timeLabel}
                          </span>
                        )}
                      </div>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div className="admin-row-actions">
                        {isUnreleased && onPublishNow && (
                          <button
                            type="button"
                            className="admin-products__publish-now-btn"
                            title="Publish immediately to storefront"
                            onClick={() => onPublishNow(p)}
                          >
                            Publish Now
                          </button>
                        )}
                        {!isUnreleased && (
                          <Link
                            href={`/products/${p.handle}`}
                            target="_blank"
                            className="admin-icon-btn"
                            title="View Live Product"
                          >
                            ↗
                          </Link>
                        )}
                        <button
                          type="button"
                          className="admin-icon-btn"
                          title="Edit Product"
                          onClick={() => onEditProduct(p)}
                        >
                          ✎
                        </button>
                        <button
                          type="button"
                          className="admin-icon-btn admin-icon-btn--danger"
                          title="Delete Product"
                          aria-label={`Delete ${p.title || 'product'}`}
                          onClick={() => onDeleteProduct(p)}
                        >
                          <FiTrash2 size={15} aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: '40px' }}>
                    <p style={{ color: '#64748b', marginBottom: '12px' }}>
                      {loading ? 'Loading catalog items...' : 'No products found matching filters.'}
                    </p>
                    <button
                      type="button"
                      className="admin-btn admin-btn--sm admin-btn--black"
                      onClick={onAddProduct}
                    >
                      + Create First Product
                    </button>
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
