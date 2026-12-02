import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Linking,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { maybeRefine, refillFeed } from '../agent/feed';
import { memory } from '../agent/memory';
import { classifyView } from '../agent/scoring';
import { FeedbackAction } from '../agent/types';
import { PlayerHandle, ShortPlayer } from '../components/ShortPlayer';
import { Settings } from '../settings';
import { colors } from '../theme';
import { Video } from '../youtube/types';

interface Props {
  settings: Settings;
  /** False while another tab is showing: pause playback. */
  visible: boolean;
  /** Bumped when the agent changes your profile, so the feed rebuilds. */
  profileVersion: number;
  onAgentNote: (note: string) => void;
}

export function FeedScreen({ settings, visible, profileVersion, onAgentNote }: Props) {
  const [items, setItems] = useState<Video[]>([]);
  const [index, setIndex] = useState(0);
  const [height, setHeight] = useState(0);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | undefined>();
  const [paused, setPaused] = useState(false);
  const [reaction, setReaction] = useState<Record<string, 'like' | 'dislike'>>({});
  const [failed, setFailed] = useState<Record<string, number>>({});

  const list = useRef<FlatList<Video>>(null);
  const player = useRef<PlayerHandle>(null);
  const watched = useRef<Record<string, number>>({});
  const reported = useRef<Set<string>>(new Set());
  const loadingRef = useRef(false);
  const itemsRef = useRef<Video[]>([]);
  itemsRef.current = items;

  const refill = useCallback(
    async (replaceAfter?: number) => {
      if (loadingRef.current) return;
      loadingRef.current = true;
      setLoading(true);
      try {
        const keep = replaceAfter === undefined ? itemsRef.current : itemsRef.current.slice(0, replaceAfter + 1);
        const res = await refillFeed(settings, new Set(keep.map((v) => v.id)));
        setNotice(res.notice);
        setItems([...keep, ...res.videos.filter((v) => !keep.some((k) => k.id === v.id))]);
      } catch (e) {
        setNotice((e as Error).message);
      } finally {
        loadingRef.current = false;
        setLoading(false);
      }
    },
    [settings],
  );

  // Start (or rebuild after a preference change) the feed.
  useEffect(() => {
    const cur = itemsRef.current.length ? index : -1;
    refill(cur); // keeps the video you're on, replaces what's queued after it
  }, [profileVersion, settings.youtubeKey, settings.geminiKey, settings.anthropicKey, settings.provider]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep a few videos queued ahead.
  useEffect(() => {
    if (items.length && index >= items.length - 3) refill();
  }, [index, items.length, refill]);

  useEffect(() => {
    if (!visible || paused) player.current?.pause();
    else player.current?.play();
  }, [visible, paused]);

  const record = useCallback(
    async (v: Video, action: FeedbackAction) => {
      await memory.recordEvent({
        videoId: v.id,
        title: v.title,
        channelId: v.channelId,
        channelTitle: v.channelTitle,
        action,
        watchedSec: Math.round(watched.current[v.id] ?? 0),
        durationSec: v.durationSec,
        at: Date.now(),
      });
      maybeRefine(settings)
        .then((note) => note && onAgentNote(note))
        .catch(() => {});
    },
    [settings, onAgentNote],
  );

  // When you swipe away from a video, log a watch or skip (unless you already liked/disliked it).
  const leave = useCallback(
    (v: Video) => {
      if (reported.current.has(v.id)) return;
      reported.current.add(v.id);
      record(v, classifyView(watched.current[v.id] ?? 0, v.durationSec));
    },
    [record],
  );

  const onViewable = useRef(({ viewableItems }: { viewableItems: { index?: number | null }[] }) => {
    const first = viewableItems[0];
    if (first?.index == null) return;
    setIndex((prev) => {
      if (prev !== first.index) {
        const prevVideo = itemsRef.current[prev];
        if (prevVideo) leaveRef.current(prevVideo);
        setPaused(false);
      }
      return first.index!;
    });
  }).current;
  const leaveRef = useRef(leave);
  leaveRef.current = leave;

  const react = (v: Video, action: 'like' | 'dislike') => {
    if (reaction[v.id]) return;
    setReaction((r) => ({ ...r, [v.id]: action }));
    reported.current.add(v.id);
    record(v, action);
    if (action === 'dislike' && index + 1 < items.length) {
      list.current?.scrollToIndex({ index: index + 1, animated: true });
    }
  };

  const renderItem = ({ item, index: i }: { item: Video; index: number }) => {
    const active = i === index;
    const err = failed[item.id];
    return (
      <View style={{ height, backgroundColor: '#000' }}>
        {active && !err ? (
          <ShortPlayer
            ref={player}
            videoId={item.id}
            playing={visible && !paused}
            onProgress={(s) => (watched.current[item.id] = (watched.current[item.id] ?? 0) + s)}
            onError={(c) => setFailed((f) => ({ ...f, [item.id]: c }))}
          />
        ) : (
          <Image source={{ uri: item.thumbnail }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={err ? 8 : 0} />
        )}

        {/* Transparent layer: tap to pause/resume, and lets swipes reach the list instead of the player. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setPaused((p) => !p)} />

        {err ? (
          <View style={styles.center} pointerEvents="box-none">
            <Text style={styles.errText}>This one can't play inside the app (error {err}).</Text>
            <Pressable style={styles.pill} onPress={() => Linking.openURL(`https://www.youtube.com/shorts/${item.id}`)}>
              <Text style={styles.pillText}>Open in YouTube</Text>
            </Pressable>
          </View>
        ) : active && paused ? (
          <View style={styles.center} pointerEvents="none">
            <Text style={styles.paused}>❚❚</Text>
          </View>
        ) : null}

        <View style={styles.meta} pointerEvents="box-none">
          <Text style={styles.channel} numberOfLines={1}>
            @{item.channelTitle}
          </Text>
          <Text style={styles.title} numberOfLines={2}>
            {item.title}
          </Text>
        </View>

        <View style={styles.actions} pointerEvents="box-none">
          <ActionButton label="♥" caption="Like" on={reaction[item.id] === 'like'} onPress={() => react(item, 'like')} />
          <ActionButton label="✕" caption="Less" on={reaction[item.id] === 'dislike'} onPress={() => react(item, 'dislike')} />
          <ActionButton label="↗" caption="YouTube" onPress={() => Linking.openURL(`https://www.youtube.com/shorts/${item.id}`)} />
        </View>
      </View>
    );
  };

  return (
    <View style={styles.root} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      {height > 0 && items.length > 0 ? (
        <FlatList
          ref={list}
          data={items}
          keyExtractor={(v) => v.id}
          renderItem={renderItem}
          extraData={[index, paused, reaction, failed, visible]}
          pagingEnabled
          decelerationRate="fast"
          snapToInterval={height}
          showsVerticalScrollIndicator={false}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 80 }}
          getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
          windowSize={3}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          removeClippedSubviews
          refreshControl={<RefreshControl refreshing={loading && index === 0} onRefresh={() => refill(index)} tintColor="#fff" />}
          ListFooterComponent={loading ? <ActivityIndicator style={{ height }} color="#fff" /> : undefined}
        />
      ) : (
        <View style={styles.empty}>
          {loading ? <ActivityIndicator color="#fff" /> : null}
          <Text style={styles.emptyText}>{loading ? 'Your agent is picking Shorts…' : notice ?? 'Nothing here yet.'}</Text>
          {!loading ? (
            <Pressable style={styles.pill} onPress={() => refill()}>
              <Text style={styles.pillText}>Try again</Text>
            </Pressable>
          ) : null}
        </View>
      )}
      {notice && items.length > 0 ? (
        <Pressable style={styles.toast} onPress={() => setNotice(undefined)}>
          <Text style={styles.toastText} numberOfLines={3}>
            {notice}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function ActionButton({ label, caption, on, onPress }: { label: string; caption: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.action} hitSlop={8}>
      <View style={[styles.actionCircle, on && { backgroundColor: colors.accent }]}>
        <Text style={styles.actionIcon}>{label}</Text>
      </View>
      <Text style={styles.actionCaption}>{caption}</Text>
    </Pressable>
  );
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 } };

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  meta: { position: 'absolute', left: 14, right: 84, bottom: 18 },
  channel: { color: '#fff', fontWeight: '700', fontSize: 15, marginBottom: 4, ...shadow },
  title: { color: '#fff', fontSize: 14, ...shadow },
  actions: { position: 'absolute', right: 10, bottom: 24, alignItems: 'center', gap: 18 },
  action: { alignItems: 'center' },
  actionCircle: { width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  actionIcon: { color: '#fff', fontSize: 22 },
  actionCaption: { color: '#fff', fontSize: 11, marginTop: 4, ...shadow },
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: 24 },
  paused: { color: 'rgba(255,255,255,0.85)', fontSize: 54 },
  errText: { color: '#fff', textAlign: 'center', marginBottom: 14, fontSize: 15, ...shadow },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 },
  emptyText: { color: colors.muted, textAlign: 'center', fontSize: 15, lineHeight: 22 },
  pill: { backgroundColor: colors.accent, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 20 },
  pillText: { color: '#fff', fontWeight: '600' },
  toast: { position: 'absolute', top: 12, left: 12, right: 12, backgroundColor: 'rgba(23,23,31,0.92)', borderRadius: 12, padding: 12 },
  toastText: { color: colors.text, fontSize: 13 },
});
