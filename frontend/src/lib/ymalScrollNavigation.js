/**
 * Client-side history-entry scroll controller for all storefront & PDP routes.
 *
 * 1. Guarantees that every forward navigation (All Drops -> Product, Category -> Product,
 *    Category -> Category, Search -> Product, Product -> YMAL -> Product) lands cleanly
 *    at scrollY = 0 before browser paint and stays pinned across sticky headers,
 *    Suspense fallbacks, and async RSC commits.
 * 2. Preserves accurate Browser Back / Forward scroll restoration for listing and category
 *    pages (All Drops, VEYN-SELECTS categories, VEYN-OBJECTS, Launch Sale, Home),
 *    while preserving YMAL parent-Back landing cleanly at scrollY = 0.
 */

const EDGES_STORAGE_KEY = 'vc_ymal_edges_v1';
const LAST_ENTRY_STORAGE_KEY = 'vc_ymal_last_entry_v1';
const PENDING_FORWARD_STORAGE_KEY = 'vc_ymal_pending_forward_v1';
const PAGE_SCROLL_STORAGE_KEY = 'vc_page_scroll_v1';
const LISTING_UI_STORAGE_KEY = 'vc_listing_ui_v1';
const LEGACY_OBJECTS_SCROLL_KEY = 'vc_objects_scroll_v1';

const PENDING_FORWARD_TTL_MS = 15000;
const POPSTATE_MARKER_TTL_MS = 5000;
const LISTING_RESTORE_TTL_MS = 2500;
const COMMIT_FALLBACK_TIMEOUT_MS = 3500;
const BACK_RESTORE_FALLBACK_MS = 2500;
const BACK_POST_COMMIT_SETTLE_MS = 450;
const POST_COMMIT_SETTLE_MS = 520;
const MAX_STORED_EDGES = 48;

let initialized = false;
let idSequence = 0;
let lastActiveEntry = null;
let inMemoryPendingForward = null;
let pendingPopStateTransition = null;
let activePinState = null;
let activeBackRestore = null;
let activeListingRestore = null;
let inMemoryPageScroll = {};
let inMemoryListingUi = {};
let scrollPersistTimer = null;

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

export const normalizeFullUrlKey = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const hashless = rawUrl.split('#')[0];
  const qIdx = hashless.indexOf('?');
  const pathPart = normalizeRoutePathname(qIdx >= 0 ? hashless.slice(0, qIdx) : hashless);
  const queryPart = qIdx >= 0 ? hashless.slice(qIdx + 1) : '';
  return queryPart ? `${pathPart}?${queryPart}` : pathPart;
};

const isProductDetailPath = (rawPath) => {
  const p = normalizeRoutePathname(rawPath);
  return p.startsWith('/products/');
};

