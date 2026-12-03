/**
 * Synced lyrics from LRCLIB (https://lrclib.net) — free, no key, no signup.
 *
 * Same rules as the web app: clean YouTube's messy titles, score candidates on
 * title + runtime, and throw away timed lyrics whose runtime is off by more than
 * a few seconds. Timed lyrics from a different cut are worse than none: every
 * line drifts a little further behind.
 */

export type LyricLine = { t: number; text: string };

export type LyricsResult = {
  synced: boolean;
  lines: LyricLine[];
  plain: string;
};

export type LyricsTrack = {
  id: string;
  title: string;
  artist: string;
  duration: number;
};

const BASE = 'https://lrclib.net/api';
const UA = 'Tarang/1.0 (mobile)';

const cache = new Map<string, LyricsResult>();
const inflight = new Map<string, Promise<LyricsResult>>();

const EMPTY: LyricsResult = { synced: false, lines: [], plain: '' };

const empty = (): LyricsResult => ({ ...EMPTY });

export function cleanTitle(raw: string): string {
  let value = String(raw || '');
  value = value.replace(/[([][^)\]]*[)\]]/g, ' ');
  value = value.split('|')[0];
  value = value.replace(
    /\b(official|lyrical|lyrics|video|song|audio|full|hd|4k|8k|remastered|music video|with lyrics|visualizer)\b/gi,
    ' ',
  );
  value = value.replace(/[#*_"'“”‘’]/g, ' ');
  return value.replace(/\s+/g, ' ').replace(/^[-–—\s]+|[-–—\s]+$/g, '').trim();
}

function cleanArtist(raw: string): string {
  return String(raw || '')
    .replace(/\s*-\s*topic$/i, '')
    .replace(/\b(vevo|official|records?|studios?|music|india|entertainment|label)\b/gi, ' ')
    .replace(/[|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function artistHints(title: string, artist: string): string[] {
  const parts = String(title || '')
    .split('|')
    .slice(1)
    .map((part) => cleanArtist(part))
    .filter((part) => part && part.length < 40);
  const clean = cleanArtist(artist);
  return [...new Set([clean, ...parts].filter(Boolean))].slice(0, 3);
}

function normalize(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097F ]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleLooksRight(got: string, wanted: string): boolean {
  const a = normalize(got);
  const b = normalize(wanted);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const wantedTokens = b.split(' ').filter((token) => token.length > 2);
  if (!wantedTokens.length) return false;
  const gotTokens = new Set(a.split(' ').filter((token) => token.length > 2));
  const hits = wantedTokens.filter((token) => gotTokens.has(token)).length;
  if (wantedTokens.length === 1) return hits === 1;
  return hits >= 2 && hits / wantedTokens.length >= 0.4;
}

export function parseLrc(lrc: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const raw of String(lrc || '').split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    if (!stamps.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    if (!text) continue;
    for (const stamp of stamps) {
      const minutes = Number(stamp[1]);
      const seconds = Number(stamp[2]);
      const fraction = stamp[3] ? Number(`0.${stamp[3]}`) : 0;
      lines.push({ t: Number((minutes * 60 + seconds + fraction).toFixed(2)), text });
    }
  }
  return lines.sort((a, b) => a.t - b.t);
}

/** fetch with a deadline; RN has no AbortSignal.timeout everywhere. */
async function request(path: string, timeoutMs = 8000): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}${path}`, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function score(entry: any, title: string, duration: number): number {
  if (!entry || entry.instrumental) return -100;
  const entryTitle = String(entry.trackName || entry.name || '');
  if (!titleLooksRight(entryTitle, title)) return -100;

  let total = 0;
  if (entry.syncedLyrics) total += 40;
  if (entry.plainLyrics) total += 5;

  const wanted = normalize(title);
  const got = normalize(entryTitle);
  const sameTitle = got === wanted || got.startsWith(`${wanted} `) || wanted.startsWith(`${got} `);

  const delta = duration && entry.duration ? Math.abs(entry.duration - duration) : 0;
  // Wrong cut = permanently out-of-sync lyrics, so drop the timing entirely.
  if (entry.syncedLyrics && duration && entry.duration && delta > 8) return -100;
  if (!sameTitle && delta > 12) return -100;
  if (delta > 60) return -100;

  if (!duration || !entry.duration) total += 0;
  else if (delta <= 1.5) total += 35;
  else if (delta <= 3) total += 22;
  else if (delta <= 8) total += 8;
  else if (delta <= 20) total -= 10;
  else total -= 30;

  if (wanted && got === wanted) total += 30;
  else if (got && (got.includes(wanted) || wanted.includes(got))) total += 15;

  const variant = /\b(remix|dance mix|mix|live|cover|karaoke|acoustic|reprise|remaster(ed)?|sped up|slowed|instrumental)\b/i;
  if (variant.test(entryTitle) && !variant.test(title)) total -= 15;

  return total;
}

function best(results: any[], title: string, duration: number): any | null {
  if (!Array.isArray(results) || !results.length) return null;
  let winner: any = null;
  let top = -Infinity;
  for (const entry of results) {
    const value = score(entry, title, duration);
    if (value > top) {
      top = value;
      winner = entry;
    }
  }
  return top >= 20 ? winner : null;
}

function toResult(entry: any): LyricsResult {
  const synced = typeof entry.syncedLyrics === 'string' && entry.syncedLyrics.includes(':');
  const plain = String(entry.plainLyrics || '').trim();
  return {
    synced,
    lines: synced ? parseLrc(entry.syncedLyrics) : [],
    plain,
  };
}

/** Long mixes and compilations never map to one track's timeline. */
function isCompilation(track: LyricsTrack): boolean {
  if (Number(track.duration) > 900) return true;
  return /\b(mashup|jukebox|compilation|non[- ]?stop|all songs|top \d+|1 hour|30 minutes|mixtape|playlist)\b/i.test(
    String(track.title || ''),
  );
}

async function lookup(track: LyricsTrack): Promise<any | null> {
  const title = cleanTitle(track.title) || track.title;
  const duration = Math.round(Number(track.duration) || 0);
  const hints = artistHints(track.title, track.artist);
  const deadline = Date.now() + 9000;
  const expired = () => Date.now() > deadline;

  for (const artist of hints.slice(0, 2)) {
    if (expired()) return null;
    const params = new URLSearchParams({ artist_name: artist, track_name: title });
    if (duration) params.set('duration', String(duration));
    const exact = await request(`/get?${params}`);
    if (exact && !exact.instrumental && (exact.syncedLyrics || exact.plainLyrics)) return exact;
  }

  const attempts: string[] = [`/search?${new URLSearchParams({ q: title })}`];
  for (const artist of hints.slice(0, 2)) {
    attempts.push(`/search?${new URLSearchParams({ track_name: title, artist_name: artist })}`);
  }
  for (const path of attempts) {
    if (expired()) return null;
    const winner = best((await request(path)) ?? [], title, duration);
    if (winner) return winner;
  }
  return null;
}

export async function fetchLyrics(track: LyricsTrack): Promise<LyricsResult> {
  const key = `${track.id}:${cleanTitle(track.title)}:${Math.round(Number(track.duration) || 0)}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const pending = inflight.get(key);
  if (pending) return pending;

  const task = (async () => {
    if (isCompilation(track)) return empty();
    const entry = await lookup(track);
    return entry ? toResult(entry) : empty();
  })();

  inflight.set(key, task);
  try {
    const result = await task;
    cache.set(key, result);
    return result;
  } finally {
    inflight.delete(key);
  }
}
