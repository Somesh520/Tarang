import { invalidate, resolve, type Quality } from "./resolver.ts";

const QUALITIES = new Set<Quality>(["hifi", "data", "aac"]);

export function parseQuality(raw: string | null): Quality {
  const value = (raw || "hifi").toLowerCase() as Quality;
  return QUALITIES.has(value) ? value : "hifi";
}

const HEAD_BYTES = 256 * 1024; // ~12-16s instant audio head per track
const INITIAL_CHUNK_SECONDS = 9; // Fast ~9s first chunk so playback starts instantly
const TAIL_CHUNK_SECONDS = 45; // Larger ~45s follow-up chunks so screen-off playback doesn't stall every 9s
const MAX_CACHE_BYTES = 24 * 1024 * 1024; // 24 MB safe LRU budget on tablet

function chunkBytesForBitrate(bitrateKbps: number, startOffset = 0): number {
  const bytesPerSec = (Math.max(96, Number(bitrateKbps) || 160) * 1000) / 8;
  if (startOffset === 0) {
    return Math.min(Math.max(Math.round(bytesPerSec * INITIAL_CHUNK_SECONDS), HEAD_BYTES), 768 * 1024);
  }
  return Math.min(Math.max(Math.round(bytesPerSec * TAIL_CHUNK_SECONDS), 768 * 1024), 2 * 1024 * 1024);
}
const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

interface CachedHead {
  url: string;
  mime: string;
  itag: string;
  bitrateKbps: number;
  totalBytes: number;
  head: Uint8Array;
  expiresAt: number;
}

const headCache = new Map<string, CachedHead>();
let headCacheTotalBytes = 0;
const inflightPrewarm = new Map<string, Promise<boolean>>();

function getCachedHead(key: string): CachedHead | null {
  const entry = headCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    deleteCachedHead(key);
    return null;
  }
  // Refresh LRU order cleanly
  headCache.delete(key);
  headCache.set(key, entry);
  return entry;
}

function deleteCachedHead(key: string): void {
  const existing = headCache.get(key);
  if (!existing) return;
  headCache.delete(key);
  headCacheTotalBytes = Math.max(0, headCacheTotalBytes - existing.head.byteLength);
}

function setCachedHead(key: string, entry: CachedHead): void {
  if (!entry.head.byteLength || entry.totalBytes <= 0) return;
  deleteCachedHead(key);
  while (headCacheTotalBytes + entry.head.byteLength > MAX_CACHE_BYTES && headCache.size > 0) {
    const oldestKey = headCache.keys().next().value;
    if (!oldestKey) break;
    deleteCachedHead(oldestKey);
  }
  headCache.set(key, entry);
  headCacheTotalBytes += entry.head.byteLength;
}

export function clearAudioHeadCache(videoId?: string): void {
  if (!videoId) {
    headCache.clear();
    headCacheTotalBytes = 0;
    return;
  }
  for (const q of QUALITIES) deleteCachedHead(`${videoId}:${q}`);
}

export function audioHeadCacheStats() {
  return { tracks: headCache.size, bytes: headCacheTotalBytes };
}

function parseRangeHeader(raw: string | null): { hasRange: boolean; start: number; end: number | null } {
  if (!raw) return { hasRange: false, start: 0, end: null };
  const m = raw.trim().match(/^bytes=(\d+)-(\d*)$/i);
  if (!m) return { hasRange: false, start: 0, end: null };
  const start = Number(m[1]);
  const end = m[2] ? Number(m[2]) : null;
  if (!Number.isFinite(start) || start < 0 || (end !== null && (!Number.isFinite(end) || end < start))) {
    return { hasRange: false, start: 0, end: null };
  }
  return { hasRange: true, start, end };
}

