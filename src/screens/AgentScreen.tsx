import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { KeyboardSafe } from '../components/KeyboardSafe';
import { chatWithAgent } from '../agent/agent';
import { memory } from '../agent/memory';
import { Mood } from '../agent/moods';
import { ChatMessage, Profile } from '../agent/types';
import { createProvider } from '../llm';
import { Settings } from '../settings';
import { colors } from '../theme';

interface Props {
  settings: Settings;
  mood: Mood;
  /** Bumped by the feed when the agent leaves a note, so we reload the chat. */
  chatVersion: number;
  onProfileChanged: () => void;
}

const STARTERS = [
  'I like street food, cooking hacks and quick recipes',
  'Mostly football skills and highlights, no gossip',
  'Funny animal clips and satisfying videos',
  'Show me more coding and tech tips, less unboxing',
];

export function AgentScreen({ settings, mood, chatVersion, onProfileChanged }: Props) {
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const { height } = useWindowDimensions();

  useEffect(() => {
    memory.chat(mood.id).then(setChat);
    memory.profile(mood.id).then(setProfile);
  }, [chatVersion, mood.id]);

  const send = async (msg: string) => {
    const body = msg.trim();
    if (!body || busy) return;
    const llm = createProvider(settings);
    const mine: ChatMessage = { role: 'user', text: body, at: Date.now() };
    const history = [...chat, mine];
    setChat(history);
    setText('');
    if (!llm) {
      setChat([...history, { role: 'agent', text: 'Add an AI key in Settings first (Gemini, Claude or OpenAI), then tell me again.', at: Date.now() }]);
      return;
    }
    setBusy(true);
    try {
      const current = await memory.profile(mood.id);
      const { reply, profile: next } = await chatWithAgent(llm, current, chat, body, mood);
      await memory.saveProfile(mood.id, next);
      setProfile(next);
      const final = [...history, { role: 'agent' as const, text: reply, at: Date.now() }];
      setChat(final);
      await memory.saveChat(mood.id, final);
      onProfileChanged();
    } catch (e) {
      // Put the message back so it can be sent again with one tap, instead of retyping it.
      setText((t) => (t.trim() ? t : body));
      const final = [
        ...history,
        { role: 'agent' as const, text: `Sorry, that didn't work: ${(e as Error).message} Your message is back in the box below, so you can send it again.`, at: Date.now() },
      ];
      setChat(final);
      await memory.saveChat(mood.id, final);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardSafe style={styles.root}>
      {/* Only the header toggles; the body is a plain ScrollView so it can scroll
          (inside a Pressable, Android hands the drag to the press handler instead). */}
      <View style={styles.profileCard}>
        <Pressable onPress={() => setShowProfile((s) => !s)} hitSlop={8}>
          <Text style={styles.profileTitle}>
            {mood.emoji} {mood.name}: what I'm looking for {showProfile ? '▴' : '▾'}
          </Text>
          {!showProfile ? (
            <Text style={styles.profileSummary} numberOfLines={2}>
              {profile?.summary || 'Nothing yet. Tell me what you like to watch.'}
            </Text>
          ) : null}
        </Pressable>
        {showProfile ? (
          <ScrollView style={{ maxHeight: height * 0.45 }} nestedScrollEnabled showsVerticalScrollIndicator persistentScrollbar>
            <Text style={styles.profileSummary}>{profile?.summary || 'Nothing yet. Tell me what you like to watch.'}</Text>
            {profile ? (
              <>
                <Chips label="Searches" items={profile.queries} />
                <Chips label="Channels" items={profile.favoriteChannels} />
                <Chips label="Avoiding" items={profile.avoid} />
              </>
            ) : null}
          </ScrollView>
        ) : null}
      </View>

      <FlatList
        ref={listRef}
        data={chat}
        keyExtractor={(m, i) => `${m.at}-${i}`}
        contentContainerStyle={{ padding: 14, gap: 10 }}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
        ListEmptyComponent={
          <View style={{ gap: 8 }}>
            <Text style={styles.hint}>Describe what {mood.name} should show, in your own words. Try one of these:</Text>
            {STARTERS.map((s) => (
              <Pressable key={s} style={styles.starter} onPress={() => send(s)}>
                <Text style={styles.starterText}>{s}</Text>
              </Pressable>
            ))}
          </View>
        }
        renderItem={({ item }) => (
          <View style={[styles.bubble, item.role === 'user' ? styles.mine : styles.theirs]}>
            <Text style={styles.bubbleText}>{item.text}</Text>
          </View>
        )}
        ListFooterComponent={busy ? <ActivityIndicator color={colors.muted} style={{ marginTop: 8 }} /> : undefined}
      />

      <View style={styles.inputRow}>
        <TextInput
          style={styles.input}
          value={text}
          onChangeText={setText}
          placeholder={`Tune ${mood.name}: e.g. more travel vlogs, fewer pranks`}
          placeholderTextColor={colors.muted}
          multiline
          onSubmitEditing={() => send(text)}
        />
        <Pressable style={[styles.send, (busy || !text.trim()) && { opacity: 0.4 }]} onPress={() => send(text)} disabled={busy}>
          <Text style={styles.sendText}>Send</Text>
        </Pressable>
      </View>
    </KeyboardSafe>
  );
}

function Chips({ label, items }: { label: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <View style={{ marginTop: 10 }}>
      <Text style={styles.chipLabel}>{label}</Text>
      <View style={styles.chips}>
        {items.map((i) => (
          <View key={i} style={styles.chip}>
            <Text style={styles.chipText}>{i}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  profileCard: { margin: 12, marginBottom: 0, padding: 14, borderRadius: 14, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  profileTitle: { color: colors.text, fontWeight: '700', marginBottom: 6 },
  profileSummary: { color: colors.muted, lineHeight: 20 },
  chipLabel: { color: colors.muted, fontSize: 12, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { backgroundColor: colors.accentSoft, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  chipText: { color: colors.text, fontSize: 13 },
  hint: { color: colors.muted, marginBottom: 4 },
  starter: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12 },
  starterText: { color: colors.text },
  bubble: { maxWidth: '85%', borderRadius: 14, padding: 10 },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.accent },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.card },
  bubbleText: { color: colors.text, lineHeight: 20 },
  inputRow: { flexDirection: 'row', padding: 10, gap: 8, borderTopWidth: 1, borderTopColor: colors.border },
  input: { flex: 1, color: colors.text, backgroundColor: colors.card, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, maxHeight: 120 },
  send: { backgroundColor: colors.accent, borderRadius: 12, paddingHorizontal: 16, justifyContent: 'center' },
  sendText: { color: '#fff', fontWeight: '700' },
});