const getCurrentFullUrlKey = () => {
  if (typeof window === 'undefined') return '';
  const p = normalizeRoutePathname(window.location.pathname);
  const s = window.location.search || '';
  return `${p}${s}`;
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

const readPageScrollMap = () => {
  const stored = readSessionJson(PAGE_SCROLL_STORAGE_KEY, null);
  const legacy = stored ? null : readSessionJson(LEGACY_OBJECTS_SCROLL_KEY, {});
  const base =
    stored && typeof stored === 'object' && !Array.isArray(stored)
      ? stored
      : legacy && typeof legacy === 'object' && !Array.isArray(legacy)
      ? legacy
      : {};
  return { ...base, ...inMemoryPageScroll };
};

const savePageScrollPosition = (entryId, fullUrlKey, scrollY, { persistToStorage = true } = {}) => {
  if (typeof scrollY !== 'number' || !Number.isFinite(scrollY)) return;
  const cleanY = Math.max(0, Math.round(scrollY));
  const ts = Date.now();
  if (entryId) {
    inMemoryPageScroll[`id:${entryId}`] = { y: cleanY, ts };
  }
  if (fullUrlKey) {
    inMemoryPageScroll[`url:${fullUrlKey}`] = { y: cleanY, ts };
  }
  if (!persistToStorage) return;

  const map = readPageScrollMap();
  if (entryId) map[`id:${entryId}`] = { y: cleanY, ts };
  if (fullUrlKey) map[`url:${fullUrlKey}`] = { y: cleanY, ts };

  const keys = Object.keys(map);
  if (keys.length > MAX_STORED_EDGES * 2) {
    keys
      .sort((a, b) => (map[a]?.ts || 0) - (map[b]?.ts || 0))
      .slice(0, keys.length - MAX_STORED_EDGES * 2)
      .forEach((oldKey) => {
        delete map[oldKey];
        delete inMemoryPageScroll[oldKey];
      });
  }
  writeSessionJson(PAGE_SCROLL_STORAGE_KEY, map);
};

const lookupSavedPageScrollY = (targetEntry, fullUrlKey) => {
  const map = readPageScrollMap();
  if (targetEntry?.id && typeof map[`id:${targetEntry.id}`]?.y === 'number') {
    return Math.max(0, Math.round(map[`id:${targetEntry.id}`].y));
  }
  if (typeof targetEntry?.pageScrollY === 'number' && Number.isFinite(targetEntry.pageScrollY)) {
    return Math.max(0, Math.round(targetEntry.pageScrollY));
  }
  if (typeof targetEntry?.objectsScrollY === 'number' && Number.isFinite(targetEntry.objectsScrollY)) {
    return Math.max(0, Math.round(targetEntry.objectsScrollY));
  }
  if (fullUrlKey && typeof map[`url:${fullUrlKey}`]?.y === 'number') {
    return Math.max(0, Math.round(map[`url:${fullUrlKey}`].y));
  }
  return null;
};

const readListingUiMap = () => {
  const stored = readSessionJson(LISTING_UI_STORAGE_KEY, null);
  const base = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  return { ...base, ...inMemoryListingUi };
};

export const saveListingUiState = (fullUrlKey, uiState) => {
  if (typeof window === 'undefined' || !fullUrlKey || !uiState || typeof uiState !== 'object') return;
  const cleanUrl = normalizeFullUrlKey(fullUrlKey);
  if (!cleanUrl) return;
  const entryMeta = resolveCurrentHistoryEntryMeta();
  const entryId = entryMeta?.id || getLastActiveEntry()?.id || null;
  const payload = { ...uiState, ts: Date.now() };
  if (entryId) {
    inMemoryListingUi[`id:${entryId}`] = payload;
  }
  inMemoryListingUi[`url:${cleanUrl}`] = payload;

  const map = readListingUiMap();
  if (entryId) map[`id:${entryId}`] = payload;
  map[`url:${cleanUrl}`] = payload;

  const keys = Object.keys(map);
  if (keys.length > MAX_STORED_EDGES * 2) {
    keys
      .sort((a, b) => (map[a]?.ts || 0) - (map[b]?.ts || 0))
      .slice(0, keys.length - MAX_STORED_EDGES * 2)
      .forEach((oldKey) => {
        delete map[oldKey];
        delete inMemoryListingUi[oldKey];
      });
  }
  writeSessionJson(LISTING_UI_STORAGE_KEY, map);
};

export const getRestoredListingUiState = (fullUrlKey) => {
  if (typeof window === 'undefined') return null;
  const cleanUrl = normalizeFullUrlKey(fullUrlKey || getCurrentFullUrlKey());
  if (!cleanUrl) return null;
  const map = readListingUiMap();
  const activeRestoreEntryId =
    activeListingRestore && activeListingRestore.fullUrl === cleanUrl ? activeListingRestore.entryId : null;
  const currentMetaId = activeRestoreEntryId || resolveCurrentHistoryEntryMeta()?.id || null;
  if (currentMetaId && map[`id:${currentMetaId}`] && typeof map[`id:${currentMetaId}`] === 'object') {
    return map[`id:${currentMetaId}`];
  }
  if (map[`url:${cleanUrl}`] && typeof map[`url:${cleanUrl}`] === 'object') {
    return map[`url:${cleanUrl}`];
  }
  return null;
};

const markListingHistoryRestore = (fullUrlKey, entryId = null) => {
  const cleanUrl = normalizeFullUrlKey(fullUrlKey);
  if (!cleanUrl) return;
  activeListingRestore = {
    fullUrl: cleanUrl,
    path: normalizeRoutePathname(cleanUrl),
    entryId: entryId || null,
    expiresAt: Date.now() + LISTING_RESTORE_TTL_MS,
  };
};

export const isListingHistoryRestoreActive = (fullUrlKey) => {
  if (typeof window === 'undefined' || !activeListingRestore) return false;
  if (Date.now() > activeListingRestore.expiresAt) {
    activeListingRestore = null;
    return false;
  }
  const cleanUrl = normalizeFullUrlKey(fullUrlKey || getCurrentFullUrlKey());
  return Boolean(cleanUrl && activeListingRestore.fullUrl === cleanUrl);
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
    fullUrl: entry.fullUrl || entry.path,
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
  const currentFullUrl = getCurrentFullUrlKey();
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
    fullUrl: existingNav?.fullUrl || currentFullUrl,
    fromYmal: Boolean(existingNav?.fromYmal),
    parentId: existingNav?.parentId || null,
    parentPath: existingNav?.parentPath || null,
    ...metaPatch,
  };

  // Only attach metadata via history.replaceState when Next.js AppRouter already owns
  // this entry (__NA or _N). Mutating pre-Next/external referrer entries triggers an
  // internal ACTION_RESTORE or WebKit history state replacement race on iOS Safari.
  if (currentState.__NA || currentState._N) {
    try {
      window.history.replaceState(
        {
          ...currentState,
          __vcNav: nextNav,
        },
        '',
        window.location.href
      );
    } catch (_) {}
  }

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
    if (activePinState || activeBackRestore) {
      htmlEl.style.scrollBehavior = 'auto';
    } else {
      htmlEl.style.scrollBehavior = prevScrollBehavior;
    }
  }
};

