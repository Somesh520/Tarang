/**
 * Cloudflare Worker (Optional Edge Failover for tarang.somesh.tech/*)
 *
 * Attach this Worker to route `tarang.somesh.tech/*` in the Cloudflare Dashboard
 * so that even when the origin tablet/cloudflared tunnel is completely offline
 * (Cloudflare 502 / 503 / 521 / 522 / 524 / 530), first-time HTML visitors see
 * Tarang's Maintenance Screen instead of Cloudflare's default "Bad gateway" page.
 */

const MAINTENANCE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="theme-color" content="#08090a" />
  <title>Tarang · Under Maintenance</title>
  <style>
    :root{--bg:#08090a;--line:rgba(255,255,255,.085);--text:#f4f5f2;--muted:#8b9099;--accent:#d9ff4b;--accent-dim:rgba(217,255,75,.14)}
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;min-height:100%;background:radial-gradient(620px 360px at 50% -10%,rgba(217,255,75,.12),transparent 65%),var(--bg);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
    body{display:flex;align-items:center;justify-content:center;padding:24px}
    .panel{width:100%;max-width:460px;background:linear-gradient(180deg,rgba(23,27,33,.92),rgba(14,17,21,.96));border:1px solid var(--line);border-radius:22px;padding:32px 28px;box-shadow:0 24px 70px rgba(0,0,0,.55);text-align:center}
    .brand{display:inline-flex;align-items:center;gap:10px;font-weight:700;font-size:16px;letter-spacing:-.02em;margin-bottom:24px}
    .eq{width:34px;height:34px;border-radius:10px;background:var(--accent-dim);border:1px solid rgba(217,255,75,.28);display:inline-flex;align-items:flex-end;justify-content:center;gap:3px;padding:8px 7px}
    .bar{width:3px;border-radius:99px;background:var(--accent);animation:bounce 1.15s ease-in-out infinite}
    .bar:nth-child(1){height:8px;animation-delay:0s}.bar:nth-child(2){height:15px;animation-delay:.18s}.bar:nth-child(3){height:11px;animation-delay:.34s}.bar:nth-child(4){height:17px;animation-delay:.5s}
    @keyframes bounce{0%,100%{transform:scaleY(.45);opacity:.65}50%{transform:scaleY(1);opacity:1}}
    .pill{display:inline-flex;align-items:center;gap:8px;padding:6px 12px;border-radius:999px;background:rgba(255,255,255,.04);border:1px solid var(--line);font-size:12px;font-weight:600;color:var(--muted);margin-bottom:16px}
    .dot{width:8px;height:8px;border-radius:50%;background:var(--accent);box-shadow:0 0 10px var(--accent);animation:pulse 1.6s ease-in-out infinite}
    @keyframes pulse{0%,100%{opacity:.45;transform:scale(.9)}50%{opacity:1;transform:scale(1.1)}}
    h1{margin:0 0 10px;font-size:25px;line-height:1.22;letter-spacing:-.025em;font-weight:700}
    p{margin:0 0 24px;font-size:14.5px;line-height:1.6;color:var(--muted)}
    button{appearance:none;border:0;border-radius:999px;padding:11px 20px;font-size:14px;font-weight:650;cursor:pointer;background:var(--accent);color:#090b06}
    .status{margin-top:20px;font-size:12.5px;color:var(--muted)}
  </style>
</head>
<body>
  <main class="panel">
    <div class="brand"><span class="eq"><span class="bar"></span><span class="bar"></span><span class="bar"></span><span class="bar"></span></span><span>Tarang</span></div>
    <div class="pill"><span class="dot"></span>Maintenance Mode</div>
    <h1>We&rsquo;re tuning the stream.</h1>
    <p>Tarang&rsquo;s server is restarting or temporarily unreachable right now. We&rsquo;ll reconnect automatically as soon as it&rsquo;s back.</p>
    <button onclick="location.reload()">Try Again</button>
    <div class="status" id="s">Auto-checking every 5 seconds…</div>
  </main>
  <script>
    setInterval(async () => {
      try {
        const r = await fetch("/api/health?_=" + Date.now(), { cache: "no-store" });
        if (r.ok) { const d = await r.json(); if (d && d.ok !== false) location.replace("/"); }
      } catch {}
    }, 5000);
  </script>
</body>
</html>`;

const ORIGIN_GATEWAY_ERRORS = new Set([502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 530]);

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const accept = request.headers.get("accept") || "";
    const isHtmlPage = request.method === "GET" && accept.includes("text/html") && !url.pathname.startsWith("/api/");

    try {
      const response = await fetch(request);
      if (isHtmlPage && ORIGIN_GATEWAY_ERRORS.has(response.status)) {
        return new Response(MAINTENANCE_HTML, {
          status: 503,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store, max-age=0",
            "Retry-After": "10",
          },
        });
      }
      return response;
    } catch {
      if (isHtmlPage) {
        return new Response(MAINTENANCE_HTML, {
          status: 503,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store, max-age=0",
            "Retry-After": "10",
          },
        });
      }
      return new Response(JSON.stringify({ error: "MAINTENANCE", message: "Tarang server is temporarily unavailable." }), {
        status: 503,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "10" },
      });
    }
  },
};
