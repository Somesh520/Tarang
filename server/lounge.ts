import { getJamRoomState, normalizeJamCode } from "./jam.ts";
import type { Track } from "./youtube.ts";

export interface LoungeListener {
  id: string;
  name: string;
  track: Track | null;
  jamCode: string | null;
  lastSeen: number;
}

export interface LoungeMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  track: Track | null;
  jamCode?: string | null;
  createdAt: number;
}

export interface SerializedLoungeListener {
  id: string;
  name: string;
  track: Track | null;
  jamCode: string | null;
  lastSeen: number;
}

const PRESENCE_TTL_MS = 60_000;
const MESSAGE_TTL_MS = 60 * 60 * 1000;
const MAX_MESSAGES = 80;

const ADJECTIVES = [
  "Neon",
  "Midnight",
  "Velvet",
  "Solar",
  "Lunar",
  "Sonic",
  "Echo",
  "Prism",
  "Drift",
  "Crisp",
  "Amber",
  "Cobalt",
];
const NOUNS = [
  "Listener",
  "Wave",
  "Pulse",
  "Vibe",
  "Beat",
  "Chord",
  "Rhythm",
  "Synth",
  "Spark",
  "Aura",
  "Tempo",
  "Groove",
];

const listeners = new Map<string, LoungeListener>();
const messages: LoungeMessage[] = [];
const subscribers = new Set<{ clientId: string; send: (chunk: string) => void }>();

function defaultNameFromId(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  const adj = ADJECTIVES[hash % ADJECTIVES.length];
  const noun = NOUNS[(hash >>> 4) % NOUNS.length];
  return `${adj} ${noun}`;
}

export function sanitizeLoungeName(raw: unknown, fallbackId: string): string {
  const cleaned = String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 24);
  return cleaned || defaultNameFromId(fallbackId);
}

export function sanitizeLoungeTrack(raw: unknown): Track | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  const id = typeof t.id === "string" ? t.id.trim().slice(0, 64) : "";
  const title = typeof t.title === "string" ? t.title.trim().slice(0, 140) : "";
  const artist = typeof t.artist === "string" ? t.artist.trim().slice(0, 140) : "";
  if (!id || !title) return null;
  return {
    id,
    title,
    artist: artist || "Unknown Artist",
    duration: typeof t.duration === "number" && Number.isFinite(t.duration) && t.duration >= 0 ? t.duration : 0,
    thumbnail: typeof t.thumbnail === "string" ? t.thumbnail.trim().slice(0, 512) : "",
  };
}

export function pruneMessages(now = Date.now()): void {
  const cutoff = now - MESSAGE_TTL_MS;
  while (messages.length > 0 && messages[0].createdAt < cutoff) {
    messages.shift();
  }
}

export function prunePresence(now = Date.now()): void {
  for (const [id, entry] of listeners) {
    if (now - entry.lastSeen > PRESENCE_TTL_MS) {
      listeners.delete(id);
    }
  }
  pruneMessages(now);
}

export function activeVisitorCount(now = Date.now()): number {
  prunePresence(now);
  return listeners.size;
}

export function getSerializedListeners(now = Date.now()): SerializedLoungeListener[] {
  prunePresence(now);
  return Array.from(listeners.values())
    .sort((a, b) => {
      if (Boolean(a.track) !== Boolean(b.track)) return a.track ? -1 : 1;
      return b.lastSeen - a.lastSeen;
    })
    .map((entry) => ({
      id: entry.id,
      name: entry.name,
      track: entry.track,
      jamCode: entry.jamCode,
      lastSeen: entry.lastSeen,
    }));
}

export function getLoungeSnapshot(now = Date.now()) {
  const list = getSerializedListeners(now);
  pruneMessages(now);
  return {
    activeVisitors: list.length,
    listeners: list,
    messages: messages.slice(-MAX_MESSAGES),
  };
}

function broadcastEvent(event: string, payload: unknown): void {
  const chunk = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const sub of Array.from(subscribers)) {
    try {
      sub.send(chunk);
    } catch {
      subscribers.delete(sub);
    }
  }
}

