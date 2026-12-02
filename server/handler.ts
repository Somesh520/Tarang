/**
 * One request handler, two runtimes.
 *
 * Bun and Node both speak the Web Request/Response pair, so the routes live
 * here and each entry (index.ts for Bun, node.ts for Node/Termux) only bridges
 * its own HTTP types to these.
 */

import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { HOME_SHELVES, relatedTracks, searchTracks, type Track } from "./youtube.ts";
import {
  cachedMeta,
  rememberMeta,
  resolve,
  resolverStatus,
  ResolveError,
} from "./resolver.ts";
import { fetchLyrics } from "./lyrics.ts";
import { headAudio, parseQuality, streamAudio } from "./stream.ts";
import {
  createJamRoom,
  getJamRoomState,
  joinJamRoom,
  leaveJamRoom,
  normalizeJamCode,
  subscribeJamEvents,
  updateJamRoom,
} from "./jam.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PUBLIC_DIR = join(ROOT, "public");
const LAUNCH_FILE = join(ROOT, "launch", "index.html");
const PRESENCE_TTL_MS = 60_000;
const presenceClients = new Map<string, number>();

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

function sanitizeTrack(raw: unknown): Track | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<Track>;
  if (typeof candidate.id !== "string" || !VIDEO_ID.test(candidate.id)) return null;
  return {
    id: candidate.id,
    title: typeof candidate.title === "string" && candidate.title.trim() ? candidate.title : "Unknown title",
    artist: typeof candidate.artist === "string" && candidate.artist.trim() ? candidate.artist : "Unknown artist",
    duration: Number.isFinite(Number(candidate.duration)) && Number(candidate.duration) > 0 ? Number(candidate.duration) : 0,
    thumbnail:
      typeof candidate.thumbnail === "string" && candidate.thumbnail.trim()
        ? candidate.thumbnail
        : `https://i.ytimg.com/vi/${candidate.id}/hqdefault.jpg`,
    ...(typeof candidate.views === "string" ? { views: candidate.views } : {}),
  };
}

function activeVisitorCount(now = Date.now()): number {
  for (const [id, lastSeen] of presenceClients) {
    if (now - lastSeen > PRESENCE_TTL_MS) presenceClients.delete(id);
  }
  return presenceClients.size;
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
        pid: process.pid,
        uptime: Math.round(process.uptime()),
      });
    }

    if (path === "/api/presence") {
      if (req.method === "GET") return json({ activeVisitors: activeVisitorCount() });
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

      presenceClients.set(payload.id, Date.now());
      return json({ activeVisitors: activeVisitorCount() });
    }

    if (path === "/api/home") {
      const offset = Number(url.searchParams.get("offset") || 0);
      const requestedLimit = Number(url.searchParams.get("limit") || HOME_SHELVES.length);
      if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(requestedLimit) || requestedLimit < 1) {
        return fail("BAD_PAGINATION", "Invalid home shelf range.");
      }
      const shelvesToLoad = HOME_SHELVES.slice(offset, offset + Math.min(requestedLimit, HOME_SHELVES.length));
      const shelves = await Promise.all(
        shelvesToLoad.map(async (shelf) => {
          try {
            const tracks = await searchTracks(shelf.query, 14);
            tracks.forEach((track) => rememberMeta(track));
            return { ...shelf, tracks };
          } catch (err) {
            return { ...shelf, tracks: [] as Track[] };
          }
        }),
      );
      return json({ shelves: shelves.filter((s) => s.tracks.length > 0) });
    }

    if (path === "/api/related") {
      const id = url.searchParams.get("id") || "";
      if (!VIDEO_ID.test(id)) return fail("BAD_ID", "Invalid track id.");
      const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 20, 1), 30);
      const seed = cachedMeta(id);
      const tracks = await relatedTracks(id, limit, seed ? `${seed.title} ${seed.artist}` : undefined);
      tracks.forEach((track) => rememberMeta(track));
      return json({ id, count: tracks.length, tracks });
    }

    if (path === "/api/search") {
      const q = (url.searchParams.get("q") || "").trim();
      if (q.length < 2) return fail("BAD_QUERY", "Search needs at least 2 characters.");
      const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 24, 1), 40);
      const tracks = await searchTracks(q, limit);
      tracks.forEach((track) => rememberMeta(track));
      return json({ query: q, count: tracks.length, tracks });
    }

    if (path === "/api/track") {
      const id = url.searchParams.get("id") || "";
      if (!VIDEO_ID.test(id)) return fail("BAD_ID", "Invalid track id.");
      const quality = parseQuality(url.searchParams.get("quality"));

      const known = cachedMeta(id);
      if (known) {
        // Resolve in parallel with the player starting; cached URLs return instantly.
        const resolved = await resolve(id, quality).catch(() => null);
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
      return json({
        track: resolved.track,
        quality: {
          itag: resolved.itag,
          bitrateKbps: resolved.bitrateKbps,
          ext: resolved.ext,
          source: resolved.source,
        },
      });
    }

    if (path === "/api/lyrics") {
      const id = url.searchParams.get("id") || "";
      if (!VIDEO_ID.test(id)) return fail("BAD_ID", "Invalid track id.");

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
              thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
            }
          : cachedMeta(id) ?? null;
      if (!track) {
        const resolved = await resolve(id, "data").catch(() => null);
        track = resolved?.track ?? null;
      }
      if (!track) return json({ found: false, synced: false, lines: [], plain: "", source: "LRCLIB" });
      return json(await fetchLyrics(track));
    }

    if (path === "/api/stream") {
      const id = url.searchParams.get("id") || "";
      if (!VIDEO_ID.test(id)) return fail("BAD_ID", "Invalid track id.");
      const quality = parseQuality(url.searchParams.get("quality"));
      if (req.method === "HEAD") return headAudio(id, quality);
      return await streamAudio(req, id, quality);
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
        track: sanitizeTrack(body.track),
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
        track: body.track !== undefined ? sanitizeTrack(body.track) : undefined,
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

    if (path === "/launch") {
      if (!existsSync(LAUNCH_FILE)) return new Response("Not found", { status: 404 });
      return await fileResponse(LAUNCH_FILE);
    }

    if (path.startsWith("/api/")) return fail("NOT_FOUND", "Unknown endpoint.", 404);

    // static files, confined to public/
    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(path === "/" ? "/index.html" : path);
    } catch {
      return new Response("Bad Request", { status: 400 });
    }
    const relative = normalize(decodedPath).replace(/^(\.\.[/\\])+/, "");
    const target = join(PUBLIC_DIR, relative);
    if (target !== PUBLIC_DIR && !target.startsWith(PUBLIC_DIR + sep)) {
      return new Response("Forbidden", { status: 403 });
    }
    try {
      if (statSync(target).isFile()) {
        return await fileResponse(target, path.startsWith("/vendor") ? 86400 : 0);
      }
    } catch {
      /* not a file: fall through to the app shell if present */
    }

    const indexFile = join(PUBLIC_DIR, "index.html");
    if (existsSync(indexFile)) return await fileResponse(indexFile);
    return new Response("Not found", { status: 404 });
  } catch (err) {
    if (err instanceof ResolveError) {
      console.error("[api]", path, err.code, err.detail || err.message);
      return json(
        { error: err.code, message: err.message, ...(err.detail ? { detail: err.detail } : {}) },
        err.code === "UNAVAILABLE" ? 404 : 502,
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
