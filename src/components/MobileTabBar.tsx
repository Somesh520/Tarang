"use client";

import React, { useEffect, useState } from "react";
import { useTarang } from "@/context/TarangContext";
import {
  AuthorIcon,
  CloseIcon,
  DownloadIcon,
  FeedbackIcon,
  HeartIcon,
  HomeIcon,
  JamIcon,
  JournalIcon,
  LibraryIcon,
  MoreIcon,
  PlusIcon,
  SearchIcon,
} from "./Icons";

export function MobileTabBar() {
  const {
    view,
    setView,
    searchInputRef,
    openNewPlaylistModal,
    openJamModal,
    mainRef,
    regionCode,
    regionName,
  } = useTarang();
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    if (!moreOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [moreOpen]);

  const libraryActive = view === "library" || view === "liked" || view === "playlist";
  const moreActive = moreOpen || view === "support" || view === "feedback" || view === "author";

  const go = (next: Parameters<typeof setView>[0]) => {
    setMoreOpen(false);
    setView(next);
  };

  return (
    <>
      {moreOpen && (
        <>
          <div className="mobile-more-backdrop" onClick={() => setMoreOpen(false)} aria-hidden="true" />
          <div className="mobile-more-sheet" role="dialog" aria-label="More navigation">
            <div className="mobile-more-head">
              <span>
                Menu{regionCode ? ` · ${regionName || regionCode}` : ""}
              </span>
              <button
                type="button"
                className="icon-btn sm"
                aria-label="Close menu"
                onClick={() => setMoreOpen(false)}
              >
                <CloseIcon />
              </button>
            </div>
            <div className="mobile-more-grid">
              <button
                type="button"
                className={`mobile-more-item highlight${view === "support" ? " active" : ""}`}
                onClick={() => go("support")}
              >
                <HeartIcon filled />
                <span>Support Server ★</span>
              </button>
              <button
                type="button"
                className="mobile-more-item"
                onClick={() => {
                  setMoreOpen(false);
                  openNewPlaylistModal(null);
                }}
              >
                <PlusIcon />
                <span>New Playlist</span>
              </button>
              <button
                type="button"
                className="mobile-more-item"
                onClick={() => {
                  setMoreOpen(false);
                  openJamModal();
                }}
              >
                <JamIcon />
                <span>Jam Session</span>
              </button>
              <button
                type="button"
                className="mobile-more-item"
                onClick={() => {
                  setMoreOpen(false);
                  setView("library");
                  requestAnimationFrame(() => {
                    mainRef.current?.querySelector("#journalSection")?.scrollIntoView({ behavior: "smooth", block: "start" });
                  });
                }}
              >
                <JournalIcon />
                <span>Listening Journal</span>
              </button>
              <button
                type="button"
                className={`mobile-more-item${view === "feedback" ? " active" : ""}`}
                onClick={() => go("feedback")}
              >
                <FeedbackIcon />
                <span>Suggest / Bugs</span>
              </button>
              <button
                type="button"
                className={`mobile-more-item${view === "author" ? " active" : ""}`}
                onClick={() => go("author")}
              >
                <AuthorIcon />
                <span>Author &amp; Legal</span>
              </button>
            </div>
          </div>
        </>
      )}

      <nav className="mobile-tabs" aria-label="Mobile navigation">
        <button
          type="button"
          className={`mobile-tab${view === "home" && !moreOpen ? " active" : ""}`}
          onClick={() => go("home")}
        >
          <HomeIcon />
          <span>Home</span>
        </button>

        <button
          type="button"
          className={`mobile-tab${view === "search" && !moreOpen ? " active" : ""}`}
          onClick={() => {
            go("search");
            setTimeout(() => searchInputRef.current?.focus(), 40);
          }}
        >
          <SearchIcon />
          <span>Search</span>
        </button>

        <button
          type="button"
          className={`mobile-tab${libraryActive && !moreOpen ? " active" : ""}`}
          onClick={() => go("library")}
        >
          <LibraryIcon />
          <span>Library</span>
        </button>

        <button
          type="button"
          className={`mobile-tab${view === "downloads" && !moreOpen ? " active" : ""}`}
          onClick={() => go("downloads")}
        >
          <DownloadIcon />
          <span>Offline</span>
        </button>

        <button
          type="button"
          className={`mobile-tab${moreActive ? " active" : ""}`}
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen((v) => !v)}
        >
          <MoreIcon />
          <span>More</span>
        </button>
      </nav>
    </>
  );
}