export const forceInstantScrollTop = () => {
  forceInstantScrollTo(0);
};

export const isActiveScrollRestorationPending = () => Boolean(activeBackRestore);

const clearBackRestore = ({ restoreAuto = true } = {}) => {
  const restore = activeBackRestore;
  if (!restore) return;
  activeBackRestore = null;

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

  if (restoreAuto && !activePinState && typeof window !== 'undefined' && window.location.hash) {
    setScrollRestorationMode('auto');
  }
};

const snapBackRestoreIfPossible = (restore, { clampToMax = false } = {}) => {
  if (!restore || activeBackRestore !== restore || restore.userScrolled) return false;
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (getCurrentFullUrlKey() !== restore.targetFullUrl && normalizeRoutePathname(window.location.pathname) !== restore.targetPath) {
    return false;
  }

  const htmlEl = document.documentElement;
  const maxReachableY = htmlEl
    ? Math.max(0, htmlEl.scrollHeight - window.innerHeight)
    : 0;
  if (restore.targetY > 0 && maxReachableY < restore.targetY - 2) {
    if (!clampToMax) return false;
    const clampedY = maxReachableY;
    if (Math.abs(window.scrollY - clampedY) > 1) {
      forceInstantScrollTo(clampedY);
    }
    return true;
  }

  if (Math.abs(window.scrollY - restore.targetY) > 1) {
    forceInstantScrollTo(restore.targetY);
  }
  return true;
};

const commitBackRestore = (restore) => {
  if (!restore || activeBackRestore !== restore || restore.committed) return;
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

  snapBackRestoreIfPossible(restore);

  if (typeof ResizeObserver !== 'undefined' && document.body) {
    restore.resizeObserver = new ResizeObserver(() => {
      if (activeBackRestore !== restore || restore.userScrolled) return;
      snapBackRestoreIfPossible(restore);
    });
    restore.resizeObserver.observe(document.body);
  }

  restore.raf1 = window.requestAnimationFrame(() => {
    if (activeBackRestore !== restore || restore.userScrolled) return;
    snapBackRestoreIfPossible(restore);
    restore.raf2 = window.requestAnimationFrame(() => {
      if (activeBackRestore !== restore || restore.userScrolled) return;
      snapBackRestoreIfPossible(restore);
    });
  });

  [40, 120, 260].forEach((ms) => {
    restore.extraTimers.push(
      window.setTimeout(() => {
        if (activeBackRestore !== restore || restore.userScrolled) return;
        snapBackRestoreIfPossible(restore);
      }, ms)
    );
  });

  restore.settleTimer = window.setTimeout(() => {
    if (activeBackRestore !== restore) return;
    snapBackRestoreIfPossible(restore, { clampToMax: true });
    clearBackRestore({ restoreAuto: true });
  }, BACK_POST_COMMIT_SETTLE_MS);
};

