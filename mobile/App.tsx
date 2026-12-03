import Constants from 'expo-constants';
import { LinearGradient } from 'expo-linear-gradient';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  LogBox,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { LyricLine, LyricsResult, fetchLyrics } from './src/lyrics';
import { AddToPlaylistSheet, NewPlaylistSheet, PlaylistRail, PlaylistSheet } from './src/PlaylistUI';
import { Playlist, loadPlaylists, newPlaylist, savePlaylists, withTrack, withoutTrack } from './src/playlists';
import { colors, formatTime, greeting, radius } from './src/theme';
import { WebPlayer } from './src/WebPlayer';
import { AudioFormat, Track, dedupeTracks, fetchRadio, isSameSong, resolveAudio, searchSongs } from './src/youtube';

type LyricsStatus = 'idle' | 'loading' | 'synced' | 'plain' | 'none';

const DEFAULT_QUERY = 'arijit singh';
const CHIPS = ['Bollywood', 'Punjabi', 'Lo-fi', 'A. R. Rahman', 'Prateek Kuhl'];

const TOP_PAD = Platform.OS === 'android' ? 44 : 58;

// Expo Go ships without expo-audio's Android playback service (it comes from
// the config plugin, so only a dev or standalone build has it). Calling
// setActiveForLockScreen there fails and prints two console errors per track,
// so the call is skipped entirely instead of being attempted and caught.
const IS_EXPO_GO = Boolean((Constants as unknown as { expoGoConfig?: unknown }).expoGoConfig);
const HAS_PLAYBACK_SERVICE = !IS_EXPO_GO;

LogBox.ignoreLogs([
  'Failed to activate lock screen controls',
  'Failed to start the expo-audio playback service',
]);

/** A syllable is what the singer stretches, not a character. */
function syllableWeight(token: string): number {
  if (/^\s+$/.test(token)) return 0;
  const latin = token.match(/[aeiouy]+/gi)?.length ?? 0;
  const devanagari = token.match(/[\u093E-\u094C\u0962\u0963]/g)?.length ?? 0;
  if (latin + devanagari > 0) return Math.max(1, latin + devanagari);
  return Math.max(1, Math.round(token.length / 3));
}

/**
 * LRCLIB gives one timestamp per line. Spreading the line across its syllables
 * keeps the karaoke fill on the voice instead of drifting behind it, capped by
 * ordinary ballad pacing so a long gap does not strand the last word.
 */
function wordTimings(text: string, start: number, nextStart: number) {
  const tokens = text.split(/(\s+)/).filter((token) => token.length > 0);
  const weights = tokens.map(syllableWeight);
  const total = weights.reduce((sum, weight) => sum + weight, 0) || 1;
  const gap = Math.max(0.9, nextStart - start);
  const span = Math.min(gap, Math.max(1.2, total * 0.26));
  let cursor = 0;
  return tokens.map((token, index) => {
    const at = start + (cursor / total) * span;
    cursor += weights[index];
    return { token, at };
  });
}

