/**
 * Playlist surfaces: the rail on the home screen, the "add to playlist" sheet,
 * the new-playlist sheet and the playlist itself. All of them are plain Modals
 * so they sit above the player without a navigation stack.
 */

import { useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { Playlist } from './playlists';
import { colors, radius } from './theme';
import type { Track } from './youtube';

/* ------------------------------- home rail -------------------------------- */

type RailProps = {
  playlists: Playlist[];
  onOpen: (playlistId: string) => void;
  onCreate: () => void;
};

export function PlaylistRail({ playlists, onOpen, onCreate }: RailProps) {
  return (
    <View style={styles.railBlock}>
      <View style={styles.railHead}>
        <Text style={styles.railTitle}>Playlists</Text>
        <Text style={styles.railMeta}>
          {playlists.length ? `${playlists.length} saved on this phone` : 'add songs with +'}
        </Text>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.railScroll}
        contentContainerStyle={styles.railContent}
      >
        {playlists.map((playlist) => (
          <Pressable key={playlist.id} onPress={() => onOpen(playlist.id)} style={styles.card}>
            <View style={styles.cardArt}>
              {playlist.tracks[0] ? (
                <Image source={{ uri: playlist.tracks[0].thumbnail }} style={styles.cardImage} />
              ) : (
                <Text style={styles.cardGlyph}>♪</Text>
              )}
              <View style={styles.cardBadge}>
                <Text style={styles.cardBadgeText}>{playlist.tracks.length}</Text>
              </View>
            </View>
            <Text style={styles.cardName} numberOfLines={1}>
              {playlist.name}
            </Text>
          </Pressable>
        ))}
        <Pressable onPress={onCreate} style={styles.card}>
          <View style={[styles.cardArt, styles.cardNew]}>
            <Text style={styles.cardNewGlyph}>+</Text>
          </View>
          <Text style={styles.cardName}>New</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

/* ---------------------------- add to playlist ----------------------------- */

type AddProps = {
  track: Track;
  playlists: Playlist[];
  onClose: () => void;
  onAdd: (playlistId: string) => void;
  onCreate: (name: string) => void;
};

export function AddToPlaylistSheet({ track, playlists, onClose, onAdd, onCreate }: AddProps) {
  const [name, setName] = useState('');
  const create = () => onCreate(name.trim() || 'New playlist');

  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={styles.sheet}>
        <Text style={styles.sheetTitle}>Add to playlist</Text>
        <Text style={styles.sheetSub} numberOfLines={1}>
          {track.title}
        </Text>

        <View style={styles.newRow}>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="New playlist name"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            returnKeyType="done"
            autoCorrect={false}
            onSubmitEditing={create}
          />
          <Pressable onPress={create} style={styles.createBtn}>
            <Text style={styles.createText}>Create</Text>
          </Pressable>
        </View>

        <ScrollView style={styles.list} contentContainerStyle={styles.listContent} keyboardShouldPersistTaps="handled">
          {playlists.length ? (
            playlists.map((playlist) => {
              const saved = playlist.tracks.some((item) => item.id === track.id);
              return (
                <Pressable key={playlist.id} onPress={() => onAdd(playlist.id)} style={styles.row}>
                  <View style={styles.rowArt}>
                    {playlist.tracks[0] ? (
                      <Image source={{ uri: playlist.tracks[0].thumbnail }} style={styles.rowImage} />
                    ) : (
                      <Text style={styles.rowGlyph}>♪</Text>
                    )}
                  </View>
                  <View style={styles.rowText}>
                    <Text style={styles.rowName} numberOfLines={1}>
                      {playlist.name}
                    </Text>
                    <Text style={styles.rowMeta}>
                      {playlist.tracks.length} {playlist.tracks.length === 1 ? 'song' : 'songs'}
                      {saved ? ' · already added' : ''}
                    </Text>
                  </View>
                  <Text style={[styles.rowAction, saved && styles.rowActionDone]}>{saved ? '✓' : '+'}</Text>
                </Pressable>
              );
            })
          ) : (
            <Text style={styles.empty}>No playlists yet. Name one above to start.</Text>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

/* ----------------------------- new playlist ------------------------------- */

type NewProps = {
  onClose: () => void;
  onCreate: (name: string) => void;
};

export function NewPlaylistSheet({ onClose, onCreate }: NewProps) {
  const [name, setName] = useState('');
  const create = () => onCreate(name.trim() || 'New playlist');

  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={styles.sheet}>
        <Text style={styles.sheetTitle}>New playlist</Text>
        <Text style={styles.sheetSub}>Songs you add live on this phone.</Text>
        <View style={styles.newRow}>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Playlist name"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            autoFocus
            returnKeyType="done"
            autoCorrect={false}
            onSubmitEditing={create}
          />
          <Pressable onPress={create} style={styles.createBtn}>
            <Text style={styles.createText}>Create</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/* ------------------------------- a playlist ------------------------------- */

type SheetProps = {
  playlist: Playlist;
  onClose: () => void;
  onPlay: (index: number) => void;
  onRemoveTrack: (trackId: string) => void;
  onDelete: () => void;
};

export function PlaylistSheet({ playlist, onClose, onPlay, onRemoveTrack, onDelete }: SheetProps) {
  const count = playlist.tracks.length;

  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, styles.sheetTall]}>
        <View style={styles.sheetHead}>
          <View style={styles.sheetHeadText}>
            <Text style={styles.sheetTitle} numberOfLines={1}>
              {playlist.name}
            </Text>
            <Text style={styles.sheetSub}>
              {count} {count === 1 ? 'song' : 'songs'} · saved on this phone
            </Text>
          </View>
          <Pressable onPress={onDelete} hitSlop={10}>
            <Text style={styles.deleteText}>Delete</Text>
          </Pressable>
        </View>

        {count ? (
          <>
            <Pressable onPress={() => onPlay(0)} style={styles.playAll}>
              <Text style={styles.playAllText}>▶  Play all</Text>
            </Pressable>
            <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
              {playlist.tracks.map((track, index) => (
                <Pressable key={track.id} onPress={() => onPlay(index)} style={styles.row}>
                  <Image source={{ uri: track.thumbnail }} style={styles.rowImage} />
                  <View style={styles.rowText}>
                    <Text style={styles.rowName} numberOfLines={1}>
                      {track.title}
                    </Text>
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {track.artist}
                    </Text>
                  </View>
                  <Pressable onPress={() => onRemoveTrack(track.id)} hitSlop={12} style={styles.remove}>
                    <Text style={styles.removeGlyph}>✕</Text>
                  </Pressable>
                </Pressable>
              ))}
            </ScrollView>
          </>
        ) : (
          <Text style={styles.empty}>Empty playlist. Add songs with the + button in the list.</Text>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  railBlock: { marginTop: 16, flexShrink: 0 },
  railHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  railTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  railMeta: { color: colors.textMuted, fontSize: 10 },
  railScroll: { flexGrow: 0 },
  railContent: { gap: 12, paddingTop: 10, paddingBottom: 2 },
  card: { width: 62 },
  cardArt: {
    width: 60,
    height: 60,
    borderRadius: 12,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  cardImage: { width: '100%', height: '100%' },
  cardGlyph: { color: colors.accent, fontSize: 20 },
  cardBadge: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(10,12,2,0.82)',
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  cardBadgeText: { color: colors.accent, fontSize: 9, fontWeight: '700' },
  cardNew: { borderWidth: 1, borderColor: 'rgba(201,245,60,0.4)', borderStyle: 'dashed', backgroundColor: 'rgba(201,245,60,0.06)' },
  cardNewGlyph: { color: colors.accent, fontSize: 24, fontWeight: '300' },
  cardName: { color: colors.textMuted, fontSize: 10.5, marginTop: 6 },

  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '72%',
    backgroundColor: colors.surfaceRaised,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 26,
  },
  sheetTall: { maxHeight: '86%' },
  sheetHead: { flexDirection: 'row', alignItems: 'flex-start' },
  sheetHeadText: { flex: 1, marginRight: 10 },
  sheetTitle: { color: colors.text, fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  sheetSub: { color: colors.textMuted, fontSize: 11.5, marginTop: 4 },
  deleteText: { color: colors.danger, fontSize: 11.5, fontWeight: '700' },

  newRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16 },
  input: {
    flex: 1,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 12,
    color: colors.text,
    fontSize: 13,
  },
  createBtn: { height: 44, paddingHorizontal: 16, borderRadius: radius.md, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  createText: { color: colors.accentInk, fontSize: 12.5, fontWeight: '800' },

  list: { marginTop: 10 },
  listContent: { paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  rowArt: { width: 40, height: 40, borderRadius: 10, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  rowImage: { width: 40, height: 40, borderRadius: 10, backgroundColor: colors.surface },
  rowGlyph: { color: colors.accent, fontSize: 16 },
  rowText: { flex: 1, marginHorizontal: 10 },
  rowName: { color: colors.text, fontSize: 13, fontWeight: '600' },
  rowMeta: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  rowAction: { color: colors.textMuted, fontSize: 18, fontWeight: '700', width: 24, textAlign: 'center' },
  rowActionDone: { color: colors.accent, fontSize: 14 },
  remove: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  removeGlyph: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },

  playAll: {
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
  },
  playAllText: { color: colors.accentInk, fontSize: 13, fontWeight: '800' },

  empty: { color: colors.textMuted, fontSize: 12, marginTop: 20, lineHeight: 18 },
});
