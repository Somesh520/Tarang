/**
 * The "iframe" fallback.
 *
 * Some uploads are unplayable through the InnerTube stream, so the song is
 * handed to YouTube's own embedded player — the same thing an <iframe> does on
 * the web — inside a WebView. It is slower and shorter-lived than the native
 * player, but it means no song is simply dead.
 */

import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { colors, radius } from './theme';
import type { Track } from './youtube';

type WebPlayerProps = {
  track: Track | null;
  onClose: () => void;
  onNext: () => void;
  onRetryNative: () => void;
};

function embedUrl(id: string): string {
  return `https://www.youtube.com/embed/${id}?autoplay=1&playsinline=1&rel=0&modestbranding=1&iv_load_policy=3`;
}

export function WebPlayer({ track, onClose, onNext, onRetryNative }: WebPlayerProps) {
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
  }, [track?.id]);

  if (!track) return null;

  return (
    <Modal visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={styles.root}>
        <StatusBar style="light" />

        <View style={styles.head}>
          <View style={styles.headText}>
            <Text style={styles.kicker}>Embedded player</Text>
            <Text style={styles.title} numberOfLines={1}>
              {track.title}
            </Text>
            <Text style={styles.artist} numberOfLines={1}>
              {track.artist}
            </Text>
          </View>
          <Pressable onPress={onClose} hitSlop={14} style={styles.close}>
            <Text style={styles.closeGlyph}>✕</Text>
          </Pressable>
        </View>

        <View style={styles.stage}>
          <WebView
            key={track.id}
            source={{ uri: embedUrl(track.id) }}
            style={styles.web}
            originWhitelist={['*']}
            javaScriptEnabled
            domStorageEnabled
            allowsInlineMediaPlayback
            allowsFullscreenVideo
            mediaPlaybackRequiresUserAction={false}
            setSupportMultipleWindows={false}
            onLoadEnd={() => setLoading(false)}
            onError={() => setLoading(false)}
          />
          {loading ? (
            <View style={styles.spinner}>
              <ActivityIndicator color={colors.accent} />
            </View>
          ) : null}
        </View>

        <Text style={styles.note}>
          In-app stream was blocked, so this song plays in YouTube's embedded player. If it says unavailable, the
          uploader disabled embedding.
        </Text>

        <View style={styles.actions}>
          <Pressable onPress={onRetryNative} style={styles.ghost}>
            <Text style={styles.ghostText}>Try in-app again</Text>
          </Pressable>
          <Pressable
            onPress={() => void Linking.openURL(`https://music.youtube.com/watch?v=${track.id}`)}
            style={styles.ghost}
          >
            <Text style={styles.ghostText}>Open in YouTube</Text>
          </Pressable>
        </View>

        <Pressable onPress={onNext} style={styles.next}>
          <Text style={styles.nextText}>Next song ⏭</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 18, paddingTop: 52, paddingBottom: 26 },

  head: { flexDirection: 'row', alignItems: 'flex-start' },
  headText: { flex: 1 },
  kicker: { color: colors.accent, fontSize: 10, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase' },
  title: { color: colors.text, fontSize: 17, fontWeight: '800', marginTop: 6, letterSpacing: -0.3 },
  artist: { color: colors.textMuted, fontSize: 11.5, marginTop: 3 },
  close: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },
  closeGlyph: { color: colors.text, fontSize: 13, fontWeight: '700' },

  stage: {
    marginTop: 16,
    height: 210,
    borderRadius: radius.lg,
    backgroundColor: '#000',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.line,
  },
  web: { flex: 1, backgroundColor: '#000' },
  spinner: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },

  note: { color: colors.textMuted, fontSize: 11, lineHeight: 17, marginTop: 14 },

  actions: { flexDirection: 'row', gap: 10, marginTop: 18 },
  ghost: {
    flex: 1,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostText: { color: colors.text, fontSize: 12, fontWeight: '600' },

  next: {
    height: 50,
    borderRadius: radius.md,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  nextText: { color: colors.accentInk, fontSize: 13.5, fontWeight: '800' },
});
