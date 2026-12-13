/**
 * Client-side history-entry scroll controller for "You May Also Like" (YMAL) navigation.
 *
 * Ensures that navigating Forward via a YMAL product card and then using browser Back
 * always lands at scrollY = 0 on the parent Product Details Page across Chrome, Edge,
 * Android Chrome, and iOS Safari — including chained YMAL hops, Back/Forward repeats,
 * BFCache restores, and async force-dynamic Next.js RSC transitions — without altering
 * normal Category/Listing Back-button scroll restoration.
 */

const EDGES_STORAGE_KEY = 'vc_ymal_edges_v1';
const LAST_ENTRY_STORAGE_KEY = 'vc_ymal_last_entry_v1';
const PENDING_FORWARD_STORAGE_KEY = 'vc_ymal_pending_forward_v1';
const OBJECTS_SCROLL_STORAGE_KEY = 'vc_objects_scroll_v1';
const PENDING_FORWARD_TTL_MS = 15000;
const COMMIT_FALLBACK_TIMEOUT_MS = 4500;
const OBJECTS_RESTORE_FALLBACK_MS = 3000;
const OBJECTS_POST_COMMIT_SETTLE_MS = 420;
const POST_COMMIT_SETTLE_MS = 520;
const MAX_STORED_EDGES = 32;

let initialized = false;
let idSequence = 0;
let lastActiveEntry = null;
let inMemoryPendingForward = null;
let activePinState = null;
let activeObjectsRestore = null;
let inMemoryObjectsScroll = {};

const isVeynObjectsListingPath = (rawPath) => {
  const p = normalizeRoutePathname(rawPath);
  return p === '/veyn-objects' || p === '/collections/objects' || p === '/collections/objects-drops';
};

const isProductDetailPath = (rawPath) => {
  const p = normalizeRoutePathname(rawPath);
  return p.startsWith('/products/');
};

const getCurrentFullUrlKey = () => {
  if (typeof window === 'undefined') return '';
  return `${normalizeRoutePathname(window.location.pathname)}${window.location.search || ''}`;
};

const readObjectsScrollMap = () => {
  const stored = readSessionJson(OBJECTS_SCROLL_STORAGE_KEY, {});
  const base = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  return { ...base, ...inMemoryObjectsScroll };
};

const saveObjectsScrollPosition = (entryId, fullUrlKey, scrollY) => {
  if (typeof scrollY !== 'number' || !Number.isFinite(scrollY)) return;
  const cleanY = Math.max(0, Math.round(scrollY));
  const map = readObjectsScrollMap();
  const ts = Date.now();
  if (entryId) {
    map[`id:${entryId}`] = { y: cleanY, ts };
    inMemoryObjectsScroll[`id:${entryId}`] = { y: cleanY, ts };
  }
  if (fullUrlKey) {
    map[`url:${fullUrlKey}`] = { y: cleanY, ts };
    inMemoryObjectsScroll[`url:${fullUrlKey}`] = { y: cleanY, ts };
  }
  const keys = Object.keys(map);
  if (keys.length > MAX_STORED_EDGES * 2) {
    keys
      .sort((a, b) => (map[a]?.ts || 0) - (map[b]?.ts || 0))
      .slice(0, keys.length - MAX_STORED_EDGES * 2)
      .forEach((oldKey) => {
        delete map[oldKey];
        delete inMemoryObjectsScroll[oldKey];
      });
  }
  writeSessionJson(OBJECTS_SCROLL_STORAGE_KEY, map);
};

const lookupObjectsSavedScrollY = (targetEntry, fullUrlKey) => {
  if (typeof targetEntry?.objectsScrollY === 'number' && Number.isFinite(targetEntry.objectsScrollY)) {
    return Math.max(0, Math.round(targetEntry.objectsScrollY));
  }
  const map = readObjectsScrollMap();
  if (targetEntry?.id && typeof map[`id:${targetEntry.id}`]?.y === 'number') {
    return Math.max(0, Math.round(map[`id:${targetEntry.id}`].y));
  }
  if (fullUrlKey && typeof map[`url:${fullUrlKey}`]?.y === 'number') {
    return Math.max(0, Math.round(map[`url:${fullUrlKey}`].y));
  }
  return null;
};

