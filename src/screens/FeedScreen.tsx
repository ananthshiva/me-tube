import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Linking, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { maybeRefine, refillFeed } from '../agent/feed';
import { memory } from '../agent/memory';
import { Mood } from '../agent/moods';
import { classifyView, isShort } from '../agent/scoring';
import { FeedbackAction } from '../agent/types';
import { FullVideoModal } from '../components/FullVideoModal';
import { MoodBar } from '../components/MoodBar';
import { PlayerHandle, ShortPlayer } from '../components/ShortPlayer';
import { Settings } from '../settings';
import { colors } from '../theme';
import { Video } from '../youtube/types';

interface Props {
  settings: Settings;
  /** False while another tab is showing: pause playback. */
  visible: boolean;
  /** Bumped when the agent changes a mood's profile, so the feed rebuilds. */
  profileVersion: number;
  moods: Mood[];
  mood: Mood;
  onSelectMood: (m: Mood) => void;
  onMoodOptions: (m: Mood) => void;
  onAddMood: () => void;
  onAgentNote: (note: string) => void;
}

const minutes = (sec: number) => (sec >= 3600 ? `${Math.floor(sec / 3600)} h ${Math.round((sec % 3600) / 60)} min` : `${Math.max(1, Math.round(sec / 60))} min`);

