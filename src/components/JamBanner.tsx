"use client";

import React from "react";
import { useTarang } from "@/context/TarangContext";

export function JamBanner() {
  const { jamState, syncJamAudioGesture, copyText, leaveJam, toast } = useTarang();

  if (!jamState.active) return null;

  const count = jamState.members.length || 1;
  const names = jamState.members.map((m) => (m.id === jamState.clientId ? "You" : m.name)).slice(0, 3);
  const extra = jamState.members.length > 3 ? ` +${jamState.members.length - 3}` : "";

  return (
    <div className="jam-banner" id="jamBanner">
      <div className="jam-banner-left">
        <span className="jam-live-dot" aria-hidden="true" />
        <span className="jam-banner-label">Live Jam</span>
        <button
          className="jam-code-pill"
          type="button"
          title="Copy Jam code"
          onClick={() => void copyText(jamState.code, `Copied code ${jamState.code}`)}
        >
          {jamState.code}
        </button>
        <span className="jam-banner-meta">
          {count} listening · {names.join(", ")}
          {extra}
        </span>
      </div>
      <div className="jam-banner-actions">
        {jamState.needsGesture && (
          <button className="jam-sync-btn" type="button" onClick={() => void syncJamAudioGesture()}>
            Tap to sync audio
          </button>
        )}
        <button
          className="jam-mini-btn"
          type="button"
          onClick={() => void copyText(`${window.location.origin}/?jam=${encodeURIComponent(jamState.code)}`, "Invite link copied!")}
        >
          Copy link
        </button>
        <button
          className="jam-mini-btn danger"
          type="button"
          onClick={() => {
            leaveJam();
            toast("Left Jam session");
          }}
        >
          Leave
        </button>
      </div>
    </div>
  );
}