export const normalizeRoutePathname = (rawPath) => {
  if (!rawPath || typeof rawPath !== 'string') return '';
  const pathOnly = rawPath.split('?')[0].split('#')[0];
  let decoded = pathOnly;
  try {
    decoded = decodeURIComponent(pathOnly);
  } catch (_) {}
  const trimmed = decoded.replace(/\/+$/, '');
  return trimmed || '/';
};

const createNavId = () => {
  idSequence += 1;
  return `vc_${Date.now().toString(36)}_${idSequence}_${Math.random().toString(36).slice(2, 7)}`;
};

const readSessionJson = (key, fallback) => {
  if (typeof window === 'undefined' || !window.sessionStorage) return fallback;
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
};

const writeSessionJson = (key, value) => {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    if (value === null || value === undefined) {
      window.sessionStorage.removeItem(key);
    } else {
      window.sessionStorage.setItem(key, JSON.stringify(value));
    }
  } catch (_) {}
};

const readStoredEdges = () => {
  const data = readSessionJson(EDGES_STORAGE_KEY, {});
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
};

const persistEdgeEntry = (entry) => {
  if (!entry || !entry.id) return;
  const edges = readStoredEdges();
  edges[entry.id] = {
    id: entry.id,
    path: entry.path,
    fromYmal: Boolean(entry.fromYmal),
    parentId: entry.parentId || null,
    parentPath: entry.parentPath || null,
    ts: Date.now(),
  };

  const keys = Object.keys(edges);
  if (keys.length > MAX_STORED_EDGES) {
    keys
      .sort((a, b) => (edges[a]?.ts || 0) - (edges[b]?.ts || 0))
      .slice(0, keys.length - MAX_STORED_EDGES)
      .forEach((oldKey) => {
        delete edges[oldKey];
      });
  }

  writeSessionJson(EDGES_STORAGE_KEY, edges);
};

const getLastActiveEntry = () => {
  if (lastActiveEntry) return lastActiveEntry;
  const stored = readSessionJson(LAST_ENTRY_STORAGE_KEY, null);
  if (stored && typeof stored === 'object') {
    lastActiveEntry = stored;
    return stored;
  }
  return null;
};

const setLastActiveEntry = (entry) => {
  lastActiveEntry = entry || null;
  writeSessionJson(LAST_ENTRY_STORAGE_KEY, lastActiveEntry);
};

const getPendingForward = () => {
  const candidate = inMemoryPendingForward || readSessionJson(PENDING_FORWARD_STORAGE_KEY, null);
  if (!candidate || typeof candidate !== 'object') return null;
  if (Date.now() - (candidate.ts || 0) > PENDING_FORWARD_TTL_MS) {
    clearPendingForward();
    return null;
  }
  return candidate;
};

const setPendingForward = (pending) => {
  inMemoryPendingForward = pending;
  writeSessionJson(PENDING_FORWARD_STORAGE_KEY, pending);
};

const clearPendingForward = () => {
  inMemoryPendingForward = null;
  writeSessionJson(PENDING_FORWARD_STORAGE_KEY, null);
};

const setScrollRestorationMode = (mode) => {
  if (typeof window === 'undefined' || !('scrollRestoration' in window.history)) return;
  if (window.history.scrollRestoration === mode) return;
  try {
    window.history.scrollRestoration = mode;
  } catch (_) {}
};

const readHistoryEntryMeta = () => {
  if (typeof window === 'undefined') return null;
  const state = window.history.state;
  const rawNav = state && typeof state === 'object' ? state.__vcNav : null;
  if (rawNav && typeof rawNav === 'object' && rawNav.id) {
    const currentPath = normalizeRoutePathname(window.location.pathname);
    if (!rawNav.path || rawNav.path === currentPath) {
      return rawNav;
    }
  }
  return null;
};

const resolveCurrentHistoryEntryMeta = () => {
  const fromState = readHistoryEntryMeta();
  if (fromState) {
    const stored = fromState.id ? readStoredEdges()[fromState.id] : null;
    if (stored && stored.fromYmal && !fromState.fromYmal) {
      return { ...fromState, ...stored };
    }
    return fromState;
  }
  return null;
};

