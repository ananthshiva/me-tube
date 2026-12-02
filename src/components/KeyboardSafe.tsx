import { ReactNode } from 'react';
import { KeyboardAvoidingView, StyleProp, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Pushes content up above the on-screen keyboard.
 * Expo apps draw edge-to-edge on Android, so the system no longer resizes the window for the
 * keyboard ("adjustResize" has no effect); "padding" is needed on both platforms.
 * The offset accounts for the status-bar inset the app shell adds above every screen.
 */
export function KeyboardSafe({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={style} behavior="padding" keyboardVerticalOffset={insets.top}>
      {children}
    </KeyboardAvoidingView>
  );
}
