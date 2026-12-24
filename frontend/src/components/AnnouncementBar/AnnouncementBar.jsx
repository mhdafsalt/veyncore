'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { usePathname } from 'next/navigation';
import { API_BASE_URL } from '@/lib/constants';
import './AnnouncementBar.css';

// In-memory cache preserves announcements across rare unmount/remount transitions (e.g. leaving /admin)
const ANNOUNCEMENTS_CACHE_TTL_MS = 60 * 1000;
const ANNOUNCEMENTS_SEEDED_EVENT = 'veyncore:announcements-seeded';
let cachedAnnouncements = null;
let cachedAnnouncementsTs = 0;

export function seedAnnouncementsCache(list = []) {
  if (typeof window === 'undefined' || !Array.isArray(list) || list.length === 0) return;
  const normalized = list
    .map((item) => (typeof item === 'string' ? item : item?.text))
    .filter(Boolean);
  if (normalized.length === 0) return;
  cachedAnnouncements = normalized;
  cachedAnnouncementsTs = Date.now();
  try {
    window.dispatchEvent(new CustomEvent(ANNOUNCEMENTS_SEEDED_EVENT, { detail: normalized }));
  } catch (_) {}
}

function areListsEqual(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export default function AnnouncementBar() {
  const pathname = usePathname();
  const isAdminRoute = Boolean(pathname && pathname.startsWith('/admin'));

  const [announcements, setAnnouncements] = useState(() => cachedAnnouncements || []);
  const barRef = useRef(null);

  const clearHoverPause = useCallback(() => {
    barRef.current?.classList.remove('announcement-bar--hover-paused');
  }, []);

  const handlePointerEnter = useCallback(
    (event) => {
      if (event.pointerType === 'mouse') {
        barRef.current?.classList.add('announcement-bar--hover-paused');
      } else {
        clearHoverPause();
      }
    },
    [clearHoverPause]
  );

  const handlePointerDown = useCallback(
    (event) => {
      if (event.pointerType !== 'mouse') {
        clearHoverPause();
      }
    },
    [clearHoverPause]
  );

  useEffect(() => {
    clearHoverPause();
  }, [pathname, clearHoverPause]);

  useEffect(() => {
    if (isAdminRoute) {
      clearHoverPause();
      return undefined;
    }

    const handleVisibilityOrPageEvent = () => {
      clearHoverPause();
    };

    document.addEventListener('visibilitychange', handleVisibilityOrPageEvent);
    window.addEventListener('blur', handleVisibilityOrPageEvent);
    window.addEventListener('pageshow', handleVisibilityOrPageEvent);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrPageEvent);
      window.removeEventListener('blur', handleVisibilityOrPageEvent);
      window.removeEventListener('pageshow', handleVisibilityOrPageEvent);
    };
  }, [isAdminRoute, clearHoverPause]);

  // Fetch dynamic announcements from backend once on mount (skips redundant initial call when freshly SSR-seeded)
  useEffect(() => {
    if (isAdminRoute) return undefined;

    let isMounted = true;
    const controller = new AbortController();

    if (Array.isArray(cachedAnnouncements) && cachedAnnouncements.length > 0) {
      setAnnouncements((prev) => (areListsEqual(prev, cachedAnnouncements) ? prev : cachedAnnouncements));
    }

    const handleSeeded = (evt) => {
      const list = evt?.detail;
      if (isMounted && Array.isArray(list) && list.length > 0) {
        setAnnouncements((prev) => (areListsEqual(prev, list) ? prev : list));
      }
    };
    window.addEventListener(ANNOUNCEMENTS_SEEDED_EVENT, handleSeeded);

    const isFreshCache =
      Array.isArray(cachedAnnouncements) &&
      cachedAnnouncements.length > 0 &&
      Date.now() - cachedAnnouncementsTs < ANNOUNCEMENTS_CACHE_TTL_MS;

    const fetchAnnouncements = async () => {
      const suffix = '/api/content/announcements';
      const urls = [`${API_BASE_URL}${suffix}`];
      if (API_BASE_URL !== 'https://api.veyncore.in') {
        urls.push(`https://api.veyncore.in${suffix}`);
      }

      for (const url of urls) {
        try {
          const res = await fetch(url, {
            signal: controller.signal,
            headers: { Accept: 'application/json' },
          });
          const data = await res.json();
          if (isMounted && res.ok && data.success && Array.isArray(data.data)) {
            const activeList = data.data
              .filter((a) => a.active !== false)
              .map((a) => a.text)
              .filter(Boolean);
            cachedAnnouncements = activeList;
            cachedAnnouncementsTs = Date.now();
            setAnnouncements((prev) => (areListsEqual(prev, activeList) ? prev : activeList));
            return;
          }
        } catch (err) {
          if (err?.name === 'AbortError') return;
        }
      }
    };

    if (!isFreshCache) {
      fetchAnnouncements();
    }

    return () => {
      isMounted = false;
      controller.abort();
      window.removeEventListener(ANNOUNCEMENTS_SEEDED_EVENT, handleSeeded);
    };
  }, [isAdminRoute]);

  if (isAdminRoute) {
    return null;
  }

  const hasAnnouncements = Array.isArray(announcements) && announcements.length > 0;
  // Duplicate array so each group is wide enough to seamlessly loop on all screens
  const marqueeItems = hasAnnouncements ? [...announcements, ...announcements] : [];

  return (
    <aside
      ref={barRef}
      className="announcement-bar"
      role="region"
      aria-label="Announcement Ticker"
      onPointerEnter={handlePointerEnter}
      onPointerLeave={clearHoverPause}
      onPointerCancel={clearHoverPause}
      onPointerDown={handlePointerDown}
    >
      {/* If no dynamic announcements exist in database, empty <aside> reserves layout space to prevent CLS */}
      {hasAnnouncements && (
        <div className="announcement-bar__track">
          {/* Track Group 1 */}
          <div className="announcement-bar__group" aria-hidden="false">
            {marqueeItems.map((text, idx) => (
              <span key={`group1-${idx}`} className="announcement-bar__item">
                <span className="announcement-bar__text">{text}</span>
                <span className="announcement-bar__separator" aria-hidden="true">
                  ✦
                </span>
              </span>
            ))}
          </div>

          {/* Track Group 2 (Exact duplicate for seamless looping) */}
          <div className="announcement-bar__group" aria-hidden="true">
            {marqueeItems.map((text, idx) => (
              <span key={`group2-${idx}`} className="announcement-bar__item">
                <span className="announcement-bar__text">{text}</span>
                <span className="announcement-bar__separator" aria-hidden="true">
                  ✦
                </span>
              </span>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