export function updatePresence(input: {
  id: string;
  name?: unknown;
  track?: unknown;
  jamCode?: unknown;
}): number {
  const now = Date.now();
  const prevCount = listeners.size;
  const prev = listeners.get(input.id);
  const nextName =
    input.name !== undefined
      ? sanitizeLoungeName(input.name, input.id)
      : prev?.name || defaultNameFromId(input.id);

  const nextTrack =
    input.track !== undefined ? sanitizeLoungeTrack(input.track) : prev?.track || null;

  const rawJam =
    input.jamCode !== undefined
      ? typeof input.jamCode === "string"
        ? input.jamCode.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || null
        : null
      : prev?.jamCode || null;

  const changed =
    !prev ||
    prev.name !== nextName ||
    prev.track?.id !== nextTrack?.id ||
    prev.jamCode !== rawJam;

  listeners.set(input.id, {
    id: input.id,
    name: nextName,
    track: nextTrack,
    jamCode: rawJam,
    lastSeen: now,
  });

  const count = activeVisitorCount(now);
  if ((changed || count !== prevCount) && subscribers.size > 0) {
    broadcastEvent("listeners", {
      activeVisitors: count,
      listeners: getSerializedListeners(now),
    });
  }
  return count;
}

export function leavePresence(id: string): number {
  const removed = listeners.delete(id);
  const now = Date.now();
  const count = activeVisitorCount(now);
  if (removed && subscribers.size > 0) {
    broadcastEvent("listeners", {
      activeVisitors: count,
      listeners: getSerializedListeners(now),
    });
  }
  return count;
}

function detectActiveJamCode(text: string): string | null {
  const urlMatch = text.match(/[?&]jam=([A-Za-z0-9]{4,8})/i);
  if (urlMatch?.[1]) {
    const code = normalizeJamCode(urlMatch[1]);
    if (code.length >= 4 && getJamRoomState(code)) return code;
  }
  const tokens = text.match(/\b[A-Za-z0-9]{4,8}\b/g) || [];
  for (const tok of tokens) {
    const code = normalizeJamCode(tok);
    if (code.length >= 4 && getJamRoomState(code)) return code;
  }
  return null;
}

export function postLoungeMessage(input: {
  senderId: string;
  senderName?: unknown;
  text: unknown;
  track?: unknown;
  jamCode?: unknown;
}): { ok: true; message: LoungeMessage } | { ok: false; error: string } {
  const cleanText = String(input.text ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim()
    .slice(0, 240);

  const cleanTrack = sanitizeLoungeTrack(input.track);
  const explicitJam =
    typeof input.jamCode === "string" ? normalizeJamCode(input.jamCode) : "";
  const resolvedJam =
    explicitJam.length >= 4
      ? explicitJam
      : cleanText
        ? detectActiveJamCode(cleanText)
        : null;

  if (!cleanText && !cleanTrack && !resolvedJam) {
    return { ok: false, error: "Message, track, or Jam code is required." };
  }

  const existing = listeners.get(input.senderId);
  const senderName =
    input.senderName !== undefined
      ? sanitizeLoungeName(input.senderName, input.senderId)
      : existing?.name || defaultNameFromId(input.senderId);

  if (existing) {
    existing.name = senderName;
    existing.lastSeen = Date.now();
  } else {
    listeners.set(input.senderId, {
      id: input.senderId,
      name: senderName,
      track: null,
      jamCode: null,
      lastSeen: Date.now(),
    });
  }

  const now = Date.now();
  pruneMessages(now);

  const msg: LoungeMessage = {
    id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    senderId: input.senderId,
    senderName,
    text: cleanText,
    track: cleanTrack,
    jamCode: resolvedJam || null,
    createdAt: now,
  };

  messages.push(msg);
  if (messages.length > MAX_MESSAGES) {
    messages.splice(0, messages.length - MAX_MESSAGES);
  }

  if (subscribers.size > 0) {
    broadcastEvent("message", msg);
  }

  return { ok: true, message: msg };
}

export function subscribeLoungeEvents(clientId: string): Response {
  const encoder = new TextEncoder();
  let subEntry: { clientId: string; send: (chunk: string) => void } | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (chunk: string) => {
        controller.enqueue(encoder.encode(chunk));
      };

      subEntry = { clientId, send };
      subscribers.add(subEntry);

      send(`: connected\n\nevent: state\ndata: ${JSON.stringify(getLoungeSnapshot())}\n\n`);

      pingTimer = setInterval(() => {
        try {
          if (clientId && listeners.has(clientId)) {
            listeners.get(clientId)!.lastSeen = Date.now();
          }
          send(`: ping\n\n`);
        } catch {
          if (pingTimer) clearInterval(pingTimer);
          if (subEntry) subscribers.delete(subEntry);
        }
      }, 15_000);
    },
    cancel() {
      if (pingTimer) clearInterval(pingTimer);
      if (subEntry) subscribers.delete(subEntry);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
