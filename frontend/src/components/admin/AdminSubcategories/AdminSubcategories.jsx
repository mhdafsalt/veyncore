'use client';

import React, { useState, useMemo } from 'react';
import './AdminSubcategories.css';

const getLockedPosition = (item) => {
  const idNorm = String(item?.id || '').trim().toLowerCase();
  const labelNorm = String(item?.label || '')
    .replace(/⚡|⚡️/g, '')
    .trim()
    .toUpperCase();
  if (idNorm === 'home' || labelNorm === 'HOME') return 1;
  if (idNorm === 'all-drops' || idNorm === 'all-drops-obj' || labelNorm === 'ALL DROPS') return 2;
  return null;
};

const getSortOrderValue = (item) => {
  const lockedPos = getLockedPosition(item);
  if (lockedPos !== null) return lockedPos;
  if (item?.sortOrder === '' || item?.sortOrder === null || item?.sortOrder === undefined) {
    return Number.MAX_SAFE_INTEGER;
  }
  const num = Number(item.sortOrder);
  return Number.isFinite(num) ? num : Number.MAX_SAFE_INTEGER;
};

const getRowKey = (item, rawIdx) =>
  String(item?._id || `${item?.mainCategory || 'VEYN-SELECTS'}::${item?.id || 'row'}::${rawIdx}`);

