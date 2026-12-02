import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView as RNWebView } from 'react-native-webview';
import { colors } from '../theme';
import { Video } from '../youtube/types';
import { ORIGIN } from './ShortPlayer';

const WebView = RNWebView as unknown as React.ComponentType<any>;

/** The whole video with YouTube's normal controls, picking up where the preview clip was. */
function html(videoId: string, start: number) {
  return `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}#p{position:absolute;inset:0;width:100%;height:100%}</style>
</head><body><div id="p"></div>
<script>
function onYouTubeIframeAPIReady(){
  new YT.Player('p',{videoId:${JSON.stringify(videoId)},width:'100%',height:'100%',
    playerVars:{autoplay:1,playsinline:1,controls:1,rel:0,modestbranding:1,fs:1,start:${Math.floor(start)},origin:'${ORIGIN}'},
    events:{onReady:function(e){e.target.playVideo();}}});
}
</script>
<script src="https://www.youtube.com/iframe_api"></script>
</body></html>`;
}

export function FullVideoModal({ video, start, onClose }: { video: Video | null; start: number; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={!!video} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.header}>
          <Pressable onPress={onClose} hitSlop={12} style={styles.close}>
            <Text style={styles.closeText}>✕</Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.title} numberOfLines={2}>
              {video?.title}
            </Text>
            <Text style={styles.channel}>@{video?.channelTitle}</Text>
          </View>
        </View>
        {video ? (
          <View style={styles.player}>
            <WebView
              source={{ html: html(video.id, start), baseUrl: ORIGIN }}
              originWhitelist={['*']}
              style={{ flex: 1, backgroundColor: '#000' }}
              javaScriptEnabled
              allowsInlineMediaPlayback
              mediaPlaybackRequiresUserAction={false}
              allowsFullscreenVideo
              scrollEnabled={false}
              setSupportMultipleWindows={false}
              onShouldStartLoadWithRequest={(r: { url: string; isTopFrame?: boolean }) => r.isTopFrame === false || r.url === 'about:blank' || r.url.startsWith(ORIGIN)}
            />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  close: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: '#fff', fontSize: 16 },
  title: { color: '#fff', fontWeight: '600' },
  channel: { color: colors.muted, fontSize: 12, marginTop: 2 },
  player: { flex: 1, justifyContent: 'center' },
});
