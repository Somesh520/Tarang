/**
 * Tarang Tablet Ops — Lightweight Discord Bot for PM2 & Health Diagnostics.
 *
 * Zero external dependencies: uses Node 22+ built-in WebSocket + fetch to connect
 * to the Discord Gateway, survive Wi-Fi drops with auto-reconnect, diagnose
 * local/tunnel/PM2 issues, and run allowlisted PM2 recovery commands.
 *
 * Required env:
 *   DISCORD_BOT_TOKEN       Bot token from Discord Developer Portal (Message Content Intent enabled)
 *   DISCORD_ADMIN_USER_ID   Comma-separated Discord user IDs allowed to run commands
 * Optional env:
 *   DISCORD_OPS_CHANNEL_ID  Channel ID for ops commands & back-online alerts
 *   TARANG_PM2_NAME         PM2 process name (default: "tarang")
 *   TARANG_LOCAL_URL        Local health URL (default: "http://127.0.0.1:3000/api/health")
 *   TARANG_PUBLIC_URL       Public health URL (default: "https://tarang.somesh.tech/api/health")
 */

import { execFile } from "node:child_process";
import dns from "node:dns/promises";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

function loadDotEnv(): void {
  const candidates = [
    path.resolve(import.meta.dirname || process.cwd(), "..", ".env"),
    path.resolve(process.cwd(), ".env"),
  ];
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
      for (const raw of lines) {
        const line = raw.trim();
        if (!line || line.startsWith("#")) continue;
        const eq = line.indexOf("=");
        if (eq <= 0) continue;
        const key = line.slice(0, eq).trim();
        let val = line.slice(eq + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (key && !process.env[key]) process.env[key] = val;
      }
      break;
    } catch {}
  }
}

loadDotEnv();

const execFileAsync = promisify(execFile);

const BOT_TOKEN = (process.env.DISCORD_BOT_TOKEN || "").trim();
const ADMIN_IDS = new Set(
  (process.env.DISCORD_ADMIN_USER_ID || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);
const ADMIN_USERNAMES = new Set(
  (process.env.DISCORD_ADMIN_USERNAME || "")
    .split(",")
    .map((s) => s.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean),
);
const OPS_CHANNEL_ID = (process.env.DISCORD_OPS_CHANNEL_ID || "").trim();
const PM2_APP = (process.env.TARANG_PM2_NAME || "tarang").trim();
const LOCAL_HEALTH_URL = (process.env.TARANG_LOCAL_URL || "http://127.0.0.1:3000/api/health").trim();
const PUBLIC_HEALTH_URL = (process.env.TARANG_PUBLIC_URL || "https://tarang.somesh.tech/api/health").trim();

const DISCORD_API = "https://discord.com/api/v10";
const GATEWAY_URL = "wss://gateway.discord.gg/?v=10&encoding=json";

if (!BOT_TOKEN) {
  console.error("[discord-ops] Missing DISCORD_BOT_TOKEN in environment. Exiting.");
  process.exit(1);
}
if (ADMIN_IDS.size === 0 && ADMIN_USERNAMES.size === 0) {
  console.error("[discord-ops] Missing DISCORD_ADMIN_USER_ID or DISCORD_ADMIN_USERNAME in environment (required for security). Exiting.");
  process.exit(1);
}

interface Pm2Proc {
  name?: string;
  pid?: number;
  pm2_env?: {
    status?: string;
    restart_time?: number;
    pm_uptime?: number;
  };
  monit?: {
    memory?: number;
    cpu?: number;
  };
}

async function runCmd(bin: string, args: string[], timeoutMs = 15_000): Promise<{ ok: boolean; out: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024,
      env: process.env,
    });
    return { ok: true, out: `${stdout || ""}\n${stderr || ""}`.trim() };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    const combined = `${e.stdout || ""}\n${e.stderr || ""}\n${e.message || ""}`.trim();
    return { ok: false, out: combined };
  }
}

async function probeUrl(url: string): Promise<{ ok: boolean; status: number; ms: number; body?: Record<string, unknown> }> {
  const started = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    const ms = Date.now() - started;
    let body: Record<string, unknown> | undefined;
    try {
      body = (await res.json()) as Record<string, unknown>;
    } catch {}
    return { ok: res.ok, status: res.status, ms, body };
  } catch {
    return { ok: false, status: 0, ms: Date.now() - started };
  }
}

