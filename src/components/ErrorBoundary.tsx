import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { reportError } from '../telemetry';
import { colors } from '../theme';

interface State {
  error: Error | null;
  /** Bumped on "Try again" so the app below starts over from scratch. */
  attempt: number;
}

/**
 * Catches a crash while drawing the screen and shows a "Try again" button instead of a blank
 * screen. Works with or without crash reporting (builds without a Sentry DSN have no other net).
 */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null, attempt: 0 };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error) {
    reportError(error);
  }

  render() {
    const { error, attempt } = this.state;
    if (!error) return <React.Fragment key={attempt}>{this.props.children}</React.Fragment>;
    return (
      <View style={styles.root}>
        <Text style={styles.title}>Something went wrong</Text>
        <Text style={styles.body}>The app hit an unexpected error. Your keys, moods and library are still saved on this phone.</Text>
        <Text style={styles.detail} numberOfLines={4}>
          {error.message}
        </Text>
        <Pressable style={styles.button} onPress={() => this.setState({ error: null, attempt: attempt + 1 })}>
          <Text style={styles.buttonText}>Try again</Text>
        </Pressable>
      </View>
    );
  }
}

export function withErrorBoundary<P extends Record<string, unknown>>(Root: React.ComponentType<P>): React.ComponentType<P> {
  return function Guarded(props: P) {
    return (
      <ErrorBoundary>
        <Root {...props} />
      </ErrorBoundary>
    );
  };
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  title: { color: colors.text, fontSize: 20, fontWeight: '700' },
  body: { color: colors.muted, textAlign: 'center' },
  detail: { color: colors.muted, fontSize: 12, textAlign: 'center', opacity: 0.7 },
  button: { marginTop: 8, backgroundColor: colors.accent, borderRadius: 20, paddingHorizontal: 20, paddingVertical: 10 },
  buttonText: { color: '#fff', fontWeight: '700' },
});
