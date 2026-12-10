"use client";

import React, { useEffect, useRef } from "react";
import { useTarang } from "@/context/TarangContext";
import { fmtTime, formatAudioQuality } from "@/lib/store";
import {
  CheckIcon,
  CloseIcon,
  DownloadIcon,
  HeartIcon,
  MicIcon,
  MissingLyricsCat,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PlaylistAddIcon,
  PrevIcon,
  RepeatIcon,
  ShareIcon,
  ShuffleIcon,
} from "./Icons";

export function LyricsStage() {
  const {
    store,
    current,
    audioQuality,
    isPlaying,
    currentTime,
    duration,
    activeDownloads,
    lyricsOpen,
    stageLyricsVisible,
    openLyrics,
    toggleStageLyrics,
    lyricsMeta,
    lyricsData,
    lyricsLines,
    lyricsTimings,
    activeLyricIndex,
    activeWordIndex,
    lyricOffset,
    shiftLyricOffset,
    toggleShuffle,
    prevTrack,
    togglePlay,
    shareTrack,
    nextTrack,
    toggleRepeat,
    toggleLike,
    openAddToPlaylistModal,
    downloadTrack,
    removeDownload,
    seekToRatio,
    commitSeek,
    seekToTime,
  } = useTarang();

  const lyricsBodyRef = useRef<HTMLDivElement | null>(null);
  const pauseScrollUntilRef = useRef(0);

  useEffect(() => {
    if (!lyricsOpen || !stageLyricsVisible || activeLyricIndex < 0) return;
    if (Date.now() < pauseScrollUntilRef.current) return;
    const container = lyricsBodyRef.current;
    if (!container) return;
    const node = container.querySelector<HTMLElement>(`[data-ly="${activeLyricIndex}"]`);
    if (!node) return;
    const target = node.offsetTop - container.clientHeight * 0.42 + node.offsetHeight / 2;
    container.scrollTo({ top: Math.max(0, target), behavior: "smooth" });
  }, [activeLyricIndex, lyricsOpen, stageLyricsVisible]);

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const liked = current ? Boolean(store.liked[current.id]) : false;
  const isDl = current ? Boolean(store.downloads[current.id]) : false;
  const isBusy = current ? activeDownloads.has(current.id) : false;
  const isEmptyLyrics = Boolean(lyricsData && !lyricsData.found);
  const qualityBadge = formatAudioQuality(audioQuality);

  const plainLines =
    lyricsData && lyricsData.found && !lyricsData.synced
      ? String(lyricsData.plain || "")
          .split(/\n+/)
          .map((l) => l.trim())
          .filter(Boolean)
      : [];

  return (
    <section
      className={`stage${lyricsOpen ? " open" : ""}${stageLyricsVisible ? " with-lyrics" : ""}${isPlaying ? " is-playing" : ""}`}
      id="lyricsPanel"
      aria-hidden={!lyricsOpen}
      style={current?.thumbnail ? ({ "--art": `url("${current.thumbnail}")` } as React.CSSProperties) : undefined}
    >
      <div className="stage-bg" id="lyArt" />
      <div className="stage-tint" />

      <div className="stage-top-actions">
        <button
          type="button"
          className={`stage-lyrics-btn${stageLyricsVisible ? " active" : ""}`}
          id="stageLyricsToggle"
          aria-pressed={stageLyricsVisible}
          aria-label={stageLyricsVisible ? "Hide lyrics" : "Show lyrics"}
          onClick={toggleStageLyrics}
        >
          <MicIcon />
          <span>{stageLyricsVisible ? "Hide Lyrics" : "Lyrics"}</span>
        </button>
        <button className="stage-close" id="closeLyrics" aria-label="Close now playing view" onClick={() => openLyrics(false)}>
          <CloseIcon />
        </button>
      </div>

      <div className="stage-inner">
        <div className="stage-left">
          <div className="stage-artwork">
            <img className="stage-cover" id="lyCover" src={current?.thumbnail || ""} alt="" />
          </div>
          <div className="stage-meta">
            <h3 id="lyTitle">{current?.title || "Lyrics"}</h3>
            <p id="lyricsMeta">{stageLyricsVisible ? lyricsMeta : current?.artist || "Nothing playing"}</p>
            {qualityBadge && (
              <span className={`quality-pill stage-quality${qualityBadge.hifi ? " hifi" : ""}`} title={qualityBadge.title}>
                {qualityBadge.fullLabel}
              </span>
            )}
          </div>

          <div className="stage-transport">
            <input
              className="range"
              id="stageSeek"
              type="range"
              min="0"
              max="1000"
              step="1"
              aria-label="Seek"
              value={Math.round(pct * 10)}
              style={{ "--pct": `${pct}%` } as React.CSSProperties}
              onChange={(e) => {
                seekToRatio(Number(e.target.value) / 1000);
                commitSeek();
              }}
              onInput={(e) => seekToRatio(Number((e.target as HTMLInputElement).value) / 1000)}
            />
            <div className="stage-times">
              <span id="stageCur">{fmtTime(currentTime)}</span>
              <span id="stageDur">{fmtTime(duration)}</span>
            </div>
          </div>

          <div className="stage-controls">
            <button
              className={`icon-btn stage-mode${store.shuffle ? " active" : ""}`}
              id="stageShuffle"
              aria-label="Shuffle"
              onClick={toggleShuffle}
            >
              <ShuffleIcon />
            </button>
            <button className="icon-btn" id="stagePrev" aria-label="Previous" onClick={prevTrack}>
              <PrevIcon />
            </button>
            <button className="stage-play" id="stagePlay" aria-label="Play or pause" onClick={togglePlay}>
              {isPlaying ? <PauseIcon /> : <PlayIcon />}
            </button>
            <button className="icon-btn" id="stageNext" aria-label="Next" onClick={() => void nextTrack(false)}>
              <NextIcon />
            </button>
            <button
              className={`icon-btn stage-mode${store.repeat !== "off" ? " active" : ""}`}
              id="stageRepeat"
              aria-label="Repeat"
              onClick={toggleRepeat}
            >
              <RepeatIcon />
            </button>
          </div>

          <div className="stage-sub-actions">
            <button
              className={`icon-btn heart${liked ? " liked" : ""}`}
              id="stageLike"
              title={liked ? "Remove from liked" : "Like"}
              aria-label="Like"
              onClick={() => toggleLike()}
            >
              <HeartIcon filled={liked} />
            </button>
            <button
              className="icon-btn"
              id="stagePlaylist"
              title="Add to playlist"
              aria-label="Add to playlist"
              onClick={() => {
                if (current) openAddToPlaylistModal(current);
              }}
            >
              <PlaylistAddIcon />
            </button>
            <button
              className={`icon-btn${isDl ? " active" : ""}${isBusy ? " downloading" : ""}`}
              id="stageDownload"
              title={isBusy ? "Downloading…" : isDl ? "Downloaded" : "Download for offline"}
              aria-label="Download for offline"
              onClick={() => {
                if (!current) return;
                if (isDl) void removeDownload(current);
                else void downloadTrack(current);
              }}
            >
              {isBusy ? <span className="toast-spinner" /> : isDl ? <CheckIcon /> : <DownloadIcon />}
            </button>
            <button
              className="icon-btn"
              id="stageShare"
              title="Share song link"
              aria-label="Share song link"
              onClick={() => {
                if (current) void shareTrack(current);
              }}
            >
              <ShareIcon />
            </button>
          </div>

          {stageLyricsVisible && lyricsData?.synced && lyricsLines.length > 0 && (
            <div className="ly-sync" role="group" aria-label="Lyric sync offset">
              <button className="ly-nudge" id="lyMinus" title="Lyrics earlier" onClick={() => shiftLyricOffset(-0.5)}>
                −
              </button>
              <button
                className={`ly-offset${Math.abs(lyricOffset) > 0.01 ? " on" : ""}`}
                id="lyOffset"
                title={Math.abs(lyricOffset) > 0.01 ? "Tap to reset sync" : "Shift lyrics in time"}
                onClick={() => shiftLyricOffset(0, true)}
              >
                {lyricOffset > 0 ? "+" : ""}
                {lyricOffset.toFixed(1)}s
              </button>
              <button className="ly-nudge" id="lyPlus" title="Lyrics later" onClick={() => shiftLyricOffset(0.5)}>
                +
              </button>
            </div>
          )}
        </div>

        <div className="stage-right">
          <div
            ref={lyricsBodyRef}
            className={`lyrics-body${isEmptyLyrics ? " lyric-empty" : ""}`}
            id="lyricsBody"
            onWheel={() => {
              pauseScrollUntilRef.current = Date.now() + 3500;
            }}
            onTouchMove={() => {
              pauseScrollUntilRef.current = Date.now() + 3500;
            }}
          >
            {!current ? (
              <p className="ly-empty">Play a track to see its lyrics.</p>
            ) : !lyricsData ? (
              <p className="ly-empty">Finding lyrics…</p>
            ) : isEmptyLyrics ? (
              <div className="ly-missing">
                <MissingLyricsCat />
                <p className="ly-missing-caption">No lyrics for this one yet</p>
                <p className="ly-missing-detail">Could not find lyrics for this track right now.</p>
                <p className="ly-missing-source">source · {lyricsData.source || "LRCLIB"}</p>
              </div>
            ) : lyricsData.synced && lyricsLines.length ? (
              <>
                {lyricsData.hint && <p className="ly-hint">{lyricsData.hint}</p>}
                {lyricsLines.map((line, i) => {
                  const dist = activeLyricIndex >= 0 ? Math.min(4, Math.abs(i - activeLyricIndex)) : 1;
                  return (
                    <button
                      key={`${i}-${line.t}`}
                      className={`ly-line${i === activeLyricIndex ? " active" : ""}${i < activeLyricIndex ? " past" : ""}`}
                      data-ly={i}
                      data-dist={dist}
                      style={{ "--dist": dist } as React.CSSProperties}
                      onClick={() => seekToTime(line.t)}
                    >
                      {(lyricsTimings[i] || []).map((word, wi) => (
                        <span
                          key={wi}
                          className={`ly-w${
                            i === activeLyricIndex && wi < activeWordIndex
                              ? " on"
                              : i === activeLyricIndex && wi === activeWordIndex
                                ? " now"
                                : ""
                          }`}
                        >
                          {word.text}
                        </span>
                      ))}
                    </button>
                  );
                })}
                <p className="ly-note">source · {lyricsData.source || "LRCLIB"} · tap a line to jump</p>
              </>
            ) : (
              <>
                {lyricsData.hint && <p className="ly-hint">{lyricsData.hint}</p>}
                {plainLines.map((line, i) => (
                  <p
                    key={i}
                    className="ly-line plain"
                    style={{ "--li": Math.min(i, 20) } as React.CSSProperties}
                  >
                    {line}
                  </p>
                ))}
                <p className="ly-note">source · {lyricsData.source || "LRCLIB"} · unsynced</p>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
