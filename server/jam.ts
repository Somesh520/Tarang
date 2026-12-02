import type { Track } from "./youtube.ts";

export interface JamMember {
  id: string;
  name: string;
  joinedAt: number;
  lastSeen: number;
}

export interface JamRoom {
  code: string;
  hostId: string;
  track: Track | null;
  playing: boolean;
  position: number;
  updatedAt: number;
  version: number;
  lastActor: string;
  lastActorId: string;
  lastAction: string;
  createdAt: number;
  members: Map<string, JamMember>;
  subscribers: Set<{ clientId: string; send: (chunk: string) => void }>;
}

export interface SerializedJamRoom {
  code: string;
  hostId: string;
  track: Track | null;
  playing: boolean;
  position: number;
  currentPosition: number;
  updatedAt: number;
  serverTime: number;
  version: number;
  lastActor: string;
  lastActorId: string;
  lastAction: string;
  members: { id: string; name: string; isHost: boolean }[];
}

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const rooms = new Map<string, JamRoom>();
const ROOM_IDLE_TTL_MS = 2 * 60 * 60 * 1000;
const MEMBER_STALE_MS = 90 * 1000;

export function normalizeJamCode(raw: string): string {
  return String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
}

function sanitizeName(raw: unknown, fallback = "Listener"): string {
  const cleaned = String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 28);
  return cleaned || fallback;
}

function generateCode(): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = "";
    for (let i = 0; i < 6; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `J${Date.now().toString(36).toUpperCase().slice(-5)}`;
}

export function serializeRoom(room: JamRoom, now = Date.now()): SerializedJamRoom {
  const elapsed = room.playing ? Math.max(0, (now - room.updatedAt) / 1000) : 0;
  let currentPosition = Math.max(0, room.position + elapsed);
  if (room.track?.duration && room.track.duration > 0) {
    currentPosition = Math.min(currentPosition, room.track.duration + 1);
  }

  return {
    code: room.code,
    hostId: room.hostId,
    track: room.track,
    playing: room.playing,
    position: room.position,
    currentPosition,
    updatedAt: room.updatedAt,
    serverTime: now,
    version: room.version,
    lastActor: room.lastActor,
    lastActorId: room.lastActorId,
    lastAction: room.lastAction,
    members: Array.from(room.members.values()).map((m) => ({
      id: m.id,
      name: m.name,
      isHost: m.id === room.hostId,
    })),
  };
}

function pruneRooms(now = Date.now()): void {
  for (const [code, room] of rooms) {
    for (const [memberId, member] of room.members) {
      const hasSse = Array.from(room.subscribers).some((s) => s.clientId === memberId);
      if (!hasSse && now - member.lastSeen > MEMBER_STALE_MS) {
        room.members.delete(memberId);
      }
    }
    if (room.members.size > 0 && !room.members.has(room.hostId)) {
      const nextHost = room.members.keys().next().value;
      if (nextHost) room.hostId = nextHost;
    }
    if (room.members.size === 0 && room.subscribers.size === 0 && now - room.updatedAt > 10 * 60 * 1000) {
      rooms.delete(code);
    } else if (now - room.updatedAt > ROOM_IDLE_TTL_MS && room.subscribers.size === 0) {
      rooms.delete(code);
    }
  }
}

