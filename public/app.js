/* Tarang client — search, YouTube embeds, personalized radio, library, playlists. */

import { taste } from "./taste.js";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

document.addEventListener(
  "error",
  (event) => {
    const image = event.target;
    if (
      !(image instanceof HTMLImageElement) ||
      !image.src.includes("/maxresdefault.jpg") ||
      image.dataset.fallback
    ) {
      return;
    }
    image.dataset.fallback = "true";
    image.src = image.src.replace("/maxresdefault.jpg", "/hqdefault.jpg");
  },
  true,
);

const LS_KEY = "tarang.v1";

/* ------------------------------ persistence ------------------------------ */

const defaults = () => ({
  liked: {},
  playlists: [],
  downloads: {},
  recents: [],
  journal: [],
  lyricOffsets: {},
  volume: 0.9,
  repeat: "off",
  shuffle: false,
  muted: false,
});

function loadStore() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY) || "{}");
    const recents = Array.isArray(raw.recents) ? raw.recents : [];
    return {
      ...defaults(),
      ...raw,
      liked: raw.liked || {},
      playlists: raw.playlists || [],
      downloads: raw.downloads || {},
      recents,
      journal: Array.isArray(raw.journal) ? raw.journal : recents,
      repeat: raw.repeat === "one" ? "one" : "off",
    };
  } catch {
    return defaults();
  }
}

let store = loadStore();

const AUDIO_CACHE = "tarang-audio-v1";

function isDownloaded(id) {
  return Boolean(store.downloads && store.downloads[id]);
}

function downloadedTracks() {
  return Object.values(store.downloads || {}).filter(Boolean);
}

async function downloadTrack(track) {
  if (!track || !track.id) return;
  if (isDownloaded(track.id)) {
    toast(`Already downloaded “${track.title}”`);
    return;
  }
  toast(`Downloading “${track.title}”…`, "ok");
  const cacheKey = `/offline-audio/${encodeURIComponent(track.id)}`;
  const streamUrl = `/api/stream?id=${encodeURIComponent(track.id)}`;

  try {
    const response = await fetch(streamUrl);
    if (!response.ok) throw new Error(`Stream download failed (${response.status})`);
    const blob = await response.blob();
    if (!blob.size) throw new Error("Empty audio received");

    if ("caches" in window) {
      const cache = await caches.open(AUDIO_CACHE);
      const headers = new Headers(response.headers);
      if (!headers.get("content-type")) headers.set("content-type", "audio/webm");
      headers.set("content-length", String(blob.size));
      headers.set("accept-ranges", "bytes");
      headers.set("x-tarang-offline", "true");

      await cache.put(cacheKey, new Response(blob, {
        status: 200,
        statusText: "OK",
        headers,
      }));
    }

    store.downloads[track.id] = {
      ...track,
      downloadedAt: Date.now(),
      sizeBytes: blob.size,
    };
    saveStore();
    renderNow();
    if (state.view === "downloads") renderDownloads();
    else if (state.view === "library") renderLibrary();
    else if (state.view === "playlist") renderPlaylist(state.viewParams.id);
    toast(`Downloaded “${track.title}” for offline play`, "ok");
  } catch (error) {
    console.error("[offline] Download error:", error);
    toast(`Couldn't download: ${error.message || "Network error"}`, "err");
  }
}

async function removeDownload(track) {
  if (!track || !track.id) return;
  const cacheKey = `/offline-audio/${encodeURIComponent(track.id)}`;
  try {
    if ("caches" in window) {
      const cache = await caches.open(AUDIO_CACHE);
      await cache.delete(cacheKey);
    }
    delete store.downloads[track.id];
    saveStore();
    renderNow();
    if (state.view === "downloads") renderDownloads();
    else if (state.view === "library") renderLibrary();
    else if (state.view === "playlist") renderPlaylist(state.viewParams.id);
    toast(`Removed “${track.title}” from downloads`);
  } catch (error) {
    console.error("[offline] Remove error:", error);
  }
}

function saveStore() {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(store));
  } catch {
    /* private mode — run in memory */
  }
}

/* ------------------------------ state ------------------------------ */

const state = {
  view: "home",
  query: "",
  results: [],
  lists: new Map(),
  registry: new Map(),
  current: null,
  loading: false,
  viewParams: {},
};

const audio = $("#audio");
const view = $("#view");
const main = $("#main");

audio.volume = store.muted ? 0 : store.volume;
$("#vol").value = String(Math.round((store.muted ? 0 : store.volume) * 100));

/* ------------------------------ helpers ------------------------------ */

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

function fmtTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

async function api(path) {
  const res = await fetch(path, { headers: { Accept: "application/json" } });
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* non-json */
  }
  if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
}

function createPresenceId() {
  return globalThis.crypto?.randomUUID?.() || "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    return (char === "x" ? random : (random & 0x3) | 0x8).toString(16);
  });
}

function startPresenceTracking() {
  const status = $("#presenceCount");
  const statusContainer = status.parentElement;
  const storageKey = "tarang.presence.v1";
  let clientId;
  try {
    clientId = localStorage.getItem(storageKey);
    if (!clientId || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clientId)) {
      clientId = createPresenceId();
      localStorage.setItem(storageKey, clientId);
    }
  } catch {
    clientId = createPresenceId();
  }

  let requestPending = false;
  const updatePresence = async () => {
    if (document.visibilityState !== "visible" || requestPending) return;
    requestPending = true;
    try {
      const response = await fetch("/api/presence", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ id: clientId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || `Request failed (${response.status})`);
      if (!Number.isInteger(data.activeVisitors) || data.activeVisitors < 0) {
        throw new Error("The server returned an invalid visitor count.");
      }
      status.textContent = `${data.activeVisitors} online`;
      statusContainer.dataset.state = "available";
    } catch (error) {
      status.textContent = "Online count unavailable";
      statusContainer.dataset.state = "unavailable";
      console.error("[presence] Could not update active visitor count:", error);
    } finally {
      requestPending = false;
    }
  };

  void updatePresence();
  window.setInterval(updatePresence, 20_000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void updatePresence();
  });
}

const ICONS = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4h4v16H7zM14 4h4v16h-4z"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M12 20s-7-4.4-7-9.2A4.2 4.2 0 0 1 12 7a4.2 4.2 0 0 1 7 3.8C19 15.6 12 20 12 20z"/></svg>',
  heartFill: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 20s-7-4.4-7-9.2A4.2 4.2 0 0 1 12 7a4.2 4.2 0 0 1 7 3.8C19 15.6 12 20 12 20z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 11l5 4 5-4M5 21h14"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  radio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="2.2"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2"/></svg>',
  block: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="m6 18 12-12"/></svg>',
};

function icon(name) {
  return ICONS[name] || "";
}

function toast(message, kind = "") {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = message;
  $("#toasts").appendChild(el);
  setTimeout(() => {
    el.style.transition = "opacity .3s, transform .3s";
    el.style.opacity = "0";
    el.style.transform = "translateY(6px)";
    setTimeout(() => el.remove(), 320);
  }, 4200);
}

function setRangeFill(input) {
  const min = Number(input.min) || 0;
  const max = Number(input.max) || 100;
  const pct = ((Number(input.value) - min) / (max - min)) * 100;
  input.style.setProperty("--pct", `${Math.max(0, Math.min(100, pct))}%`);
}

/* ------------------------------ nav / views ------------------------------ */

const navButtons = $$(".nav-item");

function setView(name, params = {}) {
  state.view = name;
  state.viewParams = params;
  navButtons.forEach((btn) => btn.classList.toggle("active", btn.dataset.view === name));
  main.scrollTop = 0;

  if (name === "home") renderHome();
  else if (name === "search") renderSearch();
  else if (name === "library") renderLibrary();
  else if (name === "playlist") renderPlaylist(params.id);
  else if (name === "liked") renderLiked();
  else if (name === "downloads") renderDownloads();
}

navButtons.forEach((btn) => btn.addEventListener("click", () => setView(btn.dataset.view)));
$("#menuBtn").addEventListener("click", () => $("#sidebar").classList.toggle("open"));

main.addEventListener("scroll", () => main.classList.toggle("scrolled", main.scrollTop > 8), { passive: true });

/* ------------------------------ rendering: shared ------------------------------ */

function upgradeThumbnail(url) {
  const value = String(url || "");
  if (value.includes("googleusercontent.com")) return value.replace(/=w\d+-h\d+/, "=w800-h800");
  return value.replace(/\/(?:default|mqdefault|hqdefault|sddefault)\.(?:jpg|webp)$/, "/maxresdefault.jpg");
}

function registerList(key, tracks) {
  const seen = new Set();
  tracks = tracks.filter((track) => track && track.id && !seen.has(track.id) && seen.add(track.id));
  state.lists.set(key, tracks);
  tracks.forEach((track) => {
    if (!track?.id) return;
    track.thumbnail = upgradeThumbnail(track.thumbnail);
    state.registry.set(track.id, track);
  });
}

