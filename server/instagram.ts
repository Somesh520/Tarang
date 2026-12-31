import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { accessSync, constants, createReadStream, existsSync, statSync } from "node:fs";
import { unlink } from "node:fs/promises";
import { tmpdir, totalmem } from "node:os";
import { delimiter, join } from "node:path";
import { Readable } from "node:stream";
import { TtlCache } from "./cache.ts";

export type InstagramMediaKind = "merged" | "muxed" | "video" | "audio";

export type InstagramOption = {
  id: string;
  label: string;
  sublabel: string;
  kind: InstagramMediaKind;
  ext: string;
  mime: string;
  width: number;
  height: number;
  fps: number;
  bitrateKbps: number;
  filesize: number;
  best?: boolean;
};

export type InstagramInfoResponse = {
  token: string;
  id: string;
  title: string;
  caption: string;
  uploader: string;
  duration: number;
  thumbnailUrl: string;
  sourceUrl: string;
  kind: "reel" | "post" | "tv";
  options: InstagramOption[];
  ffmpegAvailable: boolean;
};

type SafeHeaders = Record<string, string>;

type InternalOption = InstagramOption & {
  filename: string;
  mode: "direct" | "merge" | "mp3";
  videoCodec?: string;
  audioCodec?: string;
  url?: string;
  headers?: SafeHeaders;
  videoUrl?: string;
  audioUrl?: string;
  videoHeaders?: SafeHeaders;
  audioHeaders?: SafeHeaders;
};

type StoredSession = {
  info: InstagramInfoResponse;
  options: Map<string, InternalOption>;
  thumbUrl: string;
  thumbHeaders: SafeHeaders;
  expiresAt: number;
};

type YtDlpFormat = {
  format_id?: string;
  url?: string;
  ext?: string;
  vcodec?: string;
  acodec?: string;
  width?: number;
  height?: number;
  fps?: number;
  tbr?: number;
  vbr?: number;
  abr?: number;
  filesize?: number;
  filesize_approx?: number;
  format_note?: string;
  http_headers?: Record<string, string>;
};

type YtDlpEntry = {
  id?: string;
  title?: string;
  description?: string;
  uploader?: string;
  channel?: string;
  uploader_id?: string;
  duration?: number;
  thumbnail?: string;
  thumbnails?: Array<{ url?: string; width?: number; height?: number }>;
  webpage_url?: string;
  formats?: YtDlpFormat[];
  http_headers?: Record<string, string>;
  entries?: YtDlpEntry[];
};

const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const MAX_CONCURRENT = 3;
const MAX_DOWNLOAD_BYTES = 150 * 1024 * 1024; // 150 MB safety cap for tablet RAM/disk
const SESSION_TTL_MS = 15 * 60_000;
const RESOLVE_TIMEOUT_MS = 35_000;
const FFMPEG_TIMEOUT_MS = 120_000;

const infoCacheByUrl = new TtlCache<InstagramInfoResponse>(100);
const sessions = new Map<string, StoredSession>();

let activeResolves = 0;
const waitingResolves: Array<() => void> = [];

export class InstagramError extends Error {
  status: number;
  code: string;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function findBinary(name: string, envOverride?: string): string | null {
  if (envOverride && existsSync(envOverride)) return envOverride;
  const exts = process.platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""];
  const dirs = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir, name + ext);
      try {
        accessSync(candidate, constants.X_OK);
        return candidate;
      } catch {
        /* continue */
      }
    }
  }
  return null;
}

const YTDLP_BIN = () => findBinary("yt-dlp", process.env.YT_DLP_PATH) || "yt-dlp";
const FFMPEG_BIN = () => findBinary("ffmpeg", process.env.FFMPEG_PATH);
const FFPROBE_BIN = () => findBinary("ffprobe", process.env.FFPROBE_PATH);

// Software libx264 1080p re-encoding uses 500-800 MB RAM and causes Android lmkd/OOM to restart
// Termux & Tailscale on 2.7 GiB tablets. Auto-disable transcode on <=4 GiB hosts (override via IG_ALLOW_TRANSCODE=1).
const ALLOW_VIDEO_TRANSCODE =
  process.env.IG_ALLOW_TRANSCODE === "1" ||
  (process.env.IG_ALLOW_TRANSCODE !== "0" && totalmem() > 4 * 1024 * 1024 * 1024);

function isH264Codec(vcodec?: string): boolean {
  const low = String(vcodec || "").toLowerCase();
  return low.startsWith("avc") || low.startsWith("h264");
}

function isAacLcCodec(acodec?: string): boolean {
  const low = String(acodec || "").toLowerCase();
  return low === "aac" || low.startsWith("mp4a.40.2");
}

function shortVideoCodecLabel(vcodec?: string): string {
  const low = String(vcodec || "").toLowerCase();
  if (low.startsWith("avc") || low.startsWith("h264")) return "H.264";
  if (low.startsWith("vp09") || low.startsWith("vp9")) return "VP9";
  if (low.startsWith("av01") || low.startsWith("av1")) return "AV1";
  if (low.startsWith("hev") || low.startsWith("hvc") || low.startsWith("h265")) return "HEVC";
  return "";
}

async function probeProgressiveFormat(
  url: string,
  headers: SafeHeaders,
): Promise<{ width: number; height: number; bitrateKbps: number; vcodec: string; acodec: string } | null> {
  const ffprobe = FFPROBE_BIN();
  if (!ffprobe || !isAllowedInstagramCdnUrl(url)) return null;
  const res = await runCommand(
    ffprobe,
    [
      "-v",
      "error",
      ...headerArgsForFfmpeg(headers),
      "-show_entries",
      "stream=codec_name,codec_type,width,height,bit_rate",
      "-of",
      "json",
      url,
    ],
    6_000,
  );
  if (res.code !== 0 || !res.stdout.trim()) return null;
  try {
    const parsed = JSON.parse(res.stdout) as {
      streams?: Array<{ codec_name?: string; codec_type?: string; width?: number; height?: number; bit_rate?: string }>;
    };
    const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    const vs = streams.find((s) => s.codec_type === "video");
    const as = streams.find((s) => s.codec_type === "audio");
    if (!vs && !as) return null;
    const totalBps = (Number(vs?.bit_rate || 0) || 0) + (Number(as?.bit_rate || 0) || 0);
    return {
      width: Number(vs?.width || 0),
      height: Number(vs?.height || 0),
      bitrateKbps: totalBps > 0 ? Math.round(totalBps / 1000) : 0,
      vcodec: String(vs?.codec_name || ""),
      acodec: String(as?.codec_name || ""),
    };
  } catch {
    return null;
  }
}

