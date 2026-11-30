const CACHE_NAME = "tarang-shell-v3";
const AUDIO_CACHE = "tarang-audio-v1";
const APP_SHELL = [
  "/",
  "/styles.css",
  "/app.js",
  "/taste.js",
  "/manifest.webmanifest",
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

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  // Audio streams: check cache first for offline playback
  if (url.pathname === "/api/stream") {
    const videoId = url.searchParams.get("id");
    if (!videoId) return;
    const cacheKey = `/offline-audio/${encodeURIComponent(videoId)}`;
    event.respondWith((async () => {
      const audioCache = await caches.open(AUDIO_CACHE);
      const cached = await audioCache.match(cacheKey);
      if (cached) {
        // Handle Range requests for cached media if needed
        const range = request.headers.get("range");
        if (range) {
          const blob = await cached.blob();
          const match = range.match(/bytes=(\d+)-(\d*)/);
          if (match) {
            const start = parseInt(match[1], 10);
            const end = match[2] ? parseInt(match[2], 10) : blob.size - 1;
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
      return fetch(request);
    })());
    return;
  }

  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      let response;
      try {
        response = await fetch(request);
      } catch {
        return (await caches.match("/")) || Response.error();
      }
      try {
        await (await caches.open(CACHE_NAME)).put("/", response.clone());
      } catch (error) {
        console.error("[pwa] Could not cache app page:", error);
      }
      return response;
    })());
    return;
  }

  if (!SHELL_PATHS.has(url.pathname)) return;
  event.respondWith((async () => {
    const cached = await caches.match(request);
    try {
      const response = await fetch(request);
      if (response.ok) {
        try {
          await (await caches.open(CACHE_NAME)).put(request, response.clone());
        } catch (error) {
          console.error("[pwa] Could not cache app asset:", error);
        }
      }
      return response;
    } catch (error) {
      if (cached) return cached;
      throw error;
    }
  })());
});
