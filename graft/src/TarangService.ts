import { getJamRoomState, type SerializedJamRoom } from "../../server/jam.ts";
import {
  getLoungeSnapshot,
  leavePresence as leaveLoungePresence,
  postLoungeMessage,
  updatePresence as updateLoungePresence,
  type LoungeMessage,
  type SerializedLoungeListener,
} from "../../server/lounge.ts";
import { fetchLyrics, findSongsByLyric, type LyricsResult } from "../../server/lyrics.ts";
import { saavnSearch } from "../../server/saavn.ts";
import { searchTracks, type Track } from "../../server/youtube.ts";

/**
 * Graftcode Receiver for Tarang.
 *
 * Plain public methods exposed directly via Graftcode Gateway (`gg`)
 * without hand-written REST controllers or HTTP client boilerplate.
 */
export class TarangService {
  public async pingPresence(
    visitorId: string,
    name?: string,
    track?: Track | null,
    jamCode?: string | null,
  ): Promise<{ activeVisitors: number }> {
    const activeVisitors = updateLoungePresence({
      id: visitorId,
      name,
      track,
      jamCode,
    });
    return { activeVisitors };
  }

  public async leavePresence(visitorId: string): Promise<{ activeVisitors: number }> {
    return { activeVisitors: leaveLoungePresence(visitorId) };
  }

  public async getLounge(): Promise<{
    activeVisitors: number;
    listeners: SerializedLoungeListener[];
    messages: LoungeMessage[];
  }> {
    return getLoungeSnapshot();
  }

  public async sendChat(
    visitorId: string,
    senderName: string,
    text: string,
    track?: Track | null,
  ): Promise<{ ok: boolean; message?: LoungeMessage; error?: string }> {
    return postLoungeMessage({
      senderId: visitorId,
      senderName,
      text,
      track,
    });
  }

  public async search(query: string, limit = 20, country = "IN"): Promise<Track[]> {
    const clean = query.trim();
    if (clean.length < 2) return [];
    const cap = Math.min(Math.max(limit, 1), 40);

    let tracks = await saavnSearch(clean, cap).catch(() => []);
    const words = clean.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
    if (tracks.length < 4 && words.length >= 3) {
      const lyricHits = await findSongsByLyric(clean, 3).catch(() => []);
      for (const hit of lyricHits) {
        const sv = await saavnSearch(`${hit.title} ${hit.artist}`.trim(), 1).catch(() => []);
        if (sv[0]) tracks = [sv[0], ...tracks.filter((t) => t.id !== sv[0].id)];
      }
    }
    if (tracks.length < Math.min(8, cap)) {
      const yt = await searchTracks(clean, cap, country).catch(() => []);
      const seen = new Set(tracks.map((t) => t.id));
      tracks = [...tracks, ...yt.filter((t) => !seen.has(t.id))];
    }
    return tracks.slice(0, cap);
  }

  public async getLyrics(
    trackId: string,
    title: string,
    artist: string,
    duration = 0,
  ): Promise<LyricsResult> {
    return fetchLyrics({
      id: trackId,
      title,
      artist,
      duration,
      thumbnail: "",
    });
  }

  public async getJamRoom(code: string): Promise<SerializedJamRoom | null> {
    return getJamRoomState(code);
  }
}

export const tarangService = new TarangService();
export default TarangService;