function cleanupExpiredSessions(): void {
  const now = Date.now();
  for (const [k, v] of sessions) {
    if (v.expiresAt <= now) sessions.delete(k);
  }
  while (sessions.size > 200) {
    const oldest = sessions.keys().next().value;
    if (!oldest) break;
    sessions.delete(oldest);
  }
}

export function isAllowedInstagramCdnUrl(raw: string | undefined): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    return (
      host === "instagram.com" ||
      host.endsWith(".instagram.com") ||
      host.endsWith(".cdninstagram.com") ||
      host.endsWith(".fbcdn.net")
    );
  } catch {
    return false;
  }
}

export function parseInstagramUrl(raw: string): { url: string; code: string; kind: "reel" | "post" | "tv" } | null {
  const trimmed = String(raw || "").trim();
  if (!trimmed || trimmed.length > 500) return null;
  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^(www\.|m\.)?(instagram\.com|instagr\.am)\//i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return null;
    }
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  const host = parsed.hostname.toLowerCase().replace(/^(www|m)\./, "");
  if (host !== "instagram.com" && host !== "instagr.am") return null;

  const match = parsed.pathname.match(/^\/(?:[A-Za-z0-9._]+\/)?(reel|reels|p|tv)\/([A-Za-z0-9_-]{5,40})(?:\/|$)/i);
  if (!match) return null;

  const rawKind = match[1].toLowerCase();
  const kind: "reel" | "post" | "tv" = rawKind === "p" ? "post" : rawKind === "tv" ? "tv" : "reel";
  const pathKind = rawKind === "reels" ? "reel" : rawKind;
  const code = match[2];
  return {
    url: `https://www.instagram.com/${pathKind}/${code}/`,
    code,
    kind,
  };
}

function sanitizeHeaders(raw?: Record<string, string>): SafeHeaders {
  const out: SafeHeaders = {
    "User-Agent": BROWSER_UA,
    Accept: "*/*",
    "Accept-Language": "en-US,en;q=0.9",
  };
  if (!raw) return out;
  for (const [k, v] of Object.entries(raw)) {
    const lk = k.toLowerCase();
    if (!v) continue;
    if (lk === "user-agent" || lk === "referer" || lk === "accept" || lk === "accept-language") {
      out[k] = String(v);
    }
  }
  if (!out.Referer && !out.referer) out.Referer = "https://www.instagram.com/";
  return out;
}

function sanitizeFilenameBase(text: string, fallback: string): string {
  const cleaned = String(text || "")
    .normalize("NFKD")
    .replace(/[^\w\s-]+/g, "")
    .trim()
    .replace(/\s+/g, "_")
    .slice(0, 48);
  return cleaned || fallback;
}

function resolutionLabel(width: number, height: number): string {
  const short = Math.min(width || 0, height || 0);
  const long = Math.max(width || 0, height || 0);
  if (width > 0 && height > 0) {
    if (short >= 1080 || long >= 1920) return `${width}×${height} · Full HD`;
    if (short >= 720 || long >= 1280) return `${width}×${height} · HD`;
    if (short >= 480 || long >= 854) return `${width}×${height} · SD`;
    return `${width}×${height}`;
  }
  if (height > 0) return `${height}p`;
  return "Standard";
}

function estimateFilesize(fmt: YtDlpFormat, duration: number): number {
  if (fmt.filesize && fmt.filesize > 0) return Math.round(fmt.filesize);
  if (fmt.filesize_approx && fmt.filesize_approx > 0) return Math.round(fmt.filesize_approx);
  const kbps = Number(fmt.tbr || 0) || Number(fmt.vbr || 0) + Number(fmt.abr || 0);
  if (kbps > 0 && duration > 0) {
    return Math.round(((kbps * 1000) / 8) * duration);
  }
  return 0;
}

function mimeForExt(ext: string, kind: InstagramMediaKind): string {
  const lower = ext.toLowerCase();
  if (kind === "audio") {
    if (lower === "mp3") return "audio/mpeg";
    if (lower === "m4a" || lower === "mp4") return "audio/mp4";
    if (lower === "webm" || lower === "opus") return "audio/webm";
    return "audio/mpeg";
  }
  if (lower === "webm") return "video/webm";
  return "video/mp4";
}

async function acquireResolveSlot(): Promise<() => void> {
  if (activeResolves >= MAX_CONCURRENT) {
    await new Promise<void>((resolve) => waitingResolves.push(resolve));
  }
  activeResolves += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeResolves -= 1;
    const next = waitingResolves.shift();
    if (next) next();
  };
}

function runCommand(
  cmd: string,
  args: string[],
  timeoutMs: number,
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((done) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;

    const proc = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill("SIGKILL");
    }, timeoutMs);

    proc.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    proc.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    proc.on("error", (err) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      done({ stdout, stderr: err.message, code: -1 });
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      done({ stdout, stderr: timedOut ? "Command timed out." : stderr, code: code ?? -1 });
    });
  });
}

function friendlyYtDlpError(stderr: string): InstagramError {
  const low = stderr.toLowerCase();
  if (low.includes("timed out")) {
    return new InstagramError("TIMEOUT", "Instagram took too long to respond. Try again in a moment.", 504);
  }
  if (low.includes("login required") || low.includes("log in") || low.includes("sign in") || low.includes("cookies")) {
    return new InstagramError(
      "LOGIN_REQUIRED",
      "This Instagram reel requires login or is private. Only public reels can be downloaded.",
      403,
    );
  }
  if (low.includes("private") || low.includes("not available") || low.includes("does not exist") || low.includes("404")) {
    return new InstagramError(
      "UNAVAILABLE",
      "This reel is private, deleted, or unavailable right now.",
      404,
    );
  }
  if (low.includes("rate-limit") || low.includes("rate limit") || low.includes("429") || low.includes("too many")) {
    return new InstagramError(
      "RATE_LIMITED",
      "Instagram rate-limited this server temporarily. Please retry in a minute.",
      429,
    );
  }
  if (low.includes("empty media response") || low.includes("no video formats")) {
    return new InstagramError(
      "NO_VIDEO",
      "No downloadable video was found at this link (it may be an image-only post or login-gated).",
      422,
    );
  }
  if (low.includes("enoent") || low.includes("not found")) {
    return new InstagramError("YTDLP_MISSING", "yt-dlp is not available on this server.", 503);
  }
  return new InstagramError(
    "EXTRACT_FAILED",
    "Could not fetch this Instagram reel. Make sure the link is public and valid.",
    502,
  );
}

