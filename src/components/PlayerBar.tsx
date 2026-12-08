"use client";

import React from "react";
import { useTarang } from "@/context/TarangContext";
import { fmtTime, formatAudioQuality } from "@/lib/store";
import {
  DownloadIcon,
  HeartIcon,
  JournalIcon,
  ListIcon,
  MicIcon,
  MusicNoteIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PlaylistAddIcon,
  PrevIcon,
  RepeatIcon,
  ShuffleIcon,
  VolumeIcon,
  CheckIcon,
} from "./Icons";

export function PlayerBar() {
  const {
    store,
    current,
    audioQuality,
    loadingTrack,
    isPlaying,
    currentTime,
    duration,
    bufferedPct,
    activeDownloads,
    openLyrics,
    queueOpen,
    setQueueOpen,
    toggleLike,
    openAddToPlaylistModal,
    downloadTrack,
    removeDownload,
    toggleShuffle,
    prevTrack,
    togglePlay,
    nextTrack,
    toggleRepeat,
    seekToRatio,
    commitSeek,
    toggleMute,
    setVolume,
    setView,
    mainRef,
  } = useTarang();

  const liked = current ? Boolean(store.liked[current.id]) : false;
  const isDl = current ? Boolean(store.downloads[current.id]) : false;
  const isBusy = current ? activeDownloads.has(current.id) : false;

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const volPct = Math.round((store.muted ? 0 : store.volume) * 100);
  const qualityBadge = formatAudioQuality(audioQuality);

  return (
    <footer className="player" id="player">
      <div
        className="now"
        id="nowBlock"
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          if (current) openLyrics(true, false);
        }}
      >
        <div className="cover" id="pCover">
          {current?.thumbnail ? <img src={current.thumbnail} alt="" /> : <MusicNoteIcon />}
        </div>
        <div className="meta">
          <div className="t" id="pTitle" title={current?.title || ""}>
            {current?.title || "Nothing playing"}
          </div>
          <div className="a" id="pArtist">
            {current?.artist || "Pick something to start"}
          </div>
        </div>
        <button
          className={`icon-btn heart${liked ? " liked" : ""}`}
          id="likeBtn"
          title="Like"
          aria-label="Like"
          onClick={() => toggleLike()}
        >
          <HeartIcon filled={liked} />
        </button>
        <button
          className="icon-btn"
          id="playlistBtn"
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
          id="downloadBtn"
          title={isBusy ? "Downloading…" : isDl ? "Downloaded (click to remove)" : "Download for offline"}
          aria-label="Download for offline"
          onClick={() => {
            if (!current) return;
            if (isDl) void removeDownload(current);
            else void downloadTrack(current);
          }}
        >
          {isBusy ? <span className="toast-spinner" /> : isDl ? <CheckIcon /> : <DownloadIcon />}
        </button>
      </div>

      <div className="center">
        <div className="controls">
          <button
            className={`icon-btn${store.shuffle ? " active" : ""}`}
            id="shuffleBtn"
            title="Shuffle"
            aria-label="Shuffle"
            onClick={toggleShuffle}
          >
            <ShuffleIcon />
          </button>
          <button className="icon-btn" id="prevBtn" title="Previous" aria-label="Previous" onClick={prevTrack}>
            <PrevIcon />
          </button>
          <button
            className={`play-btn${loadingTrack ? " loading" : ""}`}
            id="playBtn"
            title="Play"
            aria-label={isPlaying ? "Pause" : "Play"}
            onClick={togglePlay}
          >
            {isPlaying ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button className="icon-btn" id="nextBtn" title="Next" aria-label="Next" onClick={() => void nextTrack(false)}>
            <NextIcon />
          </button>
          <button
            className={`icon-btn${store.repeat !== "off" ? " active" : ""}${store.repeat === "one" ? " one-mode" : ""}`}
            id="repeatBtn"
            title="Repeat"
            aria-label={store.repeat === "off" ? "Repeat off" : "Repeat this track"}
            onClick={toggleRepeat}
          >
            <RepeatIcon />
            <span className="one" id="repeatOne">
              1
            </span>
          </button>
        </div>

        <div className="seek-row">
          <span className="time" id="tCur">
            {fmtTime(currentTime)}
          </span>
          <div className="range-wrap">
            <input
              className="range"
              type="range"
              id="seek"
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
            <div className="range-buffer" id="seekBuffer" style={{ width: `${bufferedPct}%` }} />
          </div>
          <span className="time" id="tDur">
            {fmtTime(duration)}
          </span>
        </div>
      </div>

      <div className="player-right">
        {qualityBadge && (
          <span
            className={`quality-pill${qualityBadge.hifi ? " hifi" : ""}`}
            id="audioQualityBadge"
            title={qualityBadge.title}
          >
            {qualityBadge.label}
          </span>
        )}
        <button
          className={`icon-btn${store.muted || store.volume === 0 ? " active" : ""}`}
          id="volBtn"
          title="Mute"
          aria-label="Mute"
          onClick={toggleMute}
        >
          <VolumeIcon muted={store.muted || store.volume === 0} />
        </button>
        <input
          className="range vol"
          type="range"
          id="vol"
          min="0"
          max="100"
          aria-label="Volume"
          value={volPct}
          style={{ "--pct": `${volPct}%` } as React.CSSProperties}
          onChange={(e) => setVolume(Number(e.target.value) / 100)}
        />
        <button
          className={`icon-btn${queueOpen ? " active" : ""}`}
          id="queueBtn"
          title="Upcoming queue"
          aria-label="Upcoming queue"
          aria-expanded={queueOpen}
          onClick={() => setQueueOpen(!queueOpen)}
        >
          <ListIcon />
        </button>
        <button
          className="icon-btn"
          id="lyricsBtn"
          title="Now playing"
          aria-label="Lyrics"
          onClick={() => openLyrics(true, false)}
        >
          <MicIcon />
        </button>
        <button
          className="icon-btn"
          id="journalBtn"
          title="Listening journal"
          aria-label="Listening journal"
          onClick={() => {
            setView("library");
            requestAnimationFrame(() => {
              mainRef.current?.querySelector("#journalSection")?.scrollIntoView({ behavior: "smooth", block: "start" });
            });
          }}
        >
          <JournalIcon />
        </button>
      </div>
    </footer>
  );
}
