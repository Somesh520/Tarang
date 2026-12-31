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

type QueueSnapshot = {
  active: number;
  waiting: number;
  maxActive: number;
  maxWaiting: number;
  avgSec: number;
};

type ActiveJobState = {
  jobId: string;
  optionId: string;
  label: string;
  status: "queued" | "processing" | "ready" | "error" | "cancelled";
  position: number;
  queueLength: number;
  activeJobs: number;
  etaSec: number;
  elapsedSec: number;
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
  const [queueSnap, setQueueSnap] = useState<QueueSnapshot | null>(null);
  const [activeJob, setActiveJob] = useState<ActiveJobState | null>(null);
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const pollRunRef = useRef(0);
  const activeToastIdRef = useRef<string | null>(null);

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
      pollRunRef.current += 1;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    const fetchSnap = async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const res = await fetch("/api/instagram/queue");
        if (!res.ok) return;
        const data = (await res.json()) as QueueSnapshot;
        if (alive && data) setQueueSnap(data);
      } catch {
        /* non-blocking */
      }
    };
    void fetchSnap();
    const timer = setInterval(() => void fetchSnap(), 5000);
    return () => {
      alive = false;
      clearInterval(timer);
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

  const cancelActiveJob = useCallback(
    async (silent = false) => {
      const currentJob = activeJob;
      pollRunRef.current += 1;
      setActiveJob(null);
      setDownloadingId(null);
      setBusyText("");
      const tid = activeToastIdRef.current;
      activeToastIdRef.current = null;
      if (currentJob?.jobId && currentJob.status === "queued") {
        await fetch("/api/instagram/cancel", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId: currentJob.jobId }),
        }).catch(() => {});
      }
      if (!silent) {
        if (tid) {
          pushToast({ id: tid, tone: "info", title: "Left queue", subtitle: "Queue spot released cleanly" });
        } else {
          pushToast({ tone: "info", title: "Left queue", subtitle: "Queue spot released cleanly" });
        }
      } else if (tid) {
        dismissToast(tid);
      }
    },
    [activeJob, dismissToast, pushToast],
  );

  const handleDownload = async (opt: DownloadOption) => {
    if (!info) return;
    if (downloadingId && activeJob?.status !== "queued") return;
    setErrorMsg("");

    // Direct streams (progressive H.264 MP4, M4A, raw VP9) bypass ffmpeg and download in ~1-2s.
    if (opt.kind !== "merged" && opt.ext !== "mp3") {
      if (activeJob?.status === "queued") {
        await cancelActiveJob(true);
      }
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

    // Async FIFO queued ffmpeg job for merged H.264 HD and MP3 so many users wait fairly with zero 502 timeouts.
    const runId = ++pollRunRef.current;
    setDownloadingId(opt.id);
    setBusyText("Joining queue...");
    const tid = pushToast({
      tone: "working",
      title: opt.ext === "mp3" ? "Joining MP3 queue…" : `Joining queue for ${opt.label}…`,
      subtitle: "Checking live server slot",
      sticky: true,
    });
    activeToastIdRef.current = tid;
    try {
      const prepRes = await fetch("/api/instagram/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: info.token, format: opt.id }),
      });
      const prep = await prepRes.json().catch(() => ({}));
      if (pollRunRef.current !== runId) return;
      if (!prepRes.ok) {
        const msg = prep?.message || "Could not start conversion. Try Fast Direct (720p H.264).";
        setErrorMsg(msg);
        pushToast({ id: tid, tone: "error", title: "Could not queue", subtitle: msg });
        setActiveJob(null);
        return;
      }
      if (prep.status === "ready" && prep.downloadUrl) {
        pushToast({
          id: tid,
          tone: "success",
          title: "Ready! Downloading…",
          subtitle: `${opt.label}${prep.size ? ` · ${formatBytes(prep.size)}` : ""}`,
        });
        setActiveJob(null);
        triggerNativeDownload(prep.downloadUrl);
        return;
      }
      const jobId = String(prep.jobId || "");
      if (!jobId) {
        const msg = "Could not start conversion job. Try Fast Direct (720p H.264).";
        setErrorMsg(msg);
        pushToast({ id: tid, tone: "error", title: "Queue failed", subtitle: msg });
        setActiveJob(null);
        return;
      }

      const initialPos = Number(prep.position || 0);
      const initialStatus = prep.status === "processing" ? "processing" : "queued";
      const initialEta = Number(prep.etaSec || 0);
      setActiveJob({
        jobId,
        optionId: opt.id,
        label: opt.label,
        status: initialStatus,
        position: initialPos,
        queueLength: Number(prep.queueLength || initialPos),
        activeJobs: Number(prep.activeJobs || 1),
        etaSec: initialEta,
        elapsedSec: 0,
      });
      setBusyText(initialStatus === "queued" ? `In queue #${initialPos || 1}` : "Converting...");
      pushToast({
        id: tid,
        tone: initialStatus === "queued" ? "info" : "working",
        title:
          initialStatus === "queued"
            ? initialPos <= 1
              ? "Next up in queue (#1)!"
              : `Joined queue at #${initialPos}`
            : `Preparing ${opt.label}…`,
        subtitle:
          initialStatus === "queued"
            ? `ETA ~${Math.max(2, initialEta)}s · You can leave anytime`
            : "Universal H.264 + AAC · stays safe from timeouts",
        sticky: true,
      });

      let lastPhase = `${initialStatus}:${initialPos}`;
      for (let i = 0; i < 180; i += 1) {
        await new Promise((r) => setTimeout(r, 1200));
        if (pollRunRef.current !== runId) return;
        const stRes = await fetch(`/api/instagram/job?id=${encodeURIComponent(jobId)}`);
        const st = await stRes.json().catch(() => ({}));
        if (pollRunRef.current !== runId) return;
        if (!stRes.ok) {
          const msg = st?.message || "Conversion expired. Please try again.";
          setErrorMsg(msg);
          setActiveJob(null);
          pushToast({ id: tid, tone: "error", title: "Job expired", subtitle: msg });
          return;
        }
        const stStatus = st.status as ActiveJobState["status"];
        const pos = Number(st.position || 0);
        const qLen = Number(st.queueLength || 0);
        const eta = Number(st.etaSec || 0);
        const secs = Number(st.elapsedSec || 0);

        setQueueSnap((prev) => ({
          active: Number(st.activeJobs ?? prev?.active ?? 0),
          waiting: qLen,
          maxActive: prev?.maxActive ?? 1,
          maxWaiting: prev?.maxWaiting ?? 20,
          avgSec: prev?.avgSec ?? 10,
        }));

        if (stStatus === "ready" && st.downloadUrl) {
          setActiveJob({
            jobId,
            optionId: opt.id,
            label: opt.label,
            status: "ready",
            position: 0,
            queueLength: qLen,
            activeJobs: Number(st.activeJobs || 0),
            etaSec: 0,
            elapsedSec: secs,
          });
          setBusyText("Downloading...");
          pushToast({
            id: tid,
            tone: "success",
            title: "HD ready! Saving file…",
            subtitle: `${opt.label}${st.size ? ` · ${formatBytes(st.size)}` : ""}`,
            durationMs: 4400,
          });
          triggerNativeDownload(st.downloadUrl);
          setTimeout(() => {
            if (pollRunRef.current === runId) setActiveJob(null);
          }, 2800);
          return;
        }
        if (stStatus === "error" || stStatus === "cancelled") {
          setActiveJob(null);
          if (stStatus === "error") {
            const msg = st.error || "Conversion failed. Try Fast Direct (720p H.264).";
            setErrorMsg(msg);
            pushToast({ id: tid, tone: "error", title: "Conversion failed", subtitle: msg });
          }
          return;
        }

        setActiveJob({
          jobId,
          optionId: opt.id,
          label: opt.label,
          status: stStatus,
          position: pos,
          queueLength: qLen,
          activeJobs: Number(st.activeJobs || 1),
          etaSec: eta,
          elapsedSec: secs,
        });

        const phase = `${stStatus}:${pos}`;
        if (stStatus === "queued") {
          setBusyText(pos <= 1 ? "Next up (#1)" : `Queue #${pos}`);
          pushToast({
            id: tid,
            tone: "info",
            title: pos <= 1 ? "You're next up (#1)!" : `Queue position #${pos}`,
            subtitle: `${qLen} waiting · ETA ~${Math.max(2, eta)}s`,
            sticky: true,
          });
        } else {
          setBusyText(secs > 0 ? `Converting ${secs}s...` : "Converting...");
          const justPromoted = lastPhase.startsWith("queued:");
          pushToast({
            id: tid,
            tone: "working",
            title: justPromoted
              ? `Your turn! Converting ${opt.label}…`
              : opt.ext === "mp3"
                ? `Converting MP3… ${secs}s`
                : `Preparing ${opt.label}… ${secs}s`,
            subtitle: `Universal H.264 + AAC · ETA ~${Math.max(2, eta)}s`,
            sticky: true,
          });
        }
        lastPhase = phase;
      }
      setActiveJob(null);
      const timeoutMsg = "HD conversion took too long. Try Fast Direct (720p H.264) instead.";
      setErrorMsg(timeoutMsg);
      pushToast({ id: tid, tone: "error", title: "Timed out", subtitle: timeoutMsg });
    } catch {
      if (pollRunRef.current !== runId) return;
      setActiveJob(null);
      const netMsg = "Network error during conversion. Please try Fast Direct (720p H.264).";
      setErrorMsg(netMsg);
      pushToast({ id: tid, tone: "error", title: "Network error", subtitle: netMsg });
    } finally {
      if (pollRunRef.current === runId) {
        activeToastIdRef.current = null;
        setDownloadingId(null);
        setBusyText("");
      }
    }
  };

  const fastDirectOption = info?.options.find((o) => o.kind === "muxed") || null;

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

        {queueSnap && (
          <div className={`ig-live-pill${queueSnap.active > 0 || queueSnap.waiting > 0 ? " busy" : " idle"}`}>
            <span className="ig-live-dot" aria-hidden="true" />
            {queueSnap.active === 0 && queueSnap.waiting === 0 ? (
              <span>Server Ready · Instant HD Slot Open</span>
            ) : (
              <span>
                {queueSnap.active} converting
                {queueSnap.waiting > 0 ? ` · ${queueSnap.waiting} in queue` : ""}
                {` · ~${queueSnap.avgSec}s avg`}
              </span>
            )}
          </div>
        )}
      </section>

      {activeJob && (
        <section className={`ig-queue-card state-${activeJob.status}`} aria-live="polite">
          <div className="ig-queue-top">
            <div className="ig-queue-badge">
              {activeJob.status === "queued" && `#${activeJob.position || 1} IN QUEUE`}
              {activeJob.status === "processing" && "CONVERTING NOW"}
              {activeJob.status === "ready" && "READY TO SAVE"}
            </div>
            <div className="ig-queue-metrics">
              {activeJob.etaSec > 0 && <span>ETA ~{activeJob.etaSec}s</span>}
              <span>{activeJob.elapsedSec}s elapsed</span>
            </div>
          </div>

          <div className="ig-queue-headline">
            {activeJob.status === "queued" && (
              <>
                <strong>
                  {activeJob.position <= 1
                    ? "You're next up! Hold tight…"
                    : `${Math.max(1, activeJob.position - 1)} ahead of you in line`}
                </strong>
                <span>{activeJob.label} · Auto-starts when slot frees up</span>
              </>
            )}
            {activeJob.status === "processing" && (
              <>
                <strong>Your turn! Preparing your HD download…</strong>
                <span>{activeJob.label} · Download starts automatically</span>
              </>
            )}
            {activeJob.status === "ready" && (
              <>
                <strong>All set! Saving your download…</strong>
                <span>{activeJob.label} · Ready for QuickTime, iPhone &amp; Android</span>
              </>
            )}
          </div>

          {activeJob.status === "queued" && (
            <div className="ig-slot-track" aria-label="Queue position visualizer">
              <span className="ig-slot active" title="Currently converting">
                ⚡
              </span>
              {Array.from({ length: Math.min(Math.max(activeJob.position, 1), 6) }).map((_, idx, arr) => {
                const slotNum = idx + 1;
                const isYou = slotNum === arr.length && activeJob.position <= 6;
                const isOverflowYou = idx === arr.length - 1 && activeJob.position > 6;
                return (
                  <React.Fragment key={slotNum}>
                    <span className="ig-slot-line" />
                    <span className={`ig-slot${isYou || isOverflowYou ? " you" : ""}`}>
                      {isOverflowYou ? `#${activeJob.position}` : isYou ? "YOU" : `#${slotNum}`}
                    </span>
                  </React.Fragment>
                );
              })}
            </div>
          )}

          <div className="ig-queue-bar">
            <div
              className="ig-queue-bar-fill"
              style={
                activeJob.status === "queued"
                  ? {
                      width: `${Math.max(16, Math.min(82, Math.round(100 / Math.max(1.2, activeJob.position + 0.4))))}%`,
                    }
                  : activeJob.status === "ready"
                    ? { width: "100%" }
                    : undefined
              }
            />
          </div>

          {activeJob.status === "queued" && (
            <div className="ig-queue-actions">
              {fastDirectOption && (
                <button
                  type="button"
                  className="ig-q-fast-btn"
                  onClick={() => void handleDownload(fastDirectOption)}
                >
                  Skip Wait · Get {fastDirectOption.label} Fast
                </button>
              )}
              <button
                type="button"
                className="ig-q-cancel-btn"
                onClick={() => void cancelActiveJob(false)}
              >
                Leave Queue
              </button>
            </div>
          )}
        </section>
      )}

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

          {counts.complete === 0 && counts.audio === 0 && counts.video > 0 && (
            <div className="ig-error" role="status">
              <span>
                Instagram restricted or muted the audio for this reel in this server region — only video streams are available from Instagram right now.
              </span>
            </div>
          )}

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
                    disabled={Boolean(downloadingId) && downloadingId !== opt.id && activeJob?.status !== "queued"}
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
              For universal QuickTime &amp; iPhone playback pick <strong>H.264 + AAC</strong>. Merged 1080p VP9 remux is ultra-lightweight and plays great on Android, Chrome &amp; VLC.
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
