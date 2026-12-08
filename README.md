# Tarang

<p align="center">
  <strong>Fast, ad-free web music player &amp; PWA with 320 kbps audio streaming, live synced lyrics, offline downloads, and synchronized Jam rooms.</strong>
</p>

<p align="center">
  <a href="https://tarang.somesh.tech"><strong>Live App &rarr; tarang.somesh.tech</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="#system-architecture">Architecture</a>
  &nbsp;&middot;&nbsp;
  <a href="#deployment">Deployment</a>
  &nbsp;&middot;&nbsp;
  <a href="#api-reference">API Reference</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-16.4-black?logo=next.js" alt="Next.js" />
  <img src="https://img.shields.io/badge/React-19-149eca?logo=react" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Audio-320kbps%20AAC%20%2B%20Opus-d9ff4b?labelColor=111" alt="320kbps Audio" />
  <img src="https://img.shields.io/badge/PWA-Offline%20Ready-0b0d10" alt="PWA" />
</p>

---

## Overview

**Tarang** is a lightweight, full-stack music streaming application built on **Next.js App Router + a custom Node streaming backend**. It pairs curated studio catalog metadata & **320 kbps AAC** primary streams from JioSaavn with automatic **YouTube (InnerTube + `yt-dlp`)** fallback, a **256 KB RAM head cache** for sub-millisecond cold starts, real-time word-synced lyrics, and SSE-powered collaborative **Jam** rooms.

### Key Features

- **320 kbps AAC + Automatic Failover** — Streams `jsv_*` catalog tracks at `320 kbps AAC` (`audio/mp4`) with `96 kbps` Data Saver support and transparent mid-stream failover to YouTube (`Opus 251` / `AAC 140`) if a CDN refuses or times out.
- **Frosted Glass Now Playing & Synced Lyrics** — Centered liquid-glass full-screen player with a top-right **Lyrics** toggle, word-level timing highlight, interactive tap-to-seek lines, and per-track sync offset controls (`-0.5s` / `+0.5s`).
- **Range Proxy & 24 MB RAM Head Cache** — Proxies upstream byte ranges cleanly and holds the first `256 KB` of recently played/pre-warmed tracks in an in-memory LRU cache (`HIT-RAM` / `HIT-RAM-PIPE`).
- **Dynamic Radio & Local Taste Engine** — Region-aware home shelves (`IN` curated charts + international regional charts), JioSaavn entity radio recommendations (`/api/related`), infinite autoplay queue continuation, Listening Journal, and auto-built personal mixes (*On Repeat*, *Top Artists*).
- **Offline PWA Downloads** — 1 MB chunked background downloads stored via Service Worker cache (`public/sw.js`) for offline playback on desktop and mobile.
- **Tarang Jam (Live Listening Rooms)** — Shareable room codes with host/guest sync over Server-Sent Events (`/api/jam/events`) and latency-compensated playback drift correction.

---

## System Architecture

```mermaid
flowchart TB
    subgraph Client["Client (Next.js 16 + React 19 + PWA)"]
        UI["UI Views &amp; Frosted Glass Player"]
        Ctx["TarangContext (Dual Audio Pool + Local Taste Engine)"]
        SW["Service Worker (public/sw.js offline cache)"]
        UI --> Ctx
        Ctx <--> SW
    end

    subgraph Server["Custom Node Server (server/node.ts &amp; server/handler.ts)"]
        Next["Next.js App Router Handler"]
        API["REST &amp; Stream API (/api/*)"]
        RAM["Stream Proxy &amp; 24 MB RAM Head Cache (stream.ts)"]
        Res["Unified Resolver &amp; Fallback Router (resolver.ts)"]
        Jam["SSE Jam Rooms (jam.ts)"]
        Lyr["Lyrics Aggregator (lyrics.ts)"]
        API --> RAM
        API --> Res
        API --> Jam
        API --> Lyr
    end

    subgraph Sources["Upstream Media &amp; Metadata Providers"]
        Saavn["JioSaavn API &amp; WebRadio<br/>(Catalog, Charts, 320 kbps AAC CDN)"]
        YT["YouTube InnerTube visionOS<br/>+ yt-dlp Fallback (Opus / M4A)"]
        LRCLIB["LRCLIB &amp; lyrics.ovh<br/>(Synced LRC + Plain Lyrics)"]
    end

    Client -- "HTTP / Range / SSE" --> Server
    Res -- "Primary (jsv_*)" --> Saavn
    Res -- "Fallback / International" --> YT
    RAM -- "Byte-Range Upstream Fetch" --> Saavn
    RAM -- "Byte-Range Upstream Fetch" --> YT
    Lyr --> LRCLIB
```