function rowsHTML(tracks, listKey, options = {}) {
  const { showIndex = true, showViews = true, showSimilar = false, showPlayedAt = false } = options;
  return `<div class="track-list" data-list="${esc(listKey)}">
    ${tracks
      .map(
        (track, i) => `
      ${showSimilar ? '<div class="track-result">' : ""}
      <div class="trow" data-track-id="${esc(track.id)}" tabindex="0" role="button">
        <span class="idx">
          ${showIndex ? `<span class="idx-num">${i + 1}</span>` : ""}
          <span class="idx-play">${icon("play")}</span>
        </span>
        <img class="thumb" src="${esc(track.thumbnail)}" alt="" loading="lazy" decoding="async" />
        <div class="t-main">
          <div class="t-title">${esc(track.title)}${isDownloaded(track.id) ? ` <span class="t-offline" title="Downloaded">${icon("check")}</span>` : ""}</div>
          <div class="t-artist">${esc(track.artist)}${showPlayedAt && track.playedAt ? ` <span class="journal-time">· ${esc(new Date(track.playedAt).toLocaleString())}</span>` : ""}</div>
        </div>
        <div class="t-views">${showViews ? esc(track.views || "") : ""}</div>
        <div class="t-dur">${fmtTime(track.duration)}</div>
        <button class="icon-btn sm t-more" data-menu aria-label="More options">${icon("more")}</button>
      </div>
      ${showSimilar ? `<div class="similar-recommendation"><button class="similar-toggle" type="button" data-similar-track="${esc(track.id)}" aria-expanded="false">More like this</button><div class="similar-content" hidden></div></div>` : ""}
      ${showSimilar ? "</div>" : ""}`,
      )
      .join("")}
  </div>`;
}

function cardsHTML(tracks, listKey) {
  return `<div class="shelf" data-list="${esc(listKey)}">
    ${tracks
      .map(
        (track) => `
      <div class="card" data-track-id="${esc(track.id)}" tabindex="0" role="button" aria-label="Play ${esc(track.title)}">
        <div class="cover-wrap">
          <img src="${esc(track.thumbnail)}" alt="" loading="lazy" decoding="async" />
          <span class="play-fab">${icon("play")}</span>
        </div>
        <p class="c-title">${esc(track.title)}</p>
        <p class="c-sub">${esc(track.artist)}</p>
      </div>`,
      )
      .join("")}
  </div>`;
}

function skeletonCards(count = 6) {
  return `<div class="shelf">${Array.from({ length: count })
    .map(
      () => `<div class="card sk-card"><div class="cover-wrap skeleton"></div><div class="sk-line skeleton" style="width:76%"></div><div class="sk-line skeleton" style="width:44%;height:9px"></div></div>`,
    )
    .join("")}</div>`;
}

function skeletonRows(count = 8) {
  return `<div class="track-list">${Array.from({ length: count })
    .map(
      () => `<div class="trow"><span></span><div class="thumb skeleton" style="border:0"></div><div><div class="sk-line skeleton" style="width:46%"></div><div class="sk-line skeleton" style="width:26%;height:9px"></div></div><span></span><span></span><span></span></div>`,
    )
    .join("")}</div>`;
}

function emptyState(title, text) {
  return `<div class="empty"><h3>${esc(title)}</h3><p>${esc(text)}</p></div>`;
}

/* ------------------------------ home ------------------------------ */

const HOME_QUICK = ["Arijit Singh", "Lo-fi", "Punjabi", "A. R. Rahman", "Indie", "90s Bollywood", "Devotional", "English pop"];

function shelfHTML(key, title, subtitle, tracks, query) {
  registerList(key, tracks);
  return `<section class="section">
      <div class="section-head">
        <div><h2>${esc(title)}</h2><p>${esc(subtitle)}</p></div>
        ${query ? `<button class="more" data-quick="${esc(query)}">See all</button>` : ""}
      </div>
      ${cardsHTML(tracks, key)}
    </section>`;
}

async function renderHome() {
  const hour = new Date().getHours();
  const greeting = hour < 5 ? "Still up" : hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const profile = taste.profile();
  const warm = profile.plays >= 3 || profile.likes >= 1;

  view.innerHTML = `
    <div class="greeting">
      <span class="eyebrow">${warm ? `Tuned to your last ${profile.plays} plays` : "Tarang · YouTube playback"}</span>
      <h1>${greeting}, <span class="serif">listener.</span></h1>
      <p>${
        warm
          ? "Recommendations from YouTube's watch-next graph, re-ranked on this device by what you actually finish, skip and like."
          : "Tracks play in YouTube's embedded player. YouTube controls playback and may show ads. Play five tracks and your feed starts learning."
      }</p>
      <div class="chips">
        ${(warm ? taste.seedsFor(4).map((a) => a) : HOME_QUICK).map((q) => `<button data-quick="${esc(q)}">${esc(q)}</button>`).join("")}
      </div>
    </div>
    <div id="shelves">${Array.from({ length: 3 }).map(() => `<div class="section"><div class="sk-line skeleton" style="width:180px;height:14px"></div>${skeletonCards()}</div>`).join("")}</div>
  `;

  if (warm) await renderPersonalHome(profile);
  else await renderColdHome();
}

async function renderColdHome() {
  try {
    const data = await api("/api/home?limit=3");
    if (state.view !== "home") return;
    if (!data.shelves.length) {
      $("#shelves").innerHTML = emptyState("Nothing came back", "The catalogue didn't return results. Check your connection and reload.");
      return;
    }

    const hint = `<section class="section"><div class="taste-hint">
        <span class="dot"></span>
        <div><b>Recommendations are off until they're earned.</b>
        <p>Play five tracks and this page rebuilds around your artists, languages and finish rate. The model runs in this browser — no account, no upload.</p></div>
      </div></section>`;

    $("#shelves").innerHTML =
      hint +
      data.shelves
        .filter((shelf) => shelf.tracks.length)
        .map((shelf) => shelfHTML(`home-${shelf.key}`, shelf.title, `${shelf.tracks.length} tracks · YouTube player`, shelf.tracks, shelf.query))
        .join("") +
      `<div id="homeMore">${Array.from({ length: 3 }).map(() => `<div class="section"><div class="sk-line skeleton" style="width:180px;height:14px"></div>${skeletonCards()}</div>`).join("")}</div>`;
    markPlaying();

    try {
      const more = await api(`/api/home?offset=${data.shelves.length}&limit=6`);
      if (state.view !== "home") return;
      const shelves = more.shelves.filter((shelf) => shelf.tracks.length);
      $("#homeMore").innerHTML = shelves.length
        ? shelves.map((shelf) => shelfHTML(`home-${shelf.key}`, shelf.title, `${shelf.tracks.length} tracks · YouTube player`, shelf.tracks, shelf.query)).join("")
        : data.shelves.some((shelf) => shelf.tracks.length)
          ? ""
          : emptyState("Nothing came back", "The catalogue didn't return results. Check your connection and reload.");
      markPlaying();
    } catch (error) {
      if (state.view !== "home") return;
      $("#homeMore").innerHTML = emptyState("More shelves didn't load", error.message || "Check your connection and try again.");
    }
  } catch (err) {
    $("#shelves").innerHTML = emptyState("Couldn't load the shelves", err.message);
  }
}

async function renderPersonalHome(profile) {
  const seeds = taste.seedsFor(2);
  const last = taste.lastPlayed();

  const requests = [
    last
      ? api(`/api/related?id=${encodeURIComponent(last.id)}&limit=26`).catch(() => ({ tracks: [] }))
      : Promise.resolve({ tracks: [] }),
    ...seeds.map((name) => api(`/api/search?q=${encodeURIComponent(`${name} songs`)}&limit=14`).catch(() => ({ tracks: [] }))),
    api("/api/home?limit=2").catch(() => ({ shelves: [] })),
  ];

  const results = await Promise.all(requests);
  if (state.view !== "home") return;

  const related = results[0].tracks || [];
  const artistPools = results.slice(1, 1 + seeds.length).map((r) => r.tracks || []);
  const curated = results[1 + seeds.length]?.shelves || [];

  const pool = [...related, ...artistPools.flat()];
  const forYou = taste.rank(pool, { limit: 16 });
  const because = last ? taste.rank(related, { seed: last, excludeIds: [last.id], limit: 14 }) : [];

  let html = "";
  if (forYou.length) {
    html += shelfHTML(
      "for-you",
      "Made for you",
      `${profile.plays} plays · ${profile.completions} finishes · rebuilds every session`,
      forYou,
      null,
    );
  }
  if (because.length && last) {
    html += shelfHTML(
      "because",
      `Because you played “${last.title.length > 44 ? `${last.title.slice(0, 44)}…` : last.title}”`,
      "Same watch-next graph, ranked by your taste",
      because,
      null,
    );
  }

  artistPools.forEach((tracks, i) => {
    if (!tracks.length || !seeds[i]) return;
    const ranked = taste.rank(tracks, { limit: 14 });
    if (ranked.length < 3) return;
    html += shelfHTML(`artist-${i}`, `More from ${seeds[i]}`, "Artist catalogue · taste-ranked", ranked, seeds[i]);
  });

  const seen = new Set([...forYou, ...because].map((t) => t.id));
  curated.slice(0, 2).forEach((shelf) => {
    const fresh = shelf.tracks.filter((t) => !seen.has(t.id));
    if (fresh.length < 4) return;
    html += shelfHTML(`home-${shelf.key}`, shelf.title, "Curated · outside your bubble", fresh, shelf.query);
  });

  $("#shelves").innerHTML = html || emptyState("Nothing to recommend yet", "Play a few more tracks and this page will fill in.");
  markPlaying();
}

/* ------------------------------ search ------------------------------ */

let searchTimer = null;

