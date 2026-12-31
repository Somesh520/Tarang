/**
 * One request handler, two runtimes.
 *
 * Bun and Node both speak the Web Request/Response pair, so the routes live
 * here and each entry (index.ts for Bun, node.ts for Node/Termux) only bridges
 * its own HTTP types to these.
 */

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { countryChartTracks, countryDisplayName, normalizeCountry, relatedTracks, searchTracks, shelvesForCountry, type Track } from "./youtube.ts";
import {
  isSaavnTrackId,
  resolveSaavnToYoutubeId,
  saavnRelated,
  saavnSearch,
  saavnSongDetails,
  saavnTracksForShelf,
} from "./saavn.ts";
import {
  cachedMeta,
  isTrackCached,
  rememberMeta,
  resolve,
  resolverStatus,
  ResolveError,
} from "./resolver.ts";
import { fetchLyrics, findSongsByLyric } from "./lyrics.ts";
import { audioHeadCacheStats, headAudio, parseQuality, prewarmTrackHead, streamAudio } from "./stream.ts";
import { getAnalyticsSummary, recordAnalyticsPlay, renderSomeDashboardHtml } from "./analytics.ts";
import {
  cancelInstagramJob,
  downloadInstagramJobFile,
  downloadInstagramOption,
  fetchInstagramInfo,
  getInstagramJobStatus,
  getInstagramQueueSnapshot,
  InstagramError,
  prepareInstagramJob,
  proxyInstagramThumbnail,
} from "./instagram.ts";

const HOME_CACHE_TTL_MS = 5 * 60_000;
const PREWARM_LIMIT = 8;

type VibeMood = "sad" | "happy" | "romantic" | "chill" | "energetic" | "party";
type VibeGesture = "headbang" | "bounce" | "sway" | "droop" | "purr" | "jump" | "vibing" | "sleep";
type VibeEyes = "heart" | "sparkle" | "happy" | "cry" | "chill" | "closed" | "wide";
type VibeMouth = "smile" | "sing" | "frown" | "smirk" | "ooh" | "sleep";

type VibeResult = {
  mood: VibeMood;
  label: string;
  reaction: string;
  gesture: VibeGesture;
  eyes: VibeEyes;
  mouth: VibeMouth;
  emojis: string[];
  blush: number;
  earTilt: number;
  headphones: boolean;
  scale: number;
  tempoMs: number;
  color: string;
  source: "groq" | "local";
};
const vibeCache = new Map<string, VibeResult>();
const PREWARM_GAP_MS = 2_500;
type HomePayload = { country: string; countryName: string; shelves: Array<{ key: string; title: string; query: string; tracks: Track[] }> };
const homeCache = new Map<string, { payload: HomePayload; expiresAt: number }>();
const homeInflight = new Map<string, Promise<HomePayload>>();
let prewarmActive = false;

function detectCountry(req: Request, url: URL): string {
  const forced = url.searchParams.get("country")?.trim().toUpperCase();
  if (forced && /^[A-Z]{2}$/.test(forced) && forced !== "XX" && forced !== "T1" && forced !== "ZZ") return forced;

  const cf = req.headers.get("cf-ipcountry")?.trim().toUpperCase();
  if (cf && /^[A-Z]{2}$/.test(cf) && cf !== "XX" && cf !== "T1" && cf !== "ZZ") return cf;

  const acceptLang = req.headers.get("accept-language") || "";
  const langMatch = acceptLang.match(/\b[a-z]{2,3}-([A-Z]{2})\b/);
  if (langMatch?.[1]) return normalizeCountry(langMatch[1]);

  return "IN";
}

function schedulePrewarm(trackIds: string[]): void {
  if (process.env.YT_PREWARM === "0" || prewarmActive || trackIds.length === 0) return;
  const targets = Array.from(new Set(trackIds)).slice(0, PREWARM_LIMIT);
  prewarmActive = true;
  void (async () => {
    try {
      for (let i = 0; i < targets.length; i += 1) {
        if (i > 0) await new Promise((r) => setTimeout(r, PREWARM_GAP_MS));
        const ok = await prewarmTrackHead(targets[i], "hifi").catch(() => false);
        if (!ok) break;
      }
    } finally {
      prewarmActive = false;
    }
  })();
}
import {
  createJamRoom,
  getJamRoomState,
  joinJamRoom,
  leaveJamRoom,
  normalizeJamCode,
  subscribeJamEvents,
  updateJamRoom,
} from "./jam.ts";
import {
  activeVisitorCount,
  getLoungeSnapshot,
  leavePresence,
  postLoungeMessage,
  subscribeLoungeEvents,
  updatePresence,
} from "./lounge.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PUBLIC_DIR = join(ROOT, "public");
const DATA_DIR = join(ROOT, "data");
const FEEDBACK_FILE = join(DATA_DIR, "feedback.jsonl");
const SUPPORT_FILE = join(DATA_DIR, "support.jsonl");
const TAKEDOWNS_FILE = join(DATA_DIR, "takedowns.jsonl");
const BLOCKED_TRACKS_FILE = join(DATA_DIR, "blocked-tracks.json");
const SCREENSHOTS_DIR = join(DATA_DIR, "screenshots");

let blockedCache: { expiresAt: number; ids: Set<string> } = { expiresAt: 0, ids: new Set() };
function isTrackBlocked(id: string): boolean {
  const now = Date.now();
  if (now > blockedCache.expiresAt) {
    const next = new Set<string>();
    try {
      if (existsSync(BLOCKED_TRACKS_FILE)) {
        const arr = JSON.parse(readFileSync(BLOCKED_TRACKS_FILE, "utf8"));
        if (Array.isArray(arr)) {
          for (const item of arr) {
            if (typeof item === "string" && item.trim()) next.add(item.trim());
          }
        }
      }
    } catch {}
    blockedCache = { expiresAt: now + 30_000, ids: next };
  }
  return blockedCache.ids.has(id);
}
const MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024;
const LAUNCH_FILE = join(ROOT, "launch", "index.html");
const feedbackLimits = new Map<string, number>();
const recentPlayLogs = new Map<string, number>();
const rateBuckets = new Map<string, number[]>();
const recentResolveCounts = new Map<string, number>();

function checkResolveRateLimit(ip: string, videoId: string): Response | null {
  const now = Date.now();
  const dedupeKey = `${ip}:${videoId}`;
  if (now - (recentResolveCounts.get(dedupeKey) || 0) < 45_000) return null;

  const burst = checkRateLimit("res-min", ip, 30, 60_000);
  if (burst) return burst;
  const hourly = checkRateLimit("res-hr", ip, 300, 3_600_000);
  if (hourly) return hourly;

  recentResolveCounts.set(dedupeKey, now);
  if (recentResolveCounts.size > 1500) {
    for (const [k, ts] of recentResolveCounts) {
      if (now - ts > 60_000) recentResolveCounts.delete(k);
    }
  }
  return null;
}

function clientIp(req: Request): string {
  return (
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local"
  );
}

function checkRateLimit(scope: string, key: string, limit: number, windowMs: number): Response | null {
  const now = Date.now();
  const fullKey = `${scope}:${key}`;
  const stamps = (rateBuckets.get(fullKey) || []).filter((ts) => now - ts < windowMs);
  if (stamps.length >= limit) {
    const oldest = stamps[0] || now;
    const retrySec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    rateBuckets.set(fullKey, stamps);
    return new Response(
      JSON.stringify({
        error: "RATE_LIMITED",
        message: `Too many requests. Please wait ${retrySec}s and try again.`,
      }),
      {
        status: 429,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Retry-After": String(retrySec),
        },
      },
    );
  }
  stamps.push(now);
  rateBuckets.set(fullKey, stamps);
  if (rateBuckets.size > 2000) {
    for (const [k, list] of rateBuckets) {
      if (!list.length || now - list[list.length - 1] > 3_600_000) rateBuckets.delete(k);
    }
  }
  return null;
}

