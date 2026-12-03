import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { KeyboardSafe } from '../components/KeyboardSafe';
import { VideoRow } from '../components/VideoRow';
import { useLibrary } from '../library';
import { usePlayer } from '../player';
import { Settings } from '../settings';
import { loadJSON, saveJSON } from '../storage';
import { colors } from '../theme';
import { getVideo, searchManual, SearchFilter } from '../youtube/api';
import { parseVideoId } from '../youtube/links';
import { DAILY_QUOTA, quotaUsed, SEARCH_COST } from '../youtube/quota';
import { Video } from '../youtube/types';

const FILTERS: { id: SearchFilter; label: string }[] = [
  { id: 'any', label: 'Any length' },
  { id: 'short', label: 'Under 4 min' },
  { id: 'medium', label: '4–20 min' },
  { id: 'long', label: 'Over 20 min' },
];

interface Recent {
  q: string;
  filter: SearchFilter;
}

export function SearchScreen({ settings }: { settings: Settings }) {
  const player = usePlayer();
  const lib = useLibrary();
  const [text, setText] = useState('');
  const [filter, setFilter] = useState<SearchFilter>('any');
  const [results, setResults] = useState<Video[]>([]);
  const [active, setActive] = useState<Recent | null>(null);
  const [nextPage, setNextPage] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | undefined>();
  const [recent, setRecent] = useState<Recent[]>([]);
  const [left, setLeft] = useState(0);

  const refreshQuota = () => quotaUsed().then((u) => setLeft(Math.max(0, Math.floor((DAILY_QUOTA - u) / SEARCH_COST))));
  useEffect(() => {
    loadJSON<Recent[]>('search:recent', []).then(setRecent);
    refreshQuota();
  }, []);

  const run = async (q: string, f: SearchFilter, page?: string) => {
    const query = q.trim();
    if (!query || busy) return;
    if (!settings.youtubeKey) return setStatus('Add your YouTube API key in Settings.');
    setBusy(true);
    setStatus(undefined);
    try {
      // A pasted link plays straight away: no search needed.
      const id = parseVideoId(query);
      if (id && !page) {
        const v = await getVideo(id, settings.youtubeKey.trim());
        if (v) player.play(v);
        else setStatus("That video can't be played inside the app.");
        return;
      }
      const res = await searchManual(query, f, settings.youtubeKey.trim(), {
        pageToken: page,
        language: settings.language || undefined,
        region: settings.region || undefined,
      });
      setResults((prev) => (page ? [...prev, ...res.videos.filter((v) => !prev.some((p) => p.id === v.id))] : res.videos));
      setNextPage(res.nextPageToken);
      setActive({ q: query, filter: f });
      setStatus(res.cached ? 'From your recent searches (no quota used).' : undefined);
      if (!page) {
        const nextRecent = [{ q: query, filter: f }, ...recent.filter((r) => r.q.toLowerCase() !== query.toLowerCase())].slice(0, 12);
        setRecent(nextRecent);
        saveJSON('search:recent', nextRecent);
      }
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      setBusy(false);
      refreshQuota();
    }
  };

  const queued = new Set(lib.queue.map((v) => v.id));

  return (
    <KeyboardSafe style={styles.root}>
      <View style={styles.top}>
        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            placeholder="Search YouTube or paste a link"
            placeholderTextColor={colors.muted}
            returnKeyType="search"
            autoCorrect={false}
            onSubmitEditing={() => run(text, filter)}
          />
          {text ? (
            <Pressable
              onPress={() => {
                setText('');
                setActive(null);
                setResults([]);
                setStatus(undefined);
              }}
              hitSlop={8}
              style={styles.clear}
            >
              <Text style={{ color: colors.muted }}>✕</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={styles.filters}>
          {FILTERS.map((f) => (
            <Pressable
              key={f.id}
              style={[styles.filter, filter === f.id && styles.filterOn]}
              onPress={() => {
                setFilter(f.id);
                if (active) run(active.q, f.id);
              }}
            >
              <Text style={[styles.filterText, filter === f.id && { color: '#000' }]}>{f.label}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.hint}>
          Each new search uses 1 of today's ~{left} searches. Repeating one within a day is free, and links play without a search.
        </Text>
        {status ? <Text style={styles.status}>{status}</Text> : null}
      </View>

      {active ? (
        <FlatList
          data={results}
          keyExtractor={(v) => v.id}
          contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 24 }}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => <VideoRow video={item} player={player} queued={queued.has(item.id)} />}
          ListEmptyComponent={!busy ? <Text style={styles.empty}>No playable videos found.</Text> : undefined}
          ListFooterComponent={
            busy ? (
              <ActivityIndicator color={colors.muted} style={{ margin: 16 }} />
            ) : nextPage ? (
              <Pressable style={styles.more} onPress={() => run(active.q, active.filter, nextPage)}>
                <Text style={styles.moreText}>Load more (uses 1 search)</Text>
              </Pressable>
            ) : undefined
          }
        />
      ) : (
        <View style={{ paddingHorizontal: 12 }}>
          {busy ? <ActivityIndicator color={colors.muted} style={{ margin: 16 }} /> : null}
          {recent.length ? <Text style={styles.section}>Recent</Text> : null}
          {recent.map((r) => (
            <Pressable
              key={`${r.q}|${r.filter}`}
              style={styles.recent}
              onPress={() => {
                setText(r.q);
                setFilter(r.filter);
                run(r.q, r.filter);
              }}
            >
              <Text style={styles.recentText}>🕘 {r.q}</Text>
              {r.filter !== 'any' ? <Text style={styles.recentTag}>{FILTERS.find((f) => f.id === r.filter)?.label}</Text> : null}
            </Pressable>
          ))}
        </View>
      )}
    </KeyboardSafe>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  top: { padding: 12, gap: 10 },
  inputRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  input: { flex: 1, color: colors.text, paddingHorizontal: 12, paddingVertical: 11 },
  clear: { paddingHorizontal: 12 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filter: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  filterOn: { backgroundColor: '#fff', borderColor: '#fff' },
  filterText: { color: colors.text, fontSize: 12, fontWeight: '600' },
  hint: { color: colors.muted, fontSize: 11 },
  status: { color: colors.text, fontSize: 13 },
  empty: { color: colors.muted, padding: 16, textAlign: 'center' },
  more: { margin: 12, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, alignItems: 'center' },
  moreText: { color: colors.text, fontWeight: '600' },
  section: { color: colors.muted, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 6 },
  recent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  recentText: { color: colors.text },
  recentTag: { color: colors.muted, fontSize: 12 },
});
