import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { setupMood } from './agent/feed';
import { deleteMoodData, loadActiveMoodId, loadMoods, Mood, newMoodId, saveActiveMoodId, saveMoods } from './agent/moods';
import { ActionSheetHost } from './components/ActionSheet';
import { MoodEditor } from './components/MoodEditor';
import { TextPromptHost } from './components/TextPrompt';
import { PlayerModal } from './components/PlayerModal';
import { library } from './library';
import { PlayerApi, PlayerContext } from './player';
import { LibraryScreen } from './screens/LibraryScreen';
import { SearchScreen } from './screens/SearchScreen';
import { Video } from './youtube/types';
import { AgentScreen } from './screens/AgentScreen';
import { FeedScreen } from './screens/FeedScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { activeLlmKey, loadSettings, saveSettings, Settings } from './settings';
import { MIGRATIONS, runMigrations } from './migrations';
import { reportError, updateSecretsForScrubbing } from './telemetry';
import { colors } from './theme';
import { pruneCaches } from './youtube/api';

const secretsOf = (s: Settings) => [s.geminiKey, s.anthropicKey, s.openaiKey, s.youtubeKey];

type Tab = 'feed' | 'search' | 'library' | 'agent' | 'settings';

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
  const [moods, setMoods] = useState<Mood[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  /** undefined = editor closed, null = creating a new mood, Mood = editing that mood. */
  const [editing, setEditing] = useState<Mood | null | undefined>(undefined);
  const [nowPlaying, setNowPlaying] = useState<{ video: Video; start: number } | null>(null);
  const playerApi: PlayerApi = useMemo(
    () => ({
      play: (video, start = 0) => setNowPlaying({ video, start }),
      playQueue: async () => {
        const v = await library.shiftQueue();
        if (v) setNowPlaying({ video: v, start: 0 });
      },
    }),
    [],
  );

  const [bootError, setBootError] = useState<string | null>(null);
  const boot = useCallback(() => {
    setBootError(null);
    // Upgrade data saved by older versions first. A failed step is retried next launch;
    // the app still works with the old format meanwhile.
    runMigrations(MIGRATIONS, reportError)
      .catch(reportError)
      .then(() => Promise.all([loadMoods(), loadActiveMoodId(), loadSettings()]))
      .then(([list, id, s]) => {
        updateSecretsForScrubbing(secretsOf(s));
        setMoods(list);
        setActiveId(list.some((m) => m.id === id) ? id : list[0].id);
        setSettings(s);
        // First run: send people to settings, then to the agent.
        if (!s.youtubeKey || !activeLlmKey(s)) setTab('settings');
      })
      // Without this, a failed load left the spinner up forever.
      .catch((e) => setBootError((e as Error)?.message ?? 'unknown error'));
  }, []);

  useEffect(() => {
    pruneCaches().catch(() => {});
    boot();
  }, [boot]);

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

  const mood = moods.find((m) => m.id === activeId);

  if (bootError) {
    return (
      <View style={[styles.root, { justifyContent: 'center', alignItems: 'center', padding: 24, gap: 12 }]}>
        <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>Couldn't load your saved data</Text>
        <Text style={{ color: colors.muted, textAlign: 'center' }}>{bootError}</Text>
        <Pressable onPress={boot} style={{ backgroundColor: colors.accent, borderRadius: 20, paddingHorizontal: 20, paddingVertical: 10 }}>
          <Text style={{ color: '#fff', fontWeight: '700' }}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  if (!settings || !mood) {
    return (
      <View style={[styles.root, { justifyContent: 'center' }]}>
        <ActivityIndicator color="#fff" />
      </View>
    );
  }

  const save = async (s: Settings) => {
    try {
      await saveSettings(s);
    } catch (e) {
      Alert.alert("Couldn't save settings", (e as Error).message);
      return;
    }
    updateSecretsForScrubbing(secretsOf(s));
    setSettings(s);
  };

  const selectMood = (m: Mood) => {
    setActiveId(m.id);
    saveActiveMoodId(m.id);
  };

  const saveMood = async (draft: Pick<Mood, 'name' | 'emoji' | 'description' | 'length'>) => {
    const target = editing;
    setEditing(undefined);
    const m: Mood = target ? { ...target, ...draft } : { id: newMoodId(), createdAt: Date.now(), ...draft };
    const list = target ? moods.map((x) => (x.id === m.id ? m : x)) : [...moods, m];
    setMoods(list);
    await saveMoods(list);
    selectMood(m);
    // A new mood, or a changed description, gets its searches (re)built by the agent.
    if (!target || target.description !== m.description) {
      await setupMood(settings, m);
      setChatVersion((v) => v + 1);
    }
    setProfileVersion((v) => v + 1);
  };

  const moodOptions = (m: Mood) =>
    Alert.alert(`${m.emoji} ${m.name}`, m.description || undefined, [
      { text: 'Edit', onPress: () => setEditing(m) },
      ...(moods.length > 1
        ? [
            {
              text: 'Delete',
              style: 'destructive' as const,
              onPress: async () => {
                const list = moods.filter((x) => x.id !== m.id);
                setMoods(list);
                await saveMoods(list);
                await deleteMoodData(m.id);
                if (m.id === activeId) selectMood(list[0]);
              },
            },
          ]
        : []),
      { text: 'Cancel', style: 'cancel' as const },
    ]);

  return (
    <PlayerContext.Provider value={playerApi}>
      <View style={[styles.root, { paddingTop: insets.top }]}>
        {/* Screens stay mounted so the feed keeps its place; hidden ones are just not displayed. */}
        <View style={[styles.screen, tab !== 'feed' && styles.hidden]}>
          <FeedScreen
            settings={settings}
            visible={tab === 'feed' && editing === undefined && !nowPlaying}
            profileVersion={profileVersion}
            moods={moods}
            mood={mood}
            onSelectMood={selectMood}
            onMoodOptions={moodOptions}
            onAddMood={() => setEditing(null)}
            onAgentNote={onAgentNote}
          />
        </View>
        <View style={[styles.screen, tab !== 'agent' && styles.hidden]}>
          <AgentScreen settings={settings} mood={mood} chatVersion={chatVersion} onProfileChanged={() => setProfileVersion((v) => v + 1)} />
        </View>
        <View style={[styles.screen, tab !== 'search' && styles.hidden]}>
          <SearchScreen settings={settings} />
        </View>
        <View style={[styles.screen, tab !== 'library' && styles.hidden]}>
          <LibraryScreen settings={settings} />
        </View>
        <View style={[styles.screen, tab !== 'settings' && styles.hidden]}>
          <SettingsScreen settings={settings} onSave={save} />
        </View>

        <PlayerModal current={nowPlaying} onPlay={playerApi.play} onClose={() => setNowPlaying(null)} />
        <ActionSheetHost />
        <TextPromptHost />
        <MoodEditor visible={editing !== undefined} initial={editing ?? null} onCancel={() => setEditing(undefined)} onSave={saveMood} />

        <View style={[styles.tabs, { paddingBottom: Math.max(insets.bottom, 8) }, keyboardOpen && styles.hidden]}>
          <TabButton label="Feed" icon="▶" on={tab === 'feed'} onPress={() => setTab('feed')} />
          <TabButton label="Search" icon="⌕" on={tab === 'search'} onPress={() => setTab('search')} />
          <TabButton label="Library" icon="☰" on={tab === 'library'} onPress={() => setTab('library')} />
          <TabButton label="Agent" icon="✦" on={tab === 'agent'} onPress={() => setTab('agent')} />
          <TabButton label="Settings" icon="⚙" on={tab === 'settings'} onPress={() => setTab('settings')} />
        </View>
      </View>
    </PlayerContext.Provider>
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