async function runSearch(query) {
  const q = query.trim();
  if (q.length < 2) return;
  state.query = q;
  taste.recordSearch(q);

  if (state.view !== "search") {
    state.view = "search";
    navButtons.forEach((btn) => btn.classList.toggle("active", btn.dataset.view === "search"));
  }
  main.scrollTop = 0;

  view.innerHTML = `
    <div class="greeting" style="padding-bottom:10px">
      <span class="eyebrow">Search</span>
      <h1 style="font-size:26px">“${esc(q)}”</h1>
      <p>Resolving tracks…</p>
    </div>
    ${skeletonRows(9)}`;

  try {
    const data = await api(`/api/search?q=${encodeURIComponent(q)}&limit=28`);
    if (state.query !== q) return;
    state.results = data.tracks;
    renderSearchResults();
  } catch (err) {
    view.innerHTML = `<div class="greeting"><span class="eyebrow">Search</span><h1 style="font-size:26px">“${esc(q)}”</h1></div>` + emptyState("Search failed", err.message);
  }
}

function renderSearchResults() {
  const tracks = state.results;
  if (!tracks.length) {
    view.innerHTML =
      `<div class="greeting"><span class="eyebrow">Search</span><h1 style="font-size:26px">“${esc(state.query)}”</h1></div>` +
      emptyState("No matches", "Try a song title, an artist, or a film name.");
    return;
  }

  registerList("results", tracks);
  view.innerHTML = `
    <div class="greeting" style="padding-bottom:6px">
      <span class="eyebrow">Search</span>
      <h1 style="font-size:26px">“${esc(state.query)}”</h1>
      <p>${tracks.length} results · playback provided by YouTube</p>
    </div>
    <div class="section-head" style="margin-top:24px">
      <h2>Songs</h2>
      <button class="more" data-play-all="results">Start radio</button>
    </div>
    ${rowsHTML(tracks, "results", { showSimilar: true })}`;
  markPlaying();
}

async function toggleSearchSimilar(button) {
  const panel = button.nextElementSibling;
  const track = findTrack(button.dataset.similarTrack);
  if (!panel || !track) return;

  const opening = button.getAttribute("aria-expanded") !== "true";
  button.setAttribute("aria-expanded", String(opening));
  panel.hidden = !opening;
  if (!opening) {
    button.textContent = button.dataset.loading === "true" ? "Loading similar…" : "More like this";
    return;
  }
  if (button.dataset.loaded === "true") {
    button.textContent = "Hide similar";
    return;
  }
  if (button.dataset.loading === "true") return;

  button.dataset.loading = "true";
  button.textContent = "Finding similar tracks…";
  panel.innerHTML = '<p class="similar-empty">Finding tracks from this song’s radio…</p>';
  try {
    const data = await api(`/api/related?id=${encodeURIComponent(track.id)}&limit=18`);
    if (!panel.isConnected) return;
    const similar = taste.rank(data.tracks || [], { seed: track, excludeIds: [track.id], limit: 8 });
    panel.innerHTML = similar.length
      ? cardsHTML(similar, `search-similar-${track.id}`)
      : '<p class="similar-empty">No similar tracks found for this song.</p>';
    button.dataset.loaded = "true";
    button.textContent = button.getAttribute("aria-expanded") === "true" ? "Hide similar" : "More like this";
  } catch (error) {
    if (!panel.isConnected) return;
    panel.hidden = true;
    button.setAttribute("aria-expanded", "false");
    button.textContent = "Try similar tracks again";
    toast(error.message || "Couldn't load similar tracks.", "err");
  } finally {
    delete button.dataset.loading;
  }
}

function renderSearch() {
  if (state.results.length && state.query) {
    renderSearchResults();
    return;
  }
  view.innerHTML = `<div class="greeting">
      <span class="eyebrow">Search</span>
      <h1>Find <span class="serif">anything.</span></h1>
      <p>Search songs, soundtracks, covers and more. Playback uses YouTube's embedded player.</p>
      <div class="chips">${HOME_QUICK.map((q) => `<button data-quick="${esc(q)}">${esc(q)}</button>`).join("")}</div>
    </div>`;
  setTimeout(() => $("#searchInput").focus(), 30);
}

/* ------------------------------ library ------------------------------ */

function likedTracks() {
  return Object.values(store.liked).filter(Boolean);
}

function renderLibrary() {
  const liked = likedTracks();
  const downloads = downloadedTracks();
  const playlists = store.playlists;
  const journal = store.journal.slice(0, 200);

  view.innerHTML = `
    <div class="greeting">
      <span class="eyebrow">Your library</span>
      <h1>Kept <span class="serif">on this device.</span></h1>
      <p>No account, no sync calls. Everything here lives in your browser's local storage and offline cache.</p>
    </div>

    <section class="section">
      <div class="section-head">
        <div><h2>Downloaded songs</h2><p>${downloads.length} ${downloads.length === 1 ? "track" : "tracks"} · Available offline</p></div>
        ${downloads.length ? '<button class="more" data-play-all="downloads">Play downloaded</button>' : ""}
      </div>
      ${downloads.length ? rowsHTML(registerAndReturn("downloads", downloads), "downloads", { showViews: false }) : emptyState("No downloaded songs yet", "Tap the download icon in the player or any track menu to listen offline.")}
    </section>

    <section class="section">
      <div class="section-head">
        <div><h2>Liked songs</h2><p>${liked.length} ${liked.length === 1 ? "track" : "tracks"}</p></div>
        ${liked.length ? '<button class="more" data-play-all="liked">Play liked</button>' : ""}
      </div>
      ${liked.length ? rowsHTML(registerAndReturn("liked", liked), "liked") : emptyState("No liked songs yet", "Tap the heart in the player bar while something is playing.")}
    </section>

    ${(() => {
      const profile = taste.profile();
      const stats = taste.stats();
      const artists = taste.topArtists(6);
      const scripts = [...profile.scripts.entries()]
        .filter(([, score]) => score > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([name]) => name);
      return `<section class="section">
        <div class="section-head">
          <div><h2>Your taste</h2><p>On-device model · ${stats.events} signals · never uploaded</p></div>
          <button class="more" id="resetTaste">Reset</button>
        </div>
        <div class="taste-card">
          <div class="taste-stats">
            <div><b>${profile.plays}</b><span>plays</span></div>
            <div><b>${profile.completions}</b><span>finishes</span></div>
            <div><b>${profile.skips}</b><span>skips</span></div>
            <div><b>${profile.likes}</b><span>likes</span></div>
          </div>
          <div class="taste-body">
            <div class="taste-block">
              <span class="taste-label">Top artists</span>
              <div class="taste-tags">
                ${artists.map((a) => `<button class="tag" data-quick="${esc(a.name)}">${esc(a.name)}</button>`).join("") || '<span class="taste-empty">Nothing yet — play a few tracks.</span>'}
              </div>
            </div>
            <div class="taste-block">
              <span class="taste-label">Languages in your history</span>
              <div class="taste-tags">
                ${scripts.map((name) => `<span class="tag ghost">${esc(name)}</span>`).join("") || '<span class="taste-empty">—</span>'}
              </div>
            </div>
          </div>
        </div>
      </section>`;
    })()}

    <section class="section">
      <div class="section-head">
        <div><h2>Playlists</h2><p>${playlists.length} ${playlists.length === 1 ? "playlist" : "playlists"}</p></div>
        <button class="more" id="inlineNewPlaylist">New playlist</button>
      </div>
      ${
        playlists.length
          ? `<div class="shelf" style="grid-auto-columns:190px">${playlists
              .map(
                (pl) => `<div class="card" data-playlist="${pl.id}" tabindex="0" role="button">
                  <div class="cover-wrap" style="background:linear-gradient(150deg,#232830,#12151a)">
                    <div style="position:absolute;inset:0;display:grid;place-items:center;color:#8b9099">${icon("list")}</div>
                  </div>
                  <p class="c-title">${esc(pl.name)}</p>
                  <p class="c-sub">${pl.tracks.length} ${pl.tracks.length === 1 ? "track" : "tracks"}</p>
                </div>`,
              )
              .join("")}</div>`
          : emptyState("No playlists yet", "Create one here, or from any track's menu.")
      }
    </section>

    <section class="section" id="journalSection">
      <div class="section-head"><div><h2>Listening journal</h2><p>${journal.length} individual plays · saved on this device</p></div></div>
      ${journal.length ? rowsHTML(registerAndReturn("journal", journal), "journal", { showViews: false, showPlayedAt: true }) : emptyState("Your journal is empty", "Each song you play will be recorded here.")}
    </section>
  `;

  markPlaying();
}

function registerAndReturn(key, tracks) {
  registerList(key, tracks);
  return tracks;
}

function renderLiked() {
  navButtons.forEach((btn) => btn.classList.toggle("active", btn.dataset.view === "library"));
  const liked = likedTracks();
  registerList("liked", liked);
  view.innerHTML = `<div class="greeting">
      <span class="eyebrow">Playlist</span>
      <h1>Liked <span class="serif">songs.</span></h1>
      <p>${liked.length} tracks</p>
    </div>
    ${liked.length ? rowsHTML(liked, "liked", { showViews: false }) : emptyState("No liked songs yet", "Tap the heart in the player bar.")}`;
  markPlaying();
}

