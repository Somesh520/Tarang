import { recommendationIdentity, upgradeThumbnail } from "./store";
import type { Track } from "./types";

const KEY = "tarang.taste.v2";
const HALF_LIFE_DAYS = 21;

const WEIGHTS = {
  play: 1,
  complete: 2.6,
  skip: -2.2,
  like: 4,
  unlike: -0.8,
  dislike: -6,
  playlist: 3,
  radio: 1.2,
  replay: 2.4,
} as const;

export type TasteEventType = keyof typeof WEIGHTS;

interface TasteEvent {
  id: string;
  title: string;
  artist: string;
  thumbnail: string;
  duration: number;
  type: TasteEventType;
  ts: number;
  ratio?: number;
}

interface TasteDb {
  events: TasteEvent[];
  searches: { q: string; ts: number }[];
  dislikes: Record<string, number>;
  version: number;
}

const STOP = new Set(
  `official video audio song full lyrics lyric hd 4k 8k 16k music feat ft remix version live cover new latest status whatsapp mashup jukebox from with and the for you your
   video song lyrical visualizer fullvideo fullsong trailer teaser motion poster making behind scenes promo tseries sony zee tips
   the a an of in on to is it my me we our this that all most best top`
    .split(/\s+/)
    .filter(Boolean),
);

const SCRIPTS = [
  { name: "Hindi", re: /[\u0900-\u097F]/ },
  { name: "Punjabi", re: /[\u0A00-\u0A7F]/ },
  { name: "Tamil", re: /[\u0B80-\u0BFF]/ },
  { name: "Telugu", re: /[\u0C00-\u0C7F]/ },
  { name: "Bengali", re: /[\u0980-\u09FF]/ },
  { name: "Gujarati", re: /[\u0A80-\u0AFF]/ },
  { name: "Kannada", re: /[\u0C80-\u0CFF]/ },
  { name: "Malayalam", re: /[\u0D00-\u0D7F]/ },
  { name: "Arabic", re: /[\u0600-\u06FF]/ },
];

function emptyState(): TasteDb {
  return { events: [], searches: [], dislikes: {}, version: 2 };
}

function load(): TasteDb {
  if (typeof window === "undefined") return emptyState();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "null");
    if (!raw || !Array.isArray(raw.events)) return emptyState();
    return { ...emptyState(), ...raw, dislikes: raw.dislikes || {} };
  } catch {
    return emptyState();
  }
}

let db: TasteDb = emptyState();
let hydrated = false;

function ensureLoaded() {
  if (!hydrated && typeof window !== "undefined") {
    db = load();
    hydrated = true;
  }
}

function persist() {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    /* storage full / private mode */
  }
}

function decay(ts: number) {
  const days = Math.max(0, (Date.now() - ts) / 86_400_000);
  return Math.pow(0.5, days / HALF_LIFE_DAYS);
}

function detectScript(text: string) {
  for (const script of SCRIPTS) if (script.re.test(text)) return script.name;
  return "Latin";
}

