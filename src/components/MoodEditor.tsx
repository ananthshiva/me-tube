import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { LengthMode, Mood } from '../agent/moods';
import { colors } from '../theme';
import { KeyboardSafe } from './KeyboardSafe';

const LENGTHS: { id: LengthMode; label: string; hint: string }[] = [
  { id: 'shorts', label: 'Shorts', hint: 'Only Shorts, played whole' },
  { id: 'mix', label: 'Mix', hint: 'Shorts plus 4–20 min videos as previews' },
  { id: 'long', label: 'Full videos', hint: 'Longer videos as previews you can expand' },
];

const EXAMPLES = [
  { emoji: '😌', name: 'Chill', description: 'calm travel, nature, cozy cooking, lofi vibes. nothing loud or dramatic' },
  { emoji: '🧠', name: 'Learn', description: 'science explainers, history facts, coding tips, how things work' },
  { emoji: '😂', name: 'Laugh', description: 'stand-up clips, funny animals, sketch comedy. no pranks' },
];

interface Props {
  visible: boolean;
  /** Mood being edited, or null to create a new one. */
  initial: Mood | null;
  onCancel: () => void;
  onSave: (draft: Pick<Mood, 'name' | 'emoji' | 'description' | 'length'>) => void;
}

export function MoodEditor({ visible, initial, onCancel, onSave }: Props) {
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('🎬');
  const [description, setDescription] = useState('');
  const [length, setLength] = useState<LengthMode>('shorts');

  useEffect(() => {
    if (!visible) return;
    setName(initial?.name ?? '');
    setEmoji(initial?.emoji ?? '🎬');
    setDescription(initial?.description ?? '');
    setLength(initial?.length ?? 'shorts');
  }, [visible, initial]);

  const valid = name.trim() && description.trim();

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onCancel} statusBarTranslucent>
      <KeyboardSafe style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 18, gap: 14 }}>
            <Text style={styles.heading}>{initial ? 'Edit mood' : 'New mood'}</Text>

            {!initial ? (
              <View style={styles.examples}>
                {EXAMPLES.map((e) => (
                  <Pressable
                    key={e.name}
                    style={styles.example}
                    onPress={() => {
                      setEmoji(e.emoji);
                      setName(e.name);
                      setDescription(e.description);
                    }}
                  >
                    <Text style={styles.exampleText}>
                      {e.emoji} {e.name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TextInput style={[styles.input, styles.emoji]} value={emoji} onChangeText={(v) => setEmoji(Array.from(v).slice(-1).join('') || '🎬')} />
              <TextInput style={[styles.input, { flex: 1 }]} value={name} onChangeText={setName} placeholder="Name, e.g. Gym" placeholderTextColor={colors.muted} />
            </View>

            <TextInput
              style={[styles.input, { minHeight: 90, textAlignVertical: 'top' }]}
              value={description}
              onChangeText={setDescription}
              placeholder="Describe what you want in this mood, in your own words"
              placeholderTextColor={colors.muted}
              multiline
            />

            <View>
              <Text style={styles.label}>Video length</Text>
              <View style={styles.segment}>
                {LENGTHS.map((l) => (
                  <Pressable key={l.id} style={[styles.seg, length === l.id && styles.segOn]} onPress={() => setLength(l.id)}>
                    <Text style={styles.segText}>{l.label}</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.hint}>{LENGTHS.find((l) => l.id === length)?.hint}</Text>
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable style={[styles.btn, styles.secondary]} onPress={onCancel}>
                <Text style={styles.btnText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.btn, !valid && { opacity: 0.4 }]}
                disabled={!valid}
                onPress={() => onSave({ name: name.trim(), emoji: emoji.trim() || '🎬', description: description.trim(), length })}
              >
                <Text style={styles.btnText}>{initial ? 'Save' : 'Create'}</Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </KeyboardSafe>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '90%' },
  heading: { color: colors.text, fontSize: 18, fontWeight: '700' },
  examples: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  example: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  exampleText: { color: colors.text },
  input: { color: colors.text, backgroundColor: colors.bg, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 10 },
  emoji: { width: 56, textAlign: 'center', fontSize: 20 },
  label: { color: colors.muted, fontSize: 13, marginBottom: 6 },
  segment: { flexDirection: 'row', backgroundColor: colors.bg, borderRadius: 10, padding: 3 },
  seg: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  segOn: { backgroundColor: colors.accent },
  segText: { color: colors.text, fontWeight: '600', fontSize: 13 },
  hint: { color: colors.muted, fontSize: 12, marginTop: 6 },
  btn: { flex: 1, backgroundColor: colors.accent, borderRadius: 12, paddingVertical: 13, alignItems: 'center' },
  secondary: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.border },
  btnText: { color: '#fff', fontWeight: '700' },
});