### How Audio Resolution & Streaming Work

1. **Track Lookup & Metadata (`server/saavn.ts`, `server/youtube.ts`)**: Search and India home charts pull studio titles, artists, exact durations, and `500x500` covers from JioSaavn (`jsv_*` IDs), while non-`IN` regions and overflow queries merge YouTube Music charts/results cleanly.
2. **Primary Resolution (`server/resolver.ts`)**: `jsv_*` tracks request `320 kbps` streams via `song.generateAuthToken` -> `aac.saavncdn.com` (`96 kbps` when `quality=data`).
3. **Seamless Failover (`server/stream.ts`)**: If JioSaavn is unavailable or returns a non-2xx/206 response during cold-start pre-warm or playback, `invalidate(..., true)` flags the track and retries immediately onto `resolveSaavnToYoutubeId()` -> direct InnerTube visionOS -> `yt-dlp` fallback.
4. **Zero-Stutter Ping-Pong Audio Pool (`src/context/TarangContext.tsx`)**: Dual `<audio>` slots release the outgoing track immediately on skip while maintaining lockscreen `MediaSession` stability.

---

## Local Development

### Prerequisites

- **Node.js 22+** (tested on Node 24/25)
- **`yt-dlp`** + JS runtime (`node` / `deno` / `bun`) in `PATH` for YouTube fallback resolution

### Quick Start

```bash
# 1. Install dependencies
npm ci

# 2. Run in development mode (Next.js dev + Node streaming server)
npm run dev

# 3. Verify lint, types, and production build
npm run lint
npx tsc --noEmit
npm run build

# 4. Start production server
npm start
```

By default the server binds to `http://127.0.0.1:3000` (override with `PORT` and `HOST`).

### Environment Variables

| Variable | Purpose | Default |
|---|---|---|
| `PORT` / `HOST` | HTTP listen port and host | `3000` / `0.0.0.0` (or Node server default) |
| `TARANG_NEXT_DEV` | Set to `1` to run Next.js in dev mode | `0` |
| `DIRECT_STREAM` / `DIRECT_ONLY` | Toggle direct InnerTube visionOS client or disable `yt-dlp` fallback | Enabled (`fallback on`) |
| `YT_DLP_PATH` / `YT_JS_RUNTIME` | Custom `yt-dlp` binary path & JS challenge runtime | Auto-detected from `PATH` |
| `YT_COOKIES` / `YT_COOKIES_FROM_BROWSER` | Optional cookie file or browser profile for YouTube fallback | Unset |
| `YT_PLAYER_CLIENTS` / `YT_ATTEMPT_TIMEOUT_MS` | Override `yt-dlp` client attempts & timeout budget | `25000` ms |
| `YT_GLOBAL_RPM` / `YT_GLOBAL_RPH` | Global resolve rate caps per minute/hour | `90` / `1200` |
| `YT_PREWARM` | Set to `0` to disable background head-cache prewarming | Enabled |
| `FEEDBACK_WEBHOOK_URL` / `FEEDBACK_ADMIN_KEY` | Discord webhook notifications & feedback admin key | Optional |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Optional Razorpay support/donation checkout keys | Optional |

---

## Deployment