const writeCurrentHistoryEntryMeta = (metaPatch, { forceNewId = false } = {}) => {
  if (typeof window === 'undefined' || !window.history?.replaceState) return null;
  const currentPath = normalizeRoutePathname(window.location.pathname);
  const currentState =
    window.history.state && typeof window.history.state === 'object' ? window.history.state : {};
  const existingNav =
    !forceNewId &&
    currentState.__vcNav &&
    typeof currentState.__vcNav === 'object' &&
    (!currentState.__vcNav.path || currentState.__vcNav.path === currentPath)
      ? currentState.__vcNav
      : null;

  const nextNav = {
    id: existingNav?.id || createNavId(),
    path: currentPath,
    fromYmal: Boolean(existingNav?.fromYmal),
    parentId: existingNav?.parentId || null,
    parentPath: existingNav?.parentPath || null,
    ...metaPatch,
  };

  try {
    window.history.replaceState(
      {
        ...currentState,
        __vcNav: nextNav,
      },
      ''
    );
  } catch (_) {}

  persistEdgeEntry(nextNav);
  return nextNav;
};

const forceInstantScrollTo = (targetY) => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const cleanY = Math.max(0, Math.round(Number(targetY) || 0));
  const htmlEl = document.documentElement;
  const prevScrollBehavior = htmlEl ? htmlEl.style.scrollBehavior : '';
  if (htmlEl) htmlEl.style.scrollBehavior = 'auto';
  try {
    window.scrollTo({ top: cleanY, left: 0, behavior: 'instant' });
  } catch (_) {
    window.scrollTo(0, cleanY);
  }
  if (htmlEl && Math.abs(htmlEl.scrollTop - cleanY) > 1) {
    htmlEl.scrollTop = cleanY;
  }
  if (htmlEl) {
    if (activePinState || activeObjectsRestore) {
      htmlEl.style.scrollBehavior = 'auto';
    } else {
      htmlEl.style.scrollBehavior = prevScrollBehavior;
    }
  }
};

export const forceInstantScrollTop = () => {
  forceInstantScrollTo(0);
};

const clearObjectsBackRestore = ({ restoreAuto = true } = {}) => {
  const restore = activeObjectsRestore;
  if (!restore) return;
  activeObjectsRestore = null;

  if (restore.fallbackTimer) window.clearTimeout(restore.fallbackTimer);
  if (restore.settleTimer) window.clearTimeout(restore.settleTimer);
  if (restore.raf1) window.cancelAnimationFrame(restore.raf1);
  if (restore.raf2) window.cancelAnimationFrame(restore.raf2);
  restore.extraTimers.forEach((id) => window.clearTimeout(id));
  if (restore.resizeObserver) {
    try { restore.resizeObserver.disconnect(); } catch (_) {}
  }

  if (typeof window !== 'undefined') {
    window.removeEventListener('scroll', restore.onScroll);
    window.removeEventListener('wheel', restore.onUserIntent);
    window.removeEventListener('touchstart', restore.onTouchStart);
    window.removeEventListener('touchmove', restore.onTouchMove);
    window.removeEventListener('keydown', restore.onKeyDown);
  }

  if (typeof document !== 'undefined' && document.documentElement && !activePinState) {
    const htmlEl = document.documentElement;
    htmlEl.style.scrollBehavior = restore.prevScrollBehavior;
    htmlEl.style.overflowAnchor = restore.prevOverflowAnchor;
  }

  if (restoreAuto && !activePinState) {
    setScrollRestorationMode('auto');
  }
};

const snapObjectsRestoreIfPossible = (restore) => {
  if (!restore || activeObjectsRestore !== restore || restore.userScrolled) return false;
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (normalizeRoutePathname(window.location.pathname) !== restore.targetPath) return false;

  const htmlEl = document.documentElement;
  const maxReachableY = htmlEl
    ? Math.max(0, htmlEl.scrollHeight - window.innerHeight)
    : 0;
  if (restore.targetY > 0 && maxReachableY < restore.targetY - 2) {
    return false;
  }

  if (Math.abs(window.scrollY - restore.targetY) > 1) {
    forceInstantScrollTo(restore.targetY);
  }
  return true;
};

