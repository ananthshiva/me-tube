import { useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { VideoRow } from '../components/VideoRow';
import { library, Library, useLibrary } from '../library';
import { usePlayer } from '../player';
import { colors } from '../theme';

type Section = 'queue' | 'later' | 'liked' | 'history';
const SECTIONS: { id: Section; label: string; empty: string }[] = [
  { id: 'queue', label: 'Queue', empty: 'Nothing queued. Tap + on any video in Search, or ⋯ in the feed.' },
  { id: 'later', label: 'Watch later', empty: 'Save videos for later from the ⋯ menu or the player.' },
  { id: 'liked', label: 'Liked', empty: 'Videos you like in the feed or the player show up here.' },
  { id: 'history', label: 'History', empty: 'Videos you play in the player show up here.' },
];

export function LibraryScreen() {
  const player = usePlayer();
  const lib = useLibrary();
  const [section, setSection] = useState<Section>('queue');
  const items = lib[section as keyof Library];
  const queued = new Set(lib.queue.map((v) => v.id));
  const info = SECTIONS.find((s) => s.id === section)!;

  const removeLabel = section === 'queue' ? 'Remove from queue' : section === 'later' ? 'Remove from watch later' : section === 'liked' ? 'Unlike' : 'Remove from history';

  return (
    <View style={styles.root}>
      <View style={styles.tabs}>
        {SECTIONS.map((s) => (
          <Pressable key={s.id} style={[styles.tab, section === s.id && styles.tabOn]} onPress={() => setSection(s.id)}>
            <Text style={[styles.tabText, section === s.id && { color: '#000' }]}>
              {s.label}
              {lib[s.id].length ? ` ${lib[s.id].length}` : ''}
            </Text>
          </Pressable>
        ))}
      </View>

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
});
