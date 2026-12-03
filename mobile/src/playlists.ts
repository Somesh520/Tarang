/**
 * Playlists, saved on the phone.
 *
 * There is no account and no server, so playlists are just a JSON list in
 * AsyncStorage. Every mutation returns a new list; the caller persists it.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Track } from './youtube';

export type Playlist = {
  id: string;
  name: string;
  tracks: Track[];
  createdAt: number;
};

const STORAGE_KEY = 'tarang.playlists.v1';

function makeId(): string {
  return `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function toTrack(raw: any): Track | null {
  if (!raw || typeof raw.id !== 'string' || typeof raw.title !== 'string') return null;
  return {
    id: raw.id,
    title: raw.title,
    artist: typeof raw.artist === 'string' ? raw.artist : 'Unknown artist',
    duration: Number(raw.duration) || 0,
    thumbnail: typeof raw.thumbnail === 'string' ? raw.thumbnail : `https://i.ytimg.com/vi/${raw.id}/hqdefault.jpg`,
  };
}

function toPlaylist(raw: any): Playlist | null {
  if (!raw || typeof raw.id !== 'string' || typeof raw.name !== 'string') return null;
  const tracks = Array.isArray(raw.tracks) ? raw.tracks.map(toTrack).filter(Boolean) as Track[] : [];
  return {
    id: raw.id,
    name: raw.name,
    tracks,
    createdAt: Number(raw.createdAt) || Date.now(),
  };
}

export function newPlaylist(name: string, tracks: Track[] = []): Playlist {
  return { id: makeId(), name: name || 'New playlist', tracks, createdAt: Date.now() };
}

export function withTrack(playlist: Playlist, track: Track): Playlist {
  if (playlist.tracks.some((item) => item.id === track.id)) return playlist;
  return { ...playlist, tracks: [...playlist.tracks, track] };
}

export function withoutTrack(playlist: Playlist, trackId: string): Playlist {
  return { ...playlist, tracks: playlist.tracks.filter((item) => item.id !== trackId) };
}

export async function loadPlaylists(): Promise<Playlist[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(toPlaylist).filter(Boolean) as Playlist[];
  } catch {
    return [];
  }
}

export async function savePlaylists(playlists: Playlist[]): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(playlists));
  } catch {
    /* storage is best-effort; the in-memory list still works */
  }
}
