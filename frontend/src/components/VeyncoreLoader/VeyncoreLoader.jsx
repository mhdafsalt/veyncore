'use client';

import React, { useState, useEffect, useCallback, useRef } from "react";
import "./VeyncoreLoader.css";

/**
 * Full-screen Veyncore intro loader.
 * Reveals as soon as both minimum brand beat (`duration`) and Hero readiness (`isReady`) complete,
 * or once `maxDuration` elapses cleanly.
 */
export default function VeyncoreLoader({
  onComplete,
  duration = 320,
  maxDuration = 1000,
  isReady = true,
}) {
  const [isFadingOut, setIsFadingOut] = useState(false);
  const [minElapsed, setMinElapsed] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const finishedRef = useRef(false);
  const completeTimerRef = useRef(null);

  // Lock body scroll while loader is visible
  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
      if (completeTimerRef.current) clearTimeout(completeTimerRef.current);
    };
  }, []);

  const handleFinish = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setIsFadingOut(true);
    completeTimerRef.current = setTimeout(() => {
      if (onComplete) onComplete();
    }, 180);
  }, [onComplete]);

  useEffect(() => {
    const minTimer = setTimeout(() => setMinElapsed(true), duration);
    const maxTimer = setTimeout(() => setTimedOut(true), Math.max(duration, maxDuration));
    return () => {
      clearTimeout(minTimer);
      clearTimeout(maxTimer);
    };
  }, [duration, maxDuration]);

  useEffect(() => {
    if ((minElapsed && isReady) || timedOut) {
      handleFinish();
    }
  }, [minElapsed, isReady, timedOut, handleFinish]);

  return (
    <div
      className={`veyn-loader ${isFadingOut ? "veyn-loader--fade-out" : ""}`}
      role="status"
      aria-label="Loading Veyncore"
      onClick={handleFinish}
    >
      <div className="veyn-loader__content">
        <div className="veyn-loader__logo-wrap">
          <img
            className="veyn-loader__logo"
            src="/images/veyncoreLogo_black.svg"
            alt="Veyncore"
            width={350}
            height={70}
            loading="eager"
            fetchPriority="high"
          />
        </div>
       
      </div>
    </div>
  );
}
