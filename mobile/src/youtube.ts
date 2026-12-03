/**
 * YouTube, resolved on the phone.
 *
 * The signed googlevideo URL a player response returns is bound to the IP that
 * asked for it. Resolving on the device means the request and the playback come
 * from the same address, which is why this works here and not from a server.
 *
 * Two clients are used, the same pair our server uses:
 *  - music.youtube.com (WEB_REMIX) for search, so results are songs and not
 *    videos, teasers or playlists;
 *  - youtube.com (visionOS) for playback, the one client that still hands out
 *    plain audio URLs without a BotGuard token.
 */

export type Track = {
  id: string;
  title: string;
  artist: string;
  duration: number;
  thumbnail: string;
};

export type AudioFormat = {
  url: string;
  itag: string;
  bitrateKbps: number;
  mime: string;
  label: string;
};

const PAGE_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const VISIONOS_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';

const MUSIC_CLIENT_VERSION = '1.20241127.01.00';
const VISIONOS_CLIENT_VERSION = '1.02';

// Songs only: no albums, playlists or podcasts.
const SONGS_FILTER = 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D';

const musicContext = {
  client: {
    clientName: 'WEB_REMIX',
    clientVersion: MUSIC_CLIENT_VERSION,
    hl: 'en',
    gl: 'IN',
  },
};

export class YouTubeError extends Error {
  code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = 'YouTubeError';
    this.code = code;
  }
}

async function jsonPost(url: string, body: unknown, headers: Record<string, string>) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new YouTubeError(`YouTube responded ${res.status}`, res.status === 403 ? 'BLOCKED' : 'UPSTREAM');
  }
  return res.json();
}

function textOf(node: any): string {
  if (!node) return '';
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (Array.isArray(node.runs)) return node.runs.map((run: any) => run.text ?? '').join('');
  return '';
}

function parseDuration(raw: string): number {
  if (!raw) return 0;
  return raw
    .split(':')
    .map((part) => parseInt(part, 10) || 0)
    .reduce((acc, part) => acc * 60 + part, 0);
}

const DURATION_RE = /^\d{1,2}:\d{2}(?::\d{2})?$/;

/** "Kesariya (From \"Brahmastra\")" -> "Kesariya" */
function cleanTitle(raw: string): string {
  return String(raw || '')
    .replace(/\s*\(from\s+[^)]*\)\s*$/i, '')
    .replace(/\s*\[from\s+[^\]]*\]\s*$/i, '')
    .trim();
}

