'use client';

import React from 'react';
import {
  LAUNCH_RING_SIZE,
  LAUNCH_RING_CENTER,
  LAUNCH_RING_RADIUS,
  LAUNCH_RING_STROKE,
  LAUNCH_RING_CIRCUMFERENCE,
  formatDesktopCountdown,
  formatCompactDesktopCountdown,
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

export function LaunchSaleChooseButtonContent({
  iconClassName = '',
  addedStatus = false,
  isAllSoldOut = false,
  remainingMs = 0,
}) {
  if (addedStatus) {
    return (
      <>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={iconClassName}
        >
          <polyline points="20 6 9 17 4 12" />
        </svg>
        <span>Added</span>
      </>
    );
  }

  const compactCountdown =
    !isAllSoldOut && Number.isFinite(remainingMs) && remainingMs > 0
      ? formatCompactDesktopCountdown(remainingMs)
      : '';

  return (
    <>
      <svg
        className={`${iconClassName} ${
          compactCountdown ? 'launch-card__choose-bag-icon--sale' : ''
        }`.trim()}
        width="15"
        height="15"
        viewBox="0 0 20 20"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.2"
          d="M16.608 9.421V6.906H3.392v8.016c0 .567.224 1.112.624 1.513.4.402.941.627 1.506.627H8.63M8.818 3h2.333c.618 0 1.212.247 1.649.686a2.35 2.35 0 0 1 .683 1.658v1.562H6.486V5.344c0-.622.246-1.218.683-1.658A2.33 2.33 0 0 1 8.82 3"
        />
        <path
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="1.2"
          d="M14.608 12.563v5m2.5-2.5h-5"
        />
      </svg>
      {compactCountdown ? (
        <>
          <span className="launch-card__choose-default-label">Choose</span>
          <span
            className="launch-card__choose-timer"
            aria-label={`Launch sale ends in ${compactCountdown}`}
          >
            <svg
              className="launch-card__choose-timer-icon"
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 15.5 14" />
            </svg>
            <strong className="launch-card__choose-timer-text">{compactCountdown}</strong>
          </span>
        </>
      ) : (
        <span>{isAllSoldOut ? 'Sold Out' : 'Choose'}</span>
      )}
    </>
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
