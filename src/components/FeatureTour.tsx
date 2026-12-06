"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useTarang } from "@/context/TarangContext";

const TOUR_STORAGE_KEY = "tarang.tour.lounge.v1";

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function FeatureTour() {
  const { loungeOpen, setLoungeOpen } = useTarang();
  const [visible, setVisible] = useState(false);
  const [rect, setRect] = useState<TargetRect | null>(null);

  const dismiss = useCallback((openLounge = false) => {
    try {
      localStorage.setItem(TOUR_STORAGE_KEY, "1");
    } catch {}
    setVisible(false);
    if (openLounge) setLoungeOpen(true);
  }, [setLoungeOpen]);

  const measure = useCallback((): boolean => {
    const el = document.getElementById("presencePill");
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    return true;
  }, []);

  useEffect(() => {
    let seen = false;
    try {
      seen = localStorage.getItem(TOUR_STORAGE_KEY) === "1";
    } catch {}
    if (seen) return;

    const timer = setTimeout(() => {
      if (measure()) setVisible(true);
    }, 900);

    return () => clearTimeout(timer);
  }, [measure]);

  useEffect(() => {
    if (!visible) return;
    if (loungeOpen) {
      const t = setTimeout(() => dismiss(false), 0);
      return () => clearTimeout(t);
    }
    const onResize = () => {
      measure();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss(false);
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey);
    };
  }, [visible, loungeOpen, measure, dismiss]);

  if (!visible || !rect) return null;

  const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
  const cardWidth = Math.min(310, vw - 24);
  const targetCenterX = rect.left + rect.width / 2;
  const cardLeft = Math.max(12, Math.min(vw - cardWidth - 12, targetCenterX - cardWidth * 0.72));
  const cardTop = rect.top + rect.height + 24;
  const arrowLeft = Math.max(18, Math.min(cardWidth - 36, targetCenterX - cardLeft - 10));

  return (
    <div
      className="tour-backdrop"
      role="dialog"
      aria-modal="false"
      aria-label="New feature tour"
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss(false);
      }}
    >
      <div
        className="tour-spotlight"
        style={{
          top: rect.top - 5,
          left: rect.left - 5,
          width: rect.width + 10,
          height: rect.height + 10,
        }}
        onClick={() => dismiss(true)}
      />

      <div
        className="tour-card"
        style={{
          top: cardTop,
          left: cardLeft,
          width: cardWidth,
        }}
      >
        <svg
          className="tour-arrow"
          style={{ left: arrowLeft }}
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M12 21V4M12 4L5.5 10.5M12 4L18.5 10.5"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>

        <span className="tour-badge">NEW FEATURE</span>
        <h3>Live Lounge is here</h3>
        <p>
          Tap the <b>online</b> pill anytime to chat with listeners, drop what you&apos;re playing, or tune in to someone else&apos;s track.
        </p>

        <div className="tour-actions">
          <button type="button" className="tour-skip" onClick={() => dismiss(false)}>
            Skip
          </button>
          <button type="button" className="tour-cta" onClick={() => dismiss(true)}>
            Try it now
          </button>
        </div>
      </div>
    </div>
  );
}
