'use client';

import React from 'react';
import {
  LAUNCH_RING_SIZE,
  LAUNCH_RING_CENTER,
  LAUNCH_RING_RADIUS,
  LAUNCH_RING_STROKE,
  LAUNCH_RING_CIRCUMFERENCE,
  formatDesktopCountdown,
} from '@/lib/launchSaleUtils';
import './LaunchSaleCardControls.css';

export function LaunchSaleTimerBar({ remainingMs, hidden = false }) {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0 || hidden) return null;

  return (
    <div className="launch-card__timer-bar" aria-label="Sale Countdown">
      <svg
        className="launch-card__timer-icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>
      <span className="launch-card__timer-text">
        {formatDesktopCountdown(remainingMs)}
      </span>
    </div>
  );
}

export function LaunchSaleChooseRing({ ringMetrics, children }) {
  if (!ringMetrics) return children;
  const ringDashOffset = Number(
    (LAUNCH_RING_CIRCUMFERENCE * (1 - ringMetrics.progress)).toFixed(3)
  );

  return (
    <div className="launch-card__choose-ring-wrap">
      {ringMetrics.hasWindow && ringMetrics.remainingMs > 0 && (
        <svg
          className="launch-card__progress-ring"
          width={LAUNCH_RING_SIZE}
          height={LAUNCH_RING_SIZE}
          viewBox={`0 0 ${LAUNCH_RING_SIZE} ${LAUNCH_RING_SIZE}`}
          fill="none"
          aria-hidden="true"
        >
          <circle
            className="launch-card__progress-ring-track"
            cx={LAUNCH_RING_CENTER}
            cy={LAUNCH_RING_CENTER}
            r={LAUNCH_RING_RADIUS}
            strokeWidth={LAUNCH_RING_STROKE}
          />
          <circle
            className="launch-card__progress-ring-fill"
            cx={LAUNCH_RING_CENTER}
            cy={LAUNCH_RING_CENTER}
            r={LAUNCH_RING_RADIUS}
            strokeWidth={LAUNCH_RING_STROKE}
            strokeDasharray={LAUNCH_RING_CIRCUMFERENCE}
            strokeDashoffset={ringDashOffset}
          />
        </svg>
      )}
      {children}
    </div>
  );
}
