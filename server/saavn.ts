import { TtlCache } from "./cache.ts";
import { searchTracks, type Track } from "./youtube.ts";

const SAAVN_ENDPOINT = "https://www.jiosaavn.com/api.php";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const SAAVN_ID_RE = /^(?:jsv|sv)_[A-Za-z0-9_-]{3,24}$/;

export function isSaavnTrackId(id: string): boolean {
  return SAAVN_ID_RE.test(id);
}

export function stripSaavnPrefix(id: string): string {
  return id.replace(/^(?:jsv|sv)_/, "");
}

type CachedSaavnSong = {
  track: Track;
  language: string;
  encryptedMediaUrl?: string;
  has320?: boolean;
};

const songCache = new TtlCache<CachedSaavnSong>(1500);
const relatedCache = new TtlCache<Track[]>(300);
const saavnToYtCache = new TtlCache<string>(1500);
const saavnToYtInflight = new Map<string, Promise<string>>();
const modulesCache = new TtlCache<{
  charts: Array<{ id: string; title: string }>;
  playlists: Array<{ id: string; title: string }>;
}>(4);

const AVOID_VARIANTS_RE =
  /\b(?:slowed(?:\s*\+\s*reverb)?|reverb|lo[\s-]*fi|low[\s-]*fi|8d\s+audio|nightcore|karaoke|instrumental|sped[\s-]*up|remix(?:es|ed)?|mash[\s-]*ups?|unplugged|live|reaction|cover|8k|4k\s+video|teaser|trailer)\b/i;

function decodeEntities(raw: string | undefined): string {
  return String(raw || "")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function cleanSaavnTitle(raw: string): string {
  return decodeEntities(raw)
    .replace(/\s*\(from\s+[^)]*\)\s*$/i, "")
    .replace(/\s*\[from\s+[^\]]*\]\s*$/i, "")
    .trim();
}

