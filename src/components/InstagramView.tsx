"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { BrandIcon, DownloadIcon, InstagramIcon } from "./Icons";

type ToastTone = "working" | "success" | "info" | "error";

type IgToast = {
  id: string;
  tone: ToastTone;
  title: string;
  subtitle?: string;
  sticky?: boolean;
};

type MediaKind = "merged" | "muxed" | "video" | "audio";

type DownloadOption = {
  id: string;
  label: string;
  sublabel: string;
  kind: MediaKind;
  ext: string;
  mime: string;
  width: number;
  height: number;
  fps: number;
  bitrateKbps: number;
  filesize: number;
  best?: boolean;
};

type InstagramInfo = {
  token: string;
  id: string;
  title: string;
  caption: string;
  uploader: string;
  duration: number;
  thumbnailUrl: string;
  sourceUrl: string;
  kind: "reel" | "post" | "tv";
  options: DownloadOption[];
  ffmpegAvailable: boolean;
};

type FilterKey = "all" | "complete" | "audio" | "video";

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "Auto size";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "";
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function badgeForKind(opt: DownloadOption): { text: string; tone: string } {
  if (opt.kind === "merged") return { text: "MERGED HD", tone: "best" };
  if (opt.kind === "muxed") return { text: "VIDEO + AUDIO", tone: "muxed" };
  if (opt.kind === "audio") return { text: opt.ext.toUpperCase(), tone: "audio" };
  return { text: "VIDEO ONLY", tone: "video" };
}