function cleanArtist(raw: string): string {
  return String(raw || 'Unknown artist')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .replace(/\s*\|\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

function songTitleKey(raw: string): string {
  return String(raw || '')
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s*[\[(](?:from\b|official\b|lyrics?\b|audio\b|lyrical\b|visualizer\b)[^)\]]*[\])]/gi, ' ')
    .replace(/\s*[\[(][^)\]]*\b(?:version|cover|remake|reprise)\b[^)\]]*[\])]\s*$/i, '')
    .replace(/\s*[-–—|:]\s*[^|–—:]*\b(?:version|cover|remake|reprise)\b.*$/i, '')
    .replace(/\s+(?:official\s+)?(?:video|audio|lyrics?|lyrical|visualizer|full\s+song)\s*$/i, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function artistTokens(raw: string): Set<string> {
  const normalized = String(raw || '')
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ');
  return new Set(normalized.split(/\s+/).filter((word) => word && !['and', 'feat', 'ft', 'official', 'topic', 'vevo'].includes(word)));
}

export function isSameSong(first: Track, second: Track): boolean {
  const firstTitle = songTitleKey(first.title);
  if (!firstTitle || firstTitle !== songTitleKey(second.title)) return false;

  const firstArtist = artistTokens(first.artist);
  const secondArtist = artistTokens(second.artist);
  if (!firstArtist.size || !secondArtist.size) return true;

  let overlap = 0;
  for (const token of firstArtist) if (secondArtist.has(token)) overlap += 1;
  const smallerArtist = Math.min(firstArtist.size, secondArtist.size);
  return overlap >= Math.min(2, smallerArtist) && overlap / smallerArtist >= 0.6;
}

function itemToTrack(item: any): Track | null {
  const id = item?.playlistItemData?.videoId;
  if (!id || typeof id !== 'string') return null;

  const columns = item?.flexColumns ?? [];
  const title = cleanTitle(textOf(columns[0]?.musicResponsiveListItemFlexColumnRenderer?.text));
  if (!title) return null;

  const runs: any[] = columns[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [];
  const parts = runs.map((run: any) => String(run?.text ?? '').trim()).filter((text) => text && text !== '•');
  const durationText = parts.find((part) => DURATION_RE.test(part)) ?? '';
  const artist = cleanArtist(parts.find((part) => !DURATION_RE.test(part)) ?? '');

  const duration =
    parseDuration(durationText) || parseDuration(textOf(item?.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text));
  if (duration < 30) return null;

  const sources = item?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
  const thumbnail = sources.length
    ? sources[sources.length - 1].url
    : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

  return { id, title, artist, duration, thumbnail };
}

export async function searchSongs(query: string, limit = 20): Promise<Track[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const data = await jsonPost(
    'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
    { context: musicContext, query: trimmed, params: SONGS_FILTER },
    {
      'User-Agent': PAGE_UA,
      'Accept-Language': 'en-US,en;q=0.9',
      Origin: 'https://music.youtube.com',
      'X-Youtube-Client-Name': '67',
      'X-Youtube-Client-Version': MUSIC_CLIENT_VERSION,
    },
  );

  const items: any[] = [];
  (function walk(node: any) {
    if (!node || typeof node !== 'object') return;
    if (node.musicResponsiveListItemRenderer) items.push(node.musicResponsiveListItemRenderer);
    for (const key in node) {
      if (key === 'musicResponsiveListItemRenderer') continue;
      walk(node[key]);
    }
  })(data);

  const tracks: Track[] = [];
  for (const item of items) {
    const track = itemToTrack(item);
    if (!track || tracks.some((seen) => seen.id === track.id || isSameSong(seen, track))) continue;
    tracks.push(track);
    if (tracks.length >= limit) break;
  }
  return tracks;
}

/* ------------------------------- radio ----------------------------------- */

const radioCache = new Map<string, Track[]>();
let radioCooldownUntil = 0;

function panelToTrack(item: any): Track | null {
  const id = item?.videoId;
  if (!id || typeof id !== 'string') return null;

  const title = cleanTitle(textOf(item?.title));
  if (!title) return null;

  const artist = cleanArtist(textOf(item?.longBylineText) || textOf(item?.shortBylineText));
  const duration = parseDuration(textOf(item?.lengthText));
  if (duration < 45 || duration > 15 * 60) return null;

  const thumbnails = item?.thumbnail?.thumbnails ?? [];
  const thumbnail = thumbnails.length
    ? thumbnails[thumbnails.length - 1].url
    : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

  return { id, title, artist, duration, thumbnail };
}

export function dedupeTracks(tracks: Track[], skipTrack?: Track): Track[] {
  const out: Track[] = [];
  for (const track of tracks) {
    if (
      !track ||
      track.id === skipTrack?.id ||
      (skipTrack && isSameSong(track, skipTrack)) ||
      out.some((seen) => seen.id === track.id || isSameSong(seen, track))
    ) continue;
    out.push(track);
  }
  return out;
}

/**
 * The queue YouTube Music builds for a song (RDAMVM + videoId). This is what
 * makes the player endless: same seed, songs that flow from it.
 */
export async function fetchRadio(seed: Track, limit = 20): Promise<Track[]> {
  const cached = radioCache.get(seed.id);
  if (cached) return cached.slice(0, limit);

  // A burst of `next` calls gets 403 for minutes; stop asking and use search.
  if (Date.now() < radioCooldownUntil) return searchNearby(seed, limit);

  try {
    const data = await jsonPost(
      'https://music.youtube.com/youtubei/v1/next?prettyPrint=false',
      {
        context: musicContext,
        videoId: seed.id,
        playlistId: `RDAMVM${seed.id}`,
        isAudioOnly: true,
      },
      {
        'User-Agent': PAGE_UA,
        'Accept-Language': 'en-US,en;q=0.9',
        Origin: 'https://music.youtube.com',
        'X-Youtube-Client-Name': '67',
        'X-Youtube-Client-Version': MUSIC_CLIENT_VERSION,
      },
    );

    const panels: any[] = [];
    (function walk(node: any) {
      if (!node || typeof node !== 'object') return;
      if (node.playlistPanelVideoRenderer) panels.push(node.playlistPanelVideoRenderer);
      for (const key in node) {
        if (key === 'playlistPanelVideoRenderer') continue;
        walk(node[key]);
      }
    })(data);

    const tracks = dedupeTracks(panels.map(panelToTrack) as Track[], seed).slice(0, Math.max(limit, 30));
    if (tracks.length >= 5) {
      radioCache.set(seed.id, tracks);
      return tracks.slice(0, limit);
    }
    return mergeSearchFallback(tracks, seed, limit);
  } catch {
    radioCooldownUntil = Date.now() + 90_000;
    return searchNearby(seed, limit);
  }
}

/** Catalogue songs by the same artist when the radio graph is unavailable. */
async function searchNearby(seed: Track, limit: number): Promise<Track[]> {
  try {
    const query = `${cleanTitle(seed.title)} ${cleanArtist(seed.artist)}`.trim();
    const found = await searchSongs(query, Math.max(limit, 24));
    if (found.length) return dedupeTracks(found, seed).slice(0, limit);
    const byArtist = await searchSongs(cleanArtist(seed.artist) || query, Math.max(limit, 24));
    return dedupeTracks(byArtist, seed).slice(0, limit);
  } catch {
    return [];
  }
}

async function mergeSearchFallback(tracks: Track[], seed: Track, limit: number): Promise<Track[]> {
  const extra = (await searchNearby(seed, limit)).filter(
    (track) => !tracks.some((existing) => existing.id === track.id || isSameSong(existing, track)),
  );
  const merged = dedupeTracks([...tracks, ...extra], seed).slice(0, Math.max(limit, 30));
  if (merged.length >= 5) radioCache.set(seed.id, merged);
  return merged.slice(0, limit);
}

/* ---------------------------- playback formats ---------------------------- */

type Session = { visitorData: string; apiKey: string; cookie: string };

let session: Session | null = null;
let sessionPromise: Promise<Session | null> | null = null;

/** One watch-page load per app run gives the visitor identity + API key. */
async function bootstrap(force = false): Promise<Session | null> {
  if (!force && session) return session;
  if (sessionPromise) return sessionPromise;

  sessionPromise = (async () => {
    try {
      const res = await fetch('https://www.youtube.com/watch?v=dQw4w9WgXcQ&hl=en', {
        headers: {
          'User-Agent': PAGE_UA,
          'Accept-Language': 'en-US,en;q=0.9',
          Cookie: 'SOCS=CAI; PREF=hl=en&gl=IN',
        },
      });
      if (!res.ok) return null;
      const html = await res.text();
      const visitorData = html.match(/"VISITOR_DATA":"([^"]+)"/)?.[1] ?? '';
      const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] ?? '';
      if (!visitorData) return null;
      const cookieId = html.match(/VISITOR_INFO1_LIVE=([^;"']+)/)?.[1] ?? visitorData;
      session = {
        visitorData,
        apiKey,
        cookie: `SOCS=CAI; PREF=hl=en&gl=IN; VISITOR_INFO1_LIVE=${cookieId}`,
      };
      return session;
    } catch {
      return null;
    } finally {
      sessionPromise = null;
    }
  })();

  return sessionPromise;
}

function extFor(mime: string): string {
  if (mime.includes('webm')) return 'webm';
  if (mime.includes('mp4')) return 'm4a';
  return 'audio';
}

function isOpus(format: any): boolean {
  return String(format?.mimeType ?? '').includes('opus');
}

function bitrateOf(format: any): number {
  return Number(format?.bitrate ?? format?.averageBitrate ?? 0) || 0;
}

/**
 * Highest quality means: whatever the platform can actually decode, at the
 * highest bitrate the response offers.
 *
 * iOS (AVPlayer) only plays AAC in .m4a, so Opus is filtered out there. Android
 * (ExoPlayer) plays both, so it gets the real winner — usually Opus 251 at
 * ~160k, and 141/774 (~256k) when YouTube serves them. Equal bitrates prefer
 * Opus.
 */
function pickFormat(formats: any[], platform: string, rank = 0): AudioFormat | null {
  const musicOnly = platform === 'ios' || platform === 'web';
  const audio = formats.filter((format) => {
    if (typeof format?.mimeType !== 'string' || !format.mimeType.startsWith('audio/') || !format.url) return false;
    if (musicOnly && !format.mimeType.includes('mp4')) return false;
    return true;
  });
  if (!audio.length) return null;

  const ranked = [...audio].sort((a, b) => {
    const delta = bitrateOf(b) - bitrateOf(a);
    if (delta !== 0) return delta;
    return Number(isOpus(b)) - Number(isOpus(a));
  });

  const best = ranked[Math.min(rank, ranked.length - 1)];
  const mime = String(best.mimeType);
  const bitrateKbps = Math.round(bitrateOf(best) / 1000);
  return {
    url: String(best.url),
    itag: String(best.itag ?? ''),
    bitrateKbps,
    mime,
    label: `${extFor(mime).toUpperCase()} · ${best.itag ?? '?'}${bitrateKbps ? ` · ${bitrateKbps}k` : ''}`,
  };
}

type ClientDef = {
  name: string;
  id: string;
  version: string;
  ua: string;
  extra: Record<string, unknown>;
};

/**
 * YouTube refuses or ciphers some responses per client, so more than one is
 * tried. VisionOS answers most tracks; the VR client is the reliable fallback
 * because it still hands out plain (unciphered) URLs without a BotGuard token.
 */
const CLIENTS: ClientDef[] = [
  {
    name: 'VISIONOS',
    id: '101',
    version: VISIONOS_CLIENT_VERSION,
    ua: VISIONOS_UA,
    extra: { deviceMake: 'Apple', deviceModel: 'RealityDevice17,1', osName: 'visionOS', osVersion: '26.5.23O471' },
  },
  {
    name: 'ANDROID_VR',
    id: '28',
    version: '1.65.10',
    ua: 'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12; en_US; Quest 3 Build/SQ3A.220605.009.A1) gzip',
    extra: { deviceMake: 'Oculus', deviceModel: 'Quest 3', osName: 'Android', osVersion: '12', androidSdkVersion: 32 },
  },
  {
    name: 'ANDROID',
    id: '3',
    version: '21.02.35',
    ua: 'com.google.android.youtube/21.02.35 (Linux; U; Android 14; en_US) gzip',
    extra: { osName: 'Android', osVersion: '14', androidSdkVersion: 34 },
  },
];

function collectFormats(data: any): any[] {
  const streaming = data?.streamingData;
  return [...(streaming?.adaptiveFormats ?? []), ...(streaming?.formats ?? [])];
}

async function askPlayer(videoId: string, token: Session, client: ClientDef): Promise<any | null> {
  try {
    const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': client.ua,
        'X-Goog-Visitor-Id': token.visitorData,
        ...(token.apiKey ? { 'X-Goog-Api-Key': token.apiKey } : {}),
        'X-Youtube-Client-Name': client.id,
        'X-Youtube-Client-Version': client.version,
        Origin: 'https://www.youtube.com',
        Referer: `https://www.youtube.com/watch?v=${videoId}`,
        Cookie: token.cookie,
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: client.name,
            clientVersion: client.version,
            userAgent: client.ua,
            hl: 'en',
            gl: 'IN',
            visitorData: token.visitorData,
            ...client.extra,
          },
        },
        videoId,
        contentCheckOk: true,
        racyCheckOk: true,
      }),
    });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