export default function App() {
  const [query, setQuery] = useState('');
  const [tracks, setTracks] = useState<Track[]>([]);
  const [searching, setSearching] = useState(true);
  const [current, setCurrent] = useState<Track | null>(null);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [format, setFormat] = useState<AudioFormat | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [listKey, setListKey] = useState(0);
  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);
  const [lyricsStatus, setLyricsStatus] = useState<LyricsStatus>('idle');
  const [lyricOffset, setLyricOffset] = useState(0);

  // Playlists are local; there is nothing to sync them with.
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [openPlaylistId, setOpenPlaylistId] = useState<string | null>(null);
  const [addTarget, setAddTarget] = useState<Track | null>(null);
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  // Set when a song's stream is blocked and YouTube's embedded player takes over.
  const [webTrack, setWebTrack] = useState<Track | null>(null);

  const player = useAudioPlayer(null, { updateInterval: 200 });
  const status = useAudioPlayerStatus(player);
  // Read by the watchdog, which must not re-subscribe on every 200ms tick.
  const statusRef = useRef(status);
  statusRef.current = status;
  // Last time playback position actually moved.
  const progressRef = useRef({ pos: 0, at: Date.now() });
  // Whether the user wants sound right now. expo-audio reports playing:false
  // while it sits in BUFFERING, so the watchdog cannot use that flag.
  const intendPlayRef = useRef(false);
  // Stable handles for the watchdog, which must not depend on render identity.
  const currentRef = useRef<Track | null>(null);
  const playerRef = useRef(player);
  const loadTrackRef = useRef<(track: Track, from?: number) => Promise<void>>(async () => {});
  currentRef.current = current;
  playerRef.current = player;

  const tracksRef = useRef<Track[]>([]);
  const indexRef = useRef(-1);
  const finishedRef = useRef(false);
  const extendingRef = useRef(false);
  // Which track is loading and how many stream fallbacks it has used.
  const attemptRef = useRef<{ id: string; tries: number; handledError: string | null }>({
    id: '',
    tries: 0,
    handledError: null,
  });
  // Songs whose native stream failed, so play opens the embedded player.
  const failedRef = useRef<Set<string>>(new Set());

  tracksRef.current = tracks;
  indexRef.current = currentIndex;

  useEffect(() => {
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
    }).catch(() => {});
  }, []);

  useEffect(() => {
    loadPlaylists()
      .then(setPlaylists)
      .catch(() => {});
  }, []);

  const runSearch = useCallback(async (raw: string) => {
    const q = raw.trim();
    if (q.length < 2) return;
    setSearching(true);
    setError(null);
    try {
      const found = await searchSongs(q, 25);
      setTracks(found);
      setListKey((key) => key + 1);
      if (!found.length) setError('No songs for that search.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Search failed.');
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    runSearch(DEFAULT_QUERY);
  }, [runSearch]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const handle = setTimeout(() => runSearch(q), 450);
    return () => clearTimeout(handle);
  }, [query, runSearch]);

  const makePlaylist = useCallback((rawName: string, track?: Track | null) => {
    const playlist = newPlaylist(rawName.trim() || 'New playlist', track ? [track] : []);
    setPlaylists((prev) => {
      const next = [...prev, playlist];
      void savePlaylists(next);
      return next;
    });
  }, []);

  const addToPlaylist = useCallback((playlistId: string, track: Track) => {
    setPlaylists((prev) => {
      const next = prev.map((playlist) => (playlist.id === playlistId ? withTrack(playlist, track) : playlist));
      void savePlaylists(next);
      return next;
    });
  }, []);

  const removeFromPlaylist = useCallback((playlistId: string, trackId: string) => {
    setPlaylists((prev) => {
      const next = prev.map((playlist) => (playlist.id === playlistId ? withoutTrack(playlist, trackId) : playlist));
      void savePlaylists(next);
      return next;
    });
  }, []);

  const deletePlaylist = useCallback((playlistId: string) => {
    setPlaylists((prev) => {
      const next = prev.filter((playlist) => playlist.id !== playlistId);
      void savePlaylists(next);
      return next;
    });
  }, []);

  /**
   * Some uploads are blocked for this network whichever client asks. Rather
   * than leaving a dead song, hand it to YouTube's embedded player — the same
   * iframe the website uses — inside a WebView.
   */
  const openWebPlayer = useCallback((track: Track) => {
    failedRef.current.add(track.id);
    intendPlayRef.current = false;
    try {
      playerRef.current?.pause();
    } catch {
      /* nothing was attached yet */
    }
    setLoadingId(null);
    setError(null);
    setWebTrack(track);
  }, []);
  // The watchdog interval reads this; it must not re-subscribe per render.
  const openWebPlayerRef = useRef(openWebPlayer);
  openWebPlayerRef.current = openWebPlayer;

  /**
   * Load a track, walking down a ladder when the stream will not load.
   *
   * Everything happens in the app: the phone POSTs to YouTube's InnerTube API
   * itself, gets a signed URL back, and hands that URL straight to the player.
   * No server sits in between. When a CDN host refuses the connection, each
   * attempt asks a different client for a different stream.
   */
  const loadTrack = useCallback(
    async (track: Track, from = 0) => {
      setLoadingId(track.id);
      setError(null);

      const attach = (fmt: AudioFormat) => {
        setFormat(fmt);
        if (!HAS_PLAYBACK_SERVICE) return;
        try {
          player.setActiveForLockScreen(true, {
            title: track.title,
            artist: track.artist,
            albumTitle: 'Tarang',
            artworkUrl: track.thumbnail,
          });
        } catch {
          /* the service is missing in this build; playback still works */
        }
      };

      let lastError: unknown = null;
      const lastAttempt = 2;

      for (let attempt = from; attempt <= lastAttempt; attempt += 1) {
        attemptRef.current = { id: track.id, tries: attempt, handledError: attemptRef.current.handledError };
        try {
          // The URL is minted here, on the phone, so it is bound to this
          // device's address and the player can fetch it directly.
          const fmt = await resolveAudio(track.id, Platform.OS, {
            clientOffset: attempt,
            formatRank: attempt,
          });
          attach(fmt);
          failedRef.current.delete(track.id);
          player.replace({ uri: fmt.url });
          // A new source starts at 0; without this the stall detector would
          // compare against the previous attempt's position and never fire.
          progressRef.current = { pos: 0, at: Date.now() };
          intendPlayRef.current = true;
          player.play();
          return;
        } catch (e) {
          lastError = e;
        }
      }

      setLoadingId(null);
      if (lastError) openWebPlayer(track);
    },
    [player, openWebPlayer],
  );

  const playIndex = useCallback(
    async (list: Track[], index: number) => {
      const track = list[index];
      if (!track) return;

      setCurrentIndex(index);
      setCurrent(track);
      finishedRef.current = false;
      attemptRef.current = { id: track.id, tries: 0, handledError: null };

      await loadTrack(track, 0);
      setLoadingId(null);
    },
    [loadTrack],
  );

  // A saved playlist becomes the queue, then keeps flowing like any other.
  const playPlaylist = useCallback(
    (playlist: Playlist, index = 0) => {
      if (!playlist.tracks.length) return;
      const selected = playlist.tracks[index];
      const queue = dedupeTracks(playlist.tracks);
      const queueIndex = Math.max(0, queue.findIndex((track) => selected && isSameSong(track, selected)));
      setOpenPlaylistId(null);
      setTracks(queue);
      tracksRef.current = queue;
      setListKey((key) => key + 1);
      void playIndex(queue, queueIndex);
    },
    [playIndex],
  );

  // Kept current for the watchdog, whose interval never re-subscribes.
  loadTrackRef.current = loadTrack;

  /** One button for both meanings of "play": resume, or start over after a
   *  failed stream — resuming a dead source would do nothing. */
  const togglePlay = useCallback(() => {
    if (status.playing) {
      intendPlayRef.current = false;
      player.pause();
      return;
    }
    intendPlayRef.current = true;
    if (current && failedRef.current.has(current.id)) {
      openWebPlayer(current);
      return;
    }
    if (status.error && current) {
      void loadTrack(current, 0);
      return;
    }
    player.play();
  }, [status.playing, status.error, current, player, loadTrack, openWebPlayer]);

  // A new track starts at 0; give it a fresh 12s window.
  useEffect(() => {
    progressRef.current = { pos: 0, at: Date.now() };
  }, [current]);

  // replace() loads asynchronously, so a play() issued right after it can be
  // lost and the fresh source stays paused at 0. Whenever a source finishes
  // loading while the user still wants sound, start it.
  useEffect(() => {
    if (!intendPlayRef.current) return;
    if (!status.isLoaded || status.playing || status.error) return;
    player.play();
  }, [status.isLoaded, status.playing, status.error, player]);

  /**
   * Endless queue: when the list runs out, ask YouTube Music for the radio of
   * the last song and append it, so the player never stops.
   */
  const extendQueue = useCallback(async (seed: Track): Promise<Track[]> => {
    if (extendingRef.current) return tracksRef.current;
    extendingRef.current = true;
    try {
      const more = await fetchRadio(seed, 20);
      const queued = tracksRef.current;
      const add = more.filter(
        (track) => !queued.some((existing) => existing.id === track.id || isSameSong(existing, track)),
      );
      if (!add.length) return tracksRef.current;
      const merged = [...tracksRef.current, ...add];
      tracksRef.current = merged;
      setTracks(merged);
      return merged;
    } catch {
      return tracksRef.current;
    } finally {
      extendingRef.current = false;
    }
  }, []);

  const advance = useCallback(
    async (delta: number) => {
      const list = tracksRef.current;
      if (!list.length) return;
      const next = indexRef.current + delta;

      if (next >= 0 && next < list.length) {
        await playIndex(list, next);
        return;
      }
      if (delta > 0) {
        const seed = list[indexRef.current] ?? list[list.length - 1];
        const merged = await extendQueue(seed);
        if (merged.length > list.length) await playIndex(merged, Math.min(next, merged.length - 1));
        return;
      }
      await playIndex(list, (next + list.length) % list.length);
    },
    [extendQueue, playIndex],
  );

  // Pull the next batch before the last song ends, so the queue never stalls.
  useEffect(() => {
    if (!current || !tracks.length) return;
    if (currentIndex < tracks.length - 4) return;
    void extendQueue(tracks[tracks.length - 1]);
  }, [current, currentIndex, tracks, extendQueue]);

  useEffect(() => {
    if (!current) {
      setLyrics(null);
      setLyricsStatus('idle');
      return;
    }
    let alive = true;
    setLyrics(null);
    setLyricsStatus('loading');
    setLyricOffset(0);
    fetchLyrics(current)
      .then((result) => {
        if (!alive) return;
        setLyrics(result);
        setLyricsStatus(result.synced ? 'synced' : result.plain ? 'plain' : 'none');
      })
      .catch(() => {
        if (alive) setLyricsStatus('none');
      });
    return () => {
      alive = false;
    };
  }, [current]);

  const activeLine = useMemo(() => {
    const lines = lyrics?.lines;
    if (!lines?.length) return -1;
    const now = status.currentTime + lyricOffset;
    let index = -1;
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].t <= now + 0.12) index = i;
      else break;
    }
    return index;
  }, [lyrics, status.currentTime, lyricOffset]);

  useEffect(() => {
    if (!status.didJustFinish) {
      finishedRef.current = false;
      return;
    }
    if (finishedRef.current) return;
    finishedRef.current = true;
    void advance(1);
  }, [status.didJustFinish, advance]);

  // A transfer can also fail after the URL was handed to the player (the CDN
  // refusing the connection). That arrives here, so the ladder continues.
  useEffect(() => {
    const message = status.error;
    if (!message || !current) return;
    const state = attemptRef.current;
    if (state.id !== current.id) return;
    const key = `${current.id}:${state.tries}:${message}`;
    if (state.handledError === key) return;
    state.handledError = key;
    if (state.tries < 2) {
      void loadTrack(current, state.tries + 1);
    } else {
      openWebPlayer(current);
    }
  }, [status.error, current, loadTrack, openWebPlayer]);

  // A blocked CDN does not always error: the player sits in BUFFERING with
  // isLoaded already true and no bytes. So the signal is progress, not state:
  // if the position has not moved for 12s while playback is intended, the
  // ladder moves on.
  //
  // This interval is created once and reads refs. Recreating it per render (the
  // player reports status every 200ms) would restart the 12s window forever and
  // the watchdog would never fire.
  useEffect(() => {
    const timer = setInterval(() => {
      const track = currentRef.current;
      if (!track) return;
      const snapshot = statusRef.current;
      const now = Date.now();

      if (snapshot.currentTime > progressRef.current.pos + 0.1) {
        progressRef.current = { pos: snapshot.currentTime, at: now };
        return;
      }
      if (snapshot.error || !intendPlayRef.current) return;
      if (now - progressRef.current.at < 12000) return;
      progressRef.current.at = now;

      const state = attemptRef.current;
      if (state.id !== track.id) return;
      if (state.tries < 2) {
        void loadTrackRef.current(track, state.tries + 1);
      } else {
        openWebPlayerRef.current(track);
      }
    }, 3000);
    return () => clearInterval(timer);
  }, []);

  // One circular face per artist, using the art of their first result.
  const artists = useMemo(() => {
    const seen = new Map<string, { name: string; art: string }>();
    for (const track of tracks) {
      const name = track.artist.split(',')[0].trim();
      if (!name || seen.has(name)) continue;
      seen.set(name, { name, art: track.thumbnail });
      if (seen.size >= 10) break;
    }
    return [...seen.values()];
  }, [tracks]);

  const duration = status.duration || current?.duration || 0;
  const progress = duration > 0 ? Math.min(1, status.currentTime / duration) : 0;
  const openPlaylist = useMemo(
    () => playlists.find((playlist) => playlist.id === openPlaylistId) ?? null,
    [playlists, openPlaylistId],
  );

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <LinearGradient colors={['#14170A', '#0B0B0C']} locations={[0, 0.4]} style={StyleSheet.absoluteFill} />

      <View style={[styles.screen, { paddingTop: TOP_PAD }]}>
        <Text style={styles.greeting}>{greeting()}</Text>
        <Text style={styles.headline}>
          What Will You{'\n'}Listen <Text style={styles.headlineAccent}>Today?</Text>
        </Text>

        <View style={styles.searchRow}>
          <View style={styles.searchPill}>
            <Text style={styles.searchIcon}>⌕</Text>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Song, album, artist"
              placeholderTextColor={colors.textMuted}
              style={styles.searchInput}
              returnKeyType="search"
              autoCorrect={false}
              onSubmitEditing={() => runSearch(query)}
            />
            {searching ? <ActivityIndicator size="small" color={colors.accent} /> : null}
          </View>
          <Pressable
            onPress={() => {
              setQuery('');
              runSearch(DEFAULT_QUERY);
            }}
            style={({ pressed }) => [styles.refreshBtn, pressed && styles.pressed]}
          >
            <Text style={styles.refreshGlyph}>↻</Text>
          </Pressable>
        </View>

        <FlatList
          horizontal
          data={CHIPS}
          keyExtractor={(chip) => chip}
          showsHorizontalScrollIndicator={false}
          style={styles.chips}
          contentContainerStyle={styles.chipsContent}
          renderItem={({ item }) => {
            const active = query.trim().toLowerCase() === item.toLowerCase();
            return (
              <Pressable
                onPress={() => {
                  setQuery(item);
                  runSearch(item);
                }}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{item}</Text>
              </Pressable>
            );
          }}
        />

        <PlaylistRail playlists={playlists} onOpen={setOpenPlaylistId} onCreate={() => setCreatingPlaylist(true)} />

        {artists.length > 0 ? (
          <View style={styles.artistsBlock}>
            <Text style={styles.sectionTitle}>Discover your favorite artist</Text>
            <FlatList
              horizontal
              data={artists}
              keyExtractor={(artist) => artist.name}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.artistsContent}
              renderItem={({ item }) => (
                <Pressable
                  onPress={() => {
                    setQuery(item.name);
                    runSearch(item.name);
                  }}
                  style={styles.artistCard}
                >
                  <Image source={{ uri: item.art }} style={styles.artistArt} />
                  <Text style={styles.artistName} numberOfLines={1}>
                    {item.name}
                  </Text>
                </Pressable>
              )}
            />
          </View>
        ) : null}

        {error ? (
          <Pressable onPress={() => setError(null)} style={styles.errorPill}>
            <Text style={styles.errorText}>{error}</Text>
          </Pressable>
        ) : null}

        <View style={styles.tableHead}>
          <Text style={[styles.tableCol, styles.colIndex]}>#</Text>
          <Text style={[styles.tableCol, styles.colTitle]}>Title</Text>
          <Text style={[styles.tableCol, styles.colArtist]}>Artist</Text>
          <Text style={[styles.tableCol, styles.colTime, styles.alignRight]}>Time</Text>
        </View>

        <FlatList
          key={`list-${listKey}`}
          data={tracks}
          keyExtractor={(track) => track.id}
          contentContainerStyle={{ paddingBottom: current ? 150 : 40 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={styles.empty}>
              {searching ? (
                <ActivityIndicator color={colors.accent} />
              ) : (
                <Text style={styles.emptyText}>Nothing here yet.</Text>
              )}
            </View>
          }
          renderItem={({ item, index }) => {
            const active = current?.id === item.id;
            return (
              <Pressable
                onPress={() => playIndex(tracks, index)}
                style={({ pressed }) => [styles.row, active && styles.rowActive, pressed && styles.pressed]}
              >
                <Text style={[styles.rowIndex, active && styles.rowInk]}>{String(index + 1).padStart(2, '0')}</Text>
                <Image source={{ uri: item.thumbnail }} style={styles.rowArt} />
                <View style={styles.rowTitleWrap}>
                  <Text style={[styles.rowTitle, active && styles.rowInk]} numberOfLines={1}>
                    {item.title}
                  </Text>
                </View>
                <Text style={[styles.rowArtist, active && styles.rowInkSoft]} numberOfLines={1}>
                  {item.artist}
                </Text>
                <Text style={[styles.rowTime, active && styles.rowInk]}>
                  {loadingId === item.id ? '···' : formatTime(item.duration)}
                </Text>
                <Pressable onPress={() => setAddTarget(item)} hitSlop={10} style={styles.rowAdd}>
                  <Text style={[styles.rowAddGlyph, active && styles.rowInk]}>+</Text>
                </Pressable>
              </Pressable>
            );
          }}
        />
      </View>

      {current ? (
        <MiniPlayer
          track={current}
          playing={status.playing}
          loading={loadingId === current.id}
          progress={progress}
          onToggle={togglePlay}
          onNext={() => void advance(1)}
          onOpen={() => setExpanded(true)}
        />
      ) : null}

      <Modal
        visible={expanded}
        animationType="slide"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setExpanded(false)}
      >
        <NowPlaying
          track={current}
          playing={status.playing}
          loading={current ? loadingId === current.id : false}
          progress={progress}
          position={status.currentTime}
          duration={duration}
          format={format}
          upNext={tracks.slice(currentIndex + 1, currentIndex + 4)}
          lyrics={lyrics}
          lyricsStatus={lyricsStatus}
          activeLine={activeLine}
          offset={lyricOffset}
          onChangeOffset={(delta) => setLyricOffset((value) => Math.round((value + delta) * 100) / 100)}
          onSeekTo={(seconds) => player.seekTo(seconds)}
          onClose={() => setExpanded(false)}
          onToggle={togglePlay}
          onNext={() => void advance(1)}
          onPrev={() => void advance(-1)}
          onSeek={(ratio) => {
            if (duration > 0) player.seekTo(ratio * duration);
          }}
        />
      </Modal>

      {addTarget ? (
        <AddToPlaylistSheet
          track={addTarget}
          playlists={playlists}
          onClose={() => setAddTarget(null)}
          onAdd={(playlistId) => {
            addToPlaylist(playlistId, addTarget);
            setAddTarget(null);
          }}
          onCreate={(name) => {
            makePlaylist(name, addTarget);
            setAddTarget(null);
          }}
        />
      ) : null}

      {creatingPlaylist ? (
        <NewPlaylistSheet
          onClose={() => setCreatingPlaylist(false)}
          onCreate={(name) => {
            makePlaylist(name);
            setCreatingPlaylist(false);
          }}
        />
      ) : null}

      {openPlaylist ? (
        <PlaylistSheet
          playlist={openPlaylist}
          onClose={() => setOpenPlaylistId(null)}
          onPlay={(index) => playPlaylist(openPlaylist, index)}
          onRemoveTrack={(trackId) => removeFromPlaylist(openPlaylist.id, trackId)}
          onDelete={() => {
            deletePlaylist(openPlaylist.id);
            setOpenPlaylistId(null);
          }}
        />
      ) : null}

      <WebPlayer
        track={webTrack}
        onClose={() => setWebTrack(null)}
        onNext={() => {
          setWebTrack(null);
          void advance(1);
        }}
        onRetryNative={() => {
          if (webTrack) failedRef.current.delete(webTrack.id);
          setWebTrack(null);
          if (current) void loadTrack(current, 0);
        }}
      />
    </View>
  );
}

