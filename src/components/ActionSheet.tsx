import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';

/**
 * A bottom sheet of options. Used instead of Alert for menus because Android's Alert
 * shows at most 3 buttons and can't be dismissed by tapping outside, so longer menus
 * lost their Cancel button and got stuck on screen.
 */
export interface SheetOption {
  text: string;
  onPress: () => void;
  destructive?: boolean;
}
interface Sheet {
  title?: string;
  subtitle?: string;
  options: SheetOption[];
}

let show: (s: Sheet) => void = () => {};

export function showActions(title: string | undefined, subtitle: string | undefined, options: SheetOption[]) {
  show({ title, subtitle, options });
}

/** Mount once near the app root. */
export function ActionSheetHost() {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  useEffect(() => {
    show = setSheet;
    return () => {
      show = () => {};
    };
  }, []);
  const close = () => setSheet(null);

  return (
    <Modal visible={!!sheet} transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={close}>
        <Pressable style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) }]} onPress={() => {}}>
          {sheet?.title ? (
            <Text style={styles.title} numberOfLines={2}>
              {sheet.title}
            </Text>
          ) : null}
          {sheet?.subtitle ? <Text style={styles.subtitle}>{sheet.subtitle}</Text> : null}
          <View style={{ marginTop: 6 }}>
            {/* Long menus (e.g. many playlists) scroll instead of running off screen. */}
            <ScrollView style={{ maxHeight: height * 0.6 }}>
            {sheet?.options.map((o, i) => (
              <Pressable
                key={`${i}:${o.text}`}
                style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.border }]}
                onPress={() => {
                  close();
                  // Let the sheet close before anything (like the player) opens on top.
                  setTimeout(o.onPress, 0);
                }}
              >
                <Text style={[styles.optionText, o.destructive && { color: colors.accent }]}>{o.text}</Text>
              </Pressable>
            ))}
            </ScrollView>
            <Pressable style={({ pressed }) => [styles.option, styles.cancel, pressed && { backgroundColor: colors.border }]} onPress={close}>
              <Text style={[styles.optionText, { color: colors.muted }]}>Cancel</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingTop: 16, paddingHorizontal: 8 },
  title: { color: colors.text, fontWeight: '700', fontSize: 15, paddingHorizontal: 12 },
  subtitle: { color: colors.muted, fontSize: 12, paddingHorizontal: 12, marginTop: 4 },
  option: { paddingVertical: 14, paddingHorizontal: 12, borderRadius: 10 },
  optionText: { color: colors.text, fontSize: 16 },
  cancel: { marginTop: 4, borderTopWidth: 1, borderTopColor: colors.border, borderRadius: 0 },
});
