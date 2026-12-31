"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, apiPost, cacheAudioBlob, deleteCachedAudio, fetchTrackAudioBlob } from "@/lib/api";
import {
  AVOIDED_RECOMMENDATION_VARIANTS,
  computeWordTimings,
  createUuid,
  defaultStore,
  loadStore,
  sameRecommendedSong,
  saveStoreToLS,
  upgradeThumbnail,
} from "@/lib/store";
import { buildJournalOnRepeat, buildJournalTopArtists, splitArtistNames, taste } from "@/lib/taste";
import type {
  AudioQualityInfo,
  JamMemberInfo,
  JamRoom,
  LoungeListener,
  LoungeMessage,
  LyricLine,
  LyricWordTiming,
  LyricsResponse,
  Playlist,
  StoreState,
  ToastItem,
  Track,
  ViewName,
} from "@/lib/types";

export const HOME_QUICK = [
  "Arijit Singh",
  "Lo-fi",
  "Punjabi",
  "A. R. Rahman",
  "Indie",
  "90s Bollywood",
  "Devotional",
  "English pop",
];

const LAST_PLAYED_KEY = "tarang.last.v1";

function buildSilentWavDataUri(): string {
  // 44-byte WAV header + 4000 bytes of 8-bit unsigned 0x80 PCM silence (500 ms @ 8 kHz)
  const samples = 4000;
  const buf = new ArrayBuffer(44 + samples);
  const view = new DataView(buf);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples, true);
  writeStr(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 8000, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  writeStr(36, "data");
  view.setUint32(40, samples, true);
  new Uint8Array(buf, 44).fill(0x80);
  let bin = "";
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return `data:audio/wav;base64,${btoa(bin)}`;
}

function saveLastPlayback(track: Track | null, position: number) {
  if (typeof window === "undefined" || !track?.id) return;
  try {
    localStorage.setItem(
      LAST_PLAYED_KEY,
      JSON.stringify({
        track,
        position: Number.isFinite(position) && position > 0 ? Math.floor(position) : 0,
        savedAt: Date.now(),
      }),
    );
  } catch {
    /* private mode */
  }
}

function loadLastPlayback(
  fallbackRecents: Track[] = [],
  fallbackJournal: Track[] = [],
): { track: Track | null; position: number } {
  if (typeof window === "undefined") return { track: null, position: 0 };
  try {
    const raw = JSON.parse(localStorage.getItem(LAST_PLAYED_KEY) || "null");
    if (raw?.track?.id) {
      return {
        track: raw.track as Track,
        position: Math.max(0, Number(raw.position) || 0),
      };
    }
  } catch {
    /* ignore */
  }
  const fallback = fallbackRecents[0] || fallbackJournal[0] || null;
  return { track: fallback, position: 0 };
}

interface PopoverState {
  open: boolean;
  track: Track | null;
  rect: { right: number; bottom: number; top: number } | null;
  playlistId: string | null;
}

type ModalState =
  | { type: "none" }
  | { type: "new-playlist"; track: Track | null }
  | { type: "add-to-playlist"; track: Track }
  | { type: "jam"; prefillCode?: string }
  | { type: "install-help" };

interface JamClientState {
  active: boolean;
  code: string;
  clientId: string;
  name: string;
  hostId: string;
  version: number;
  track: Track | null;
  playing: boolean;
  basePos: number;
  receivedPerf: number;
  members: JamMemberInfo[];
  needsGesture: boolean;
}

interface TarangContextValue {
  store: StoreState;
  view: ViewName;
  viewParams: { id?: string };
  setView: (name: ViewName, params?: { id?: string }) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  runSearch: (q: string, syncInput?: boolean) => void;
  searchResults: Track[];
  searchLoading: boolean;
  searchError: string | null;
  sidebarOpen: boolean;
  setSidebarOpen: React.Dispatch<React.SetStateAction<boolean>>;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  scrolled: boolean;
  setScrolled: (v: boolean) => void;
  mainRef: React.RefObject<HTMLElement | null>;
  searchInputRef: React.RefObject<HTMLInputElement | null>;

  // Presence & Install
  presenceText: string;
  presenceState: string;
  regionCode: string;
  regionName: string;
  installVisible: boolean;
  handleInstallClick: () => void;