const commitObjectsBackRestore = (restore) => {
  if (!restore || activeObjectsRestore !== restore || restore.committed) return;
  restore.committed = true;

  if (restore.fallbackTimer) {
    window.clearTimeout(restore.fallbackTimer);
    restore.fallbackTimer = null;
  }

  window.addEventListener('scroll', restore.onScroll, { passive: true });
  window.addEventListener('wheel', restore.onUserIntent, { passive: true });
  window.addEventListener('touchstart', restore.onTouchStart, { passive: true });
  window.addEventListener('touchmove', restore.onTouchMove, { passive: true });
  window.addEventListener('keydown', restore.onKeyDown, { passive: true });

  snapObjectsRestoreIfPossible(restore);

  if (typeof ResizeObserver !== 'undefined' && document.body) {
    restore.resizeObserver = new ResizeObserver(() => {
      if (activeObjectsRestore !== restore || restore.userScrolled) return;
      snapObjectsRestoreIfPossible(restore);
    });
    restore.resizeObserver.observe(document.body);
  }

  restore.raf1 = window.requestAnimationFrame(() => {
    if (activeObjectsRestore !== restore || restore.userScrolled) return;
    snapObjectsRestoreIfPossible(restore);
    restore.raf2 = window.requestAnimationFrame(() => {
      if (activeObjectsRestore !== restore || restore.userScrolled) return;
      snapObjectsRestoreIfPossible(restore);
    });
  });

  [40, 120, 260].forEach((ms) => {
    restore.extraTimers.push(
      window.setTimeout(() => {
        if (activeObjectsRestore !== restore || restore.userScrolled) return;
        snapObjectsRestoreIfPossible(restore);
      }, ms)
    );
  });

  restore.settleTimer = window.setTimeout(() => {
    if (activeObjectsRestore !== restore) return;
    snapObjectsRestoreIfPossible(restore);
    clearObjectsBackRestore({ restoreAuto: true });
  }, OBJECTS_POST_COMMIT_SETTLE_MS);
};

const startObjectsBackRestore = (targetPath, targetY) => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const normalizedTarget = normalizeRoutePathname(targetPath);
  if (!normalizedTarget || !isVeynObjectsListingPath(normalizedTarget)) return;

  clearActivePinState({ applyAutoRestorationIfPending: false });
  clearObjectsBackRestore({ restoreAuto: false });

  setScrollRestorationMode('manual');

  const htmlEl = document.documentElement;
  const prevScrollBehavior = htmlEl ? htmlEl.style.scrollBehavior : '';
  const prevOverflowAnchor = htmlEl ? htmlEl.style.overflowAnchor : '';
  if (htmlEl) {
    htmlEl.style.scrollBehavior = 'auto';
    htmlEl.style.overflowAnchor = 'none';
  }

  let touchStartY = null;
  const cleanTargetY = Math.max(0, Math.round(Number(targetY) || 0));

  const restore = {
    targetPath: normalizedTarget,
    targetY: cleanTargetY,
    committed: false,
    userScrolled: false,
    prevScrollBehavior,
    prevOverflowAnchor,
    fallbackTimer: null,
    settleTimer: null,
    raf1: 0,
    raf2: 0,
    extraTimers: [],
    resizeObserver: null,
    onScroll: () => {
      if (activeObjectsRestore !== restore || restore.userScrolled) return;
      snapObjectsRestoreIfPossible(restore);
    },
    onUserIntent: (e) => {
      if (activeObjectsRestore !== restore || !restore.committed) return;
      if (Math.abs(e.deltaY || 0) > 2) {
        restore.userScrolled = true;
        clearObjectsBackRestore({ restoreAuto: true });
      }
    },
    onTouchStart: (e) => {
      if (e.touches && e.touches.length === 1) {
        touchStartY = e.touches[0].clientY;
      }
    },
    onTouchMove: (e) => {
      if (activeObjectsRestore !== restore || !restore.committed || touchStartY === null) return;
      const currentY = e.touches?.[0]?.clientY;
      if (typeof currentY === 'number' && Math.abs(currentY - touchStartY) > 12) {
        restore.userScrolled = true;
        clearObjectsBackRestore({ restoreAuto: true });
      }
    },
    onKeyDown: (e) => {
      if (activeObjectsRestore !== restore || !restore.committed) return;
      if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', ' ', 'End', 'Home'].includes(e.key)) {
        restore.userScrolled = true;
        clearObjectsBackRestore({ restoreAuto: true });
      }
    },
  };

  activeObjectsRestore = restore;

  // If listing is already mounted synchronously on popstate, commit immediately
  if (normalizeRoutePathname(window.location.pathname) === normalizedTarget) {
    const htmlReady = htmlEl && htmlEl.scrollHeight - window.innerHeight >= cleanTargetY - 2;
    if (htmlReady) {
      forceInstantScrollTo(cleanTargetY);
    }
  }

  restore.fallbackTimer = window.setTimeout(() => {
    if (activeObjectsRestore === restore) {
      if (!restore.committed) {
        commitObjectsBackRestore(restore);
      } else {
        clearObjectsBackRestore({ restoreAuto: true });
      }
    }
  }, OBJECTS_RESTORE_FALLBACK_MS);
};