const startBackRestore = (targetFullUrl, targetY, { commitImmediately = false } = {}) => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const cleanFullUrl = normalizeFullUrlKey(targetFullUrl);
  const normalizedTarget = normalizeRoutePathname(cleanFullUrl);
  if (!normalizedTarget) return;

  clearActivePinState({ applyAutoRestorationIfPending: false });
  clearBackRestore({ restoreAuto: false });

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
    targetFullUrl: cleanFullUrl,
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
      if (activeBackRestore !== restore || restore.userScrolled) return;
      snapBackRestoreIfPossible(restore);
    },
    onUserIntent: (e) => {
      if (activeBackRestore !== restore || !restore.committed) return;
      if (Math.abs(e.deltaY || 0) > 2) {
        restore.userScrolled = true;
        clearBackRestore({ restoreAuto: true });
      }
    },
    onTouchStart: (e) => {
      if (e.touches && e.touches.length === 1) {
        touchStartY = e.touches[0].clientY;
      }
    },
    onTouchMove: (e) => {
      if (activeBackRestore !== restore || !restore.committed || touchStartY === null) return;
      const currentY = e.touches?.[0]?.clientY;
      if (typeof currentY === 'number' && Math.abs(currentY - touchStartY) > 12) {
        restore.userScrolled = true;
        clearBackRestore({ restoreAuto: true });
      }
    },
    onKeyDown: (e) => {
      if (activeBackRestore !== restore || !restore.committed) return;
      if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', ' ', 'End', 'Home'].includes(e.key)) {
        restore.userScrolled = true;
        clearBackRestore({ restoreAuto: true });
      }
    },
  };

  activeBackRestore = restore;

  // Only pre-scroll immediately when the restored DOM is already mounted (e.g. native BFCache pageshow).
  // During Next.js AppRouter popstate, window.location.pathname updates BEFORE ACTION_RESTORE commits
  // the incoming page, so scrolling here would visibly jump the outgoing page before React swaps routes.
  if (commitImmediately && normalizeRoutePathname(window.location.pathname) === normalizedTarget) {
    const htmlReady = htmlEl && htmlEl.scrollHeight - window.innerHeight >= cleanTargetY - 2;
    if (htmlReady) {
      forceInstantScrollTo(cleanTargetY);
    }
  }

  restore.fallbackTimer = window.setTimeout(() => {
    if (activeBackRestore === restore) {
      if (!restore.committed) {
        commitBackRestore(restore);
      } else {
        clearBackRestore({ restoreAuto: true });
      }
    }
  }, BACK_RESTORE_FALLBACK_MS);
};

