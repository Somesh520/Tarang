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

export async function apiPostForm<T = any>(path: string, form: FormData): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { Accept: "application/json" },
    body: form,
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

export async function fetchTrackAudioBlob(
  id: string,
  onProgress?: (pct: number) => void,
): Promise<{ blob: Blob; mime: string }> {
  const streamUrl = `/api/stream?id=${encodeURIComponent(id)}`;
  const chunkSize = 1024 * 1024; // 1MB chunks bypass YouTube throttling

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 20_000);

  const first = await fetch(streamUrl, {
    headers: { Range: `bytes=0-${chunkSize - 1}` },
    signal: controller.signal,
  });
  clearTimeout(timeoutId);

  if (!first.ok && first.status !== 206) {
    throw new Error(`Audio fetch failed (${first.status})`);
  }

  const mime = first.headers.get("content-type") || "audio/webm; codecs=opus";
  const cr = first.headers.get("content-range");
  const total = cr ? parseInt(cr.split("/")[1], 10) : 0;

  const firstBuf = await first.arrayBuffer();
  if (!total || total <= firstBuf.byteLength) {
    onProgress?.(100);
    return { blob: new Blob([firstBuf], { type: mime }), mime };
  }

  const chunks: ArrayBuffer[] = [firstBuf];
  let offset = firstBuf.byteLength;
  onProgress?.(Math.min(99, Math.round((offset / total) * 100)));

  while (offset < total) {
    const end = Math.min(offset + chunkSize - 1, total - 1);
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 20_000);
    const res = await fetch(streamUrl, {
      headers: { Range: `bytes=${offset}-${end}` },
      signal: ctrl.signal,
    });
    clearTimeout(tid);

    if (!res.ok && res.status !== 206) {
      throw new Error(`Chunk fetch failed at ${offset} (${res.status})`);
    }
    const buf = await res.arrayBuffer();
    if (!buf.byteLength) break;
    chunks.push(buf);
    offset += buf.byteLength;
    onProgress?.(Math.min(99, Math.round((offset / total) * 100)));
  }

  onProgress?.(100);
  return { blob: new Blob(chunks, { type: mime }), mime };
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