function renderPlaylist(id) {
  navButtons.forEach((btn) => btn.classList.toggle("active", btn.dataset.view === "library"));
  const playlist = store.playlists.find((pl) => pl.id === id);
  if (!playlist) {
    setView("library");
    return;
  }

  const key = `playlist-${id}`;
  registerList(key, playlist.tracks);

  view.innerHTML = `
    <div class="greeting" style="display:flex;gap:22px;align-items:flex-end;flex-wrap:wrap">
      <div style="width:150px;height:150px;border-radius:16px;background:linear-gradient(150deg,#2a3038,#12151a);border:1px solid var(--line);display:grid;place-items:center;color:#8b9099">${icon("list")}</div>
      <div>
        <span class="eyebrow">Playlist</span>
        <h1 style="margin-top:6px">${esc(playlist.name)}</h1>
        <p>${playlist.tracks.length} ${playlist.tracks.length === 1 ? "track" : "tracks"}</p>
      </div>
    </div>
    <div class="section-head" style="margin-top:26px">
      <div class="pl-actions">
        <button class="more" data-play-all="${esc(key)}">Play all</button>
        <button class="more" data-delete-playlist="${esc(playlist.id)}">Delete playlist</button>
      </div>
    </div>
    ${playlist.tracks.length ? rowsHTML(playlist.tracks, key, { showViews: false }) : emptyState("Empty playlist", "Use a track's menu and choose “Add to playlist”.")}
  `;
  markPlaying();
}

function renderDownloads() {
  navButtons.forEach((btn) => btn.classList.toggle("active", btn.dataset.view === "downloads"));
  const tracks = downloadedTracks().sort((a, b) => (b.downloadedAt || 0) - (a.downloadedAt || 0));
  const key = "downloads";
  registerList(key, tracks);

  const totalBytes = tracks.reduce((sum, t) => sum + (t.sizeBytes || 0), 0);
  const sizeMB = totalBytes ? ` · ${(totalBytes / (1024 * 1024)).toFixed(1)} MB` : "";

  view.innerHTML = `
    <div class="greeting">
      <span class="eyebrow">Offline Storage</span>
      <h1>Downloaded <span class="serif">music.</span></h1>
      <p>${tracks.length} ${tracks.length === 1 ? "song" : "songs"}${sizeMB} · saved in your browser cache for offline playback</p>
    </div>
    ${tracks.length ? `
      <div class="section-head" style="margin-top:24px">
        <div class="pl-actions">
          <button class="more" data-play-all="downloads">Play downloaded</button>
        </div>
      </div>
      ${rowsHTML(tracks, key, { showViews: false })}
    ` : emptyState("No downloaded songs yet", "Tap the download icon in the player or track menu to save songs for offline listening.")}
  `;
  markPlaying();
}

/* ------------------------------ sidebar playlists ------------------------------ */

function renderSidebarPlaylists() {
  const el = $("#playlistList");
  if (!store.playlists.length) {
    el.innerHTML = `<p class="pl-empty">No playlists yet.<br />Create one from any track's menu.</p>`;
    return;
  }
  el.innerHTML = store.playlists
    .map(
      (pl) => `<button class="pl-item" data-playlist="${pl.id}" title="${esc(pl.name)}">
        <span class="art">${pl.tracks.length ? `<img src="${esc(pl.tracks[0].thumbnail)}" alt="" />` : ""}</span>
        <span>${esc(pl.name)}</span>
      </button>`,
    )
    .join("");
}

/* ------------------------------ playback ------------------------------ */

function findTrack(id) {
  return state.registry.get(id) || (state.current?.id === id ? state.current : null) || store.liked[id] || (store.downloads && store.downloads[id]) || null;
}

function playFromList(list, index) {
  if (!list || !list.length) return;
  const i = Math.max(0, Math.min(index, list.length - 1));
  startTrack(list[i]);
}

let session = null;
let recommendationToken = 0;
let recommendationSeedId = null;
let recommendationPromise = Promise.resolve(null);
let advancing = false;
let advanceToken = 0;
const AVOIDED_RECOMMENDATION_VARIANTS = /\b(?:lo[\s-]*fi|low[\s-]*fi|remix(?:es|ed|ing)?|mash[\s-]*ups?)\b/i;

function recommendationIdentity(track) {
  const title = String(track?.title || "")
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s*[\[(](?:from\b|official\b|lyrics?\b|audio\b|lyrical\b|visualizer\b)[^)\]]*[\])]/gi, " ")
    .replace(/\s*[\[(][^)\]]*\b(?:version|cover|remake|reprise)\b[^)\]]*[\])]\s*$/i, "")
    .replace(/\s*[-–—|:]\s*[^|–—:]*\b(?:version|cover|remake|reprise)\b.*$/i, "")
    .replace(/\s+(?:official\s+)?(?:video|audio|lyrics?|lyrical|visualizer|full\s+song)\s*$/i, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  const artist = String(track?.artist || "")
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(/\s+/)
    .filter((word) => word && !["and", "feat", "ft", "official", "topic", "vevo"].includes(word));
  return { title, artist: new Set(artist) };
}

function sameRecommendedSong(first, second) {
  const a = recommendationIdentity(first);
  const b = recommendationIdentity(second);
  if (!a.title || a.title !== b.title) return false;
  if (!a.artist.size || !b.artist.size) return true;
  let overlap = 0;
  for (const token of a.artist) if (b.artist.has(token)) overlap += 1;
  const smallerArtist = Math.min(a.artist.size, b.artist.size);
  return overlap >= Math.min(2, smallerArtist) && overlap / smallerArtist >= 0.6;
}

function chooseRecommendation(candidates, seed) {
  const seen = new Set();
  const playedTracks = [seed, ...store.journal];
  const unique = candidates.filter((track) => {
    if (
      !track?.id ||
      track.id === seed.id ||
      seen.has(track.id) ||
      playedTracks.some((played) => sameRecommendedSong(track, played)) ||
      AVOIDED_RECOMMENDATION_VARIANTS.test(track.title || "")
    ) return false;
    seen.add(track.id);
    return true;
  });
  if (!unique.length) return null;

  const playedIds = store.journal.map((entry) => entry.id);
  const ranked = taste.rank(unique, { excludeIds: playedIds, seed, limit: 40 });
  if (!ranked.length) return null;

  const pool = store.shuffle ? ranked.slice(0, Math.min(5, ranked.length)) : ranked.slice(0, 1);
  return pool[Math.floor(Math.random() * pool.length)];
}

function memoryTracks() {
  return [
    ...state.registry.values(),
    ...store.recents,
    ...Object.values(store.liked),
    ...store.playlists.flatMap((playlist) => playlist.tracks || []),
    ...store.journal,
  ];
}

async function findNextRecommendation(seed) {
  let candidates = [];
  try {
    const data = await api(`/api/related?id=${encodeURIComponent(seed.id)}&limit=30`);
    candidates = Array.isArray(data.tracks) ? data.tracks : [];
    const related = chooseRecommendation(candidates, seed);
    if (related) return related;
  } catch (error) {
    console.error("[autoplay] Related lookup failed:", error);
  }

  const query = seed.artist && seed.artist !== "Unknown artist" ? `${seed.artist} songs` : seed.title;
  if (query.trim().length >= 2) {
    try {
      const data = await api(`/api/search?q=${encodeURIComponent(query)}&limit=24`);
      candidates = [...candidates, ...(Array.isArray(data.tracks) ? data.tracks : [])];
      const searched = chooseRecommendation(candidates, seed);
      if (searched) return searched;
    } catch (error) {
      console.error("[autoplay] Search fallback failed:", error);
    }
  }

  return chooseRecommendation(memoryTracks(), seed);
}

function prepareNextRecommendation(seed) {
  const token = ++recommendationToken;
  recommendationSeedId = seed.id;
  recommendationPromise = findNextRecommendation(seed)
    .then((track) => (token === recommendationToken && state.current?.id === seed.id ? track : null))
    .catch((error) => {
      console.error("[autoplay] Recommendation preparation failed:", error);
      return null;
    });
}

function finalizeSession() {
  if (!session) return;
  const played = Number(audio.currentTime || 0);
  const duration = Number(audio.duration || session.track.duration || 0);
  const ratio = duration ? played / duration : 0;
  if (played > 3 && ratio > 0.02 && ratio < 0.2) {
    taste.record("skip", session.track, { ratio: Number(ratio.toFixed(2)) });
  } else if (ratio >= 0.85) {
    taste.record("complete", session.track, { ratio: Number(ratio.toFixed(2)) });
  }
  session = null;
}

async function startTrack(track, fromRecommendation = false) {
  if (!track) return;
  if (!fromRecommendation) {
    advanceToken += 1;
    advancing = false;
  }
  if (session) finalizeSession();
  state.current = track;
  state.loading = true;
  syncMediaPlaybackState(false);
  prepareNextRecommendation(track);
  $("#youtubeStage").hidden = true;
  if (lyricsOpen()) loadLyrics();

  $("#playBtn").classList.add("loading");
  renderNow();
  markPlaying();

  clearTimeout(state.startWatchdog);
  state.startWatchdog = setTimeout(() => {
    if (state.current?.id !== track.id || !state.loading || !audio.paused) return;
    toast("This track isn't loading. Skipping.", "err");
    nextTrack(true, true);
  }, 40_000);

  audio.src = `/api/stream?id=${encodeURIComponent(track.id)}`;
  audio.load();
  try {
    await audio.play();
    taste.record("play", state.current);
    session = { track: state.current, startedAt: Date.now() };
    rememberRecent(state.current);
    renderNow();
  } catch (error) {
    if (error && error.name !== "AbortError" && error.name !== "NotAllowedError") {
      toast("Couldn't start playback.", "err");
    }
  }
}

function rememberRecent(track) {
  if (!track) return;
  const playedAt = Date.now();
  store.journal = [{ ...track, playedAt }, ...store.journal].slice(0, 500);
  store.recents = [track, ...store.recents.filter((t) => t.id !== track.id)].slice(0, 40);
  saveStore();
}

