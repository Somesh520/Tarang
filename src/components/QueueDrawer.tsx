"use client";

import React, { useEffect, useState } from "react";
import { useTarang } from "@/context/TarangContext";
import { fmtTime, formatAudioQuality } from "@/lib/store";
import { CloseIcon, ListIcon, MusicNoteIcon, PlayIcon, TrashIcon } from "@/components/Icons";

export function QueueDrawer() {
  const {
    queueOpen,
    setQueueOpen,
    current,
    audioQuality,
    upcomingTracks,
    playQueuedTrack,
    moveInQueue,
    removeFromQueue,
    clearQueue,
    refreshRecommendations,
  } = useTarang();

  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!queueOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setQueueOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [queueOpen, setQueueOpen]);

  if (!queueOpen) return null;

  const qualityBadge = formatAudioQuality(audioQuality);

  return (
    <div
      className="lounge-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Upcoming Queue"
      onClick={(e) => {
        if (e.target === e.currentTarget) setQueueOpen(false);
      }}
    >
      <aside className="lounge-drawer queue-drawer">
        <div className="lounge-head">
          <div className="lounge-title-wrap">
            <ListIcon />
            <div>
              <h2>Up Next</h2>
              <p className="lounge-sub">
                {upcomingTracks.length
                  ? `${upcomingTracks.length} upcoming track${upcomingTracks.length > 1 ? "s" : ""}`
                  : "Auto-recommendations ready"}
              </p>
            </div>
          </div>
          <button
            className="lounge-close"
            type="button"
            aria-label="Close Queue"
            onClick={() => setQueueOpen(false)}
          >
            <CloseIcon />
          </button>
        </div>

        {current && (
          <div className="queue-now">
            <div className="queue-sec-label">
              <span>Now playing</span>
              {qualityBadge && (
                <span className={`quality-pill${qualityBadge.hifi ? " hifi" : ""}`}>
                  {qualityBadge.label}
                </span>
              )}
            </div>
            <div className="queue-now-card">
              {current.thumbnail ? (
                <img src={current.thumbnail} alt="" className="queue-art" />
              ) : (
                <div className="queue-art placeholder">
                  <MusicNoteIcon />
                </div>
              )}
              <div className="queue-meta">
                <strong>{current.title}</strong>
                <span>{current.artist}</span>
              </div>
              {current.duration > 0 && <span className="queue-dur">{fmtTime(current.duration)}</span>}
            </div>
          </div>
        )}

        <div className="queue-toolbar">
          <span className="queue-sec-label">Queue</span>
          <div className="queue-toolbar-actions">
            {current && (
              <button
                type="button"
                className="queue-mini-btn"
                disabled={refreshing}
                onClick={async () => {
                  setRefreshing(true);
                  await refreshRecommendations();
                  setRefreshing(false);
                }}
              >
                {refreshing ? "Refreshing…" : "Refresh Mix"}
              </button>
            )}
            {upcomingTracks.length > 0 && (
              <button type="button" className="queue-mini-btn danger" onClick={clearQueue}>
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="queue-list">
          {upcomingTracks.length === 0 ? (
            <div className="lounge-empty">
              <MusicNoteIcon />
              <p>Queue is empty</p>
              <span>Use &ldquo;Play next&rdquo; or &ldquo;Add to queue&rdquo; on any song, or hit Refresh Mix.</span>
            </div>
          ) : (
            upcomingTracks.map((track, idx) => (
              <div key={`${track.id}-${idx}`} className="queue-row">
                <button
                  type="button"
                  className="queue-row-main"
                  onClick={() => playQueuedTrack(idx)}
                  title={`Play ${track.title}`}
                >
                  <div className="queue-art-wrap">
                    {track.thumbnail ? (
                      <img src={track.thumbnail} alt="" className="queue-art" />
                    ) : (
                      <div className="queue-art placeholder">
                        <MusicNoteIcon />
                      </div>
                    )}
                    <span className="queue-art-play" aria-hidden="true">
                      <PlayIcon />
                    </span>
                  </div>
                  <div className="queue-meta">
                    <strong>{track.title}</strong>
                    <span>{track.artist}</span>
                  </div>
                </button>
                <div className="queue-row-actions">
                  <button
                    type="button"
                    className="queue-act-btn"
                    aria-label="Move up"
                    title="Move up"
                    disabled={idx === 0}
                    onClick={() => moveInQueue(idx, idx - 1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="queue-act-btn"
                    aria-label="Move down"
                    title="Move down"
                    disabled={idx === upcomingTracks.length - 1}
                    onClick={() => moveInQueue(idx, idx + 1)}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="queue-act-btn danger"
                    aria-label="Remove from queue"
                    title="Remove"
                    onClick={() => removeFromQueue(idx)}
                  >
                    <TrashIcon />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