function buildOptions(
  entry: YtDlpEntry,
  baseName: string,
  duration: number,
  ffmpegAvailable: boolean,
): { options: InstagramOption[]; optionMap: Map<string, InternalOption> } {
  const formats = Array.isArray(entry.formats) ? entry.formats : [];
  const optionMap = new Map<string, InternalOption>();

  const muxedRaw: YtDlpFormat[] = [];
  const videoOnlyRaw: YtDlpFormat[] = [];
  const audioOnlyRaw: YtDlpFormat[] = [];

  for (const f of formats) {
    if (!f || !f.url || !isAllowedInstagramCdnUrl(f.url)) continue;
    const vUnknown = f.vcodec === undefined || f.vcodec === null || f.vcodec === "";
    const aUnknown = f.acodec === undefined || f.acodec === null || f.acodec === "" || f.acodec === "none";
    const hasVideo = Boolean(f.vcodec && f.vcodec !== "none");
    const hasAudio = Boolean(f.acodec && f.acodec !== "none");
    // Instagram progressive MP4s (format_id "0", "1", "2", "3") omit vcodec and sometimes emit acodec: "none" in yt-dlp >=2026.12.
    if ((hasVideo && hasAudio) || (vUnknown && aUnknown && (f.ext || "mp4").toLowerCase() === "mp4")) {
      muxedRaw.push(f);
    } else if (hasVideo) {
      videoOnlyRaw.push(f);
    } else if (hasAudio) {
      audioOnlyRaw.push(f);
    }
  }

  const scoreVideo = (f: YtDlpFormat) =>
    (Number(f.height || 0) * Number(f.width || 0)) * 1000 + Number(f.tbr || f.vbr || 0);
  muxedRaw.sort((a, b) => scoreVideo(b) - scoreVideo(a));
  videoOnlyRaw.sort((a, b) => scoreVideo(b) - scoreVideo(a));
  audioOnlyRaw.sort((a, b) => Number(b.abr || b.tbr || 0) - Number(a.abr || a.tbr || 0));

  const seenMuxed = new Set<string>();
  const muxed: YtDlpFormat[] = [];
  for (const f of muxedRaw) {
    const basePath = (() => {
      try {
        return new URL(f.url || "").pathname;
      } catch {
        return f.format_id || "";
      }
    })();
    const key =
      f.width || f.height
        ? `${f.width || 0}x${f.height || 0}:${f.ext || "mp4"}:${Math.round((f.tbr || 0) / 50)}`
        : `path:${basePath}`;
    if (seenMuxed.has(key)) continue;
    seenMuxed.add(key);
    muxed.push(f);
  }

  const seenVideo = new Set<string>();
  const videoOnly: YtDlpFormat[] = [];
  for (const f of videoOnlyRaw) {
    const key = `${f.width || 0}x${f.height || 0}:${f.ext || "mp4"}:${Math.round((f.tbr || f.vbr || 0) / 50)}`;
    if (seenVideo.has(key)) continue;
    seenVideo.add(key);
    videoOnly.push(f);
  }

  const seenAudio = new Set<string>();
  const audioOnly: YtDlpFormat[] = [];
  for (const f of audioOnlyRaw) {
    const key = `${f.ext || "m4a"}:${Math.round((f.abr || f.tbr || 0) / 16)}`;
    if (seenAudio.has(key)) continue;
    seenAudio.add(key);
    audioOnly.push(f);
  }

  const out: InstagramOption[] = [];
  const bestVideo = videoOnly[0] ?? null;
  const bestAudio = audioOnly[0] ?? null;
  // Many Instagram reels omit a separate DASH audio track and only include audio inside progressive muxed MP4 ("1"/"2"/"3").
  // Fall back to muxed[0] as the audio source so EVERY HD resolution still gets merged with audio!
  const audioSource = bestAudio ?? muxed[0] ?? null;

  const canDeliverUniversal = (v?: YtDlpFormat | null) =>
    Boolean(v && (isH264Codec(v.vcodec) || ALLOW_VIDEO_TRANSCODE));

  // On low-RAM hosts (e.g. 2.7 GiB tablet), prefer the zero-CPU progressive H.264 MP4 as BEST so
  // QuickTime/iPhone play it cleanly without spawning memory-heavy libx264.
  const preferMuxedAsBest =
    muxed.length > 0 && Boolean(bestVideo && !canDeliverUniversal(bestVideo));

  const pushMergedOption = (v: YtDlpFormat, id: string, isPrimary: boolean, tierSuffix = "") => {
    if (!audioSource) return;
    const w = Number(v.width || 0);
    const h = Number(v.height || 0);
    const totalEst = estimateFilesize(v, duration) + (bestAudio ? estimateFilesize(bestAudio, duration) : 0);
    const audioBitrate = bestAudio ? Number(bestAudio.abr || bestAudio.tbr || 0) : 64;
    const bitrate = Math.round(Number(v.tbr || v.vbr || 0) + audioBitrate);
    const vIsH264 = isH264Codec(v.vcodec);
    const vTag = shortVideoCodecLabel(v.vcodec) || "HD";
    const sublabel = vIsH264
      ? `MP4 · H.264 + AAC${tierSuffix} (Universal · Fast Remux)`
      : ALLOW_VIDEO_TRANSCODE
        ? `MP4 · H.264 + AAC${tierSuffix} (With Audio · Universal)`
        : `MP4 · ${vTag} + AAC${tierSuffix} (Zero-lag · Android / Chrome / VLC)`;
    const opt: InternalOption = {
      id,
      label: resolutionLabel(w, h),
      sublabel,
      kind: "merged",
      ext: "mp4",
      mime: "video/mp4",
      width: w,
      height: h,
      fps: Number(v.fps || 0),
      bitrateKbps: bitrate,
      filesize: totalEst,
      best: isPrimary && !preferMuxedAsBest ? true : undefined,
      mode: "merge",
      videoCodec: v.vcodec,
      audioCodec: bestAudio?.acodec || audioSource.acodec,
      filename: `${baseName}_${h || "hd"}p.mp4`,
      videoUrl: v.url,
      audioUrl: audioSource.url,
      videoHeaders: sanitizeHeaders(v.http_headers || entry.http_headers),
      audioHeaders: sanitizeHeaders(audioSource.http_headers || entry.http_headers),
    };
    optionMap.set(id, opt);
    out.push(toPublicOption(opt));
  };

  // 1) Progressive H.264 muxed MP4 comes first when low-RAM tablet skips libx264 transcode.
  const pushMuxedOptions = (markFirstBest: boolean) => {
    muxed.forEach((f, idx) => {
      const w = Number(f.width || 0);
      const h = Number(f.height || 0);
      const ext = (f.ext || "mp4").toLowerCase();
      const id = `muxed-${idx}`;
      const isTop = markFirstBest && idx === 0;
      const vTag = shortVideoCodecLabel(f.vcodec);
      const opt: InternalOption = {
        id,
        label: w > 0 || h > 0 ? resolutionLabel(w, h) : "Standard HD MP4",
        sublabel: `${ext.toUpperCase()}${vTag ? ` · ${vTag} + AAC` : " · Video + Audio"} (Universal · Instant)`,
        kind: "muxed",
        ext,
        mime: mimeForExt(ext, "muxed"),
        width: w,
        height: h,
        fps: Number(f.fps || 0),
        bitrateKbps: Math.round(Number(f.tbr || 0)),
        filesize: estimateFilesize(f, duration),
        best: isTop || undefined,
        mode: "direct",
        filename: `${baseName}_${h || "direct"}p.${ext}`,
        url: f.url,
        headers: sanitizeHeaders(f.http_headers || entry.http_headers),
      };
      optionMap.set(id, opt);
      out.push(toPublicOption(opt));
    });
  };

  if (preferMuxedAsBest) {
    pushMuxedOptions(true);
  }

  // Merged DASH HD options — merge EVERY distinct HD/SD video tier WITH audio (using audioOnly or muxed[0] fallback).
  if (ffmpegAvailable && audioSource && videoOnly.length > 0) {
    // Count tiers per resolution so duplicates get crisp labels (Ultra / High / Balanced / Saver).
    const resCounts = new Map<string, number>();
    for (const v of videoOnly) {
      const k = `${v.width || 0}x${v.height || 0}`;
      resCounts.set(k, (resCounts.get(k) || 0) + 1);
    }
    const resSeen = new Map<string, number>();
    const tierNames = ["Max Quality", "High", "Balanced", "Data Saver"];

    videoOnly.forEach((v, idx) => {
      const k = `${v.width || 0}x${v.height || 0}`;
      const pos = resSeen.get(k) || 0;
      resSeen.set(k, pos + 1);
      const totalForRes = resCounts.get(k) || 1;
      const tier = totalForRes > 1 ? ` · ${tierNames[pos] || `Tier ${pos + 1}`}` : "";
      const id = idx === 0 ? "merged-best" : `merged-${idx}`;
      pushMergedOption(v, id, idx === 0, tier);
    });
  }

  if (!preferMuxedAsBest) {
    pushMuxedOptions(out.length === 0);
  }

  // 3) Audio-only options (native M4A/etc. + MP3 extract via ffmpeg)
  audioOnly.slice(0, 3).forEach((f, idx) => {
    const ext = (f.ext || "m4a").toLowerCase();
    const abr = Math.round(Number(f.abr || f.tbr || 0));
    const id = `audio-${idx}`;
    const opt: InternalOption = {
      id,
      label: abr > 0 ? `Audio · ${abr} kbps` : "Original Audio",
      sublabel: `${ext.toUpperCase()} · Audio Only`,
      kind: "audio",
      ext,
      mime: mimeForExt(ext, "audio"),
      width: 0,
      height: 0,
      fps: 0,
      bitrateKbps: abr,
      filesize: estimateFilesize(f, duration),
      mode: "direct",
      filename: `${baseName}_audio.${ext}`,
      url: f.url,
      headers: sanitizeHeaders(f.http_headers || entry.http_headers),
    };
    optionMap.set(id, opt);
    out.push(toPublicOption(opt));
  });

  if (ffmpegAvailable && (bestAudio || muxed[0])) {
    const src = bestAudio || muxed[0];
    const id = "audio-mp3";
    const estMp3 = duration > 0 ? Math.round(((192 * 1000) / 8) * duration) : 0;
    const opt: InternalOption = {
      id,
      label: "Audio · MP3 192 kbps",
      sublabel: "MP3 · Converted Audio",
      kind: "audio",
      ext: "mp3",
      mime: "audio/mpeg",
      width: 0,
      height: 0,
      fps: 0,
      bitrateKbps: 192,
      filesize: estMp3,
      mode: "mp3",
      filename: `${baseName}.mp3`,
      url: src.url,
      headers: sanitizeHeaders(src.http_headers || entry.http_headers),
    };
    optionMap.set(id, opt);
    out.push(toPublicOption(opt));
  }

  // 4) Only expose video-only streams when audio merging is truly unavailable (no ffmpeg and no audio source).
  if (!(ffmpegAvailable && audioSource)) {
    videoOnly.slice(0, 4).forEach((f, idx) => {
      const w = Number(f.width || 0);
      const h = Number(f.height || 0);
      const ext = (f.ext || "mp4").toLowerCase();
      const id = `video-${idx}`;
      const vTag = shortVideoCodecLabel(f.vcodec);
      const opt: InternalOption = {
        id,
        label: resolutionLabel(w, h),
        sublabel: `${ext.toUpperCase()}${vTag ? ` · ${vTag}` : ""} · Video Only (No Audio)`,
        kind: "video",
        ext,
        mime: mimeForExt(ext, "video"),
        width: w,
        height: h,
        fps: Number(f.fps || 0),
        bitrateKbps: Math.round(Number(f.tbr || f.vbr || 0)),
        filesize: estimateFilesize(f, duration),
        mode: "direct",
        filename: `${baseName}_${h || "hd"}p_noaudio.${ext}`,
        url: f.url,
        headers: sanitizeHeaders(f.http_headers || entry.http_headers),
      };
      optionMap.set(id, opt);
      out.push(toPublicOption(opt));
    });
  }

    // Mark fallback best if nothing else was flagged
  if (out.length > 0 && !out.some((o) => o.best)) {
    out[0].best = true;
  }

  return { options: out, optionMap };
}

