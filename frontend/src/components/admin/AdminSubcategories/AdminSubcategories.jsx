'use client';

import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { FiTrash2 } from 'react-icons/fi';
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
  const [activeSection, setActiveSection] = useState('VEYN-SELECTS');
  // Independent per-mainCategory draft sequence of reorderable rowKeys after drag-and-drop
  const [draftOrderKeys, setDraftOrderKeys] = useState({
    'VEYN-SELECTS': null,
    'VEYN-OBJECTS': null,
  });
  const [dragState, setDragState] = useState(null);
  const dragSessionRef = useRef(null);
  const rowElementsRef = useRef({
    'VEYN-SELECTS': new Map(),
    'VEYN-OBJECTS': new Map(),
  });
  const latestReorderableKeysRef = useRef({
    'VEYN-SELECTS': [],
    'VEYN-OBJECTS': [],
  });
  const floatingPreviewRef = useRef(null);
  const lastTouchTimestampRef = useRef(0);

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

  const registerRowElement = useCallback((mainCategory, rowKey, element) => {
    const sectionMap = rowElementsRef.current[mainCategory];
    if (!sectionMap) return;
    if (element) {
      sectionMap.set(rowKey, element);
    } else {
      sectionMap.delete(rowKey);
    }
  }, []);

  const updateFloatingPreviewPosition = useCallback((clientX, clientY, isTouch) => {
    const previewEl = floatingPreviewRef.current;
    if (!previewEl) return;
    const width = previewEl.offsetWidth || 180;
    const maxX = Math.max(12, window.innerWidth - width - 12);
    const x = Math.min(maxX, Math.max(12, clientX - Math.min(width / 2, 72)));
    const yOffset = isTouch ? -48 : 14;
    const y = Math.min(window.innerHeight - 48, Math.max(12, clientY + yOffset));
    previewEl.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  }, []);

  const resolveOverRowKey = useCallback((mainCategory, clientY, dragRowKey) => {
    const keys = latestReorderableKeysRef.current[mainCategory] || [];
    if (keys.length === 0) return null;

    const sectionMap = rowElementsRef.current[mainCategory];
    if (!sectionMap) return dragRowKey;

    const rects = [];
    for (const key of keys) {
      const el = sectionMap.get(key);
      if (el) {
        rects.push({ key, rect: el.getBoundingClientRect() });
      }
    }
    if (rects.length === 0) return dragRowKey;

    if (clientY <= rects[0].rect.top) {
      return rects[0].key;
    }
    const lastEntry = rects[rects.length - 1];
    if (clientY >= lastEntry.rect.bottom) {
      return lastEntry.key;
    }

    for (const { key, rect } of rects) {
      if (clientY >= rect.top && clientY <= rect.bottom) {
        return key;
      }
    }

    let closestKey = dragRowKey;
    let minDistance = Number.POSITIVE_INFINITY;
    for (const { key, rect } of rects) {
      const midY = rect.top + rect.height / 2;
      const distance = Math.abs(clientY - midY);
      if (distance < minDistance) {
        minDistance = distance;
        closestKey = key;
      }
    }
    return closestKey;
  }, []);

  const commitReorder = useCallback((mainCategory, activeDragKey, targetRowKey) => {
    if (!activeDragKey || !targetRowKey || activeDragKey === targetRowKey) return;

    const currentKeys = latestReorderableKeysRef.current[mainCategory] || [];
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
  }, []);

  const clearBodyDragLock = useCallback(() => {
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.remove('admin-subcategories-body-dragging');
    }
  }, []);

  const cancelDragSession = useCallback(() => {
    const session = dragSessionRef.current;
    if (session) {
      if (session.holdTimerId) {
        clearTimeout(session.holdTimerId);
      }
      if (session.cleanup) {
        session.cleanup();
      }
      dragSessionRef.current = null;
    }
    clearBodyDragLock();
    setDragState(null);
  }, [clearBodyDragLock]);

  useEffect(() => {
    return () => {
      cancelDragSession();
    };
  }, [cancelDragSession]);

  const activateDragSession = useCallback(
    (session) => {
      if (!session || session.active || dragSessionRef.current !== session) return;
      session.active = true;
      if (session.holdTimerId) {
        clearTimeout(session.holdTimerId);
        session.holdTimerId = null;
      }
      if (typeof document !== 'undefined' && document.body) {
        document.body.classList.add('admin-subcategories-body-dragging');
      }
      try {
        window.getSelection()?.removeAllRanges?.();
      } catch (_) {}

      const initialOverKey = resolveOverRowKey(
        session.mainCategory,
        session.lastY,
        session.dragRowKey
      );
      session.overRowKey = initialOverKey;

      setDragState({
        mainCategory: session.mainCategory,
        dragRowKey: session.dragRowKey,
        dragLabel: session.dragLabel,
        overRowKey: initialOverKey,
        isTouch: session.mode === 'touch',
      });

      requestAnimationFrame(() => {
        if (dragSessionRef.current === session && session.active) {
          updateFloatingPreviewPosition(
            session.lastX,
            session.lastY,
            session.mode === 'touch'
          );
        }
      });
    },
    [resolveOverRowKey, updateFloatingPreviewPosition]
  );

  const handleRowPointerStart = useCallback(
    (e, mode, mainCategory, rowKey, dragLabel, isSectionSaving) => {
      if (isSectionSaving) return;
      if (
        e.target &&
        e.target.closest &&
        e.target.closest('button, a, input, select, textarea, [role="button"]')
      ) {
        return;
      }

      if (mode === 'mouse') {
        if (e.button !== 0) return;
        if (Date.now() - lastTouchTimestampRef.current < 500) return;
      } else {
        lastTouchTimestampRef.current = Date.now();
        if (!e.touches || e.touches.length !== 1) {
          cancelDragSession();
          return;
        }
      }

      cancelDragSession();

      const point = mode === 'touch' ? e.touches[0] : e;
      const startedOnHandle = Boolean(
        e.target &&
          e.target.closest &&
          e.target.closest('.admin-subcategories__drag-handle, .admin-subcategories__order-cell')
      );

      const session = {
        mode,
        mainCategory,
        dragRowKey: rowKey,
        dragLabel,
        startedOnHandle,
        startX: point.clientX,
        startY: point.clientY,
        lastX: point.clientX,
        lastY: point.clientY,
        active: false,
        overRowKey: null,
        holdTimerId: null,
        cleanup: null,
      };

      const finishSession = (shouldCommit) => {
        if (dragSessionRef.current !== session) return;
        const { active, mainCategory: sec, dragRowKey: dragKey, overRowKey } = session;
        cancelDragSession();
        if (shouldCommit && active && overRowKey && overRowKey !== dragKey) {
          commitReorder(sec, dragKey, overRowKey);
        }
      };

      if (mode === 'touch') {
        const holdDelayMs = startedOnHandle ? 60 : 200;
        const moveThresholdPx = startedOnHandle ? 4 : 8;

        session.holdTimerId = window.setTimeout(() => {
          activateDragSession(session);
        }, holdDelayMs);

        const handleTouchMove = (moveEvent) => {
          if (dragSessionRef.current !== session) return;
          if (!moveEvent.touches || moveEvent.touches.length !== 1) {
            finishSession(false);
            return;
          }
          const moveTouch = moveEvent.touches[0];
          session.lastX = moveTouch.clientX;
          session.lastY = moveTouch.clientY;

          if (!session.active) {
            const dx = Math.abs(moveTouch.clientX - session.startX);
            const dy = Math.abs(moveTouch.clientY - session.startY);
            if (dx > moveThresholdPx || dy > moveThresholdPx) {
              if (startedOnHandle) {
                activateDragSession(session);
              } else {
                // User is scrolling the page/table normally rather than holding to drag
                finishSession(false);
                return;
              }
            } else {
              return;
            }
          }

          if (moveEvent.cancelable) {
            moveEvent.preventDefault();
          }
          try {
            window.getSelection()?.removeAllRanges?.();
          } catch (_) {}

          updateFloatingPreviewPosition(moveTouch.clientX, moveTouch.clientY, true);
          const nextOverKey = resolveOverRowKey(
            session.mainCategory,
            moveTouch.clientY,
            session.dragRowKey
          );
          if (nextOverKey !== session.overRowKey) {
            session.overRowKey = nextOverKey;
            setDragState((prev) =>
              prev ? { ...prev, overRowKey: nextOverKey } : prev
            );
          }
        };

        const handleTouchEnd = (endEvent) => {
          if (dragSessionRef.current !== session) return;
          lastTouchTimestampRef.current = Date.now();
          if (session.active && endEvent.cancelable) {
            endEvent.preventDefault();
          }
          finishSession(true);
        };

        const handleTouchCancel = () => {
          finishSession(false);
        };

        window.addEventListener('touchmove', handleTouchMove, { passive: false });
        window.addEventListener('touchend', handleTouchEnd, { passive: false });
        window.addEventListener('touchcancel', handleTouchCancel, { passive: true });
        session.cleanup = () => {
          window.removeEventListener('touchmove', handleTouchMove, { passive: false });
          window.removeEventListener('touchend', handleTouchEnd, { passive: false });
          window.removeEventListener('touchcancel', handleTouchCancel, { passive: true });
        };
      } else {
        const handleMouseMove = (moveEvent) => {
          if (dragSessionRef.current !== session) return;
          session.lastX = moveEvent.clientX;
          session.lastY = moveEvent.clientY;

          if (!session.active) {
            const dx = Math.abs(moveEvent.clientX - session.startX);
            const dy = Math.abs(moveEvent.clientY - session.startY);
            if (dx < 4 && dy < 4) return;
            activateDragSession(session);
          }

          try {
            window.getSelection()?.removeAllRanges?.();
          } catch (_) {}

          updateFloatingPreviewPosition(moveEvent.clientX, moveEvent.clientY, false);
          const nextOverKey = resolveOverRowKey(
            session.mainCategory,
            moveEvent.clientY,
            session.dragRowKey
          );
          if (nextOverKey !== session.overRowKey) {
            session.overRowKey = nextOverKey;
            setDragState((prev) =>
              prev ? { ...prev, overRowKey: nextOverKey } : prev
            );
          }
        };

        const handleMouseUp = () => {
          finishSession(true);
        };

        const handleKeyDown = (keyEvent) => {
          if (keyEvent.key === 'Escape') {
            finishSession(false);
          }
        };

        const handleWindowBlur = () => {
          finishSession(false);
        };

        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);
        window.addEventListener('keydown', handleKeyDown);
        window.addEventListener('blur', handleWindowBlur);
        session.cleanup = () => {
          window.removeEventListener('mousemove', handleMouseMove);
          window.removeEventListener('mouseup', handleMouseUp);
          window.removeEventListener('keydown', handleKeyDown);
          window.removeEventListener('blur', handleWindowBlur);
        };
      }

      dragSessionRef.current = session;
    },
    [
      activateDragSession,
      cancelDragSession,
      commitReorder,
      resolveOverRowKey,
      updateFloatingPreviewPosition,
    ]
  );

  const renderSection = ({ title, subtitle, mainCategory, badgeVariant, rows, addButtonLabel }) => {
    const isSectionSaving = savingSection === mainCategory || (isSaving && !savingSection);
    const { pinnedRows, reorderableRows } = splitAndApplyDraft(rows, mainCategory);
    latestReorderableKeysRef.current[mainCategory] = reorderableRows.map((r) => r.rowKey);
    const isSectionDragging = dragState?.mainCategory === mainCategory;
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
      <section
        className={`admin-card admin-subcategories__section ${
          isSectionDragging ? 'admin-subcategories__section--dragging' : ''
        }`}
        aria-label={title}
      >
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

          <div
            className={`admin-subcategories__section-actions ${
              hasChanges ? 'admin-subcategories__section-actions--dirty' : ''
            }`}
          >
            {hasChanges && (
              <button
                type="button"
                className="admin-btn admin-btn--outline admin-subcategories__reset-btn"
                onClick={() => handleDiscardSectionOrder(mainCategory)}
                disabled={isSectionSaving}
                title={`Restore last saved ${mainCategory} order`}
              >
                Reset Order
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
                  ? 'Saving...'
                  : hasChanges
                  ? '✓ Save Order'
                  : 'Save Order'}
              </button>
            )}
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
                      ref={
                        !isLocked
                          ? (el) => registerRowElement(mainCategory, rowKey, el)
                          : undefined
                      }
                      data-row-label={sub.label}
                      data-position={displayPosition}
                      data-locked={isLocked ? 'true' : 'false'}
                      onMouseDown={
                        !isLocked
                          ? (e) =>
                              handleRowPointerStart(
                                e,
                                'mouse',
                                mainCategory,
                                rowKey,
                                sub.label,
                                isSectionSaving
                              )
                          : undefined
                      }
                      onTouchStart={
                        !isLocked
                          ? (e) =>
                              handleRowPointerStart(
                                e,
                                'touch',
                                mainCategory,
                                rowKey,
                                sub.label,
                                isSectionSaving
                              )
                          : undefined
                      }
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
                            aria-label={`Delete ${sub.label || 'subcategory'}`}
                            onClick={() => onDeleteItem && onDeleteItem(rawIdx)}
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

  const sectionsConfig = [
    {
      title: 'VEYN-SELECTS NAVIGATION',
      subtitle: 'Independent tabs & display sequence shown on VEYN-SELECTS storefront.',
      mainCategory: 'VEYN-SELECTS',
      badgeVariant: 'selects',
      rows: selectsRows,
      addButtonLabel: '+ ADD SELECTS TAB',
      hasChanges: getPendingUpdatesForSection(selectsRows, 'VEYN-SELECTS').hasChanges,
    },
    {
      title: 'VEYN-OBJECTS NAVIGATION',
      subtitle: 'Independent tabs & display sequence shown on VEYN-OBJECTS storefront.',
      mainCategory: 'VEYN-OBJECTS',
      badgeVariant: 'objects',
      rows: objectsRows,
      addButtonLabel: '+ ADD OBJECTS TAB',
      hasChanges: getPendingUpdatesForSection(objectsRows, 'VEYN-OBJECTS').hasChanges,
    },
  ];

  const activeSectionConfig =
    sectionsConfig.find((s) => s.mainCategory === activeSection) || sectionsConfig[0];

  const handleSectionTabChange = (nextSection) => {
    if (nextSection === activeSection) return;
    cancelDragSession();
    setActiveSection(nextSection);
  };

  return (
    <div className="admin-view admin-subcategories">
      <div className="admin-view__header">
        <div>
          <h1 className="admin-view__title">SUBCATEGORIES NAVIGATION BAR</h1>
          <p className="admin-view__subtitle">
            Manage VEYN-SELECTS and VEYN-OBJECTS subcategories separately with independent manual display ordering.
          </p>
        </div>
        <div className="admin-view__actions">
          <button
            type="button"
            className="admin-btn admin-btn--black admin-subcategories__add-btn"
            onClick={() => onAddItem && onAddItem(activeSectionConfig.mainCategory)}
            disabled={savingSection === activeSectionConfig.mainCategory || (isSaving && !savingSection)}
          >
            {activeSectionConfig.addButtonLabel}
          </button>
          {onRefresh && (
            <button
              type="button"
              className="admin-btn admin-btn--outline admin-subcategories__refresh-btn"
              onClick={() => {
                setDraftOrderKeys({ 'VEYN-SELECTS': null, 'VEYN-OBJECTS': null });
                onRefresh();
              }}
              disabled={loading}
              title="Refresh subcategories from database"
              aria-label="Refresh subcategories"
            >
              <svg
                className={`admin-subcategories__refresh-icon ${
                  loading ? 'admin-subcategories__refresh-icon--spinning' : ''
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

      {/* 2-Section Switcher: VEYN-SELECTS & VEYN-OBJECTS */}
      <div className="admin-filters-bar admin-subcategories__tabs">
        <div className="admin-filter-pills" role="tablist" aria-label="Subcategory section">
          {sectionsConfig.map((sec) => {
            const isSelected = activeSection === sec.mainCategory;
            return (
              <button
                key={sec.mainCategory}
                type="button"
                role="tab"
                aria-selected={isSelected}
                className={`admin-filter-pill ${
                  isSelected ? 'admin-filter-pill--active' : ''
                }`}
                onClick={() => handleSectionTabChange(sec.mainCategory)}
              >
                <span>{sec.mainCategory}</span>
                <span className="admin-subcategories__tab-count">({sec.rows.length})</span>
                {sec.hasChanges && (
                  <span
                    className="admin-subcategories__tab-dot"
                    title="Unsaved order changes"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="admin-subcategories__sections">
        {renderSection(activeSectionConfig)}
      </div>

      {dragState && (
        <div
          ref={floatingPreviewRef}
          className="admin-subcategories__drag-preview"
          aria-hidden="true"
        >
          <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor">
            <circle cx="5.5" cy="3.5" r="1.3" />
            <circle cx="10.5" cy="3.5" r="1.3" />
            <circle cx="5.5" cy="8" r="1.3" />
            <circle cx="10.5" cy="8" r="1.3" />
            <circle cx="5.5" cy="12.5" r="1.3" />
            <circle cx="10.5" cy="12.5" r="1.3" />
          </svg>
          <span>{dragState.dragLabel}</span>
        </div>
      )}
    </div>
  );
}
