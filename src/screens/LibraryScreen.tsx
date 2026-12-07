import { ReactNode, useState } from 'react';
import { Alert, FlatList, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { showActions } from '../components/ActionSheet';
import { newPlaylistDialog } from '../components/playlistMenu';
import { PlaylistPromptModal } from '../components/PlaylistPromptModal';
import { askText } from '../components/TextPrompt';
import { VideoRow } from '../components/VideoRow';
import { library, Library, useLibrary } from '../library';
import { PlayerApi, usePlayer } from '../player';
import { Playlist, playlists, usePlaylists } from '../playlists';
import { Settings } from '../settings';
import { colors } from '../theme';

type Section = 'queue' | 'playlists' | 'later' | 'liked' | 'history';
type ListSection = Exclude<Section, 'playlists'>;
const SECTIONS: { id: Section; label: string; empty: string }[] = [
  { id: 'queue', label: 'Queue', empty: 'Nothing queued. Tap + on any video in Search, or ⋯ in the feed.' },
  { id: 'playlists', label: 'Playlists', empty: 'No playlists yet. Make one here, or pick "Add to playlist…" from any video\'s ⋯ menu.' },
  { id: 'later', label: 'Watch later', empty: 'Save videos for later from the ⋯ menu or the player.' },
  { id: 'liked', label: 'Liked', empty: 'Videos you like in the feed or the player show up here.' },
  { id: 'history', label: 'History', empty: 'Videos you play in the player show up here.' },
];

export function LibraryScreen({ settings }: { settings: Settings }) {
  const player = usePlayer();
  const lib = useLibrary();
  const all = usePlaylists();
  const [section, setSection] = useState<Section>('queue');
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | undefined>();
  const [prompting, setPrompting] = useState(false);
  const queued = new Set(lib.queue.map((v) => v.id));
  const info = SECTIONS.find((s) => s.id === section)!;
  const open = openId ? all.find((p) => p.id === openId) : undefined;

  const tabs = (
    <View style={styles.tabs}>
      {SECTIONS.map((s) => {
        const n = s.id === 'playlists' ? all.length : lib[s.id].length;
        return (
          <Pressable
            key={s.id}
            style={[styles.tab, section === s.id && styles.tabOn]}
            onPress={() => {
              setSection(s.id);
              setOpenId(null);
            }}
          >
            <Text style={[styles.tabText, section === s.id && { color: '#000' }]}>
              {s.label}
              {n ? ` ${n}` : ''}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  if (section === 'playlists') {
    return (
      <View style={styles.root}>
        {tabs}
        {open ? (
          <PlaylistDetail
            playlist={open}
            player={player}
            queued={queued}
            notice={notice}
            onBack={() => {
              setOpenId(null);
              setNotice(undefined);
            }}
          />
        ) : (
          <PlaylistList
            list={all}
            empty={info.empty}
            onOpen={(p) => {
              setNotice(undefined);
              setOpenId(p.id);
            }}
            onNew={async () => {
              const id = await newPlaylistDialog();
              if (id) setOpenId(id);
            }}
            onPrompt={() => setPrompting(true)}
            player={player}
          />
        )}
        <PlaylistPromptModal
          visible={prompting}
          settings={settings}
          onCancel={() => setPrompting(false)}
          onCreated={(p, n) => {
            setPrompting(false);
            setNotice(n);
            setOpenId(p.id);
          }}
        />
      </View>
    );
  }

  return <ListView section={section} lib={lib} player={player} queued={queued} info={info} tabs={tabs} />;
}

function ListView({
  section,
  lib,
  player,
  queued,
  info,
  tabs,
}: {
  section: ListSection;
  lib: Library;
  player: PlayerApi;
  queued: Set<string>;
  info: { label: string; empty: string };
  tabs: ReactNode;
}) {
  const items = lib[section];

  const removeLabel = section === 'queue' ? 'Remove from queue' : section === 'later' ? 'Remove from watch later' : section === 'liked' ? 'Unlike' : 'Remove from history';

  return (
    <View style={styles.root}>
      {tabs}

      {items.length ? (
        <View style={styles.bar}>
          {section === 'queue' ? (
            <Pressable style={styles.primary} onPress={player.playQueue}>
              <Text style={styles.primaryText}>▶ Play queue</Text>
            </Pressable>
          ) : section === 'later' ? (
            <Pressable
              style={styles.primary}
              onPress={async () => {
                for (const v of lib.later) await library.addToQueue(v);
                player.playQueue();
              }}
            >
              <Text style={styles.primaryText}>▶ Play all</Text>
            </Pressable>
          ) : (
            <View />
          )}
          <Pressable
            onPress={() =>
              Alert.alert(`Clear ${info.label.toLowerCase()}?`, undefined, [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Clear', style: 'destructive', onPress: () => library.clear(section) },
              ])
            }
          >
            <Text style={styles.clear}>Clear</Text>
          </Pressable>
        </View>
      ) : null}

      <FlatList
        data={items}
        keyExtractor={(v) => v.id}
        contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 24 }}
        ListEmptyComponent={<Text style={styles.empty}>{info.empty}</Text>}
        renderItem={({ item, index }) => (
          <View>
            <VideoRow
              video={item}
              player={player}
              queued={queued.has(item.id)}
              note={section === 'queue' ? `#${index + 1}` : undefined}
              extra={[
                ...(section === 'queue' && index > 0 ? [{ text: 'Move up', onPress: () => library.move(item.id, -1) }] : []),
                ...(section === 'queue' && index < items.length - 1 ? [{ text: 'Move down', onPress: () => library.move(item.id, 1) }] : []),
                { text: removeLabel, onPress: () => library.remove(section, item.id) },
              ]}
            />
          </View>
        )}
      />
    </View>
  );
}

/** Total running time, e.g. "34 min" or "1 h 5 min". */
export function fmtTotal(sec: number): string {
  if (sec <= 0) return '0 min';
  const m = Math.max(1, Math.round(sec / 60));
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
}
const total = (p: Playlist) => p.videos.reduce((n, v) => n + v.durationSec, 0);
const meta = (p: Playlist) => `${p.videos.length} video${p.videos.length === 1 ? '' : 's'} · ${fmtTotal(total(p))}`;

/** Plays a playlist from the top: it goes to the front of the queue, in order. */
async function playPlaylist(p: Playlist, player: PlayerApi) {
  if (!p.videos.length) return;
  await library.queueFirst(p.videos);
  player.playQueue();
}

function playlistOptions(p: Playlist, player: PlayerApi, onDeleted?: () => void) {
  showActions(p.name, meta(p), [
    ...(p.videos.length
      ? [
          { text: '▶ Play', onPress: () => playPlaylist(p, player) },
          {
            text: 'Add all to queue',
            onPress: async () => {
              for (const v of p.videos) await library.addToQueue(v);
            },
          },
        ]
      : []),
    {
      text: 'Rename',
      onPress: async () => {
        const name = await askText('Rename playlist', { initial: p.name, ok: 'Save' });
        if (name) await playlists.rename(p.id, name);
      },
    },
    {
      text: 'Delete playlist',
      destructive: true,
      onPress: () =>
        Alert.alert(`Delete "${p.name}"?`, 'The videos stay in the rest of your Library.', [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: async () => {
              await playlists.remove(p.id);
              onDeleted?.();
            },
          },
        ]),
    },
  ]);
}

function PlaylistList({
  list,
  empty,
  onOpen,
  onNew,
  onPrompt,
  player,
}: {
  list: Playlist[];
  empty: string;
  onOpen: (p: Playlist) => void;
  onNew: () => void;
  onPrompt: () => void;
  player: PlayerApi;
}) {
  return (
    <FlatList
      data={list}
      keyExtractor={(p) => p.id}
      contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 24 }}
      ListHeaderComponent={
        <View style={styles.actions}>
          <Pressable style={styles.primary} onPress={onPrompt}>
            <Text style={styles.primaryText}>✦ Create with prompt</Text>
          </Pressable>
          <Pressable style={styles.secondary} onPress={onNew}>
            <Text style={styles.secondaryText}>＋ New playlist</Text>
          </Pressable>
        </View>
      }
      ListEmptyComponent={<Text style={styles.empty}>{empty}</Text>}
      renderItem={({ item }) => (
        <View style={styles.plRow}>
          <Pressable style={styles.plMain} onPress={() => onOpen(item)} onLongPress={() => playlistOptions(item, player)}>
            {item.videos[0] ? (
              <Image source={{ uri: item.videos[0].thumbnail }} style={styles.thumb} />
            ) : (
              <View style={[styles.thumb, styles.thumbEmpty]}>
                <Text style={{ color: colors.muted, fontSize: 22 }}>☰</Text>
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={styles.plName} numberOfLines={2}>
                {item.prompt ? '✦ ' : ''}
                {item.name}
              </Text>
              <Text style={styles.plMeta}>{meta(item)}</Text>
            </View>
          </Pressable>
          <Pressable style={styles.btn} hitSlop={6} onPress={() => playlistOptions(item, player)}>
            <Text style={styles.btnText}>⋯</Text>
          </Pressable>
        </View>
      )}
    />
  );
}

function PlaylistDetail({
  playlist: p,
  player,
  queued,
  notice,
  onBack,
}: {
  playlist: Playlist;
  player: PlayerApi;
  queued: Set<string>;
  notice?: string;
  onBack: () => void;
}) {
  return (
    <FlatList
      data={p.videos}
      keyExtractor={(v) => v.id}
      contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 24 }}
      ListHeaderComponent={
        <View style={{ gap: 6, marginBottom: 8 }}>
          <Pressable onPress={onBack} hitSlop={8}>
            <Text style={styles.back}>‹ Playlists</Text>
          </Pressable>
          <Text style={styles.detailName}>{p.name}</Text>
          <Text style={styles.plMeta}>{meta(p)}</Text>
          {p.prompt ? <Text style={styles.prompt}>✦ “{p.prompt}”</Text> : null}
          {notice ? <Text style={styles.notice}>{notice}</Text> : null}
          <View style={[styles.actions, { paddingHorizontal: 0 }]}>
            {p.videos.length ? (
              <Pressable style={styles.primary} onPress={() => playPlaylist(p, player)}>
                <Text style={styles.primaryText}>▶ Play</Text>
              </Pressable>
            ) : null}
            <Pressable style={styles.secondary} onPress={() => playlistOptions(p, player, onBack)}>
              <Text style={styles.secondaryText}>⋯ Options</Text>
            </Pressable>
          </View>
        </View>
      }
      ListEmptyComponent={<Text style={styles.empty}>This playlist is empty. Add videos from any video's ⋯ menu or the player.</Text>}
      renderItem={({ item, index }) => (
        <VideoRow
          video={item}
          player={player}
          queued={queued.has(item.id)}
          note={`#${index + 1}`}
          extra={[
            ...(index > 0 ? [{ text: 'Move up', onPress: () => playlists.moveVideo(p.id, item.id, -1) }] : []),
            ...(index < p.videos.length - 1 ? [{ text: 'Move down', onPress: () => playlists.moveVideo(p.id, item.id, 1) }] : []),
            { text: 'Remove from playlist', onPress: () => playlists.removeVideo(p.id, item.id) },
          ]}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, padding: 12 },
  tab: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  tabOn: { backgroundColor: '#fff', borderColor: '#fff' },
  tabText: { color: colors.text, fontWeight: '600', fontSize: 13 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, marginBottom: 6 },
  primary: { backgroundColor: colors.accent, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 8 },
  primaryText: { color: '#fff', fontWeight: '700' },
  clear: { color: colors.muted },
  empty: { color: colors.muted, padding: 24, textAlign: 'center', lineHeight: 20 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  secondary: { borderWidth: 1, borderColor: colors.border, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 8 },
  secondaryText: { color: colors.text, fontWeight: '600' },
  plRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  plMain: { flex: 1, flexDirection: 'row', gap: 10, alignItems: 'center' },
  thumb: { width: 128, height: 72, borderRadius: 8, backgroundColor: colors.card },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  plName: { color: colors.text, fontSize: 15, fontWeight: '600' },
  plMeta: { color: colors.muted, fontSize: 12, marginTop: 3 },
  btn: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  back: { color: colors.muted, fontSize: 14 },
  detailName: { color: colors.text, fontSize: 20, fontWeight: '700' },
  prompt: { color: colors.muted, fontStyle: 'italic', lineHeight: 20 },
  notice: { color: colors.text, backgroundColor: colors.accentSoft, borderRadius: 10, padding: 10, lineHeight: 20 },
});
