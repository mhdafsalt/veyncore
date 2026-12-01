'use client';

import React, { useState, useMemo, useRef } from 'react';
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
  savingSection = null,
  onRefresh,
  onAddItem,
  onEditItem,
  onDeleteItem,
  onToggleItem,
  onSaveSortOrders,
}) {
  // Independent per-mainCategory draft sequence of reorderable rowKeys after drag-and-drop
  const [draftOrderKeys, setDraftOrderKeys] = useState({
    'VEYN-SELECTS': null,
    'VEYN-OBJECTS': null,
  });
  const [dragState, setDragState] = useState(null);
  const dragMetaRef = useRef(null);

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

  const splitAndApplyDraft = (rows, mainCategory) => {
    const pinnedRows = rows.filter(({ item }) => getLockedPosition(item) !== null);
    const baseReorderable = rows.filter(({ item }) => getLockedPosition(item) === null);

    const draftKeys = draftOrderKeys[mainCategory];
    if (!Array.isArray(draftKeys) || draftKeys.length === 0) {
      return { pinnedRows, reorderableRows: baseReorderable };
    }

    const rowByKey = new Map(baseReorderable.map((r) => [r.rowKey, r]));
    const ordered = [];
    const seen = new Set();

    draftKeys.forEach((key) => {
      const match = rowByKey.get(key);
      if (match && !seen.has(key)) {
        ordered.push(match);
        seen.add(key);
      }
    });
    baseReorderable.forEach((r) => {
      if (!seen.has(r.rowKey)) {
        ordered.push(r);
      }
    });

    return { pinnedRows, reorderableRows: ordered };
  };

  const getPendingUpdatesForSection = (rows, mainCategory) => {
    const { reorderableRows } = splitAndApplyDraft(rows, mainCategory);
    const updates = {};
    const draftKeys = draftOrderKeys[mainCategory];
    const hasDraft = Array.isArray(draftKeys) && draftKeys.length > 0;
    let hasChanges = false;

    reorderableRows.forEach(({ item, rawIdx }, idx) => {
      const targetPos = 3 + idx;
      const savedVal =
        item.sortOrder !== undefined && item.sortOrder !== null && item.sortOrder !== ''
          ? Number(item.sortOrder)
          : null;
      if (savedVal !== targetPos) {
        updates[rawIdx] = targetPos;
        if (hasDraft) {
          hasChanges = true;
        }
      }
    });

    return { updates, hasChanges, reorderableRows };
  };

  const handleSaveSectionOrder = async (rows, mainCategory) => {
    if (!onSaveSortOrders) return;
    if (savingSection === mainCategory || (isSaving && !savingSection)) return;
    const { updates, hasChanges } = getPendingUpdatesForSection(rows, mainCategory);
    if (!hasChanges || Object.keys(updates).length === 0) return;

    const ok = await onSaveSortOrders(mainCategory, updates);
    if (ok !== false) {
      setDraftOrderKeys((prev) => ({
        ...prev,
        [mainCategory]: null,
      }));
    }
    return ok;
  };

  const handleDiscardSectionOrder = (mainCategory) => {
    setDraftOrderKeys((prev) => ({
      ...prev,
      [mainCategory]: null,
    }));
  };

  const handleDragStartRow = (e, mainCategory, rowKey) => {
    if (savingSection === mainCategory || (isSaving && !savingSection) || (e.target && e.target.closest && e.target.closest('button, a'))) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData('text/plain', `${mainCategory}::${rowKey}`);
    } catch (_) {}
    dragMetaRef.current = { mainCategory, dragRowKey: rowKey };
    setDragState({ mainCategory, dragRowKey: rowKey, overRowKey: null });
  };

  const handleDragOverReorderableRow = (e, mainCategory, rowKey) => {
    const activeMeta = dragState || dragMetaRef.current;
    if (!activeMeta || activeMeta.mainCategory !== mainCategory) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (!dragState || dragState.overRowKey !== rowKey) {
      setDragState({ mainCategory, dragRowKey: activeMeta.dragRowKey, overRowKey: rowKey });
    }
  };

  const handleDropOnReorderableRow = (e, mainCategory, targetRowKey, reorderableRows) => {
    e.preventDefault();
    const activeMeta = dragState || dragMetaRef.current;
    const activeDragKey = activeMeta?.mainCategory === mainCategory ? activeMeta.dragRowKey : null;
    dragMetaRef.current = null;
    setDragState(null);
    if (!activeDragKey || activeDragKey === targetRowKey) return;

    const currentKeys = reorderableRows.map((r) => r.rowKey);
    const fromIdx = currentKeys.indexOf(activeDragKey);
    const toIdx = currentKeys.indexOf(targetRowKey);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;

    const nextKeys = [...currentKeys];
    const [moved] = nextKeys.splice(fromIdx, 1);
    nextKeys.splice(toIdx, 0, moved);

    setDraftOrderKeys((prev) => ({
      ...prev,
      [mainCategory]: nextKeys,
    }));
  };

  const renderSection = ({ title, subtitle, mainCategory, badgeVariant, rows, addButtonLabel }) => {
    const isSectionSaving = savingSection === mainCategory || (isSaving && !savingSection);
    const { pinnedRows, reorderableRows } = splitAndApplyDraft(rows, mainCategory);
    const { hasChanges } = getPendingUpdatesForSection(rows, mainCategory);
    const displayRows = [
      ...pinnedRows.map((entry) => ({
        ...entry,
        lockedPos: getLockedPosition(entry.item),
        displayPosition: getLockedPosition(entry.item),
        reorderIndex: -1,
      })),
      ...reorderableRows.map((entry, idx) => ({
        ...entry,
        lockedPos: null,
        displayPosition: 3 + idx,
        reorderIndex: idx,
      })),
    ];

    const dragIndexInSection =
      dragState?.mainCategory === mainCategory
        ? reorderableRows.findIndex((r) => r.rowKey === dragState.dragRowKey)
        : -1;

    return (
      <section className="admin-card admin-subcategories__section" aria-label={title}>
        <div className="admin-subcategories__section-header">
          <div className="admin-subcategories__section-meta">
            <div className="admin-subcategories__section-title-row">
              <span className={`admin-badge admin-badge--${badgeVariant}`}>{mainCategory}</span>
              <h2 className="admin-subcategories__section-title">{title}</h2>
              <span className="admin-subcategories__count-pill">{displayRows.length} tabs</span>
              {hasChanges && (
                <span className="admin-subcategories__unsaved-pill">Unsaved Order</span>
              )}
            </div>
            <p className="admin-subcategories__section-subtitle">
              {subtitle} Drag categories below HOME &amp; ALL DROPS to reorder, then click Save Order.
            </p>
          </div>

          <div className="admin-subcategories__section-actions">
            {hasChanges && (
              <button
                type="button"
                className="admin-btn admin-btn--outline"
                onClick={() => handleDiscardSectionOrder(mainCategory)}
                disabled={isSectionSaving}
                title={`Restore last saved ${mainCategory} order`}
              >
                Reset
              </button>
            )}
            {onSaveSortOrders && (
              <button
                type="button"
                className={`admin-btn ${
                  hasChanges ? 'admin-btn--black' : 'admin-btn--outline'
                } admin-subcategories__save-order-btn`}
                onClick={() => handleSaveSectionOrder(rows, mainCategory)}
                disabled={isSectionSaving || !hasChanges}
                title={
                  hasChanges
                    ? `Save new ${mainCategory} display order`
                    : `Drag ${mainCategory} categories to change order before saving`
                }
              >
                {isSectionSaving
                  ? `Saving ${mainCategory}...`
                  : hasChanges
                  ? `✓ Save ${mainCategory} Order`
                  : `Save ${mainCategory} Order`}
              </button>
            )}
            <button
              type="button"
              className="admin-btn admin-btn--black"
              onClick={() => onAddItem && onAddItem(mainCategory)}
              disabled={isSectionSaving}
            >
              {addButtonLabel}
            </button>
          </div>
        </div>

        <div className="admin-table-responsive">
          <table className="admin-table">
            <thead>
              <tr>
                <th style={{ width: '132px' }}>ORDER</th>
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
              ) : displayRows.length > 0 ? (
                displayRows.map(({ item: sub, rawIdx, rowKey, lockedPos, displayPosition, reorderIndex }) => {
                  const isLocked = lockedPos !== null;
                  const isBeingDragged =
                    !isLocked &&
                    dragState?.mainCategory === mainCategory &&
                    dragState.dragRowKey === rowKey;
                  const isDropTarget =
                    !isLocked &&
                    dragState?.mainCategory === mainCategory &&
                    dragState.overRowKey === rowKey &&
                    dragState.dragRowKey !== rowKey;
                  const dropDirectionClass = isDropTarget
                    ? dragIndexInSection > reorderIndex
                      ? 'admin-subcategories__row--drop-above'
                      : 'admin-subcategories__row--drop-below'
                    : '';

                  return (
                    <tr
                      key={rowKey}
                      data-row-label={sub.label}
                      data-position={displayPosition}
                      data-locked={isLocked ? 'true' : 'false'}
                      draggable={!isLocked && !isSectionSaving}
                      onDragStart={!isLocked ? (e) => handleDragStartRow(e, mainCategory, rowKey) : undefined}
                      onDragOver={!isLocked ? (e) => handleDragOverReorderableRow(e, mainCategory, rowKey) : undefined}
                      onDrop={
                        !isLocked
                          ? (e) => handleDropOnReorderableRow(e, mainCategory, rowKey, reorderableRows)
                          : undefined
                      }
                      onDragEnd={() => {
                        dragMetaRef.current = null;
                        setDragState(null);
                      }}
                      className={`admin-subcategories__row ${
                        isLocked ? 'admin-subcategories__row--locked' : 'admin-subcategories__row--draggable'
                      } ${isBeingDragged ? 'admin-subcategories__row--dragging' : ''} ${dropDirectionClass}`}
                    >
                      <td>
                        {isLocked ? (
                          <span
                            className="admin-subcategories__locked-order"
                            title={`Position ${lockedPos} is permanently locked (${sub.label})`}
                          >
                            <svg
                              width="12"
                              height="12"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                            </svg>
                            <span>{displayPosition}</span>
                            <span className="admin-subcategories__lock-tag">FIXED</span>
                          </span>
                        ) : (
                          <div className="admin-subcategories__order-cell">
                            <span
                              className="admin-subcategories__drag-handle"
                              title={`Drag ${sub.label} to reorder`}
                              aria-label={`Drag handle for ${sub.label}`}
                            >
                              <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                                <circle cx="5.5" cy="3.5" r="1.3" />
                                <circle cx="10.5" cy="3.5" r="1.3" />
                                <circle cx="5.5" cy="8" r="1.3" />
                                <circle cx="10.5" cy="8" r="1.3" />
                                <circle cx="5.5" cy="12.5" r="1.3" />
                                <circle cx="10.5" cy="12.5" r="1.3" />
                              </svg>
                            </span>
                            <span
                              className="admin-subcategories__position-badge"
                              aria-label={`Position ${displayPosition} for ${sub.label}`}
                            >
                              {displayPosition}
                            </span>
                          </div>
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
                setDraftOrderKeys({ 'VEYN-SELECTS': null, 'VEYN-OBJECTS': null });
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
