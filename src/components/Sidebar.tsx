"use client";

import React from "react";
import { useTarang } from "@/context/TarangContext";
import { fallbackThumbnailOnError } from "@/lib/store";
import { BrandIcon, DownloadIcon, HomeIcon, JamIcon, LibraryIcon, PlusIcon, SearchIcon } from "./Icons";

export function Sidebar() {
  const { view, setView, store, sidebarOpen, setSidebarOpen, openNewPlaylistModal, openJamModal } = useTarang();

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
        <span>Tarang</span>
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
        {!store.playlists.length ? (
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
              <span className="art">
                {pl.tracks.length ? (
                  <img
                    src={pl.tracks[0].thumbnail}
                    alt=""
                    onError={(e) => fallbackThumbnailOnError(e.currentTarget)}
                  />
                ) : null}
              </span>
              <span>{pl.name}</span>
            </button>
          ))
        )}
      </div>
    </aside>
  );
}
