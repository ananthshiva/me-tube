import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { buildPlaylist } from '../agent/playlist';
import { Playlist } from '../playlists';
import { Settings } from '../settings';
import { colors } from '../theme';
import { KeyboardSafe } from './KeyboardSafe';

const EXAMPLES = ['30 min of beginner football drills', '10 calm lofi study videos', '1 hour of science explainers for a long drive', 'Quick 15 min home workout, no equipment'];

interface Props {
  visible: boolean;
  settings: Settings;
  onCancel: () => void;
  /** Called with the saved playlist and anything worth telling the user about how it was built. */
  onCreated: (p: Playlist, notice?: string) => void;
}

/** "Create playlist with prompt": describe it in your own words, the agent builds it. */
export function PlaylistPromptModal({ visible, settings, onCancel, onCreated }: Props) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    if (!visible) return;
    setText('');
    setError(undefined);
  }, [visible]);

  const create = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const res = await buildPlaylist(settings, text);
      if (res.playlist) onCreated(res.playlist, res.notice);
      else setError(res.notice ?? "Couldn't build that playlist.");
    } catch (e) {
      setError(`Couldn't build that playlist: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const valid = !!text.trim();

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={() => {
      if (!busy) onCancel();
    }} statusBarTranslucent>
      <KeyboardSafe style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 18, gap: 14 }}>
            <Text style={styles.heading}>✦ Create playlist with prompt</Text>
            <Text style={styles.hint}>Describe it in your own words, with a length or a number of videos if you like. The agent searches, picks the best fits and saves it to your Library.</Text>
            <View style={styles.examples}>
              {EXAMPLES.map((e) => (
                <Pressable key={e} style={styles.example} onPress={() => setText(e)} disabled={busy}>
                  <Text style={styles.exampleText}>{e}</Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              style={[styles.input, { minHeight: 80, textAlignVertical: 'top' }]}
              value={text}
              onChangeText={setText}
              placeholder="e.g. 30 min of beginner football drills"
              placeholderTextColor={colors.muted}
              multiline
              editable={!busy}
            />
            {busy ? (
              <View style={styles.busy}>
                <ActivityIndicator color={colors.muted} />
                <Text style={styles.hint}>Building your playlist…</Text>
              </View>
            ) : null}
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <Text style={styles.small}>Uses up to 3 of today's searches; a search you ran in the last day is free.</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable style={[styles.btn, styles.secondary]} onPress={onCancel} disabled={busy}>
                <Text style={styles.btnText}>Cancel</Text>
              </Pressable>
              <Pressable style={[styles.btn, (!valid || busy) && { opacity: 0.4 }]} disabled={!valid || busy} onPress={create}>
                <Text style={styles.btnText}>Create</Text>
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
  hint: { color: colors.muted, lineHeight: 20 },
  small: { color: colors.muted, fontSize: 11 },
  examples: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  example: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  exampleText: { color: colors.text, fontSize: 13 },
  input: { color: colors.text, backgroundColor: colors.bg, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 10 },
  busy: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  error: { color: colors.accent, lineHeight: 20 },
  btn: { flex: 1, backgroundColor: colors.accent, borderRadius: 12, paddingVertical: 13, alignItems: 'center' },
  secondary: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.border },
  btnText: { color: '#fff', fontWeight: '700' },
});