function tokenize(text: string) {
  return String(text || "")
    .toLowerCase()
    .replace(/[\u2018\u2019'"`]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 2 && !STOP.has(token) && !/^\d+$/.test(token));
}

function add(map: Map<string, number>, key: string, value: number) {
  if (!key) return;
  map.set(key, (map.get(key) || 0) + value);
}

const UNKNOWN_ARTIST_SET = new Set(["unknown", "unknown artist", "various artists", ""]);

export function splitArtistNames(raw: string | undefined): string[] {
  const parts = String(raw || "")
    .split(/(?:\s*,\s*|\s+&\s+|\s+\b(?:feat\.?|ft\.?|featuring|with)\b\s*|\s*[•·/×]\s*)/i)
    .map((part) => part.replace(/\s*-\s*topic$/i, "").trim())
    .filter((part) => part.length > 1 && !UNKNOWN_ARTIST_SET.has(part.toLowerCase()));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const key = part.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(part);
  }
  return out;
}

function snapshotTrack(track: Track | null | undefined) {
  if (!track || !track.id) return null;
  return {
    id: track.id,
    title: track.title || "",
    artist: track.artist || "",
    thumbnail: track.thumbnail || "",
    duration: track.duration || 0,
  };
}

export const taste = {
  record(type: TasteEventType, track: Track | null | undefined, extra: { ratio?: number } = {}) {
    ensureLoaded();
    const snap = snapshotTrack(track);
    if (!snap || !(type in WEIGHTS)) return;

    if (type === "dislike") {
      db.dislikes[snap.id] = Date.now();
    }
    if (type === "unlike") delete db.dislikes[snap.id];

    db.events.push({ ...snap, type, ts: Date.now(), ...extra });
    if (db.events.length > 800) db.events = db.events.slice(-800);
    persist();
  },

  recordSearch(query: string) {
    ensureLoaded();
    const q = String(query || "").trim();
    if (q.length < 2) return;
    db.searches.push({ q, ts: Date.now() });
    if (db.searches.length > 200) db.searches = db.searches.slice(-200);
    persist();
  },

  recordReplay(track: Track) {
    this.record("replay", track);
  },

  dislike(track: Track) {
    this.record("dislike", track);
  },

  isDisliked(id: string) {
    ensureLoaded();
    return Boolean(db.dislikes[id]);
  },

  profile() {
    ensureLoaded();
    const artists = new Map<string, number>();
    const artistDisplay = new Map<string, string>();
    const terms = new Map<string, number>();
    const scripts = new Map<string, number>();
    const recent = new Map<string, number>();
    const trackBalance = new Map<string, number>();
    let plays = 0;
    let completions = 0;
    let skips = 0;
    let likes = 0;
    let lastPlayed: TasteEvent | null = null;

    for (const event of db.events) {
      const age = decay(event.ts);
      const weight = (WEIGHTS[event.type] || 0) * age;
      if (!weight) continue;

      if (event.type === "play") {
        plays += 1;
        lastPlayed = event;
      }
      if (event.type === "complete") completions += 1;
      if (event.type === "skip") skips += 1;
      if (event.type === "like") likes += 1;

      add(trackBalance, event.id, weight);

      const artistParts = splitArtistNames(event.artist);
      if (artistParts.length) {
        const share = weight / Math.min(artistParts.length, 2);
        for (const name of artistParts) {
          const key = name.toLowerCase();
          add(artists, key, share);
          if (!artistDisplay.has(key)) artistDisplay.set(key, name);
        }
      }
      recent.set(event.id, Math.max(recent.get(event.id) || 0, event.ts));

      for (const token of tokenize(event.title)) add(terms, token, weight * 0.8);
      add(scripts, detectScript(event.title), weight * 0.6);
    }

    for (const search of db.searches) {
      const age = decay(search.ts);
      for (const token of tokenize(search.q)) add(terms, token, 0.55 * age);
    }

    const sortedArtists: [string, number][] = [...artists.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([key, score]) => [artistDisplay.get(key) || key, score]);
    const sortedTerms = [...terms.entries()].sort((a, b) => b[1] - a[1]);

    return {
      artists,
      artistDisplay,
      terms,
      scripts,
      recent,
      trackBalance,
      sortedArtists,
      sortedTerms,
      plays,
      completions,
      skips,
      likes,
      lastPlayed,
      disliked: db.dislikes,
      totalEvents: db.events.length,
    };
  },

  topArtists(limit = 5) {
    return this.profile()
      .sortedArtists.slice(0, limit)
      .filter(([, score]) => score > 0)
      .map(([name, score]) => ({ name, score }));
  },

  topTerms(limit = 8) {
    return this.profile()
      .sortedTerms.slice(0, limit)
      .filter(([, score]) => score > 0)
      .map(([term, score]) => ({ term, score }));
  },

  lastPlayed() {
    return this.profile().lastPlayed;
  },

  hasHistory() {
    ensureLoaded();
    return db.events.some((event) => event.type === "play" || event.type === "like");
  },

  rank(candidates: Track[], options: { excludeIds?: string[]; seed?: Track | null; limit?: number } = {}): Track[] {
    const { excludeIds = [], seed = null, limit = 40 } = options;
    const profile = this.profile();
    const excluded = new Set(excludeIds);

    const maxArtist = Math.max(1e-9, profile.sortedArtists[0]?.[1] || 1);
    const maxTerm = Math.max(1e-9, profile.sortedTerms[0]?.[1] || 1);
    const maxScript = Math.max(1e-9, Math.max(0, ...[...profile.scripts.values()]));

    const seedTokens = seed ? new Set(tokenize(seed.title)) : new Set<string>();
    const seedArtists = new Set(splitArtistNames(seed?.artist).map((a) => a.toLowerCase()));

    const now = Date.now();
    const scored: { track: Track; score: number }[] = [];

    for (const track of candidates) {
      if (!track || !track.id || excluded.has(track.id)) continue;
      if (profile.disliked[track.id]) continue;

      const trackArtists = splitArtistNames(track.artist);
      let artistScore = 0;
      for (const name of trackArtists) {
        const s = (profile.artists.get(name.toLowerCase()) || 0) / maxArtist;
        if (s > artistScore) artistScore = s;
      }
      const script = detectScript(track.title);
      const scriptScore = (profile.scripts.get(script) || 0) / maxScript;

      let termScore = 0;
      const tokens = tokenize(track.title);
      for (const token of tokens) {
        const weight = profile.terms.get(token);
        if (weight) termScore += weight / maxTerm;
      }
      if (tokens.length) termScore /= Math.min(tokens.length, 6);

      let seedScore = 0;
      if (seed) {
        if (trackArtists.some((a) => seedArtists.has(a.toLowerCase()))) seedScore += 0.65;
        let overlap = 0;
        for (const token of tokens) if (seedTokens.has(token)) overlap += 1;
        if (seedTokens.size) seedScore += Math.min(0.4, overlap / seedTokens.size);
      }

      const seenBefore = profile.recent.has(track.id);
      const discovery = seenBefore ? 0 : 0.16;
      const liked = Boolean(track.liked);
      const affinity = profile.trackBalance.get(track.id) || 0;
      const completionBoost = affinity > 0 ? Math.min(0.18, affinity * 0.025) : Math.max(-0.35, affinity * 0.08);

      let penalty = 0;
      const lastSeen = profile.recent.get(track.id);
      if (lastSeen && now - lastSeen < 2 * 60 * 60 * 1000) penalty += 0.55;

      const score =
        artistScore * 0.48 +
        termScore * 0.22 +
        scriptScore * 0.08 +
        seedScore * 0.18 +
        discovery +
        completionBoost +
        (liked ? 0.14 : 0) -
        penalty;

      scored.push({ track, score });
    }

    scored.sort((a, b) => b.score - a.score);

    const perArtist = new Map<string, number>();
    const result: Track[] = [];
    for (const row of scored) {
      const key = (splitArtistNames(row.track.artist)[0] || row.track.artist || "").toLowerCase();
      const count = perArtist.get(key) || 0;
      if (count >= 2 && result.length < limit) continue;
      perArtist.set(key, count + 1);
      result.push({ ...row.track, _score: Number(row.score.toFixed(4)) });
      if (result.length >= limit) break;
    }
    return result;
  },

  seedsFor(limit = 3) {
    return this.topArtists(limit).map((entry) => entry.name);
  },

  stats() {
    ensureLoaded();
    return {
      events: db.events.length,
      searches: db.searches.length,
      dislikes: Object.keys(db.dislikes).length,
    };
  },

  reset() {
    db = emptyState();
    persist();
  },
};

export interface RankedJournalTrack extends Track {
  playCount: number;
}

/**
 * Builds an auto-updating Spotify "On Repeat" style playlist directly from the
 * user's Listening Journal + Likes + Taste completion signals.
 */
export function buildJournalOnRepeat(
  journal: Track[],
  liked: Record<string, Track>,
  limit = 25,
): RankedJournalTrack[] {
  const tasteProfile = taste.profile();
  const buckets = new Map<
    string,
    {
      track: Track;
      playCount: number;
      latestTs: number;
      score: number;
    }
  >();

  for (const entry of journal) {
    if (!entry?.id || tasteProfile.disliked[entry.id]) continue;
    const ident = recommendationIdentity(entry);
    const key = ident.title ? `${ident.title}::${[...ident.artist].slice(0, 2).join(",")}` : entry.id;
    const ts = Number(entry.playedAt || 0) || Date.now();
    const recency = decay(ts);
    const isLiked = Boolean(liked[entry.id] || entry.liked);
    const affinity = tasteProfile.trackBalance.get(entry.id) || 0;
    const existing = buckets.get(key);

    if (!existing) {
      buckets.set(key, {
        track: { ...entry, thumbnail: upgradeThumbnail(entry.thumbnail), liked: isLiked },
        playCount: 1,
        latestTs: ts,
        score: 2.2 * recency + (isLiked ? 2.6 : 0) + Math.max(-1.5, affinity * 0.35),
      });
    } else {
      existing.playCount += 1;
      existing.score += 2.2 * recency;
      if (ts > existing.latestTs) {
        existing.latestTs = ts;
        existing.track = { ...entry, thumbnail: upgradeThumbnail(entry.thumbnail), liked: isLiked || existing.track.liked };
      }
    }
  }

  for (const likedTrack of Object.values(liked)) {
    if (!likedTrack?.id || tasteProfile.disliked[likedTrack.id]) continue;
    const ident = recommendationIdentity(likedTrack);
    const key = ident.title ? `${ident.title}::${[...ident.artist].slice(0, 2).join(",")}` : likedTrack.id;
    if (!buckets.has(key)) {
      buckets.set(key, {
        track: { ...likedTrack, thumbnail: upgradeThumbnail(likedTrack.thumbnail), liked: true },
        playCount: 1,
        latestTs: 0,
        score: 2.4,
      });
    }
  }

  return [...buckets.values()]
    .sort((a, b) => {
      const aRepeat = a.playCount >= 2 ? 1 : 0;
      const bRepeat = b.playCount >= 2 ? 1 : 0;
      if (bRepeat !== aRepeat) return bRepeat - aRepeat;
      if (b.playCount !== a.playCount) return b.playCount - a.playCount;
      if (Math.abs(b.score - a.score) > 0.05) return b.score - a.score;
      return b.latestTs - a.latestTs;
    })
    .slice(0, limit)
    .map((item) => ({ ...item.track, playCount: item.playCount }));
}

export function buildJournalTopArtists(
  journal: Track[],
  liked: Record<string, Track>,
  limit = 5,
): { name: string; score: number }[] {
  const scores = new Map<string, number>();
  const display = new Map<string, string>();
  const tasteTop = taste.topArtists(limit * 2);
  for (const entry of tasteTop) {
    const key = entry.name.toLowerCase();
    scores.set(key, (scores.get(key) || 0) + entry.score);
    display.set(key, entry.name);
  }
  for (const entry of journal.slice(0, 200)) {
    const weight = entry.playedAt ? 1.2 * decay(entry.playedAt) : 0.9;
    for (const name of splitArtistNames(entry.artist)) {
      const key = name.toLowerCase();
      scores.set(key, (scores.get(key) || 0) + weight);
      if (!display.has(key)) display.set(key, name);
    }
  }
  for (const entry of Object.values(liked)) {
    for (const name of splitArtistNames(entry.artist)) {
      const key = name.toLowerCase();
      scores.set(key, (scores.get(key) || 0) + 2.0);
      if (!display.has(key)) display.set(key, name);
    }
  }
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([key, score]) => ({ name: display.get(key) || key, score }));
}
