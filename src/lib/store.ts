import type { AudioQualityInfo, LyricLine, LyricWordTiming, StoreState, Track } from "./types";

export const LS_KEY = "tarang.v1";
export const AUDIO_CACHE = "tarang-audio-v1";

export const defaultStore = (): StoreState => ({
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

export function formatAudioQuality(
  quality: AudioQualityInfo | null | undefined,
): { label: string; title: string; hifi: boolean } | null {
  if (!quality || !quality.bitrateKbps || quality.bitrateKbps <= 0) return null;
  const ext = String(quality.ext || "").toLowerCase();
  const codec = ext === "webm" ? "OPUS" : ext === "m4a" ? "AAC" : ext.toUpperCase() || "AUDIO";
  const srcLabel = quality.source === "jiosaavn" ? "JioSaavn" : "YouTube";
  const hifi = quality.bitrateKbps >= 256;
  return {
    label: `${quality.bitrateKbps}k ${codec}`,
    title: `${quality.bitrateKbps} kbps ${codec} · ${srcLabel}`,
    hifi,
  };
}

export function loadStore(): StoreState {
  if (typeof window === "undefined") return defaultStore();
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY) || "{}");
    const recents = Array.isArray(raw.recents) ? raw.recents : [];
    return {
      ...defaultStore(),
      ...raw,
      liked: raw.liked || {},
      playlists: raw.playlists || [],
      downloads: raw.downloads || {},
      recents,
      journal: Array.isArray(raw.journal) ? raw.journal : recents,
      repeat: raw.repeat === "one" ? "one" : "off",
    };
  } catch {
    return defaultStore();
  }
}

export function saveStoreToLS(store: StoreState) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(store));
  } catch {
    /* private mode */
  }
}

export function upgradeThumbnail(url: string | undefined): string {
  const value = String(url || "");
  if (value.includes("googleusercontent.com")) return value.replace(/=w\d+-h\d+/, "=w800-h800");
  return value.replace(/\/(?:default|mqdefault|hqdefault|sddefault)\.(?:jpg|webp)$/, "/maxresdefault.jpg");
}

export function fmtTime(seconds: number | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function createUuid(): string {
  return (
    globalThis.crypto?.randomUUID?.() ||
    "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
      const random = Math.floor(Math.random() * 16);
      return (char === "x" ? random : (random & 0x3) | 0x8).toString(16);
    })
  );
}

export const AVOIDED_RECOMMENDATION_VARIANTS =
  /\b(?:lo[\s-]*fi|low[\s-]*fi|remix(?:es|ed|ing)?|mash[\s-]*ups?|slowed(?:\s*\+\s*reverb)?|reverb|8d\s+audio|nightcore|karaoke|sped[\s-]*up|instrumental\s+version)\b/i;

export function recommendationIdentity(track: Track | null | undefined) {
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

export function sameRecommendedSong(first: Track | null | undefined, second: Track | null | undefined) {
  const a = recommendationIdentity(first);
  const b = recommendationIdentity(second);
  if (!a.title || a.title !== b.title) return false;
  if (!a.artist.size || !b.artist.size) return true;
  let overlap = 0;
  for (const token of a.artist) if (b.artist.has(token)) overlap += 1;
  const smallerArtist = Math.min(a.artist.size, b.artist.size);
  return overlap >= Math.min(2, smallerArtist) && overlap / smallerArtist >= 0.6;
}

function syllableWeight(word: string) {
  const text = String(word).replace(/[^\p{L}\p{N}]/gu, "");
  if (!text) return 1;
  if (/[a-z]/i.test(text)) {
    const groups = text.toLowerCase().match(/[aeiouy]+/g);
    return Math.max(1, groups ? groups.length : Math.ceil(text.length / 3));
  }
  return Math.max(1, Math.round(text.length / 2.1));
}

export function computeWordTimings(line: LyricLine, nextStart?: number): LyricWordTiming[] {
  const words = String(line.text || "").split(/\s+/).filter(Boolean);
  if (!words.length) return [];

  const weights = words.map(syllableWeight);
  const total = weights.reduce((sum, value) => sum + value, 0) || 1;
  const sung = Math.max(0.9, total * 0.34);
  const gap = nextStart && nextStart > line.t ? nextStart - line.t : 0;
  const span = gap > 0 ? Math.max(0.8, Math.min(gap - 0.25, Math.max(sung, gap * 0.8))) : sung;

  let cursor = line.t;
  return words.map((text, i) => {
    const start = cursor;
    cursor += (span * weights[i]) / total;
    return { text, start, end: cursor };
  });
}
