import { AUDIO_CACHE } from "./store";

export async function api<T = any>(path: string): Promise<T> {
  const res = await fetch(path, { headers: { Accept: "application/json" } });
  let data: any = {};
  try {
    data = await res.json();
  } catch {
    /* non-json */
  }
  if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
  return data as T;
}

export async function apiPost<T = any>(path: string, payload: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload),
  });
  let data: any = {};
  try {
    data = await res.json();
  } catch {
    /* non-json */
  }
  if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
  return data as T;
}

async function fetchAudioRange(streamUrl: string, start: number, end: number): Promise<{
  status: number;
  contentType: string | null;
  contentRange: string | null;
  buf: ArrayBuffer;
}> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await fetch(streamUrl, {
      headers: { Range: `bytes=${start}-${end}` },
      signal: controller.signal,
    });
    if (!res.ok && res.status !== 206) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`Audio fetch failed (${res.status})`);
    }
    const buf = await res.arrayBuffer();
    return {
      status: res.status,
      contentType: res.headers.get("content-type"),
      contentRange: res.headers.get("content-range"),
      buf,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function fetchTrackAudioBlob(
  id: string,
  onProgress?: (pct: number) => void,
  quality: "hifi" | "data" | "aac" = "hifi",
): Promise<{ blob: Blob; mime: string }> {
  const params = new URLSearchParams({ id });
  if (quality !== "hifi") params.set("quality", quality);
  const streamUrl = `/api/stream?${params.toString()}`;
  const chunkSize = 1024 * 1024; // 1MB chunks bypass YouTube throttling

  const first = await fetchAudioRange(streamUrl, 0, chunkSize - 1);
  const mime = first.contentType || "audio/webm; codecs=opus";
  const cr = first.contentRange;
  const total = cr ? parseInt(cr.split("/")[1], 10) : 0;

  if (!total || total <= first.buf.byteLength) {
    onProgress?.(100);
    return { blob: new Blob([first.buf], { type: mime }), mime };
  }

  const chunks: ArrayBuffer[] = [first.buf];
  let offset = first.buf.byteLength;
  onProgress?.(Math.min(99, Math.round((offset / total) * 100)));

  while (offset < total) {
    const end = Math.min(offset + chunkSize - 1, total - 1);
    const next = await fetchAudioRange(streamUrl, offset, end);
    if (!next.buf.byteLength) break;
    chunks.push(next.buf);
    offset += next.buf.byteLength;
    onProgress?.(Math.min(99, Math.round((offset / total) * 100)));
  }

  onProgress?.(100);
  return { blob: new Blob(chunks, { type: mime }), mime };
}

function extensionForMime(mime: string): string {
  const lower = String(mime || "").toLowerCase();
  if (lower.includes("webm")) return "webm";
  if (lower.includes("mpeg") || lower.includes("mp3")) return "mp3";
  if (lower.includes("mp4") || lower.includes("m4a") || lower.includes("aac")) return "m4a";
  return "m4a";
}

function sanitizeFilename(raw: string): string {
  return String(raw || "")
    .replace(/[\\/:*?"<>|]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function triggerDeviceDownload(blob: Blob, mime: string, track: { title: string; artist: string }): string {
  const ext = extensionForMime(mime);
  const title = sanitizeFilename(track.title) || "Tarang Track";
  const artist = sanitizeFilename(track.artist);
  const base = artist && artist.toLowerCase() !== "unknown artist" ? `${title} - ${artist}` : title;
  const filename = `${base.slice(0, 110)}.${ext}`;

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return filename;
}

export async function cacheAudioBlob(trackId: string, blob: Blob, mime: string) {
  if (typeof window === "undefined" || !("caches" in window)) return;
  const cacheKey = `/offline-audio/${encodeURIComponent(trackId)}`;
  const cache = await caches.open(AUDIO_CACHE);
  const headers = new Headers();
  headers.set("content-type", mime);
  headers.set("content-length", String(blob.size));
  headers.set("accept-ranges", "bytes");
  headers.set("x-tarang-offline", "true");

  await cache.put(
    cacheKey,
    new Response(blob, {
      status: 200,
      statusText: "OK",
      headers,
    }),
  );
}

export async function deleteCachedAudio(trackId: string) {
  if (typeof window === "undefined" || !("caches" in window)) return;
  const cacheKey = `/offline-audio/${encodeURIComponent(trackId)}`;
  const cache = await caches.open(AUDIO_CACHE);
  await cache.delete(cacheKey);
}
