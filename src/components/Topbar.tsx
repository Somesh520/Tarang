"use client";

import React, { useEffect, useRef, useState } from "react";
import { useTarang } from "@/context/TarangContext";
import { ChatIcon, CloseIcon, InstallIcon, JamIcon, MenuIcon, SearchIcon } from "./Icons";

export function Topbar() {
  const {
    searchQuery,
    setSearchQuery,
    runSearch,
    searchInputRef,
    sidebarOpen,
    setSidebarOpen,
    sidebarCollapsed,
    setSidebarCollapsed,
    presenceText,
    presenceState,
    loungeOpen,
    setLoungeOpen,
    loungeUnread,
    regionCode,
    regionName,
    jamState,
    openJamModal,
    installVisible,
    handleInstallClick,
  } = useTarang();

  const [searchFocused, setSearchFocused] = useState(false);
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
      void runSearch(trimmed, false);
    }, 420);
  };

  return (
    <header className={`topbar${searchFocused ? " searching" : ""}`}>
      <button
        className="icon-btn menu-btn"
        id="menuBtn"
        type="button"
        title="Toggle sidebar"
        aria-label="Toggle sidebar"
        aria-pressed={sidebarOpen || sidebarCollapsed}
        onClick={(e) => {
          e.stopPropagation();
          if (window.innerWidth <= 900) {
            setSidebarOpen((v) => !v);
          } else {
            setSidebarCollapsed((v) => !v);
          }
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
          placeholder="Search songs, artists, or lyrics"
          autoComplete="off"
          spellCheck={false}
          value={searchQuery}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          onChange={(e) => handleInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              if (debounceRef.current) clearTimeout(debounceRef.current);
              void runSearch(searchQuery);
              e.currentTarget.blur();
            }
          }}
        />
        {(searchQuery || searchFocused) && (
          <button
            type="button"
            className="search-clear-btn"
            aria-label={searchQuery ? "Clear search" : "Close search"}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (debounceRef.current) clearTimeout(debounceRef.current);
              if (searchQuery) {
                setSearchQuery("");
              } else {
                searchInputRef.current?.blur();
                setSearchFocused(false);
              }
            }}
          >
            <CloseIcon />
          </button>
        )}
        <kbd>⌘K</kbd>
      </label>

      <div className="top-right">
        {regionCode && (
          <span
            className="topbar-region"
            title={`Trending region: ${regionName || regionCode}`}
            aria-label={`Region ${regionName || regionCode}`}
          >
            {regionCode}
          </span>
        )}
        <button
          id="presencePill"
          className={`presence-status${loungeOpen ? " active" : ""}${loungeUnread > 0 ? " has-unread" : ""}`}
          type="button"
          aria-live="polite"
          aria-expanded={loungeOpen}
          data-state={presenceState}
          title={loungeUnread > 0 ? `${loungeUnread} unread message${loungeUnread > 1 ? "s" : ""} in Live Lounge` : "Open Live Lounge — see who's listening & chat"}
          onClick={() => setLoungeOpen(!loungeOpen)}
        >
          <span className="presence-dot" aria-hidden="true" />
          <span id="presenceCount">{presenceText}</span>
          <span className="presence-chat-wrap" aria-hidden="true">
            <ChatIcon />
            {loungeUnread > 0 && (
              <span className="presence-unread" aria-label={`${loungeUnread} unread`}>
                {loungeUnread > 9 ? "9+" : loungeUnread}
              </span>
            )}
          </span>
        </button>

        <button
          className={`jam-btn${jamState.active ? " live" : ""}`}
          id="jamBtn"
          type="button"
          aria-label="Start or join a Jam"
          onClick={() => openJamModal()}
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
