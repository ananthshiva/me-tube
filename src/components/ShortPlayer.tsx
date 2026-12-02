import React, { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView as RNWebView, WebViewMessageEvent } from 'react-native-webview';

// The library's combined iOS/Android/Windows prop types collapse to `never` under recent
// TypeScript versions, so we type the few things we use ourselves.
const WebView = RNWebView as unknown as React.ComponentType<any>;
type WebViewHandle = { injectJavaScript(js: string): void };

/**
 * Plays one video through YouTube's official IFrame Player API inside a WebView.
 * The page is served with an https base URL so YouTube receives a proper origin/referrer
 * (embeds without one fail with error 153).
 */
export const ORIGIN = 'https://me-tube.app';

export interface PlayerHandle {
  play(): void;
  pause(): void;
}

interface Props {
  videoId: string;
  playing: boolean;
  /** For longer videos: loop the first N seconds as a preview. 0 = play the whole video. */
  clipSeconds?: number;
  /** Seconds newly watched since the last tick (for watch-time feedback). */
  onProgress?: (seconds: number) => void;
  /** Current playback position in seconds, about once a second. */
  onTime?: (now: number) => void;
  onError?: (code: number) => void;
}

function html(videoId: string, autoplay: boolean, clip: number) {
  return `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}#p{position:absolute;inset:0;width:100%;height:100%}</style>
</head><body><div id="p"></div>
<script>
var player,last=0;
function send(o){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify(o))}
function onYouTubeIframeAPIReady(){
  player=new YT.Player('p',{videoId:${JSON.stringify(videoId)},width:'100%',height:'100%',
    playerVars:{autoplay:${autoplay ? 1 : 0},playsinline:1,controls:0,rel:0,modestbranding:1,iv_load_policy:3,fs:0,disablekb:1,origin:'${ORIGIN}'},
    events:{
      onReady:function(e){${autoplay ? 'e.target.playVideo();' : ''}send({t:'ready'})},
      onStateChange:function(e){ if(e.data===0){e.target.seekTo(0,true);e.target.playVideo();} },
      onError:function(e){send({t:'error',c:e.data})}
    }});
  setInterval(function(){
    if(!player||!player.getCurrentTime)return;
    var now=player.getCurrentTime(),d=now-last; last=now;
    if(${clip}>0&&now>=${clip}){player.seekTo(0,true);last=0;}
    send({t:'tick',v:(d>0&&d<2)?d:0,now:now});
  },1000);
}
</script>
<script src="https://www.youtube.com/iframe_api"></script>
</body></html>`;
}

export const ShortPlayer = forwardRef<PlayerHandle, Props>(function ShortPlayer({ videoId, playing, clipSeconds = 0, onProgress, onTime, onError }, ref) {
  const web = useRef<WebViewHandle>(null);
  // Only build the page once per video; play/pause go through injected JS.
  const source = useMemo(() => ({ html: html(videoId, playing, Math.max(0, Math.round(clipSeconds))), baseUrl: ORIGIN }), [videoId]); // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(ref, () => ({
    play: () => web.current?.injectJavaScript('player&&player.playVideo&&player.playVideo();true;'),
    pause: () => web.current?.injectJavaScript('player&&player.pauseVideo&&player.pauseVideo();true;'),
  }));

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const m = JSON.parse(e.nativeEvent.data);
      if (m.t === 'tick') {
        if (m.v) onProgress?.(m.v);
        onTime?.(m.now);
      }
      else if (m.t === 'error') onError?.(m.c);
    } catch {
      // ignore
    }
  };

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <WebView
        ref={web}
        source={source}
        originWhitelist={['*']}
        style={styles.web}
        javaScriptEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        allowsFullscreenVideo={false}
        scrollEnabled={false}
        bounces={false}
        onMessage={onMessage}
        // The iframe may load what it needs, but the page itself never navigates away.
        onShouldStartLoadWithRequest={(r: { url: string; isTopFrame?: boolean }) => r.isTopFrame === false || r.url === 'about:blank' || r.url.startsWith(ORIGIN)}
        setSupportMultipleWindows={false}
      />
    </View>
  );
});

const styles = StyleSheet.create({ web: { flex: 1, backgroundColor: '#000' } });
