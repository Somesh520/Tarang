import { existsSync, readFileSync } from "node:fs";
import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

export interface PlayEvent {
  ts: number;
  id: string;
  title: string;
  artist: string;
  thumbnail: string;
  country: string;
  anonTag: string;
  browser: string;
  os: string;
  device: "Mobile" | "Tablet" | "Desktop";
}

export interface LiveListener {
  name: string;
  song?: string;
  artist?: string;
  jamCode?: string;
  idleSec?: number;
}

const MAX_MEMORY_EVENTS = 3000;
const DATA_DIR = join(process.cwd(), "data");
const ANALYTICS_FILE = join(DATA_DIR, "analytics.jsonl");

let loaded = false;
const events: PlayEvent[] = [];

export function parseUserAgent(uaRaw: string): {
  browser: string;
  os: string;
  device: "Mobile" | "Tablet" | "Desktop";
} {
  const ua = (uaRaw || "").trim();
  if (!ua) return { browser: "Unknown", os: "Unknown", device: "Desktop" };

  let browser = "Other";
  if (/EdgA?|EdgiOS\//i.test(ua)) browser = "Edge";
  else if (/OPR\/|Opera/i.test(ua)) browser = "Opera";
  else if (/SamsungBrowser/i.test(ua)) browser = "Samsung Internet";
  else if (/Brave/i.test(ua)) browser = "Brave";
  else if (/CriOS|Chrome\//i.test(ua) && !/Edg|OPR/i.test(ua)) browser = "Chrome";
  else if (/FxiOS|Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua) && !/Chrome|CriOS|Android/i.test(ua)) browser = "Safari";
  else if (/curl\//i.test(ua)) browser = "curl";
  else if (/AppleWebKit/i.test(ua)) browser = "WebView / Safari";

  let os = "Other";
  if (/iPhone/i.test(ua)) os = "iOS (iPhone)";
  else if (/iPad/i.test(ua)) os = "iPadOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/CrOS/i.test(ua)) os = "ChromeOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  let device: "Mobile" | "Tablet" | "Desktop" = "Desktop";
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) {
    device = "Tablet";
  } else if (/Mobile|iPhone|iPod|Android/i.test(ua)) {
    device = "Mobile";
  }

  return { browser, os, device };
}

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  try {
    if (!existsSync(ANALYTICS_FILE)) return;
    const raw = readFileSync(ANALYTICS_FILE, "utf8");
    const lines = raw.split(/\r?\n/).filter(Boolean);
    const tail = lines.slice(-MAX_MEMORY_EVENTS);
    for (const line of tail) {
      try {
        const parsed = JSON.parse(line) as PlayEvent;
        if (parsed && typeof parsed.ts === "number" && typeof parsed.id === "string") {
          events.push(parsed);
        }
      } catch {
        /* ignore malformed line */
      }
    }
  } catch {
    /* ignore missing/unreadable file */
  }
}

export function recordAnalyticsPlay(input: {
  id: string;
  title: string;
  artist: string;
  thumbnail: string;
  country: string;
  anonTag: string;
  userAgent: string;
}): void {
  ensureLoaded();
  const parsedUa = parseUserAgent(input.userAgent);
  const event: PlayEvent = {
    ts: Date.now(),
    id: input.id,
    title: input.title || input.id,
    artist: input.artist || "",
    thumbnail: input.thumbnail || "",
    country: input.country || "XX",
    anonTag: input.anonTag || "anon",
    browser: parsedUa.browser,
    os: parsedUa.os,
    device: parsedUa.device,
  };

  events.push(event);
  if (events.length > MAX_MEMORY_EVENTS) {
    events.splice(0, events.length - MAX_MEMORY_EVENTS);
  }

  void mkdir(DATA_DIR, { recursive: true })
    .then(() => appendFile(ANALYTICS_FILE, `${JSON.stringify(event)}\n`, "utf8"))
    .catch(() => {
      /* ignore disk write failure */
    });
}