export const applyObjectsBackRestoreOnLayout = (rawPathname) => {
  if (typeof window === 'undefined' || !activeObjectsRestore) return;
  const currentPath = normalizeRoutePathname(rawPathname || window.location.pathname);
  if (currentPath && activeObjectsRestore.targetPath === currentPath) {
    commitObjectsBackRestore(activeObjectsRestore);
  }
};

const clearActivePinState = ({ applyAutoRestorationIfPending = false } = {}) => {
  const pin = activePinState;
  if (!pin) return;
  activePinState = null;

  if (pin.fallbackTimer) window.clearTimeout(pin.fallbackTimer);
  if (pin.raf1) window.cancelAnimationFrame(pin.raf1);
  if (pin.raf2) window.cancelAnimationFrame(pin.raf2);
  pin.settleTimers.forEach((timerId) => window.clearTimeout(timerId));

  if (typeof window !== 'undefined') {
    window.removeEventListener('scroll', pin.onScroll);
    window.removeEventListener('wheel', pin.onWheel);
    window.removeEventListener('touchstart', pin.onTouchStart);
    window.removeEventListener('touchmove', pin.onTouchMove);
    window.removeEventListener('keydown', pin.onKeyDown);
  }

  if (typeof document !== 'undefined' && document.documentElement) {
    const htmlEl = document.documentElement;
    htmlEl.style.scrollBehavior = pin.prevScrollBehavior;
    htmlEl.style.overflowAnchor = pin.prevOverflowAnchor;
  }

  if (applyAutoRestorationIfPending && pin.restoreAutoAfterSettle) {
    setScrollRestorationMode('auto');
  }
};

const attachPostCommitStabilizers = (pin) => {
  if (typeof window === 'undefined' || !pin || activePinState !== pin) return;
  if (pin.committed) return;

  pin.committed = true;
  if (pin.fallbackTimer) {
    window.clearTimeout(pin.fallbackTimer);
    pin.fallbackTimer = null;
  }

  forceInstantScrollTop();

  // Attach explicit downward/manual scroll intent detection (never cancel on plain touchstart!)
  window.addEventListener('wheel', pin.onWheel, { passive: true });
  window.addEventListener('touchstart', pin.onTouchStart, { passive: true });
  window.addEventListener('touchmove', pin.onTouchMove, { passive: true });
  window.addEventListener('keydown', pin.onKeyDown, { passive: true });

  pin.raf1 = window.requestAnimationFrame(() => {
    if (activePinState !== pin || pin.userScrolled) return;
    if (window.scrollY > 0) forceInstantScrollTop();
    pin.raf2 = window.requestAnimationFrame(() => {
      if (activePinState !== pin || pin.userScrolled) return;
      if (window.scrollY > 0) forceInstantScrollTop();
    });
  });

  [60, 180, 360].forEach((delay) => {
    const t = window.setTimeout(() => {
      if (activePinState !== pin || pin.userScrolled) return;
      if (window.scrollY > 0) forceInstantScrollTop();
    }, delay);
    pin.settleTimers.push(t);
  });

  const finalTimer = window.setTimeout(() => {
    if (activePinState !== pin) return;
    if (!pin.userScrolled && window.scrollY > 0) {
      forceInstantScrollTop();
    }
    clearActivePinState({ applyAutoRestorationIfPending: true });
  }, POST_COMMIT_SETTLE_MS);
  pin.settleTimers.push(finalTimer);
};