type MiniPlayerProps = {
  track: Track;
  playing: boolean;
  loading: boolean;
  progress: number;
  onToggle: () => void;
  onNext: () => void;
  onOpen: () => void;
};

function MiniPlayer({ track, playing, loading, progress, onToggle, onNext, onOpen }: MiniPlayerProps) {
  return (
    <View style={styles.mini}>
      <View style={styles.miniBar}>
        <View style={[styles.miniBarFill, { width: `${Math.max(2, progress * 100)}%` }]} />
      </View>
      <View style={styles.miniRow}>
        <Pressable onPress={onOpen} style={styles.miniLeft}>
          <Image source={{ uri: track.thumbnail }} style={styles.miniArt} />
          <View style={styles.miniText}>
            <Text style={styles.miniTitle} numberOfLines={1}>
              {track.title}
            </Text>
            <Text style={styles.miniArtist} numberOfLines={1}>
              {track.artist}
            </Text>
          </View>
        </Pressable>
        <Pressable onPress={onToggle} hitSlop={10} style={styles.miniPlay}>
          {loading ? (
            <ActivityIndicator size="small" color={colors.accentInk} />
          ) : (
            <Text style={styles.miniPlayGlyph}>{playing ? '❚❚' : '▶'}</Text>
          )}
        </Pressable>
        <Pressable onPress={onNext} hitSlop={10} style={styles.miniNext}>
          <Text style={styles.miniNextGlyph}>⏭</Text>
        </Pressable>
      </View>
    </View>
  );
}