function parseTotalBytes(upstream: Response): number {
  const cr = upstream.headers.get("content-range");
  if (cr) {
    const slash = cr.lastIndexOf("/");
    if (slash !== -1) {
      const n = Number(cr.slice(slash + 1).trim());
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  if (upstream.status === 200) {
    const cl = Number(upstream.headers.get("content-length") || 0);
    if (Number.isFinite(cl) && cl > 0) return cl;
  }
  return 0;
}

function concatHeadChunks(chunks: Uint8Array[], totalLen: number): Uint8Array {
  const out = new Uint8Array(Math.min(totalLen, HEAD_BYTES));
  let offset = 0;
  for (const ch of chunks) {
    if (offset >= out.length) break;
    const take = Math.min(ch.length, out.length - offset);
    out.set(ch.subarray(0, take), offset);
    offset += take;
  }
  return out;
}

function serveFromHeadCache(
  cached: CachedHead,
  reqRange: { hasRange: boolean; start: number; end: number | null },
  videoId: string,
  quality: Quality,
): Response | null {
  if (reqRange.start >= cached.head.length) return null;

  const chunkSize = chunkBytesForBitrate(cached.bitrateKbps, reqRange.start);
  const effectiveEnd =
    reqRange.end !== null
      ? Math.min(reqRange.end, cached.totalBytes - 1)
      : reqRange.hasRange
        ? Math.min(reqRange.start + chunkSize - 1, cached.totalBytes - 1)
        : cached.totalBytes - 1;

  // 1) Entire requested range sits inside cached 256KB RAM head -> zero upstream fetch!
  if (reqRange.hasRange && effectiveEnd < cached.head.length) {
    const slice = cached.head.subarray(reqRange.start, effectiveEnd + 1);
    return new Response(slice as unknown as BodyInit, {
      status: 206,
      headers: {
        "Content-Type": cached.mime,
        "Accept-Ranges": "bytes",
        "Content-Range": `bytes ${reqRange.start}-${effectiveEnd}/${cached.totalBytes}`,
        "Content-Length": String(slice.byteLength),
        "Cache-Control": "private, max-age=0, no-store",
        "X-Audio-Itag": cached.itag,
        "X-Audio-Bitrate": String(cached.bitrateKbps),
        "X-Tarang-Cache": "HIT-RAM",
      },
    });
  }

  // 2) Initial open-ended play (Range: bytes=0- or un-ranged) -> emit RAM head immediately, pipe tail seamlessly
  if (reqRange.start === 0) {
    const headChunk = cached.head;
    const tailStart = headChunk.length;
    const tailLength = Math.max(0, effectiveEnd - reqRange.start + 1);
    const out = new Headers({
      "Content-Type": cached.mime,
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=0, no-store",
      "X-Audio-Itag": cached.itag,
      "X-Audio-Bitrate": String(cached.bitrateKbps),
      "X-Tarang-Cache": "HIT-RAM-PIPE",
    });
    if (tailLength > 0) out.set("Content-Length", String(tailLength));
    if (reqRange.hasRange) {
      out.set("Content-Range", `bytes 0-${effectiveEnd}/${cached.totalBytes}`);
    }

    if (tailStart > effectiveEnd) {
      return new Response(headChunk.subarray(0, effectiveEnd + 1) as unknown as BodyInit, {
        status: reqRange.hasRange ? 206 : 200,
        headers: out,
      });
    }

    const abort = new AbortController();
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(headChunk);
        try {
          let upstreamUrl = cached.url;
          for (let attempt = 0; attempt < 2; attempt++) {
            const up = await fetch(upstreamUrl, {
              headers: {
                "User-Agent": BROWSER_UA,
                Accept: "*/*",
                "Accept-Language": "en-US,en;q=0.9",
                Range: `bytes=${tailStart}-${reqRange.hasRange || reqRange.end !== null ? effectiveEnd : ""}`,
              },
              redirect: "follow",
              signal: abort.signal,
            });
            if ((up.status === 403 || up.status === 410) && attempt === 0) {
              invalidate(videoId, quality, true);
              const re = await resolve(videoId, quality);
              upstreamUrl = re.url;
              continue;
            }
            if ((!up.ok && up.status !== 206) || !up.body) {
              controller.close();
              return;
            }
            const reader = up.body.getReader();
            let skip = up.status === 200 ? tailStart : 0;
            while (!cancelled) {
              const { done, value } = await reader.read();
              if (done) break;
              if (!value?.byteLength) continue;
              if (skip > 0) {
                if (value.byteLength <= skip) {
                  skip -= value.byteLength;
                  continue;
                }
                controller.enqueue(value.subarray(skip));
                skip = 0;
                continue;
              }
              controller.enqueue(value);
            }
            break;
          }
        } catch {
          /* client abort or stream close */
        } finally {
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        }
      },
      cancel() {
        cancelled = true;
        abort.abort();
      },
    });

    return new Response(stream, {
      status: reqRange.hasRange ? 206 : 200,
      headers: out,
    });
  }

  return null;
}

