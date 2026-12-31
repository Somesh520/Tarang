"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { useTarang } from "@/context/TarangContext";
import { buildJournalOnRepeat } from "@/lib/taste";
import { AuthorIcon, BrandIcon, DownloadIcon, FeedbackIcon, HeartIcon, HomeIcon, InstagramIcon, JamIcon, LibraryIcon, PlusIcon, SearchIcon } from "./Icons";

export function Sidebar() {
  const { view, setView, store, sidebarOpen, setSidebarOpen, regionCode, regionName, openNewPlaylistModal, openJamModal } = useTarang();
  const onRepeatCount = useMemo(
    () => buildJournalOnRepeat(store.journal, store.liked, 25).length,
    [store.journal, store.liked],
  );

  return (
    <aside className={`sidebar${sidebarOpen ? " open" : ""}`} id="sidebar">
      <a
        className="brand"
        href="/"
        aria-label="Tarang home"
        onClick={(e) => {
          e.preventDefault();
          setView("home");
        }}
      >
        <span className="mark">
          <BrandIcon />
        </span>
        <span className="brand-word">
          Tarang
          {regionCode && (
            <sup className="brand-region" title={`Region: ${regionName || regionCode}`}>
              {regionCode}
            </sup>
          )}
        </span>
      </a>

      <nav className="side-nav" aria-label="Main">
        <button className={`nav-item${view === "home" ? " active" : ""}`} onClick={() => setView("home")}>
          <HomeIcon />
          <span>Home</span>
        </button>
        <button className={`nav-item${view === "search" ? " active" : ""}`} onClick={() => setView("search")}>
          <SearchIcon />
          <span>Search</span>
        </button>
        <button
          className={`nav-item${view === "library" || view === "liked" || view === "playlist" ? " active" : ""}`}
          onClick={() => setView("library")}
        >
          <LibraryIcon />
          <span>Your library</span>
        </button>
        <button className={`nav-item${view === "downloads" ? " active" : ""}`} onClick={() => setView("downloads")}>
          <DownloadIcon />
          <span>Downloaded</span>
        </button>
        <Link className="nav-item" href="/instagram" onClick={() => setSidebarOpen(false)}>
          <InstagramIcon />
          <span>Reels Downloader</span>
        </Link>
        <button
          className="nav-item"
          id="sideJamBtn"
          type="button"
          onClick={() => {
            setSidebarOpen(false);
            openJamModal();
          }}
        >
          <JamIcon />
          <span>Jam</span>
        </button>
        <button className={`nav-item${view === "feedback" ? " active" : ""}`} type="button" onClick={() => setView("feedback")}>
          <FeedbackIcon />
          <span>Suggest / Bugs</span>
        </button>
        <button
          className={`nav-item nav-item-support${view === "support" ? " active" : ""}`}
          type="button"
          onClick={() => setView("support")}
        >
          <HeartIcon filled />
          <span>Support Server</span>
          <span className="nav-support-pill">★</span>
        </button>
      </nav>

      <div className="side-sep" />

      <div className="side-head">
        <span>Playlists</span>
        <button
          className="icon-btn sm"
          id="newPlaylistBtn"
          title="New playlist"
          aria-label="New playlist"
          onClick={() => openNewPlaylistModal(null)}
        >
          <PlusIcon />
        </button>
      </div>

      <div className="playlist-list" id="playlistList">
        {onRepeatCount > 0 && (
          <button
            className={`pl-item${view === "on-repeat" ? " active" : ""}`}
            title="Auto playlist from your listening journal"
            onClick={() => setView("on-repeat")}
          >
            <span className="art" style={{ background: "linear-gradient(145deg,#2b3516,#12151a)", display: "grid", placeItems: "center", color: "var(--accent)", fontSize: 10, fontWeight: 800 }}>
              ★
            </span>
            <span>On Repeat</span>
            <span className="pl-side-auto">AUTO</span>
          </button>
        )}
        {!store.playlists.length && !onRepeatCount ? (
          <p className="pl-empty">
            No playlists yet.
            <br />
            Create one from any track&apos;s menu.
          </p>
        ) : (
          store.playlists.map((pl) => (
            <button
              key={pl.id}
              className="pl-item"
              title={pl.name}
              onClick={() => setView("playlist", { id: pl.id })}
            >
              <span className="art">{pl.tracks.length ? <img src={pl.tracks[0].thumbnail} alt="" /> : null}</span>
              <span>{pl.name}</span>
            </button>
          ))
        )}
      </div>

      <div className="side-foot">
        <button className={`nav-item${view === "author" ? " active" : ""}`} type="button" onClick={() => setView("author")}>
          <AuthorIcon />
          <span>Author &amp; Legal</span>
        </button>
      </div>
    </aside>
  );
}