type NowPlayingProps = {
  track: Track | null;
  playing: boolean;
  loading: boolean;
  progress: number;
  position: number;
  duration: number;
  format: AudioFormat | null;
  upNext: Track[];
  lyrics: LyricsResult | null;
  lyricsStatus: LyricsStatus;
  activeLine: number;
  offset: number;
  onChangeOffset: (delta: number) => void;
  onSeekTo: (seconds: number) => void;
  onClose: () => void;
  onToggle: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (ratio: number) => void;
};

function NowPlaying({
  track,
  playing,
  loading,
  progress,
  position,
  duration,
  format,
  upNext,
  lyrics,
  lyricsStatus,
  activeLine,
  offset,
  onChangeOffset,
  onSeekTo,
  onClose,
  onToggle,
  onNext,
  onPrev,
  onSeek,
}: NowPlayingProps) {
  const [barWidth, setBarWidth] = useState(0);
  const [tab, setTab] = useState<'lyrics' | 'queue'>('lyrics');
  const lyricsRef = useRef<FlatList<LyricLine>>(null);

  const lines = lyrics?.lines ?? [];
  const now = position + offset;

  useEffect(() => {
    if (tab !== 'lyrics' || activeLine < 0) return;
    const target = Math.max(0, activeLine - 1);
    try {
      lyricsRef.current?.scrollToIndex({ index: target, animated: true, viewPosition: 0.4 });
    } catch {
      /* not laid out yet; the next tick catches up */
    }
  }, [activeLine, tab]);

  const nextLineTime = (index: number) => {
    if (index + 1 < lines.length) return lines[index + 1].t;
    return (duration || lines[index].t) + 4;
  };

  return (
    <View style={styles.playerRoot}>
      <StatusBar style="light" />
      {track ? (
        <Image source={{ uri: track.thumbnail }} style={styles.backdrop} blurRadius={45} />
      ) : null}
      <LinearGradient
        colors={['rgba(11,11,12,0.55)', 'rgba(11,11,12,0.9)', colors.bg]}
        locations={[0, 0.55, 1]}
        style={StyleSheet.absoluteFill}
      />

      <View style={[styles.playerScreen, { paddingTop: TOP_PAD - 18 }]}>
        <Pressable onPress={onClose} hitSlop={14} style={styles.handleWrap}>
          <View style={styles.handle} />
        </Pressable>

        {track ? (
          <>
            <View style={styles.nowHead}>
              <Image source={{ uri: track.thumbnail }} style={styles.nowArt} />
              <View style={styles.nowHeadText}>
                <Text style={styles.nowTitle} numberOfLines={1}>
                  {track.title}
                </Text>
                <Text style={styles.nowArtist} numberOfLines={1}>
                  {track.artist}
                </Text>
              </View>
              <View style={styles.syncRow}>
                <Pressable onPress={() => onChangeOffset(-0.25)} hitSlop={8} style={styles.syncBtn}>
                  <Text style={styles.syncGlyph}>−</Text>
                </Pressable>
                <Text style={styles.syncValue}>
                  {offset ? `${offset > 0 ? '+' : ''}${offset.toFixed(2)}` : 'sync'}
                </Text>
                <Pressable onPress={() => onChangeOffset(0.25)} hitSlop={8} style={styles.syncBtn}>
                  <Text style={styles.syncGlyph}>+</Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.segment}>
              <Pressable onPress={() => setTab('lyrics')} style={styles.segmentItem}>
                <Text style={[styles.segmentText, tab === 'lyrics' && styles.segmentTextActive]}>Lyrics</Text>
                {tab === 'lyrics' ? <View style={styles.segmentDot} /> : null}
              </Pressable>
              <Pressable onPress={() => setTab('queue')} style={styles.segmentItem}>
                <Text style={[styles.segmentText, tab === 'queue' && styles.segmentTextActive]}>Up next</Text>
                {tab === 'queue' ? <View style={styles.segmentDot} /> : null}
              </Pressable>
            </View>

            <View style={styles.lyricsArea}>
              {tab === 'lyrics' ? (
                lyricsStatus === 'loading' ? (
                  <ActivityIndicator color={colors.accent} style={styles.panelSpinner} />
                ) : lyricsStatus === 'synced' && lines.length ? (
                  <FlatList
                    ref={lyricsRef}
                    data={lines}
                    keyExtractor={(line, index) => `${line.t}-${index}`}
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={styles.lyricsContent}
                    onScrollToIndexFailed={(info) => {
                      lyricsRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: true });
                    }}
                    ListFooterComponent={<Text style={styles.lyricNote}>source · LRCLIB · tap a line to jump</Text>}
                    renderItem={({ item, index }) => {
                      if (index !== activeLine) {
                        return (
                          <Pressable onPress={() => onSeekTo(item.t)}>
                            <Text style={styles.lyricLine} numberOfLines={3}>
                              {item.text}
                            </Text>
                          </Pressable>
                        );
                      }
                      const words = wordTimings(item.text, item.t, nextLineTime(index));
                      return (
                        <Pressable onPress={() => onSeekTo(item.t)}>
                          <Text style={styles.lyricLineActive} numberOfLines={3}>
                            {words.map((word, wordIndex) => (
                              <Text
                                key={`${word.at}-${wordIndex}`}
                                style={now >= word.at ? styles.wordSung : styles.wordRest}
                              >
                                {word.token}
                              </Text>
                            ))}
                          </Text>
                        </Pressable>
                      );
                    }}
                  />
                ) : lyricsStatus === 'plain' && lyrics?.plain ? (
                  <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.lyricsContent}>
                    {lyrics.plain
                      .split(/\n+/)
                      .map((line) => line.trim())
                      .filter(Boolean)
                      .map((line, index) => (
                        <Text key={`${index}-${line.slice(0, 12)}`} style={styles.lyricPlain}>
                          {line}
                        </Text>
                      ))}
                    <Text style={styles.lyricNote}>source · LRCLIB · unsynced</Text>
                  </ScrollView>
                ) : lyricsStatus === 'none' ? (
                  <Text style={styles.panelEmpty}>No lyrics found for this track.</Text>
                ) : (
                  <Text style={styles.panelEmpty}>Lyrics load with the song.</Text>
                )
              ) : (
                <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.queueContent}>
                  {upNext.length ? (
                    upNext.map((item) => (
                      <View key={item.id} style={styles.queueRow}>
                        <Image source={{ uri: item.thumbnail }} style={styles.queueArt} />
                        <View style={styles.queueText}>
                          <Text style={styles.queueTitle} numberOfLines={1}>
                            {item.title}
                          </Text>
                          <Text style={styles.queueArtist} numberOfLines={1}>
                            {item.artist}
                          </Text>
                        </View>
                        <Text style={styles.queueTime}>{formatTime(item.duration)}</Text>
                      </View>
                    ))
                  ) : (
                    <Text style={styles.panelEmpty}>Nothing queued.</Text>
                  )}
                </ScrollView>
              )}
            </View>

            <Pressable
              style={styles.progressTrack}
              onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}
              onPress={(event) => {
                if (barWidth > 0) onSeek(Math.min(1, Math.max(0, event.nativeEvent.locationX / barWidth)));
              }}
            >
              <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
              <View style={[styles.progressKnob, { left: Math.max(0, progress * barWidth - 5) }]} />
            </Pressable>
            <View style={styles.timeRow}>
              <Text style={styles.time}>{formatTime(position)}</Text>
              <Text style={styles.quality}>{format ? format.label : formatTime(duration)}</Text>
            </View>

            <View style={styles.controls}>
              <Pressable onPress={onPrev} hitSlop={14}>
                <Text style={styles.controlGlyph}>⏮</Text>
              </Pressable>
              <Pressable onPress={onToggle} style={styles.playButton}>
                {loading ? (
                  <ActivityIndicator color={colors.accentInk} />
                ) : (
                  <Text style={styles.playGlyph}>{playing ? '❚❚' : '▶'}</Text>
                )}
              </Pressable>
              <Pressable onPress={onNext} hitSlop={14}>
                <Text style={styles.controlGlyph}>⏭</Text>
              </Pressable>
            </View>
          </>
        ) : (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>Pick a song to start.</Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  screen: { flex: 1, paddingHorizontal: 20 },
  pressed: { opacity: 0.75 },

  greeting: { color: colors.textMuted, fontSize: 12, letterSpacing: 0.2 },
  headline: { color: colors.text, fontSize: 31, fontWeight: '800', letterSpacing: -1, lineHeight: 36, marginTop: 6 },
  headlineAccent: { color: colors.accent, fontStyle: 'italic' },

  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18 },
  searchPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    height: 50,
    borderWidth: 1,
    borderColor: colors.line,
  },
  searchIcon: { color: colors.textMuted, fontSize: 18, marginRight: 8 },
  searchInput: { flex: 1, color: colors.text, fontSize: 14, paddingVertical: 10 },
  refreshBtn: {
    width: 50,
    height: 50,
    borderRadius: radius.md,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshGlyph: { color: colors.accentInk, fontSize: 20, fontWeight: '700' },

  chips: { marginTop: 14, height: 36, flexGrow: 0, flexShrink: 0 },
  chipsContent: { gap: 8, alignItems: 'center' },
  chip: {
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 7,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.text, fontSize: 12, fontWeight: '600' },
  chipTextActive: { color: colors.accentInk },

  artistsBlock: { marginTop: 18 },
  sectionTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  artistsContent: { gap: 14, paddingTop: 12, paddingBottom: 4 },
  artistCard: { width: 74, alignItems: 'center' },
  artistArt: { width: 68, height: 68, borderRadius: 34, backgroundColor: colors.surface },
  artistName: { color: colors.textMuted, fontSize: 11, marginTop: 7 },

  errorPill: {
    backgroundColor: 'rgba(255,107,107,0.12)',
    borderColor: 'rgba(255,107,107,0.4)',
    borderWidth: 1,
    borderRadius: radius.md,
    padding: 10,
    marginTop: 12,
  },
  errorText: { color: colors.danger, fontSize: 11, lineHeight: 16 },

  tableHead: { flexDirection: 'row', alignItems: 'center', marginTop: 18, paddingHorizontal: 8, paddingBottom: 6 },
  tableCol: { color: colors.textMuted, fontSize: 10, letterSpacing: 0.4, textTransform: 'uppercase' },
  colIndex: { width: 20 },
  colTitle: { flex: 1, marginLeft: 40 },
  colArtist: { width: 74 },
  colTime: { width: 40 },
  alignRight: { textAlign: 'right' },

  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 7, paddingHorizontal: 8, borderRadius: 12 },
  rowActive: { backgroundColor: colors.accent },
  rowIndex: { width: 20, color: colors.textMuted, fontSize: 10 },
  rowArt: { width: 32, height: 32, borderRadius: 8, backgroundColor: colors.surface },
  rowTitleWrap: { flex: 1, marginLeft: 8 },
  rowTitle: { color: colors.text, fontSize: 13, fontWeight: '600' },
  rowArtist: { width: 74, color: colors.textMuted, fontSize: 10.5 },
  rowTime: { width: 40, color: colors.textMuted, fontSize: 10.5, textAlign: 'right' },
  rowAdd: { width: 22, height: 28, alignItems: 'center', justifyContent: 'center' },
  rowAddGlyph: { color: colors.textMuted, fontSize: 17, fontWeight: '700', lineHeight: 20 },
  rowInk: { color: colors.accentInk },
  rowInkSoft: { color: 'rgba(10,12,2,0.7)' },

  empty: { paddingVertical: 50, alignItems: 'center' },
  emptyText: { color: colors.textMuted, fontSize: 12 },

  mini: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: Platform.OS === 'ios' ? 24 : 14,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: 'hidden',
  },
  miniBar: { height: 2, backgroundColor: 'rgba(255,255,255,0.08)' },
  miniBarFill: { height: 2, backgroundColor: colors.accent },
  miniRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 9 },
  miniLeft: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  miniArt: { width: 42, height: 42, borderRadius: 10, backgroundColor: colors.surface },
  miniText: { flex: 1, marginLeft: 10, marginRight: 8 },
  miniTitle: { color: colors.text, fontSize: 13, fontWeight: '700' },
  miniArtist: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  miniPlay: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniPlayGlyph: { color: colors.accentInk, fontSize: 12, fontWeight: '700' },
  miniNext: { width: 34, alignItems: 'center' },
  miniNextGlyph: { color: colors.text, fontSize: 15 },

  playerRoot: { flex: 1, backgroundColor: colors.bg },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, height: '62%', opacity: 0.55 },
  playerScreen: { flex: 1, paddingHorizontal: 22 },
  handleWrap: { alignItems: 'center', paddingVertical: 8 },
  handle: { width: 44, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.28)' },

  nowHead: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },
  nowArt: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.surface },
  nowHeadText: { flex: 1, marginLeft: 12 },
  nowTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  nowArtist: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  syncRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: radius.pill,
    paddingHorizontal: 2,
  },
  syncBtn: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  syncGlyph: { color: colors.text, fontSize: 14, fontWeight: '700' },
  syncValue: { color: colors.textMuted, fontSize: 10, minWidth: 30, textAlign: 'center' },

  segment: { flexDirection: 'row', gap: 22, marginTop: 18, justifyContent: 'center' },
  segmentItem: { alignItems: 'center' },
  segmentText: { color: colors.textMuted, fontSize: 12, fontWeight: '700', letterSpacing: 0.3 },
  segmentTextActive: { color: colors.text },
  segmentDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.accent, marginTop: 4 },

  lyricsArea: { flex: 1, marginTop: 8, overflow: 'hidden' },
  panelSpinner: { marginTop: 30 },
  panelEmpty: { color: colors.textMuted, fontSize: 12, marginTop: 24, textAlign: 'left' },
  lyricsContent: { paddingTop: 12, paddingBottom: 28 },
  lyricLine: {
    color: 'rgba(255,255,255,0.32)',
    fontSize: 21,
    lineHeight: 31,
    fontWeight: '700',
    letterSpacing: -0.3,
    marginVertical: 3,
  },
  lyricLineActive: {
    color: colors.lyricRest,
    fontSize: 25,
    lineHeight: 34,
    fontWeight: '800',
    letterSpacing: -0.4,
    marginVertical: 5,
  },
  wordSung: { color: colors.lyricSung },
  wordRest: { color: colors.lyricRest },
  lyricNote: {
    color: colors.textMuted,
    fontSize: 11,
    marginTop: 22,
    marginBottom: 10,
    letterSpacing: 0.2,
  },
  lyricPlain: { color: 'rgba(255,255,255,0.72)', fontSize: 15, lineHeight: 26 },

  queueContent: { paddingTop: 12, paddingBottom: 24 },
  queueRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  queueArt: { width: 38, height: 38, borderRadius: 8, backgroundColor: colors.surface },
  queueText: { flex: 1, marginHorizontal: 10 },
  queueTitle: { color: colors.text, fontSize: 13, fontWeight: '600' },
  queueArtist: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  queueTime: { color: colors.textMuted, fontSize: 11 },

  progressTrack: { height: 18, justifyContent: 'center', marginTop: 4 },
  progressFill: { height: 3, borderRadius: 2, backgroundColor: colors.accent },
  progressKnob: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.accent,
  },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between' },
  time: { color: colors.textMuted, fontSize: 10, fontVariant: ['tabular-nums'] },
  quality: { color: colors.textMuted, fontSize: 10 },

  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 40, marginTop: 14, marginBottom: 22 },
  controlGlyph: { color: colors.text, fontSize: 22 },
  playButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playGlyph: { color: colors.accentInk, fontSize: 18, fontWeight: '700' },
});