export default function AdminSubcategories({
  subcategories = [],
  loading = false,
  isSaving = false,
  onRefresh,
  onAddItem,
  onEditItem,
  onDeleteItem,
  onToggleItem,
  onSaveSortOrders,
}) {
  const [draftOrders, setDraftOrders] = useState({});

  const { selectsRows, objectsRows } = useMemo(() => {
    const indexed = (subcategories || []).map((item, rawIdx) => ({
      item,
      rawIdx,
      rowKey: getRowKey(item, rawIdx),
    }));

    const sortRows = (rows) =>
      [...rows].sort((a, b) => {
        const tierA = getLockedPosition(a.item) ?? 3;
        const tierB = getLockedPosition(b.item) ?? 3;
        if (tierA !== tierB) return tierA - tierB;
        const diff = getSortOrderValue(a.item) - getSortOrderValue(b.item);
        return diff !== 0 ? diff : a.rawIdx - b.rawIdx;
      });

    return {
      selectsRows: sortRows(
        indexed.filter(({ item }) => (item.mainCategory || 'VEYN-SELECTS') !== 'VEYN-OBJECTS')
      ),
      objectsRows: sortRows(
        indexed.filter(({ item }) => item.mainCategory === 'VEYN-OBJECTS')
      ),
    };
  }, [subcategories]);

  const handleSortInputChange = (rowKey, value) => {
    setDraftOrders((prev) => ({
      ...prev,
      [rowKey]: value,
    }));
  };

  const getEffectiveOrder = (item, rowKey) => {
    const raw =
      rowKey in draftOrders
        ? draftOrders[rowKey]
        : item?.sortOrder !== undefined && item?.sortOrder !== null
        ? String(item.sortOrder)
        : '';
    if (String(raw).trim() === '') return null;
    const num = Number(raw);
    return Number.isInteger(num) ? num : null;
  };

  const getPendingUpdatesForSection = (rows) => {
    const updates = {};
    let hasChanges = false;
    let hasInvalid = false;
    let invalidReason = '';
    const seenOrders = new Map();

    rows.forEach(({ item, rawIdx, rowKey }) => {
      if (getLockedPosition(item) !== null) return;
      const effectiveOrder = getEffectiveOrder(item, rowKey);
      const isModified = rowKey in draftOrders;

      if (effectiveOrder === null || effectiveOrder < 3) {
        if (isModified) {
          hasInvalid = true;
          invalidReason = 'Min Order: 3';
        }
        return;
      }

      const prevSeen = seenOrders.get(effectiveOrder);
      if (prevSeen && (isModified || prevSeen.isModified)) {
        hasInvalid = true;
        invalidReason = `Duplicate Order (${effectiveOrder})`;
      } else if (!prevSeen || isModified) {
        seenOrders.set(effectiveOrder, { label: item.label || item.id, isModified });
      }

      if (!isModified) return;
      const savedVal =
        item.sortOrder !== undefined && item.sortOrder !== null && item.sortOrder !== ''
          ? Number(item.sortOrder)
          : null;
      if (savedVal !== effectiveOrder) {
        updates[rawIdx] = effectiveOrder;
        hasChanges = true;
      }
    });

    return { updates, hasChanges, hasInvalid, invalidReason };
  };

  const handleSaveSectionOrder = async (rows) => {
    if (!onSaveSortOrders) return;
    const { updates, hasChanges, hasInvalid } = getPendingUpdatesForSection(rows);
    if (hasInvalid || !hasChanges) return;

    const ok = await onSaveSortOrders(updates);
    if (ok !== false) {
      setDraftOrders((prev) => {
        const next = { ...prev };
        rows.forEach(({ rowKey }) => {
          delete next[rowKey];
        });
        return next;
      });
    }
  };

  const renderSection = ({ title, subtitle, mainCategory, badgeVariant, rows, addButtonLabel }) => {
    const { hasChanges, hasInvalid, invalidReason } = getPendingUpdatesForSection(rows);

    const unlockedOrders = rows
      .filter(({ item }) => getLockedPosition(item) === null)
      .map(({ item, rowKey }) => getEffectiveOrder(item, rowKey))
      .filter((n) => n !== null && n >= 3);
    const maxEffective = unlockedOrders.length > 0 ? Math.max(...unlockedOrders) : 3;
    const maxOption = Math.max(15, maxEffective + 4);
    const baseOptions = [];
    for (let n = 3; n <= maxOption; n++) {
      baseOptions.push(n);
    }

    return (
      <section className="admin-card admin-subcategories__section" aria-label={title}>
        <div className="admin-subcategories__section-header">
          <div className="admin-subcategories__section-meta">
            <div className="admin-subcategories__section-title-row">
              <span className={`admin-badge admin-badge--${badgeVariant}`}>{mainCategory}</span>
              <h2 className="admin-subcategories__section-title">{title}</h2>
              <span className="admin-subcategories__count-pill">{rows.length} tabs</span>
            </div>
            <p className="admin-subcategories__section-subtitle">{subtitle}</p>
          </div>

          <div className="admin-subcategories__section-actions">
            {(hasChanges || hasInvalid) && onSaveSortOrders && (
              <button
                type="button"
                className="admin-btn admin-btn--outline admin-subcategories__save-order-btn"
                onClick={() => handleSaveSectionOrder(rows)}
                disabled={isSaving || hasInvalid}
                title={
                  hasInvalid
                    ? 'Resolve invalid or duplicate Sort Order values (unique numbers >= 3 required).'
                    : 'Save manual display order'
                }
              >
                {isSaving ? 'Saving...' : hasInvalid ? invalidReason || 'Invalid Order' : '✓ Save Order'}
              </button>
            )}
            <button
              type="button"
              className="admin-btn admin-btn--black"
              onClick={() => onAddItem && onAddItem(mainCategory)}
            >
              {addButtonLabel}
            </button>
          </div>
        </div>

        <div className="admin-table-responsive">
          <table className="admin-table">
            <thead>
              <tr>
                <th style={{ width: '110px' }}>SORT ORDER</th>
                <th>LABEL</th>
                <th>TARGET ROUTE</th>
                <th>GLOW EFFECT</th>
                <th>STATUS</th>
                <th style={{ textAlign: 'right' }}>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: '36px', color: '#64748b' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                      <span className="admin-loading-spinner" style={{ width: '16px', height: '16px', borderWidth: '2px' }} />
                      <span>Loading {mainCategory} subcategories...</span>
                    </div>
                  </td>
                </tr>
              ) : rows.length > 0 ? (
                rows.map(({ item: sub, rawIdx, rowKey }) => {
                  const lockedPos = getLockedPosition(sub);
                  const effectiveNum = getEffectiveOrder(sub, rowKey);
                  const displayValue = effectiveNum !== null ? String(effectiveNum) : '';

                  const occupiedByOthers = new Map();
                  if (lockedPos === null) {
                    rows.forEach((other) => {
                      if (other.rowKey === rowKey || getLockedPosition(other.item) !== null) return;
                      const otherOrder = getEffectiveOrder(other.item, other.rowKey);
                      if (otherOrder !== null && otherOrder >= 3 && !occupiedByOthers.has(otherOrder)) {
                        occupiedByOthers.set(otherOrder, String(other.item.label || other.item.id || 'Assigned').trim());
                      }
                    });
                  }

                  const isInvalidSelection =
                    lockedPos === null &&
                    rowKey in draftOrders &&
                    (effectiveNum === null || effectiveNum < 3 || occupiedByOthers.has(effectiveNum));
                  const hasLegacySubThree =
                    lockedPos === null && effectiveNum !== null && effectiveNum < 3;

                  return (
                    <tr key={rowKey}>
                      <td>
                        {lockedPos !== null ? (
                          <span
                            className="admin-subcategories__locked-order"
                            title={`Position ${lockedPos} is permanently fixed for ${sub.label}`}
                          >
                            <span>{lockedPos}</span>
                            <span className="admin-subcategories__lock-tag">FIXED</span>
                          </span>
                        ) : (
                          <select
                            aria-label={`Sort order for ${sub.label}`}
                            className={`admin-subcategories__sort-input ${
                              isInvalidSelection ? 'admin-subcategories__sort-input--invalid' : ''
                            }`}
                            title="Select unique display order (3 or higher; occupied slots are disabled)"
                            value={displayValue}
                            onChange={(e) => handleSortInputChange(rowKey, e.target.value)}
                            disabled={isSaving}
                          >
                            {hasLegacySubThree && (
                              <option value={displayValue} disabled style={{ color: '#9ca3af' }}>
                                {displayValue} — Legacy (&lt;3)
                              </option>
                            )}
                            {baseOptions.map((n) => {
                              const occupier = occupiedByOthers.get(n);
                              const isOccupied = Boolean(occupier);
                              return (
                                <option
                                  key={n}
                                  value={String(n)}
                                  disabled={isOccupied}
                                  style={isOccupied ? { color: '#9ca3af' } : undefined}
                                >
                                  {isOccupied ? `${n} — Occupied (${occupier})` : `${n}`}
                                </option>
                              );
                            })}
                          </select>
                        )}
                      </td>
                      <td style={{ fontWeight: 700, color: '#0f172a' }}>
                        {sub.label}
                        {sub.isGlow && (
                          <span style={{ marginLeft: '6px', fontSize: '11px', color: '#f59e0b' }}>
                            ⚡️ Glow
                          </span>
                        )}
                      </td>
                      <td style={{ fontFamily: 'Inter, monospace', fontSize: '11.5px', color: '#64748b' }}>
                        {sub.href}
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => onToggleItem && onToggleItem(rawIdx, 'isGlow')}
                          className={`admin-badge admin-badge--${
                            sub.isGlow ? 'vip' : 'standard'
                          } admin-subcategories__toggle-btn`}
                        >
                          {sub.isGlow ? 'GLOW ACTIVE' : 'NO GLOW'}
                        </button>
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => onToggleItem && onToggleItem(rawIdx, 'active')}
                          className={`admin-badge admin-badge--${
                            sub.active !== false ? 'active' : 'inactive'
                          } admin-subcategories__toggle-btn`}
                        >
                          {sub.active !== false ? 'ACTIVE' : 'HIDDEN'}
                        </button>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div className="admin-row-actions">
                          <button
                            type="button"
                            className="admin-icon-btn"
                            title="Edit Subcategory"
                            onClick={() => onEditItem && onEditItem(rawIdx)}
                          >
                            ✎
                          </button>
                          <button
                            type="button"
                            className="admin-icon-btn admin-icon-btn--danger"
                            title="Delete Subcategory"
                            onClick={() => onDeleteItem && onDeleteItem(rawIdx)}
                          >
                            ✕
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: '32px', color: '#64748b' }}>
                    No custom subcategories configured for {mainCategory}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    );
  };

  return (
    <div className="admin-view">
      <div className="admin-view__header">
        <div>
          <h1 className="admin-view__title">SUBCATEGORIES NAVIGATION BAR</h1>
          <p className="admin-view__subtitle">
            Manage VEYN-SELECTS and VEYN-OBJECTS subcategories separately with independent manual display ordering.
          </p>
        </div>
        <div className="admin-view__actions">
          {onRefresh && (
            <button
              type="button"
              className="admin-btn admin-btn--outline"
              onClick={() => {
                setDraftOrders({});
                onRefresh();
              }}
              disabled={loading}
              title="Refresh subcategories from database"
            >
              ↻ Refresh
            </button>
          )}
        </div>
      </div>

      <div className="admin-subcategories__sections">
        {renderSection({
          title: 'VEYN-SELECTS NAVIGATION',
          subtitle: 'Independent tabs & display sequence shown on VEYN-SELECTS storefront.',
          mainCategory: 'VEYN-SELECTS',
          badgeVariant: 'selects',
          rows: selectsRows,
          addButtonLabel: '+ ADD SELECTS TAB',
        })}

        {renderSection({
          title: 'VEYN-OBJECTS NAVIGATION',
          subtitle: 'Independent tabs & display sequence shown on VEYN-OBJECTS storefront.',
          mainCategory: 'VEYN-OBJECTS',
          badgeVariant: 'objects',
          rows: objectsRows,
          addButtonLabel: '+ ADD OBJECTS TAB',
        })}
      </div>
    </div>
  );
}
