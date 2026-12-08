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
const PENDING_FORWARD_TTL_MS = 15000;
const COMMIT_FALLBACK_TIMEOUT_MS = 4500;
const POST_COMMIT_SETTLE_MS = 520;
const MAX_STORED_EDGES = 32;

let initialized = false;
let idSequence = 0;
let lastActiveEntry = null;
let inMemoryPendingForward = null;
let activePinState = null;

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

export const forceInstantScrollTop = () => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const htmlEl = document.documentElement;
  const prevScrollBehavior = htmlEl ? htmlEl.style.scrollBehavior : '';
  if (htmlEl) htmlEl.style.scrollBehavior = 'auto';
  try {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  } catch (_) {
    window.scrollTo(0, 0);
  }
  if (htmlEl) htmlEl.scrollTop = 0;
  if (document.body) document.body.scrollTop = 0;
  if (htmlEl) {
    if (activePinState) {
      htmlEl.style.scrollBehavior = 'auto';
    } else {
      htmlEl.style.scrollBehavior = prevScrollBehavior;
    }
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

  // Only revert to 'auto' if we are NOT actively pinning this route back to 0 from a YMAL Back
  if (!activePinState || activePinState.targetPath !== currentPath) {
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

  // Case C: Non-YMAL Back/Forward (e.g., Category -> Product -> Back -> Category)
  clearActivePinState({ applyAutoRestorationIfPending: false });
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

export const initializeYmalScrollController = () => {
  if (typeof window === 'undefined') return () => {};
  if (initialized) return () => {};
  initialized = true;

  window.addEventListener('popstate', handleWindowPopState);
  window.addEventListener('pageshow', handleWindowPageShow);

  return () => {
    initialized = false;
    window.removeEventListener('popstate', handleWindowPopState);
    window.removeEventListener('pageshow', handleWindowPageShow);
    clearActivePinState({ applyAutoRestorationIfPending: false });
  };
};