function topCounts(map: Map<string, number>, limit = 8) {
  return [...map.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

export function getAnalyticsSummary(onlineCount: number, liveListeners: LiveListener[] = []) {
  ensureLoaded();
  const now = Date.now();
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const dayTs = startOfDay.getTime();
  const last24hTs = now - 24 * 60 * 60_000;

  let playsToday = 0;
  const uniqueAll = new Set<string>();
  const uniqueToday = new Set<string>();
  const browsers = new Map<string, number>();
  const oses = new Map<string, number>();
  const devices = new Map<string, number>();
  const countries = new Map<string, number>();
  const artists = new Map<string, number>();
  const songs = new Map<string, { id: string; title: string; artist: string; thumbnail: string; count: number; lastTs: number }>();

  // 24 hourly buckets (oldest -> newest)
  const hourly = Array.from({ length: 24 }, (_, idx) => {
    const bucketDate = new Date(now - (23 - idx) * 3_600_000);
    return {
      label: `${String(bucketDate.getHours()).padStart(2, "0")}:00`,
      count: 0,
    };
  });

  for (const e of events) {
    uniqueAll.add(e.anonTag);
    if (e.ts >= dayTs) {
      playsToday++;
      uniqueToday.add(e.anonTag);
    }
    if (e.ts >= last24hTs) {
      const hoursAgo = Math.floor((now - e.ts) / 3_600_000);
      const bucketIdx = 23 - hoursAgo;
      if (bucketIdx >= 0 && bucketIdx < 24) hourly[bucketIdx].count++;
    }

    browsers.set(e.browser, (browsers.get(e.browser) || 0) + 1);
    oses.set(e.os, (oses.get(e.os) || 0) + 1);
    devices.set(e.device, (devices.get(e.device) || 0) + 1);
    countries.set(e.country, (countries.get(e.country) || 0) + 1);
    if (e.artist) {
      const primary = e.artist.split(",")[0]?.trim() || e.artist;
      artists.set(primary, (artists.get(primary) || 0) + 1);
    }

    const s = songs.get(e.id);
    if (s) {
      s.count++;
      if (e.ts > s.lastTs) s.lastTs = e.ts;
    } else {
      songs.set(e.id, {
        id: e.id,
        title: e.title,
        artist: e.artist,
        thumbnail: e.thumbnail,
        count: 1,
        lastTs: e.ts,
      });
    }
  }

  return {
    generatedAt: new Date(now).toISOString(),
    onlineNow: onlineCount,
    totalPlays: events.length,
    playsToday,
    uniqueListeners: uniqueAll.size,
    uniqueToday: uniqueToday.size,
    browsers: topCounts(browsers, 8),
    oses: topCounts(oses, 8),
    devices: topCounts(devices, 4),
    countries: topCounts(countries, 10),
    topArtists: topCounts(artists, 8),
    topSongs: [...songs.values()].sort((a, b) => b.count - a.count).slice(0, 12),
    hourly,
    liveListeners: liveListeners.slice(0, 30),
    recentPlays: events.slice(-80).reverse(),
  };
}

export function renderSomeDashboardHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Tarang · Live Analytics (/some)</title>
  <style>
    :root{
      --bg:#07080a;--panel:#0c0f15;--card:#11141a;--card-2:#171b23;
      --line:rgba(255,255,255,.08);--text:#f5f6f3;--muted:#8e949e;
      --accent:#d9ff4b;--accent-dim:rgba(217,255,75,.12);
    }
    *{box-sizing:border-box}
    body{
      margin:0;background:var(--bg);color:var(--text);
      font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
      padding:18px;min-height:100vh;overflow-x:hidden;
    }
    .wrap{max-width:1180px;margin:0 auto;display:flex;flex-direction:column;gap:16px}
    header{
      display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;
      padding:14px 18px;background:var(--panel);border:1px solid var(--line);border-radius:16px;
    }
    .brand{display:flex;align-items:center;gap:10px}
    .pulse{width:9px;height:9px;border-radius:50%;background:var(--accent);box-shadow:0 0 12px var(--accent)}
    h1{margin:0;font-size:18px;letter-spacing:-.02em}
    .sub{font-size:12px;color:var(--muted)}
    .actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    button,a.btn{
      background:var(--card-2);color:var(--text);border:1px solid var(--line);
      padding:7px 12px;border-radius:10px;font-size:12px;font-weight:600;
      cursor:pointer;text-decoration:none;
    }
    button:hover,a.btn:hover{border-color:rgba(217,255,75,.45)}
    button.active{background:var(--accent);color:#07080a;border-color:var(--accent)}
    .kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
    @media(max-width:820px){.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
    .kpi{
      background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px;
    }
    .kpi .k{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);font-weight:600}
    .kpi .v{font-size:28px;font-weight:800;margin-top:6px;letter-spacing:-.03em}
    .kpi .v.accent{color:var(--accent)}
    .kpi .hint{font-size:11.5px;color:var(--muted);margin-top:4px}
    .grid2{display:grid;grid-template-columns:1.35fr 1fr;gap:14px}
    .grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
    @media(max-width:960px){.grid2,.grid3{grid-template-columns:1fr}}
    .panel{
      background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px;overflow:hidden;
    }
    .panel h2{margin:0 0 12px;font-size:13px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted)}
    .bars{display:flex;flex-direction:column;gap:9px}
    .bar-row{display:flex;flex-direction:column;gap:4px}
    .bar-top{display:flex;justify-content:space-between;font-size:12.5px}
    .bar-top .name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:78%}
    .bar-top .cnt{color:var(--muted);font-variant-numeric:tabular-nums}
    .track{height:6px;background:rgba(255,255,255,.06);border-radius:99px;overflow:hidden}
    .fill{height:100%;background:linear-gradient(90deg,var(--accent),#a3e635);border-radius:99px}
    .hourly{display:flex;align-items:flex-end;gap:4px;height:130px;padding-top:10px}
    .hcol{flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;height:100%;justify-content:flex-end}
    .hbar{width:100%;min-height:2px;background:var(--accent);border-radius:4px 4px 1px 1px;opacity:.88}
    .hlbl{font-size:9px;color:var(--muted);writing-mode:horizontal-tb}
    .song-list{display:flex;flex-direction:column;gap:8px}
    .song{display:flex;align-items:center;gap:10px;padding:6px 8px;border-radius:10px;background:var(--panel);border:1px solid rgba(255,255,255,.04)}
    .song img{width:36px;height:36px;border-radius:8px;object-fit:cover;flex:none;background:var(--card-2)}
    .song .meta{min-width:0;flex:1}
    .song .t{font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .song .a{font-size:11.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .song .c{font-size:12px;font-weight:700;color:var(--accent);padding:3px 8px;border-radius:99px;background:var(--accent-dim)}
    .table-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px}
    input.search{
      background:var(--panel);border:1px solid var(--line);color:var(--text);
      padding:7px 11px;border-radius:10px;font-size:12.5px;min-width:220px;outline:none;
    }
    input.search:focus{border-color:rgba(217,255,75,.5)}
    .table-wrap{overflow-x:auto}
    table{width:100%;border-collapse:collapse;font-size:12.5px}
    th,td{text-align:left;padding:9px 10px;border-bottom:1px solid rgba(255,255,255,.05);white-space:nowrap}
    th{font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
    td.songcell{max-width:260px;overflow:hidden;text-overflow:ellipsis}
    .pill{display:inline-block;padding:2px 8px;border-radius:99px;background:var(--card-2);border:1px solid var(--line);font-size:11px}
    .pill.lime{background:var(--accent-dim);color:var(--accent);border-color:rgba(217,255,75,.28)}
    .empty{color:var(--muted);font-size:12.5px;padding:10px 0}
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div class="brand">
        <span class="pulse"></span>
        <div>
          <h1>Tarang Live Analytics</h1>
          <div class="sub" id="updated">Loading /api/some…</div>
        </div>
      </div>
      <div class="actions">
        <button id="toggleAuto" class="active">Auto 5s</button>
        <button id="refreshBtn">Refresh</button>
        <a class="btn" href="/api/some" target="_blank">JSON</a>
        <a class="btn" href="/">← App</a>
      </div>
    </header>

    <div class="kpis">
      <div class="kpi"><div class="k">Online Now</div><div class="v accent" id="kOnline">0</div><div class="hint">Active sessions</div></div>
      <div class="kpi"><div class="k">Plays Today</div><div class="v" id="kToday">0</div><div class="hint" id="kTodayU">0 unique</div></div>
      <div class="kpi"><div class="k">Total Plays</div><div class="v" id="kTotal">0</div><div class="hint">Recent history (max 3k)</div></div>
      <div class="kpi"><div class="k">Unique Listeners</div><div class="v" id="kUnique">0</div><div class="hint">Daily hashed tags</div></div>
    </div>

    <div class="grid2">
      <div class="panel">
        <h2>Last 24 Hours · Plays / Hour</h2>
        <div class="hourly" id="hourlyChart"></div>
      </div>
      <div class="panel">
        <h2>Top Songs</h2>
        <div class="song-list" id="topSongs"></div>
      </div>
    </div>

    <div class="grid3">
      <div class="panel"><h2>Browsers</h2><div class="bars" id="browsers"></div></div>
      <div class="panel"><h2>OS & Devices</h2><div class="bars" id="oses"></div></div>
      <div class="panel"><h2>Countries & Top Artists</h2><div class="bars" id="countries"></div></div>
    </div>

    <div class="panel" id="livePanel" style="display:none">
      <h2>Active Listeners Right Now</h2>
      <div class="song-list" id="liveListeners"></div>
    </div>

    <div class="panel">
      <div class="table-head">
        <h2 style="margin:0">Recent Real Plays (Browser · Song · Time)</h2>
        <input class="search" id="filter" placeholder="Filter song, browser, OS, country…" />
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>Song</th>
              <th>Artist</th>
              <th>Browser</th>
              <th>OS / Device</th>
              <th>Country</th>
              <th>User</th>
            </tr>
          </thead>
          <tbody id="recentBody"></tbody>
        </table>
      </div>
    </div>
  </div>

  <script>
    let auto = true;
    let lastData = null;

    function esc(s) {
      return String(s || "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
    }
    function relTime(ts) {
      const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
      if (s < 10) return "just now";
      if (s < 60) return s + "s ago";
      if (s < 3600) return Math.floor(s / 60) + "m ago";
      if (s < 86400) return Math.floor(s / 3600) + "h ago";
      return Math.floor(s / 86400) + "d ago";
    }
    function fmtTime(ts) {
      return new Date(ts).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    }
    function renderBars(elId, items, total) {
      const el = document.getElementById(elId);
      if (!items || !items.length) { el.innerHTML = '<div class="empty">No data yet</div>'; return; }
      const max = Math.max(1, ...items.map((i) => i.count));
      el.innerHTML = items.map((i) => {
        const pct = total ? Math.round((i.count / total) * 100) : 0;
        const w = Math.max(3, Math.round((i.count / max) * 100));
        return '<div class="bar-row"><div class="bar-top"><span class="name">' + esc(i.name) + '</span><span class="cnt">' + i.count + ' (' + pct + '%)</span></div><div class="track"><div class="fill" style="width:' + w + '%"></div></div></div>';
      }).join("");
    }
    function renderRecent() {
      if (!lastData) return;
      const q = (document.getElementById("filter").value || "").trim().toLowerCase();
      const rows = (lastData.recentPlays || []).filter((r) => {
        if (!q) return true;
        return (r.title + " " + r.artist + " " + r.browser + " " + r.os + " " + r.device + " " + r.country + " " + r.anonTag).toLowerCase().includes(q);
      });
      const body = document.getElementById("recentBody");
      if (!rows.length) {
        body.innerHTML = '<tr><td colspan="7" class="empty">No matching plays yet</td></tr>';
        return;
      }
      body.innerHTML = rows.map((r) =>
        '<tr>' +
          '<td title="' + esc(fmtTime(r.ts)) + '">' + esc(fmtTime(r.ts)) + ' <span style="color:#8e949e">(' + esc(relTime(r.ts)) + ')</span></td>' +
          '<td class="songcell"><strong>' + esc(r.title) + '</strong></td>' +
          '<td class="songcell" style="color:#8e949e">' + esc(r.artist || "—") + '</td>' +
          '<td><span class="pill lime">' + esc(r.browser) + '</span></td>' +
          '<td><span class="pill">' + esc(r.os) + ' · ' + esc(r.device) + '</span></td>' +
          '<td>' + esc(r.country) + '</td>' +
          '<td style="color:#8e949e">#' + esc(r.anonTag) + '</td>' +
        '</tr>'
      ).join("");
    }
    function render(d) {
      lastData = d;
      document.getElementById("updated").textContent = "Updated " + new Date(d.generatedAt).toLocaleTimeString() + " · /api/some";
      document.getElementById("kOnline").textContent = d.onlineNow ?? 0;
      document.getElementById("kToday").textContent = d.playsToday ?? 0;
      document.getElementById("kTodayU").textContent = (d.uniqueToday ?? 0) + " unique today";
      document.getElementById("kTotal").textContent = d.totalPlays ?? 0;
      document.getElementById("kUnique").textContent = d.uniqueListeners ?? 0;

      const hEl = document.getElementById("hourlyChart");
      const maxH = Math.max(1, ...(d.hourly || []).map((h) => h.count));
      hEl.innerHTML = (d.hourly || []).map((h, i) => {
        const pct = Math.max(2, Math.round((h.count / maxH) * 100));
        const showLbl = i % 4 === 0 || i === 23;
        return '<div class="hcol" title="' + esc(h.label) + ': ' + h.count + ' plays"><div class="hbar" style="height:' + (h.count ? pct : 2) + '%;opacity:' + (h.count ? 0.92 : 0.16) + '"></div><div class="hlbl">' + (showLbl ? esc(h.label.slice(0,2)) : "&nbsp;") + '</div></div>';
      }).join("");

      const sEl = document.getElementById("topSongs");
      sEl.innerHTML = (d.topSongs || []).length
        ? d.topSongs.slice(0, 6).map((s) =>
            '<div class="song">' +
              '<img src="' + esc(s.thumbnail || "/icons/icon-192.png") + '" onerror="this.style.opacity=0" />' +
              '<div class="meta"><div class="t">' + esc(s.title) + '</div><div class="a">' + esc(s.artist || "Unknown") + '</div></div>' +
              '<div class="c">' + s.count + '</div>' +
            '</div>'
          ).join("")
        : '<div class="empty">Play a song to start collecting analytics.</div>';

      renderBars("browsers", d.browsers, d.totalPlays);
      renderBars("oses", d.oses, d.totalPlays);
      renderBars("countries", [...(d.countries || []).slice(0, 4), ...(d.topArtists || []).slice(0, 4)], d.totalPlays);

      const livePanel = document.getElementById("livePanel");
      const liveEl = document.getElementById("liveListeners");
      if ((d.liveListeners || []).length) {
        livePanel.style.display = "block";
        liveEl.innerHTML = d.liveListeners.map((u) =>
          '<div class="song"><div class="meta"><div class="t">' + esc(u.name) + (u.jamCode ? ' <span class="pill lime">JAM ' + esc(u.jamCode) + '</span>' : '') + '</div><div class="a">' + esc(u.song ? u.song + (u.artist ? " · " + u.artist : "") : "Browsing") + '</div></div><div class="pill">' + esc((u.idleSec || 0) + "s ago") + '</div></div>'
        ).join("");
      } else {
        livePanel.style.display = "none";
      }

      renderRecent();
    }
    async function load() {
      try {
        const res = await fetch("/api/some", { cache: "no-store" });
        if (!res.ok) return;
        render(await res.json());
      } catch {}
    }
    document.getElementById("filter").addEventListener("input", renderRecent);
    document.getElementById("refreshBtn").addEventListener("click", load);
    document.getElementById("toggleAuto").addEventListener("click", (e) => {
      auto = !auto;
      e.target.classList.toggle("active", auto);
      e.target.textContent = auto ? "Auto 5s" : "Paused";
    });
    load();
    setInterval(() => { if (auto) load(); }, 5000);
  </script>
</body>
</html>`;
}