function logSongPlay(req: Request, id: string) {
  const range = (req.headers.get("range") || "").trim();
  // Only log initial playback request (bytes=0-... or un-ranged), never subsequent mid-track chunks
  if (range && !/^bytes=0-/i.test(range)) return;

  const rawIp = clientIp(req);
  const country = (req.headers.get("cf-ipcountry") || "").trim().toUpperCase() || (rawIp === "local" ? "LOCAL" : "XX");
  const daySalt = new Date().toISOString().slice(0, 10);
  const anonTag = createHash("sha256").update(`${daySalt}:${rawIp}`).digest("hex").slice(0, 4);

  const now = Date.now();
  const dedupeKey = `${anonTag}:${id}`;
  if (now - (recentPlayLogs.get(dedupeKey) || 0) < 25_000) return;
  recentPlayLogs.set(dedupeKey, now);
  if (recentPlayLogs.size > 1000) {
    for (const [k, ts] of recentPlayLogs) {
      if (now - ts > 60_000) recentPlayLogs.delete(k);
    }
  }

  const meta = cachedMeta(id);
  const label = meta ? `${meta.title}${meta.artist ? ` · ${meta.artist}` : ""}` : id;
  console.log(`[play] ${label} · ${country} · #${anonTag}`);
  recordAnalyticsPlay({
    id,
    title: meta?.title || id,
    artist: meta?.artist || "",
    thumbnail: meta?.thumbnail || "",
    country,
    anonTag,
    userAgent: req.headers.get("user-agent") || "",
  });
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function fail(code: string, message: string, status = 400): Response {
  return json({ error: code, message }, status);
}

async function fileResponse(path: string, cacheSeconds = 0): Promise<Response> {
  const body = await readFile(path);
  return new Response(body, {
    headers: {
      "Content-Type": MIME[extname(path)] || "application/octet-stream",
      "Content-Length": String(body.byteLength),
      "Cache-Control": cacheSeconds > 0 ? `public, max-age=${cacheSeconds}` : "no-cache",
    },
  });
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const PRESENCE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidTrackId(id: string): boolean {
  return VIDEO_ID.test(id) || isSaavnTrackId(id);
}

async function resolveAudioId(id: string): Promise<string> {
  if (isSaavnTrackId(id)) {
    return resolveSaavnToYoutubeId(id, cachedMeta(id));
  }
  if (VIDEO_ID.test(id)) return id;
  throw new ResolveError("BAD_ID", "Invalid track id.");
}

export async function handleRequest(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname;

  try {
    if (path === "/api/health") {
      const status = resolverStatus();
      return json({
        ok: status.available !== false,
        resolver: status,
        ramCache: audioHeadCacheStats(),
        pid: process.pid,
        uptime: Math.round(process.uptime()),
      });
    }

    if (path === "/api/presence") {
      const country = detectCountry(req, url);
      const countryName = countryDisplayName(country);
      if (req.method === "GET") return json({ activeVisitors: activeVisitorCount(), country, countryName });
      if (req.method !== "POST") return fail("METHOD_NOT_ALLOWED", "Use GET or POST.", 405);

      let payload: unknown;
      try {
        payload = await req.json();
      } catch {
        return fail("BAD_PRESENCE", "A valid JSON visitor id is required.");
      }
      if (
        !payload ||
        typeof payload !== "object" ||
        !("id" in payload) ||
        typeof payload.id !== "string" ||
        !PRESENCE_ID.test(payload.id)
      ) {
        return fail("BAD_PRESENCE", "A valid JSON visitor id is required.");
      }

      const body = payload as { id: string; name?: unknown; track?: unknown; jamCode?: unknown };
      const activeVisitors = updatePresence({
        id: body.id,
        name: body.name,
        track: body.track,
        jamCode: body.jamCode,
      });
      return json({ activeVisitors, country, countryName });
    }

    if (path === "/api/presence/leave") {
      if (req.method !== "POST") return fail("METHOD_NOT_ALLOWED", "Use POST.", 405);
      let payload: unknown;
      try {
        payload = await req.json();
      } catch {
        return json({ ok: false });
      }
      if (
        payload &&
        typeof payload === "object" &&
        "id" in payload &&
        typeof payload.id === "string" &&
        PRESENCE_ID.test(payload.id)
      ) {
        return json({ ok: true, activeVisitors: leavePresence(payload.id) });
      }
      return json({ ok: false });
    }

    if (path === "/some" || path === "/some/") {
      return new Response(renderSomeDashboardHtml(), {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    if (path === "/api/some") {
      if (req.method !== "GET") return fail("METHOD_NOT_ALLOWED", "Use GET.", 405);
      const snap = getLoungeSnapshot();
      const now = Date.now();
      const liveListeners = (snap.listeners || []).map((u) => ({
        name: u.name || "Listener",
        song: u.track?.title,
        artist: u.track?.artist,
        jamCode: u.jamCode ?? undefined,
        idleSec: Math.max(0, Math.floor((now - (u.lastSeen || now)) / 1000)),
      }));
      return json(getAnalyticsSummary(snap.activeVisitors, liveListeners));
    }

    if (path === "/api/instagram/info") {
      if (req.method !== "POST" && req.method !== "GET") {
        return fail("METHOD_NOT_ALLOWED", "Use POST or GET.", 405);
      }
      const ip = clientIp(req);
      const limited = checkRateLimit("ig-info", ip, 12, 60_000);
      if (limited) return limited;

      let targetUrl = "";
      if (req.method === "GET") {
        targetUrl = url.searchParams.get("url") || "";
      } else {
        let body: { url?: string } = {};
        try {
          body = await req.json();
        } catch {
          return fail("BAD_JSON", "Invalid JSON payload.");
        }
        targetUrl = typeof body.url === "string" ? body.url : "";
      }
      return json(await fetchInstagramInfo(targetUrl));
    }

    if (path === "/api/instagram/download") {
      if (req.method !== "GET") return fail("METHOD_NOT_ALLOWED", "Use GET.", 405);
      const ip = clientIp(req);
      const limited = checkRateLimit("ig-dl", ip, 20, 60_000);
      if (limited) return limited;

      const token = (url.searchParams.get("token") || "").trim();
      const formatId = (url.searchParams.get("format") || "").trim();
      if (!token || !formatId || token.length > 64 || formatId.length > 40) {
        return fail("BAD_PARAMS", "Missing or invalid download parameters.");
      }
      return await downloadInstagramOption(token, formatId);
    }

    if (path === "/api/instagram/prepare") {
      if (req.method !== "POST") return fail("METHOD_NOT_ALLOWED", "Use POST.", 405);
      const ip = clientIp(req);
      const limited = checkRateLimit("ig-prep", ip, 15, 60_000);
      if (limited) return limited;

      let body: { token?: string; format?: string } = {};
      try {
        body = await req.json();
      } catch {
        return fail("BAD_JSON", "Invalid JSON payload.");
      }
      const token = typeof body.token === "string" ? body.token.trim() : "";
      const formatId = typeof body.format === "string" ? body.format.trim() : "";
      if (!token || !formatId || token.length > 64 || formatId.length > 40) {
        return fail("BAD_PARAMS", "Missing or invalid download parameters.");
      }
      return json(prepareInstagramJob(token, formatId));
    }

    if (path === "/api/instagram/job") {
      if (req.method !== "GET") return fail("METHOD_NOT_ALLOWED", "Use GET.", 405);
      const jobId = (url.searchParams.get("id") || "").trim();
      if (!jobId || jobId.length > 48) return fail("BAD_PARAMS", "Invalid job id.");
      return json(getInstagramJobStatus(jobId));
    }

    if (path === "/api/instagram/file") {
      if (req.method !== "GET") return fail("METHOD_NOT_ALLOWED", "Use GET.", 405);
      const jobId = (url.searchParams.get("job") || "").trim();
      if (!jobId || jobId.length > 48) return fail("BAD_PARAMS", "Invalid job id.");
      return downloadInstagramJobFile(jobId);
    }

    if (path === "/api/instagram/queue") {
      if (req.method !== "GET") return fail("METHOD_NOT_ALLOWED", "Use GET.", 405);
      return json(getInstagramQueueSnapshot());
    }

    if (path === "/api/instagram/cancel") {
      if (req.method !== "POST") return fail("METHOD_NOT_ALLOWED", "Use POST.", 405);
      let body: { jobId?: string } = {};
      try {
        body = await req.json();
      } catch {
        return fail("BAD_JSON", "Invalid JSON payload.");
      }
      const jobId = typeof body.jobId === "string" ? body.jobId.trim() : "";
      if (!jobId || jobId.length > 48) return fail("BAD_PARAMS", "Invalid job id.");
      return json(cancelInstagramJob(jobId));
    }

    if (path === "/api/instagram/thumb") {
      if (req.method !== "GET") return fail("METHOD_NOT_ALLOWED", "Use GET.", 405);
      const token = (url.searchParams.get("token") || "").trim();
      if (!token || token.length > 64) return new Response("Not found", { status: 404 });
      return await proxyInstagramThumbnail(token);
    }

    if (path === "/api/lounge") {
      if (req.method !== "GET") return fail("METHOD_NOT_ALLOWED", "Use GET.", 405);
      return json(getLoungeSnapshot());
    }

    if (path === "/api/lounge/events") {
      if (req.method !== "GET") return fail("METHOD_NOT_ALLOWED", "Use GET.", 405);
      const clientId = url.searchParams.get("clientId")?.trim() || "";
      return subscribeLoungeEvents(clientId);
    }

    if (path === "/api/lounge/chat") {
      if (req.method !== "POST") return fail("METHOD_NOT_ALLOWED", "Use POST.", 405);
      const limited = checkRateLimit("lounge-chat", clientIp(req), 8, 12_000);
      if (limited) return limited;

      let payload: unknown;
      try {
        payload = await req.json();
      } catch {
        return fail("BAD_CHAT", "Invalid JSON body.");
      }
      if (
        !payload ||
        typeof payload !== "object" ||
        !("id" in payload) ||
        typeof payload.id !== "string" ||
        !PRESENCE_ID.test(payload.id)
      ) {
        return fail("BAD_CHAT", "A valid visitor id is required.");
      }
      const body = payload as { id: string; name?: unknown; text?: unknown; track?: unknown; jamCode?: unknown };
      const res = postLoungeMessage({
        senderId: body.id,
        senderName: body.name,
        text: body.text,
        track: body.track,
        jamCode: body.jamCode,
      });
      if (!res.ok) return fail("BAD_CHAT", res.error);
      return json({ ok: true, message: res.message });
    }

    if (path === "/api/home") {
      const limited = checkRateLimit("home", clientIp(req), 24, 60_000);
      if (limited) return limited;
      const country = detectCountry(req, url);
      const countryName = countryDisplayName(country);
      const allShelves = shelvesForCountry(country);

      const offset = Number(url.searchParams.get("offset") || 0);
      const requestedLimit = Number(url.searchParams.get("limit") || allShelves.length);
      if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(requestedLimit) || requestedLimit < 1) {
        return fail("BAD_PAGINATION", "Invalid home shelf range.");
      }
      const limit = Math.min(requestedLimit, allShelves.length);
      const cacheKey = `${country}:${offset}:${limit}`;
      const cachedHome = homeCache.get(cacheKey);
      if (cachedHome && Date.now() < cachedHome.expiresAt) {
        return json(cachedHome.payload);
      }

      let pending = homeInflight.get(cacheKey);
      if (!pending) {
        const shelvesToLoad = allShelves.slice(offset, offset + limit);
        pending = (async () => {
          const shelves = await Promise.all(
            shelvesToLoad.map(async (shelf) => {
              try {
                let tracks: Track[] = [];
                if (shelf.key === "trending" && country !== "IN") {
                  tracks = await countryChartTracks(country, 14);
                }
                if (!tracks.length && country === "IN") {
                  tracks = await saavnTracksForShelf(shelf.key, shelf.query, 14).catch(() => []);
                }
                if (tracks.length < 5) {
                  const ytTracks = await searchTracks(shelf.query, 14, country).catch(() => []);
                  if (ytTracks.length) {
                    const seen = new Set(tracks.map((t) => t.id));
                    tracks = [...tracks, ...ytTracks.filter((t) => !seen.has(t.id))].slice(0, 14);
                  }
                }
                if (!tracks.length && country !== "IN") {
                  tracks = await saavnSearch(shelf.query, 14).catch(() => []);
                }
                tracks.forEach((track) => rememberMeta(track));
                return { ...shelf, tracks };
              } catch {
                return { ...shelf, tracks: [] as Track[] };
              }
            }),
          );
          const payload: HomePayload = {
            country,
            countryName,
            shelves: shelves.filter((s) => s.tracks.length > 0),
          };
          if (payload.shelves.length > 0) {
            homeCache.set(cacheKey, { payload, expiresAt: Date.now() + HOME_CACHE_TTL_MS });
            // Politely warm top featured tracks from each shelf into the RAM head cache.
            const featuredIds = payload.shelves.flatMap((s) => s.tracks.slice(0, 2).map((t) => t.id));
            schedulePrewarm(featuredIds);
          }
          return payload;
        })().finally(() => {
          homeInflight.delete(cacheKey);
        });
        homeInflight.set(cacheKey, pending);
      }

      return json(await pending);
    }

    if (path === "/api/related") {
      const limited = checkRateLimit("related", clientIp(req), 35, 60_000);
      if (limited) return limited;
      const id = url.searchParams.get("id") || "";
      if (!isValidTrackId(id)) return fail("BAD_ID", "Invalid track id.");
      const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 20, 1), 30);
      let seed = cachedMeta(id) ?? null;
      if (!seed && isSaavnTrackId(id)) {
        seed = (await saavnSongDetails(id).catch(() => null))?.track ?? null;
        if (seed) rememberMeta(seed);
      }

      let tracks: Track[] = [];
      if (isSaavnTrackId(id)) {
        // Use JioSaavn exclusively for Saavn tracks (no slow YouTube fallback)
        tracks = await saavnRelated(id, limit).catch(() => []);
      } else {
        tracks = await relatedTracks(id, limit, seed ? `${seed.title} ${seed.artist}` : undefined).catch(() => []);
        if (tracks.length < 6 && seed?.title) {
          const svFallback = await saavnSearch(`${seed.title} ${seed.artist || ""}`.trim(), limit).catch(() => []);
          const seen = new Set(tracks.map((t) => t.id));
          tracks = [...tracks, ...svFallback.filter((t) => !seen.has(t.id))].slice(0, limit);
        }
      }
      tracks = tracks.filter((t, idx, arr) => {
        if (!t?.id || (seed && t.id === seed.id)) return false;
        const norm = t.title.toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, "").replace(/[^a-z0-9\s]/g, "").trim();
        const seedNorm = seed?.title.toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, "").replace(/[^a-z0-9\s]/g, "").trim() || "";
        if (seedNorm && norm === seedNorm) return false;
        return arr.findIndex((x) => x.title.toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, "").replace(/[^a-z0-9\s]/g, "").trim() === norm) === idx;
      });
      tracks.forEach((track) => rememberMeta(track));
      return json({ id, count: tracks.length, tracks });
    }

    if (path === "/api/search") {
      const limited = checkRateLimit("search", clientIp(req), 25, 60_000);
      if (limited) return limited;
      const q = (url.searchParams.get("q") || "").trim();
      if (q.length < 2) return fail("BAD_QUERY", "Search needs at least 2 characters.");
      const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 24, 1), 40);
      const country = detectCountry(req, url);

      const withTimeout = <T,>(promise: Promise<T>, ms: number, fallback: T): Promise<T> =>
        Promise.race([
          promise,
          new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
        ]);

      let tracks = await saavnSearch(q, limit).catch(() => []);
      const qWords = q.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
      const tryLyricSearch = tracks.length === 0 && qWords.length >= 3;

      if (tracks.length === 0) {
        const [ytTracks, lyricHits] = await Promise.all([
          withTimeout(searchTracks(q, limit, country).catch(() => []), 3000, []),
          tryLyricSearch
            ? withTimeout(findSongsByLyric(q, 3).catch(() => []), 2500, [])
            : Promise.resolve([]),
        ]);
        const hasStrongTitleHit = false;

        const lyricResolved: Track[] = [];
        if (lyricHits.length > 0) {
          const resolvedGroups = await Promise.all(
            lyricHits.map(async (hit) => {
              const pair = `${hit.title} ${hit.artist}`.trim();
              const sv = await saavnSearch(pair, 2).catch(() => []);
              if (sv.length > 0) return sv[0];
              const yt = await searchTracks(pair, 1, country).catch(() => []);
              return yt[0] || null;
            }),
          );
          for (const t of resolvedGroups) {
            if (t) lyricResolved.push(t);
          }
        }

        const seen = new Set<string>();
        const merged: Track[] = [];
        const addUnique = (list: Track[]) => {
          for (const t of list) {
            if (!t?.id || seen.has(t.id)) continue;
            seen.add(t.id);
            merged.push(t);
          }
        };

        // When query looks like a lyric line without a direct title hit, surface lyric matches first
        if (!hasStrongTitleHit && lyricResolved.length > 0) {
          addUnique(lyricResolved);
          addUnique(tracks);
          addUnique(ytTracks);
        } else {
          addUnique(tracks);
          addUnique(lyricResolved);
          addUnique(ytTracks);
        }

        if (merged.length < 4 && qWords.length >= 3) {
          const ytLyric = await searchTracks(`${q} song lyrics`, 6, country).catch(() => []);
          addUnique(ytLyric);
        }

        tracks = merged.slice(0, limit);
      }
      tracks.forEach((track) => rememberMeta(track));
      return json({ query: q, count: tracks.length, tracks });
    }

    if (path === "/api/track") {
      const id = url.searchParams.get("id") || "";
      if (!isValidTrackId(id)) return fail("BAD_ID", "Invalid track id.");
      if (isTrackBlocked(id)) return fail("TRACK_RESTRICTED", "This track reference has been restricted following a rights/grievance notice.", 451);
      const quality = parseQuality(url.searchParams.get("quality"));

      let known = cachedMeta(id) ?? null;
      if (!known && isSaavnTrackId(id)) {
        known = (await saavnSongDetails(id).catch(() => null))?.track ?? null;
        if (known) rememberMeta(known);
      }

      if (!isTrackCached(id, quality)) {
        const limited = checkResolveRateLimit(clientIp(req), id);
        if (limited) return limited;
      }

      if (known) {
        // Resolve in parallel with the player starting; cached URLs return instantly.
        const resolved = await resolve(id, quality).catch(() => null);
        if (resolved) void prewarmTrackHead(id, quality);
        return json({
          track: known,
          cached: true,
          quality: resolved
            ? {
                itag: resolved.itag,
                bitrateKbps: resolved.bitrateKbps,
                ext: resolved.ext,
                source: resolved.source,
              }
            : null,
        });
      }

      const resolved = await resolve(id, quality);
      void prewarmTrackHead(id, quality);
      return json({
        track: known ?? resolved.track,
        quality: {
          itag: resolved.itag,
          bitrateKbps: resolved.bitrateKbps,
          ext: resolved.ext,
          source: resolved.source,
        },
      });
    }

    if (path === "/api/vibe") {
      const limited = checkRateLimit("vibe", clientIp(req), 40, 60_000);
      if (limited) return limited;
      const title = (url.searchParams.get("title") || "").trim().slice(0, 200);
      const artist = (url.searchParams.get("artist") || "").trim().slice(0, 160);
      if (!title) return fail("BAD_TITLE", "Song title is required.");

      const cacheKey = `${title.toLowerCase()}::${artist.toLowerCase()}`;
      const existing = vibeCache.get(cacheKey);
      if (existing) return json(existing);

      const pickLine = (seed: string, lines: string[]): string => {
        let h = 0;
        for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
        return lines[Math.abs(h) % lines.length];
      };

      const fallbackVibe = (t: string, a: string): VibeResult => {
        const hay = `${t} ${a}`.toLowerCase();
        if (/\b(sad|dard|bewafa|rona|tanhai|alvida|broken|heartbreak|cry|tears|judai|yaad|alone|pain|gham|afsos)\b/.test(hay)) {
          return {
            mood: "sad",
            label: "Late Night Feels",
            reaction: pickLine(hay, [
              "chup-chaap suno, aaj dil thoda bhaari hai",
              "earphones on, purani yaadein phir se alive",
              "koi nahi hai aas-paas, bas ye gaana aur shaanti",
            ]),
            gesture: "droop",
            eyes: "cry",
            mouth: "frown",
            emojis: ["💧", "💔", "🌧️"],
            blush: 0.14,
            earTilt: -20,
            headphones: true,
            scale: 0.96,
            tempoMs: 2600,
            color: "#60a5fa",
            source: "local",
          };
        }
        if (/\b(love|ishq|pyar|dil|romantic|tere|mera|sanam|mohabbat|jaan|rabba|humsafar|saiyaara)\b/.test(hay)) {
          return {
            mood: "romantic",
            label: "Soft Love",
            reaction: pickLine(hay, [
              "dil seedha slow-motion me chala gaya hai",
              "kisi khaas ki yaad aa rahi na abhi?",
              "ye chorus sunke smile ruk hi nahi rahi",
            ]),
            gesture: "sway",
            eyes: "heart",
            mouth: "smile",
            emojis: ["💗", "✨", "💞"],
            blush: 0.62,
            earTilt: 4,
            headphones: true,
            scale: 1.01,
            tempoMs: 1800,
            color: "#fb7185",
            source: "local",
          };
        }
        if (/\b(party|dj|dance|club|bass|banger|hype|remix|drop|patiala|bhangra|lit|fire|nachna)\b/.test(hay)) {
          return {
            mood: "party",
            label: "Full Banger",
            reaction: pickLine(hay, [
              "volume full karo, aaj padosi bhi naachenge",
              "bass drop pe seedha energy 100%",
              "repeat pe daal do, yeh banger rukna nahi chahiye",
            ]),
            gesture: "headbang",
            eyes: "sparkle",
            mouth: "sing",
            emojis: ["🔥", "⚡", "🎵"],
            blush: 0.42,
            earTilt: 10,
            headphones: true,
            scale: 1.05,
            tempoMs: 460,
            color: "#d9ff4b",
            source: "local",
          };
        }
        if (/\b(lofi|lo-fi|chill|rain|sleep|night|slowed|reverb|acoustic|unplugged|calm)\b/.test(hay)) {
          return {
            mood: "chill",
            label: "Midnight Chill",
            reaction: pickLine(hay, [
              "dim lights, earphones on, duniya mute",
              "bas yeh gaana aur thandi hawa — sorted",
              "stress off, slow vibe mode activated",
            ]),
            gesture: "purr",
            eyes: "chill",
            mouth: "smile",
            emojis: ["🌙", "☁️", "♪"],
            blush: 0.3,
            earTilt: -4,
            headphones: true,
            scale: 0.99,
            tempoMs: 2400,
            color: "#a78bfa",
            source: "local",
          };
        }
        if (/\b(bhajan|aarti|mantra|devotional|shiva|krishna|ram|hanuman|allah|waheguru)\b/.test(hay)) {
          return {
            mood: "chill",
            label: "Pure Peace",
            reaction: pickLine(hay, [
              "mann bilkul shaant, positive energy full",
              "aankhein band karo, bas sukoon mehsoos karo",
            ]),
            gesture: "purr",
            eyes: "closed",
            mouth: "smile",
            emojis: ["🙏", "✨", "🪔"],
            blush: 0.28,
            earTilt: -6,
            headphones: false,
            scale: 0.99,
            tempoMs: 2400,
            color: "#fbbf24",
            source: "local",
          };
        }
        return {
          mood: "happy",
          label: "Good Vibes",
          reaction: pickLine(hay, [
            "mood ekdum sorted, bas loop pe bajne do",
            "yeh track sunke din ban gaya yaar",
            "light smile, full vibe — perfect pick",
          ]),
          gesture: "vibing",
          eyes: "happy",
          mouth: "smile",
          emojis: ["♪", "✨", "♫"],
          blush: 0.38,
          earTilt: 6,
          headphones: true,
          scale: 1,
          tempoMs: 780,
          color: "#d9ff4b",
          source: "local",
        };
      };

      const apiKey = (process.env.GROQ_API_KEY || "").trim();
      if (!apiKey) {
        const res = fallbackVibe(title, artist);
        vibeCache.set(cacheKey, res);
        return json(res);
      }

      try {
        const searchSongHistory = async (query: string): Promise<string> => {
          const cleanQ = query.trim().slice(0, 140) || `${title} ${artist}`.trim();
          const [wikiInfo, lyricInfo] = await Promise.all([
            (async () => {
              try {
                const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(`${cleanQ} song`)}&format=json&srlimit=1`;
                const sRes = await fetch(searchUrl, {
                  headers: { "User-Agent": "TarangMusic/1.0" },
                  signal: AbortSignal.timeout(2500),
                });
                if (!sRes.ok) return "";
                const sData = (await sRes.json()) as { query?: { search?: Array<{ title?: string; snippet?: string }> } };
                const hit = sData.query?.search?.[0];
                if (!hit?.title) return "";
                const extUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&exchars=500&titles=${encodeURIComponent(hit.title)}&format=json`;
                const eRes = await fetch(extUrl, {
                  headers: { "User-Agent": "TarangMusic/1.0" },
                  signal: AbortSignal.timeout(2500),
                });
                if (!eRes.ok) {
                  return `${hit.title}: ${(hit.snippet || "").replace(/<[^>]+>/g, "")}`;
                }
                const eData = (await eRes.json()) as { query?: { pages?: Record<string, { extract?: string }> } };
                const page = Object.values(eData.query?.pages || {})[0];
                return page?.extract ? `${hit.title}: ${page.extract.slice(0, 500)}` : "";
              } catch {
                return "";
              }
            })(),
            (async () => {
              try {
                const lRes = await fetch(
                  `https://lrclib.net/api/search?q=${encodeURIComponent(`${title} ${artist}`.trim())}`,
                  { headers: { "User-Agent": "TarangMusic/1.0" }, signal: AbortSignal.timeout(2500) },
                );
                if (!lRes.ok) return "";
                const items = (await lRes.json()) as Array<{ trackName?: string; artistName?: string; albumName?: string; plainLyrics?: string }>;
                const first = items?.[0];
                if (!first) return "";
                const snippet = (first.plainLyrics || "").replace(/\s+/g, " ").trim().slice(0, 280);
                return `Album: ${first.albumName || "unknown"} | Lyrics theme: ${snippet}`;
              } catch {
                return "";
              }
            })(),
          ]);
          const combined = [wikiInfo && `Wikipedia: ${wikiInfo}`, lyricInfo && `LRCLIB: ${lyricInfo}`]
            .filter(Boolean)
            .join("\n");
          return combined || "No external song history found; conclude using the song title and artist.";
        };

        const groqUrl = "https://api.groq.com/openai/v1/chat/completions";
        const groqModel = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
        const systemPrompt =
          'You direct a cute animated SVG orange cat companion reacting to a song on Tarang (Indian + global music player). You have the tool `search_song_history` — call it to look up the song\'s real history, movie/album, release context, and lyrics theme before concluding.\nAfter getting facts, respond ONLY with compact JSON:\n{"mood":"sad|happy|romantic|chill|energetic|party","label":"1-2 crisp words","reaction":"short phrase","gesture":"headbang|bounce|sway|droop|purr|jump|vibing|sleep","eyes":"heart|sparkle|happy|cry|chill|closed|wide","mouth":"smile|sing|frown|smirk|ooh|sleep","emojis":["e1","e2"],"blush":0.0-0.8,"earTilt":-22 to 14,"headphones":true|false,"scale":0.94-1.06,"tempoMs":380-2800,"color":"#bright-hex"}\nAlways pick a BRIGHT color visible on dark #0c0f15 (e.g. #60a5fa, #fb7185, #d9ff4b, #a78bfa, #fbbf24, #34d399). Never dark gray.';

        const tools = [
          {
            type: "function",
            function: {
              name: "search_song_history",
              description: "Look up a song's background history, movie/album, release info, and lyrics theme via Wikipedia and LRCLIB.",
              parameters: {
                type: "object",
                properties: {
                  query: { type: "string", description: "Song title and artist name" },
                },
                required: ["query"],
              },
            },
          },
        ];

        type GroqMsg = {
          role: "system" | "user" | "assistant" | "tool";
          content: string | null;
          tool_call_id?: string;
          tool_calls?: Array<{ id: string; type: string; function: { name: string; arguments: string } }>;
        };

        const messages: GroqMsg[] = [
          { role: "system", content: systemPrompt },
          { role: "user", content: `Research and conclude the vibe for: "${title}" by "${artist || "Unknown"}"` },
        ];

        // Step 1: Ask Groq (with tool access)
        const firstRes = await fetch(groqUrl, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: groqModel,
            temperature: 0.35,
            max_tokens: 560,
            reasoning_effort: "low",
            tools,
            tool_choice: "auto",
            messages,
          }),
          signal: AbortSignal.timeout(7000),
        });

        let finalContent = "";
        let researched = false;

        if (firstRes.ok) {
          const firstData = (await firstRes.json()) as { choices?: Array<{ message?: GroqMsg }> };
          const msg = firstData.choices?.[0]?.message;
          const toolCall = msg?.tool_calls?.[0];

          if (toolCall && toolCall.function?.name === "search_song_history") {
            let toolQuery = `${title} ${artist}`.trim();
            try {
              const args = JSON.parse(toolCall.function.arguments || "{}") as { query?: string };
              if (args.query) toolQuery = args.query;
            } catch {}

            const history = await searchSongHistory(toolQuery);
            researched = true;
            console.log(`[vibe] search_song_history("${toolQuery}") -> ${history.length} chars`);

            messages.push({
              role: "assistant",
              content: msg.content ?? null,
              tool_calls: [toolCall],
            });
            messages.push({
              role: "tool",
              tool_call_id: toolCall.id,
              content: history,
            });

            // Step 2: Groq concludes JSON using real song history + lyrics
            const secondRes = await fetch(groqUrl, {
              method: "POST",
              headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
              body: JSON.stringify({
                model: groqModel,
                temperature: 0.35,
                max_tokens: 560,
                reasoning_effort: "low",
                response_format: { type: "json_object" },
                messages,
              }),
              signal: AbortSignal.timeout(7000),
            });
            if (secondRes.ok) {
              const secondData = (await secondRes.json()) as { choices?: Array<{ message?: { content?: string } }> };
              finalContent = secondData.choices?.[0]?.message?.content || "";
            }
          } else {
            finalContent = msg?.content || "";
          }
        }

        if (finalContent) {
          const jsonMatch = finalContent.match(/\{[\s\S]*\}/);
          const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : finalContent) as Partial<VibeResult>;
          const fb = fallbackVibe(title, artist);
          const moods = new Set<VibeMood>(["sad", "happy", "romantic", "chill", "energetic", "party"]);
          const gestures = new Set<VibeGesture>(["headbang", "bounce", "sway", "droop", "purr", "jump", "vibing", "sleep"]);
          const eyesSet = new Set<VibeEyes>(["heart", "sparkle", "happy", "cry", "chill", "closed", "wide"]);
          const mouths = new Set<VibeMouth>(["smile", "sing", "frown", "smirk", "ooh", "sleep"]);

          const mood = typeof parsed.mood === "string" && moods.has(parsed.mood.toLowerCase() as VibeMood)
            ? (parsed.mood.toLowerCase() as VibeMood)
            : fb.mood;
          const gesture = typeof parsed.gesture === "string" && gestures.has(parsed.gesture.toLowerCase() as VibeGesture)
            ? (parsed.gesture.toLowerCase() as VibeGesture)
            : fb.gesture;
          const eyes = typeof parsed.eyes === "string" && eyesSet.has(parsed.eyes.toLowerCase() as VibeEyes)
            ? (parsed.eyes.toLowerCase() as VibeEyes)
            : fb.eyes;
          const mouth = typeof parsed.mouth === "string" && mouths.has(parsed.mouth.toLowerCase() as VibeMouth)
            ? (parsed.mouth.toLowerCase() as VibeMouth)
            : fb.mouth;
          const emojis = Array.isArray(parsed.emojis)
            ? parsed.emojis.filter((e): e is string => typeof e === "string" && e.trim().length > 0).map((e) => e.trim().slice(0, 8)).slice(0, 3)
            : [];
          const numInRange = (val: unknown, min: number, max: number, fallback: number) => {
            const n = Number(val);
            return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
          };
          const isBrightHex = (hex: string) => {
            if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return false;
            const r = parseInt(hex.slice(1, 3), 16);
            const g = parseInt(hex.slice(3, 5), 16);
            const b = parseInt(hex.slice(5, 7), 16);
            return 0.299 * r + 0.587 * g + 0.114 * b >= 110;
          };

          const result: VibeResult = {
            mood,
            label: typeof parsed.label === "string" && parsed.label.trim() ? parsed.label.trim().slice(0, 20) : fb.label,
            reaction: typeof parsed.reaction === "string" && parsed.reaction.trim()
              ? parsed.reaction.trim().slice(0, 96)
              : fb.reaction,
            gesture,
            eyes,
            mouth,
            emojis: emojis.length ? emojis : fb.emojis,
            blush: numInRange(parsed.blush, 0, 0.85, fb.blush),
            earTilt: numInRange(parsed.earTilt, -24, 16, fb.earTilt),
            headphones: typeof parsed.headphones === "boolean" ? parsed.headphones : true,
            scale: numInRange(parsed.scale, 0.88, 1.08, fb.scale),
            tempoMs: Math.round(numInRange(parsed.tempoMs, 380, 3000, fb.tempoMs)),
            color: typeof parsed.color === "string" && isBrightHex(parsed.color)
              ? parsed.color
              : fb.color,
            source: "groq",
          };
          console.log(`[vibe] concluded("${title}") researched=${researched} mood=${result.mood} label="${result.label}" gesture=${result.gesture}`);
          vibeCache.set(cacheKey, result);
          return json(result);
        }
      } catch {
        /* fall through to hardcoded fallback */
      }

      const res = fallbackVibe(title, artist);
      vibeCache.set(cacheKey, res);
      return json(res);
    }

    if (path === "/api/lyrics") {
      const limited = checkRateLimit("lyrics", clientIp(req), 45, 60_000);
      if (limited) return limited;
      const id = url.searchParams.get("id") || "";
      if (!isValidTrackId(id)) return fail("BAD_ID", "Invalid track id.");

      const title = url.searchParams.get("title")?.trim() || "";
      const artist = url.searchParams.get("artist")?.trim() || "";
      const requestedDuration = Number(url.searchParams.get("duration"));
      let track: Track | null =
        title && artist && title.length <= 300 && artist.length <= 200
          ? {
              id,
              title,
              artist,
              duration:
                Number.isFinite(requestedDuration) && requestedDuration > 0
                  ? requestedDuration
                  : 0,
              thumbnail: isSaavnTrackId(id) ? "" : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
            }
          : cachedMeta(id) ?? null;
      if (!track && isSaavnTrackId(id)) {
        track = (await saavnSongDetails(id).catch(() => null))?.track ?? null;
        if (track) rememberMeta(track);
      }
      if (!track) {
        const audioId = await resolveAudioId(id).catch(() => null);
        const resolved = audioId ? await resolve(audioId, "data").catch(() => null) : null;
        track = resolved?.track ?? null;
      }
      if (!track) return json({ found: false, synced: false, lines: [], plain: "", source: "LRCLIB" });
      return json(await fetchLyrics(track));
    }

    if (path === "/api/stream") {
      const id = url.searchParams.get("id") || "";
      if (!isValidTrackId(id)) return fail("BAD_ID", "Invalid track id.");
      if (isTrackBlocked(id)) return fail("TRACK_RESTRICTED", "This track reference has been restricted following a rights/grievance notice.", 451);
      const quality = parseQuality(url.searchParams.get("quality"));

      let meta = cachedMeta(id) ?? null;
      if (!meta && isSaavnTrackId(id)) {
        meta = (await saavnSongDetails(id).catch(() => null))?.track ?? null;
        if (meta) rememberMeta(meta);
      }

      if (req.method === "HEAD") return headAudio(id, quality);

      const ip = clientIp(req);
      const chunkLimited = checkRateLimit("chunks", ip, 300, 60_000);
      if (chunkLimited) return chunkLimited;

      const range = (req.headers.get("range") || "").trim();
      const isInitial = !range || /^bytes=0-/i.test(range);
      if (isInitial && !isTrackCached(id, quality)) {
        const limited = checkResolveRateLimit(ip, id);
        if (limited) return limited;
      }

      const res = await streamAudio(req, id, quality);
      if (url.searchParams.get("prefetch") !== "1") logSongPlay(req, id);
      return res;
    }

    if (path === "/api/jam/create") {
      if (req.method !== "POST") return fail("METHOD_NOT_ALLOWED", "Use POST.", 405);
      let body: any = {};
      try {
        body = await req.json();
      } catch {
        return fail("BAD_JSON", "Invalid JSON payload.");
      }
      const clientId = typeof body.clientId === "string" ? body.clientId.trim() : "";
      if (!clientId) return fail("BAD_CLIENT", "clientId is required.");
      const room = createJamRoom(clientId, body.name, {
        track: body.track ?? null,
        playing: Boolean(body.playing),
        position: Number(body.position) || 0,
      });
      if (room.track) rememberMeta(room.track);
      return json({ room });
    }

    if (path === "/api/jam/join") {
      if (req.method !== "POST") return fail("METHOD_NOT_ALLOWED", "Use POST.", 405);
      let body: any = {};
      try {
        body = await req.json();
      } catch {
        return fail("BAD_JSON", "Invalid JSON payload.");
      }
      const clientId = typeof body.clientId === "string" ? body.clientId.trim() : "";
      const code = normalizeJamCode(body.code);
      if (!clientId || code.length < 4) return fail("BAD_JAM", "Valid code and clientId are required.");
      const room = joinJamRoom(code, clientId, body.name);
      if (!room) return fail("JAM_NOT_FOUND", "No active Jam found with that code.", 404);
      if (room.track) rememberMeta(room.track);
      return json({ room });
    }

    if (path === "/api/jam/update") {
      if (req.method !== "POST") return fail("METHOD_NOT_ALLOWED", "Use POST.", 405);
      let body: any = {};
      try {
        body = await req.json();
      } catch {
        return fail("BAD_JSON", "Invalid JSON payload.");
      }
      const clientId = typeof body.clientId === "string" ? body.clientId.trim() : "";
      const code = normalizeJamCode(body.code);
      if (!clientId || code.length < 4) return fail("BAD_JAM", "Valid code and clientId are required.");
      const room = updateJamRoom(code, clientId, {
        track: body.track !== undefined ? body.track : undefined,
        playing: typeof body.playing === "boolean" ? body.playing : undefined,
        position: typeof body.position === "number" ? body.position : undefined,
        name: typeof body.name === "string" ? body.name : undefined,
        action: typeof body.action === "string" ? body.action : undefined,
      });
      if (!room) return fail("JAM_NOT_FOUND", "Jam session ended or not found.", 404);
      if (room.track) rememberMeta(room.track);
      return json({ room });
    }

    if (path === "/api/jam/leave") {
      if (req.method !== "POST") return fail("METHOD_NOT_ALLOWED", "Use POST.", 405);
      let body: any = {};
      try {
        body = await req.json();
      } catch {
        return fail("BAD_JSON", "Invalid JSON payload.");
      }
      const clientId = typeof body.clientId === "string" ? body.clientId.trim() : "";
      const code = normalizeJamCode(body.code);
      if (code && clientId) leaveJamRoom(code, clientId);
      return json({ ok: true });
    }

    if (path === "/api/jam/state") {
      const code = normalizeJamCode(url.searchParams.get("code") || "");
      const clientId = url.searchParams.get("clientId")?.trim() || undefined;
      if (code.length < 4) return fail("BAD_JAM", "Jam code is required.");
      const room = getJamRoomState(code, clientId);
      if (!room) return fail("JAM_NOT_FOUND", "Jam session ended or not found.", 404);
      return json({ room });
    }

    if (path === "/api/jam/events") {
      const code = normalizeJamCode(url.searchParams.get("code") || "");
      const clientId = url.searchParams.get("clientId")?.trim() || "";
      const name = url.searchParams.get("name")?.trim() || undefined;
      if (code.length < 4) return fail("BAD_JAM", "Jam code is required.");
      return subscribeJamEvents(code, clientId, name);
    }

    if (path === "/api/takedown") {
      if (req.method !== "POST") return fail("METHOD_NOT_ALLOWED", "Use POST.", 405);
      const limited = checkRateLimit("takedown", clientIp(req), 6, 300_000);
      if (limited) return limited;

      let body: Record<string, unknown> = {};
      try {
        body = (await req.json()) as Record<string, unknown>;
      } catch {
        return fail("BAD_JSON", "Invalid JSON payload.");
      }

      const kind = body.kind === "grievance" ? "grievance" : "dmca";
      const rightsHolderName = String(body.rights_holder_name || "").trim().slice(0, 120);
      const companyOrOrg = String(body.company_or_organisation || "").trim().slice(0, 140);
      const contactEmail = String(body.contact_email || "").trim().slice(0, 140);
      const workDescription = String(body.copyrighted_work_description || "").trim().slice(0, 600);
      const trackUrl = String(body.tarang_track_url || "").trim().slice(0, 300);
      const trackId = String(body.track_id || "").trim().slice(0, 64);
      const explanation = String(body.infringement_explanation || "").trim().slice(0, 1200);
      const proof = String(body.proof_of_ownership_or_authority || "").trim().slice(0, 400);
      const goodFaith = Boolean(body.good_faith_declaration);
      const signature = String(body.electronic_signature || "").trim().slice(0, 120);

      if (!rightsHolderName || !contactEmail || !contactEmail.includes("@") || !explanation || !signature) {
        return fail("BAD_TAKEDOWN", "Name, valid email, complaint details, and electronic signature are required.");
      }
      if (kind === "dmca" && (!workDescription || !goodFaith)) {
        return fail("BAD_TAKEDOWN", "Work description and good-faith declaration are required for copyright notices.");
      }

      const referenceId = `${kind === "dmca" ? "dmca" : "grv"}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const createdAt = new Date().toISOString();
      const entry = {
        id: referenceId,
        kind,
        status: "received",
        rights_holder_name: rightsHolderName,
        ...(companyOrOrg ? { company_or_organisation: companyOrOrg } : {}),
        contact_email: contactEmail,
        ...(workDescription ? { copyrighted_work_description: workDescription } : {}),
        ...(trackUrl ? { tarang_track_url: trackUrl } : {}),
        ...(trackId ? { track_id: trackId } : {}),
        infringement_explanation: explanation,
        ...(proof ? { proof_of_ownership_or_authority: proof } : {}),
        good_faith_declaration: goodFaith,
        electronic_signature: signature,
        createdAt,
      };

      await mkdir(DATA_DIR, { recursive: true });
      await appendFile(TAKEDOWNS_FILE, `${JSON.stringify(entry)}\n`, "utf8");
      console.log(`[legal] Received ${kind.toUpperCase()} notice ${referenceId} from ${rightsHolderName} (${contactEmail})`);

      const webhook = process.env.FEEDBACK_WEBHOOK_URL?.trim();
      if (webhook) {
        void fetch(webhook, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: "Tarang Legal & Grievance",
            embeds: [
              {
                title: kind === "dmca" ? "⚖️ Copyright / DMCA Notice Received" : "📩 Grievance Redressal Notice Received",
                description: explanation.slice(0, 400),
                color: 0xff6b6b,
                fields: [
                  { name: "Reference ID", value: referenceId, inline: true },
                  { name: "From", value: `${rightsHolderName} (${contactEmail})`, inline: true },
                  ...(trackId ? [{ name: "Track ID", value: trackId, inline: true }] : []),
                  ...(trackUrl ? [{ name: "Track URL", value: trackUrl, inline: false }] : []),
                ],
                timestamp: createdAt,
              },
            ],
          }),
        }).catch(() => {});
      }

      return json({ ok: true, referenceId, receivedAt: createdAt });
    }

    if (path === "/api/feedback") {
      if (req.method === "POST") {
        const ctype = (req.headers.get("content-type") || "").toLowerCase();
        let kind: "bug" | "suggestion" = "suggestion";
        let message = "";
        let contact = "";
        let context = "";
        let screenshotBytes: Uint8Array | null = null;

        if (ctype.includes("multipart/form-data")) {
          let form: FormData;
          try {
            form = await req.formData();
          } catch {
            return fail("BAD_FORM", "Invalid multipart upload.");
          }
          kind = form.get("kind") === "bug" ? "bug" : "suggestion";
          const rawMsg = form.get("message");
          const rawContact = form.get("contact");
          const rawContext = form.get("context");
          message = typeof rawMsg === "string" ? rawMsg.trim() : "";
          contact = typeof rawContact === "string" ? rawContact.trim().slice(0, 120) : "";
          context = typeof rawContext === "string" ? rawContext.trim().slice(0, 300) : "";

          const file = form.get("screenshot");
          if (file instanceof File && file.size > 0) {
            if (kind !== "bug") {
              return fail("BAD_SCREENSHOT", "Screenshots are only supported for bug reports.");
            }
            if (file.size > MAX_SCREENSHOT_BYTES) {
              return fail("FILE_TOO_LARGE", "Screenshot must be 2 MB or smaller.", 413);
            }
            const ft = (file.type || "").toLowerCase();
            if (ft && ft !== "image/jpeg" && ft !== "image/jpg") {
              return fail("BAD_IMAGE_TYPE", "Screenshot must be a JPEG image (.jpg / .jpeg).");
            }
            const buf = new Uint8Array(await file.arrayBuffer());
            if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
              return fail("BAD_IMAGE_TYPE", "Invalid JPEG image file.");
            }
            screenshotBytes = buf;
          }
        } else {
          let body: any = {};
          try {
            body = await req.json();
          } catch {
            return fail("BAD_JSON", "Invalid JSON payload.");
          }
          kind = body.kind === "bug" ? "bug" : "suggestion";
          message = typeof body.message === "string" ? body.message.trim() : "";
          contact = typeof body.contact === "string" ? body.contact.trim().slice(0, 120) : "";
          context = typeof body.context === "string" ? body.context.trim().slice(0, 300) : "";
        }

        if (message.length < 5) {
          return fail("BAD_FEEDBACK", "Please write at least 5 characters.");
        }
        if (message.length > 2000) {
          return fail("BAD_FEEDBACK", "Message must be under 2000 characters.");
        }

        const callerIp =
          req.headers.get("cf-connecting-ip") ||
          req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
          "local";
        const now = Date.now();
        const prevAt = feedbackLimits.get(callerIp) || 0;
        if (now - prevAt < 8_000) {
          return fail("RATE_LIMIT", "Please wait a few seconds before sending again.", 429);
        }
        feedbackLimits.set(callerIp, now);
        if (feedbackLimits.size > 500) feedbackLimits.clear();

        const id = `fb_${now.toString(36)}`;
        const createdAt = new Date(now).toISOString();
        let screenshotRel = "";
        if (screenshotBytes) {
          await mkdir(SCREENSHOTS_DIR, { recursive: true });
          const shotName = `${id}.jpg`;
          await writeFile(join(SCREENSHOTS_DIR, shotName), screenshotBytes);
          screenshotRel = `data/screenshots/${shotName}`;
        }

        const entry = {
          id,
          kind,
          message,
          ...(contact ? { contact } : {}),
          ...(context ? { context } : {}),
          ...(screenshotRel ? { screenshot: screenshotRel } : {}),
          createdAt,
        };

        await mkdir(DATA_DIR, { recursive: true });
        await appendFile(FEEDBACK_FILE, `${JSON.stringify(entry)}\n`, "utf8");
        console.log(
          `[feedback] [${kind.toUpperCase()}] ${message.replace(/\s+/g, " ").slice(0, 140)}${contact ? ` (${contact})` : ""}${screenshotBytes ? ` [img ${(screenshotBytes.length / 1024).toFixed(0)}KB]` : ""}`,
        );

        const webhook = process.env.FEEDBACK_WEBHOOK_URL?.trim();
        if (webhook) {
          const isBug = kind === "bug";
          const fields = [
            ...(contact ? [{ name: "From", value: contact, inline: true }] : []),
            { name: "ID", value: entry.id, inline: true },
            ...(context ? [{ name: "Context", value: context, inline: false }] : []),
          ];
          const payload: any = {
            username: "Tarang Feedback",
            embeds: [
              {
                title: isBug ? "Bug Report" : "Feature Suggestion",
                description: message,
                color: isBug ? 0xff6b6b : 0xd9ff4b,
                fields,
                ...(screenshotBytes ? { image: { url: "attachment://bug-screenshot.jpg" } } : {}),
                timestamp: entry.createdAt,
              },
            ],
          };

          if (screenshotBytes) {
            const whForm = new FormData();
            whForm.append("payload_json", JSON.stringify(payload));
            whForm.append(
              "files[0]",
              new Blob([screenshotBytes as unknown as BlobPart], { type: "image/jpeg" }),
              "bug-screenshot.jpg",
            );
            void fetch(webhook, { method: "POST", body: whForm })
              .then((r) => {
                if (!r.ok) console.error("[feedback] webhook error:", r.status);
              })
              .catch((err) => {
                console.error("[feedback] webhook fetch failed:", err?.message || err);
              });
          } else {
            void fetch(webhook, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            })
              .then((r) => {
                if (!r.ok) console.error("[feedback] webhook error:", r.status);
              })
              .catch((err) => {
                console.error("[feedback] webhook fetch failed:", err?.message || err);
              });
          }
        }
        return json({ ok: true, id: entry.id, createdAt: entry.createdAt });
      }

      if (req.method === "GET") {
        const host = (req.headers.get("host") || "").toLowerCase();
        const isLocalDirect =
          !req.headers.get("cf-connecting-ip") &&
          !req.headers.get("x-forwarded-for") &&
          (host === "localhost" || host.startsWith("localhost:") || host === "127.0.0.1" || host.startsWith("127.0.0.1:"));
        const adminKey = process.env.FEEDBACK_ADMIN_KEY?.trim();
        const suppliedKey = url.searchParams.get("key")?.trim();
        if (!isLocalDirect && (!adminKey || suppliedKey !== adminKey)) {
          return fail("FORBIDDEN", "Restricted endpoint.", 403);
        }
        if (!existsSync(FEEDBACK_FILE)) return json({ items: [] });
        const raw = await readFile(FEEDBACK_FILE, "utf8");
        const items = raw
          .split("\n")
          .filter(Boolean)
          .slice(-200)
          .reverse()
          .map((line) => {
            try {
              return JSON.parse(line);
            } catch {
              return null;
            }
          })
          .filter(Boolean);
        return json({ items });
      }
      return fail("METHOD_NOT_ALLOWED", "Use GET or POST.", 405);
    }

    if (path === "/api/support/config") {
      const keyId = process.env.RAZORPAY_KEY_ID?.trim() || "";
      const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || "";
      return json({ enabled: Boolean(keyId && keySecret), currency: "INR" });
    }

    if (path === "/api/support/sponsors") {
      let sponsors: Array<{ id: string; name: string; amountInr?: number; note?: string; createdAt: string }> = [];
      let totalCount = 0;
      try {
        if (existsSync(SUPPORT_FILE)) {
          const raw = await readFile(SUPPORT_FILE, "utf8");
          const rows = raw
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => {
              try {
                return JSON.parse(line);
              } catch {
                return null;
              }
            })
            .filter((row): row is Record<string, any> => Boolean(row && row.paymentId));
          totalCount = rows.length;
          sponsors = rows
            .slice(-40)
            .reverse()
            .map((item, idx) => ({
              id: typeof item.id === "string" && item.id ? item.id : `sup_${idx}`,
              name:
                typeof item.supporter === "string" && item.supporter.trim()
                  ? item.supporter.trim().slice(0, 80)
                  : "Kind Listener",
              ...(typeof item.note === "string" && item.note.trim() ? { note: item.note.trim().slice(0, 140) } : {}),
              createdAt: typeof item.createdAt === "string" ? item.createdAt : "",
            }));
        }
      } catch {
        sponsors = [];
      }
      return json({ sponsors, totalCount });
    }

    if (path === "/api/support/order") {
      if (req.method !== "POST") return fail("METHOD_NOT_ALLOWED", "Use POST.", 405);
      const limited = checkRateLimit("support-order", clientIp(req), 10, 300_000);
      if (limited) return limited;
      const keyId = process.env.RAZORPAY_KEY_ID?.trim() || "";
      const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || "";
      if (!keyId || !keySecret) {
        return fail("SUPPORT_DISABLED", "Support payments are not configured yet.", 503);
      }

      let body: any = {};
      try {
        body = await req.json();
      } catch {
        return fail("BAD_JSON", "Invalid JSON payload.");
      }

      const amountInr = Math.round(Number(body.amountInr || 0));
      if (!Number.isFinite(amountInr) || amountInr < 5 || amountInr > 50_000) {
        return fail("BAD_AMOUNT", "Minimum support amount is ₹5 (max ₹50,000).");
      }
      const supporter = typeof body.supporter === "string" ? body.supporter.trim().slice(0, 80) : "";
      if (supporter.length < 2) {
        return fail("BAD_SUPPORTER", "Please enter your name or @handle before continuing.");
      }
      const note = typeof body.note === "string" ? body.note.trim().slice(0, 200) : "";

      const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
      const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          amount: amountInr * 100,
          currency: "INR",
          receipt: `tarang_${Date.now().toString(36)}`,
          notes: {
            purpose: "Tarang Server Cost Support",
            ...(supporter ? { supporter } : {}),
            ...(note ? { note } : {}),
          },
        }),
      });

      const orderData: any = await rzpRes.json().catch(() => ({}));
      if (!rzpRes.ok || !orderData?.id) {
        console.error("[support] Razorpay order error:", rzpRes.status, orderData);
        return fail("RAZORPAY_ORDER_FAILED", orderData?.error?.description || "Couldn't create payment order.", 502);
      }

      return json({
        ok: true,
        keyId,
        orderId: orderData.id,
        amount: orderData.amount,
        currency: orderData.currency || "INR",
      });
    }

    if (path === "/api/support/verify") {
      if (req.method !== "POST") return fail("METHOD_NOT_ALLOWED", "Use POST.", 405);
      const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || "";
      if (!keySecret) return fail("SUPPORT_DISABLED", "Support payments are not configured.", 503);

      let body: any = {};
      try {
        body = await req.json();
      } catch {
        return fail("BAD_JSON", "Invalid JSON payload.");
      }

      const orderId = typeof body.razorpay_order_id === "string" ? body.razorpay_order_id.trim() : "";
      const paymentId = typeof body.razorpay_payment_id === "string" ? body.razorpay_payment_id.trim() : "";
      const signature = typeof body.razorpay_signature === "string" ? body.razorpay_signature.trim() : "";
      const amountInr = Math.round(Number(body.amountInr || 0));
      const supporter = typeof body.supporter === "string" ? body.supporter.trim().slice(0, 80) : "";
      const note = typeof body.note === "string" ? body.note.trim().slice(0, 200) : "";

      if (!orderId || !paymentId || !signature) {
        return fail("BAD_PAYMENT", "Missing Razorpay verification fields.");
      }

      const expectedHex = createHmac("sha256", keySecret).update(`${orderId}|${paymentId}`).digest("hex");
      const a = Buffer.from(expectedHex, "utf8");
      const b = Buffer.from(signature, "utf8");
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        return fail("INVALID_SIGNATURE", "Payment signature verification failed.", 400);
      }

      const entry = {
        id: `sup_${Date.now().toString(36)}`,
        orderId,
        paymentId,
        amountInr: Number.isFinite(amountInr) && amountInr > 0 ? amountInr : undefined,
        ...(supporter ? { supporter } : {}),
        ...(note ? { note } : {}),
        createdAt: new Date().toISOString(),
      };

      await mkdir(DATA_DIR, { recursive: true });
      await appendFile(SUPPORT_FILE, `${JSON.stringify(entry)}\n`, "utf8");
      console.log(`[support] Verified ₹${amountInr || "?"} payment ${paymentId}${supporter ? ` from ${supporter}` : ""}`);

      const keyId = process.env.RAZORPAY_KEY_ID?.trim() || "";
      const webhook = process.env.FEEDBACK_WEBHOOK_URL?.trim();
      const waOpsUrl = (process.env.WA_OPS_URL || "http://127.0.0.1:8788/send").trim();
      const waOpsSecret = (process.env.WA_OPS_SECRET || "").trim();

      void (async () => {
        let contact = "";
        if (keyId && keySecret) {
          try {
            const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
            const rzpRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
              headers: { Authorization: `Basic ${auth}` },
              signal: AbortSignal.timeout(5000),
            });
            if (rzpRes.ok) {
              const p = (await rzpRes.json()) as { contact?: string };
              if (typeof p?.contact === "string") contact = p.contact.trim();
            }
          } catch {}
        }

        let waStatus = contact ? "Not running" : "No phone number";
        if (contact && waOpsUrl) {
          try {
            const waRes = await fetch(waOpsUrl, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                ...(waOpsSecret ? { "x-wa-secret": waOpsSecret } : {}),
              },
              body: JSON.stringify({ paymentId, contact, supporter, amountInr }),
              signal: AbortSignal.timeout(3000),
            });
            waStatus = waRes.ok ? "✅ Auto-queued" : `⚠️ HTTP ${waRes.status}`;
          } catch {
            waStatus = "⚠️ tarang-wa offline";
          }
        }

        if (webhook) {
          const digits = contact.replace(/\D/g, "");
          const waDigits = digits.length === 10 && /^[6-9]/.test(digits) ? `91${digits}` : digits;
          const fields = [
            ...(amountInr > 0 ? [{ name: "Amount", value: `₹${amountInr} INR`, inline: true }] : []),
            ...(supporter ? [{ name: "Supporter", value: supporter, inline: true }] : []),
            { name: "Payment ID", value: paymentId, inline: false },
            ...(contact
              ? [{ name: "WhatsApp", value: `${waStatus} ([1-tap fallback](https://wa.me/${waDigits}))`, inline: false }]
              : []),
            ...(note ? [{ name: "Note", value: note, inline: false }] : []),
          ];
          await fetch(webhook, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              username: "Tarang Support",
              embeds: [
                {
                  title: "Server Cost Support Received!",
                  description: "Thank you for helping keep Tarang online and ad-free.",
                  color: 0xd9ff4b,
                  fields,
                  timestamp: entry.createdAt,
                },
              ],
            }),
          }).catch(() => {});
        }
      })();

      return json({
        ok: true,
        paymentId,
        supporter: entry.supporter || "Kind Listener",
        amountInr: entry.amountInr || amountInr,
      });
    }

    if (path === "/maintenance" || path === "/maintenance.html") {
      return await fileResponse(join(PUBLIC_DIR, "maintenance.html"), 300);
    }

    if (path === "/launch") {
      if (!existsSync(LAUNCH_FILE)) return new Response("Not found", { status: 404 });
      return await fileResponse(LAUNCH_FILE);
    }

    if (path.startsWith("/api/")) return fail("NOT_FOUND", "Unknown endpoint.", 404);

    // static files, confined to public/
    const relative = normalize(decodeURIComponent(path === "/" ? "/index.html" : path)).replace(/^(\.\.[/\\])+/, "");
    const target = join(PUBLIC_DIR, relative);
    if (!target.startsWith(PUBLIC_DIR)) return new Response("Forbidden", { status: 403 });
    try {
      if (statSync(target).isFile()) {
        return await fileResponse(target, path.startsWith("/vendor") ? 86400 : 0);
      }
    } catch {
      /* not a file: fall through to the app shell */
    }

    return await fileResponse(join(PUBLIC_DIR, "index.html"));
  } catch (err) {
    if (err instanceof InstagramError) {
      return json({ error: err.code, message: err.message }, err.status);
    }
    if (err instanceof ResolveError) {
      console.error("[api]", path, err.code, err.detail || err.message);
      return json(
        { error: err.code, message: err.message, ...(err.detail ? { detail: err.detail } : {}) },
        err.code === "UNAVAILABLE" ? 404 : err.code === "RATE_LIMITED" ? 429 : 502,
      );
    }
    console.error("[api]", path, err);
    return fail("INTERNAL", err instanceof Error ? err.message : "Unexpected error.", 500);
  }
}

/** Shared startup banner, so both entries report the resolver the same way. */
export function logStartup(host: string, port: number, status: ReturnType<typeof resolverStatus>): void {
  console.log(`Tarang running at http://${host}:${port}`);
  if (status.mode === "direct") {
    console.log("Resolver: direct InnerTube only (DIRECT_ONLY=1, yt-dlp disabled)");
  } else if (status.available) {
    console.log(`Resolver: ${status.mode} (yt-dlp ${status.version})`);
    console.log("Direct InnerTube (visionOS) enabled; yt-dlp is the fallback.");
  } else {
    console.log("Resolver: yt-dlp NOT FOUND — install it (pkg install python && pip install -U yt-dlp) or set YT_DLP_PATH");
  }
}