Tarang supports both **GitHub Actions + Self-Hosted Edge Tunnel** (used for live production at [tarang.somesh.tech](https://tarang.somesh.tech)) and **Docker**.

### Production Pipeline (`.github/workflows/deploy.yml`)

```mermaid
flowchart LR
    Push["git push main"] --> CI["GitHub Actions: lint + tsc + next build"]
    CI --> Artifact["Package .next bundle"]
    Artifact --> Tailscale["Tailscale Mesh VPN + SSH"]
    Tailscale --> PM2["Self-Hosted Node + PM2 Restart"]
    PM2 --> Tunnel["cloudflared Tunnel"]
    Tunnel --> CF["Cloudflare Edge + Maintenance Worker (cloudflare/maintenance-worker.js)"]
    CF --> Live["https://tarang.somesh.tech"]
    CI -. "Pass / Fail Alerts" .-> Discord["Discord Webhook"]
```

- **CI Verification (`.github/workflows/deploy.yml`)**: Every push to `main` (excluding `*.md` and `*.mp4`) runs `npm run lint`, `npx tsc --noEmit`, and `npm run build`, packages `.next`, syncs to the host over Tailscale + `rsync`, restarts `pm2 restart tarang`, and verifies both local `/api/health` and `https://tarang.somesh.tech/api/health`.
- **Edge Failover (`cloudflare/maintenance-worker.js`)**: An optional Cloudflare Worker attached to `tarang.somesh.tech/*` catches origin downtime (`502/503/521/522/524/530`) and serves a branded auto-reconnecting Maintenance Screen instead of raw gateway errors.
- **Uptime Checks (`.github/workflows/uptime.yml`)**: Scheduled availability monitoring for the live endpoint.

### Docker (`Dockerfile`)

The included `Dockerfile` packages a **Bun + `yt-dlp` + `ffmpeg`** container serving the backend entrypoint on port `8080`:

```bash
docker build -t tarang .
docker run -p 8080:8080 --env PORT=8080 tarang
```

For the full Next.js + streaming Node server in one container or VM/VPS, install Node 22+, `yt-dlp`, and `ffmpeg`, run `npm ci && npm run build`, and launch `NODE_ENV=production node server/node.ts` behind PM2 or systemd + Nginx / Cloudflare Tunnel.

---

## Project Structure

```text
Tarang/
├── server/
│   ├── node.ts               # Combined Next.js + API/Stream HTTP server
│   ├── handler.ts            # Route dispatcher, rate limiting, country detection, prewarm
│   ├── saavn.ts              # JioSaavn catalog, curated playlists, WebRadio & 320k auth URLs
│   ├── resolver.ts           # Unified resolver (JioSaavn 320k -> InnerTube -> yt-dlp fallback)
│   ├── innertube-player.ts   # Direct YouTube visionOS client resolver
│   ├── stream.ts             # Byte-range HTTP proxy + 24 MB LRU 256 KB audio head cache
│   ├── lyrics.ts             # LRCLIB + lyrics.ovh synced/plain lyrics fetcher
│   ├── jam.ts                # Synchronized listening room state + SSE hub
│   ├── cache.ts              # Generic TTL LRU cache utility
│   └── youtube.ts            # YouTube Music search, regional charts & mix recommendations
├── src/
│   ├── app/                  # App Router pages (/, /author, /feedback, /support) & styles
│   ├── components/           # PlayerBar, LyricsStage, Topbar, Sidebar, Views, Modals
│   ├── context/              # TarangContext (dual audio pool, queue, offline, Jam client)
│   └── lib/                  # API client, offline cache helpers, local taste engine, types
├── public/
│   ├── sw.js                 # Service Worker (app shell + offline audio caching)
│   └── manifest.webmanifest  # PWA manifest & icons
├── cloudflare/
│   └── maintenance-worker.js # Edge failover maintenance page worker
├── .github/workflows/        # Automated lint/typecheck/build + PM2 deploy & uptime monitor
└── Dockerfile                # Container build with Bun, ffmpeg, and yt-dlp
```

---

## API Reference

| Endpoint | Method | Description |
|---|---|---|
| `/api/health` | `GET` | Server health, active resolver mode, RAM head cache stats, uptime |
| `/api/home` | `GET` | Country-aware (`country`, `limit`) home discovery shelves |
| `/api/search` | `GET` | Studio song search (`q`, `limit`) with JioSaavn primary + YouTube fallback |
| `/api/related` | `GET` | Song radio / Up Next recommendations (`id`, `limit`) |
| `/api/track` | `GET` | Track metadata + resolved bitrate/codec/source quality info (`id`, `quality`) |
| `/api/stream` | `GET` / `HEAD` | Range-capable audio stream proxy (`id`, `quality=hifi\|data\|aac`) |
| `/api/lyrics` | `GET` | Time-synced LRC & plain lyrics lookup (`id`, `title`, `artist`, `duration`) |
| `/api/jam/create` | `POST` | Create a synchronized Jam listening room |
| `/api/jam/join` | `POST` | Join an existing Jam room by code |
| `/api/jam/events` | `GET` | Server-Sent Events stream for real-time Jam room state sync |
| `/api/feedback` | `POST` | Submit feature suggestions or bug reports |

---

## Graftcode Integration

Tarang includes a **Graftcode Receiver** in [`graft/src/TarangService.ts`](graft/src/TarangService.ts) that exposes core music methods (`search`, `getLyrics`, `pingPresence`, `leavePresence`, `getLounge`, `sendChat`, `getJamRoom`) as plain public TypeScript methods — without hand-written REST controllers or HTTP clients.

```bash
# 1. Build the Graftcode Receiver module
npm run graft:build

# 2. Launch Graftcode Gateway (gg) to expose TarangService via Hypertube, Vision & MCP
npm run graft:gateway
```

Once `gg` is running, any supported frontend or backend app (TypeScript, Python, Rust, .NET, Java) can install the generated `@graft/tarang-receiver` package from the Gateway registry and invoke Tarang methods as if they were local functions.

---

## Author

Built by **Somesh Tiwari** — [tarang.somesh.tech](https://tarang.somesh.tech)
