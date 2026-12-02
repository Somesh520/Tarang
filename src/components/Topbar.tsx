"use client";

import React, { useEffect, useRef } from "react";
import { useTarang } from "@/context/TarangContext";
import { InstallIcon, JamIcon, MenuIcon, SearchIcon } from "./Icons";

export function Topbar() {
  const {
    searchQuery,
    setSearchQuery,
    runSearch,
    searchInputRef,
    setSidebarOpen,
    presenceText,
    presenceState,
    jamState,
    openJamModal,
    installVisible,
    handleInstallClick,
  } = useTarang();

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const handleInput = (val: string) => {
    setSearchQuery(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const trimmed = val.trim();
    if (trimmed.length < 2) return;
    debounceRef.current = setTimeout(() => {
      void runSearch(trimmed);
    }, 420);
  };

  return (
    <header className="topbar">
      <button
        className="icon-btn menu-btn"
        id="menuBtn"
        aria-label="Menu"
        onClick={(e) => {
          e.stopPropagation();
          setSidebarOpen((v) => !v);
        }}
      >
        <MenuIcon />
      </button>

      <label className="searchbox" htmlFor="searchInput">
        <SearchIcon />
        <input
          ref={searchInputRef}
          id="searchInput"
          type="search"
          placeholder="Search songs, artists, soundtracks"
          autoComplete="off"
          spellCheck={false}
          value={searchQuery}
          onChange={(e) => handleInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              if (debounceRef.current) clearTimeout(debounceRef.current);
              void runSearch(searchQuery);
            }
          }}
        />
        <kbd>⌘K</kbd>
      </label>

      <div className="top-right">
        <div
          className="presence-status"
          role="status"
          aria-live="polite"
          data-state={presenceState}
          title="Visitors who checked in during the last minute"
        >
          <span className="presence-dot" aria-hidden="true" />
          <span id="presenceCount">{presenceText}</span>
        </div>

        <button
          className={`jam-btn${jamState.active ? " live" : ""}`}
          id="jamBtn"
          type="button"
          aria-label="Start or join a Jam"
          onClick={openJamModal}
        >
          <JamIcon />
          <span id="jamBtnText">
            {jamState.active ? `Jam · ${jamState.code} (${jamState.members.length || 1})` : "Jam"}
          </span>
        </button>

        {installVisible && (
          <button className="install-app" id="installAppBtn" type="button" aria-label="Install Tarang" onClick={handleInstallClick}>
            <InstallIcon />
            <span>Install</span>
          </button>
        )}
      </div>
    </header>
  );
}
