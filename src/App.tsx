import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AgentScreen } from './screens/AgentScreen';
import { FeedScreen } from './screens/FeedScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { loadSettings, saveSettings, Settings } from './settings';
import { colors } from './theme';

type Tab = 'feed' | 'agent' | 'settings';

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Shell />
    </SafeAreaProvider>
  );
}

function Shell() {
  const insets = useSafeAreaInsets();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [tab, setTab] = useState<Tab>('feed');
  const [profileVersion, setProfileVersion] = useState(0);
  const [chatVersion, setChatVersion] = useState(0);

  useEffect(() => {
    loadSettings().then((s) => {
      setSettings(s);
      // First run: send people to settings, then to the agent.
      if (!s.youtubeKey || !(s.geminiKey || s.anthropicKey)) setTab('settings');
    });
  }, []);

  // Hide the tab bar while typing so the keyboard sits right under the text field.
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const onAgentNote = useCallback(() => setChatVersion((v) => v + 1), []);

  if (!settings) {
    return (
      <View style={[styles.root, { justifyContent: 'center' }]}>
        <ActivityIndicator color="#fff" />
      </View>
    );
  }

  const save = async (s: Settings) => {
    await saveSettings(s);
    setSettings(s);
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      {/* Screens stay mounted so the feed keeps its place; hidden ones are just not displayed. */}
      <View style={[styles.screen, tab !== 'feed' && styles.hidden]}>
        <FeedScreen settings={settings} visible={tab === 'feed'} profileVersion={profileVersion} onAgentNote={onAgentNote} />
      </View>
      <View style={[styles.screen, tab !== 'agent' && styles.hidden]}>
        <AgentScreen settings={settings} chatVersion={chatVersion} onProfileChanged={() => setProfileVersion((v) => v + 1)} />
      </View>
      <View style={[styles.screen, tab !== 'settings' && styles.hidden]}>
        <SettingsScreen settings={settings} onSave={save} />
      </View>

      <View style={[styles.tabs, { paddingBottom: Math.max(insets.bottom, 8) }, keyboardOpen && styles.hidden]}>
        <TabButton label="Feed" icon="▶" on={tab === 'feed'} onPress={() => setTab('feed')} />
        <TabButton label="Agent" icon="✦" on={tab === 'agent'} onPress={() => setTab('agent')} />
        <TabButton label="Settings" icon="⚙" on={tab === 'settings'} onPress={() => setTab('settings')} />
      </View>
    </View>
  );
}

function TabButton({ label, icon, on, onPress }: { label: string; icon: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable style={styles.tab} onPress={onPress}>
      <Text style={[styles.tabIcon, on && { color: colors.accent }]}>{icon}</Text>
      <Text style={[styles.tabLabel, on && { color: colors.text }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  screen: { flex: 1 },
  hidden: { display: 'none' },
  tabs: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.bg, paddingTop: 8 },
  tab: { flex: 1, alignItems: 'center', gap: 2 },
  tabIcon: { color: colors.muted, fontSize: 18 },
  tabLabel: { color: colors.muted, fontSize: 11 },
});