async function nextTrack(auto = false, skipRepeat = false) {
  const seed = state.current;
  if (!seed || advancing) return;

  if (store.repeat === "one" && auto && !skipRepeat) {
    audio.currentTime = 0;
    audio.play().catch(() => {});
    return;
  }

  advancing = true;
  const requestId = ++advanceToken;
  try {
    if (recommendationSeedId !== seed.id) prepareNextRecommendation(seed);
    const requestToken = recommendationToken;
    const next = await recommendationPromise;
    if (state.current?.id !== seed.id || recommendationToken !== requestToken || advanceToken !== requestId) return;
    if (!next) {
      toast("No new recommendation found. Try Next again.", "err");
      return;
    }
    await startTrack(next, true);
  } finally {
    if (advanceToken === requestId) advancing = false;
  }
}

function startRadio(seed) {
  if (!seed) return;
  closePopover();
  toast(`Radio · ${seed.artist}`, "ok");
  startTrack(seed);
}

function prevTrack() {
  if (audio.currentTime > 4) {
    audio.currentTime = 0;
    return;
  }
  const previous = store.journal.find((entry) => entry.id !== state.current?.id);
  if (previous) startTrack(previous);
  else audio.currentTime = 0;
}

function togglePlay() {
  if (!state.current) return;
  if (audio.paused) audio.play().catch(() => {});
  else audio.pause();
}

function toggleLike(track = state.current) {
  if (!track) return;
  if (store.liked[track.id]) {
    delete store.liked[track.id];
    toast("Removed from liked songs");
  } else {
    store.liked[track.id] = track;
    toast("Added to liked songs", "ok");
  }
  taste.record(store.liked[track.id] ? "like" : "unlike", track);
  saveStore();
  renderNow();
  if (state.view === "library") renderLibrary();
  if (state.view === "liked") renderLiked();
}

/* ------------------------------ player UI ------------------------------ */

function renderNow() {
  const track = state.current;
  const cover = $("#pCover");
  const title = $("#pTitle");
  const artist = $("#pArtist");

  if (!track) {
    $("#youtubeStage").hidden = true;
    cover.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
    title.textContent = "Nothing playing";
    artist.textContent = "Pick something to start";
    $("#likeBtn").classList.remove("liked");
    return;
  }

  cover.innerHTML = `<img src="${esc(track.thumbnail)}" alt="" />`;
  title.textContent = track.title;
  artist.textContent = track.artist;
  title.title = track.title;
  $("#youtubeTitle").textContent = track.title;
  $("#youtubeArtist").textContent = track.artist;
  $("#youtubeOpenLink").href = `https://www.youtube.com/watch?v=${encodeURIComponent(track.id)}`;

  const liked = Boolean(store.liked[track.id]);
  $("#likeBtn").classList.toggle("liked", liked);
  $("#likeBtn").innerHTML = liked ? icon("heartFill") : icon("heart");

  const dlBtn = $("#downloadBtn");
  if (dlBtn) {
    const downloaded = isDownloaded(track.id);
    dlBtn.classList.toggle("active", downloaded);
    dlBtn.innerHTML = downloaded ? icon("check") : icon("download");
    dlBtn.title = downloaded ? "Downloaded for offline" : "Download for offline";
    dlBtn.setAttribute("aria-label", dlBtn.title);
  }

  updateMediaSession(track);
}

function markPlaying() {
  const id = state.current ? state.current.id : null;
  $$("[data-track-id]").forEach((el) => el.classList.toggle("playing", el.dataset.trackId === id));
}

function updatePlayIcon() {
  $("#playBtn").innerHTML = audio.paused ? icon("play") : icon("pause");
  $("#playBtn").setAttribute("aria-label", audio.paused ? "Play" : "Pause");
  const stagePlay = $("#stagePlay");
  if (stagePlay) stagePlay.innerHTML = audio.paused ? icon("play") : icon("pause");
}

function updateProgress() {
  const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : state.current?.duration || 0;
  const current = audio.currentTime || 0;
  const pct = duration ? (current / duration) * 100 : 0;
  if ("mediaSession" in navigator && typeof navigator.mediaSession.setPositionState === "function" && duration > 0) {
    try {
      navigator.mediaSession.setPositionState({ duration, playbackRate: 1, position: Math.min(current, duration) });
    } catch {
      /* unsupported */
    }
  }

  $("#seek").value = String(Math.round(pct * 10));
  setRangeFill($("#seek"));
  $("#tCur").textContent = fmtTime(current);
  $("#tDur").textContent = fmtTime(duration);

  const stageSeek = $("#stageSeek");
  if (stageSeek) {
    stageSeek.value = String(Math.round(pct * 10));
    setRangeFill(stageSeek);
    $("#stageCur").textContent = fmtTime(current);
    $("#stageDur").textContent = fmtTime(duration);
  }

  if (audio.buffered.length && duration) {
    const end = audio.buffered.end(audio.buffered.length - 1);
    $("#seekBuffer").style.width = `${Math.min(100, (end / duration) * 100)}%`;
  } else {
    $("#seekBuffer").style.width = "0";
  }
}

function updateMediaSession(track) {
  if (!("mediaSession" in navigator) || !track) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: "Tarang",
      artwork: [{ src: track.thumbnail, sizes: "512x512", type: "image/jpeg" }],
    });
  } catch {
    /* unsupported */
  }
}