/**
 * Range-aware proxy + sub-millisecond RAM audio head cache.
 *
 * The first 256 KB (~12-16s) of recently played and pre-warmed songs stays in
 * a bounded 24 MB LRU cache in Node RAM so 100 concurrent listeners get audio
 * frame 0 immediately without waiting on upstream googlevideo handshakes.
 */
export async function streamAudio(req: Request, videoId: string, quality: Quality): Promise<Response> {
  const key = `${videoId}:${quality}`;
  const rawRange = req.headers.get("range");
  const reqRange = parseRangeHeader(rawRange);

  // Fast path: serve from RAM head cache in <1ms!
  const cached = getCachedHead(key);
  if (cached) {
    const hit = serveFromHeadCache(cached, reqRange, videoId, quality);
    if (hit) return hit;
  }

  // Standard upstream proxy path — stream byte 0 immediately instead of blocking
  // on a 256 KB prewarm fetch (which stalled playback for 20s+ on slow CDNs),
  // while teeing the first 256 KB into RAM cache on the fly.
  for (let attempt = 0; attempt < 2; attempt++) {
    const resolved = await resolve(videoId, quality);

    const headers: Record<string, string> = {
      "User-Agent": BROWSER_UA,
      Accept: "*/*",
      "Accept-Language": "en-US,en;q=0.9",
    };
    if (reqRange.hasRange && reqRange.end === null) {
      const chunkEnd = reqRange.start + chunkBytesForBitrate(quality === "hifi" ? 320 : 160, reqRange.start) - 1;
      headers.Range = `bytes=${reqRange.start}-${chunkEnd}`;
    } else if (rawRange) {
      headers.Range = rawRange;
    }

    const abort = new AbortController();
    const onClientAbort = () => abort.abort();
    if (req.signal.aborted) {
      return new Response(null, { status: 499 });
    }
    req.signal.addEventListener("abort", onClientAbort, { once: true });
    const connectTimer = setTimeout(() => abort.abort(new Error("Upstream connect timeout")), 10_000);
    let upstream: Response;
    try {
      upstream = await fetch(resolved.url, { headers, redirect: "follow", signal: abort.signal });
    } catch {
      clearTimeout(connectTimer);
      req.signal.removeEventListener("abort", onClientAbort);
      if (req.signal.aborted) return new Response(null, { status: 499 });
      invalidate(videoId, quality, true);
      deleteCachedHead(key);
      if (attempt === 0) continue;
      return new Response(
        JSON.stringify({
          error: "UPSTREAM_FAILED",
          message: "Could not reach the audio stream source.",
        }),
        { status: 502, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
      );
    }
    clearTimeout(connectTimer);

    if (!upstream.ok && upstream.status !== 206) {
      req.signal.removeEventListener("abort", onClientAbort);
      invalidate(videoId, quality, true);
      deleteCachedHead(key);
      if (attempt === 0) continue;
      return new Response(
        JSON.stringify({
          error: "UPSTREAM_FAILED",
          message: `The source refused this stream (HTTP ${upstream.status}).`,
        }),
        { status: 502, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
      );
    }

    const mime = upstream.headers.get("content-type") || resolved.mime;
    const totalBytes = parseTotalBytes(upstream);

    const out = new Headers();
    out.set("Content-Type", mime);
    out.set("Accept-Ranges", "bytes");
    out.set("Cache-Control", "private, max-age=0, no-store");
    out.set("X-Audio-Itag", resolved.itag);
    out.set("X-Audio-Bitrate", String(resolved.bitrateKbps));
    out.set("X-Tarang-Cache", "MISS");

    const length = upstream.headers.get("content-length");
    const contentRange = upstream.headers.get("content-range");
    if (length) out.set("Content-Length", length);
    if (contentRange) out.set("Content-Range", contentRange);

    const shouldCaptureHead =
      reqRange.start === 0 &&
      totalBytes > 0 &&
      (reqRange.end === null || reqRange.end + 1 >= Math.min(HEAD_BYTES, totalBytes)) &&
      upstream.body;

    if (!shouldCaptureHead || !upstream.body) {
      return new Response(upstream.body, { status: upstream.status, headers: out });
    }

    const reader = upstream.body.getReader();
    const capturedChunks: Uint8Array[] = [];
    let capturedBytes = 0;
    let saved = false;
    const targetHeadSize = Math.min(HEAD_BYTES, totalBytes);

    const teeStream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) {
            req.signal.removeEventListener("abort", onClientAbort);
            if (!saved && capturedBytes >= targetHeadSize) {
              saved = true;
              setCachedHead(key, {
                url: resolved.url,
                mime,
                itag: resolved.itag,
                bitrateKbps: resolved.bitrateKbps,
                totalBytes,
                head: concatHeadChunks(capturedChunks, targetHeadSize),
                expiresAt: resolved.expiresAt,
              });
            }
            controller.close();
            return;
          }
          if (value?.byteLength) {
            if (!saved) {
              capturedChunks.push(value);
              capturedBytes += value.byteLength;
              if (capturedBytes >= targetHeadSize) {
                saved = true;
                setCachedHead(key, {
                  url: resolved.url,
                  mime,
                  itag: resolved.itag,
                  bitrateKbps: resolved.bitrateKbps,
                  totalBytes,
                  head: concatHeadChunks(capturedChunks, targetHeadSize),
                  expiresAt: resolved.expiresAt,
                });
                capturedChunks.length = 0;
              }
            }
            controller.enqueue(value);
          }
        } catch (err) {
          capturedChunks.length = 0;
          req.signal.removeEventListener("abort", onClientAbort);
          abort.abort();
          reader.cancel().catch(() => {});
          try {
            controller.error(err);
          } catch {
            /* stream already closed */
          }
        }
      },
      cancel() {
        capturedChunks.length = 0;
        req.signal.removeEventListener("abort", onClientAbort);
        abort.abort();
        reader.cancel().catch(() => {});
      },
    });

    return new Response(teeStream, { status: upstream.status, headers: out });
  }

  return new Response(JSON.stringify({ error: "UPSTREAM_FAILED", message: "Stream unavailable." }), {
    status: 502,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/**
 * Quietly resolves and warms the first 256KB audio head of a track into RAM
 * so users clicking it start playback in ~1ms from server memory.
 */
export async function prewarmTrackHead(videoId: string, quality: Quality = "hifi"): Promise<boolean> {
  const key = `${videoId}:${quality}`;
  if (getCachedHead(key)) return true;
  const inflight = inflightPrewarm.get(key);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const resolved = await resolve(videoId, quality);
        let up: Response;
        try {
          up = await fetch(resolved.url, {
            headers: {
              "User-Agent": BROWSER_UA,
              Accept: "*/*",
              Range: `bytes=0-${HEAD_BYTES - 1}`,
            },
            redirect: "follow",
            signal: AbortSignal.timeout(8_000),
          });
        } catch {
          invalidate(videoId, quality, true);
          if (attempt === 0) continue;
          return false;
        }
        if (!up.ok && up.status !== 206) {
          invalidate(videoId, quality, true);
          if (attempt === 0) continue;
          return false;
        }
        const totalBytes = parseTotalBytes(up);
        if (totalBytes <= 0) return false;
        const buf = new Uint8Array(await up.arrayBuffer());
        if (!buf.byteLength) return false;
        setCachedHead(key, {
          url: resolved.url,
          mime: up.headers.get("content-type") || resolved.mime,
          itag: resolved.itag,
          bitrateKbps: resolved.bitrateKbps,
          totalBytes,
          head: buf.byteLength > HEAD_BYTES ? buf.subarray(0, HEAD_BYTES) : buf,
          expiresAt: resolved.expiresAt,
        });
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      inflightPrewarm.delete(key);
    }
  })();

  inflightPrewarm.set(key, task);
  return task;
}

export async function headAudio(videoId: string, quality: Quality): Promise<Response> {
  const cached = getCachedHead(`${videoId}:${quality}`);
  if (cached) {
    return new Response(null, {
      status: 200,
      headers: {
        "Content-Type": cached.mime,
        "Accept-Ranges": "bytes",
        "Content-Length": String(cached.totalBytes),
        "Cache-Control": "no-store",
        "X-Audio-Itag": cached.itag,
        "X-Audio-Bitrate": String(cached.bitrateKbps),
        "X-Tarang-Cache": "HIT-RAM",
      },
    });
  }
  const resolved = await resolve(videoId, quality);
  void prewarmTrackHead(videoId, quality);
  return new Response(null, {
    status: 200,
    headers: {
      "Content-Type": resolved.mime,
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
      "X-Audio-Itag": resolved.itag,
      "X-Audio-Bitrate": String(resolved.bitrateKbps),
    },
  });
}