export const applyObjectsBackRestoreOnLayout = (rawRouteKey) => {
  if (typeof window === 'undefined' || !activeBackRestore) return;
  const currentPath = normalizeRoutePathname(rawRouteKey || window.location.pathname);
  if (currentPath && activeBackRestore.targetPath === currentPath) {
    commitBackRestore(activeBackRestore);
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

  if (typeof document !== 'undefined' && document.documentElement && !activeBackRestore) {
    const htmlEl = document.documentElement;
    htmlEl.style.scrollBehavior = pin.prevScrollBehavior;
    htmlEl.style.overflowAnchor = pin.prevOverflowAnchor;
  }

  if (applyAutoRestorationIfPending && pin.restoreAutoAfterSettle && !activeBackRestore && typeof window !== 'undefined' && window.location.hash) {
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

const startPinToTop = (targetUrl, { restoreAutoAfterSettle = true, commitImmediately = false } = {}) => {
  if (typeof window === 'undefined') return;
  const cleanFullUrl = normalizeFullUrlKey(targetUrl);
  const normalizedTarget = normalizeRoutePathname(cleanFullUrl);
  if (!normalizedTarget) return;

  activeListingRestore = null;
  clearBackRestore({ restoreAuto: false });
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
    targetFullUrl: cleanFullUrl,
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

  if (commitImmediately) {
    attachPostCommitStabilizers(pin);
  } else {
    pin.fallbackTimer = window.setTimeout(() => {
      if (activePinState === pin && !pin.committed) {
        attachPostCommitStabilizers(pin);
      }
    }, COMMIT_FALLBACK_TIMEOUT_MS);
  }
};

/**
 * Called synchronously in onClick when user selects a product card in "You May Also Like".
 */
export const prepareYmalForwardNavigation = (targetHandle) => {
  if (typeof window === 'undefined' || !targetHandle) return;
  const fromPath = normalizeRoutePathname(window.location.pathname);
  const fromFullUrl = getCurrentFullUrlKey();
  const toPath = normalizeRoutePathname(`/products/${targetHandle}`);
  if (!fromPath || !toPath || fromPath === toPath) return;

  clearActivePinState({ applyAutoRestorationIfPending: false });
  clearBackRestore({ restoreAuto: false });

  setScrollRestorationMode('manual');

  const currentY = Math.max(0, Math.round(window.scrollY || 0));
  const currentMeta = writeCurrentHistoryEntryMeta({ pageScrollY: currentY });
  const entryId = currentMeta?.id || createNavId();
  savePageScrollPosition(entryId, fromFullUrl, currentY);

  setLastActiveEntry({
    id: entryId,
    path: fromPath,
    fullUrl: fromFullUrl,
    fromYmal: Boolean(currentMeta?.fromYmal),
    parentId: currentMeta?.parentId || null,
    parentPath: currentMeta?.parentPath || null,
  });

  setPendingForward({
    kind: 'ymal',
    parentId: entryId,
    parentPath: fromPath,
    parentFullUrl: fromFullUrl,
    targetPath: toPath,
    targetFullUrl: toPath,
    ts: Date.now(),
  });
};

/**
 * Called by ProductDetail in useLayoutEffect once the destination product has actually
 * committed to the DOM (after any force-dynamic RSC wait).
 */
export const notifyProductDetailCommitted = (productHandle) => {
  if (typeof window === 'undefined' || !productHandle) return;
  const productPath = normalizeRoutePathname(`/products/${productHandle}`);
  const currentPath = normalizeRoutePathname(window.location.pathname);

  // If Next.js replaced window.history.state after Suspense/loading.jsx settled,
  // re-attach the tracked entry metadata onto history.state cleanly.
  if (productPath === currentPath) {
    const activeEntry = getLastActiveEntry();
    const stateMeta = resolveCurrentHistoryEntryMeta();
    if (!stateMeta && activeEntry && activeEntry.path === currentPath) {
      writeCurrentHistoryEntryMeta({
        id: activeEntry.id,
        path: activeEntry.path,
        fullUrl: activeEntry.fullUrl || getCurrentFullUrlKey(),
        fromYmal: Boolean(activeEntry.fromYmal),
        parentId: activeEntry.parentId || null,
        parentPath: activeEntry.parentPath || null,
      });
      if (activeEntry.fromYmal) {
        setScrollRestorationMode('manual');
      }
    }
  }

  if (!activePinState) return;
  if (productPath === activePinState.targetPath && currentPath === activePinState.targetPath) {
    attachPostCommitStabilizers(activePinState);
  }
};

/**
 * Runs synchronously inside YmalScrollManager's useLayoutEffect BEFORE paint whenever
 * Next.js commits a route or category query change.
 */
export const handleRouteTransitionBeforePaint = (rawRouteKey, { isInitialMount = false } = {}) => {
  if (typeof window === 'undefined') return;
  const currentFullUrl = normalizeFullUrlKey(rawRouteKey || getCurrentFullUrlKey());
  const currentPath = normalizeRoutePathname(currentFullUrl);
  if (!currentPath) return;

  if (isInitialMount) {
    // Hard load / direct URL / F5 reload: let browser handle initial hash or reload scroll
    return;
  }

  // 1. If a popstate (Browser Back / Forward) triggered this route transition, apply Back/Forward rules
  const pop = pendingPopStateTransition;
  if (pop && Date.now() - pop.ts < POPSTATE_MARKER_TTL_MS && pop.path === currentPath) {
    pendingPopStateTransition = null;
    if (pop.mode === 'back-restore' && activeBackRestore) {
      commitBackRestore(activeBackRestore);
    }
    return;
  }
  pendingPopStateTransition = null;

  // 2. Anchor hash links (e.g., /#flash-sale, /veyn-objects#object-drops) jump to their target
  if (window.location.hash) {
    clearActivePinState({ applyAutoRestorationIfPending: true });
    clearBackRestore({ restoreAuto: true });
    return;
  }

  // 3. Forward navigation -> always start at scrollY = 0 cleanly before paint
  const pendingForward = getPendingForward();
  const isYmalForward =
    Boolean(pendingForward && pendingForward.kind === 'ymal' && pendingForward.targetPath === currentPath);

  startPinToTop(currentFullUrl, {
    restoreAutoAfterSettle: !isYmalForward,
    // For ProductDetail routes, wait for ProductDetail's useLayoutEffect (or fallback timer) so
    // scroll stays pinned cleanly if loading.jsx skeleton streams before the actual product mounts.
    commitImmediately: !isProductDetailPath(currentPath),
  });
};

/**
 * Synchronizes route changes committed by Next.js AppRouter with the history entry ledger.
 */
export const syncRouteChangeWithYmalLedger = (rawRouteKey) => {
  if (typeof window === 'undefined') return;
  const currentFullUrl = normalizeFullUrlKey(rawRouteKey || getCurrentFullUrlKey());
  const currentPath = normalizeRoutePathname(currentFullUrl);
  if (!currentPath) return;

  const pendingForward = getPendingForward();
  const existingMeta = resolveCurrentHistoryEntryMeta();

  // 1. Arrived on the target product of a YMAL card click
  if (
    pendingForward &&
    pendingForward.kind === 'ymal' &&
    pendingForward.targetPath === currentPath &&
    (!existingMeta || existingMeta.id !== pendingForward.parentId)
  ) {
    const childMeta = writeCurrentHistoryEntryMeta(
      {
        path: currentPath,
        fullUrl: currentFullUrl,
        fromYmal: true,
        parentId: pendingForward.parentId,
        parentPath: pendingForward.parentPath,
      },
      { forceNewId: true }
    );
    clearPendingForward();
    setLastActiveEntry(childMeta);
    setScrollRestorationMode('manual');
    if (window.scrollY > 0 && !window.location.hash) {
      forceInstantScrollTop();
    }
    return;
  }

  if (pendingForward && pendingForward.targetPath !== currentPath && pendingForward.parentPath !== currentPath) {
    clearPendingForward();
  } else if (pendingForward && pendingForward.kind !== 'ymal') {
    clearPendingForward();
  }

  // 2. Arrived or restored onto a YMAL-descendant history entry
  if (existingMeta?.fromYmal) {
    persistEdgeEntry(existingMeta);
    setLastActiveEntry(existingMeta);
    setScrollRestorationMode('manual');
    return;
  }

  // 3. Normal entry (All Drops, Category, Home, initial Product, or returned root Product A)
  const previousEntry = getLastActiveEntry();
  if (!pendingPopStateTransition && isReturningFromYmalChild(previousEntry, existingMeta, currentPath, pendingForward)) {
    const nextEntry = {
      ...(existingMeta || {
        id: previousEntry?.parentId || createNavId(),
        path: currentPath,
        fullUrl: currentFullUrl,
        fromYmal: false,
        parentId: null,
        parentPath: null,
      }),
      pageScrollY: 0,
    };
    clearPendingForward();
    setLastActiveEntry(nextEntry);
    savePageScrollPosition(nextEntry.id, currentFullUrl, 0, { persistToStorage: true });
    writeCurrentHistoryEntryMeta(nextEntry);
    startPinToTop(currentFullUrl, {
      restoreAutoAfterSettle: !nextEntry.fromYmal,
    });
    return;
  }

  const settledMeta =
    existingMeta && existingMeta.fullUrl === currentFullUrl
      ? existingMeta
      : writeCurrentHistoryEntryMeta(
          {
            path: currentPath,
            fullUrl: currentFullUrl,
            fromYmal: false,
            parentId: null,
            parentPath: null,
          },
          { forceNewId: existingMeta ? existingMeta.fullUrl !== currentFullUrl : false }
        );
  setLastActiveEntry(settledMeta);

  if (activeBackRestore) {
    if (activeBackRestore.targetPath === currentPath) {
      commitBackRestore(activeBackRestore);
    } else {
      clearBackRestore({ restoreAuto: true });
    }
  }

  if ((!activePinState || activePinState.targetPath !== currentPath) && (!activeBackRestore || activeBackRestore.targetPath !== currentPath)) {
    setScrollRestorationMode('manual');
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

  if (pendingForward && pendingForward.kind === 'ymal' && pendingForward.parentPath === destinationPath) {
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
  const destinationFullUrl = getCurrentFullUrlKey();
  const targetEntry = resolveCurrentHistoryEntryMeta();
  const pendingForward = getPendingForward();

  // Case A: Browser Back from a YMAL child product -> Parent product always starts at top
  if (isReturningFromYmalChild(previousEntry, targetEntry, destinationPath, pendingForward)) {
    clearPendingForward();
    const nextEntry = {
      ...(targetEntry || {
        id: previousEntry?.parentId || createNavId(),
        path: destinationPath,
        fullUrl: destinationFullUrl,
        fromYmal: false,
        parentId: null,
        parentPath: null,
      }),
      pageScrollY: 0,
    };
    setLastActiveEntry(nextEntry);
    savePageScrollPosition(nextEntry.id, destinationFullUrl, 0, { persistToStorage: true });
    writeCurrentHistoryEntryMeta(nextEntry);
    pendingPopStateTransition = { path: destinationPath, fullUrl: destinationFullUrl, mode: 'pin-top', ts: Date.now() };
    startPinToTop(destinationFullUrl, {
      restoreAutoAfterSettle: !nextEntry.fromYmal,
    });
    return;
  }

  clearPendingForward();

  // Case B: Browser Forward onto a YMAL child product
  if (targetEntry?.fromYmal) {
    setScrollRestorationMode('manual');
    setLastActiveEntry(targetEntry);
    pendingPopStateTransition = { path: destinationPath, fullUrl: destinationFullUrl, mode: 'pin-top', ts: Date.now() };
    if (previousEntry?.id && targetEntry.parentId === previousEntry.id) {
      startPinToTop(destinationFullUrl, { restoreAutoAfterSettle: false });
    } else {
      clearActivePinState({ applyAutoRestorationIfPending: false });
    }
    return;
  }

  // Case C: Non-YMAL Back/Forward across listings, categories, home, or normal product pages
  clearActivePinState({ applyAutoRestorationIfPending: false });
  markListingHistoryRestore(destinationFullUrl, targetEntry?.id || null);
  const savedY = lookupSavedPageScrollY(targetEntry, destinationFullUrl);
  if (savedY !== null && !window.location.hash) {
    const nextEntry =
      targetEntry || {
        id: null,
        path: destinationPath,
        fullUrl: destinationFullUrl,
        fromYmal: false,
        parentId: null,
        parentPath: null,
        pageScrollY: savedY,
      };
    setLastActiveEntry(nextEntry);
    pendingPopStateTransition = { path: destinationPath, fullUrl: destinationFullUrl, mode: 'back-restore', ts: Date.now() };
    startBackRestore(destinationFullUrl, savedY);
    return;
  }

  // Default fallback
  clearBackRestore({ restoreAuto: false });
  pendingPopStateTransition = { path: destinationPath, fullUrl: destinationFullUrl, mode: 'auto', ts: Date.now() };
  setScrollRestorationMode(window.location.hash ? 'auto' : 'manual');
  setLastActiveEntry(
    targetEntry || {
      id: null,
      path: destinationPath,
      fullUrl: destinationFullUrl,
      fromYmal: false,
      parentId: null,
      parentPath: null,
    }
  );
};

const handleWindowPageShow = (event) => {
  if (typeof window === 'undefined' || !event?.persisted) return;
  const currentPath = normalizeRoutePathname(window.location.pathname);
  const currentFullUrl = getCurrentFullUrlKey();
  const previousEntry = getLastActiveEntry();
  const targetEntry = resolveCurrentHistoryEntryMeta();
  const pendingForward = getPendingForward();

  if (
    activePinState?.targetPath === currentPath ||
    isReturningFromYmalChild(previousEntry, targetEntry, currentPath, pendingForward)
  ) {
    clearPendingForward();
    const nextEntry = targetEntry || {
      id: previousEntry?.parentId || createNavId(),
      path: currentPath,
      fullUrl: currentFullUrl,
      fromYmal: false,
      parentId: null,
      parentPath: null,
    };
    setLastActiveEntry(nextEntry);
    startPinToTop(currentFullUrl, {
      restoreAutoAfterSettle: !nextEntry.fromYmal,
    });
  } else if (targetEntry?.fromYmal) {
    setScrollRestorationMode('manual');
    setLastActiveEntry(targetEntry);
  }
};

const snapshotCurrentScroll = ({ persistToStorage = true } = {}) => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (activePinState || activeBackRestore) return;
  if (document.body && document.body.style.overflow === 'hidden') return;

  const currentY = Math.max(0, Math.round(window.scrollY || 0));
  const currentFullUrl = getCurrentFullUrlKey();
  const existingMeta = resolveCurrentHistoryEntryMeta();
  const entryId = existingMeta?.id || getLastActiveEntry()?.id || null;
  savePageScrollPosition(entryId, currentFullUrl, currentY, { persistToStorage });
};

const handleCaptureDocumentClick = (e) => {
  if (typeof window === 'undefined' || !e) return;
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

  // Snapshot outgoing scroll position cleanly to memory/sessionStorage without mutating
  // history.state via replaceState during click capture (prevents AppRouter & iOS Safari races).
  const currentY = Math.max(0, Math.round(window.scrollY || 0));
  const currentFullUrl = getCurrentFullUrlKey();
  const existingMeta = resolveCurrentHistoryEntryMeta();
  const entryId = existingMeta?.id || getLastActiveEntry()?.id || null;
  savePageScrollPosition(entryId, currentFullUrl, currentY, { persistToStorage: true });
};

const handlePassiveScrollRecord = () => {
  if (scrollPersistTimer !== null) {
    window.clearTimeout(scrollPersistTimer);
  }
  scrollPersistTimer = window.setTimeout(() => {
    scrollPersistTimer = null;
    snapshotCurrentScroll({ persistToStorage: false });
  }, 120);
};

const handlePageHideSnapshot = () => {
  snapshotCurrentScroll({ persistToStorage: true });
};

export const initializeYmalScrollController = () => {
  if (typeof window === 'undefined') return () => {};
  if (initialized) return () => {};
  initialized = true;

  // Keep native scrollRestoration in manual mode whenever there is no active URL hash so
  // iPhone Safari / WebKit WKWebView and Chrome never apply a conflicting scroll jump before Next.js commits.
  if (!window.location.hash) {
    setScrollRestorationMode('manual');
  }

  // Register capture-phase popstate BEFORE Next.js AppRouter mounts its bubble listener so Back/Forward
  // scroll decisions execute before React renders and never get re-ordered behind AppRouter on StrictMode remounts.
  window.addEventListener('popstate', handleWindowPopState, true);
  window.addEventListener('pageshow', handleWindowPageShow);
  window.addEventListener('pagehide', handlePageHideSnapshot);
  window.addEventListener('scroll', handlePassiveScrollRecord, { passive: true });
  document.addEventListener('click', handleCaptureDocumentClick, true);

  return () => {};
};

if (typeof window !== 'undefined') {
  initializeYmalScrollController();
}
