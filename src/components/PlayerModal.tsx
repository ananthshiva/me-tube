import React, { useEffect, useState } from 'react';
import { FlatList, Image, Linking, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView as RNWebView, WebViewMessageEvent } from 'react-native-webview';
import { memory } from '../agent/memory';
import { library, useLibrary } from '../library';
import { colors } from '../theme';
import { AUTO_NEXT_SECONDS, embedErrorMessage, PLAYER_LOAD_FAILED } from '../youtube/embed';
import { Video } from '../youtube/types';
import { addToPlaylistMenu } from './playlistMenu';
import { ORIGIN } from './ShortPlayer';

const WebView = RNWebView as unknown as React.ComponentType<any>;

/**
 * The whole video with YouTube's normal controls. Tells the app when it ends (to play the next
 * in the queue) and when it can't play: an embed error, or the player never loading.
 */
function html(videoId: string, start: number) {
  return `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}#p{position:absolute;inset:0;width:100%;height:100%}</style>
</head><body><div id="p"></div>
<script>
var ready=false;
function send(m){window.ReactNativeWebView.postMessage(m)}
function failed(){ if(!ready){ ready=true; send('error:${PLAYER_LOAD_FAILED}'); } }
setTimeout(failed, 15000);
function onYouTubeIframeAPIReady(){
  ready=true;
  new YT.Player('p',{videoId:${JSON.stringify(videoId)},width:'100%',height:'100%',
    playerVars:{autoplay:1,playsinline:1,controls:1,rel:0,modestbranding:1,fs:1,start:${Math.floor(start)},origin:'${ORIGIN}'},
    events:{
      onReady:function(e){e.target.playVideo();},
      onStateChange:function(e){ if(e.data===0) send('ended'); },
      onError:function(e){ send('error:'+e.data); }
    }});
}
</script>
<script src="https://www.youtube.com/iframe_api" onerror="failed()"></script>
</body></html>`;
}

export const fmtDuration = (sec: number) => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};

interface Props {
  current: { video: Video; start: number } | null;
  onPlay: (v: Video, start?: number) => void;
  onClose: () => void;
}