function fmtMb(bytes = 0): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

function fmtUptime(msSinceEpoch?: number): string {
  if (!msSinceEpoch) return "—";
  const sec = Math.max(0, Math.floor((Date.now() - msSinceEpoch) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function getNetworkIps(): string[] {
  const nets = os.networkInterfaces();
  const ips: string[] = [];
  for (const [iface, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    for (const a of addrs) {
      if (!a.internal && a.family === "IPv4") {
        ips.push(`${iface}: ${a.address}`);
      }
    }
  }
  return ips;
}

async function toggleTabletWifi(): Promise<{ ok: boolean; out: string }> {
  const direct = await runCmd("sh", ["-c", "svc wifi disable && sleep 2 && svc wifi enable"], 15_000);
  if (direct.ok) return direct;
  return runCmd("su", ["-c", "svc wifi disable && sleep 2 && svc wifi enable"], 15_000);
}

async function buildDiagnostics(): Promise<string> {
  const [pm2Res, localHealth, publicHealth] = await Promise.all([
    runCmd("pm2", ["jlist"]),
    probeUrl(LOCAL_HEALTH_URL),
    probeUrl(PUBLIC_HEALTH_URL),
  ]);

  let procs: Pm2Proc[] = [];
  if (pm2Res.ok) {
    try {
      procs = JSON.parse(pm2Res.out) as Pm2Proc[];
    } catch {}
  }

  const targetProc = procs.find((p) => p.name === PM2_APP);
  const issues: string[] = [];

  if (!pm2Res.ok) {
    issues.push("PM2 daemon not reachable (`pm2 jlist` failed). Try `!resurrect`.");
  } else if (!targetProc) {
    issues.push(`PM2 process \`${PM2_APP}\` is missing. Try \`!resurrect\` or \`!restart\`.`);
  } else if (targetProc.pm2_env?.status !== "online") {
    issues.push(`PM2 \`${PM2_APP}\` status is \`${targetProc.pm2_env?.status}\`. Try \`!restart\` or check \`!logs\`.`);
  }

  if (!localHealth.ok) {
    issues.push(`Local server (${LOCAL_HEALTH_URL}) is unreachable (HTTP ${localHealth.status}).`);
  }
  if (localHealth.ok && !publicHealth.ok) {
    issues.push(`Local server is UP, but public URL (${PUBLIC_HEALTH_URL}) failed (HTTP ${publicHealth.status}) — check \`cloudflared\` tunnel or Wi-Fi!`);
  }

  const ips = getNetworkIps();
  if (ips.length === 0) {
    issues.push("No active non-internal IPv4 interface detected (Wi-Fi may be down).");
  }

  const procLines = procs.length
    ? procs
        .map(
          (p) =>
            `• **${p.name}**: \`${p.pm2_env?.status || "?"}\` | up \`${fmtUptime(p.pm2_env?.pm_uptime)}\` | restarts: \`${p.pm2_env?.restart_time ?? 0}\` | mem: \`${fmtMb(p.monit?.memory)}\``,
        )
        .join("\n")
    : "_No PM2 processes found_";

  const diagnosis =
    issues.length === 0
      ? "All systems healthy — PM2, local server, and public tunnel are online."
      : issues.map((i) => `⚠️ ${i}`).join("\n");

  const freeMem = fmtMb(os.freemem());
  const totalMem = fmtMb(os.totalmem());

  return [
    `**Tarang Tablet Diagnostics**`,
    diagnosis,
    "",
    `**PM2 Processes:**`,
    procLines,
    "",
    `**Health Probes:**`,
    `• Local: ${localHealth.ok ? `✅ ${localHealth.status}` : `❌ ${localHealth.status}`} (${localHealth.ms}ms)`,
    `• Public: ${publicHealth.ok ? `✅ ${publicHealth.status}` : `❌ ${publicHealth.status}`} (${publicHealth.ms}ms)`,
    `• Host RAM Free: \`${freeMem} / ${totalMem}\` | IPs: \`${ips.join(", ") || "none"}\``,
  ].join("\n");
}

async function sendDiscordMessage(channelId: string, content: string): Promise<void> {
  const chunks: string[] = [];
  let remaining = content;
  while (remaining.length > 0) {
    chunks.push(remaining.slice(0, 1900));
    remaining = remaining.slice(1900);
  }
  for (const chunk of chunks) {
    await fetch(`${DISCORD_API}/channels/${channelId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bot ${BOT_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ content: chunk }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {});
  }
}

async function handleCommand(channelId: string, rawContent: string): Promise<void> {
  const text = rawContent.trim();
  if (!text.startsWith("!")) return;
  const [cmdRaw, ...rest] = text.slice(1).split(/\s+/);
  const cmd = (cmdRaw || "").toLowerCase();

  if (cmd === "help" || cmd === "h") {
    await sendDiscordMessage(
      channelId,
      [
        "**Tarang Tablet Ops Commands:**",
        "• `!status` / `!check` — Full PM2, local health, tunnel & Wi-Fi diagnostics",
        "• `!wifi` — Check tablet Wi-Fi IP, DNS & internet ping",
        "• `!wifi reset` — Toggle Wi-Fi OFF/ON via root (`su -c svc wifi`) and reconnect",
        "• `!restart` — Restart `" + PM2_APP + "` via PM2 and verify health",
        "• `!resurrect` — Run `pm2 resurrect` to restore saved PM2 processes",
        "• `!logs [N]` — Show last `N` (default 25) PM2 log lines",
        "• `!tunnel` — Restart `cloudflared` PM2 service (if managed by PM2)",
      ].join("\n"),
    );
    return;
  }

  if (cmd === "wifi" || cmd === "net") {
    const sub = (rest[0] || "").toLowerCase();
    if (sub === "reset" || sub === "fix" || sub === "restart" || sub === "toggle") {
      await sendDiscordMessage(channelId, "⏳ Toggling tablet Wi-Fi OFF → ON (`svc wifi`)…");
      const res = await toggleTabletWifi();
      await new Promise((r) => setTimeout(r, 6000));
      const ips = getNetworkIps();
      const pub = await probeUrl(PUBLIC_HEALTH_URL);
      await sendDiscordMessage(
        channelId,
        [
          res.ok ? "✅ Root Wi-Fi toggle executed." : `⚠️ Root Wi-Fi toggle error: \`${res.out.slice(0, 200)}\``,
          `• Interfaces: \`${ips.join(", ") || "none"}\``,
          `• Public Health: ${pub.ok ? `✅ ${pub.status} (${pub.ms}ms)` : `❌ ${pub.status}`}`,
        ].join("\n"),
      );
      return;
    }
    const ips = getNetworkIps();
    const dnsOk = await dns
      .lookup("tarang.somesh.tech")
      .then((r) => `✅ ${r.address}`)
      .catch(() => "❌ DNS failed");
    const pub = await probeUrl(PUBLIC_HEALTH_URL);
    const termuxWifi = await runCmd("termux-wifi-connectioninfo", [], 4000);
    let wifiExtra = "";
    if (termuxWifi.ok && termuxWifi.out) {
      try {
        const w = JSON.parse(termuxWifi.out) as { ssid?: string; rssi?: number; link_speed_mbps?: number };
        if (w.ssid) {
          wifiExtra = `• SSID: \`${w.ssid}\` | Signal: \`${w.rssi ?? "?"} dBm\` | Speed: \`${w.link_speed_mbps ?? "?"} Mbps\``;
        }
      } catch {}
    }
    await sendDiscordMessage(
      channelId,
      [
        "**Tablet Wi-Fi & Network Check:**",
        `• Interfaces: \`${ips.join(", ") || "none (Wi-Fi down)"}\``,
        wifiExtra,
        `• DNS (\`tarang.somesh.tech\`): ${dnsOk}`,
        `• Public Health: ${pub.ok ? `✅ ${pub.status} (${pub.ms}ms)` : `❌ ${pub.status}`} `,
      ]
        .filter(Boolean)
        .join("\n"),
    );
    return;
  }

  if (cmd === "status" || cmd === "check" || cmd === "health") {
    const report = await buildDiagnostics();
    await sendDiscordMessage(channelId, report);
    return;
  }

  if (cmd === "restart" || cmd === "pm2") {
    await sendDiscordMessage(channelId, `⏳ Running \`pm2 restart ${PM2_APP}\`…`);
    let res = await runCmd("pm2", ["restart", PM2_APP], 25_000);
    if (!res.ok) {
      // Fallback: try starting via npm start if process wasn't registered
      res = await runCmd("pm2", ["start", "npm", "--name", PM2_APP, "--", "start"], 25_000);
    }
    await new Promise((r) => setTimeout(r, 2000));
    const health = await probeUrl(LOCAL_HEALTH_URL);
    await sendDiscordMessage(
      channelId,
      [
        res.ok ? `✅ \`pm2 restart ${PM2_APP}\` succeeded.` : `❌ PM2 command failed.`,
        `• Local health: ${health.ok ? `✅ ${health.status} (${health.ms}ms)` : `❌ ${health.status}`}`,
        res.out ? `\`\`\`\n${res.out.slice(-900)}\n\`\`\`` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
    return;
  }

  if (cmd === "resurrect") {
    await sendDiscordMessage(channelId, "⏳ Running `pm2 resurrect`…");
    const res = await runCmd("pm2", ["resurrect"], 25_000);
    await new Promise((r) => setTimeout(r, 2000));
    const report = await buildDiagnostics();
    await sendDiscordMessage(
      channelId,
      `${res.ok ? "✅ `pm2 resurrect` done." : "⚠️ `pm2 resurrect` returned an error."}\n\n${report}`,
    );
    return;
  }

  if (cmd === "tunnel") {
    await sendDiscordMessage(channelId, "⏳ Restarting `cloudflared` via PM2…");
    const res = await runCmd("pm2", ["restart", "cloudflared"], 20_000);
    await new Promise((r) => setTimeout(r, 2500));
    const pub = await probeUrl(PUBLIC_HEALTH_URL);
    await sendDiscordMessage(
      channelId,
      [
        res.ok ? "✅ `pm2 restart cloudflared` succeeded." : "⚠️ `cloudflared` PM2 restart failed (is it a systemd service instead?).",
        `• Public health: ${pub.ok ? `✅ ${pub.status} (${pub.ms}ms)` : `❌ ${pub.status}`}`,
      ].join("\n"),
    );
    return;
  }

  if (cmd === "logs") {
    const lines = Math.min(Math.max(Number(rest[0]) || 25, 5), 50);
    const res = await runCmd("pm2", ["logs", PM2_APP, "--nostream", "--lines", String(lines)], 15_000);
    const body = (res.out || "(no logs)").slice(-1750);
    await sendDiscordMessage(channelId, `**Last ${lines} lines for \`${PM2_APP}\`:**\n\`\`\`\n${body}\n\`\`\``);
  }
}

let ws: WebSocket | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let seq: number | null = null;
let backoffMs = 5_000;
let hadDisconnect = false;
let lastChannelId = OPS_CHANNEL_ID;
let downLocalStreak = 0;
let downWifiStreak = 0;
let lastWifiToggleAt = 0;
const WIFI_TOGGLE_COOLDOWN_MS = 30 * 60_000;

async function runAutoWatchdog(): Promise<void> {
  const ips = getNetworkIps().filter((entry) => !entry.startsWith("tun"));
  const hasRealIp = ips.length > 0;
  // Never kill Wi-Fi just because system DNS (netd/Tailscale) fails while wlan0 still has an IP —
  // toggling svc wifi drops Tailscale/SSH and creates a restart storm across every PM2 service.
  if (!hasRealIp) {
    downWifiStreak++;
    if (downWifiStreak >= 5 && Date.now() - lastWifiToggleAt >= WIFI_TOGGLE_COOLDOWN_MS) {
      lastWifiToggleAt = Date.now();
      console.warn("[discord-ops] Watchdog: wlan0 has no IPv4 for 5m, toggling via svc wifi…");
      await toggleTabletWifi();
      downWifiStreak = 0;
    }
  } else {
    downWifiStreak = 0;
  }

  const localHealth = await probeUrl(LOCAL_HEALTH_URL);
  if (!localHealth.ok) {
    downLocalStreak++;
    if (downLocalStreak === 2) {
      console.warn(`[discord-ops] Watchdog: ${PM2_APP} unhealthy, restarting via PM2…`);
      await runCmd("pm2", ["restart", PM2_APP], 25_000);
      downLocalStreak = 0;
      const notifyCh = OPS_CHANNEL_ID || lastChannelId;
      if (notifyCh) {
        await new Promise((r) => setTimeout(r, 2500));
        const recheck = await probeUrl(LOCAL_HEALTH_URL);
        await sendDiscordMessage(
          notifyCh,
          `🛠️ **Auto-Watchdog:** \`${PM2_APP}\` was down, ran \`pm2 restart ${PM2_APP}\` → ${recheck.ok ? `✅ Healthy (${recheck.status})` : `❌ Still down (${recheck.status})`}`,
        );
      }
    }
  } else {
    downLocalStreak = 0;
  }
}

setInterval(() => {
  void runAutoWatchdog();
}, 60_000);

function connectGateway() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }

  console.log("[discord-ops] Connecting to Discord Gateway…");
  ws = new WebSocket(GATEWAY_URL);

  ws.addEventListener("open", () => {
    console.log("[discord-ops] Gateway socket open.");
  });

  ws.addEventListener("message", (event) => {
    let payload: { op: number; d: Record<string, unknown>; s?: number | null; t?: string | null };
    try {
      payload = JSON.parse(String(event.data));
    } catch {
      return;
    }

    if (typeof payload.s === "number") seq = payload.s;

    // Hello (OP 10): start heartbeat + identify
    if (payload.op === 10) {
      const intervalMs = Number(payload.d?.heartbeat_interval) || 41_250;
      heartbeatTimer = setInterval(() => {
        try {
          ws?.send(JSON.stringify({ op: 1, d: seq }));
        } catch {}
      }, intervalMs);

      ws?.send(
        JSON.stringify({
          op: 2,
          d: {
            token: BOT_TOKEN,
            intents: (1 << 9) | (1 << 12) | (1 << 15), // GUILD_MESSAGES | DIRECT_MESSAGES | MESSAGE_CONTENT
            properties: {
              os: os.platform(),
              browser: "tarang-ops",
              device: "tarang-tablet",
            },
          },
        }),
      );
      return;
    }

    if (payload.op === 0 && payload.t === "READY") {
      backoffMs = 5_000;
      console.log("[discord-ops] Bot READY and listening for commands.");
      if (hadDisconnect && (OPS_CHANNEL_ID || lastChannelId)) {
        hadDisconnect = false;
        const notifyCh = OPS_CHANNEL_ID || lastChannelId;
        void buildDiagnostics().then((report) =>
          sendDiscordMessage(notifyCh, `🟢 **Tablet Wi-Fi / Discord reconnected!**\n\n${report}`),
        );
      }
      return;
    }

    if (payload.op === 0 && payload.t === "MESSAGE_CREATE") {
      const msg = payload.d as {
        channel_id?: string;
        content?: string;
        author?: { id?: string; username?: string; bot?: boolean };
      };
      if (msg.author?.bot) return;
      const authorId = msg.author?.id || "";
      const authorName = (msg.author?.username || "").toLowerCase();
      const channelId = msg.channel_id || "";
      const isAllowed = ADMIN_IDS.has(authorId) || (authorName && ADMIN_USERNAMES.has(authorName));
      if (!isAllowed) return;
      if (OPS_CHANNEL_ID && channelId !== OPS_CHANNEL_ID) return;
      if (typeof msg.content === "string" && msg.content.trim().startsWith("!")) {
        lastChannelId = channelId;
        void handleCommand(channelId, msg.content);
      }
    }
  });

  ws.addEventListener("close", () => {
    hadDisconnect = true;
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    const wait = backoffMs;
    backoffMs = Math.min(backoffMs * 2, 30_000);
    console.warn(`[discord-ops] Gateway closed (Wi-Fi drop?). Reconnecting in ${wait / 1000}s…`);
    setTimeout(connectGateway, wait);
  });

  ws.addEventListener("error", () => {
    try {
      ws?.close();
    } catch {}
  });
}

connectGateway();
