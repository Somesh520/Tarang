const CACHE_NAME = "tarang-shell-v19";
const AUDIO_CACHE = "tarang-audio-v1";
const MAINTENANCE_URL = "/maintenance.html";
const APP_SHELL = [
  "/",
  MAINTENANCE_URL,
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
];
const SHELL_PATHS = new Set(APP_SHELL);
const GATEWAY_ERRORS = new Set([502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 530]);
const FALLBACK_MAINTENANCE_HTML =
  '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tarang · Maintenance</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#08090a;color:#f4f5f2;font-family:-apple-system,BlinkMacSystemFont,sans-serif;text-align:center;padding:24px}.c{max-width:420px;background:#12151a;border:1px solid rgba(255,255,255,.1);border-radius:20px;padding:28px}h1{margin:0 0 10px;font-size:22px}p{color:#8b9099;font-size:14px;line-height:1.5;margin:0 0 20px}button{background:#d9ff4b;color:#090b06;border:0;border-radius:999px;padding:10px 20px;font-weight:700;cursor:pointer}</style></head><body><div class="c"><h1>Tarang is under maintenance</h1><p>Our streaming server is restarting right now. Reconnecting automatically…</p><button onclick="location.reload()">Try Again</button></div><script>setInterval(function(){fetch("/api/health",{cache:"no-store"}).then(function(r){if(r.ok)location.replace("/")}).catch(function(){})},5000)</script></body></html>';

async function maintenanceResponse() {
  const cached = await caches.match(MAINTENANCE_URL);
  if (cached) {
    return new Response(cached.body, {
      status: 503,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Retry-After": "10",
      },
    });
  }
  return new Response(FALLBACK_MAINTENANCE_HTML, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Retry-After": "10",
    },
  });
}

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

  // Audio streams: bypass SW for prefetch requests so background pre-staging hits network directly;
  // check offline cache first for normal playback.
  if (url.pathname === "/api/stream") {
    if (url.searchParams.get("prefetch") === "1") return;
    const videoId = url.searchParams.get("id");
    if (!videoId) return;
    const cacheKey = `/offline-audio/${encodeURIComponent(videoId)}`;
    event.respondWith((async () => {
      const audioCache = await caches.open(AUDIO_CACHE);
      const cached = await audioCache.match(cacheKey);
      if (cached) {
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
  if (url.pathname === "/instagram" || url.pathname.startsWith("/instagram/")) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      let response;
      try {
        response = await fetch(request, { cache: "no-cache" });
      } catch {
        return await maintenanceResponse();
      }
      if (GATEWAY_ERRORS.has(response.status) || response.status >= 520) {
        return await maintenanceResponse();
      }
      if (response.ok) {
        try {
          await (await caches.open(CACHE_NAME)).put("/", response.clone());
        } catch {
          /* ignore */
        }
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