function syncMediaPlaybackState(playing) {
  $("#lyricsPanel").classList.toggle("is-playing", playing);
  if (!("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.playbackState = playing ? "playing" : "paused";
  } catch {
    /* unsupported */
  }
}

/* ------------------------------ audio events ------------------------------ */

audio.addEventListener("loadedmetadata", () => {
  clearTimeout(state.startWatchdog);
  $("#playBtn").classList.remove("loading");
  state.loading = false;
  updateProgress();
});

audio.addEventListener("timeupdate", updateProgress);
audio.addEventListener("progress", updateProgress);
audio.addEventListener("play", updatePlayIcon);
audio.addEventListener("pause", updatePlayIcon);

audio.addEventListener("playing", () => {
  clearTimeout(state.startWatchdog);
  $("#playBtn").classList.remove("loading");
  state.loading = false;
  updatePlayIcon();
});

audio.addEventListener("ended", () => {
  if (session) {
    taste.record("complete", session.track, { ratio: 1 });
    session = null;
  }
  nextTrack(true);
});

audio.addEventListener("error", () => {
  clearTimeout(state.startWatchdog);
  $("#playBtn").classList.remove("loading");
  state.loading = false;
  const track = state.current;
  if (!track) return;

  toast("Couldn't play this track. Skipping.", "err");
  nextTrack(true, true);
});

/* ------------------------------ controls ------------------------------ */

$("#playBtn").addEventListener("click", togglePlay);
$("#nextBtn").addEventListener("click", () => nextTrack(false));
$("#prevBtn").addEventListener("click", prevTrack);
$("#likeBtn").addEventListener("click", () => toggleLike());
$("#downloadBtn")?.addEventListener("click", () => {
  if (!state.current) return;
  if (isDownloaded(state.current.id)) removeDownload(state.current);
  else downloadTrack(state.current);
});
$("#journalBtn").addEventListener("click", () => {
  setView("library");
  requestAnimationFrame(() => $("#journalSection")?.scrollIntoView({ behavior: "smooth", block: "start" }));
});

$("#shuffleBtn").addEventListener("click", () => {
  store.shuffle = !store.shuffle;
  saveStore();
  $("#shuffleBtn").classList.toggle("active", store.shuffle);
  toast(store.shuffle ? "Shuffle on" : "Shuffle off");
});

$("#repeatBtn").addEventListener("click", () => {
  store.repeat = store.repeat === "off" ? "one" : "off";
  saveStore();
  $("#repeatBtn").classList.toggle("active", store.repeat !== "off");
  $("#repeatBtn").classList.toggle("one-mode", store.repeat === "one");
  $("#repeatBtn").setAttribute("aria-label", store.repeat === "off" ? "Repeat off" : "Repeat this track");
  toast(store.repeat === "off" ? "Repeat off" : "Repeat this track");
});

$("#seek").addEventListener("input", (event) => {
  const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
  if (!duration) return;
  const pct = Number(event.target.value) / 1000;
  audio.currentTime = pct * duration;
  $("#tCur").textContent = fmtTime(audio.currentTime);
  setRangeFill(event.target);
});

const volInput = $("#vol");
volInput.addEventListener("input", () => {
  const value = Number(volInput.value) / 100;
  store.volume = value;
  store.muted = value === 0;
  audio.volume = value;
  audio.muted = false;
  saveStore();
  setRangeFill(volInput);
  updateVolIcon();
});

$("#volBtn").addEventListener("click", () => {
  store.muted = !store.muted;
  audio.muted = store.muted;
  saveStore();
  updateVolIcon();
  setRangeFill(volInput);
});

function updateVolIcon() {
  const muted = store.muted || audio.volume === 0;
  $("#volBtn").classList.toggle("active", muted);
  $("#volBtn").innerHTML = muted
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 6 6M22 9l-6 6"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M16 9a4 4 0 0 1 0 6"/><path d="M19 6a8 8 0 0 1 0 12"/></svg>';
  $("#volIcon")?.remove();
  volInput.value = String(Math.round((store.muted ? 0 : store.volume) * 100));
}

/* ------------------------------ lyrics ------------------------------ */

const lyricsPanel = $("#lyricsPanel");
const lyricsBody = $("#lyricsBody");
let lyrics = { id: null, lines: [], timings: [], active: -1, wordIndex: -1, synced: false };

/**
 * LRCLIB only gives line timestamps, so word timing has to be estimated.
 *
 * Singing a syllable takes roughly a third of a second; stretching a line's
 * words across the whole gap to the next line is what made the highlight crawl
 * and drift. So we estimate the sung length from syllables and clamp it inside
 * the available gap, then distribute by syllable weight.
 */
function syllableWeight(word) {
  const text = String(word).replace(/[^\p{L}\p{N}]/gu, "");
  if (!text) return 1;
  if (/[a-z]/i.test(text)) {
    const groups = text.toLowerCase().match(/[aeiouy]+/g);
    return Math.max(1, groups ? groups.length : Math.ceil(text.length / 3));
  }
  // Indic scripts: one syllable is usually ~2 characters.
  return Math.max(1, Math.round(text.length / 2.1));
}

function wordTimings(line, nextStart) {
  const words = String(line.text || "").split(/\s+/).filter(Boolean);
  if (!words.length) return [];

  const weights = words.map(syllableWeight);
  const total = weights.reduce((sum, value) => sum + value, 0) || 1;
  const sung = Math.max(0.9, total * 0.34);
  const gap = nextStart && nextStart > line.t ? nextStart - line.t : 0;
  // A line is sung across most of the gap before the next one. Spreading words
  // over a short "sung" estimate lit the last word seconds early, which reads as
  // drift; follow the line's real span and cap it so instrumental gaps stay sane.
  const span = gap > 0 ? Math.max(0.8, Math.min(gap - 0.25, Math.max(sung, gap * 0.8))) : sung;

  let cursor = line.t;
  return words.map((text, i) => {
    const start = cursor;
    cursor += (span * weights[i]) / total;
    return { text, start, end: cursor };
  });
}

function lyricsOpen() {
  return lyricsPanel.classList.contains("open");
}

function clearLyricData() {
  lyrics.synced = false;
  lyrics.lines = [];
  lyrics.timings = [];
  lyrics.active = -1;
  lyrics.wordIndex = -1;
}

function lyricsMessage(text) {
  clearLyricData();
  lyricsBody.classList.remove("lyric-empty");
  lyricsBody.innerHTML = `<p class="ly-empty">${esc(text)}</p>`;
}

function openLyrics(open) {
  lyricsPanel.classList.toggle("open", open);
  lyricsPanel.setAttribute("aria-hidden", open ? "false" : "true");
  document.body.classList.toggle("stage-open", open);
  $("#lyricsBtn").classList.toggle("active", open);
  if (open) {
    loadLyrics();
    startLyricLoop();
    syncStageModes();
  }
}

function renderLyrics(data) {
  const meta = $("#lyricsMeta");
  const track = state.current;

  if (!data.found) {
    clearLyricData();
    meta.textContent = track ? `No lyrics found · ${track.artist}` : "Nothing playing";
    lyricsBody.classList.add("lyric-empty");
    lyricsBody.innerHTML = `<div class="ly-missing">
      <svg class="ly-missing-cat" viewBox="0 0 220 190" role="img" aria-label="An innocent-looking cat">
        <path class="ly-cat-sparkle ly-cat-sparkle-one" d="m27 83 3 8 8 3-8 3-3 8-3-8-8-3 8-3 3-8Z" fill="#d9ff4b"/>
        <path class="ly-cat-sparkle ly-cat-sparkle-two" d="m192 75 2 6 6 2-6 2-2 6-2-6-6-2 6-2 2-6Z" fill="#70e9ff"/>
        <path d="M55 79 48 26q-2-12 9-5l35 31q18-8 36 0l35-31q11-7 9 5l-7 53c15 22 13 54-3 74-13 16-31 23-52 23s-39-7-52-23C42 133 40 101 55 79Z" fill="#d99f6d" stroke="#f3d8b7" stroke-width="4" stroke-linejoin="round"/>
        <path d="m58 62-4-29 25 22m83 7 4-29-25 22" fill="none" stroke="#f4b4aa" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M72 91q12-9 24 0m28 0q12-9 24 0" fill="none" stroke="#764f43" stroke-width="3" stroke-linecap="round"/>
        <g class="ly-cat-eyes">
          <ellipse cx="84" cy="106" rx="13" ry="17" fill="#fff8ec"/>
          <ellipse cx="136" cy="106" rx="13" ry="17" fill="#fff8ec"/>
          <ellipse cx="87" cy="108" rx="7" ry="11" fill="#26313d"/>
          <ellipse cx="133" cy="108" rx="7" ry="11" fill="#26313d"/>
          <circle cx="89" cy="103" r="3" fill="white"/>
          <circle cx="135" cy="103" r="3" fill="white"/>
        </g>
        <ellipse cx="68" cy="124" rx="12" ry="6" fill="#ee9c9b" opacity=".45"/>
        <ellipse cx="152" cy="124" rx="12" ry="6" fill="#ee9c9b" opacity=".45"/>
        <path d="m105 126 5-4 5 4-5 5-5-5Zm5 6q-1 8-9 9m9-9q1 8 9 9" fill="#80514c" stroke="#80514c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M63 128 35 123m29 13-27 4m120-12 28-5m-29 13 27 4" fill="none" stroke="#f3d8b7" stroke-width="2" stroke-linecap="round"/>
      </svg>
      <p class="ly-missing-caption">No lyrics? I checked everywhere…</p>
      <p class="ly-missing-detail">This tiny detective couldn't find them either.</p>
      <p class="ly-missing-source">source · LRCLIB</p>
    </div>`;
    return;
  }

  lyricsBody.classList.remove("lyric-empty");
  const synced = Boolean(data.synced && data.lines.length);
  lyrics.synced = synced;
  lyrics.lines = synced ? data.lines : [];
  lyrics.timings = synced ? data.lines.map((line, i) => ({ t: line.t, words: wordTimings(line, data.lines[i + 1]?.t) })) : [];
  lyrics.active = -1;
  lyrics.wordIndex = -1;

  const who = data.matchedArtist || track?.artist || "";
  const drift = Math.abs(Number(data.durationDelta) || 0);
  const differentCut = drift > 3;
  meta.textContent = `${synced ? "Sing along" : "Unsynced"} · ${who}${differentCut ? " · different cut" : ""}`;

  const hint = differentCut
    ? `<p class="ly-hint">These lyrics are timed for a ${Math.round((data.matchedDuration || 0) / 60)}:${String(Math.round((data.matchedDuration || 0) % 60)).padStart(2, "0")} version. Nudge sync with − / + above.</p>`
    : "";

  const source = esc(String(data.source || "LRCLIB"));

  if (synced) {
    lyricsBody.innerHTML = hint +
      data.lines
        .map(
          (line, i) =>
            `<button class="ly-line" data-ly="${i}">${lyrics.timings[i].words
              .map((word) => `<span class="ly-w">${esc(word.text)}</span>`)
              .join(" ")}</button>`,
        )
        .join("") + `<p class="ly-note">source · ${source} · tap a line to jump</p>`;
  } else {
    lyricsBody.innerHTML = hint +
      String(data.plain)
        .split(/\n+/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => `<p class="ly-line plain">${esc(line)}</p>`)
        .join("") + `<p class="ly-note">source · ${source} · unsynced</p>`;
  }

  syncLyrics(true);
}

async function loadLyrics() {
  const track = state.current;
  if (!track) {
    $("#lyricsMeta").textContent = "Nothing playing";
    lyricsMessage("Play a track to see its lyrics.");
    return;
  }
  if (lyrics.id === track.id && lyricsBody.querySelector(".ly-line")) {
    syncLyrics(true);
    return;
  }

  lyrics = {
    id: track.id,
    lines: [],
    timings: [],
    active: -1,
    wordIndex: -1,
    synced: false,
    offset: lyricOffsetFor(track.id),
  };
  updateLyricOffsetUI();
  const cover = $("#lyCover");
  if (cover && track.thumbnail) cover.src = track.thumbnail;
  $("#lyTitle").textContent = track.title;
  lyricsPanel.style.setProperty("--art", `url("${track.thumbnail}")`);
  $("#lyricsMeta").textContent = `${track.artist} · searching…`;
  lyricsMessage("Finding lyrics…");

  try {
    const params = new URLSearchParams({
      id: track.id,
      title: track.title,
      artist: track.artist,
      duration: String(track.duration || 0),
    });
    const data = await api(`/api/lyrics?${params}`);
    if (state.current?.id !== track.id) return;
    renderLyrics(data);
  } catch (err) {
    if (state.current?.id !== track.id) return;
    $("#lyricsMeta").textContent = "Lyrics unavailable";
    lyricsMessage(err.message || "Couldn't load lyrics right now.");
  }
}

/** Keep the current line centred without letting smooth scrolling fight the user. */
let lyricScrollPauseUntil = 0;

document.addEventListener("wheel", (event) => {
  if (lyricsBody.contains(event.target)) lyricScrollPauseUntil = Date.now() + 3500;
}, { passive: true });
lyricsBody.addEventListener("touchmove", () => {
  lyricScrollPauseUntil = Date.now() + 3500;
}, { passive: true });

function lyricOffsetFor(id) {
  return Number(store.lyricOffsets?.[id]) || 0;
}

function updateLyricOffsetUI() {
  const el = $("#lyOffset");
  if (!el) return;
  const offset = lyrics.offset || 0;
  el.textContent = `${offset > 0 ? "+" : ""}${offset.toFixed(1)}s`;
  el.classList.toggle("on", Math.abs(offset) > 0.01);
  el.title = Math.abs(offset) > 0.01 ? "Tap to reset sync" : "Shift lyrics in time";
}

function setLyricOffset(next) {
  const id = state.current?.id;
  if (!id) return;
  const clamped = Math.max(-30, Math.min(30, Math.round(next * 10) / 10));
  lyrics.offset = clamped;
  store.lyricOffsets = store.lyricOffsets || {};
  if (Math.abs(clamped) < 0.01) delete store.lyricOffsets[id];
  else store.lyricOffsets[id] = clamped;
  saveStore();
  updateLyricOffsetUI();
  syncLyrics(true);
  toast(`Lyrics sync ${clamped > 0 ? "+" : ""}${clamped.toFixed(1)}s`, "ok");
}

function centerLyricLine(node) {
  if (Date.now() < lyricScrollPauseUntil) return;
  const target = node.offsetTop - lyricsBody.clientHeight * 0.42 + node.offsetHeight / 2;
  lyricsBody.scrollTo({ top: Math.max(0, target), behavior: "smooth" });
}

/** timeupdate only fires ~4x/s; a frame loop keeps the word highlight smooth. */
let lyricFrame = 0;

function lyricTick() {
  if (!lyricsOpen() || audio.paused) {
    lyricFrame = 0;
    return;
  }
  syncLyrics();
  lyricFrame = requestAnimationFrame(lyricTick);
}

function startLyricLoop() {
  if (!lyricFrame) lyricFrame = requestAnimationFrame(lyricTick);
}

audio.addEventListener("play", () => {
  if (lyricsOpen()) startLyricLoop();
});
audio.addEventListener("seeked", () => syncLyrics(true));

function syncLyrics(force = false) {
  if (!lyrics.synced || !lyrics.lines.length || !lyricsOpen()) return;

  const time = audio.currentTime + 0.12 + (lyrics.offset || 0);
  const nodes = lyricsBody.querySelectorAll(".ly-line");
  let index = -1;
  for (let i = 0; i < lyrics.lines.length; i++) {
    if (lyrics.lines[i].t <= time) index = i;
    else break;
  }

  if (index !== lyrics.active || force) {
    lyrics.active = index;
    lyrics.wordIndex = -1;
    nodes.forEach((node, i) => {
      node.classList.toggle("active", i === index);
      node.classList.toggle("past", i < index);
    });
    // Word highlights belong to the active line only.
    lyricsBody.querySelectorAll(".ly-w.on, .ly-w.now").forEach((span) => span.classList.remove("on", "now"));
    if (nodes[index]) centerLyricLine(nodes[index]);
  }

  // Paint the words of the active line one by one.
  const timing = lyrics.timings[index];
  if (!timing || !nodes[index]) return;
  let word = -1;
  for (let i = 0; i < timing.words.length; i++) {
    if (timing.words[i].start <= time) word = i;
    else break;
  }
  if (word === lyrics.wordIndex && !force) return;
  lyrics.wordIndex = word;
  nodes[index].querySelectorAll(".ly-w").forEach((span, i) => {
    span.classList.toggle("on", i < word);
    span.classList.toggle("now", i === word);
  });
}

$("#lyricsBtn").addEventListener("click", () => openLyrics(!lyricsOpen()));
$("#closeLyrics").addEventListener("click", () => openLyrics(false));
$("#lyMinus").addEventListener("click", () => setLyricOffset((lyrics.offset || 0) - 0.5));
$("#lyPlus").addEventListener("click", () => setLyricOffset((lyrics.offset || 0) + 0.5));
$("#lyOffset").addEventListener("click", () => setLyricOffset(0));

const stageSeekEl = $("#stageSeek");
stageSeekEl.addEventListener("input", () => {
  const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : state.current?.duration || 0;
  if (!duration) return;
  audio.currentTime = (Number(stageSeekEl.value) / 1000) * duration;
  updateProgress();
});
$("#stagePrev").addEventListener("click", () => prevTrack());
$("#stageNext").addEventListener("click", () => nextTrack(false));
$("#stagePlay").addEventListener("click", () => togglePlay());
$("#stageShuffle").addEventListener("click", () => {
  $("#shuffleBtn").click();
  syncStageModes();
});
$("#stageRepeat").addEventListener("click", () => {
  $("#repeatBtn").click();
  syncStageModes();
});

function syncStageModes() {
  $("#stageShuffle").classList.toggle("active", $("#shuffleBtn").classList.contains("active"));
  $("#stageRepeat").classList.toggle("active", $("#repeatBtn").classList.contains("active"));
}

audio.addEventListener("timeupdate", () => syncLyrics());

lyricsBody.addEventListener("click", (event) => {
  const line = event.target.closest("[data-ly]");
  if (!line || !lyrics.synced) return;
  const target = lyrics.lines[Number(line.dataset.ly)];
  if (!target) return;
  audio.currentTime = Math.max(0, target.t);
  if (audio.paused) audio.play().catch(() => {});
});
/* ------------------------------ popover / menu ------------------------------ */

const popover = $("#popover");

function openPopover(rect, html) {
  popover.innerHTML = html;
  popover.classList.add("open");
  popover.setAttribute("aria-hidden", "false");

  const width = 250;
  const left = Math.max(10, Math.min(window.innerWidth - width - 10, rect.right - width));
  const spaceBelow = window.innerHeight - rect.bottom;
  const height = popover.offsetHeight || 200;
  const top = spaceBelow > height + 12 ? rect.bottom + 8 : Math.max(10, rect.top - height - 8);

  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
  popover.style.minWidth = `${width}px`;
}

function closePopover() {
  popover.classList.remove("open");
  popover.setAttribute("aria-hidden", "true");
}

document.addEventListener("click", (event) => {
  if (!popover.contains(event.target)) closePopover();
  if (!event.target.closest("#sidebar") && !event.target.closest("#menuBtn")) $("#sidebar").classList.remove("open");
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closePopover();
    closeModal();
    openLyrics(false);
  }
});
window.addEventListener("resize", closePopover);
main.addEventListener("scroll", closePopover, { passive: true });