const startPinToTop = (targetPath, { restoreAutoAfterSettle = true } = {}) => {
  if (typeof window === 'undefined') return;
  const normalizedTarget = normalizeRoutePathname(targetPath);
  if (!normalizedTarget) return;

  clearActivePinState({ applyAutoRestorationIfPending: false });
  setScrollRestorationMode('manual');

  const htmlEl = typeof document !== 'undefined' ? document.documentElement : null;
  const prevScrollBehavior = htmlEl ? htmlEl.style.scrollBehavior : '';
  const prevOverflowAnchor = htmlEl ? htmlEl.style.overflowAnchor : '';
  if (htmlEl) {
    htmlEl.style.scrollBehavior = 'auto';
    htmlEl.style.overflowAnchor = 'none';
  }

  let touchStartY = null;

  const pin = {
    targetPath: normalizedTarget,
    committed: false,
    userScrolled: false,
    restoreAutoAfterSettle,
    prevScrollBehavior,
    prevOverflowAnchor,
    fallbackTimer: null,
    raf1: 0,
    raf2: 0,
    settleTimers: [],
    onScroll: () => {
      if (activePinState !== pin || pin.userScrolled) return;
      if (normalizeRoutePathname(window.location.pathname) !== pin.targetPath) return;
      if (window.scrollY > 0) {
        forceInstantScrollTop();
      }
    },
    onWheel: (e) => {
      if (activePinState !== pin || !pin.committed) return;
      if (Math.abs(e.deltaY || 0) > 2) {
        pin.userScrolled = true;
        clearActivePinState({ applyAutoRestorationIfPending: true });
      }
    },
    onTouchStart: (e) => {
      if (e.touches && e.touches.length === 1) {
        touchStartY = e.touches[0].clientY;
      }
    },
    onTouchMove: (e) => {
      if (activePinState !== pin || !pin.committed || touchStartY === null) return;
      const currentY = e.touches?.[0]?.clientY;
      if (typeof currentY === 'number' && Math.abs(currentY - touchStartY) > 12) {
        pin.userScrolled = true;
        clearActivePinState({ applyAutoRestorationIfPending: true });
      }
    },
    onKeyDown: (e) => {
      if (activePinState !== pin || !pin.committed) return;
      if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', ' ', 'End', 'Home'].includes(e.key)) {
        pin.userScrolled = true;
        clearActivePinState({ applyAutoRestorationIfPending: true });
      }
    },
  };

  activePinState = pin;
  window.addEventListener('scroll', pin.onScroll, { passive: true });
  forceInstantScrollTop();

  // Safety timeout in case dynamic RSC navigation aborts or stalls
  pin.fallbackTimer = window.setTimeout(() => {
    if (activePinState === pin && !pin.committed) {
      attachPostCommitStabilizers(pin);
    }
  }, COMMIT_FALLBACK_TIMEOUT_MS);
};

/**
 * Called synchronously in onClick when user selects a product card in "You May Also Like".
 */
export const prepareYmalForwardNavigation = (targetHandle) => {
  if (typeof window === 'undefined' || !targetHandle) return;
  const fromPath = normalizeRoutePathname(window.location.pathname);
  const toPath = normalizeRoutePathname(`/products/${targetHandle}`);
  if (!fromPath || !toPath || fromPath === toPath) return;

  clearActivePinState({ applyAutoRestorationIfPending: false });

  // Proactively switch to manual BEFORE Next.js executes pushState so the browser does not
  // associate YMAL scroll offset restoration with a subsequent Back navigation.
  setScrollRestorationMode('manual');

  const currentMeta = writeCurrentHistoryEntryMeta({});
  const entryId = currentMeta?.id || createNavId();

  setLastActiveEntry({
    id: entryId,
    path: fromPath,
    fromYmal: Boolean(currentMeta?.fromYmal),
    parentId: currentMeta?.parentId || null,
    parentPath: currentMeta?.parentPath || null,
  });

  setPendingForward({
    parentId: entryId,
    parentPath: fromPath,
    targetPath: toPath,
    ts: Date.now(),
  });
};

/**
 * Called by ProductDetail in useLayoutEffect once the destination product has actually
 * committed to the DOM (after any force-dynamic RSC wait).
 */