  // Lists & Playback
  current: Track | null;
  audioQuality: AudioQualityInfo | null;
  loadingTrack: boolean;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  bufferedPct: number;
  activeDownloads: Set<string>;
  registerList: (key: string, tracks: Track[]) => Track[];
  playFromList: (list: Track[], index: number, listKey?: string | null) => void;
  startTrack: (track: Track, fromRecommendation?: boolean) => Promise<void>;
  startRadio: (seed: Track) => Promise<void>;
  togglePlay: () => void;
  nextTrack: (auto?: boolean, skipRepeat?: boolean) => Promise<void>;
  prevTrack: () => void;
  seekToRatio: (ratio: number) => void;
  commitSeek: () => void;
  seekToTime: (seconds: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  toggleRepeat: () => void;
  toggleLike: (track?: Track | null) => void;
  dislikeTrack: (track: Track) => void;
  downloadTrack: (track: Track) => Promise<void>;
  removeDownload: (track: Track) => Promise<void>;

  // Playlists
  createPlaylist: (name: string, initialTrack?: Track | null) => void;
  savePlaylistFromTracks: (name: string, tracks: Track[]) => string | null;
  addTrackToPlaylist: (playlistId: string, track: Track) => void;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  deletePlaylist: (playlistId: string) => void;
  resetTaste: () => void;

  // Lyrics
  lyricsOpen: boolean;
  stageLyricsVisible: boolean;
  openLyrics: (show: boolean, withLyrics?: boolean) => void;
  toggleStageLyrics: () => void;
  lyricsMeta: string;
  lyricsData: LyricsResponse | null;
  lyricsLines: LyricLine[];
  lyricsTimings: LyricWordTiming[][];
  activeLyricIndex: number;
  activeWordIndex: number;
  lyricOffset: number;
  shiftLyricOffset: (delta: number, reset?: boolean) => void;

  // Popover & Modals & Toasts
  popover: PopoverState;
  openTrackMenu: (track: Track, rect: DOMRect, playlistId?: string | null) => void;
  closePopover: () => void;
  modal: ModalState;
  openNewPlaylistModal: (track?: Track | null) => void;
  openAddToPlaylistModal: (track: Track) => void;
  openJamModal: (prefillCode?: string) => void;
  closeModal: () => void;
  toasts: ToastItem[];
  toast: (message: string, kind?: ToastItem["kind"], persist?: boolean) => () => void;

  // Jam
  jamState: JamClientState;
  createJam: (name?: string) => Promise<void>;
  joinJam: (code: string, name?: string) => Promise<void>;
  leaveJam: () => void;
  syncJamAudioGesture: () => Promise<void>;
  copyText: (text: string, label?: string) => Promise<void>;
  shareTrack: (track: Track) => Promise<void>;

  // Live Lounge (Online Listeners & Chat)
  loungeOpen: boolean;
  setLoungeOpen: (open: boolean) => void;
  loungeVisitorId: string;
  loungeName: string;
  setLoungeName: (name: string) => void;
  shareListening: boolean;
  setShareListening: (share: boolean) => void;
  loungeListeners: LoungeListener[];
  loungeMessages: LoungeMessage[];
  loungeUnread: number;
  sendLoungeMessage: (text: string, includeCurrentTrack?: boolean, includeJam?: boolean) => Promise<boolean>;

  // Upcoming Queue
  queueOpen: boolean;
  setQueueOpen: (open: boolean) => void;
  upcomingTracks: Track[];
  addToQueue: (track: Track, playNext?: boolean) => void;
  removeFromQueue: (index: number) => void;
  moveInQueue: (fromIndex: number, toIndex: number) => void;
  clearQueue: () => void;
  playQueuedTrack: (index: number) => void;
  refreshRecommendations: () => Promise<void>;
}

const TarangContext = createContext<TarangContextValue | null>(null);

export function useTarang() {
  const ctx = useContext(TarangContext);
  if (!ctx) throw new Error("useTarang must be used inside TarangProvider");
  return ctx;
}

function getOrCreateStorageId(key: string): string {
  if (typeof window === "undefined") return "ssr";
  try {
    let id = localStorage.getItem(key);
    if (!id) {
      id = createUuid();
      localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return createUuid();
  }
}

export function TarangProvider({ children }: { children: React.ReactNode }) {
  const [store, setStore] = useState<StoreState>(() => defaultStore());
  const [hydrated, setHydrated] = useState(false);

  const [view, setViewState] = useState<ViewName>("home");
  const [viewParams, setViewParams] = useState<{ id?: string }>({});
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const [presenceText, setPresenceText] = useState("Connecting…");
  const [presenceState, setPresenceState] = useState("connecting");
  const [regionCode, setRegionCode] = useState("");
  const [regionName, setRegionName] = useState("");
  const [installVisible, setInstallVisible] = useState(true);

  const [loungeOpen, setLoungeOpenState] = useState(false);
  const loungeOpenRef = useRef(false);
  const [loungeVisitorId, setLoungeVisitorId] = useState("");
  const [loungeName, setLoungeNameState] = useState("");
  const [shareListening, setShareListeningState] = useState(true);
  const [loungeListeners, setLoungeListeners] = useState<LoungeListener[]>([]);
  const [loungeMessages, setLoungeMessages] = useState<LoungeMessage[]>([]);
  const [loungeUnread, setLoungeUnread] = useState(0);
  const seenLoungeIdsRef = useRef<Set<string>>(new Set());
  const [queueOpen, setQueueOpen] = useState(false);
  const [upcomingTracks, setUpcomingTracks] = useState<Track[]>([]);
  const userQueueRef = useRef<Track[]>([]);

  const setLoungeOpen = useCallback((open: boolean) => {
    loungeOpenRef.current = open;
    setLoungeOpenState(open);
    if (open) setLoungeUnread(0);
  }, []);

  const [current, setCurrent] = useState<Track | null>(null);
  const [audioQuality, setAudioQuality] = useState<AudioQualityInfo | null>(null);
  const [loadingTrack, setLoadingTrack] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [activeDownloads, setActiveDownloads] = useState<Set<string>>(() => new Set());

  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [stageLyricsVisible, setStageLyricsVisible] = useState(false);
  const [lyricsMeta, setLyricsMeta] = useState("Nothing playing");
  const [lyricsData, setLyricsData] = useState<LyricsResponse | null>(null);
  const [lyricsLines, setLyricsLines] = useState<LyricLine[]>([]);
  const [lyricsTimings, setLyricsTimings] = useState<LyricWordTiming[][]>([]);
  const [activeLyricIndex, setActiveLyricIndex] = useState(-1);
  const [activeWordIndex, setActiveWordIndex] = useState(-1);
  const [lyricOffset, setLyricOffsetState] = useState(0);

  const [popover, setPopover] = useState<PopoverState>({ open: false, track: null, rect: null, playlistId: null });
  const [modal, setModal] = useState<ModalState>({ type: "none" });
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [jamState, setJamState] = useState<JamClientState>(() => ({
    active: false,
    code: "",
    clientId: "",
    name: "",
    hostId: "",
    version: 0,
    track: null,
    playing: false,
    basePos: 0,
    receivedPerf: 0,
    members: [],
    needsGesture: false,
  }));

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioPoolRef = useRef<[HTMLAudioElement, HTMLAudioElement] | null>(null);
  const activeSlotRef = useRef<0 | 1>(0);
  const standbyUnlockedRef = useRef(false);
  const standbyUnlockingRef = useRef(false);
  const stagedTrackRef = useRef<{ slot: 0 | 1; trackId: string; blobUrl: string } | null>(null);
  const slotBlobUrlsRef = useRef<[string | null, string | null]>([null, null]);
  const prefetchStateRef = useRef<{ id: string; abort: AbortController } | null>(null);
  const headPrewarmedIdRef = useRef<string | null>(null);
  const blobFailedIdRef = useRef<string | null>(null);
  const keepaliveCtxRef = useRef<AudioContext | null>(null);
  const keepaliveAudioRef = useRef<HTMLAudioElement | null>(null);
  const keepaliveRunningRef = useRef(false);
  const transitioningAudioRef = useRef(false);
  const lastMediaPosUpdateRef = useRef(0);
  const upcomingTrackRef = useRef<Track | null>(null);
  const readyRecRef = useRef<{ seedId: string; track: Track } | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const installPromptRef = useRef<any>(null);

  // Mutable refs for playback/recommendations/jam without stale closures
  const storeRef = useRef(store);
  storeRef.current = store;
  const currentRef = useRef<Track | null>(null);
  currentRef.current = current;
  const loadingRef = useRef(false);
  loadingRef.current = loadingTrack;
  const lyricsOpenRef = useRef(false);
  lyricsOpenRef.current = lyricsOpen;

  const listsRef = useRef<Map<string, Track[]>>(new Map());
  const registryRef = useRef<Map<string, Track>>(new Map());
  const activeListRef = useRef<{ key: string | null; tracks: Track[]; index: number } | null>(null);
  const sessionRef = useRef<{ track: Track; startedAt: number } | null>(null);
  const recTokenRef = useRef(0);
  const recSeedIdRef = useRef<string | null>(null);
  const recPromiseRef = useRef<Promise<Track | null>>(Promise.resolve(null));
  const queueRef = useRef<Track[]>([]);
  const advancingRef = useRef(false);
  const advanceTokenRef = useRef(0);
  const startTrackTokenRef = useRef(0);
  const consecutiveErrorsRef = useRef(0);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchQueryRef = useRef("");
  const loadedLyricsIdRef = useRef<string | null>(null);
  const lyricOffsetRef = useRef(0);
  const lyricsLinesRef = useRef<LyricLine[]>([]);
  const lyricsTimingsRef = useRef<LyricWordTiming[][]>([]);
  const activeLyricRef = useRef(-1);
  const activeWordRef = useRef(-1);
  const restorePosRef = useRef(0);
  const pendingResumePosRef = useRef<number | null>(null);
  const lastSavedPosAtRef = useRef(0);

  const jamRef = useRef({
    active: false,
    code: "",
    clientId: "",
    name: "",
    hostId: "",
    version: 0,
    track: null as Track | null,
    playing: false,
    basePos: 0,
    receivedPerf: 0,
    members: [] as JamMemberInfo[],
    applyingRemote: false,
    switchingTrack: false,
    cueTrackId: null as string | null,
    needsFirstSync: false,
    lastRemoteSeekAt: 0,
    halfRttSec: 0.08,
    needsGesture: false,
    pendingSeek: null as number | null,
    seekTimer: null as ReturnType<typeof setTimeout> | null,
    remoteTimer: null as ReturnType<typeof setTimeout> | null,
    driftTimer: null as ReturnType<typeof setInterval> | null,
    pollTimer: null as ReturnType<typeof setInterval> | null,
    eventSource: null as EventSource | null,
  });

  const updateStore = useCallback((updater: (prev: StoreState) => StoreState) => {
    setStore((prev) => {
      const next = updater(prev);
      storeRef.current = next;
      saveStoreToLS(next);
      return next;
    });
  }, []);

  const toast = useCallback((message: string, kind: ToastItem["kind"] = "", persist = false) => {
    const id = createUuid();
    setToasts((prev) => [...prev, { id, message, kind }]);
    const dismiss = () => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    };
    if (!persist) {
      setTimeout(dismiss, 2800);
    }
    return dismiss;
  }, []);

  const updateToastText = useCallback((idPrefixMatch: string, newText: string) => {
    setToasts((prev) =>
      prev.map((t) => (t.kind === "downloading" && t.message.includes(idPrefixMatch) ? { ...t, message: newText } : t)),
    );
  }, []);

  const syncJamSnapshot = useCallback(() => {
    const j = jamRef.current;
    setJamState({
      active: j.active,
      code: j.code,
      clientId: j.clientId,
      name: j.name,
      hostId: j.hostId,
      version: j.version,
      track: j.track,
      playing: j.playing,
      basePos: j.basePos,
      receivedPerf: j.receivedPerf,
      members: [...j.members],
      needsGesture: j.needsGesture,
    });
  }, []);

  const copyText = useCallback(
    async (text: string, label = "Copied") => {
      try {
        await navigator.clipboard.writeText(text);
        toast(label, "ok");
      } catch {
        toast(text, "ok");
      }
    },
    [toast],
  );

  const shareTrack = useCallback(
    async (track: Track) => {
      if (!track?.id) return;
      const url = `${window.location.origin}/?track=${encodeURIComponent(track.id)}`;
      const title = `${track.title} · Tarang`;
      const text = `Listen to "${track.title}" by ${track.artist} on Tarang`;
      if (typeof navigator.share === "function") {
        try {
          await navigator.share({ title, text, url });
          return;
        } catch (err) {
          if ((err as Error)?.name === "AbortError") return;
        }
      }
      await copyText(url, "Song link copied");
    },
    [copyText],
  );

  // Hydrate client state
  useEffect(() => {
    const loaded = loadStore();
    storeRef.current = loaded;
    setStore(loaded);

    const { track: lastTrack, position: lastPos } = loadLastPlayback(loaded.recents, loaded.journal);
    if (lastTrack?.id && !currentRef.current) {
      const restored: Track = { ...lastTrack, thumbnail: upgradeThumbnail(lastTrack.thumbnail) };
      currentRef.current = restored;
      setCurrent(restored);
      const dur = restored.duration || 0;
      setDuration(dur);
      const clampedPos = dur > 3 ? Math.min(lastPos, dur - 2) : 0;
      restorePosRef.current = clampedPos;
      setCurrentTime(clampedPos);
      const savedOffset = Number(loaded.lyricOffsets?.[restored.id]) || 0;
      lyricOffsetRef.current = savedOffset;
      setLyricOffsetState(savedOffset);
    }

    const cid = getOrCreateStorageId("tarang.jam.client");
    jamRef.current.clientId = cid;
    try {
      jamRef.current.name = localStorage.getItem("tarang.jam.name") || "";
    } catch {
      /* ignore */
    }
    syncJamSnapshot();

    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true;
    setInstallVisible(!isStandalone);

    setHydrated(true);
  }, [syncJamSnapshot]);

  // Register Service Worker & PWA install prompt
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then((reg) => reg.update().catch(() => {}))
        .catch((err) => {
          console.error("[pwa] Service worker registration failed:", err);
        });
    }
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      installPromptRef.current = e;
    };
    const onAppInstalled = () => {
      installPromptRef.current = null;
      setInstallVisible(false);
      toast("Tarang installed", "ok");
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, [toast]);

  // Presence polling + Live Lounge identity/SSE
  const presenceMetaRef = useRef<{
    name: string;
    share: boolean;
    track: Track | null;
    jamCode: string | null;
  }>({ name: "", share: true, track: null, jamCode: null });

  useEffect(() => {
    try {
      const savedName = localStorage.getItem("tarang.loungeName.v1") || "";
      const savedShare = localStorage.getItem("tarang.shareListening.v1");
      if (savedName) setLoungeNameState(savedName);
      if (savedShare === "0") setShareListeningState(false);
    } catch {}
    const id = getOrCreateStorageId("tarang.presence.v1");
    setLoungeVisitorId(id);
  }, []);

  const setLoungeName = useCallback((name: string) => {
    const clean = name.replace(/\s+/g, " ").trim().slice(0, 24);
    setLoungeNameState(clean);
    try {
      if (clean) localStorage.setItem("tarang.loungeName.v1", clean);
      else localStorage.removeItem("tarang.loungeName.v1");
    } catch {}
  }, []);

  const setShareListening = useCallback((share: boolean) => {
    setShareListeningState(share);
    try {
      localStorage.setItem("tarang.shareListening.v1", share ? "1" : "0");
    } catch {}
  }, []);

  useEffect(() => {
    presenceMetaRef.current = {
      name: loungeName,
      share: shareListening,
      track: shareListening && current ? current : null,
      jamCode: jamState.active ? jamState.code : null,
    };
  }, [loungeName, shareListening, current, jamState.active, jamState.code]);

  const pingPresence = useCallback(async () => {
    const visitorId = getOrCreateStorageId("tarang.presence.v1");
    const meta = presenceMetaRef.current;
    try {
      const data = await apiPost<{ activeVisitors: number; country?: string; countryName?: string }>("/api/presence", {
        id: visitorId,
        ...(meta.name ? { name: meta.name } : {}),
        track: meta.track
          ? {
              id: meta.track.id,
              title: meta.track.title,
              artist: meta.track.artist,
              duration: meta.track.duration,
              thumbnail: meta.track.thumbnail,
            }
          : null,
        jamCode: meta.jamCode,
      });
      const count = Number(data?.activeVisitors) || 1;
      setPresenceText(`${count} online`);
      setPresenceState("live");
      if (typeof data?.country === "string" && data.country) setRegionCode(data.country);
      if (typeof data?.countryName === "string" && data.countryName) setRegionName(data.countryName);
    } catch {
      setPresenceText("Online count unavailable");
      setPresenceState("unavailable");
    }
  }, []);

  useEffect(() => {
    let pending = false;
    const run = async () => {
      if (pending) return;
      pending = true;
      try {
        await pingPresence();
      } finally {
        pending = false;
      }
    };
    void run();
    const timer = setInterval(run, 20_000);
    const onVis = () => {
      if (document.visibilityState === "visible") void run();
    };
    const onPageHide = () => {
      try {
        const visitorId = getOrCreateStorageId("tarang.presence.v1");
        navigator.sendBeacon?.("/api/presence/leave", JSON.stringify({ id: visitorId }));
      } catch {}
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [pingPresence]);

  // Debounced presence update when current song, nickname, or share toggle changes
  useEffect(() => {
    if (!hydrated) return;
    const timer = setTimeout(() => {
      void pingPresence();
    }, 600);
    return () => clearTimeout(timer);
  }, [hydrated, current?.id, loungeName, shareListening, jamState.active, jamState.code, pingPresence]);

  // Live Lounge SSE (keeps listeners, chat, and unread notification badge live)
  useEffect(() => {
    if (!loungeVisitorId) return;
    const visitorId = loungeVisitorId;
    let es: EventSource | null = null;
    let closed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (closed) return;
      es = new EventSource(`/api/lounge/events?clientId=${encodeURIComponent(visitorId)}`);
      es.addEventListener("state", (event) => {
        try {
          const data = JSON.parse((event as MessageEvent).data) as {
            activeVisitors: number;
            listeners: LoungeListener[];
            messages: LoungeMessage[];
          };
          if (typeof data.activeVisitors === "number") {
            setPresenceText(`${Math.max(1, data.activeVisitors)} online`);
            setPresenceState("live");
          }
          if (Array.isArray(data.listeners)) setLoungeListeners(data.listeners);
          if (Array.isArray(data.messages)) {
            for (const m of data.messages) seenLoungeIdsRef.current.add(m.id);
            setLoungeMessages(data.messages);
          }
        } catch {}
      });
      es.addEventListener("listeners", (event) => {
        try {
          const data = JSON.parse((event as MessageEvent).data) as {
            activeVisitors: number;
            listeners: LoungeListener[];
          };
          if (typeof data.activeVisitors === "number") {
            setPresenceText(`${Math.max(1, data.activeVisitors)} online`);
          }
          if (Array.isArray(data.listeners)) setLoungeListeners(data.listeners);
        } catch {}
      });
      es.addEventListener("message", (event) => {
        try {
          const msg = JSON.parse((event as MessageEvent).data) as LoungeMessage;
          if (seenLoungeIdsRef.current.has(msg.id)) return;
          seenLoungeIdsRef.current.add(msg.id);
          setLoungeMessages((prev) => {
            if (prev.some((m) => m.id === msg.id)) return prev;
            const next = [...prev, msg];
            return next.length > 80 ? next.slice(-80) : next;
          });
          if (!loungeOpenRef.current && msg.senderId !== visitorId) {
            setLoungeUnread((c) => c + 1);
            const preview =
              msg.text ||
              (msg.jamCode ? `Shared Jam · ${msg.jamCode}` : msg.track ? `Dropped "${msg.track.title}"` : "New message");
            toast(`${msg.senderName}: ${preview}`);
          }
        } catch {}
      });
      es.onerror = () => {
        if (es) {
          es.close();
          es = null;
        }
        if (!closed && !reconnectTimer) {
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            connect();
          }, 5000);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (es) es.close();
    };
  }, [loungeVisitorId, toast]);

  const sendLoungeMessage = useCallback(
    async (text: string, includeCurrentTrack = false, includeJam = false): Promise<boolean> => {
      const visitorId = loungeVisitorId || getOrCreateStorageId("tarang.presence.v1");
      const trimmed = text.trim();
      const attached = includeCurrentTrack && current
        ? {
            id: current.id,
            title: current.title,
            artist: current.artist,
            duration: current.duration,
            thumbnail: current.thumbnail,
          }
        : null;
      const attachedJam = includeJam && jamState.active && jamState.code ? jamState.code : null;
      if (!trimmed && !attached && !attachedJam) return false;
      try {
        const res = await apiPost<{ ok: boolean; message: LoungeMessage }>("/api/lounge/chat", {
          id: visitorId,
          ...(loungeName ? { name: loungeName } : {}),
          text: trimmed,
          track: attached,
          ...(attachedJam ? { jamCode: attachedJam } : {}),
        });
        if (res?.message) {
          setLoungeMessages((prev) => {
            if (prev.some((m) => m.id === res.message.id)) return prev;
            const next = [...prev, res.message];
            return next.length > 80 ? next.slice(-80) : next;
          });
        }
        return true;
      } catch (err) {
        toast((err as Error)?.message || "Failed to send message", "err");
        return false;
      }
    },
    [loungeVisitorId, loungeName, current, jamState.active, jamState.code, toast],
  );

  const registerList = useCallback((key: string, tracks: Track[]) => {
    const seen = new Set<string>();
    const clean = tracks
      .filter((t) => t && t.id && !seen.has(t.id) && seen.add(t.id))
      .map((t) => {
        const upgraded = { ...t, thumbnail: upgradeThumbnail(t.thumbnail) };
        registryRef.current.set(upgraded.id, upgraded);
        return upgraded;
      });
    listsRef.current.set(key, clean);
    return clean;
  }, []);

  const expectedJamPos = useCallback(() => {
    const j = jamRef.current;
    if (!j.active) return 0;
    const audio = audioRef.current;
    const latencyComp = j.playing ? j.halfRttSec : 0;
    const elapsed = j.playing ? Math.max(0, (performance.now() - j.receivedPerf) / 1000) : 0;
    const raw = Math.max(0, j.basePos + elapsed + latencyComp);
    const dur =
      audio && Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : j.track?.duration || 0;
    return dur > 0 ? Math.min(raw, dur) : raw;
  }, []);

  const applyRemoteSeek = useCallback((targetPos: number, minDelta = 0.25) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(targetPos) || targetPos < 0) return;
    const j = jamRef.current;
    j.applyingRemote = true;
    j.lastRemoteSeekAt = performance.now();
    if (j.remoteTimer) clearTimeout(j.remoteTimer);
    try {
      if (audio.readyState >= 1) {
        const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
        const clamped = dur > 0 ? Math.min(targetPos, Math.max(0, dur - 0.3)) : targetPos;
        if (Math.abs(audio.currentTime - clamped) > minDelta) {
          audio.currentTime = clamped;
        }
      } else {
        j.pendingSeek = targetPos;
      }
    } catch {
      /* ignore seek before ready */
    }
    j.remoteTimer = setTimeout(() => {
      j.applyingRemote = false;
    }, 300);
  }, []);

  const getBufferedAhead = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return 0;
    try {
      const t = audio.currentTime || 0;
      for (let i = 0; i < audio.buffered.length; i++) {
        if (audio.buffered.start(i) <= t + 0.5 && audio.buffered.end(i) > t) {
          return Math.max(0, audio.buffered.end(i) - t);
        }
      }
    } catch {
      /* ignore */
    }
    return 0;
  }, []);

  const syncJamPlayback = useCallback(
    (justStarted = false) => {
      const audio = audioRef.current;
      const j = jamRef.current;
      if (!audio || !j.active || !j.track || !j.playing || audio.paused || loadingRef.current || j.applyingRemote || audio.seeking) {
        return;
      }
      if (currentRef.current?.id !== j.track.id || audio.readyState < 3) return;

      const expected = expectedJamPos();
      const diff = expected - (audio.currentTime || 0);
      const absDiff = Math.abs(diff);
      const seekCooldownOk = performance.now() - j.lastRemoteSeekAt > 5500;

      if (absDiff > (justStarted ? 1.2 : 2.4) && seekCooldownOk) {
        if (audio.playbackRate !== 1) audio.playbackRate = 1;
        applyRemoteSeek(expected + 0.15);
        return;
      }

      if (absDiff > 0.25) {
        const ahead = getBufferedAhead();
        if (diff > 0 && ahead < 3.0) {
          if (audio.playbackRate !== 1) audio.playbackRate = 1;
          return;
        }
        if ("preservesPitch" in audio) audio.preservesPitch = true;
        const rate = Math.max(0.95, Math.min(1.06, 1 + diff * 0.1));
        if (Math.abs(audio.playbackRate - rate) > 0.01) audio.playbackRate = rate;
      } else if (audio.playbackRate !== 1) {
        audio.playbackRate = 1;
      }
    },
    [applyRemoteSeek, expectedJamPos, getBufferedAhead],
  );

  const saveJamSession = useCallback((code: string, name: string) => {
    try {
      if (code) sessionStorage.setItem("tarang.jam.session", JSON.stringify({ code, name: name || "" }));
      else sessionStorage.removeItem("tarang.jam.session");
      if (name) localStorage.setItem("tarang.jam.name", name);
    } catch {
      /* ignore */
    }
  }, []);

  const leaveJamLocal = useCallback(
    (notifyServer = true) => {
      const j = jamRef.current;
      const prevCode = j.code;
      if (j.eventSource) {
        j.eventSource.close();
        j.eventSource = null;
      }
      if (j.driftTimer) clearInterval(j.driftTimer);
      if (j.pollTimer) clearInterval(j.pollTimer);
      if (audioRef.current && audioRef.current.playbackRate !== 1) {
        audioRef.current.playbackRate = 1;
      }
      j.active = false;
      j.cueTrackId = null;
      j.code = "";
      j.hostId = "";
      j.version = 0;
      j.track = null;
      j.members = [];
      j.needsGesture = false;
      j.pendingSeek = null;
      saveJamSession("", j.name);
      syncJamSnapshot();

      if (notifyServer && prevCode) {
        apiPost("/api/jam/leave", { code: prevCode, clientId: j.clientId }).catch(() => {});
      }
    },
    [saveJamSession, syncJamSnapshot],
  );

  const broadcastJamUpdate = useCallback(
    async (action: string, patch: { track?: Track | null; playing?: boolean; position?: number } = {}) => {
      const j = jamRef.current;
      if (!j.active || !j.code) return;
      if (patch.track) j.track = patch.track;
      if (typeof patch.playing === "boolean") j.playing = patch.playing;
      if (typeof patch.position === "number") {
        j.basePos = patch.position;
        j.receivedPerf = performance.now();
      }

      try {
        const data = await apiPost<{ room?: JamRoom }>("/api/jam/update", {
          code: j.code,
          clientId: j.clientId,
          name: j.name || undefined,
          action,
          ...patch,
        });
        if (data?.room) {
          j.version = Math.max(j.version, data.room.version);
          j.members = data.room.members || j.members;
          syncJamSnapshot();
        }
      } catch (err: any) {
        if (err?.message?.includes("not found") || err?.message?.includes("ended")) {
          leaveJamLocal(false);
          toast("Jam session ended", "err");
        }
      }
    },
    [leaveJamLocal, syncJamSnapshot, toast],
  );

  const broadcastJamSeek = useCallback(
    (pos: number) => {
      const j = jamRef.current;
      const cur = currentRef.current;
      const audio = audioRef.current;
      if (!j.active || !cur || cur.id !== j.track?.id) return;
      if (j.seekTimer) clearTimeout(j.seekTimer);
      j.seekTimer = setTimeout(() => {
        if (jamRef.current.active && currentRef.current?.id === jamRef.current.track?.id) {
          void broadcastJamUpdate("seek", { playing: !(audio?.paused ?? true), position: Number(pos) || 0 });
        }
      }, 150);
    },
    [broadcastJamUpdate],
  );

  // Lyrics loading
  const loadLyricsForTrack = useCallback(
    async (track: Track | null) => {
      if (!track) {
        setLyricsMeta("Nothing playing");
        setLyricsData(null);
        setLyricsLines([]);
        setLyricsTimings([]);
        lyricsLinesRef.current = [];
        lyricsTimingsRef.current = [];
        return;
      }
      if (loadedLyricsIdRef.current === track.id && lyricsLinesRef.current.length > 0) {
        return;
      }
      loadedLyricsIdRef.current = track.id;
      const savedOffset = Number(storeRef.current.lyricOffsets?.[track.id]) || 0;
      lyricOffsetRef.current = savedOffset;
      setLyricOffsetState(savedOffset);
      setLyricsMeta(`${track.artist} · searching…`);
      setLyricsData(null);
      setLyricsLines([]);
      setLyricsTimings([]);
      setActiveLyricIndex(-1);
      setActiveWordIndex(-1);
      activeLyricRef.current = -1;
      activeWordRef.current = -1;
      lyricsLinesRef.current = [];
      lyricsTimingsRef.current = [];

      try {
        const params = new URLSearchParams({
          id: track.id,
          title: track.title,
          artist: track.artist,
          duration: String(track.duration || 0),
        });
        const data = await api<LyricsResponse>(`/api/lyrics?${params}`);
        if (currentRef.current?.id !== track.id) return;

        setLyricsData(data);
        if (!data.found) {
          setLyricsMeta(`${track.artist} · lyrics not found`);
          return;
        }
        const source = data.source || "LRCLIB";
        if (data.synced && data.lines.length) {
          const timings = data.lines.map((line, i) => computeWordTimings(line, data.lines[i + 1]?.t));
          lyricsLinesRef.current = data.lines;
          lyricsTimingsRef.current = timings;
          setLyricsLines(data.lines);
          setLyricsTimings(timings);
          setLyricsMeta(`${track.artist} · synced (${source})`);
        } else {
          setLyricsMeta(`${track.artist} · ${source}`);
        }
      } catch {
        if (currentRef.current?.id !== track.id) return;
        setLyricsMeta("Lyrics unavailable");
        setLyricsData({ found: false, synced: false, lines: [], plain: "" });
      }
    },
    [],
  );

  // Recommendations engine
  const memoryTracks = useCallback(() => {
    const s = storeRef.current;
    return [
      ...registryRef.current.values(),
      ...s.recents,
      ...Object.values(s.liked),
      ...s.playlists.flatMap((pl) => pl.tracks || []),
      ...s.journal,
    ];
  }, []);

  const rankRecommendations = useCallback((candidates: Track[], seed: Track) => {
    const s = storeRef.current;
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();
    const normTitle = (raw: string) =>
      raw
        .toLowerCase()
        .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    const seedNorm = normTitle(seed.title || "");
    if (seedNorm) seenTitles.add(seedNorm);

    const accepted: Track[] = [];
    const recentJournal = s.journal.slice(0, 45);
    const playedTracks = [seed, ...recentJournal];
    const junkArtist = /\b(dance hits|uk dance|club music|progressive house|edm house|pop tracks|karaoke|ringtone|tribute band)\b/i;

    for (const track of candidates) {
      const tNorm = normTitle(track?.title || "");
      if (
        !track?.id ||
        track.id === seed.id ||
        seenIds.has(track.id) ||
        (tNorm && seenTitles.has(tNorm)) ||
        playedTracks.some((played) => sameRecommendedSong(track, played)) ||
        accepted.some((prev) => sameRecommendedSong(track, prev)) ||
        AVOIDED_RECOMMENDATION_VARIANTS.test(track.title || "") ||
        junkArtist.test(track.artist || "")
      ) {
        continue;
      }
      seenIds.add(track.id);
      if (tNorm) seenTitles.add(tNorm);
      accepted.push(track);
    }
    if (!accepted.length) return [];
    const playedIds = recentJournal.map((e) => e.id);
    const ranked = taste.rank(accepted, { excludeIds: playedIds, seed, limit: 35 });

    // Interleave by primary artist so consecutive tracks never spam one artist
    const pool = [...ranked];
    const diversified: Track[] = [];
    const artistCounts = new Map<string, number>();
    let lastArtist = (splitArtistNames(seed.artist)[0] || "").toLowerCase();

    while (pool.length > 0 && diversified.length < 30) {
      let pickIdx = pool.findIndex((t) => {
        const a = (splitArtistNames(t.artist)[0] || "").toLowerCase();
        return a !== lastArtist && (artistCounts.get(a) || 0) < 3;
      });
      if (pickIdx === -1) {
        pickIdx = pool.findIndex((t) => {
          const a = (splitArtistNames(t.artist)[0] || "").toLowerCase();
          return a !== lastArtist;
        });
      }
      if (pickIdx === -1) pickIdx = 0;
      const [picked] = pool.splice(pickIdx, 1);
      diversified.push(picked);
      const a = (splitArtistNames(picked.artist)[0] || "").toLowerCase();
      if (a) {
        lastArtist = a;
        artistCounts.set(a, (artistCounts.get(a) || 0) + 1);
      }
    }
    return diversified;
  }, []);

  const fetchRecommendations = useCallback(
    async (seed: Track) => {
      const s = storeRef.current;
      const topJournal = buildJournalOnRepeat(s.journal, s.liked, 4);
      const anchorFav = topJournal.find((t) => t.id !== seed.id) || null;

      const relCalls = [
        api<{ tracks?: Track[] }>(`/api/related?id=${encodeURIComponent(seed.id)}&limit=30`).catch(() => ({ tracks: [] as Track[] })),
        ...(anchorFav
          ? [api<{ tracks?: Track[] }>(`/api/related?id=${encodeURIComponent(anchorFav.id)}&limit=18`).catch(() => ({ tracks: [] as Track[] }))]
          : []),
      ];

      const relResults = await Promise.all(relCalls);
      let candidates: Track[] = relResults.flatMap((r) => (Array.isArray(r.tracks) ? r.tracks : []));

      if (candidates.length < 22) {
        const queries: string[] = [];
        const primarySeedArtist = splitArtistNames(seed.artist)[0];
        if (primarySeedArtist) queries.push(`${primarySeedArtist} songs`);
        const topJournalArtists = buildJournalTopArtists(s.journal, s.liked, 2);
        for (const a of topJournalArtists) {
          if (a.name && a.name.toLowerCase() !== primarySeedArtist?.toLowerCase()) {
            queries.push(`${a.name} songs`);
          }
        }
        if (!queries.length && seed.title) queries.push(seed.title);

        const searchResults = await Promise.all(
          queries.slice(0, 3).map((q) =>
            api<{ tracks?: Track[] }>(`/api/search?q=${encodeURIComponent(q)}&limit=16`).catch(() => ({ tracks: [] as Track[] })),
          ),
        );
        for (const res of searchResults) {
          if (Array.isArray(res.tracks)) candidates = [...candidates, ...res.tracks];
        }
      }

      // Only fall back to local memoryTracks if API returned almost nothing
      if (candidates.length < 8) {
        candidates = [...candidates, ...memoryTracks()];
      }
      return rankRecommendations(candidates, seed);
    },
    [memoryTracks, rankRecommendations],
  );

  const findNextRecommendation = useCallback(
    async (seed: Track): Promise<Track | null> => {
      const s = storeRef.current;
      while (queueRef.current.length > 0) {
        const candidate = queueRef.current.shift();
        if (candidate && candidate.id !== seed.id && !s.journal.some((p) => sameRecommendedSong(candidate, p))) {
          return candidate;
        }
      }
      const ranked = await fetchRecommendations(seed);
      if (!ranked.length) return null;

      if (s.shuffle) {
        const pickIdx = Math.floor(Math.random() * Math.min(5, ranked.length));
        const [picked] = ranked.splice(pickIdx, 1);
        queueRef.current = ranked;
        return picked;
      }
      const [first, ...rest] = ranked;
      queueRef.current = rest;
      return first;
    },
    [fetchRecommendations],
  );

  const syncUpcomingQueue = useCallback(() => {
    const list = activeListRef.current;
    const listRest =
      list && list.tracks.length > 0 && list.index + 1 < list.tracks.length
        ? list.tracks.slice(list.index + 1)
        : [];
    const merged: Track[] = [];
    const seen = new Set<string>();
    for (const t of [...userQueueRef.current, ...listRest, ...queueRef.current]) {
      if (!t?.id || seen.has(t.id) || t.id === currentRef.current?.id) continue;
      seen.add(t.id);
      merged.push(t);
    }
    setUpcomingTracks(merged);
  }, []);

  const startAudioKeepalive = useCallback(() => {
    try {
      let kaEl = keepaliveAudioRef.current;

      if (!kaEl) {
        kaEl = new Audio();
        kaEl.setAttribute("playsinline", "");
        kaEl.setAttribute("x-webkit-airplay", "deny");
        kaEl.preload = "auto";
        kaEl.loop = true;
        kaEl.volume = 0.01;
        kaEl.src = buildSilentWavDataUri();
        keepaliveAudioRef.current = kaEl;
      } else if (!kaEl.getAttribute("src")) {
        kaEl.src = buildSilentWavDataUri();
      }

      keepaliveRunningRef.current = true;
      if (kaEl.paused) {
        void kaEl.play().catch(() => {});
      }
    } catch {
      /* ignore autoplay restrictions */
    }
  }, []);

  const pauseAudioKeepalive = useCallback(() => {
    keepaliveRunningRef.current = false;
    const kaEl = keepaliveAudioRef.current;
    if (kaEl && !kaEl.paused) {
      kaEl.pause();
    }
    const ctx = keepaliveCtxRef.current;
    if (ctx && ctx.state === "running") {
      void ctx.suspend().catch(() => {});
    }
  }, []);

  const stageUpcomingOnStandby = useCallback((track: Track | null | undefined, fullBlob = false) => {
    if (!track?.id) return;
    upcomingTrackRef.current = track;
    if (standbyUnlockingRef.current) return;
    const pool = audioPoolRef.current;
    if (!pool) return;
    const standbySlot: 0 | 1 = activeSlotRef.current === 0 ? 1 : 0;
    const standby = pool[standbySlot];
    const targetId = track.id;

    // Already staged as a ready blob URL in memory
    if (stagedTrackRef.current?.trackId === targetId && !standby.error) {
      return;
    }

    // Stage 1 (immediately when current song starts): single lightweight HEAD prewarm of server RAM head.
    // Tracked via headPrewarmedIdRef so timeupdate never spams repeated HEAD requests.
    if (!fullBlob) {
      if (headPrewarmedIdRef.current === targetId) return;
      headPrewarmedIdRef.current = targetId;
      fetch(`/api/stream?id=${encodeURIComponent(targetId)}&prefetch=1`, {
        method: "HEAD",
      }).catch(() => {
        if (headPrewarmedIdRef.current === targetId) headPrewarmedIdRef.current = null;
      });
      return;
    }

    // Stage 2 (once current song crosses ~40% or <=60s left): download full next song into a blob URL
    // so screen-off next-track transition plays straight from memory with zero network stall.
    if (prefetchStateRef.current?.id === targetId || blobFailedIdRef.current === targetId) {
      return;
    }
    if (prefetchStateRef.current) {
      prefetchStateRef.current.abort.abort();
      prefetchStateRef.current = null;
    }
    if (stagedTrackRef.current && stagedTrackRef.current.trackId !== targetId) {
      URL.revokeObjectURL(stagedTrackRef.current.blobUrl);
      stagedTrackRef.current = null;
    }

    const ac = new AbortController();
    prefetchStateRef.current = { id: targetId, abort: ac };

    fetch(`/api/stream?id=${encodeURIComponent(targetId)}&prefetch=1`, {
      signal: ac.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          blobFailedIdRef.current = targetId;
          return;
        }
        const blob = await res.blob();
        if (ac.signal.aborted || !blob.size) return;
        const blobUrl = URL.createObjectURL(blob);
        const curPool = audioPoolRef.current;
        const curStandbySlot: 0 | 1 = activeSlotRef.current === 0 ? 1 : 0;
        if (!curPool || upcomingTrackRef.current?.id !== targetId) {
          URL.revokeObjectURL(blobUrl);
          return;
        }
        if (stagedTrackRef.current) {
          URL.revokeObjectURL(stagedTrackRef.current.blobUrl);
        }
        stagedTrackRef.current = { slot: curStandbySlot, trackId: targetId, blobUrl };
        // Only pre-load onto standby element while visible; when hidden we reuse the active unlocked element.
        if (typeof document === "undefined" || !document.hidden) {
          const standbyEl = curPool[curStandbySlot];
          standbyEl.preload = "auto";
          standbyEl.muted = storeRef.current.muted;
          standbyEl.volume = storeRef.current.muted ? 0 : storeRef.current.volume;
          standbyEl.src = blobUrl;
          standbyEl.load();
        }
      })
      .catch(() => {
        if (!ac.signal.aborted) blobFailedIdRef.current = targetId;
      })
      .finally(() => {
        if (prefetchStateRef.current?.id === targetId) prefetchStateRef.current = null;
      });
  }, []);

  const unlockStandbyOnce = useCallback(() => {
    if (standbyUnlockedRef.current || standbyUnlockingRef.current) return;
    const pool = audioPoolRef.current;
    if (!pool) return;
    const standbySlot: 0 | 1 = activeSlotRef.current === 0 ? 1 : 0;
    const standby = pool[standbySlot];
    standbyUnlockingRef.current = true;
    standby.muted = true;
    standby.volume = 0;
    standby.src = buildSilentWavDataUri();
    standby
      .play()
      .then(() => {
        standbyUnlockedRef.current = true;
        standbyUnlockingRef.current = false;
        // Never touch standby if the user already switched active playback onto this slot.
        if (activeSlotRef.current === standbySlot) return;
        standby.pause();
        standby.muted = storeRef.current.muted;
        standby.volume = storeRef.current.muted ? 0 : storeRef.current.volume;
        standby.removeAttribute("src");
        standby.load();
        if (upcomingTrackRef.current) {
          stageUpcomingOnStandby(upcomingTrackRef.current);
        }
      })
      .catch(() => {
        standbyUnlockingRef.current = false;
        standby.muted = storeRef.current.muted;
        standby.volume = storeRef.current.muted ? 0 : storeRef.current.volume;
      });
  }, [stageUpcomingOnStandby]);

  const prewarmTrackOnServer = useCallback(
    (track: Track | null | undefined) => {
      if (!track?.id) return;
      upcomingTrackRef.current = track;
      stageUpcomingOnStandby(track);
    },
    [stageUpcomingOnStandby],
  );

  const prepareNextRecommendation = useCallback(
    (seed: Track) => {
      const token = ++recTokenRef.current;
      recSeedIdRef.current = seed.id;
      readyRecRef.current = null;
      const raced = Promise.race([
        findNextRecommendation(seed),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
      ]);
      recPromiseRef.current = raced
        .then((track) => {
          const fallback =
            track ?? memoryTracks().find((t) => t?.id && t.id !== seed.id) ?? null;
          if (token === recTokenRef.current && currentRef.current?.id === seed.id && fallback) {
            readyRecRef.current = { seedId: seed.id, track: fallback };
            prewarmTrackOnServer(fallback);
            syncUpcomingQueue();
            return fallback;
          }
          syncUpcomingQueue();
          return null;
        })
        .catch(() => {
          const fallback = memoryTracks().find((t) => t?.id && t.id !== seed.id) ?? null;
          if (token === recTokenRef.current && currentRef.current?.id === seed.id && fallback) {
            readyRecRef.current = { seedId: seed.id, track: fallback };
            prewarmTrackOnServer(fallback);
          }
          syncUpcomingQueue();
          return fallback;
        });
    },
    [findNextRecommendation, memoryTracks, prewarmTrackOnServer, syncUpcomingQueue],
  );

  const finalizeSession = useCallback(() => {
    const sess = sessionRef.current;
    const audio = audioRef.current;
    if (!sess || !audio) return;
    const played = Number(audio.currentTime || 0);
    const dur = Number(audio.duration || sess.track.duration || 0);
    const ratio = dur ? played / dur : 0;
    if (played > 3 && ratio > 0.02 && ratio < 0.2) {
      taste.record("skip", sess.track, { ratio: Number(ratio.toFixed(2)) });
    } else if (ratio >= 0.85) {
      taste.record("complete", sess.track, { ratio: Number(ratio.toFixed(2)) });
    }
    sessionRef.current = null;
  }, []);

  const rememberRecent = useCallback(
    (track: Track) => {
      const playedAt = Date.now();
      updateStore((prev) => ({
        ...prev,
        journal: [{ ...track, playedAt }, ...prev.journal].slice(0, 500),
        recents: [track, ...prev.recents.filter((t) => t.id !== track.id)].slice(0, 40),
      }));
    },
    [updateStore],
  );

  const nextTrackRef = useRef<(auto?: boolean, skipRepeat?: boolean) => Promise<void>>(async () => {});

  const beginTransitionBridge = useCallback(() => {
    transitioningAudioRef.current = true;
    startAudioKeepalive();
    if ("mediaSession" in navigator) {
      try {
        navigator.mediaSession.playbackState = "playing";
      } catch {
        /* ignore */
      }
    }
  }, [startAudioKeepalive]);

  const endTransitionBridge = useCallback(() => {
    transitioningAudioRef.current = false;
  }, []);

  const startTrack = useCallback(
    async (
      track: Track,
      fromRecommendation = false,
      jamOpts: { fromJam?: boolean; jamPlaying?: boolean; jamPos?: number } | null = null,
      resumePos?: number,
    ) => {
      const pool = audioPoolRef.current;
      if (!track || !pool) return;
      const playToken = ++startTrackTokenRef.current;
      if (!fromRecommendation) {
        advanceTokenRef.current += 1;
        advancingRef.current = false;
      }
      if (sessionRef.current) finalizeSession();

      const cleanTrack = { ...track, thumbnail: upgradeThumbnail(track.thumbnail) };
      currentRef.current = cleanTrack;
      upcomingTrackRef.current = null;
      readyRecRef.current = null;
      headPrewarmedIdRef.current = null;
      blobFailedIdRef.current = null;
      setCurrent(cleanTrack);
      syncUpcomingQueue();
      setAudioQuality(null);
      setLoadingTrack(true);
      const initPos = !jamOpts?.fromJam && resumePos && resumePos > 1 ? resumePos : 0;
      restorePosRef.current = 0;
      pendingResumePosRef.current = initPos > 0 ? initPos : null;
      setCurrentTime(initPos);
      setDuration(cleanTrack.duration || 0);
      setBufferedPct(0);
      saveLastPlayback(cleanTrack, initPos);

      const j = jamRef.current;
      if (j.active && !jamOpts?.fromJam) {
        j.cueTrackId = cleanTrack.id;
        void broadcastJamUpdate("cue", { track: cleanTrack, playing: false, position: 0 });
      } else {
        j.cueTrackId = null;
      }

      const jamCuePaused = Boolean(jamOpts?.fromJam && jamOpts.jamPlaying === false);
      if (!jamCuePaused) beginTransitionBridge();

      // Decide which slot plays cleanTrack: swap to standby while visible so activeAudio isn't torn down mid-transition.
      // When the screen is off / page is hidden, keep the same already-unlocked audio element so mobile OSes
      // don't drop or throttle the background audio session on the next track.
      const prevSlot = activeSlotRef.current;
      const prevAudio = pool[prevSlot];
      const isHidden = typeof document !== "undefined" && document.hidden;
      const nextSlot: 0 | 1 = !isHidden && prevAudio.getAttribute("src") ? (prevSlot === 0 ? 1 : 0) : prevSlot;
      const audio = pool[nextSlot];
      const staged = stagedTrackRef.current;
      const isPreStaged = Boolean(
        nextSlot !== prevSlot &&
          staged &&
          staged.slot === nextSlot &&
          staged.trackId === cleanTrack.id &&
          !audio.error,
      );

      activeSlotRef.current = nextSlot;
      audioRef.current = audio;

      const releasePrevSlot = () => {
        if (nextSlot !== prevSlot && prevAudio.getAttribute("src")) {
          prevAudio.pause();
          prevAudio.removeAttribute("src");
          prevAudio.load();
          if (slotBlobUrlsRef.current[prevSlot]) {
            URL.revokeObjectURL(slotBlobUrlsRef.current[prevSlot]!);
            slotBlobUrlsRef.current[prevSlot] = null;
          }
        }
      };

      // Stop the outgoing song immediately so the previous track never keeps playing while the next track buffers.
      releasePrevSlot();
      if (nextSlot === prevSlot && audio.getAttribute("src") && !audio.paused && !audio.ended) {
        audio.pause();
      }

      if (isPreStaged && staged) {
        stagedTrackRef.current = null;
        if (slotBlobUrlsRef.current[nextSlot]) {
          URL.revokeObjectURL(slotBlobUrlsRef.current[nextSlot]!);
        }
        slotBlobUrlsRef.current[nextSlot] = staged.blobUrl;
        if (audio.currentTime > 0 && initPos <= 0) audio.currentTime = 0;
      } else {
        if (prefetchStateRef.current) {
          prefetchStateRef.current.abort.abort();
          prefetchStateRef.current = null;
        }
        if (staged && staged.trackId !== cleanTrack.id) {
          URL.revokeObjectURL(staged.blobUrl);
          stagedTrackRef.current = null;
        }
        if (slotBlobUrlsRef.current[nextSlot]) {
          URL.revokeObjectURL(slotBlobUrlsRef.current[nextSlot]!);
          slotBlobUrlsRef.current[nextSlot] = null;
        }
        if (staged && staged.trackId === cleanTrack.id) {
          stagedTrackRef.current = null;
          if (staged.slot !== nextSlot) {
            const other = pool[staged.slot];
            other.pause();
            other.removeAttribute("src");
            other.load();
          }
          slotBlobUrlsRef.current[nextSlot] = staged.blobUrl;
          audio.src = staged.blobUrl;
        } else {
          audio.src = `/api/stream?id=${encodeURIComponent(cleanTrack.id)}`;
        }
      }

      audio.muted = storeRef.current.muted;
      audio.volume = storeRef.current.muted ? 0 : storeRef.current.volume;

      if (watchdogRef.current) clearTimeout(watchdogRef.current);
      watchdogRef.current = setTimeout(() => {
        if (currentRef.current?.id !== cleanTrack.id || !loadingRef.current || !audio.paused) return;
        if (j.active && j.hostId !== j.clientId) return;
        toast("This track isn't loading. Skipping.", "err");
        void nextTrackRef.current(true, true);
      }, 40_000);

      j.switchingTrack = true;
      if (jamOpts?.fromJam) {
        j.pendingSeek = Number(jamOpts.jamPos) || 0;
        j.needsFirstSync = jamOpts.jamPlaying !== false;
      } else {
        j.pendingSeek = null;
        j.needsFirstSync = false;
      }

      // Pre-set MediaSession metadata immediately so Android lockscreen updates seamlessly without dropping notification
      if ("mediaSession" in navigator) {
        try {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: cleanTrack.title,
            artist: cleanTrack.artist,
            album: "Tarang",
            artwork: [{ src: cleanTrack.thumbnail, sizes: "512x512", type: "image/jpeg" }],
          });
          if (!jamCuePaused) navigator.mediaSession.playbackState = "playing";
        } catch {
          /* ignore */
        }
      }

      const stageNextForTrack = () => {
        const activeList = activeListRef.current;
        if (activeList && !storeRef.current.shuffle && activeList.index + 1 < activeList.tracks.length) {
          const upcoming = activeList.tracks[activeList.index + 1];
          if (upcoming && upcoming.id !== cleanTrack.id) prewarmTrackOnServer(upcoming);
        } else if (!activeList || activeList.tracks.length <= 1 || activeList.index + 1 >= activeList.tracks.length) {
          prepareNextRecommendation(cleanTrack);
        } else if (storeRef.current.shuffle && activeList.tracks.length > 1) {
          const candidates = activeList.tracks.filter((_, idx) => idx !== activeList.index);
          const pick = candidates[Math.floor(Math.random() * candidates.length)];
          if (pick) prewarmTrackOnServer(pick);
        }
      };

      if (lyricsOpenRef.current) {
        void loadLyricsForTrack(cleanTrack);
      }

      // Start preparing the upcoming track immediately alongside playback so it's ready even if the screen locks right away
      stageNextForTrack();
      try {
        if (jamCuePaused) {
          endTransitionBridge();
          pauseAudioKeepalive();
          j.applyingRemote = true;
          audio.pause();
          setTimeout(() => {
            j.applyingRemote = false;
          }, 150);
        } else {
          startAudioKeepalive();
          if (nextSlot === 0 && !isHidden) unlockStandbyOnce();
          await audio.play();
          if (startTrackTokenRef.current !== playToken || currentRef.current?.id !== cleanTrack.id) return;
          void api<{ quality?: AudioQualityInfo | null }>(`/api/track?id=${encodeURIComponent(cleanTrack.id)}`)
            .then((meta) => {
              if (currentRef.current?.id === cleanTrack.id && meta?.quality) {
                setAudioQuality(meta.quality);
              }
            })
            .catch(() => {
              /* non-blocking quality lookup */
            });
          consecutiveErrorsRef.current = 0;
          taste.record("play", cleanTrack);
          sessionRef.current = { track: cleanTrack, startedAt: Date.now() };
          rememberRecent(cleanTrack);
          if (j.active && j.needsGesture) {
            j.needsGesture = false;
            syncJamSnapshot();
          }
        }
      } catch (err: any) {
        if (startTrackTokenRef.current !== playToken || currentRef.current?.id !== cleanTrack.id) return;
        if (err && err.name === "NotAllowedError" && j.active) {
          endTransitionBridge();
          pauseAudioKeepalive();
          j.needsGesture = true;
          syncJamSnapshot();
          toast("Tap “Tap to sync audio” to listen with the Jam", "ok");
        } else if (err && err.name !== "AbortError") {
          let playedAfterRetry = false;
          for (const waitMs of [400, 1200]) {
            try {
              await new Promise((r) => setTimeout(r, waitMs));
              if (startTrackTokenRef.current !== playToken || currentRef.current?.id !== cleanTrack.id) break;
              if (audio.error || audio.src.startsWith("blob:")) {
                audio.src = `/api/stream?id=${encodeURIComponent(cleanTrack.id)}`;
              }
              await audio.play();
              if (startTrackTokenRef.current !== playToken || currentRef.current?.id !== cleanTrack.id) break;
              consecutiveErrorsRef.current = 0;
              playedAfterRetry = true;
              break;
            } catch {
              /* retry backoff */
            }
          }
          if (!playedAfterRetry && startTrackTokenRef.current === playToken && currentRef.current?.id === cleanTrack.id) {
            endTransitionBridge();
            if (err.name !== "NotAllowedError" && consecutiveErrorsRef.current < 3) {
              consecutiveErrorsRef.current += 1;
              void nextTrackRef.current(true, true);
            } else {
              pauseAudioKeepalive();
              toast("Couldn't start playback.", "err");
            }
          }
        }
      } finally {
        if (startTrackTokenRef.current === playToken) {
          j.switchingTrack = false;
        }
      }
    },
    [
      beginTransitionBridge,
      broadcastJamUpdate,
      endTransitionBridge,
      finalizeSession,
      loadLyricsForTrack,
      pauseAudioKeepalive,
      prepareNextRecommendation,
      prewarmTrackOnServer,
      rememberRecent,
      startAudioKeepalive,
      syncJamSnapshot,
      syncUpcomingQueue,
      toast,
      unlockStandbyOnce,
    ],
  );

  const nextTrack = useCallback(
    async (auto = false, skipRepeat = false) => {
      const seed = currentRef.current;
      const audio = audioRef.current;
      if (!seed || !audio || advancingRef.current) return;

      if (storeRef.current.repeat === "one" && auto && !skipRepeat) {
        audio.currentTime = 0;
        audio.play().catch(() => {});
        return;
      }

      beginTransitionBridge();

      // Explicit user-queued tracks ("Play next" / "Add to queue") always take priority
      if (userQueueRef.current.length > 0) {
        const nextQueued = userQueueRef.current.shift()!;
        syncUpcomingQueue();
        await startTrack(nextQueued);
        return;
      }

      const activeList = activeListRef.current;
      if (activeList && activeList.tracks.length) {
        const list = activeList.tracks;
        let nextIndex = -1;
        if (storeRef.current.shuffle) {
          if (list.length > 1) {
            const stagedIdx = upcomingTrackRef.current
              ? list.findIndex((t, idx) => idx !== activeList.index && t.id === upcomingTrackRef.current?.id)
              : -1;
            if (stagedIdx >= 0) {
              nextIndex = stagedIdx;
            } else {
              do {
                nextIndex = Math.floor(Math.random() * list.length);
              } while (nextIndex === activeList.index);
            }
          } else {
            nextIndex = 0;
          }
        } else {
          nextIndex = activeList.index + 1;
        }

        if (nextIndex >= 0 && nextIndex < list.length) {
          activeList.index = nextIndex;
          await startTrack(list[nextIndex]);
          return;
        }
        // Queue finished: switch cleanly into dynamic recommendations instead of looping back to track 0
        activeListRef.current = null;
        queueRef.current = [];
      }

      // Fast synchronous path: if the next recommendation was already resolved, start it with zero await gap
      // so mobile browsers preserve the ended-event playback continuation when the screen is off.
      if (readyRecRef.current?.seedId === seed.id && readyRecRef.current.track) {
        const ready = readyRecRef.current.track;
        readyRecRef.current = null;
        await startTrack(ready, true);
        return;
      }

      advancingRef.current = true;
      const requestId = ++advanceTokenRef.current;
      try {
        if (recSeedIdRef.current !== seed.id) prepareNextRecommendation(seed);
        const requestToken = recTokenRef.current;
        let next = await recPromiseRef.current;
        if (
          currentRef.current?.id !== seed.id ||
          recTokenRef.current !== requestToken ||
          advanceTokenRef.current !== requestId
        ) {
          return;
        }
        if (!next) {
          // Local fallback so background lockscreen playback keeps rolling even if /api/related blips
          const localPool = memoryTracks().filter((t) => t?.id && t.id !== seed.id);
          next = localPool[0] ?? null;
        }
        if (!next) {
          endTransitionBridge();
          toast("No new recommendation found. Try Next again.", "err");
          return;
        }
        await startTrack(next, true);
      } finally {
        if (advanceTokenRef.current === requestId) advancingRef.current = false;
      }
    },
    [beginTransitionBridge, endTransitionBridge, memoryTracks, prepareNextRecommendation, startTrack, toast],
  );
  nextTrackRef.current = nextTrack;

  const prevTrack = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.currentTime > 4) {
      audio.currentTime = 0;
      broadcastJamSeek(0);
      return;
    }
    const activeList = activeListRef.current;
    if (activeList && activeList.tracks.length) {
      const prevIdx = activeList.index - 1;
      if (prevIdx >= 0) {
        activeList.index = prevIdx;
        void startTrack(activeList.tracks[prevIdx]);
        return;
      }
    }
    const previous = storeRef.current.journal.find((e) => e.id !== currentRef.current?.id);
    if (previous) void startTrack(previous);
    else {
      audio.currentTime = 0;
      broadcastJamSeek(0);
    }
  }, [broadcastJamSeek, startTrack]);

  const playFromList = useCallback(
    (list: Track[], index: number, listKey: string | null = null) => {
      if (!list || !list.length) return;
      const i = Math.max(0, Math.min(index, list.length - 1));
      if (listKey === "results") {
        // Playing from Search seeds endless dynamic recommendations instead of stepping/looping through duplicate search results
        activeListRef.current = null;
        queueRef.current = [];
      } else {
        activeListRef.current = { key: listKey, tracks: [...list], index: i };
      }
      void startTrack(list[i]);
    },
    [startTrack],
  );

  const startRadio = useCallback(
    async (seed: Track) => {
      if (!seed) return;
      setPopover({ open: false, track: null, rect: null, playlistId: null });
      toast(`Radio · ${seed.artist}`, "ok");
      activeListRef.current = null;
      queueRef.current = [];
      await startTrack(seed);
      syncUpcomingQueue();
      fetchRecommendations(seed)
        .then((recs) => {
          if (currentRef.current?.id === seed.id) {
            queueRef.current = recs;
            syncUpcomingQueue();
          }
        })
        .catch(() => {});
    },
    [fetchRecommendations, startTrack, syncUpcomingQueue, toast],
  );

  const addToQueue = useCallback(
    (track: Track, playNext = false) => {
      if (!track?.id) return;
      const clean = { ...track, thumbnail: upgradeThumbnail(track.thumbnail) };
      userQueueRef.current = userQueueRef.current.filter((t) => t.id !== clean.id);
      if (playNext) userQueueRef.current.unshift(clean);
      else userQueueRef.current.push(clean);
      syncUpcomingQueue();
      toast(playNext ? `Playing next · ${clean.title}` : `Added to queue · ${clean.title}`, "ok");
    },
    [syncUpcomingQueue, toast],
  );

  const removeFromQueue = useCallback(
    (index: number) => {
      const target = upcomingTracks[index];
      if (!target) return;
      userQueueRef.current = userQueueRef.current.filter((t) => t.id !== target.id);
      queueRef.current = queueRef.current.filter((t) => t.id !== target.id);
      const list = activeListRef.current;
      if (list && list.index + 1 < list.tracks.length) {
        list.tracks = list.tracks.filter((t, i) => i <= list.index || t.id !== target.id);
      }
      syncUpcomingQueue();
    },
    [upcomingTracks, syncUpcomingQueue],
  );

  const moveInQueue = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
      if (fromIndex >= upcomingTracks.length || toIndex >= upcomingTracks.length) return;
      const next = [...upcomingTracks];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      activeListRef.current = null;
      userQueueRef.current = next;
      queueRef.current = [];
      syncUpcomingQueue();
    },
    [upcomingTracks, syncUpcomingQueue],
  );

  const clearQueue = useCallback(() => {
    userQueueRef.current = [];
    queueRef.current = [];
    if (activeListRef.current) {
      activeListRef.current.tracks = activeListRef.current.tracks.slice(0, activeListRef.current.index + 1);
    }
    syncUpcomingQueue();
    toast("Upcoming queue cleared");
  }, [syncUpcomingQueue, toast]);

  const playQueuedTrack = useCallback(
    (index: number) => {
      const picked = upcomingTracks[index];
      if (!picked) return;
      const rest = upcomingTracks.slice(index + 1);
      activeListRef.current = null;
      userQueueRef.current = rest;
      queueRef.current = [];
      void startTrack(picked);
      syncUpcomingQueue();
    },
    [upcomingTracks, startTrack, syncUpcomingQueue],
  );

  const refreshRecommendations = useCallback(async () => {
    const seed = currentRef.current;
    if (!seed) return;
    const recs = await fetchRecommendations(seed);
    if (currentRef.current?.id === seed.id) {
      queueRef.current = recs;
      syncUpcomingQueue();
      toast("Recommendations refreshed", "ok");
    }
  }, [fetchRecommendations, syncUpcomingQueue, toast]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentRef.current) return;
    if (!audio.getAttribute("src")) {
      const resumeAt = restorePosRef.current > 1 ? restorePosRef.current : undefined;
      void startTrack(currentRef.current, false, null, resumeAt);
      return;
    }
    const j = jamRef.current;
    if (audio.paused) {
      startAudioKeepalive();
      audio.play().catch(() => {});
      if (j.active) {
        j.cueTrackId = null;
        void broadcastJamUpdate("play", { playing: true, position: audio.currentTime || 0 });
      }
    } else {
      endTransitionBridge();
      pauseAudioKeepalive();
      audio.pause();
      if (j.active) {
        j.cueTrackId = null;
        void broadcastJamUpdate("pause", { playing: false, position: audio.currentTime || 0 });
      }
    }
  }, [broadcastJamUpdate, endTransitionBridge, pauseAudioKeepalive, startAudioKeepalive, startTrack]);

  const seekToRatio = useCallback((ratio: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : currentRef.current?.duration || 0;
    if (!dur) return;
    const target = Math.max(0, Math.min(1, ratio)) * dur;
    if (!audio.getAttribute("src")) {
      restorePosRef.current = target;
      setCurrentTime(target);
      if (currentRef.current) saveLastPlayback(currentRef.current, target);
      return;
    }
    audio.currentTime = target;
    setCurrentTime(target);
  }, []);

  const commitSeek = useCallback(() => {
    const audio = audioRef.current;
    if (audio) broadcastJamSeek(audio.currentTime || 0);
  }, [broadcastJamSeek]);

  const seekToTime = useCallback(
    (seconds: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      const t = Math.max(0, seconds);
      if (!audio.getAttribute("src") && currentRef.current) {
        void startTrack(currentRef.current, false, null, t);
        return;
      }
      audio.currentTime = t;
      setCurrentTime(t);
      if (audio.paused) audio.play().catch(() => {});
      broadcastJamSeek(t);
    },
    [broadcastJamSeek, startTrack],
  );

  // Jam state application & SSE
  const applyJamState = useCallback(
    (room: JamRoom, forceTrackSync = false) => {
      if (!room || !room.code) return;
      const j = jamRef.current;
      const audio = audioRef.current;
      const sameTrackLoaded = Boolean(j.active && currentRef.current?.id && currentRef.current.id === room.track?.id);
      if (j.active && room.code === j.code && room.version <= j.version && !forceTrackSync) {
        return;
      }

      if (sameTrackLoaded && !forceTrackSync) {
        if (room.lastActorId === j.clientId || room.lastAction === "join" || room.lastAction === "leave") {
          j.hostId = room.hostId;
          j.version = room.version;
          j.members = Array.isArray(room.members) ? room.members : [];
          syncJamSnapshot();
          return;
        }
      }

      j.active = true;
      j.code = room.code;
      j.hostId = room.hostId;
      j.version = room.version;
      j.members = Array.isArray(room.members) ? room.members : [];
      j.track = room.track || null;
      j.playing = Boolean(room.playing);
      j.basePos = Number(room.currentPosition ?? room.position ?? 0);
      j.receivedPerf = performance.now();

      syncJamSnapshot();

      if (!room.track || !room.track.id || !audio) return;

      const targetPos = expectedJamPos();
      if (currentRef.current?.id !== room.track.id) {
        void startTrack(room.track, false, {
          fromJam: true,
          jamPlaying: j.playing,
          jamPos: targetPos,
        });
        return;
      }

      j.applyingRemote = true;
      if (j.remoteTimer) clearTimeout(j.remoteTimer);

      const isExplicitSeek = room.lastAction === "seek";
      if (Math.abs((audio.currentTime || 0) - targetPos) > (isExplicitSeek ? 0.5 : 2.0)) {
        applyRemoteSeek(targetPos + (j.playing ? 0.12 : 0));
      }

      if (j.playing && audio.paused) {
        j.needsFirstSync = true;
        audio
          .play()
          .then(() => {
            if (j.needsGesture) {
              j.needsGesture = false;
              syncJamSnapshot();
            }
          })
          .catch((err: any) => {
            if (err && err.name === "NotAllowedError") {
              j.needsGesture = true;
              syncJamSnapshot();
            }
          });
      } else if (!j.playing && !audio.paused) {
        if (audio.playbackRate !== 1) audio.playbackRate = 1;
        audio.pause();
      }

      j.remoteTimer = setTimeout(() => {
        j.applyingRemote = false;
      }, 250);
    },
    [applyRemoteSeek, expectedJamPos, startTrack, syncJamSnapshot],
  );

  const connectJamSSE = useCallback(
    (code: string) => {
      const j = jamRef.current;
      if (j.eventSource) {
        j.eventSource.close();
        j.eventSource = null;
      }
      if (j.driftTimer) clearInterval(j.driftTimer);
      if (j.pollTimer) clearInterval(j.pollTimer);

      const params = new URLSearchParams({
        code,
        clientId: j.clientId,
        ...(j.name ? { name: j.name } : {}),
      });

      const es = new EventSource(`/api/jam/events?${params.toString()}`);
      j.eventSource = es;

      es.addEventListener("state", (event: MessageEvent) => {
        try {
          const room = JSON.parse(event.data) as JamRoom;
          applyJamState(room);
        } catch {
          /* ignore */
        }
      });

      j.driftTimer = setInterval(() => {
        syncJamPlayback(false);
      }, 2000);

      j.pollTimer = setInterval(async () => {
        if (!j.active || !j.code) return;
        try {
          const t0 = performance.now();
          const data = await api<{ room: JamRoom }>(
            `/api/jam/state?code=${encodeURIComponent(j.code)}&clientId=${encodeURIComponent(j.clientId)}`,
          );
          j.halfRttSec = Math.max(0.02, Math.min(0.45, (performance.now() - t0) / 2000));
          if (data?.room) applyJamState(data.room);
        } catch (err: any) {
          if (err?.message?.includes("not found") || err?.message?.includes("ended")) {
            leaveJamLocal(false);
          }
        }
      }, 8_000);
    },
    [applyJamState, leaveJamLocal, syncJamPlayback],
  );

  const createJam = useCallback(
    async (displayName = "") => {
      const j = jamRef.current;
      const audio = audioRef.current;
      const name = displayName.trim();
      if (name) j.name = name;
      const t0 = performance.now();
      const data = await apiPost<{ room: JamRoom }>("/api/jam/create", {
        clientId: j.clientId,
        name: j.name || "Host",
        track: currentRef.current || null,
        playing: Boolean(currentRef.current && audio && !audio.paused),
        position: Number(audio?.currentTime || 0),
      });
      j.halfRttSec = Math.max(0.02, Math.min(0.45, (performance.now() - t0) / 2000));
      j.version = 0;
      j.needsGesture = false;
      saveJamSession(data.room.code, j.name);
      applyJamState(data.room, false);
      connectJamSSE(data.room.code);
      toast(`Jam started · Code ${data.room.code}`, "ok");
    },
    [applyJamState, connectJamSSE, saveJamSession, toast],
  );

  const joinJam = useCallback(
    async (rawCode: string, displayName = "") => {
      const j = jamRef.current;
      const code = String(rawCode || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (code.length < 4) throw new Error("Enter a valid 6-character Jam code.");
      const name = displayName.trim();
      if (name) j.name = name;

      const t0 = performance.now();
      const data = await apiPost<{ room: JamRoom }>("/api/jam/join", {
        code,
        clientId: j.clientId,
        name: j.name || undefined,
      });
      j.halfRttSec = Math.max(0.02, Math.min(0.45, (performance.now() - t0) / 2000));
      j.version = 0;
      j.needsGesture = false;
      saveJamSession(data.room.code, j.name);
      applyJamState(data.room, true);
      connectJamSSE(data.room.code);
      toast(`Joined Jam ${data.room.code}`, "ok");
    },
    [applyJamState, connectJamSSE, saveJamSession, toast],
  );

  const syncJamAudioGesture = useCallback(async () => {
    const j = jamRef.current;
    const audio = audioRef.current;
    if (!j.active || !audio) return;
    j.needsGesture = false;
    syncJamSnapshot();
    applyRemoteSeek(expectedJamPos());
    if (j.playing) {
      try {
        await audio.play();
        applyRemoteSeek(expectedJamPos());
        toast("Synced with Jam", "ok");
      } catch {
        j.needsGesture = true;
        syncJamSnapshot();
      }
    }
  }, [applyRemoteSeek, expectedJamPos, syncJamSnapshot, toast]);

  // Auto-join from ?jam=CODE or sessionStorage on hydration
  useEffect(() => {
    if (!hydrated) return;
    const params = new URLSearchParams(window.location.search);
    const urlTrack = params.get("track");
    if (urlTrack) {
      params.delete("track");
      const clean = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}${window.location.hash}`;
      window.history.replaceState(null, "", clean);
      api<{ track?: Track }>(`/api/track?id=${encodeURIComponent(urlTrack)}`)
        .then((data) => {
          if (data?.track) void startTrack(data.track);
        })
        .catch(() => {
          toast("Couldn't load shared track", "err");
        });
    }
    const urlCode = params.get("jam");
    if (urlCode) {
      params.delete("jam");
      const clean = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}${window.location.hash}`;
      window.history.replaceState(null, "", clean);
      const cleanCode = String(urlCode || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
      if (cleanCode.length >= 4) {
        setModal({ type: "jam", prefillCode: cleanCode });
      }
      return;
    }
    try {
      const saved = JSON.parse(sessionStorage.getItem("tarang.jam.session") || "null");
      if (saved?.code) {
        joinJam(saved.code, saved.name || "").catch(() => saveJamSession("", jamRef.current.name));
      }
    } catch {
      /* ignore */
    }
  }, [hydrated, joinJam, saveJamSession, startTrack, toast]);

  // Create & wire dual <audio> ping-pong pool for zero-gap screen-off playback without Blob revocations
  useEffect(() => {
    const createEl = () => {
      const el = new Audio();
      el.preload = "auto";
      el.volume = storeRef.current.muted ? 0 : storeRef.current.volume;
      el.muted = storeRef.current.muted;
      return el;
    };
    const pool: [HTMLAudioElement, HTMLAudioElement] = [createEl(), createEl()];
    audioPoolRef.current = pool;
    activeSlotRef.current = 0;
    audioRef.current = pool[0];
    const slotBlobUrls = slotBlobUrlsRef.current;

    const syncMediaPosition = (el: HTMLAudioElement, dur: number, cur: number) => {
      if (!("mediaSession" in navigator) || typeof navigator.mediaSession.setPositionState !== "function") return;
      if (!Number.isFinite(dur) || dur <= 0 || !Number.isFinite(cur) || cur < 0) return;
      try {
        navigator.mediaSession.setPositionState({
          duration: dur,
          playbackRate: el.playbackRate || 1,
          position: Math.min(cur, dur),
        });
      } catch {
        /* ignore */
      }
    };

    const cleanupFns = pool.map((el, slot) => {
      const slotIdx = slot as 0 | 1;
      const isActive = () => el === audioRef.current;

      const updateProgress = () => {
        if (!isActive()) return;
        const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : currentRef.current?.duration || 0;
        const cur = Math.min(el.currentTime || 0, dur || el.currentTime || 0);
        setCurrentTime(cur);
        setDuration(dur);
        if (currentRef.current && el.getAttribute("src") && !el.paused) {
          const upcoming = upcomingTrackRef.current;
          if (upcoming && stagedTrackRef.current?.trackId !== upcoming.id) {
            // Warm server RAM head early (runs once per track).
            if (cur >= 2 && headPrewarmedIdRef.current !== upcoming.id) {
              stageUpcomingOnStandby(upcoming, false);
            }
            // Pull next song into an in-memory blob once we're past 40% or within 60s of the end,
            // so screen-off transitions play straight from RAM with zero network stall.
            const nearEnd = dur > 0 && (cur / dur >= 0.4 || dur - cur <= 60);
            if (nearEnd && prefetchStateRef.current?.id !== upcoming.id && blobFailedIdRef.current !== upcoming.id) {
              stageUpcomingOnStandby(upcoming, true);
            }
          }
          const now = Date.now();
          if (now - lastMediaPosUpdateRef.current >= 2500) {
            lastMediaPosUpdateRef.current = now;
            syncMediaPosition(el, dur, cur);
          }
          if (now - lastSavedPosAtRef.current >= 4500) {
            lastSavedPosAtRef.current = now;
            saveLastPlayback(currentRef.current, cur);
          }
        }
        if (el.buffered.length && dur) {
          const end = el.buffered.end(el.buffered.length - 1);
          setBufferedPct(Math.min(100, (end / dur) * 100));
        } else {
          setBufferedPct(0);
        }
      };

      const onLoadedMetadata = () => {
        if (!isActive()) return;
        if (watchdogRef.current) clearTimeout(watchdogRef.current);
        setLoadingTrack(false);
        const j = jamRef.current;
        if (j.active && j.pendingSeek != null) {
          const target = expectedJamPos() + (j.playing ? 0.12 : 0);
          j.pendingSeek = null;
          applyRemoteSeek(target);
        } else if (pendingResumePosRef.current != null) {
          const target = pendingResumePosRef.current;
          pendingResumePosRef.current = null;
          if (Number.isFinite(target) && target > 0) {
            const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : currentRef.current?.duration || 0;
            el.currentTime = dur > 2 ? Math.min(target, dur - 1.5) : target;
          }
        }
        const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : currentRef.current?.duration || 0;
        syncMediaPosition(el, dur, el.currentTime || 0);
        updateProgress();
      };

      const onPlay = () => {
        if (!isActive()) return;
        setIsPlaying(true);
        startAudioKeepalive();
        const j = jamRef.current;
        if (j.active && j.needsGesture && currentRef.current?.id === j.track?.id) {
          j.needsGesture = false;
          syncJamSnapshot();
          applyRemoteSeek(expectedJamPos() + 0.12);
        }
        if ("mediaSession" in navigator) {
          try {
            navigator.mediaSession.playbackState = "playing";
          } catch {
            /* ignore */
          }
        }
      };

      const onPause = () => {
        if (!isActive()) return;
        // Ignore intermediate browser pause events fired while switching tracks or transitioning on track end
        if (transitioningAudioRef.current || el.ended) return;
        setIsPlaying(false);
        pauseAudioKeepalive();
        if (el.playbackRate !== 1) el.playbackRate = 1;
        if (currentRef.current && el.getAttribute("src")) {
          saveLastPlayback(currentRef.current, el.currentTime || 0);
        }
        if ("mediaSession" in navigator) {
          try {
            navigator.mediaSession.playbackState = "paused";
          } catch {
            /* ignore */
          }
        }
      };

      const onPlaying = () => {
        if (!isActive()) return;
        consecutiveErrorsRef.current = 0;
        endTransitionBridge();
        if (watchdogRef.current) clearTimeout(watchdogRef.current);
        setLoadingTrack(false);
        setIsPlaying(true);
        const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : currentRef.current?.duration || 0;
        syncMediaPosition(el, dur, el.currentTime || 0);
        const j = jamRef.current;
        if (j.active && currentRef.current?.id === j.track?.id) {
          if (j.cueTrackId === currentRef.current?.id) {
            j.cueTrackId = null;
            void broadcastJamUpdate("play", { track: currentRef.current, playing: true, position: el.currentTime || 0 });
          } else if (!j.applyingRemote && j.needsFirstSync) {
            j.needsFirstSync = false;
            syncJamPlayback(true);
          }
        }
      };

      const onEnded = () => {
        if (!isActive()) return;
        if (sessionRef.current) {
          taste.record("complete", sessionRef.current.track, { ratio: 1 });
          sessionRef.current = null;
        }
        const j = jamRef.current;
        if (j.active && j.hostId && j.hostId !== j.clientId) return;
        beginTransitionBridge();
        void nextTrackRef.current(true);
      };

      const onError = () => {
        // Ignore standby unlock/clear errors; if standby preload errored, clear marker so it can retry
        if (!isActive()) {
          if (stagedTrackRef.current?.slot === slotIdx) {
            URL.revokeObjectURL(stagedTrackRef.current.blobUrl);
            stagedTrackRef.current = null;
          }
          return;
        }
        if (watchdogRef.current) clearTimeout(watchdogRef.current);
        setLoadingTrack(false);
        const track = currentRef.current;
        if (!track) {
          endTransitionBridge();
          return;
        }
        const j = jamRef.current;
        if (j.active && j.hostId && j.hostId !== j.clientId) {
          endTransitionBridge();
          toast("Couldn't stream Jam track on this device.", "err");
          return;
        }
        consecutiveErrorsRef.current += 1;
        if (consecutiveErrorsRef.current > 4) {
          endTransitionBridge();
          pauseAudioKeepalive();
          toast("Playback paused after repeated network errors.", "err");
          return;
        }
        beginTransitionBridge();
        toast("Couldn't play this track. Skipping.", "err");
        const failedTrackId = track.id;
        setTimeout(() => {
          if (currentRef.current?.id === failedTrackId) {
            void nextTrackRef.current(true, true);
          }
        }, 900);
      };

      let stallTimer: ReturnType<typeof setTimeout> | null = null;
      const clearStallTimer = () => {
        if (stallTimer) {
          clearTimeout(stallTimer);
          stallTimer = null;
        }
      };
      const onStalled = () => {
        if (!isActive() || el.paused || el.ended) return;
        clearStallTimer();
        stallTimer = setTimeout(() => {
          stallTimer = null;
          if (!isActive() || el.paused || el.ended || !el.getAttribute("src")) return;
          if (el.readyState < 3) {
            startAudioKeepalive();
            el.play().catch(() => {});
          }
        }, 3500);
      };
      const onPlayingWithClear = () => {
        clearStallTimer();
        onPlaying();
      };

      el.addEventListener("loadedmetadata", onLoadedMetadata);
      el.addEventListener("timeupdate", updateProgress);
      el.addEventListener("progress", updateProgress);
      el.addEventListener("play", onPlay);
      el.addEventListener("pause", onPause);
      el.addEventListener("playing", onPlayingWithClear);
      el.addEventListener("stalled", onStalled);
      el.addEventListener("waiting", onStalled);
      el.addEventListener("ended", onEnded);
      el.addEventListener("error", onError);

      return () => {
        clearStallTimer();
        el.pause();
        el.removeAttribute("src");
        el.load();
        el.removeEventListener("loadedmetadata", onLoadedMetadata);
        el.removeEventListener("timeupdate", updateProgress);
        el.removeEventListener("progress", updateProgress);
        el.removeEventListener("play", onPlay);
        el.removeEventListener("pause", onPause);
        el.removeEventListener("playing", onPlayingWithClear);
        el.removeEventListener("stalled", onStalled);
        el.removeEventListener("waiting", onStalled);
        el.removeEventListener("ended", onEnded);
        el.removeEventListener("error", onError);
      };
    });

    const onVisibilityForPrefetch = () => {
      if (document.visibilityState !== "hidden") return;
      const active = audioRef.current;
      const upcoming = upcomingTrackRef.current;
      if (!active || active.paused || active.ended || !upcoming?.id) return;
      if (
        stagedTrackRef.current?.trackId !== upcoming.id &&
        prefetchStateRef.current?.id !== upcoming.id &&
        blobFailedIdRef.current !== upcoming.id
      ) {
        // Trigger full-blob prefetch immediately during the mobile OS background grace window
        stageUpcomingOnStandby(upcoming, true);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityForPrefetch);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityForPrefetch);
      endTransitionBridge();
      pauseAudioKeepalive();
      if (keepaliveAudioRef.current) {
        keepaliveAudioRef.current.pause();
        keepaliveAudioRef.current.srcObject = null;
        keepaliveAudioRef.current.removeAttribute("src");
        keepaliveAudioRef.current = null;
      }
      if (keepaliveCtxRef.current && keepaliveCtxRef.current.state !== "closed") {
        void keepaliveCtxRef.current.close().catch(() => {});
        keepaliveCtxRef.current = null;
      }
      if (prefetchStateRef.current) {
        prefetchStateRef.current.abort.abort();
        prefetchStateRef.current = null;
      }
      if (stagedTrackRef.current) {
        URL.revokeObjectURL(stagedTrackRef.current.blobUrl);
        stagedTrackRef.current = null;
      }
      slotBlobUrls.forEach((u, idx) => {
        if (u) {
          URL.revokeObjectURL(u);
          slotBlobUrls[idx] = null;
        }
      });
      cleanupFns.forEach((fn) => fn());
      audioPoolRef.current = null;
      audioRef.current = null;
    };
  }, [applyRemoteSeek, beginTransitionBridge, broadcastJamUpdate, endTransitionBridge, expectedJamPos, pauseAudioKeepalive, stageUpcomingOnStandby, startAudioKeepalive, syncJamPlayback, syncJamSnapshot, toast]);

  // Update MediaSession metadata when track changes
  useEffect(() => {
    if (!current || !("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: current.title,
        artist: current.artist,
        album: "Tarang",
        artwork: [{ src: current.thumbnail, sizes: "512x512", type: "image/jpeg" }],
      });
    } catch {
      /* ignore */
    }
  }, [current]);

  // Synced Lyrics rAF ticker
  useEffect(() => {
    if (!lyricsOpen) return;
    let frame = 0;
    const tick = () => {
      const audio = audioRef.current;
      const lines = lyricsLinesRef.current;
      const timings = lyricsTimingsRef.current;
      if (audio && lines.length) {
        const time = audio.currentTime + 0.12 + lyricOffsetRef.current;
        let idx = -1;
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].t <= time) idx = i;
          else break;
        }
        if (idx !== activeLyricRef.current) {
          activeLyricRef.current = idx;
          setActiveLyricIndex(idx);
          activeWordRef.current = -1;
          setActiveWordIndex(-1);
        }
        const timing = idx >= 0 ? timings[idx] : null;
        if (timing) {
          let word = -1;
          for (let i = 0; i < timing.length; i++) {
            if (timing[i].start <= time) word = i;
            else break;
          }
          if (word !== activeWordRef.current) {
            activeWordRef.current = word;
            setActiveWordIndex(word);
          }
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [lyricsOpen]);

  const openLyrics = useCallback(
    (show: boolean, withLyrics = false) => {
      if (show && !currentRef.current) return;
      setLyricsOpen(show);
      if (show) {
        setStageLyricsVisible(withLyrics);
      } else {
        setStageLyricsVisible(false);
      }
      document.body.classList.toggle("stage-open", show);
      if (show && currentRef.current) {
        void loadLyricsForTrack(currentRef.current);
      }
    },
    [loadLyricsForTrack],
  );

  const toggleStageLyrics = useCallback(() => {
    setStageLyricsVisible((prev) => {
      const next = !prev;
      if (next && currentRef.current) {
        void loadLyricsForTrack(currentRef.current);
      }
      return next;
    });
  }, [loadLyricsForTrack]);

  const shiftLyricOffset = useCallback(
    (delta: number, reset = false) => {
      const id = currentRef.current?.id;
      if (!id) return;
      const next = reset ? 0 : lyricOffsetRef.current + delta;
      const clamped = Math.max(-30, Math.min(30, Math.round(next * 10) / 10));
      lyricOffsetRef.current = clamped;
      setLyricOffsetState(clamped);
      updateStore((prev) => {
        const offsets = { ...prev.lyricOffsets };
        if (Math.abs(clamped) < 0.01) delete offsets[id];
        else offsets[id] = clamped;
        return { ...prev, lyricOffsets: offsets };
      });
      toast(`Lyrics sync ${clamped > 0 ? "+" : ""}${clamped.toFixed(1)}s`, "ok");
    },
    [toast, updateStore],
  );

  const setView = useCallback((name: ViewName, params: { id?: string } = {}) => {
    setViewState(name);
    setViewParams(params);
    setSidebarOpen(false);
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, []);

  const runSearch = useCallback(
    async (raw: string, syncInput = true) => {
      const q = raw.trim();
      if (q.length < 2) return;
      searchQueryRef.current = q;
      if (syncInput) setSearchQuery(q);
      taste.recordSearch(q);
      setView("search");
      setSearchLoading(true);
      setSearchError(null);
      try {
        const data = await api<{ tracks: Track[] }>(`/api/search?q=${encodeURIComponent(q)}&limit=40`);
        if (searchQueryRef.current !== q) return;
        const clean = registerList("results", data.tracks || []);
        setSearchResults(clean);
      } catch (err: any) {
        if (searchQueryRef.current !== q) return;
        setSearchError(err.message || "Search failed");
      } finally {
        if (searchQueryRef.current === q) setSearchLoading(false);
      }
    },
    [registerList, setView],
  );

  const setVolume = useCallback(
    (vol: number) => {
      const clamped = Math.max(0, Math.min(1, vol));
      audioPoolRef.current?.forEach((el) => {
        el.volume = clamped;
        el.muted = false;
      });
      updateStore((prev) => ({ ...prev, volume: clamped, muted: clamped === 0 }));
    },
    [updateStore],
  );

  const toggleMute = useCallback(() => {
    const nextMuted = !storeRef.current.muted;
    audioPoolRef.current?.forEach((el) => {
      el.muted = nextMuted;
    });
    updateStore((prev) => ({ ...prev, muted: nextMuted }));
  }, [updateStore]);

  const toggleShuffle = useCallback(() => {
    const next = !storeRef.current.shuffle;
    updateStore((prev) => ({ ...prev, shuffle: next }));
    toast(next ? "Shuffle on" : "Shuffle off");
  }, [toast, updateStore]);

  const toggleRepeat = useCallback(() => {
    const next = storeRef.current.repeat === "off" ? "one" : "off";
    updateStore((prev) => ({ ...prev, repeat: next }));
    toast(next === "off" ? "Repeat off" : "Repeat this track");
  }, [toast, updateStore]);

  const toggleLike = useCallback(
    (track = currentRef.current) => {
      if (!track) return;
      const isLiked = Boolean(storeRef.current.liked[track.id]);
      taste.record(isLiked ? "unlike" : "like", track);
      updateStore((prev) => {
        const liked = { ...prev.liked };
        if (isLiked) delete liked[track.id];
        else liked[track.id] = track;
        return { ...prev, liked };
      });
      toast(isLiked ? "Removed from liked songs" : "Added to liked songs", isLiked ? "" : "ok");
    },
    [toast, updateStore],
  );

  const dislikeTrack = useCallback(
    (track: Track) => {
      taste.dislike(track);
      toast("We'll play less like this", "ok");
      if (currentRef.current?.id === track.id) void nextTrack(false);
    },
    [nextTrack, toast],
  );

  const downloadTrack = useCallback(
    async (track: Track) => {
      if (!track || !track.id) return;
      if (storeRef.current.downloads[track.id]) {
        toast(`Already downloaded “${track.title}”`);
        return;
      }
      if (activeDownloads.has(track.id)) {
        toast(`Downloading “${track.title}”…`, "downloading", true);
        return;
      }

      setActiveDownloads((prev) => new Set(prev).add(track.id));
      const dismiss = toast(`Downloading “${track.title}”… (0%)`, "downloading", true);

      try {
        const { blob, mime } = await fetchTrackAudioBlob(track.id, (pct) => {
          updateToastText(`Downloading “${track.title}”`, `Downloading “${track.title}”… (${pct}%)`);
        });
        if (!blob || !blob.size) throw new Error("Empty audio received");
        await cacheAudioBlob(track.id, blob, mime);
        updateStore((prev) => ({
          ...prev,
          downloads: {
            ...prev.downloads,
            [track.id]: { ...track, downloadedAt: Date.now(), sizeBytes: blob.size },
          },
        }));
        dismiss();
        toast(`Downloaded “${track.title}” for offline play`, "ok");
      } catch (err: any) {
        dismiss();
        toast(`Couldn't download: ${err?.message || "Network error"}`, "err");
      } finally {
        setActiveDownloads((prev) => {
          const next = new Set(prev);
          next.delete(track.id);
          return next;
        });
      }
    },
    [activeDownloads, toast, updateStore, updateToastText],
  );

  const removeDownload = useCallback(
    async (track: Track) => {
      if (!track || !track.id) return;
      try {
        await deleteCachedAudio(track.id);
        updateStore((prev) => {
          const downloads = { ...prev.downloads };
          delete downloads[track.id];
          return { ...prev, downloads };
        });
        toast(`Removed “${track.title}” from downloads`);
      } catch (err) {
        console.error("[offline] Remove error:", err);
      }
    },
    [toast, updateStore],
  );

  const createPlaylist = useCallback(
    (name: string, initialTrack: Track | null = null) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const playlist: Playlist = {
        id: `pl_${Date.now().toString(36)}`,
        name: trimmed,
        tracks: initialTrack ? [initialTrack] : [],
      };
      updateStore((prev) => ({ ...prev, playlists: [...prev.playlists, playlist] }));
      toast(`Playlist “${playlist.name}” created${initialTrack ? ` with “${initialTrack.title}”` : ""}`, "ok");
    },
    [toast, updateStore],
  );

  const savePlaylistFromTracks = useCallback(
    (name: string, tracks: Track[]) => {
      const trimmed = name.trim();
      if (!trimmed || !tracks.length) return null;
      const seen = new Set<string>();
      const cleanTracks = tracks.filter((t) => t?.id && !seen.has(t.id) && seen.add(t.id));
      if (!cleanTracks.length) return null;
      const playlist: Playlist = {
        id: `pl_${Date.now().toString(36)}`,
        name: trimmed,
        tracks: cleanTracks,
      };
      updateStore((prev) => ({ ...prev, playlists: [...prev.playlists, playlist] }));
      toast(`Saved “${playlist.name}” (${cleanTracks.length} songs)`, "ok");
      return playlist.id;
    },
    [toast, updateStore],
  );

  const addTrackToPlaylist = useCallback(
    (playlistId: string, track: Track) => {
      const target = storeRef.current.playlists.find((p) => p.id === playlistId);
      if (!target) return;
      if (target.tracks.some((t) => t.id === track.id)) {
        toast("Already in that playlist");
        return;
      }
      taste.record("playlist", track);
      updateStore((prev) => ({
        ...prev,
        playlists: prev.playlists.map((pl) =>
          pl.id === playlistId ? { ...pl, tracks: [...pl.tracks, track] } : pl,
        ),
      }));
      toast(`Added to “${target.name}”`, "ok");
    },
    [toast, updateStore],
  );

  const removeTrackFromPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      const target = storeRef.current.playlists.find((p) => p.id === playlistId);
      updateStore((prev) => ({
        ...prev,
        playlists: prev.playlists.map((pl) =>
          pl.id === playlistId ? { ...pl, tracks: pl.tracks.filter((t) => t.id !== trackId) } : pl,
        ),
      }));
      if (target) toast(`Removed from ${target.name}`);
    },
    [toast, updateStore],
  );

  const deletePlaylist = useCallback(
    (playlistId: string) => {
      const target = storeRef.current.playlists.find((p) => p.id === playlistId);
      updateStore((prev) => ({
        ...prev,
        playlists: prev.playlists.filter((pl) => pl.id !== playlistId),
      }));
      setView("library");
      if (target) toast(`Deleted “${target.name}”`);
    },
    [setView, toast, updateStore],
  );

  const resetTaste = useCallback(() => {
    taste.reset();
    toast("Taste profile cleared");
    updateStore((prev) => ({ ...prev }));
  }, [toast, updateStore]);

  const handleInstallClick = useCallback(async () => {
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true;
    if (isStandalone) {
      toast("Tarang is already installed");
      return;
    }
    const prompt = installPromptRef.current;
    if (!prompt) {
      setModal({ type: "install-help" });
      return;
    }
    installPromptRef.current = null;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === "accepted") toast("Tarang is installing", "ok");
    } catch {
      toast("Could not open the install prompt", "err");
    }
  }, [toast]);

  // Global keyboard shortcuts & MediaSession handlers
  useEffect(() => {
    if ("mediaSession" in navigator) {
      try {
        navigator.mediaSession.setActionHandler("play", () => {
          if (audioRef.current?.paused) togglePlay();
        });
        navigator.mediaSession.setActionHandler("pause", () => {
          if (audioRef.current && !audioRef.current.paused) togglePlay();
        });
        navigator.mediaSession.setActionHandler("nexttrack", () => void nextTrack(false));
        navigator.mediaSession.setActionHandler("previoustrack", prevTrack);
        navigator.mediaSession.setActionHandler("seekto", (details) => {
          if (details.seekTime != null && audioRef.current) {
            audioRef.current.currentTime = details.seekTime;
            broadcastJamSeek(details.seekTime);
          }
        });
      } catch {
        /* ignore */
      }
    }

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target && (/^(input|textarea)$/i.test(target.tagName) || target.isContentEditable);

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (event.key === "Escape") {
        setPopover({ open: false, track: null, rect: null, playlistId: null });
        setModal({ type: "none" });
        openLyrics(false);
        return;
      }
      if (typing) return;

      const audio = audioRef.current;
      if (event.code === "Space") {
        event.preventDefault();
        togglePlay();
      } else if (event.key === "ArrowRight" && event.shiftKey) {
        void nextTrack(false);
      } else if (event.key === "ArrowLeft" && event.shiftKey) {
        prevTrack();
      } else if (event.key === "ArrowRight" && audio?.duration) {
        audio.currentTime = Math.min(audio.duration, audio.currentTime + 5);
        broadcastJamSeek(audio.currentTime);
      } else if (event.key === "ArrowLeft" && audio?.duration) {
        audio.currentTime = Math.max(0, audio.currentTime - 5);
        broadcastJamSeek(audio.currentTime);
      } else if (event.key.toLowerCase() === "m") {
        toggleMute();
      } else if (event.key.toLowerCase() === "l") {
        toggleLike();
      } else if (event.key === "/") {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [broadcastJamSeek, nextTrack, openLyrics, prevTrack, toggleLike, toggleMute, togglePlay]);

  const openTrackMenu = useCallback((track: Track, rect: DOMRect, playlistId: string | null = null) => {
    setPopover({
      open: true,
      track,
      rect: { right: rect.right, bottom: rect.bottom, top: rect.top },
      playlistId,
    });
  }, []);

  const closePopover = useCallback(() => {
    setPopover({ open: false, track: null, rect: null, playlistId: null });
  }, []);

  const value = useMemo<TarangContextValue>(
    () => ({
      store,
      view,
      viewParams,
      setView,
      searchQuery,
      setSearchQuery,
      runSearch,
      searchResults,
      searchLoading,
      searchError,
      sidebarOpen,
      setSidebarOpen,
      sidebarCollapsed,
      setSidebarCollapsed,
      scrolled,
      setScrolled,
      mainRef,
      searchInputRef,
      presenceText,
      presenceState,
      regionCode,
      regionName,
      installVisible,
      handleInstallClick,
      current,
      audioQuality,
      loadingTrack,
      isPlaying,
      currentTime,
      duration,
      bufferedPct,
      activeDownloads,
      registerList,
      playFromList,
      startTrack,
      startRadio,
      togglePlay,
      nextTrack,
      prevTrack,
      seekToRatio,
      commitSeek,
      seekToTime,
      setVolume,
      toggleMute,
      toggleShuffle,
      toggleRepeat,
      toggleLike,
      dislikeTrack,
      downloadTrack,
      removeDownload,
      createPlaylist,
      savePlaylistFromTracks,
      addTrackToPlaylist,
      removeTrackFromPlaylist,
      deletePlaylist,
      resetTaste,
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
      popover,
      openTrackMenu,
      closePopover,
      modal,
      openNewPlaylistModal: (track = null) => setModal({ type: "new-playlist", track }),
      openAddToPlaylistModal: (track) => setModal({ type: "add-to-playlist", track }),
      openJamModal: (prefillCode) =>
        setModal({ type: "jam", ...(typeof prefillCode === "string" && prefillCode ? { prefillCode } : {}) }),
      closeModal: () => setModal({ type: "none" }),
      toasts,
      toast,
      jamState,
      createJam,
      joinJam,
      leaveJam: () => leaveJamLocal(true),
      syncJamAudioGesture,
      copyText,
      shareTrack,
      loungeOpen,
      setLoungeOpen,
      loungeVisitorId,
      loungeName,
      setLoungeName,
      shareListening,
      setShareListening,
      loungeListeners,
      loungeMessages,
      loungeUnread,
      sendLoungeMessage,
      queueOpen,
      setQueueOpen,
      upcomingTracks,
      addToQueue,
      removeFromQueue,
      moveInQueue,
      clearQueue,
      playQueuedTrack,
      refreshRecommendations,
    }),
    [
      store,
      view,
      viewParams,
      setView,
      searchQuery,
      runSearch,
      searchResults,
      searchLoading,
      searchError,
      sidebarOpen,
      sidebarCollapsed,
      scrolled,
      presenceText,
      presenceState,
      regionCode,
      regionName,
      installVisible,
      handleInstallClick,
      current,
      audioQuality,
      loadingTrack,
      isPlaying,
      currentTime,
      duration,
      bufferedPct,
      activeDownloads,
      registerList,
      playFromList,
      startTrack,
      startRadio,
      togglePlay,
      nextTrack,
      prevTrack,
      seekToRatio,
      commitSeek,
      seekToTime,
      setVolume,
      toggleMute,
      toggleShuffle,
      toggleRepeat,
      toggleLike,
      dislikeTrack,
      downloadTrack,
      removeDownload,
      createPlaylist,
      savePlaylistFromTracks,
      addTrackToPlaylist,
      removeTrackFromPlaylist,
      deletePlaylist,
      resetTaste,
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
      popover,
      openTrackMenu,
      closePopover,
      modal,
      toasts,
      toast,
      jamState,
      createJam,
      joinJam,
      leaveJamLocal,
      syncJamAudioGesture,
      copyText,
      shareTrack,
      loungeOpen,
      loungeVisitorId,
      loungeName,
      setLoungeName,
      shareListening,
      setShareListening,
      loungeListeners,
      loungeMessages,
      loungeUnread,
      sendLoungeMessage,
      queueOpen,
      setQueueOpen,
      upcomingTracks,
      addToQueue,
      removeFromQueue,
      moveInQueue,
      clearQueue,
      playQueuedTrack,
      refreshRecommendations,
    ],
  );

  return <TarangContext.Provider value={value}>{children}</TarangContext.Provider>;
}