export type ResolveOptions = {
  /** Start the client list at a different entry, to dodge a blocked host. */
  clientOffset?: number;
  /** Take the Nth best stream instead of the highest bitrate. */
  formatRank?: number;
};

export async function resolveAudio(
  videoId: string,
  platform: string,
  options: ResolveOptions = {},
): Promise<AudioFormat> {
  const offset = ((options.clientOffset ?? 0) % CLIENTS.length + CLIENTS.length) % CLIENTS.length;
  const clients = [...CLIENTS.slice(offset), ...CLIENTS.slice(0, offset)];
  let lastStatus = 'UNKNOWN';

  // Second pass refreshes the visitor identity: it can expire server-side, and
  // a stale one makes every client answer LOGIN_REQUIRED.
  for (const refresh of [false, true]) {
    const session = await bootstrap(refresh);
    if (!session) continue;

    for (const client of clients) {
      const data = await askPlayer(videoId, session, client);
      const status = data?.playabilityStatus?.status;
      if (status !== 'OK') {
        lastStatus = status ?? 'UNKNOWN';
        continue;
      }
      const format = pickFormat(collectFormats(data), platform, options.formatRank ?? 0);
      if (format) return format;
      lastStatus = 'NO_FORMAT';
    }
  }

  throw new YouTubeError(
    lastStatus === 'LOGIN_REQUIRED' || lastStatus === 'UNPLAYABLE'
      ? 'YouTube will not serve this track without a signed-in session.'
      : `YouTube refused this track (${lastStatus}).`,
    lastStatus,
  );
}