function toPublicOption(opt: InternalOption): InstagramOption {
  return {
    id: opt.id,
    label: opt.label,
    sublabel: opt.sublabel,
    kind: opt.kind,
    ext: opt.ext,
    mime: opt.mime,
    width: opt.width,
    height: opt.height,
    fps: opt.fps,
    bitrateKbps: opt.bitrateKbps,
    filesize: opt.filesize,
    ...(opt.best ? { best: true } : {}),
  };
}

function pickThumbnail(entry: YtDlpEntry): string {
  if (entry.thumbnail && isAllowedInstagramCdnUrl(entry.thumbnail)) return entry.thumbnail;
  const thumbs = Array.isArray(entry.thumbnails) ? entry.thumbnails : [];
  for (let i = thumbs.length - 1; i >= 0; i -= 1) {
    const u = thumbs[i]?.url;
    if (u && isAllowedInstagramCdnUrl(u)) return u;
  }
  return "";
}

export async function fetchInstagramInfo(rawUrl: string): Promise<InstagramInfoResponse> {
  const parsed = parseInstagramUrl(rawUrl);
  if (!parsed) {
    throw new InstagramError(
      "BAD_URL",
      "Please paste a valid Instagram Reel, Post, or TV link (e.g. https://www.instagram.com/reel/...).",
      400,
    );
  }

  cleanupExpiredSessions();
  const cached = infoCacheByUrl.get(parsed.url);
  if (cached && sessions.has(cached.token)) {
    return cached;
  }

  const release = await acquireResolveSlot();
  try {
    const args = [
      "--dump-single-json",
      "--no-warnings",
      "--no-progress",
      "--no-playlist",
      "--socket-timeout",
      "15",
      "--retries",
      "1",
    ];
    const cookiesFile = process.env.IG_COOKIES || process.env.YT_COOKIES || "";
    if (cookiesFile && existsSync(cookiesFile)) {
      args.push("--cookies", cookiesFile);
    }
    args.push(parsed.url);

    const res = await runCommand(YTDLP_BIN(), args, RESOLVE_TIMEOUT_MS);
    if (res.code !== 0 || !res.stdout.trim()) {
      throw friendlyYtDlpError(res.stderr || "Could not extract metadata.");
    }

    let root: YtDlpEntry;
    try {
      root = JSON.parse(res.stdout) as YtDlpEntry;
    } catch {
      throw new InstagramError("BAD_RESPONSE", "Unexpected response while reading this reel.", 502);
    }

    // If carousel/post with entries, pick the first entry containing downloadable video formats
    let entry: YtDlpEntry = root;
    if ((!entry.formats || entry.formats.length === 0) && Array.isArray(root.entries) && root.entries.length > 0) {
      entry =
        root.entries.find((e) => Array.isArray(e?.formats) && e.formats.some((f) => f?.vcodec && f.vcodec !== "none")) ??
        root.entries[0];
    }

    const duration = Math.max(0, Number(entry.duration || root.duration || 0));
    const uploader = String(entry.uploader || entry.channel || entry.uploader_id || root.uploader || "instagram").trim();
    const caption = String(entry.description || entry.title || root.title || "").trim().slice(0, 260);
    const title = caption.split(/\r?\n/)[0]?.slice(0, 80) || `Instagram ${parsed.kind === "reel" ? "Reel" : "Video"}`;
    const baseName = sanitizeFilenameBase(`${uploader}_${parsed.code}`, `tarang_ig_${parsed.code}`);
    const ffmpegAvailable = Boolean(FFMPEG_BIN());
    console.log(
      "[ig-formats]",
      parsed.code,
      `ffmpeg=${ffmpegAvailable}`,
      JSON.stringify(
        (entry.formats || []).map((f) => {
          let host = "";
          try {
            host = new URL(f?.url || "").hostname;
          } catch {}
          return {
            id: f?.format_id,
            ext: f?.ext,
            w: f?.width,
            h: f?.height,
            vc: f?.vcodec,
            ac: f?.acodec,
            host,
            ok: isAllowedInstagramCdnUrl(f?.url),
          };
        }),
      ),
    );

    // Enrich progressive MP4 formats when yt-dlp omits width/height/vcodec (Instagram IDs "0", "1", "2", "3").
    // Newer yt-dlp (2026.12+) can also emit acodec: "none" on these progressive files even when they contain AAC audio.
    if (Array.isArray(entry.formats)) {
      const unknownProg = entry.formats.find(
        (f) =>
          f &&
          f.url &&
          isAllowedInstagramCdnUrl(f.url) &&
          (f.ext || "mp4").toLowerCase() === "mp4" &&
          !f.vcodec &&
          (!f.acodec || f.acodec === "none") &&
          !f.width &&
          !f.height,
      );
      if (unknownProg?.url) {
        const probed = await probeProgressiveFormat(unknownProg.url, sanitizeHeaders(unknownProg.http_headers || entry.http_headers));
        console.log("[ig-probed]", parsed.code, probed);
        if (probed) {
          let probedPath = "";
          try {
            probedPath = new URL(unknownProg.url).pathname;
          } catch {}
          for (const f of entry.formats) {
            if (!f || !f.url || f.vcodec || (f.acodec && f.acodec !== "none") || f.width || f.height) continue;
            if ((f.ext || "mp4").toLowerCase() !== "mp4") continue;
            let fPath = "";
            try {
              fPath = new URL(f.url).pathname;
            } catch {}
            if (f.url === unknownProg.url || (probedPath && fPath === probedPath)) {
              f.width = probed.width;
              f.height = probed.height;
              f.tbr = f.tbr || probed.bitrateKbps;
              f.vcodec = probed.vcodec || undefined;
              f.acodec = probed.acodec || undefined;
            }
          }
        }
      }
    }

    const { options, optionMap } = buildOptions(entry, baseName, duration, ffmpegAvailable);
    if (options.length === 0) {
      throw new InstagramError(
        "NO_VIDEO",
        "No downloadable video or audio streams were found for this Instagram link.",
        422,
      );
    }

    const token = randomBytes(12).toString("base64url");
    const thumbUrl = pickThumbnail(entry) || pickThumbnail(root);
    const info: InstagramInfoResponse = {
      token,
      id: String(entry.id || parsed.code),
      title,
      caption,
      uploader,
      duration,
      thumbnailUrl: thumbUrl ? `/api/instagram/thumb?token=${encodeURIComponent(token)}` : "",
      sourceUrl: parsed.url,
      kind: parsed.kind,
      options,
      ffmpegAvailable,
    };

    sessions.set(token, {
      info,
      options: optionMap,
      thumbUrl,
      thumbHeaders: sanitizeHeaders(entry.http_headers || root.http_headers),
      expiresAt: Date.now() + SESSION_TTL_MS,
    });
    infoCacheByUrl.set(parsed.url, info, SESSION_TTL_MS - 60_000);
    return info;
  } finally {
    release();
  }
}

