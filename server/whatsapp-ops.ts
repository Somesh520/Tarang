/**
 * Tarang Tablet WhatsApp Ops — Free, Anti-Ban Baileys Thank-You Sender.
 *
 * Runs as a lightweight localhost-only service (`127.0.0.1:8788`) on the tablet.
 * Triggered ONLY by `/api/support/verify` after Razorpay HMAC verification.
 *
 * Anti-ban safeguards:
 *   1. Localhost-only (`127.0.0.1`) + optional `WA_OPS_SECRET` header check
 *   2. Payment ID deduplication (never sends twice for the same payment)
 *   3. Verifies `sock.onWhatsApp(jid)` before sending (never hits invalid numbers)
 *   4. Sequential queue with 30s minimum cooldown + 10 msgs/hour hard cap
 *   5. Human-like typing (`composing` -> 2.5-4s delay -> `paused` -> send)
 *   6. Stops cleanly on `loggedOut` (no reconnect ban loops)
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState as loadWaAuthState,
  type WASocket,
} from "@whiskeysockets/baileys";
import qrcode from "qrcode-terminal";

function loadDotEnv(): void {
  const candidates = [
    path.resolve(import.meta.dirname || process.cwd(), "..", ".env"),
    path.resolve(process.cwd(), ".env"),
  ];
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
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

const HOST = "127.0.0.1";
const PORT = Number(process.env.WA_OPS_PORT || 8788);
const SECRET = (process.env.WA_OPS_SECRET || "").trim();
const AUTH_DIR = path.resolve(import.meta.dirname || process.cwd(), "..", "data", "wa-auth");
const SENT_LOG = path.resolve(import.meta.dirname || process.cwd(), "..", "data", "wa-sent.json");
const DISCORD_WEBHOOK = (process.env.FEEDBACK_WEBHOOK_URL || "").trim();

const MIN_COOLDOWN_MS = 30_000;
const MAX_PER_HOUR = 10;

// Silent logger so Baileys doesn't flood tablet storage
const silentLogger: Record<string, unknown> = {
  level: "silent",
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: (...args: unknown[]) => console.error("[wa-ops]", ...args),
  fatal: (...args: unknown[]) => console.error("[wa-ops:fatal]", ...args),
  child: () => silentLogger,
};

let sock: WASocket | null = null;
let connected = false;
let qrPending = false;
let backoffMs = 5_000;
let lastSentAt = 0;
const hourlyTimestamps: number[] = [];
const sentPaymentIds = new Set<string>();

try {
  if (fs.existsSync(SENT_LOG)) {
    const arr = JSON.parse(fs.readFileSync(SENT_LOG, "utf8"));
    if (Array.isArray(arr)) {
      for (const id of arr.slice(-500)) {
        if (typeof id === "string") sentPaymentIds.add(id);
      }
    }
  }
} catch {}

function persistSentId(paymentId: string): void {
  sentPaymentIds.add(paymentId);
  try {
    fs.mkdirSync(path.dirname(SENT_LOG), { recursive: true });
    fs.writeFileSync(SENT_LOG, JSON.stringify(Array.from(sentPaymentIds).slice(-500)), "utf8");
  } catch {}
}

export function normalizePhone(raw: string): string | null {
  let digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 11) {
    digits = digits.slice(1);
  }
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    digits = `91${digits}`;
  }
  if (digits.length < 10 || digits.length > 15) return null;
  return digits;
}

function buildThankYouMessage(supporter?: string, amountInr?: number): string {
  const name = supporter?.trim();
  const greeting = name ? `Hey ${name}!` : "Hey there!";
  const amt = amountInr && amountInr > 0 ? ` with ₹${amountInr}` : "";
  const variants = [
    `${greeting} Thank you so much for supporting Tarang${amt}! Your support literally helps keep the server online and ad-free for everyone. Your name is now on the Sponsor Wall — feel free to reply here anytime if you ever want a feature or song fix! — Somesh`,
    `${greeting} Really appreciate you supporting Tarang${amt}! Every bit helps keep streaming fast and zero-ads. Your name is live on the Sponsor Wall now. Let me know here if you ever have suggestions! — Somesh`,
  ];
  return variants[Math.floor(Math.random() * variants.length)];
}

interface OutgoingJob {
  paymentId: string;
  digits: string;
  supporter?: string;
  amountInr?: number;
}

const jobQueue: OutgoingJob[] = [];
let draining = false;

async function drainQueue(): Promise<void> {
  if (draining) return;
  draining = true;
  try {
    while (jobQueue.length > 0) {
      if (!sock || !connected) {
        await new Promise((r) => setTimeout(r, 5000));
        continue;
      }

      const now = Date.now();
      while (hourlyTimestamps.length > 0 && now - hourlyTimestamps[0] > 3_600_000) {
        hourlyTimestamps.shift();
      }
      if (hourlyTimestamps.length >= MAX_PER_HOUR) {
        console.warn("[wa-ops] Hourly cap reached (10/hr). Pausing queue for 5m.");
        await new Promise((r) => setTimeout(r, 300_000));
        continue;
      }

      const waitMs = Math.max(0, lastSentAt + MIN_COOLDOWN_MS - now);
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
      }

      const job = jobQueue.shift()!;
      if (sentPaymentIds.has(job.paymentId)) continue;

      const jid = `${job.digits}@s.whatsapp.net`;
      try {
        const lookup = await sock.onWhatsApp(jid);
        const exists = Array.isArray(lookup) && Boolean(lookup[0]?.exists);
        if (!exists) {
          console.warn(`[wa-ops] Skipping ${job.digits} (not on WhatsApp).`);
          persistSentId(job.paymentId);
          continue;
        }

        // Human-like typing pause before sending
        await sock.sendPresenceUpdate("composing", jid).catch(() => {});
        await new Promise((r) => setTimeout(r, 2500 + Math.floor(Math.random() * 1500)));
        await sock.sendPresenceUpdate("paused", jid).catch(() => {});

        const text = buildThankYouMessage(job.supporter, job.amountInr);
        await sock.sendMessage(jid, { text });

        lastSentAt = Date.now();
        hourlyTimestamps.push(lastSentAt);
        persistSentId(job.paymentId);
        console.log(`[wa-ops] Sent thank-you to ${job.digits} for payment ${job.paymentId}`);
      } catch (err) {
        console.error(`[wa-ops] Failed sending to ${job.digits}:`, (err as Error)?.message || err);
      }
    }
  } finally {
    draining = false;
  }
}

async function alertDiscord(message: string): Promise<void> {
  if (!DISCORD_WEBHOOK) return;
  await fetch(DISCORD_WEBHOOK, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "Tarang WhatsApp Ops", content: message }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => {});
}

async function startSocket(): Promise<void> {
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  const { state, saveCreds } = await loadWaAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: [2, 3000, 1015901307] as [number, number, number] }));

  sock = makeWASocket({
    version,
    auth: state,
    logger: silentLogger as never,
    browser: ["Tarang Tablet", "Chrome", "124.0.0"],
    printQRInTerminal: false,
    syncFullHistory: false,
    markOnlineOnConnect: false,
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      qrPending = true;
      console.log("\n[wa-ops] Scan this QR code in WhatsApp -> Linked Devices:\n");
      qrcode.generate(qr, { small: true });
    }
    if (connection === "open") {
      connected = true;
      qrPending = false;
      backoffMs = 5_000;
      console.log("[wa-ops] WhatsApp connected and ready.");
      if (jobQueue.length > 0) void drainQueue();
    }
    if (connection === "close") {
      connected = false;
      const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } })?.output?.statusCode;
      if (statusCode === DisconnectReason.loggedOut) {
        console.error("[wa-ops] Logged out from WhatsApp. Delete data/wa-auth and re-scan QR.");
        void alertDiscord("⚠️ **Tarang WhatsApp Ops:** Logged out! Re-scan QR in Termux (`pm2 logs tarang-wa`).");
        return;
      }
      const wait = backoffMs;
      backoffMs = Math.min(backoffMs * 2, 30_000);
      console.warn(`[wa-ops] Connection closed (code ${statusCode ?? "?"}). Reconnecting in ${wait / 1000}s…`);
      setTimeout(() => {
        void startSocket();
      }, wait);
    }
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  if (req.method === "GET" && url.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        ok: true,
        connected,
        qrPending,
        queued: jobQueue.length,
        sentLastHour: hourlyTimestamps.filter((t) => Date.now() - t < 3_600_000).length,
      }),
    );
    return;
  }

  if (req.method === "POST" && url.pathname === "/send") {
    if (SECRET && req.headers["x-wa-secret"] !== SECRET) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "Unauthorized" }));
      return;
    }

    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 16_384) req.destroy();
    });
    req.on("end", () => {
      try {
        const body = JSON.parse(raw) as {
          paymentId?: string;
          contact?: string;
          supporter?: string;
          amountInr?: number;
        };
        const paymentId = String(body.paymentId || "").trim();
        const digits = normalizePhone(String(body.contact || ""));
        if (!paymentId || !digits) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "Valid paymentId and contact required" }));
          return;
        }
        if (sentPaymentIds.has(paymentId) || jobQueue.some((j) => j.paymentId === paymentId)) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true, deduplicated: true }));
          return;
        }
        jobQueue.push({
          paymentId,
          digits,
          supporter: typeof body.supporter === "string" ? body.supporter.slice(0, 80) : undefined,
          amountInr: typeof body.amountInr === "number" ? body.amountInr : undefined,
        });
        void drainQueue();
        res.writeHead(202, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, queued: jobQueue.length }));
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "Invalid JSON" }));
      }
    });
    return;
  }

  res.writeHead(404);
  res.end();
});

server.listen(PORT, HOST, () => {
  console.log(`[wa-ops] Listening on http://${HOST}:${PORT}`);
  void startSocket();
});