function broadcast(room: JamRoom, event = "state"): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(serializeRoom(room))}\n\n`;
  for (const sub of room.subscribers) {
    try {
      sub.send(payload);
    } catch {
      room.subscribers.delete(sub);
    }
  }
}

export function createJamRoom(
  clientId: string,
  name: unknown,
  initial: { track?: Track | null; playing?: boolean; position?: number } = {},
): SerializedJamRoom {
  pruneRooms();
  const now = Date.now();
  const code = generateCode();
  const cleanName = sanitizeName(name, "Host");

  const room: JamRoom = {
    code,
    hostId: clientId,
    track: initial.track && initial.track.id ? initial.track : null,
    playing: Boolean(initial.playing && initial.track?.id),
    position: Number.isFinite(initial.position) && (initial.position ?? 0) >= 0 ? Number(initial.position) : 0,
    updatedAt: now,
    version: 1,
    lastActor: cleanName,
    lastActorId: clientId,
    lastAction: "create",
    createdAt: now,
    members: new Map([
      [
        clientId,
        {
          id: clientId,
          name: cleanName,
          joinedAt: now,
          lastSeen: now,
        },
      ],
    ]),
    subscribers: new Set(),
  };

  rooms.set(code, room);
  return serializeRoom(room, now);
}

export function joinJamRoom(codeRaw: string, clientId: string, name: unknown): SerializedJamRoom | null {
  pruneRooms();
  const code = normalizeJamCode(codeRaw);
  const room = rooms.get(code);
  if (!room) return null;

  const now = Date.now();
  const cleanName = sanitizeName(name, `Listener ${room.members.size + 1}`);
  const existing = room.members.get(clientId);
  room.members.set(clientId, {
    id: clientId,
    name: existing?.name || cleanName,
    joinedAt: existing?.joinedAt || now,
    lastSeen: now,
  });

  room.version += 1;
  room.lastActor = existing?.name || cleanName;
  room.lastActorId = clientId;
  room.lastAction = "join";
  broadcast(room);
  return serializeRoom(room, now);
}

export function getJamRoomState(codeRaw: string, clientId?: string): SerializedJamRoom | null {
  pruneRooms();
  const code = normalizeJamCode(codeRaw);
  const room = rooms.get(code);
  if (!room) return null;

  const now = Date.now();
  if (clientId && room.members.has(clientId)) {
    const member = room.members.get(clientId)!;
    member.lastSeen = now;
  }
  return serializeRoom(room, now);
}

export function updateJamRoom(
  codeRaw: string,
  clientId: string,
  patch: {
    track?: Track | null;
    playing?: boolean;
    position?: number;
    name?: string;
    action?: string;
  },
): SerializedJamRoom | null {
  const code = normalizeJamCode(codeRaw);
  const room = rooms.get(code);
  if (!room) return null;

  const now = Date.now();
  const member = room.members.get(clientId);
  const actorName = sanitizeName(patch.name || member?.name, "Listener");

  if (!member) {
    room.members.set(clientId, {
      id: clientId,
      name: actorName,
      joinedAt: now,
      lastSeen: now,
    });
  } else {
    member.lastSeen = now;
    if (patch.name) member.name = actorName;
  }

  // Compute current position prior to applying partial patch
  const currentElapsed = room.playing ? Math.max(0, (now - room.updatedAt) / 1000) : 0;
  let nextPos = room.position + currentElapsed;

  if (patch.track !== undefined) {
    const nextTrack = patch.track && patch.track.id ? patch.track : null;
    if (nextTrack?.id !== room.track?.id && patch.position === undefined) {
      nextPos = 0;
    }
    room.track = nextTrack;
  }
  if (typeof patch.position === "number" && Number.isFinite(patch.position) && patch.position >= 0) {
    nextPos = patch.position;
  }
  if (typeof patch.playing === "boolean") {
    room.playing = patch.playing;
  }

  room.position = nextPos;
  room.updatedAt = now;
  room.version += 1;
  room.lastActor = actorName;
  room.lastActorId = clientId;
  room.lastAction = patch.action || "update";

  broadcast(room);
  return serializeRoom(room, now);
}

export function leaveJamRoom(codeRaw: string, clientId: string): void {
  const code = normalizeJamCode(codeRaw);
  const room = rooms.get(code);
  if (!room) return;

  const leavingName = room.members.get(clientId)?.name || "Listener";
  room.members.delete(clientId);
  for (const sub of room.subscribers) {
    if (sub.clientId === clientId) room.subscribers.delete(sub);
  }

  if (room.members.size === 0 && room.subscribers.size === 0) {
    rooms.delete(code);
    return;
  }

  if (room.hostId === clientId && room.members.size > 0) {
    const nextHost = room.members.keys().next().value;
    if (nextHost) room.hostId = nextHost;
  }

  room.version += 1;
  room.lastActor = leavingName;
  room.lastActorId = clientId;
  room.lastAction = "leave";
  broadcast(room);
}

export function subscribeJamEvents(codeRaw: string, clientId: string, name?: string): Response {
  const code = normalizeJamCode(codeRaw);
  const room = rooms.get(code);
  if (!room) {
    return new Response(JSON.stringify({ error: "JAM_NOT_FOUND", message: "Jam session not found." }), {
      status: 404,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  const now = Date.now();
  if (clientId) {
    const existing = room.members.get(clientId);
    if (!existing) {
      const cleanName = sanitizeName(name, `Listener ${room.members.size + 1}`);
      room.members.set(clientId, {
        id: clientId,
        name: cleanName,
        joinedAt: now,
        lastSeen: now,
      });
      room.version += 1;
      room.lastActor = cleanName;
      room.lastActorId = clientId;
      room.lastAction = "join";
      broadcast(room);
    } else {
      existing.lastSeen = now;
    }
  }

  const encoder = new TextEncoder();
  let subEntry: { clientId: string; send: (chunk: string) => void } | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (chunk: string) => {
        controller.enqueue(encoder.encode(chunk));
      };

      subEntry = { clientId, send };
      room.subscribers.add(subEntry);

      // Push initial state immediately
      send(`: connected\n\nevent: state\ndata: ${JSON.stringify(serializeRoom(room))}\n\n`);

      pingTimer = setInterval(() => {
        try {
          if (clientId && room.members.has(clientId)) {
            room.members.get(clientId)!.lastSeen = Date.now();
          }
          send(`: ping\n\n`);
        } catch {
          if (pingTimer) clearInterval(pingTimer);
          if (subEntry) room.subscribers.delete(subEntry);
        }
      }, 15_000);
    },
    cancel() {
      if (pingTimer) clearInterval(pingTimer);
      if (subEntry) room.subscribers.delete(subEntry);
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