export async function proxyInstagramThumbnail(token: string): Promise<Response> {
  cleanupExpiredSessions();
  const sess = sessions.get(token);
  if (!sess || !sess.thumbUrl || !isAllowedInstagramCdnUrl(sess.thumbUrl)) {
    return new Response("Not found", { status: 404 });
  }
  try {
    const up = await fetch(sess.thumbUrl, {
      headers: sess.thumbHeaders,
      redirect: "follow",
      signal: AbortSignal.timeout(10_000),
    });
    if (!up.ok || !up.body) return new Response("Not found", { status: 404 });
    return new Response(up.body, {
      status: 200,
      headers: {
        "Content-Type": up.headers.get("content-type") || "image/jpeg",
        "Cache-Control": "private, max-age=600",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

function headerArgsForFfmpeg(headers?: SafeHeaders): string[] {
  if (!headers) return [];
  const lines = Object.entries(headers)
    .filter(([k, v]) => k.toLowerCase() !== "user-agent" && v)
    .map(([k, v]) => `${k}: ${v}`);
  const out: string[] = [];
  const ua = headers["User-Agent"] || headers["user-agent"] || BROWSER_UA;
  out.push("-user_agent", ua);
  if (lines.length > 0) {
    out.push("-headers", lines.join("\r\n") + "\r\n");
  }
  return out;
}

function streamTempFileResponse(filePath: string, mime: string, filename: string): Response {
  const size = statSync(filePath).size;
  if (size <= 0 || size > MAX_DOWNLOAD_BYTES) {
    void unlink(filePath).catch(() => {});
    throw new InstagramError("TOO_LARGE", "This file exceeds the 150 MB server limit.", 413);
  }

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    void unlink(filePath).catch(() => {});
  };

  const nodeStream = createReadStream(filePath);
  nodeStream.on("close", cleanup);
  nodeStream.on("error", cleanup);

  const webStream = Readable.toWeb(nodeStream) as unknown as ReadableStream<Uint8Array>;
  return new Response(webStream, {
    status: 200,
    headers: {
      "Content-Type": mime,
      "Content-Length": String(size),
      "Content-Disposition": `attachment; filename="${filename.replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

const JOB_TTL_MS = 3 * 60_000;
const MAX_ACTIVE_FFMPEG_JOBS = 1;
const MAX_QUEUED_JOBS = 20;

type JobStatus = "queued" | "processing" | "ready" | "error" | "cancelled";

type PrepareJob = {
  id: string;
  key: string;
  status: JobStatus;
  createdAt: number;
  startedAt?: number;
  expiresAt: number;
  filePath?: string;
  outPath: string;
  ffmpegBin: string;
  args: string[];
  mime: string;
  filename: string;
  label: string;
  title: string;
  size?: number;
  error?: string;
};

const jobs = new Map<string, PrepareJob>();
const jobKeyToId = new Map<string, string>();
const jobQueue: string[] = [];
const recentEncodeMs: number[] = [8_000, 10_000];
let activeFfmpegJobs = 0;

function averageEncodeSec(): number {
  if (!recentEncodeMs.length) return 10;
  const avg = recentEncodeMs.reduce((sum, v) => sum + v, 0) / recentEncodeMs.length;
  return Math.max(4, Math.round(avg / 1000));
}

function recordEncodeDuration(ms: number): void {
  if (!Number.isFinite(ms) || ms < 500 || ms > FFMPEG_TIMEOUT_MS + 10_000) return;
  recentEncodeMs.push(ms);
  while (recentEncodeMs.length > 6) recentEncodeMs.shift();
}

function queuePositionFor(jobId: string): number {
  const idx = jobQueue.indexOf(jobId);
  return idx >= 0 ? idx + 1 : 0;
}

function estimateEtaSec(job: PrepareJob): number {
  const avgSec = averageEncodeSec();
  if (job.status === "ready" || job.status === "error" || job.status === "cancelled") return 0;
  if (job.status === "processing") {
    const runningSec = Math.max(0, (Date.now() - (job.startedAt || job.createdAt)) / 1000);
    return Math.max(2, Math.round(avgSec - runningSec));
  }
  const pos = queuePositionFor(job.id);
  if (pos <= 0) return avgSec;
  let activeRem = 0;
  if (activeFfmpegJobs > 0) {
    for (const j of jobs.values()) {
      if (j.status === "processing") {
        const runSec = Math.max(0, (Date.now() - (j.startedAt || j.createdAt)) / 1000);
        activeRem = Math.max(2, avgSec - runSec);
        break;
      }
    }
  }
  return Math.max(2, Math.round(activeRem + pos * avgSec));
}

function cleanupExpiredJobs(): void {
  const now = Date.now();
  for (const [id, job] of jobs) {
    if (job.status === "queued" || job.status === "processing") continue;
    if (job.expiresAt <= now) {
      jobs.delete(id);
      if (jobKeyToId.get(job.key) === id) jobKeyToId.delete(job.key);
      if (job.filePath) void unlink(job.filePath).catch(() => {});
    }
  }
}

function drainQueue(): void {
  while (activeFfmpegJobs < MAX_ACTIVE_FFMPEG_JOBS && jobQueue.length > 0) {
    const nextId = jobQueue.shift()!;
    const job = jobs.get(nextId);
    if (!job || job.status !== "queued") continue;

    job.status = "processing";
    job.startedAt = Date.now();
    activeFfmpegJobs += 1;
    const runStarted = job.startedAt;

    void runCommand(job.ffmpegBin, job.args, FFMPEG_TIMEOUT_MS)
      .then((res) => {
        if (job.status === "cancelled") {
          void unlink(job.outPath).catch(() => {});
          return;
        }
        if (res.code !== 0 || !existsSync(job.outPath)) {
          void unlink(job.outPath).catch(() => {});
          job.status = "error";
          job.error = res.stderr.includes("timed out")
            ? "HD conversion timed out on server. Please use Fast Direct (720p H.264)."
            : "Could not convert this HD download. Please use Fast Direct (720p H.264).";
          job.expiresAt = Date.now() + 60_000;
          return;
        }
        const size = statSync(job.outPath).size;
        if (size <= 0 || size > MAX_DOWNLOAD_BYTES) {
          void unlink(job.outPath).catch(() => {});
          job.status = "error";
          job.error = size > MAX_DOWNLOAD_BYTES ? "This file exceeds the 150 MB server limit." : "Converted file was empty.";
          job.expiresAt = Date.now() + 60_000;
          return;
        }
        recordEncodeDuration(Date.now() - runStarted);
        job.filePath = job.outPath;
        job.size = size;
        job.status = "ready";
        job.expiresAt = Date.now() + JOB_TTL_MS;
      })
      .catch(() => {
        void unlink(job.outPath).catch(() => {});
        if (job.status !== "cancelled") {
          job.status = "error";
          job.error = "Could not process this download. Please try Fast Direct.";
          job.expiresAt = Date.now() + 60_000;
        }
      })
      .finally(() => {
        activeFfmpegJobs = Math.max(0, activeFfmpegJobs - 1);
        drainQueue();
      });
  }
}

export function getInstagramQueueSnapshot(): {
  active: number;
  waiting: number;
  maxActive: number;
  maxWaiting: number;
  avgSec: number;
} {
  cleanupExpiredJobs();
  return {
    active: activeFfmpegJobs,
    waiting: jobQueue.length,
    maxActive: MAX_ACTIVE_FFMPEG_JOBS,
    maxWaiting: MAX_QUEUED_JOBS,
    avgSec: averageEncodeSec(),
  };
}

export function cancelInstagramJob(jobId: string): { ok: boolean; status: JobStatus } {
  const job = jobs.get(jobId);
  if (!job) return { ok: false, status: "cancelled" };
  if (job.status === "queued") {
    const idx = jobQueue.indexOf(jobId);
    if (idx >= 0) jobQueue.splice(idx, 1);
    job.status = "cancelled";
    job.expiresAt = Date.now() + 30_000;
    if (jobKeyToId.get(job.key) === jobId) jobKeyToId.delete(job.key);
    return { ok: true, status: "cancelled" };
  }
  return { ok: false, status: job.status };
}

function buildFfmpegArgs(opt: InternalOption, outPath: string): string[] {
  if (opt.mode === "merge") {
    if (!opt.videoUrl || !opt.audioUrl || !isAllowedInstagramCdnUrl(opt.videoUrl) || !isAllowedInstagramCdnUrl(opt.audioUrl)) {
      throw new InstagramError("BAD_SOURCE", "Invalid upstream video/audio URL.", 400);
    }
    const copyVideo = isH264Codec(opt.videoCodec) || !ALLOW_VIDEO_TRANSCODE;
    const copyAudio = isAacLcCodec(opt.audioCodec) || !ALLOW_VIDEO_TRANSCODE;
    return [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      ...headerArgsForFfmpeg(opt.videoHeaders),
      "-i",
      opt.videoUrl,
      ...headerArgsForFfmpeg(opt.audioHeaders),
      "-i",
      opt.audioUrl,
      "-map",
      "0:v:0",
      "-map",
      "1:a:0?",
      // On <=4 GiB tablets, stream-copy (-c copy) uses ~15 MB RAM instead of 500-800 MB libx264 (zero OOM/restart).
      // On >4 GiB hosts (Mac/server), transcode VP9/AV1 to universal H.264 + AAC.
      ...(copyVideo
        ? ["-c:v", "copy"]
        : ["-c:v", "libx264", "-preset", "superfast", "-crf", "23", "-pix_fmt", "yuv420p", "-threads", "2"]),
      ...(copyAudio ? ["-c:a", "copy"] : ["-c:a", "aac", "-b:a", "128k"]),
      "-shortest",
      "-movflags",
      "+faststart",
      outPath,
    ];
  }
  if (!opt.url || !isAllowedInstagramCdnUrl(opt.url)) {
    throw new InstagramError("BAD_SOURCE", "Invalid upstream audio URL.", 400);
  }
  return [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    ...headerArgsForFfmpeg(opt.headers),
    "-i",
    opt.url,
    "-vn",
    "-c:a",
    "libmp3lame",
    "-b:a",
    "192k",
    outPath,
  ];
}

export function prepareInstagramJob(token: string, optionId: string): {
  status: JobStatus;
  jobId?: string;
  position?: number;
  queueLength?: number;
  activeJobs?: number;
  etaSec?: number;
  downloadUrl?: string;
  size?: number;
} {
  cleanupExpiredSessions();
  cleanupExpiredJobs();
  const sess = sessions.get(token);
  if (!sess) {
    throw new InstagramError("EXPIRED", "Download link expired. Please fetch the reel link again.", 404);
  }
  const opt = sess.options.get(optionId);
  if (!opt) {
    throw new InstagramError("BAD_FORMAT", "Selected download quality option was not found.", 404);
  }
  if (opt.mode === "direct") {
    return {
      status: "ready",
      position: 0,
      queueLength: jobQueue.length,
      activeJobs: activeFfmpegJobs,
      etaSec: 0,
      downloadUrl: `/api/instagram/download?token=${encodeURIComponent(token)}&format=${encodeURIComponent(optionId)}`,
    };
  }

  const key = `${token}:${optionId}`;
  const existingId = jobKeyToId.get(key);
  if (existingId) {
    const existing = jobs.get(existingId);
    if (existing && (existing.status === "queued" || existing.status === "processing")) {
      return {
        status: existing.status,
        jobId: existing.id,
        position: queuePositionFor(existing.id),
        queueLength: jobQueue.length,
        activeJobs: activeFfmpegJobs,
        etaSec: estimateEtaSec(existing),
      };
    }
    if (existing && existing.status === "ready" && existing.filePath && existsSync(existing.filePath)) {
      return {
        status: "ready",
        jobId: existing.id,
        position: 0,
        queueLength: jobQueue.length,
        activeJobs: activeFfmpegJobs,
        etaSec: 0,
        downloadUrl: `/api/instagram/file?job=${encodeURIComponent(existing.id)}`,
        size: existing.size,
      };
    }
  }

  const ffmpeg = FFMPEG_BIN();
  if (!ffmpeg) {
    throw new InstagramError("FFMPEG_MISSING", "ffmpeg is required for merged HD / MP3 downloads on this server.", 503);
  }
  if (jobQueue.length >= MAX_QUEUED_JOBS) {
    throw new InstagramError(
      "QUEUE_FULL",
      `Conversion queue is full (${MAX_QUEUED_JOBS} waiting). Try Fast Direct (720p H.264) or retry shortly.`,
      429,
    );
  }

  const jobId = randomBytes(10).toString("base64url");
  const stamp = `${Date.now()}_${randomBytes(5).toString("hex")}`;
  const outPath = join(tmpdir(), `tarang_ig_${stamp}.${opt.ext}`);
  const args = buildFfmpegArgs(opt, outPath);

  const job: PrepareJob = {
    id: jobId,
    key,
    status: "queued",
    createdAt: Date.now(),
    expiresAt: Date.now() + JOB_TTL_MS,
    outPath,
    ffmpegBin: ffmpeg,
    args,
    mime: opt.mime,
    filename: opt.filename,
    label: opt.label,
    title: sess.info.title.slice(0, 48),
  };
  jobs.set(jobId, job);
  jobKeyToId.set(key, jobId);
  jobQueue.push(jobId);

  drainQueue();

  return {
    status: job.status,
    jobId: job.id,
    position: queuePositionFor(job.id),
    queueLength: jobQueue.length,
    activeJobs: activeFfmpegJobs,
    etaSec: estimateEtaSec(job),
  };
}

export function getInstagramJobStatus(jobId: string): {
  jobId: string;
  status: JobStatus;
  position: number;
  queueLength: number;
  activeJobs: number;
  etaSec: number;
  elapsedSec: number;
  label: string;
  title: string;
  downloadUrl?: string;
  size?: number;
  error?: string;
} {
  cleanupExpiredJobs();
  const job = jobs.get(jobId);
  if (!job) {
    throw new InstagramError("EXPIRED", "Conversion job expired. Please try again.", 404);
  }
  const elapsedSec = Math.max(0, Math.round((Date.now() - job.createdAt) / 1000));
  const position = queuePositionFor(job.id);
  const base = {
    jobId: job.id,
    status: job.status,
    position,
    queueLength: jobQueue.length,
    activeJobs: activeFfmpegJobs,
    etaSec: estimateEtaSec(job),
    elapsedSec,
    label: job.label,
    title: job.title,
  };
  if (job.status === "ready") {
    return {
      ...base,
      downloadUrl: `/api/instagram/file?job=${encodeURIComponent(job.id)}`,
      size: job.size,
    };
  }
  if (job.status === "error") {
    return { ...base, error: job.error || "Conversion failed." };
  }
  return base;
}

export function downloadInstagramJobFile(jobId: string): Response {
  cleanupExpiredJobs();
  const job = jobs.get(jobId);
  if (!job || job.status !== "ready" || !job.filePath || !existsSync(job.filePath)) {
    throw new InstagramError("EXPIRED", "Converted file expired or was already downloaded. Please try again.", 404);
  }
  const filePath = job.filePath;
  jobs.delete(jobId);
  if (jobKeyToId.get(job.key) === jobId) jobKeyToId.delete(job.key);
  return streamTempFileResponse(filePath, job.mime, job.filename);
}

export async function downloadInstagramOption(token: string, optionId: string): Promise<Response> {
  cleanupExpiredSessions();
  const sess = sessions.get(token);
  if (!sess) {
    throw new InstagramError("EXPIRED", "Download link expired. Please fetch the reel link again.", 404);
  }
  const opt = sess.options.get(optionId);
  if (!opt) {
    throw new InstagramError("BAD_FORMAT", "Selected download quality option was not found.", 404);
  }

  if (opt.mode === "direct") {
    if (!opt.url || !isAllowedInstagramCdnUrl(opt.url)) {
      throw new InstagramError("BAD_SOURCE", "Invalid upstream media URL.", 400);
    }
    const up = await fetch(opt.url, {
      headers: opt.headers,
      redirect: "follow",
      signal: AbortSignal.timeout(30_000),
    });
    if (!up.ok || !up.body) {
      throw new InstagramError("UPSTREAM_FAILED", `Instagram CDN returned HTTP ${up.status}. Please re-fetch the link.`, 502);
    }
    const contentLen = Number(up.headers.get("content-length") || 0);
    if (contentLen > MAX_DOWNLOAD_BYTES) {
      void up.body.cancel().catch(() => {});
      throw new InstagramError("TOO_LARGE", "This file exceeds the 150 MB server limit.", 413);
    }
    const headers = new Headers({
      "Content-Type": opt.mime || up.headers.get("content-type") || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${opt.filename.replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    if (contentLen > 0) headers.set("Content-Length", String(contentLen));
    return new Response(up.body, { status: 200, headers });
  }

  const ffmpeg = FFMPEG_BIN();
  if (!ffmpeg) {
    throw new InstagramError("FFMPEG_MISSING", "ffmpeg is required for merged HD / MP3 downloads on this server.", 503);
  }

  const stamp = `${Date.now()}_${randomBytes(6).toString("hex")}`;
  const outPath = join(tmpdir(), `tarang_ig_${stamp}.${opt.ext}`);
  const args = buildFfmpegArgs(opt, outPath);

  const res = await runCommand(ffmpeg, args, FFMPEG_TIMEOUT_MS);
  if (res.code !== 0 || !existsSync(outPath)) {
    void unlink(outPath).catch(() => {});
    throw new InstagramError("MERGE_FAILED", "Could not process this HD download. Try the direct MP4 option instead.", 502);
  }

  return streamTempFileResponse(outPath, opt.mime, opt.filename);
}