export function PlayerModal({ current, onPlay, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const lib = useLibrary();
  const video = current?.video;

  // Anything opened here counts as watched: it goes in history and won't show up in feeds again.
  useEffect(() => {
    if (!video) return;
    library.add('history', video);
    memory.markSeen([video.id]).catch(() => {});
  }, [video?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const next = async () => {
    const v = await library.shiftQueue();
    if (v) onPlay(v);
  };

  /** Embed error code for the current video, if it can't play. */
  const [failed, setFailed] = useState<number | null>(null);
  /** Seconds left before the next queued video plays; null when no countdown is running. */
  const [countdown, setCountdown] = useState<number | null>(null);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    setFailed(null);
    setCountdown(null);
  }, [video?.id, current?.start, reloads]);

  // Count down, then play the next in the queue.
  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      setCountdown(null);
      next();
      return;
    }
    const t = setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => clearTimeout(t);
  }, [countdown]); // eslint-disable-line react-hooks/exhaustive-deps

  const onMessage = (e: WebViewMessageEvent) => {
    const data = e.nativeEvent.data;
    if (data === 'ended') next();
    else if (data.startsWith('error:')) {
      const code = Number(data.slice(6));
      setFailed(Number.isFinite(code) ? code : 0);
      // Only move on by itself when there's something to move on to.
      if (lib.queue.length > 0) setCountdown(AUTO_NEXT_SECONDS);
    }
  };

  const liked = !!video && lib.liked.some((v) => v.id === video.id);
  const later = !!video && lib.later.some((v) => v.id === video.id);

  return (
    <Modal visible={!!video} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.header}>
          <Pressable onPress={onClose} hitSlop={12} style={styles.close}>
            <Text style={styles.closeText}>⌄</Text>
          </Pressable>
          <Text style={styles.headerText}>Now playing</Text>
        </View>

        {video ? (
          <>
            <View style={{ width, height: (width * 9) / 16, backgroundColor: '#000' }}>
              <WebView
                key={`${video.id}-${current?.start ?? 0}-${reloads}`}
                source={{ html: html(video.id, current?.start ?? 0), baseUrl: ORIGIN }}
                originWhitelist={['*']}
                style={{ flex: 1, backgroundColor: '#000' }}
                javaScriptEnabled
                allowsInlineMediaPlayback
                mediaPlaybackRequiresUserAction={false}
                allowsFullscreenVideo
                scrollEnabled={false}
                setSupportMultipleWindows={false}
                onMessage={onMessage}
                onShouldStartLoadWithRequest={(r: { url: string; isTopFrame?: boolean }) =>
                  r.isTopFrame === false || r.url === 'about:blank' || r.url.startsWith(ORIGIN)
                }
              />
              {failed !== null ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{embedErrorMessage(failed)}</Text>
                  {countdown !== null ? <Text style={styles.errorSub}>Playing the next video in {countdown}…</Text> : null}
                  <View style={styles.buttons}>
                    {countdown !== null ? (
                      <>
                        <Chip label="Play now" onPress={() => setCountdown(0)} />
                        <Chip label="Stay here" onPress={() => setCountdown(null)} />
                      </>
                    ) : lib.queue.length ? (
                      <Chip label="⏭ Next" onPress={next} />
                    ) : null}
                    {failed === PLAYER_LOAD_FAILED ? (
                      <Chip label="Try again" onPress={() => setReloads((n) => n + 1)} />
                    ) : (
                      <Chip label="Open in YouTube" onPress={() => Linking.openURL(`https://www.youtube.com/watch?v=${video.id}`)} />
                    )}
                  </View>
                </View>
              ) : null}
            </View>

            <View style={styles.info}>
              <Text style={styles.title} numberOfLines={2}>
                {video.title}
              </Text>
              <Text style={styles.channel}>
                @{video.channelTitle} · {fmtDuration(video.durationSec)}
              </Text>
              <View style={styles.buttons}>
                <Chip label={liked ? '♥ Liked' : '♡ Like'} on={liked} onPress={() => library.toggle('liked', video)} />
                <Chip label={later ? '✓ Watch later' : '🕒 Watch later'} on={later} onPress={() => library.toggle('later', video)} />
                <Chip label="＋ Playlist" onPress={() => addToPlaylistMenu(video)} />
                {lib.queue.length ? <Chip label="⏭ Next" onPress={next} /> : null}
              </View>
            </View>

            <Text style={styles.section}>Up next {lib.queue.length ? `(${lib.queue.length})` : ''}</Text>
            <FlatList
              data={lib.queue}
              keyExtractor={(v) => v.id}
              contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 20 }}
              ListEmptyComponent={<Text style={styles.empty}>Your queue is empty. Add videos with “+ Queue” in Search or the feed.</Text>}
              renderItem={({ item, index }) => (
                <View style={styles.row}>
                  <Pressable
                    style={styles.rowMain}
                    onPress={() => {
                      library.remove('queue', item.id);
                      onPlay(item);
                    }}
                  >
                    <Image source={{ uri: item.thumbnail }} style={styles.thumb} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle} numberOfLines={2}>
                        {item.title}
                      </Text>
                      <Text style={styles.rowSub}>
                        {item.channelTitle} · {fmtDuration(item.durationSec)}
                      </Text>
                    </View>
                  </Pressable>
                  <View style={styles.rowActions}>
                    {index > 0 ? <Small label="↑" onPress={() => library.move(item.id, -1)} /> : null}
                    <Small label="✕" onPress={() => library.remove('queue', item.id)} />
                  </View>
                </View>
              )}
            />
          </>
        ) : null}
      </View>
    </Modal>
  );
}

function Chip({ label, on, onPress }: { label: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, on && { backgroundColor: colors.accent, borderColor: colors.accent }]}>
      <Text style={styles.chipText}>{label}</Text>
    </Pressable>
  );
}

function Small({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={styles.small}>
      <Text style={styles.smallText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 8 },
  close: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: '#fff', fontSize: 20, marginTop: -6 },
  headerText: { color: colors.muted, fontWeight: '600' },
  info: { padding: 12, gap: 4 },
  title: { color: colors.text, fontWeight: '700', fontSize: 16 },
  channel: { color: colors.muted, fontSize: 13 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7 },
  chipText: { color: colors.text, fontWeight: '600', fontSize: 13 },
  section: { color: colors.text, fontWeight: '700', paddingHorizontal: 12, marginTop: 8, marginBottom: 6 },
  empty: { color: colors.muted, paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  rowMain: { flex: 1, flexDirection: 'row', gap: 10, alignItems: 'center' },
  thumb: { width: 96, height: 54, borderRadius: 6, backgroundColor: colors.card },
  rowTitle: { color: colors.text, fontSize: 13 },
  rowSub: { color: colors.muted, fontSize: 11, marginTop: 2 },
  rowActions: { flexDirection: 'row', gap: 6 },
  small: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  smallText: { color: colors.text },
  errorBox: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    gap: 6,
  },
  errorText: { color: colors.text, fontWeight: '600', textAlign: 'center' },
  errorSub: { color: colors.muted, fontSize: 13 },
});
