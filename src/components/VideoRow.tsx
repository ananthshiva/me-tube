import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { library } from '../library';
import { showActions } from './ActionSheet';
import { addToPlaylistMenu } from './playlistMenu';
import { PlayerApi } from '../player';
import { colors } from '../theme';
import { Video } from '../youtube/types';
import { fmtDuration } from './PlayerModal';

/** The "⋯" menu used everywhere a video appears. */
export function videoMenu(v: Video, player: PlayerApi, extra: { text: string; onPress: () => void }[] = []) {
  showActions(v.title, `@${v.channelTitle} · ${fmtDuration(v.durationSec)}`, [
    { text: 'Play now', onPress: () => player.play(v) },
    { text: 'Play next', onPress: () => library.playNext(v) },
    { text: 'Add to queue', onPress: () => library.addToQueue(v) },
    { text: 'Watch later', onPress: () => library.add('later', v) },
    // Runs after the sheet closes, so it can open the playlist picker as a new sheet.
    { text: 'Add to playlist…', onPress: () => addToPlaylistMenu(v) },
    ...extra,
    { text: 'Open in YouTube', onPress: () => Linking.openURL(`https://www.youtube.com/watch?v=${v.id}`) },
  ]);
}

interface Props {
  video: Video;
  player: PlayerApi;
  /** Small text under the channel, e.g. "Queued". */
  note?: string;
  /** Extra menu entries, e.g. "Remove from watch later". */
  extra?: { text: string; onPress: () => void }[];
  queued?: boolean;
}

export function VideoRow({ video, player, note, extra, queued }: Props) {
  return (
    <View style={styles.row}>
      <Pressable style={styles.main} onPress={() => player.play(video)} onLongPress={() => videoMenu(video, player, extra)}>
        <View>
          <Image source={{ uri: video.thumbnail }} style={styles.thumb} />
          <Text style={styles.duration}>{fmtDuration(video.durationSec)}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={2}>
            {video.title}
          </Text>
          <Text style={styles.sub} numberOfLines={1}>
            {video.channelTitle}
            {note ? ` · ${note}` : ''}
          </Text>
        </View>
      </Pressable>
      <Pressable style={[styles.btn, queued && styles.btnOn]} hitSlop={6} onPress={() => library.addToQueue(video)}>
        <Text style={styles.btnText}>{queued ? '✓' : '+'}</Text>
      </Pressable>
      <Pressable style={styles.btn} hitSlop={6} onPress={() => videoMenu(video, player, extra)}>
        <Text style={styles.btnText}>⋯</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  main: { flex: 1, flexDirection: 'row', gap: 10, alignItems: 'center' },
  thumb: { width: 128, height: 72, borderRadius: 8, backgroundColor: colors.card },
  duration: { position: 'absolute', right: 4, bottom: 4, color: '#fff', fontSize: 10, fontWeight: '700', backgroundColor: 'rgba(0,0,0,0.75)', paddingHorizontal: 4, borderRadius: 3, overflow: 'hidden' },
  title: { color: colors.text, fontSize: 14 },
  sub: { color: colors.muted, fontSize: 12, marginTop: 3 },
  btn: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  btnOn: { backgroundColor: colors.accent },
  btnText: { color: colors.text, fontSize: 16, fontWeight: '700' },
});