export const notifyProductDetailCommitted = (productHandle) => {
  if (typeof window === 'undefined' || !productHandle) return;
  if (!activePinState) return;

  const productPath = normalizeRoutePathname(`/products/${productHandle}`);
  const currentPath = normalizeRoutePathname(window.location.pathname);
  if (productPath === activePinState.targetPath && currentPath === activePinState.targetPath) {
    attachPostCommitStabilizers(activePinState);
  }
};

/**
 * Synchronizes route changes committed by Next.js AppRouter with the YMAL entry ledger.
 */
export const syncRouteChangeWithYmalLedger = (rawPathname) => {
  if (typeof window === 'undefined') return;
  const currentPath = normalizeRoutePathname(rawPathname || window.location.pathname);
  if (!currentPath) return;

  const pendingForward = getPendingForward();
  const existingMeta = resolveCurrentHistoryEntryMeta();

  // 1. Arrived on the target product of a YMAL card click
  if (
    pendingForward &&
    pendingForward.targetPath === currentPath &&
    (!existingMeta || existingMeta.id !== pendingForward.parentId)
  ) {
    const childMeta = writeCurrentHistoryEntryMeta(
      {
        path: currentPath,
        fromYmal: true,
        parentId: pendingForward.parentId,
        parentPath: pendingForward.parentPath,
      },
      { forceNewId: true }
    );
    clearPendingForward();
    setLastActiveEntry(childMeta);
    setScrollRestorationMode('manual');
    if (window.scrollY > 0) {
      forceInstantScrollTop();
    }
    return;
  }

  // Clear stale pending forward if user clicked elsewhere
  if (pendingForward && pendingForward.targetPath !== currentPath && pendingForward.parentPath !== currentPath) {
    clearPendingForward();
  }

  // 2. Arrived or restored onto a YMAL-descendant history entry
  if (existingMeta?.fromYmal) {
    persistEdgeEntry(existingMeta);
    setLastActiveEntry(existingMeta);
    setScrollRestorationMode('manual');
    return;
  }

  // 3. Normal entry (Category, Home, initial Product from Category, or returned root Product A)
  const settledMeta = existingMeta || writeCurrentHistoryEntryMeta({ fromYmal: false, parentId: null, parentPath: null });
  setLastActiveEntry(settledMeta);

  if (activeObjectsRestore) {
    if (activeObjectsRestore.targetPath === currentPath) {
      commitObjectsBackRestore(activeObjectsRestore);
    } else {
      clearObjectsBackRestore({ restoreAuto: true });
    }
  }

  // Only revert to 'auto' if we are NOT actively pinning or restoring an Objects listing Back
  if ((!activePinState || activePinState.targetPath !== currentPath) && (!activeObjectsRestore || activeObjectsRestore.targetPath !== currentPath)) {
    setScrollRestorationMode('auto');
  }
};

const isReturningFromYmalChild = (previousEntry, targetEntry, destinationPath, pendingForward) => {
  if (previousEntry?.fromYmal) {
    if (previousEntry.parentId && targetEntry?.id) {
      return previousEntry.parentId === targetEntry.id;
    }
    if (previousEntry.parentPath && previousEntry.parentPath === destinationPath) {
      return true;
    }
  }

  // Fast Back before child ProductDetail finished useEffect
  if (pendingForward && pendingForward.parentPath === destinationPath) {
    if (!targetEntry?.id || targetEntry.id === pendingForward.parentId) {
      return true;
    }
  }

  return false;
};