export function FeedScreen({ settings, visible, profileVersion, moods, mood, onSelectMood, onMoodOptions, onAddMood, onAgentNote }: Props) {
  const [items, setItems] = useState<Video[]>([]);
  const [index, setIndex] = useState(0);
  const [height, setHeight] = useState(0);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | undefined>();
  const [paused, setPaused] = useState(false);
  const [reaction, setReaction] = useState<Record<string, 'like' | 'dislike'>>({});
  const [failed, setFailed] = useState<Record<string, number>>({});
  const [position, setPosition] = useState(0);
  const [full, setFull] = useState<{ video: Video; start: number } | null>(null);

  const list = useRef<FlatList<Video>>(null);
  const player = useRef<PlayerHandle>(null);
  const watched = useRef<Record<string, number>>({});
  const reported = useRef<Set<string>>(new Set());
  const fullRecorded = useRef<Set<string>>(new Set());
  const loadingRef = useRef(false);
  const itemsRef = useRef<Video[]>([]);
  itemsRef.current = items;
  const indexRef = useRef(0);
  indexRef.current = index;
  const moodRef = useRef(mood);
  moodRef.current = mood;
  /** Upcoming videos for moods you switched away from, so switching back is instant. */
  const queues = useRef<Record<string, Video[]>>({});

  const clipFor = (v: Video) => (isShort(v.durationSec, settings.maxSeconds) ? 0 : Math.min(settings.clipSeconds, v.durationSec));

  const refill = useCallback(
    async (replaceAfter?: number) => {
      if (loadingRef.current) return;
      loadingRef.current = true;
      setLoading(true);
      const forMood = moodRef.current;
      try {
        const keep = replaceAfter === undefined ? itemsRef.current : itemsRef.current.slice(0, replaceAfter + 1);
        const res = await refillFeed(settings, forMood, new Set(keep.map((v) => v.id)));
        const fresh = res.videos.filter((v) => !keep.some((k) => k.id === v.id));
        if (moodRef.current.id === forMood.id) {
          setNotice(res.notice);
          setItems([...keep, ...fresh]);
        } else {
          // You switched moods while this was loading: park the results with the mood they belong to.
          queues.current[forMood.id] = [...(queues.current[forMood.id] ?? []), ...fresh];
        }
      } catch (e) {
        setNotice((e as Error).message);
      } finally {
        loadingRef.current = false;
        setLoading(false);
      }
      if (moodRef.current.id !== forMood.id && itemsRef.current.length === 0) refill();
    },
    [settings],
  );

  // Start (or rebuild after a preference change) the feed.
  useEffect(() => {
    const cur = itemsRef.current.length ? indexRef.current : -1;
    refill(cur); // keeps the video you're on, replaces what's queued after it
  }, [profileVersion, settings.youtubeKey, settings.geminiKey, settings.anthropicKey, settings.provider]); // eslint-disable-line react-hooks/exhaustive-deps

  // Switching moods: park this mood's upcoming videos, bring up the other mood's.
  const shownMood = useRef(mood);
  useEffect(() => {
    const prev = shownMood.current;
    if (prev.id === mood.id) return;
    const current = itemsRef.current[indexRef.current];
    if (current) leaveRef.current(current, prev);
    queues.current[prev.id] = itemsRef.current.slice(indexRef.current + 1);
    shownMood.current = mood;
    const next = queues.current[mood.id] ?? [];
    delete queues.current[mood.id];
    setItems(next);
    setIndex(0);
    setPosition(0);
    setPaused(false);
    setNotice(undefined);
    list.current?.scrollToOffset({ offset: 0, animated: false });
    if (next.length < 3) setTimeout(() => refill(), 0);
  }, [mood.id, refill]);

  // Keep a few videos queued ahead.
  useEffect(() => {
    if (items.length && index >= items.length - 3) refill();
  }, [index, items.length, refill]);

  const playing = visible && !paused && !full;
  useEffect(() => {
    if (playing) player.current?.play();
    else player.current?.pause();
  }, [playing]);

  const record = useCallback(
    async (v: Video, action: FeedbackAction, m: Mood = moodRef.current) => {
      await memory.recordEvent(m.id, {
        videoId: v.id,
        title: v.title,
        channelId: v.channelId,
        channelTitle: v.channelTitle,
        action,
        watchedSec: Math.round(watched.current[v.id] ?? 0),
        durationSec: v.durationSec,
        at: Date.now(),
      });
      maybeRefine(settings, m)
        .then((note) => note && onAgentNote(note))
        .catch(() => {});
    },
    [settings, onAgentNote],
  );

  // When you swipe away from a video, log a watch or skip (unless you already reacted to it).
  const leave = useCallback(
    (v: Video, m?: Mood) => {
      if (reported.current.has(v.id)) return;
      reported.current.add(v.id);
      const seconds = isShort(v.durationSec, settings.maxSeconds) ? v.durationSec : Math.min(v.durationSec, settings.clipSeconds);
      record(v, classifyView(watched.current[v.id] ?? 0, seconds), m);
    },
    [record, settings.maxSeconds, settings.clipSeconds],
  );
  const leaveRef = useRef(leave);
  leaveRef.current = leave;

  const onViewable = useRef(({ viewableItems }: { viewableItems: { index?: number | null }[] }) => {
    const first = viewableItems[0];
    if (first?.index == null) return;
    const next = first.index;
    if (next === indexRef.current) return;
    const prevVideo = itemsRef.current[indexRef.current];
    if (prevVideo) leaveRef.current(prevVideo);
    setIndex(next);
    setPosition(0);
    setPaused(false);
  }).current;

  const react = (v: Video, action: 'like' | 'dislike') => {
    if (reaction[v.id]) return;
    setReaction((r) => ({ ...r, [v.id]: action }));
    reported.current.add(v.id);
    record(v, action);
    if (action === 'dislike' && index + 1 < items.length) {
      list.current?.scrollToIndex({ index: index + 1, animated: true });
    }
  };

  const watchFull = (v: Video) => {
    if (!fullRecorded.current.has(v.id)) {
      fullRecorded.current.add(v.id);
      reported.current.add(v.id);
      record(v, 'full');
    }
    setFull({ video: v, start: Math.max(0, Math.floor(position)) });
  };

  const renderItem = ({ item, index: i }: { item: Video; index: number }) => {
    const active = i === index;
    const err = failed[item.id];
    const clip = clipFor(item);
    const showFull = active && clip > 0 && position >= Math.max(0, clip - 15);
    return (
      <View style={{ height, backgroundColor: '#000' }}>
        {active && !err ? (
          <ShortPlayer
            ref={player}
            videoId={item.id}
            playing={playing}
            clipSeconds={clip}
            onProgress={(s) => (watched.current[item.id] = (watched.current[item.id] ?? 0) + s)}
            onTime={setPosition}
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
            <Pressable style={styles.pill} onPress={() => Linking.openURL(`https://www.youtube.com/watch?v=${item.id}`)}>
              <Text style={styles.pillText}>Open in YouTube</Text>
            </Pressable>
          </View>
        ) : active && paused ? (
          <View style={styles.center} pointerEvents="none">
            <Text style={styles.paused}>❚❚</Text>
          </View>
        ) : null}

        <View style={styles.meta} pointerEvents="box-none">
          {clip > 0 ? (
            <Text style={styles.badge}>
              Preview · {minutes(item.durationSec)} video
            </Text>
          ) : null}
          <Text style={styles.channel} numberOfLines={1}>
            @{item.channelTitle}
          </Text>
          <Text style={styles.title} numberOfLines={2}>
            {item.title}
          </Text>
          {showFull ? (
            <Pressable style={styles.fullBtn} onPress={() => watchFull(item)}>
              <Text style={styles.fullText}>▶ Watch full video ({minutes(item.durationSec - Math.floor(position))} left)</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={styles.actions} pointerEvents="box-none">
          <ActionButton label="♥" caption="Like" on={reaction[item.id] === 'like'} onPress={() => react(item, 'like')} />
          <ActionButton label="✕" caption="Less" on={reaction[item.id] === 'dislike'} onPress={() => react(item, 'dislike')} />
          {clip > 0 ? (
            <ActionButton label="⤢" caption="Full" onPress={() => watchFull(item)} />
          ) : (
            <ActionButton label="↗" caption="YouTube" onPress={() => Linking.openURL(`https://www.youtube.com/shorts/${item.id}`)} />
          )}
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
          extraData={[index, paused, reaction, failed, visible, position, full]}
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
          <Text style={styles.emptyText}>{loading ? `Picking videos for ${mood.emoji} ${mood.name}…` : notice ?? 'Nothing here yet.'}</Text>
          {!loading ? (
            <Pressable style={styles.pill} onPress={() => refill()}>
              <Text style={styles.pillText}>Try again</Text>
            </Pressable>
          ) : null}
        </View>
      )}

      <MoodBar moods={moods} activeId={mood.id} onSelect={onSelectMood} onOptions={onMoodOptions} onAdd={onAddMood} />

      {notice && items.length > 0 ? (
        <Pressable style={styles.toast} onPress={() => setNotice(undefined)}>
          <Text style={styles.toastText} numberOfLines={3}>
            {notice}
          </Text>
        </Pressable>
      ) : null}

      <FullVideoModal video={full?.video ?? null} start={full?.start ?? 0} onClose={() => setFull(null)} />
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
  badge: { color: '#fff', fontSize: 11, fontWeight: '700', marginBottom: 6, alignSelf: 'flex-start', backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, overflow: 'hidden' },
  channel: { color: '#fff', fontWeight: '700', fontSize: 15, marginBottom: 4, ...shadow },
  title: { color: '#fff', fontSize: 14, ...shadow },
  fullBtn: { marginTop: 10, alignSelf: 'flex-start', backgroundColor: colors.accent, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9 },
  fullText: { color: '#fff', fontWeight: '700' },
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
  toast: { position: 'absolute', top: 56, left: 12, right: 12, backgroundColor: 'rgba(23,23,31,0.92)', borderRadius: 12, padding: 12 },
  toastText: { color: colors.text, fontSize: 13 },
});