function openTrackMenu(track, rect, context = {}) {
  if (!track) return;
  const liked = Boolean(store.liked[track.id]);
  const downloaded = isDownloaded(track.id);
  const playlists = store.playlists
    .map((pl) => `<button class="pop-item" data-add-to="${pl.id}" data-track="${esc(track.id)}">${icon("plus")}${esc(pl.name)}</button>`)
    .join("");

  const downloadItem = downloaded
    ? `<button class="pop-item" data-menu-action="remove-download" data-track="${esc(track.id)}">${icon("trash")}Remove from downloads</button>`
    : `<button class="pop-item" data-menu-action="download" data-track="${esc(track.id)}">${icon("download")}Download for offline play</button>`;

  const playlistRemoveItem = context.playlistId
    ? `<button class="pop-item" data-menu-action="remove-from-playlist" data-playlist-id="${esc(context.playlistId)}" data-track="${esc(track.id)}">${icon("trash")}Remove from this playlist</button><div class="pop-sep"></div>`
    : "";

  openPopover(
    rect,
    `<button class="pop-item" data-menu-action="like" data-track="${esc(track.id)}">${liked ? icon("heartFill") : icon("heart")}${liked ? "Remove from liked" : "Add to liked songs"}</button>
     ${downloadItem}
     <button class="pop-item" data-menu-action="radio" data-track="${esc(track.id)}">${icon("radio")}Start recommendations from here</button>
     <div class="pop-sep"></div>
     ${playlistRemoveItem}
     <div class="pop-label">Add to playlist</div>
     ${playlists || '<div class="pop-item" style="color:#7d828a">No playlists yet</div>'}
     <button class="pop-item" data-menu-action="new-playlist" data-track="${esc(track.id)}">${icon("plus")}New playlist…</button>
     <div class="pop-sep"></div>
     <button class="pop-item" data-menu-action="dislike" data-track="${esc(track.id)}">${icon("block")}Not interested</button>`,
  );
}

popover.addEventListener("click", (event) => {
  const btn = event.target.closest("button");
  if (!btn) return;

  if (btn.dataset.addTo) {
    const playlist = store.playlists.find((pl) => pl.id === btn.dataset.addTo);
    const track = findTrack(btn.dataset.track);
    if (playlist && track) {
      if (!playlist.tracks.some((t) => t.id === track.id)) {
        playlist.tracks.push(track);
        taste.record("playlist", track);
        saveStore();
        renderSidebarPlaylists();
        if (state.view === "playlist") renderPlaylist(playlist.id);
        toast(`Added to ${playlist.name}`, "ok");
      } else {
        toast("Already in that playlist");
      }
    }
    closePopover();
    return;
  }

  const action = btn.dataset.menuAction;
  const track = findTrack(btn.dataset.track);
  if (action === "like") toggleLike(track);
  else if (action === "download") {
    closePopover();
    downloadTrack(track);
  } else if (action === "remove-download") {
    closePopover();
    removeDownload(track);
  } else if (action === "remove-from-playlist") {
    const plId = btn.dataset.playlistId;
    const playlist = store.playlists.find((pl) => pl.id === plId);
    if (playlist && track) {
      playlist.tracks = playlist.tracks.filter((t) => t.id !== track.id);
      saveStore();
      renderSidebarPlaylists();
      if (state.view === "playlist" && state.viewParams.id === plId) renderPlaylist(plId);
      toast(`Removed from ${playlist.name}`);
    }
    closePopover();
  } else if (action === "radio") startRadio(track);
  else if (action === "dislike") {
    taste.dislike(track);
    closePopover();
    toast("We'll play less like this", "ok");
    if (state.current && state.current.id === track.id) nextTrack(false);
  } else if (action === "new-playlist") {
    closePopover();
    openNewPlaylistModal(track);
  }
});

