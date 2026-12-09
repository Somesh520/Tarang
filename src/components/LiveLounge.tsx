"use client";

import React, { useEffect, useRef, useState } from "react";
import { useTarang } from "@/context/TarangContext";
import { CloseIcon, JamIcon, MusicNoteIcon, PlayIcon } from "@/components/Icons";

function formatClock(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function LiveLounge() {
  const {
    loungeOpen,
    setLoungeOpen,
    loungeVisitorId,
    loungeName,
    setLoungeName,
    shareListening,
    setShareListening,
    loungeListeners,
    loungeMessages,
    sendLoungeMessage,
    presenceText,
    current,
    startTrack,
    jamState,
    joinJam,
  } = useTarang();

  const [tab, setTab] = useState<"chat" | "listeners">("chat");
  const [draft, setDraft] = useState("");
  const [attachTrack, setAttachTrack] = useState(false);
  const [attachJam, setAttachJam] = useState(false);
  const [sending, setSending] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(loungeName);
  const [vpStyle, setVpStyle] = useState<{ top: number; height: number } | null>(null);

  const feedRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!loungeOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLoungeOpen(false);
    };
    window.addEventListener("keydown", onKey);

    const vv = window.visualViewport;
    const syncViewport = () => {
      if (!vv) return;
      setVpStyle({ top: vv.offsetTop, height: vv.height });
      const el = feedRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    };
    if (vv) {
      syncViewport();
      vv.addEventListener("resize", syncViewport);
      vv.addEventListener("scroll", syncViewport);
    }

    return () => {
      window.removeEventListener("keydown", onKey);
      if (vv) {
        vv.removeEventListener("resize", syncViewport);
        vv.removeEventListener("scroll", syncViewport);
      }
      setVpStyle(null);
    };
  }, [loungeOpen, setLoungeOpen]);

  useEffect(() => {
    if (!loungeOpen || tab !== "chat") return;
    const el = feedRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [loungeOpen, tab, loungeMessages.length]);

  if (!loungeOpen) return null;

  const selfListener = loungeListeners.find((l) => l.id === loungeVisitorId);
  const displaySelfName = loungeName || selfListener?.name || "Listener";

  const commitName = () => {
    setLoungeName(nameInput);
    setEditingName(false);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    const hasJam = attachJam && jamState.active && Boolean(jamState.code);
    if (!draft.trim() && !(attachTrack && current) && !hasJam) return;
    setSending(true);
    const ok = await sendLoungeMessage(draft, attachTrack, hasJam);
    setSending(false);
    if (ok) {
      setDraft("");
      setAttachTrack(false);
      setAttachJam(false);
      inputRef.current?.focus();
    }
  };

  return (
    <div
      className="lounge-backdrop"
      style={vpStyle ? { top: vpStyle.top, height: vpStyle.height, bottom: "auto" } : undefined}
      role="dialog"
      aria-modal="true"
      aria-label="Live Lounge"
      onClick={(e) => {
        if (e.target === e.currentTarget) setLoungeOpen(false);
      }}
    >
      <aside className="lounge-drawer">
        <div className="lounge-head">
          <div className="lounge-title-wrap">
            <span className="presence-dot" aria-hidden="true" />
            <div>
              <h2>Live Lounge</h2>
              <p className="lounge-sub">{presenceText}</p>
            </div>
          </div>
          <button
            className="lounge-close"
            type="button"
            aria-label="Close Live Lounge"
            onClick={() => setLoungeOpen(false)}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="lounge-identity">
          {editingName ? (
            <form
              className="lounge-name-form"
              onSubmit={(e) => {
                e.preventDefault();
                commitName();
              }}
            >
              <input
                type="text"
                value={nameInput}
                maxLength={24}
                placeholder="Your nickname"
                autoFocus
                onChange={(e) => setNameInput(e.target.value)}
                onBlur={commitName}
              />
            </form>
          ) : (
            <button
              className="lounge-name-btn"
              type="button"
              title="Click to change your nickname"
              onClick={() => {
                setNameInput(displaySelfName);
                setEditingName(true);
              }}
            >
              <span className="lounge-avatar">{displaySelfName.charAt(0).toUpperCase()}</span>
              <span className="lounge-name-text">{displaySelfName}</span>
              <span className="lounge-edit-hint">Edit</span>
            </button>
          )}

          <button
            type="button"
            className={`lounge-share-pill${shareListening ? " on" : ""}`}
            aria-pressed={shareListening}
            title="Share what song you're currently playing with online listeners"
            onClick={() => setShareListening(!shareListening)}
          >
            {shareListening ? "Sharing song" : "Private"}
          </button>
        </div>

        <div className="lounge-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "chat"}
            className={`lounge-tab${tab === "chat" ? " active" : ""}`}
            onClick={() => setTab("chat")}
          >
            Chat
            {loungeMessages.length > 0 && <span className="lounge-tab-count">{loungeMessages.length}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "listeners"}
            className={`lounge-tab${tab === "listeners" ? " active" : ""}`}
            onClick={() => setTab("listeners")}
          >
            Listeners
            <span className="lounge-tab-count">{loungeListeners.length || 1}</span>
          </button>
        </div>

        {tab === "chat" ? (
          <>
            <div className="lounge-feed" ref={feedRef}>
              {loungeMessages.length === 0 ? (
                <div className="lounge-empty">
                  <MusicNoteIcon />
                  <p>No messages yet</p>
                  <span>Say hi to everyone online or drop the song you&apos;re vibing to.</span>
                </div>
              ) : (
                loungeMessages.map((msg) => {
                  const isSelf = msg.senderId === loungeVisitorId;
                  return (
                    <div key={msg.id} className={`lounge-msg${isSelf ? " self" : ""}`}>
                      <div className="lounge-msg-meta">
                        <span className="lounge-msg-author">
                          {msg.senderName}
                          {isSelf && <em>You</em>}
                        </span>
                        <span className="lounge-msg-time">{formatClock(msg.createdAt)}</span>
                      </div>
                      {msg.text && <p className="lounge-msg-text">{msg.text}</p>}
                      {msg.jamCode && (
                        <div className="lounge-jam-card">
                          <div className="lounge-jam-card-info">
                            <span className="jam-live-dot" aria-hidden="true" />
                            <div>
                              <strong>Jam · {msg.jamCode}</strong>
                              <span>Listen together in sync</span>
                            </div>
                          </div>
                          {jamState.active && jamState.code === msg.jamCode ? (
                            <span className="lounge-jam-joined">Joined</span>
                          ) : (
                            <button
                              type="button"
                              className="lounge-jam-join"
                              onClick={() => {
                                setLoungeOpen(false);
                                void joinJam(msg.jamCode!, loungeName || undefined);
                              }}
                            >
                              Join Jam
                            </button>
                          )}
                        </div>
                      )}
                      {msg.track && (
                        <button
                          type="button"
                          className="lounge-track-card"
                          onClick={() => void startTrack(msg.track!)}
                        >
                          {msg.track.thumbnail ? (
                            <img src={msg.track.thumbnail} alt="" className="lounge-track-art" />
                          ) : (
                            <div className="lounge-track-art placeholder">
                              <MusicNoteIcon />
                            </div>
                          )}
                          <div className="lounge-track-info">
                            <strong>{msg.track.title}</strong>
                            <span>{msg.track.artist}</span>
                          </div>
                          <span className="lounge-track-play" aria-hidden="true">
                            <PlayIcon />
                          </span>
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <form className="lounge-composer" onSubmit={handleSend}>
              {(current || (jamState.active && jamState.code)) && (
                <div className="lounge-attach-row">
                  {current && (
                    <button
                      type="button"
                      className={`lounge-attach-btn${attachTrack ? " active" : ""}`}
                      onClick={() => setAttachTrack((v) => !v)}
                      title={attachTrack ? "Remove attached song" : "Drop your current song in chat"}
                    >
                      <MusicNoteIcon />
                      <span>
                        {attachTrack ? `Attached: ${current.title}` : `Drop "${current.title}"`}
                      </span>
                    </button>
                  )}
                  {jamState.active && jamState.code && (
                    <button
                      type="button"
                      className={`lounge-attach-btn${attachJam ? " active" : ""}`}
                      onClick={() => setAttachJam((v) => !v)}
                      title={attachJam ? "Remove Jam invite" : "Share your active Jam room in chat"}
                    >
                      <JamIcon />
                      <span>
                        {attachJam ? `Jam attached: ${jamState.code}` : `Share Jam · ${jamState.code}`}
                      </span>
                    </button>
                  )}
                </div>
              )}
              <div className="lounge-input-row">
                <input
                  ref={inputRef}
                  type="text"
                  value={draft}
                  maxLength={240}
                  placeholder="Message online listeners…"
                  onChange={(e) => setDraft(e.target.value)}
                />
                <button
                  type="submit"
                  className="lounge-send-btn"
                  disabled={
                    sending ||
                    (!draft.trim() && !(attachTrack && current) && !(attachJam && jamState.active && jamState.code))
                  }
                >
                  {sending ? "…" : "Send"}
                </button>
              </div>
            </form>
          </>
        ) : (
          <div className="lounge-listeners">
            {loungeListeners.map((listener) => {
              const isSelf = listener.id === loungeVisitorId;
              return (
                <div key={listener.id} className="lounge-listener-row">
                  <div className="lounge-listener-top">
                    <span className="lounge-avatar">{listener.name.charAt(0).toUpperCase()}</span>
                    <div className="lounge-listener-meta">
                      <strong>
                        {listener.name}
                        {isSelf && <em>You</em>}
                      </strong>
                      <span>
                        {listener.track ? `Listening to ${listener.track.artist}` : "Browsing Tarang"}
                      </span>
                    </div>
                    {listener.jamCode && !isSelf && (
                      <button
                        type="button"
                        className="lounge-jam-join"
                        onClick={() => {
                          setLoungeOpen(false);
                          void joinJam(listener.jamCode!, loungeName || undefined);
                        }}
                      >
                        Join Jam
                      </button>
                    )}
                  </div>
                  {listener.track && (
                    <button
                      type="button"
                      className="lounge-track-card compact"
                      onClick={() => void startTrack(listener.track!)}
                    >
                      {listener.track.thumbnail ? (
                        <img src={listener.track.thumbnail} alt="" className="lounge-track-art" />
                      ) : (
                        <div className="lounge-track-art placeholder">
                          <MusicNoteIcon />
                        </div>
                      )}
                      <div className="lounge-track-info">
                        <strong>{listener.track.title}</strong>
                        <span>{listener.track.artist}</span>
                      </div>
                      <span className="lounge-track-play" aria-hidden="true">
                        <PlayIcon />
                      </span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </aside>
    </div>
  );
}
