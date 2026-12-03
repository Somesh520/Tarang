const CACHE_NAME = "tarang-shell-v17";
const AUDIO_CACHE = "tarang-audio-v1";
const APP_SHELL = [
  "/",
  "/manifest.webmanifest",
  "/favicon.ico",
  "/icons/favicon.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
];
const SHELL_PATHS = new Set(APP_SHELL);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith("tarang-shell-") && name !== CACHE_NAME)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function serveCachedAudio(cached, request) {
  const range = request.headers.get("range");
  if (range) {
    const blob = await cached.blob();
    const match = range.match(/bytes=(\d+)-(\d*)/);
    if (match && blob.size > 0) {
      const start = parseInt(match[1], 10);
      const requestedEnd = match[2] ? parseInt(match[2], 10) : blob.size - 1;
      const end = Math.min(blob.size - 1, requestedEnd);
      if (start >= blob.size || start > end) {
        return new Response(null, {
          status: 416,
          statusText: "Range Not Satisfiable",
          headers: {
            "Content-Range": `bytes */${blob.size}`,
          },
        });
      }
      const chunk = blob.slice(start, end + 1);
      return new Response(chunk, {
        status: 206,
        statusText: "Partial Content",
        headers: {
          "Content-Type": cached.headers.get("content-type") || "audio/webm",
          "Content-Range": `bytes ${start}-${end}/${blob.size}`,
          "Content-Length": String(chunk.size),
          "Accept-Ranges": "bytes",
          "X-Tarang-Offline": "true",
        },
      });
    }
  }
  return cached;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  // Audio streams: check cache first for offline playback
  if (url.pathname === "/api/stream") {
    const videoId = url.searchParams.get("id");
    if (!videoId) return;
    const quality = url.searchParams.get("quality");
    const cacheKey = `/offline-audio/${encodeURIComponent(videoId)}`;
    event.respondWith((async () => {
      const audioCache = await caches.open(AUDIO_CACHE);
      const cached = await audioCache.match(cacheKey);
      if (cached && (!quality || quality === "hifi")) {
        return serveCachedAudio(cached, request);
      }
      try {
        return await fetch(request);
      } catch (err) {
        if (cached) return serveCachedAudio(cached, request);
        throw err;
      }
    })());
    return;
  }

  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      let response;
      try {
        response = await fetch(request, { cache: "no-cache" });
      } catch {
        return (await caches.match("/")) || Response.error();
      }
      try {
        await (await caches.open(CACHE_NAME)).put("/", response.clone());
      } catch {
        /* ignore */
      }
      return response;
    })());
    return;
  }

  if (!SHELL_PATHS.has(url.pathname) && !url.pathname.startsWith("/_next/static/")) return;
  event.respondWith((async () => {
    const cached = await caches.match(request, { ignoreSearch: true });
    try {
      const response = await fetch(request);
      if (response.ok) {
        try {
          await (await caches.open(CACHE_NAME)).put(url.pathname, response.clone());
        } catch {
          /* ignore */
        }
      }
      return response;
    } catch (error) {
      if (cached) return cached;
      throw error;
    }
  })());
});