/* ------------------------------ modal ------------------------------ */

const modal = $("#modal");
const modalCard = $("#modalCard");

function openModal(html) {
  modalCard.innerHTML = html;
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  const input = modalCard.querySelector("input");
  if (input) setTimeout(() => input.focus(), 40);
}

function closeModal() {
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
}

modal.addEventListener("click", (event) => {
  if (event.target === modal) closeModal();
});

function openNewPlaylistModal(track = null) {
  openModal(`<h3>New playlist</h3><p>Give it a name. Tracks are added from any song's menu.</p>
    <input id="plName" maxlength="60" placeholder="Late night drive" />
    <div class="modal-actions">
      <button class="btn" data-modal="cancel">Cancel</button>
      <button class="btn primary" data-modal="create">Create</button>
    </div>`);

  const create = () => {
    const name = modalCard.querySelector("#plName").value.trim();
    if (!name) return;
    const playlist = { id: `pl_${Date.now().toString(36)}`, name, tracks: track ? [track] : [] };
    store.playlists.push(playlist);
    saveStore();
    renderSidebarPlaylists();
    closeModal();
    toast(`Playlist “${playlist.name}” created`, "ok");
    if (state.view === "library") renderLibrary();
  };

  modalCard.querySelector('[data-modal="create"]').addEventListener("click", create);
  modalCard.querySelector('[data-modal="cancel"]').addEventListener("click", closeModal);
  modalCard.querySelector("#plName").addEventListener("keydown", (event) => {
    if (event.key === "Enter") create();
  });
}

$("#newPlaylistBtn").addEventListener("click", () => openNewPlaylistModal());

/* ------------------------------ delegation: main view ------------------------------ */

view.addEventListener("click", (event) => {
  const menuBtn = event.target.closest("[data-menu]");
  if (menuBtn) {
    event.stopPropagation();
    const row = menuBtn.closest("[data-track-id]");
    if (row) {
      const listEl = row.closest("[data-list]");
      const listKey = listEl ? listEl.dataset.list : "";
      const playlistId = listKey.startsWith("playlist-") ? listKey.replace("playlist-", "") : null;
      openTrackMenu(findTrack(row.dataset.trackId), menuBtn.getBoundingClientRect(), { playlistId });
    }
    return;
  }

  const similarButton = event.target.closest("[data-similar-track]");
  if (similarButton) {
    event.preventDefault();
    event.stopPropagation();
    toggleSearchSimilar(similarButton);
    return;
  }

  const quick = event.target.closest("[data-quick]");
  if (quick) {
    $("#searchInput").value = quick.dataset.quick;
    runSearch(quick.dataset.quick);
    return;
  }

  const playAll = event.target.closest("[data-play-all]");
  if (playAll) {
    const listKey = playAll.dataset.playAll;
    const list = state.lists.get(listKey);
    if (list && list.length) {
      if (store.shuffle) {
        const shuffled = [...list].sort(() => Math.random() - 0.5);
        playFromList(shuffled, 0);
      } else {
        playFromList(list, 0);
      }
    }
    return;
  }

  const playlistLink = event.target.closest("[data-playlist]");
  if (playlistLink) {
    setView("playlist", { id: playlistLink.dataset.playlist });
    return;
  }

  const inlineNew = event.target.closest("#inlineNewPlaylist");
  if (inlineNew) {
    openNewPlaylistModal();
    return;
  }

  if (event.target.closest("#resetTaste")) {
    taste.reset();
    toast("Taste profile cleared");
    renderLibrary();
    return;
  }

  const deletePlaylist = event.target.closest("[data-delete-playlist]");
  if (deletePlaylist) {
    const id = deletePlaylist.dataset.deletePlaylist;
    const playlist = store.playlists.find((pl) => pl.id === id);
    if (!playlist) return;
    store.playlists = store.playlists.filter((pl) => pl.id !== id);
    saveStore();
    renderSidebarPlaylists();
    setView("library");
    toast(`Deleted “${playlist.name}”`);
    return;
  }

  const row = event.target.closest("[data-track-id]");
  if (row) {
    const listEl = row.closest("[data-list]");
    const listKey = listEl ? listEl.dataset.list : null;
    const list = listKey ? state.lists.get(listKey) : null;
    const track = findTrack(row.dataset.trackId);
    if (list && track) {
      playFromList(list, list.findIndex((t) => t.id === track.id));
    } else if (track) {
      playFromList([track], 0);
    }
  }
});

view.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const row = event.target.closest("[data-track-id]");
  if (!row) return;
  event.preventDefault();
  row.click();
});

/* ------------------------------ delegation: sidebar ------------------------------ */

$("#playlistList").addEventListener("click", (event) => {
  const item = event.target.closest("[data-playlist]");
  if (item) {
    setView("playlist", { id: item.dataset.playlist });
    $("#sidebar").classList.remove("open");
  }
});

/* ------------------------------ search input ------------------------------ */

const searchInput = $("#searchInput");

searchInput.addEventListener("input", () => {
  const value = searchInput.value.trim();
  clearTimeout(searchTimer);
  if (value.length < 2) return;
  searchTimer = setTimeout(() => runSearch(value), 420);
});

searchInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    clearTimeout(searchTimer);
    runSearch(searchInput.value);
  }
});

/* ------------------------------ keyboard ------------------------------ */

document.addEventListener("keydown", (event) => {
  const typing = /^(input|textarea)$/i.test(event.target.tagName) || event.target.isContentEditable;

  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    searchInput.focus();
    searchInput.select();
    return;
  }

  if (typing) return;

  if (event.code === "Space") {
    event.preventDefault();
    togglePlay();
  } else if (event.key === "ArrowRight" && event.shiftKey) {
    nextTrack(false);
  } else if (event.key === "ArrowLeft" && event.shiftKey) {
    prevTrack();
  } else if (event.key === "ArrowRight" && audio.duration) {
    audio.currentTime = Math.min(audio.duration, audio.currentTime + 5);
  } else if (event.key === "ArrowLeft" && audio.duration) {
    audio.currentTime = Math.max(0, audio.currentTime - 5);
  } else if (event.key.toLowerCase() === "m") {
    $("#volBtn").click();
  } else if (event.key.toLowerCase() === "l") {
    toggleLike();
  } else if (event.key === "/") {
    event.preventDefault();
    searchInput.focus();
  }
});

/* ------------------------------ media session ------------------------------ */

if ("mediaSession" in navigator) {
  try {
    navigator.mediaSession.setActionHandler("play", () => audio.play());
    navigator.mediaSession.setActionHandler("pause", () => audio.pause());
    navigator.mediaSession.setActionHandler("nexttrack", () => nextTrack(false));
    navigator.mediaSession.setActionHandler("previoustrack", prevTrack);
    navigator.mediaSession.setActionHandler("seekto", (details) => {
      if (details.seekTime != null) audio.currentTime = details.seekTime;
    });
  } catch {
    /* unsupported */
  }
}

const installAppBtn = $("#installAppBtn");
let installPrompt = null;
const isIOSDevice =
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
installAppBtn.hidden = isStandalone();

function showInstallHelp() {
  const instructions = isIOSDevice
    ? "<li>Safari me Share button tap karo.</li><li><b>Add to Home Screen</b> select karo.</li><li><b>Add</b> tap karke Tarang icon kholo.</li>"
    : "<li>Browser menu (⋮) kholo.</li><li><b>Install app</b> ya <b>Add to Home screen</b> choose karo.</li>";
  const secureNote = window.isSecureContext ? "" : "<p class=\"install-note\">PWA install ke liye HTTPS website chahiye.</p>";
  openModal(
    `<h3>Install Tarang</h3><p>App ko Home Screen par add karo:</p><ol class="install-steps">${instructions}</ol>${secureNote}<p class="install-note">Background playback best-effort hai. iOS ya YouTube iframe screen lock/background par playback rok sakte hain.</p><div class="modal-actions"><button class="btn primary" data-install-close>Done</button></div>`,
  );
  modalCard.querySelector("[data-install-close]").addEventListener("click", closeModal);
}

installAppBtn.addEventListener("click", async () => {
  if (isStandalone()) {
    toast("Tarang is already installed");
    return;
  }
  if (!installPrompt) {
    showInstallHelp();
    return;
  }

  const prompt = installPrompt;
  installPrompt = null;
  try {
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice.outcome === "accepted") toast("Tarang is installing", "ok");
  } catch (error) {
    console.error("[pwa] Install prompt failed:", error);
    toast("Could not open the install prompt", "err");
  }
});

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
});

window.addEventListener("appinstalled", () => {
  installPrompt = null;
  installAppBtn.hidden = true;
  toast("Tarang installed", "ok");
});

/* ------------------------------ boot ------------------------------ */

setRangeFill($("#seek"));
setRangeFill(volInput);
updateVolIcon();
updatePlayIcon();
$("#shuffleBtn").classList.toggle("active", store.shuffle);
$("#repeatBtn").classList.toggle("active", store.repeat !== "off");
$("#repeatBtn").classList.toggle("one-mode", store.repeat === "one");
renderSidebarPlaylists();
setView("home");
startPresenceTracking();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((error) => {
      console.error("[pwa] Service worker registration failed:", error);
    });
  });
}
