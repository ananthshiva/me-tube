import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors } from '../theme';
import { KeyboardSafe } from './KeyboardSafe';

/**
 * A small dialog that asks for one line of text (e.g. a playlist name). Alert.prompt only
 * exists on iOS, so this is the cross-platform version.
 */
interface Ask {
  title: string;
  initial?: string;
  placeholder?: string;
  ok?: string;
  resolve: (value: string | null) => void;
}

let show: (a: Ask) => void = (a) => a.resolve(null);

/** Resolves with the trimmed text, or null if cancelled. */
export function askText(title: string, opts: { initial?: string; placeholder?: string; ok?: string } = {}): Promise<string | null> {
  return new Promise((resolve) => show({ title, ...opts, resolve }));
}

/** Mount once near the app root. */
export function TextPromptHost() {
  const [ask, setAsk] = useState<Ask | null>(null);
  const [text, setText] = useState('');
  useEffect(() => {
    show = (a) => {
      setText(a.initial ?? '');
      setAsk((prev) => {
        prev?.resolve(null);
        return a;
      });
    };
    return () => {
      show = (a) => a.resolve(null);
    };
  }, []);

  const finish = (value: string | null) => {
    ask?.resolve(value);
    setAsk(null);
  };
  const valid = !!text.trim();

  return (
    <Modal visible={!!ask} transparent animationType="fade" onRequestClose={() => finish(null)} statusBarTranslucent>
      <KeyboardSafe style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => finish(null)} />
        <View style={styles.card}>
          <Text style={styles.title}>{ask?.title}</Text>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            placeholder={ask?.placeholder}
            placeholderTextColor={colors.muted}
            autoFocus
            maxLength={60}
            returnKeyType="done"
            onSubmitEditing={() => valid && finish(text.trim())}
          />
          <View style={styles.row}>
            <Pressable style={[styles.btn, styles.secondary]} onPress={() => finish(null)}>
              <Text style={styles.btnText}>Cancel</Text>
            </Pressable>
            <Pressable style={[styles.btn, !valid && { opacity: 0.4 }]} disabled={!valid} onPress={() => finish(text.trim())}>
              <Text style={styles.btnText}>{ask?.ok ?? 'OK'}</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardSafe>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.6)' },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 18, gap: 14 },
  title: { color: colors.text, fontSize: 17, fontWeight: '700' },
  input: { color: colors.text, backgroundColor: colors.bg, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 10 },
  row: { flexDirection: 'row', gap: 10 },
  btn: { flex: 1, backgroundColor: colors.accent, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  secondary: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.border },
  btnText: { color: '#fff', fontWeight: '700' },
});
