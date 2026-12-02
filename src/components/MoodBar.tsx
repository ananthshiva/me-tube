import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { Mood } from '../agent/moods';
import { colors } from '../theme';

interface Props {
  moods: Mood[];
  activeId: string;
  onSelect: (m: Mood) => void;
  /** Long-press a mood to edit or delete it. */
  onOptions: (m: Mood) => void;
  onAdd: () => void;
}

/** Horizontal row of mood chips across the top of the feed. */
export function MoodBar({ moods, activeId, onSelect, onOptions, onAdd }: Props) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bar} contentContainerStyle={styles.content}>
      {moods.map((m) => {
        const on = m.id === activeId;
        return (
          <Pressable key={m.id} onPress={() => onSelect(m)} onLongPress={() => onOptions(m)} style={[styles.chip, on && styles.on]}>
            <Text style={[styles.text, on && styles.textOn]}>
              {m.emoji} {m.name}
            </Text>
          </Pressable>
        );
      })}
      <Pressable onPress={onAdd} style={[styles.chip, styles.add]}>
        <Text style={styles.text}>＋ Mood</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', top: 0, left: 0, right: 0, flexGrow: 0 },
  content: { paddingHorizontal: 10, paddingVertical: 8, gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.5)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  on: { backgroundColor: '#fff', borderColor: '#fff' },
  add: { borderStyle: 'dashed' },
  text: { color: '#fff', fontWeight: '600', fontSize: 13 },
  textOn: { color: '#000' },
});
