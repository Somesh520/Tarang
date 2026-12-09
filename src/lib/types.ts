export interface AudioQualityInfo {
  itag: string;
  bitrateKbps: number;
  ext: string;
  source: "jiosaavn" | "direct" | "ytdlp";
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  duration: number;
  thumbnail: string;
  views?: string;
  downloadedAt?: number;
  sizeBytes?: number;
  playedAt?: number;
  playCount?: number;
  liked?: boolean;
  _score?: number;
}

export interface Playlist {
  id: string;
  name: string;
  tracks: Track[];
}

export interface StoreState {
  liked: Record<string, Track>;
  playlists: Playlist[];
  downloads: Record<string, Track>;
  recents: Track[];
  journal: Track[];
  lyricOffsets: Record<string, number>;
  volume: number;
  repeat: "off" | "one";
  shuffle: boolean;
  muted: boolean;
}

export interface ShelfData {
  key: string;
  title: string;
  subtitle: string;
  tracks: Track[];
  query?: string | null;
}

export interface JamMemberInfo {
  id: string;
  name: string;
  isHost: boolean;
}

export interface JamRoom {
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
  members: JamMemberInfo[];
}

export interface LyricLine {
  t: number;
  text: string;
}

export interface LyricWordTiming {
  text: string;
  start: number;
  end: number;
}

export interface LyricsResponse {
  found: boolean;
  synced: boolean;
  lines: LyricLine[];
  plain: string;
  source?: string;
  hint?: string;
}

export interface ToastItem {
  id: string;
  message: string;
  kind: "" | "ok" | "err" | "downloading";
}

export type ViewName =
  | "home"
  | "search"
  | "library"
  | "liked"
  | "playlist"
  | "on-repeat"
  | "downloads"
  | "author"
  | "feedback"
  | "support";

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
