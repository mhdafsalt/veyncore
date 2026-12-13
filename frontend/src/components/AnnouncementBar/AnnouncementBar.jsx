'use client';

import React, { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { API_BASE_URL } from '@/lib/constants';
import './AnnouncementBar.css';

// In-memory cache preserves announcements across rare unmount/remount transitions (e.g. leaving /admin)
let cachedAnnouncements = null;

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

  // Fetch dynamic announcements from backend once on mount (revalidates silently if cached)
  useEffect(() => {
    if (isAdminRoute) return undefined;

    let isMounted = true;
    const controller = new AbortController();

    const fetchAnnouncements = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/content/announcements?t=${Date.now()}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const data = await res.json();
        if (isMounted && res.ok && data.success && Array.isArray(data.data)) {
          const activeList = data.data
            .filter((a) => a.active !== false)
            .map((a) => a.text)
            .filter(Boolean);
          cachedAnnouncements = activeList;
          setAnnouncements((prev) => (areListsEqual(prev, activeList) ? prev : activeList));
        }
      } catch (err) {
        // Silently continue
      }
    };

    fetchAnnouncements();
    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [isAdminRoute]);

  if (isAdminRoute) {
    return null;
  }

  // If no dynamic announcements exist in database, reserve layout space to prevent CLS
  if (!announcements || announcements.length === 0) {
    return <aside className="announcement-bar" role="region" aria-label="Announcement Ticker" />;
  }

  // Duplicate array so each group is wide enough to seamlessly loop on all screens
  const marqueeItems = [...announcements, ...announcements];

  return (
    <aside className="announcement-bar" role="region" aria-label="Announcement Ticker">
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
    </aside>
  );
}