export function InstagramView() {
  const [urlInput, setUrlInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [info, setInfo] = useState<InstagramInfo | null>(null);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [busyText, setBusyText] = useState("");
  const [thumbBroken, setThumbBroken] = useState(false);
  const [toasts, setToasts] = useState<IgToast[]>([]);
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<IgToast, "id"> & { id?: string; durationMs?: number }): string => {
      const id = toast.id || `t_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const existingTimer = toastTimersRef.current.get(id);
      if (existingTimer) {
        clearTimeout(existingTimer);
        toastTimersRef.current.delete(id);
      }
      setToasts((prev) => {
        const nextItem: IgToast = {
          id,
          tone: toast.tone,
          title: toast.title,
          subtitle: toast.subtitle,
          sticky: toast.sticky,
        };
        const idx = prev.findIndex((t) => t.id === id);
        if (idx >= 0) {
          const copy = prev.slice();
          copy[idx] = nextItem;
          return copy;
        }
        return [...prev.slice(-3), nextItem];
      });
      if (!toast.sticky) {
        const ms = toast.durationMs ?? (toast.tone === "error" ? 4800 : 3400);
        const timer = setTimeout(() => {
          toastTimersRef.current.delete(id);
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, ms);
        toastTimersRef.current.set(id, timer);
      }
      return id;
    },
    [],
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const counts = useMemo(() => {
    const opts = info?.options ?? [];
    return {
      all: opts.length,
      complete: opts.filter((o) => o.kind === "merged" || o.kind === "muxed").length,
      audio: opts.filter((o) => o.kind === "audio").length,
      video: opts.filter((o) => o.kind === "video").length,
    };
  }, [info]);

  const visibleOptions = useMemo(() => {
    const opts = info?.options ?? [];
    if (filter === "complete") return opts.filter((o) => o.kind === "merged" || o.kind === "muxed");
    if (filter === "audio") return opts.filter((o) => o.kind === "audio");
    if (filter === "video") return opts.filter((o) => o.kind === "video");
    return opts;
  }, [info, filter]);

  const fetchFormats = async (raw?: string) => {
    const target = (raw ?? urlInput).trim();
    if (!target) {
      const msg = "Instagram Reel ya Post link paste karo pehle.";
      setErrorMsg(msg);
      pushToast({ tone: "error", title: "Link missing", subtitle: msg });
      return;
    }
    setLoading(true);
    setErrorMsg("");
    setThumbBroken(false);
    setFilter("all");
    const tid = pushToast({
      tone: "working",
      title: "Fetching reel options…",
      subtitle: "Reading public Instagram formats",
      sticky: true,
    });
    try {
      const res = await fetch("/api/instagram/info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: target }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data?.message || "Could not fetch download options for this link.";
        setInfo(null);
        setErrorMsg(msg);
        pushToast({ id: tid, tone: "error", title: "Fetch failed", subtitle: msg });
        return;
      }
      const next = data as InstagramInfo;
      setInfo(next);
      pushToast({
        id: tid,
        tone: "success",
        title: `Found ${next.options.length} quality options`,
        subtitle: `@${next.uploader.replace(/^@/, "")} · Ready to save`,
      });
    } catch {
      const msg = "Network error. Please try again.";
      setInfo(null);
      setErrorMsg(msg);
      pushToast({ id: tid, tone: "error", title: "Network error", subtitle: msg });
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void fetchFormats();
  };

  const handlePaste = async () => {
    setErrorMsg("");
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        const msg = "Clipboard empty hai — pehle Instagram link copy karo.";
        setErrorMsg(msg);
        pushToast({ tone: "info", title: "Clipboard empty", subtitle: msg });
        return;
      }
      setUrlInput(text);
      pushToast({ tone: "info", title: "Link pasted", subtitle: "Checking available qualities…" });
      void fetchFormats(text);
    } catch {
      const msg = "Clipboard permission nahi mili. Link manually paste karo.";
      setErrorMsg(msg);
      pushToast({ tone: "error", title: "Paste blocked", subtitle: msg });
    }
  };

  const triggerNativeDownload = (href: string) => {
    const link = document.createElement("a");
    link.href = href;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleDownload = async (opt: DownloadOption) => {
    if (!info || downloadingId) return;
    setErrorMsg("");

    // Direct streams (progressive H.264 MP4, M4A, raw VP9) bypass ffmpeg and download in ~1-2s.
    if (opt.kind !== "merged" && opt.ext !== "mp3") {
      setDownloadingId(opt.id);
      setBusyText("Starting...");
      pushToast({
        tone: "success",
        title: "Download started",
        subtitle: `${opt.label} · ${opt.ext.toUpperCase()}`,
      });
      triggerNativeDownload(
        `/api/instagram/download?token=${encodeURIComponent(info.token)}&format=${encodeURIComponent(opt.id)}`,
      );
      setTimeout(() => {
        setDownloadingId((cur) => (cur === opt.id ? null : cur));
        setBusyText("");
      }, 1800);
      return;
    }

    // Async background ffmpeg job for merged H.264 HD and MP3 so Cloudflare never times out with 502.
    setDownloadingId(opt.id);
    setBusyText("Starting...");
    const tid = pushToast({
      tone: "working",
      title: opt.ext === "mp3" ? "Converting MP3 audio…" : `Preparing ${opt.label}…`,
      subtitle: opt.ext === "mp3" ? "192 kbps MP3 encode" : "Converting to universal H.264 + AAC",
      sticky: true,
    });
    try {
      const prepRes = await fetch("/api/instagram/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: info.token, format: opt.id }),
      });
      const prep = await prepRes.json().catch(() => ({}));
      if (!prepRes.ok) {
        const msg = prep?.message || "Could not start conversion. Try Fast Direct (720p H.264).";
        setErrorMsg(msg);
        pushToast({ id: tid, tone: "error", title: "Could not start", subtitle: msg });
        return;
      }
      if (prep.status === "ready" && prep.downloadUrl) {
        pushToast({
          id: tid,
          tone: "success",
          title: "Ready! Downloading…",
          subtitle: `${opt.label}${prep.size ? ` · ${formatBytes(prep.size)}` : ""}`,
        });
        triggerNativeDownload(prep.downloadUrl);
        return;
      }
      const jobId = String(prep.jobId || "");
      if (!jobId) {
        const msg = "Could not start conversion job. Try Fast Direct (720p H.264).";
        setErrorMsg(msg);
        pushToast({ id: tid, tone: "error", title: "Conversion failed", subtitle: msg });
        return;
      }

      for (let i = 0; i < 90; i += 1) {
        await new Promise((r) => setTimeout(r, 1500));
        const stRes = await fetch(`/api/instagram/job?id=${encodeURIComponent(jobId)}`);
        const st = await stRes.json().catch(() => ({}));
        if (!stRes.ok) {
          const msg = st?.message || "Conversion expired. Please try again.";
          setErrorMsg(msg);
          pushToast({ id: tid, tone: "error", title: "Job expired", subtitle: msg });
          return;
        }
        if (st.status === "ready" && st.downloadUrl) {
          setBusyText("Downloading...");
          pushToast({
            id: tid,
            tone: "success",
            title: "HD ready! Saving file…",
            subtitle: `${opt.label}${st.size ? ` · ${formatBytes(st.size)}` : ""}`,
            durationMs: 4200,
          });
          triggerNativeDownload(st.downloadUrl);
          return;
        }
        if (st.status === "error") {
          const msg = st.error || "Conversion failed. Try Fast Direct (720p H.264).";
          setErrorMsg(msg);
          pushToast({ id: tid, tone: "error", title: "Conversion failed", subtitle: msg });
          return;
        }
        const secs = Number(st.elapsedSec || 0);
        setBusyText(secs > 0 ? `Converting ${secs}s...` : "Converting...");
        pushToast({
          id: tid,
          tone: "working",
          title: opt.ext === "mp3" ? `Converting MP3… ${secs}s` : `Preparing ${opt.label}… ${secs}s`,
          subtitle: "Universal H.264 + AAC · stays safe from timeouts",
          sticky: true,
        });
      }
      const timeoutMsg = "HD conversion took too long. Try Fast Direct (720p H.264) instead.";
      setErrorMsg(timeoutMsg);
      pushToast({ id: tid, tone: "error", title: "Timed out", subtitle: timeoutMsg });
    } catch {
      const netMsg = "Network error during conversion. Please try Fast Direct (720p H.264).";
      setErrorMsg(netMsg);
      pushToast({ id: tid, tone: "error", title: "Network error", subtitle: netMsg });
    } finally {
      setDownloadingId(null);
      setBusyText("");
    }
  };

  const bestOption = info?.options.find((o) => o.best) || info?.options[0] || null;
  const durText = info ? formatDuration(info.duration) : "";

  return (
    <div className="ig-page">
      <div className="author-standalone-bar">
        <Link href="/" className="brand" aria-label="Tarang home">
          <span className="mark">
            <BrandIcon />
          </span>
          <span className="brand-word">Tarang</span>
        </Link>
        <Link href="/" className="author-back-btn">
          ← Back to Tarang
        </Link>
      </div>

      <section className="ig-hero">
        <span className="ig-eyebrow">
          <InstagramIcon />
          <span>INSTAGRAM REELS DOWNLOADER</span>
        </span>
        <h1>
          Save Reels in <span className="serif">full quality.</span>
        </h1>
        <p>
          Public Instagram Reel, Post, ya TV link paste karo — HD video + audio, direct MP4, video-only, aur MP3/M4A audio ke saare options ek jagah.
        </p>

        <form className="ig-form" onSubmit={handleSubmit}>
          <div className="ig-input-wrap">
            <input
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://www.instagram.com/reel/..."
              aria-label="Instagram reel URL"
              className="ig-input"
            />
            {urlInput ? (
              <button
                type="button"
                className="ig-inline-btn"
                onClick={() => {
                  setUrlInput("");
                  setInfo(null);
                  setErrorMsg("");
                }}
              >
                Clear
              </button>
            ) : (
              <button type="button" className="ig-inline-btn" onClick={() => void handlePaste()}>
                Paste
              </button>
            )}
          </div>
          <button type="submit" className="ig-fetch-btn" disabled={loading}>
            {loading ? "Fetching..." : "Fetch Options"}
          </button>
        </form>

        <p className="ig-hint">
          Only public Instagram reels &amp; posts work · Zero server storage · Direct high-speed download
        </p>
      </section>

      {errorMsg && (
        <div className="ig-error" role="alert">
          <span>{errorMsg}</span>
        </div>
      )}

      {loading && (
        <div className="ig-skeleton-card" aria-live="polite">
          <div className="ig-skel-thumb" />
          <div className="ig-skel-lines">
            <div className="ig-skel-line lg" />
            <div className="ig-skel-line md" />
            <div className="ig-skel-line sm" />
            <div className="ig-skel-row" />
            <div className="ig-skel-row" />
          </div>
        </div>
      )}

      {!loading && info && (
        <section className="ig-result">
          <div className="ig-preview-card">
            <div className="ig-thumb-wrap">
              {info.thumbnailUrl && !thumbBroken ? (
                <img
                  src={info.thumbnailUrl}
                  alt={info.title}
                  className="ig-thumb"
                  onError={() => setThumbBroken(true)}
                />
              ) : (
                <div className="ig-thumb-fallback">
                  <InstagramIcon />
                </div>
              )}
              {durText && <span className="ig-dur-badge">{durText}</span>}
            </div>

            <div className="ig-meta">
              <div className="ig-meta-top">
                <span className="ig-kind-pill">{info.kind.toUpperCase()}</span>
                <span className="ig-uploader">@{info.uploader.replace(/^@/, "")}</span>
              </div>
              <h2>{info.title}</h2>
              {info.caption && info.caption !== info.title && <p className="ig-caption">{info.caption}</p>}

              <div className="ig-meta-actions">
                {bestOption && (
                  <button
                    type="button"
                    className="ig-quick-btn"
                    onClick={() => handleDownload(bestOption)}
                  >
                    <DownloadIcon />
                    <span>
                      {downloadingId === bestOption.id
                        ? busyText || "Preparing..."
                        : `Download Best (${bestOption.label})`}
                    </span>
                  </button>
                )}
                <a
                  href={info.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ig-source-link"
                >
                  Open on Instagram ↗
                </a>
              </div>
            </div>
          </div>

          <div className="ig-options-head">
            <h3>Available Qualities ({info.options.length})</h3>
            <div className="ig-filters" role="tablist" aria-label="Filter download options">
              {(
                [
                  { key: "all", label: `All (${counts.all})` },
                  { key: "complete", label: `Video + Audio (${counts.complete})` },
                  { key: "audio", label: `Audio (${counts.audio})` },
                  { key: "video", label: `Video Only (${counts.video})` },
                ] as Array<{ key: FilterKey; label: string }>
              )
                .filter((tab) => tab.key === "all" || counts[tab.key] > 0)
                .map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={filter === tab.key}
                    className={`ig-filter-chip${filter === tab.key ? " active" : ""}`}
                    onClick={() => setFilter(tab.key)}
                  >
                    {tab.label}
                  </button>
                ))}
            </div>
          </div>

          <div className="ig-options-list">
            {visibleOptions.map((opt) => {
              const badge = badgeForKind(opt);
              const isBusy = downloadingId === opt.id;
              return (
                <div key={opt.id} className={`ig-opt-row${opt.best ? " is-best" : ""}`}>
                  <div className="ig-opt-main">
                    <div className="ig-opt-title-line">
                      <span className="ig-opt-label">{opt.label}</span>
                      <span className={`ig-badge tone-${badge.tone}`}>{badge.text}</span>
                      {opt.best && <span className="ig-badge tone-star">BEST</span>}
                      {opt.kind === "muxed" && <span className="ig-badge tone-muxed">FAST</span>}
                    </div>
                    <div className="ig-opt-sub">
                      <span>{opt.sublabel}</span>
                      {opt.fps > 0 && <span>· {Math.round(opt.fps)} fps</span>}
                      {opt.bitrateKbps > 0 && <span>· {opt.bitrateKbps} kbps</span>}
                      <span>· {formatBytes(opt.filesize)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`ig-dl-btn${opt.best ? " primary" : ""}`}
                    disabled={Boolean(downloadingId) && downloadingId !== opt.id}
                    onClick={() => void handleDownload(opt)}
                  >
                    <DownloadIcon />
                    <span>{isBusy ? busyText || "Working..." : "Download"}</span>
                  </button>
                </div>
              );
            })}
          </div>
          {info.options.some((o) => o.kind === "merged" || o.ext === "mp3") && (
            <p className="ig-note">
              Merged HD options universal H.264 + AAC MP4 me convert hote hain (QuickTime, iPhone &amp; Android playable) — start hone me 4–12 seconds lag sakte hain.
            </p>
          )}
        </section>
      )}

      {toasts.length > 0 && (
        <div className="ig-toasts" aria-live="polite" aria-atomic="false">
          {toasts.map((t) => (
            <div key={t.id} className={`ig-toast tone-${t.tone}${t.sticky ? " is-sticky" : ""}`} role="status">
              <span className="ig-toast-icon" aria-hidden="true">
                {t.tone === "working" && <span className="ig-toast-spin" />}
                {t.tone === "success" && (
                  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4.5 10.5l3.7 3.7 7.3-8.2" />
                  </svg>
                )}
                {t.tone === "info" && (
                  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="10" cy="10" r="7.5" />
                    <path d="M10 9v4.5M10 6.2h.01" />
                  </svg>
                )}
                {t.tone === "error" && (
                  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10 6.5v4.5M10 14h.01" />
                    <circle cx="10" cy="10" r="7.5" />
                  </svg>
                )}
              </span>
              <div className="ig-toast-body">
                <strong>{t.title}</strong>
                {t.subtitle && <span>{t.subtitle}</span>}
              </div>
              <button
                type="button"
                className="ig-toast-close"
                aria-label="Dismiss notification"
                onClick={() => dismissToast(t.id)}
              >
                ×
              </button>
              <span className="ig-toast-bar" aria-hidden="true" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