const handleWindowPopState = () => {
  if (typeof window === 'undefined') return;
  const previousEntry = getLastActiveEntry();
  const destinationPath = normalizeRoutePathname(window.location.pathname);
  const targetEntry = resolveCurrentHistoryEntryMeta();
  const pendingForward = getPendingForward();

  // Case A: Browser Back from a YMAL child product -> Parent product
  if (isReturningFromYmalChild(previousEntry, targetEntry, destinationPath, pendingForward)) {
    clearPendingForward();
    const nextEntry =
      targetEntry || {
        id: previousEntry?.parentId || createNavId(),
        path: destinationPath,
        fromYmal: false,
        parentId: null,
        parentPath: null,
      };
    setLastActiveEntry(nextEntry);
    startPinToTop(destinationPath, {
      restoreAutoAfterSettle: !nextEntry.fromYmal,
    });
    return;
  }

  clearPendingForward();

  // Case B: Browser Forward onto a YMAL child product (or navigating back to a YMAL child from cart/etc.)
  if (targetEntry?.fromYmal) {
    setScrollRestorationMode('manual');
    setLastActiveEntry(targetEntry);
    if (previousEntry?.id && targetEntry.parentId === previousEntry.id) {
      startPinToTop(destinationPath, { restoreAutoAfterSettle: false });
    } else {
      clearActivePinState({ applyAutoRestorationIfPending: false });
    }
    return;
  }

  // Case C: Non-YMAL Back/Forward — check targeted VEYN-OBJECTS listing Back from Product Detail
  clearActivePinState({ applyAutoRestorationIfPending: false });
  if (
    isVeynObjectsListingPath(destinationPath) &&
    isProductDetailPath(previousEntry?.path) &&
    !previousEntry?.fromYmal
  ) {
    const savedY = lookupObjectsSavedScrollY(targetEntry, getCurrentFullUrlKey());
    if (savedY !== null) {
      setLastActiveEntry(
        targetEntry || {
          id: null,
          path: destinationPath,
          fromYmal: false,
          parentId: null,
          parentPath: null,
          objectsScrollY: savedY,
        }
      );
      startObjectsBackRestore(destinationPath, savedY);
      return;
    }
  }

  // Default for all other routes (VEYN-SELECTS, Homepage, etc.)
  clearObjectsBackRestore({ restoreAuto: false });
  setScrollRestorationMode('auto');
  if (targetEntry) {
    setLastActiveEntry(targetEntry);
  } else {
    setLastActiveEntry({
      id: null,
      path: destinationPath,
      fromYmal: false,
      parentId: null,
      parentPath: null,
    });
  }
};

const handleWindowPageShow = (event) => {
  if (typeof window === 'undefined' || !event?.persisted) return;
  const currentPath = normalizeRoutePathname(window.location.pathname);
  const previousEntry = getLastActiveEntry();
  const targetEntry = resolveCurrentHistoryEntryMeta();
  const pendingForward = getPendingForward();

  // Ensure BFCache restoration on iOS/Android Safari cannot preserve YMAL scroll on parent Back
  if (
    activePinState?.targetPath === currentPath ||
    isReturningFromYmalChild(previousEntry, targetEntry, currentPath, pendingForward)
  ) {
    clearPendingForward();
    const nextEntry = targetEntry || {
      id: previousEntry?.parentId || createNavId(),
      path: currentPath,
      fromYmal: false,
      parentId: null,
      parentPath: null,
    };
    setLastActiveEntry(nextEntry);
    startPinToTop(currentPath, {
      restoreAutoAfterSettle: !nextEntry.fromYmal,
    });
  } else if (targetEntry?.fromYmal) {
    setScrollRestorationMode('manual');
    setLastActiveEntry(targetEntry);
  }
};

const handleCaptureObjectsListingClick = (e) => {
  if (typeof window === 'undefined' || !e) return;
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (!isVeynObjectsListingPath(window.location.pathname)) return;

  const anchor = e.target && typeof e.target.closest === 'function' ? e.target.closest('a[href]') : null;
  if (!anchor) return;

  const href = anchor.getAttribute('href') || '';
  if (!isProductDetailPath(href)) return;

  const currentY = Math.max(0, Math.round(window.scrollY));
  const fullUrlKey = getCurrentFullUrlKey();
  const updatedMeta = writeCurrentHistoryEntryMeta({ objectsScrollY: currentY });
  saveObjectsScrollPosition(updatedMeta?.id, fullUrlKey, currentY);
};

export const initializeYmalScrollController = () => {
  if (typeof window === 'undefined') return () => {};
  if (initialized) return () => {};
  initialized = true;

  window.addEventListener('popstate', handleWindowPopState);
  window.addEventListener('pageshow', handleWindowPageShow);
  document.addEventListener('click', handleCaptureObjectsListingClick, true);

  return () => {
    initialized = false;
    window.removeEventListener('popstate', handleWindowPopState);
    window.removeEventListener('pageshow', handleWindowPageShow);
    document.removeEventListener('click', handleCaptureObjectsListingClick, true);
    clearActivePinState({ applyAutoRestorationIfPending: false });
    clearObjectsBackRestore({ restoreAuto: false });
  };
};
