"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { BrandIcon, DownloadIcon, InstagramIcon } from "./Icons";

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
  const [thumbBroken, setThumbBroken] = useState(false);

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
      setErrorMsg("Instagram Reel ya Post link paste karo pehle.");
      return;
    }
    setLoading(true);
    setErrorMsg("");
    setThumbBroken(false);
    setFilter("all");
    try {
      const res = await fetch("/api/instagram/info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: target }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setInfo(null);
        setErrorMsg(data?.message || "Could not fetch download options for this link.");
        return;
      }
      setInfo(data as InstagramInfo);
    } catch {
      setInfo(null);
      setErrorMsg("Network error. Please try again.");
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
        setErrorMsg("Clipboard empty hai — pehle Instagram link copy karo.");
        return;
      }
      setUrlInput(text);
      void fetchFormats(text);
    } catch {
      setErrorMsg("Clipboard permission nahi mili. Link manually paste karo.");
    }
  };

  const handleDownload = (opt: DownloadOption) => {
    if (!info) return;
    setDownloadingId(opt.id);
    setErrorMsg("");
    const href = `/api/instagram/download?token=${encodeURIComponent(info.token)}&format=${encodeURIComponent(opt.id)}`;
    const link = document.createElement("a");
    link.href = href;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
    const waitMs = opt.kind === "merged" || opt.ext === "mp3" ? 4000 : 1800;
    setTimeout(() => {
      setDownloadingId((cur) => (cur === opt.id ? null : cur));
    }, waitMs);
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
                        ? "Preparing..."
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
                    onClick={() => handleDownload(opt)}
                  >
                    <DownloadIcon />
                    <span>{isBusy ? (opt.kind === "merged" || opt.ext === "mp3" ? "Merging..." : "Starting...") : "Download"}</span>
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
    </div>
  );
}
