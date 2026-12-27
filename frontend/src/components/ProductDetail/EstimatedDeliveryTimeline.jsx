'use client';

import React, { useState, useEffect } from 'react';
import {
  getEstimatedDeliveryTimeline,
  getIstCalendarDateParts,
  getMsUntilNextIstMidnight,
} from '@/lib/estimatedDeliveryUtils';
import './EstimatedDeliveryTimeline.css';

function StageIcon({ stageId }) {
  switch (stageId) {
    case 'packed':
      return (
        <svg
          className="estimated-delivery__icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
          <path d="m3.3 7 8.7 5 8.7-5" />
          <path d="M12 22V12" />
        </svg>
      );
    case 'shipped':
      return (
        <svg
          className="estimated-delivery__icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="1" y="3" width="15" height="13" />
          <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
          <circle cx="5.5" cy="18.5" r="2.5" />
          <circle cx="18.5" cy="18.5" r="2.5" />
        </svg>
      );
    case 'delivered':
    default:
      return (
        <svg
          className="estimated-delivery__icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 10.5L12 3l9 7.5" />
          <path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5" />
          <path d="M9.5 21v-6a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v6" />
        </svg>
      );
  }
}

export default function EstimatedDeliveryTimeline() {
  const [timeline, setTimeline] = useState(() => getEstimatedDeliveryTimeline());

  useEffect(() => {
    let midnightTimer = null;

    const refreshIfDateChanged = () => {
      const now = new Date();
      const { dateKey } = getIstCalendarDateParts(now);
      setTimeline((prev) =>
        prev.orderDateKey === dateKey ? prev : getEstimatedDeliveryTimeline(now)
      );
    };

    const scheduleMidnightRefresh = () => {
      const delayMs = getMsUntilNextIstMidnight(new Date());
      midnightTimer = setTimeout(() => {
        refreshIfDateChanged();
        scheduleMidnightRefresh();
      }, delayMs);
    };

    // Sync immediately on mount in case SSR/SSG HTML came from an earlier IST day
    refreshIfDateChanged();
    scheduleMidnightRefresh();

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        refreshIfDateChanged();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', refreshIfDateChanged);

    return () => {
      if (midnightTimer) clearTimeout(midnightTimer);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', refreshIfDateChanged);
    };
  }, []);

  return (
    <section
      className="estimated-delivery"
      aria-label="Estimated Delivery Timeline"
      data-testid="pdp-estimated-delivery"
    >
      <div className="estimated-delivery__header">
        <h3 className="estimated-delivery__heading">ESTIMATED DELIVERY</h3>
        <p className="estimated-delivery__range" suppressHydrationWarning>
          {timeline.deliveryRange}
        </p>
      </div>

      <ol className="estimated-delivery__steps">
        {timeline.stages.map((stage, idx) => (
          <li key={stage.id} className="estimated-delivery__step" data-stage={stage.id}>
            {idx < timeline.stages.length - 1 && (
              <span className="estimated-delivery__connector" aria-hidden="true" />
            )}
            <span
              className={`estimated-delivery__icon-wrap ${
                stage.isCurrent ? 'estimated-delivery__icon-wrap--current' : ''
              }`}
              aria-hidden="true"
            >
              <StageIcon stageId={stage.id} />
            </span>
            <span className="estimated-delivery__label">{stage.label}</span>
            <span className="estimated-delivery__date" suppressHydrationWarning>
              {stage.dateLabel}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