function upgradeSaavnImage(url: string | undefined): string {
  const s = String(url || "").replace(/^http:\/\//i, "https://");
  return s.replace(/(?:50x50|150x150)(\.[a-z]+)$/i, "500x500$1");
}

function formatPlayCount(raw: unknown): string | undefined {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B plays`;
  if (n >= 1_000_000) return `${Math.round(n / 1_000_000)}M plays`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K plays`;
  return `${n} plays`;
}

function extractArtists(raw: any): string {
  const primary: Array<{ name?: string }> = raw?.more_info?.artistMap?.primary_artists || [];
  const names = primary
    .map((a) => decodeEntities(a?.name))
    .filter(Boolean);
  const deduped = [...new Set(names)];
  if (deduped.length) return deduped.slice(0, 3).join(", ");

  const singers = decodeEntities(raw?.more_info?.singers || raw?.primary_artists || raw?.singers);
  if (singers) return singers;

  const sub = decodeEntities(raw?.subtitle);
  if (sub) {
    const left = sub.split(" - ")[0]?.trim();
    if (left) return left;
  }
  return "Unknown artist";
}

export function normalizeSaavnSong(raw: any): CachedSaavnSong | null {
  const rawId = typeof raw?.id === "string" ? raw.id.trim() : "";
  if (!rawId || !/^[A-Za-z0-9_-]{3,24}$/.test(rawId)) return null;

  const title = cleanSaavnTitle(raw?.title || raw?.song || "");
  if (!title) return null;

  const duration = Number(raw?.more_info?.duration ?? raw?.duration ?? 0);
  const thumbnail = upgradeSaavnImage(raw?.image);
  if (!thumbnail) return null;

  const track: Track = {
    id: `jsv_${rawId}`,
    title,
    artist: extractArtists(raw),
    duration: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : 0,
    thumbnail,
    views: formatPlayCount(raw?.play_count),
  };
  const language = decodeEntities(raw?.language || raw?.more_info?.language || "hindi").toLowerCase() || "hindi";
  const encryptedMediaUrl =
    typeof raw?.more_info?.encrypted_media_url === "string" && raw.more_info.encrypted_media_url.trim()
      ? raw.more_info.encrypted_media_url.trim()
      : typeof raw?.encrypted_media_url === "string" && raw.encrypted_media_url.trim()
        ? raw.encrypted_media_url.trim()
        : undefined;
  const has320 =
    String(raw?.more_info?.["320kbps"] ?? raw?.["320kbps"] ?? "").toLowerCase() === "true";

  const existing = songCache.get(track.id);
  const entry: CachedSaavnSong = {
    track,
    language,
    encryptedMediaUrl: encryptedMediaUrl ?? existing?.encryptedMediaUrl,
    has320: encryptedMediaUrl ? has320 : existing?.has320,
  };
  songCache.set(track.id, entry, 12 * 60 * 60 * 1000);
  return entry;
}

async function saavnCall(
  callName: string,
  params: Record<string, string | number> = {},
  ctx = "web6dot0",
): Promise<any> {
  const sp = new URLSearchParams({
    __call: callName,
    _format: "json",
    _marker: "0",
    api_version: "4",
    ctx,
  });
  for (const [k, v] of Object.entries(params)) {
    sp.set(k, String(v));
  }
  const res = await fetch(`${SAAVN_ENDPOINT}?${sp.toString()}`, {
    headers: {
      "User-Agent": UA,
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "en-US,en;q=0.9",
    },
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`JioSaavn ${callName} responded ${res.status}`);
  return res.json();
}

export async function saavnSearch(query: string, limit = 24): Promise<Track[]> {
  const data = await saavnCall("search.getResults", {
    q: query,
    n: Math.min(Math.max(limit, 1), 40),
    p: 1,
    cc: "in",
    includeMetaTags: 1,
  });
  const list = Array.isArray(data?.results) ? data.results : [];
  const tracks: Track[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (item?.type && item.type !== "song") continue;
    const norm = normalizeSaavnSong(item);
    if (!norm || seen.has(norm.track.id)) continue;
    seen.add(norm.track.id);
    tracks.push(norm.track);
    if (tracks.length >= limit) break;
  }
  return tracks;
}

export async function saavnSongDetails(id: string): Promise<CachedSaavnSong | null> {
  const rawId = stripSaavnPrefix(id);
  const normalizedId = `jsv_${rawId}`;
  const cached = songCache.get(normalizedId);
  if (cached?.encryptedMediaUrl) return cached;

  const data = await saavnCall("song.getDetails", { pids: rawId });
  const song = Array.isArray(data?.songs) ? data.songs[0] : data?.[rawId];
  if (!song) return cached ?? null;
  return normalizeSaavnSong(song);
}

export type SaavnStreamInfo = {
  track: Track;
  url: string;
  bitrateKbps: number;
  itag: string;
  ext: string;
  mime: string;
  expiresAt: number;
};

export async function saavnResolveStream(
  id: string,
  preferDataSaver = false,
): Promise<SaavnStreamInfo | null> {
  const details = await saavnSongDetails(id);
  if (!details?.encryptedMediaUrl) return null;

  const requestedBitrate = preferDataSaver ? 96 : details.has320 === false ? 160 : 320;
  const auth = await saavnCall("song.generateAuthToken", {
    url: details.encryptedMediaUrl,
    bitrate: String(requestedBitrate),
  });
  const authUrl = typeof auth?.auth_url === "string" ? auth.auth_url.trim() : "";
  if (!authUrl || !/^https?:\/\//i.test(authUrl)) return null;

  // Prefer unsigned aac.saavncdn.com (no 15-min signature expiry or Referer lock); keep original if different CDN host.
  const isWebCdn = /^https?:\/\/web\.saavncdn\.com\//i.test(authUrl);
  const url = isWebCdn
    ? authUrl.replace(/^https?:\/\/web\.saavncdn\.com\//i, "https://aac.saavncdn.com/").split("?")[0]
    : authUrl;

  const bitrateMatch = url.match(/_(320|160|96|48|12)\.(?:mp4|m4a|aac)/i);
  const bitrateKbps = bitrateMatch ? Number(bitrateMatch[1]) : requestedBitrate;

  let expiresAt = Date.now() + 6 * 60 * 60 * 1000;
  if (!isWebCdn) {
    try {
      const exp = Number(new URL(url).searchParams.get("Expires"));
      if (Number.isFinite(exp) && exp > Date.now() / 1000) expiresAt = exp * 1000;
    } catch {
      /* keep default TTL */
    }
  }

  return {
    track: details.track,
    url,
    bitrateKbps,
    itag: `saavn_${bitrateKbps}`,
    ext: "m4a",
    mime: "audio/mp4",
    expiresAt,
  };
}

export async function saavnRelated(id: string, limit = 20): Promise<Track[]> {
  const cacheKey = `${id}:${limit}`;
  const cached = relatedCache.get(cacheKey);
  if (cached && cached.length > 0) return cached;

  const rawId = stripSaavnPrefix(id);
  const tracks: Track[] = [];
  const seen = new Set<string>([`jsv_${rawId}`]);

  // Run song details lookup and entity station creation in parallel to cut round-trips in half
  const [details, station] = await Promise.all([
    saavnSongDetails(id).catch(() => null),
    saavnCall(
      "webradio.createEntityStation",
      {
        entity_id: JSON.stringify([rawId]),
        entity_type: "queue",
      },
      "android",
    ).catch(() => null),
  ]);

  try {
    if (station?.stationid) {
      const radio = await saavnCall(
        "webradio.getSong",
        {
          stationid: station.stationid,
          k: Math.min(Math.max(limit + 4, 12), 30),
        },
        "android",
      );
      for (const [key, entry] of Object.entries(radio || {})) {
        if (key === "stationid") continue;
        const song = (entry as any)?.song ?? entry;
        const norm = normalizeSaavnSong(song);
        if (!norm || seen.has(norm.track.id)) continue;
        seen.add(norm.track.id);
        tracks.push(norm.track);
        if (tracks.length >= limit) {
          relatedCache.set(cacheKey, tracks, 10 * 60_000);
          return tracks;
        }
      }
    }
  } catch {
    /* fall through to artist/search supplement */
  }

  if (tracks.length < Math.min(limit, 8) && details?.track?.artist) {
    const primaryArtist = details.track.artist.split(",")[0]?.trim();
    if (primaryArtist && primaryArtist.toLowerCase() !== "unknown artist") {
      const extra = await saavnSearch(primaryArtist, limit).catch(() => []);
      for (const t of extra) {
        if (seen.has(t.id)) continue;
        seen.add(t.id);
        tracks.push(t);
        if (tracks.length >= limit) break;
      }
    }
  }

  if (tracks.length > 0) {
    relatedCache.set(cacheKey, tracks, 10 * 60_000);
  }
  return tracks;
}

export async function saavnPlaylistTracks(listId: string, limit = 14): Promise<Track[]> {
  const data = await saavnCall("playlist.getDetails", {
    listid: listId,
    n: Math.min(Math.max(limit + 4, 15), 35),
  });
  const list = Array.isArray(data?.list) ? data.list : [];
  const out: Track[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const norm = normalizeSaavnSong(item);
    if (!norm || seen.has(norm.track.id)) continue;
    seen.add(norm.track.id);
    out.push(norm.track);
    if (out.length >= limit) break;
  }
  return out;
}

async function getBrowseModules() {
  const cached = modulesCache.get("modules");
  if (cached) return cached;
  const mod = await saavnCall("content.getBrowseModules", {});
  const toEntries = (arr: unknown[]) =>
    arr
      .filter((x: any) => x?.id && x?.title)
      .map((x: any) => ({ id: String(x.id), title: decodeEntities(x.title) }));
  const newTrendingPlaylists = toEntries(
    (Array.isArray(mod?.new_trending) ? mod.new_trending : []).filter((n: any) => n?.type === "playlist"),
  );
  const playlists = toEntries(Array.isArray(mod?.top_playlists) ? mod.top_playlists : []);
  const charts = toEntries(Array.isArray(mod?.charts) ? mod.charts : []);
  const result = { charts, playlists: [...newTrendingPlaylists, ...playlists] };
  if (result.charts.length || result.playlists.length) {
    modulesCache.set("modules", result, 15 * 60_000);
  }
  return result;
}

const SHELF_PLAYLIST_MATCHERS: Record<string, { moduleRegex: RegExp; searchQuery: string }> = {
  trending: {
    moduleRegex: /india\s*superhits|chartbusters|most\s*searched\s*songs\s*-\s*hindi/i,
    searchQuery: "Hindi Top 50",
  },
  "latest-hindi": {
    moduleRegex: /taaza\s*tunes|hindi\s*hit\s*songs|chartbusters/i,
    searchQuery: "Taaza Tunes",
  },
  punjabi: {
    moduleRegex: /punjabi/i,
    searchQuery: "Punjabi Hit Songs",
  },
  viral: {
    moduleRegex: /viral\s*nation|viral/i,
    searchQuery: "Viral Nation",
  },
  indie: {
    moduleRegex: /best\s*of\s*indie|indie\s*-\s*hindi|indie\s*pop/i,
    searchQuery: "Best of Indie Hindi",
  },
  global: {
    moduleRegex: /english\s*hit\s*songs|international|global\s*top/i,
    searchQuery: "English Hit Songs",
  },
  lofi: {
    moduleRegex: /lofi|lo-fi|chill\s*beats|sukoon/i,
    searchQuery: "Lofi India Hits",
  },
  "90s": {
    moduleRegex: /best\s*of\s*90s|hindi\s*1990s/i,
    searchQuery: "Best of 90s Hindi",
  },
};

async function saavnSearchPlaylist(query: string): Promise<{ id: string; title: string } | null> {
  const data = await saavnCall("search.getPlaylistResults", {
    q: query,
    n: "6",
  });
  const list = Array.isArray(data?.results) ? data.results : [];
  const candidate = list.find((p: any) => p?.id && p?.title);
  return candidate ? { id: String(candidate.id), title: decodeEntities(candidate.title) } : null;
}

export async function saavnTracksForShelf(shelfKey: string, query: string, limit = 14): Promise<Track[]> {
  try {
    const spec = SHELF_PLAYLIST_MATCHERS[shelfKey];
    if (spec) {
      const mods = await getBrowseModules();
      // Search playlists first, then charts so superhits / editorial playlists win cleanly.
      const candidate =
        mods.playlists.find((item) => spec.moduleRegex.test(item.title)) ??
        mods.charts.find((item) => spec.moduleRegex.test(item.title)) ??
        (await saavnSearchPlaylist(spec.searchQuery).catch(() => null));
      if (candidate) {
        const tracks = await saavnPlaylistTracks(candidate.id, limit);
        if (tracks.length >= 6) return tracks;
      }
    }
  } catch {
    /* fallback to JioSaavn search below */
  }
  return saavnSearch(query, limit);
}

function tokenize(text: string): Set<string> {
  return new Set(
    String(text || "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
      .split(/\s+/)
      .filter((t) => t.length > 1),
  );
}

function scoreYoutubeMatch(yt: Track, target: Track): number {
  let score = 0;
  if (target.duration > 0 && yt.duration > 0) {
    const diff = Math.abs(yt.duration - target.duration);
    if (diff <= 5) score += 80;
    else if (diff <= 12) score += 55;
    else if (diff <= 25) score += 20;
    else if (diff > 45) score -= 70;
  }

  const targetTitleTokens = tokenize(target.title);
  const ytTitleTokens = tokenize(yt.title);
  let titleOverlap = 0;
  for (const tok of targetTitleTokens) {
    if (ytTitleTokens.has(tok)) titleOverlap += 1;
  }
  if (targetTitleTokens.size > 0) {
    score += Math.round((titleOverlap / targetTitleTokens.size) * 40);
  }

  const targetArtistTokens = tokenize(target.artist);
  const ytMetaTokens = new Set([...tokenize(yt.artist), ...ytTitleTokens]);
  let artistOverlap = 0;
  for (const tok of targetArtistTokens) {
    if (ytMetaTokens.has(tok)) artistOverlap += 1;
  }
  if (artistOverlap > 0) score += Math.min(25, artistOverlap * 12);

  if (AVOID_VARIANTS_RE.test(yt.title) && !AVOID_VARIANTS_RE.test(target.title)) {
    score -= 45;
  }
  return score;
}

/**
 * Resolves a `sv_<saavnId>` track onto a clean duration-matched YouTube videoId
 * so Tarang displays crisp JioSaavn studio metadata while streaming via YouTube.
 */
export async function resolveSaavnToYoutubeId(id: string, seedMeta?: Track | null): Promise<string> {
  if (!isSaavnTrackId(id)) return id;

  const cached = saavnToYtCache.get(id);
  if (cached) return cached;

  const existing = saavnToYtInflight.get(id);
  if (existing) return existing;

  const job = (async () => {
    const meta = seedMeta || (await saavnSongDetails(id).catch(() => null))?.track;
    if (!meta?.title) {
      throw new Error(`Track metadata not found for ${id}`);
    }

    const primaryArtist = meta.artist && meta.artist !== "Unknown artist" ? meta.artist.split(",")[0].trim() : "";
    const primaryQuery = primaryArtist ? `${meta.title} ${primaryArtist}` : meta.title;
    let candidates = await searchTracks(primaryQuery, 8, "IN").catch(() => [] as Track[]);
    if (!candidates.length && primaryArtist) {
      candidates = await searchTracks(meta.title, 8, "IN").catch(() => [] as Track[]);
    }
    if (!candidates.length) {
      throw new Error(`No YouTube audio stream match found for "${meta.title}"`);
    }

    let best = candidates[0];
    let bestScore = scoreYoutubeMatch(best, meta);
    for (let i = 1; i < candidates.length; i += 1) {
      const s = scoreYoutubeMatch(candidates[i], meta);
      if (s > bestScore) {
        best = candidates[i];
        bestScore = s;
      }
    }

    saavnToYtCache.set(id, best.id, 24 * 60 * 60 * 1000);
    return best.id;
  })().finally(() => {
    saavnToYtInflight.delete(id);
  });

  saavnToYtInflight.set(id, job);
  return job;
}
