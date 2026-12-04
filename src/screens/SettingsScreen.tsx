import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { KeyboardSafe } from '../components/KeyboardSafe';
import { createProvider } from '../llm';
import { DEFAULT_SETTINGS, ProviderId, Settings } from '../settings';
import { removeKeys, removeWhere } from '../storage';
import { colors } from '../theme';
import { testYoutubeKey } from '../youtube/api';
import { DAILY_QUOTA, quotaUsed } from '../youtube/quota';

const PROVIDER_LABEL: Record<ProviderId, string> = { gemini: 'Gemini (free)', anthropic: 'Claude', openai: 'OpenAI' };

interface Props {
  settings: Settings;
  onSave: (s: Settings) => void;
}

export function SettingsScreen({ settings, onSave }: Props) {
  const [s, setS] = useState(settings);
  const [status, setStatus] = useState<Record<string, string>>({});
  const [quota, setQuota] = useState(0);

  useEffect(() => setS(settings), [settings]);
  useEffect(() => {
    quotaUsed().then(setQuota);
  }, [status]);

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((p) => ({ ...p, [k]: v }));
  const dirty = JSON.stringify(s) !== JSON.stringify(settings);

  const testLlm = async () => {
    const llm = createProvider(s);
    if (!llm) return setStatus((x) => ({ ...x, llm: 'Enter a key first.' }));
    setStatus((x) => ({ ...x, llm: 'Testing…' }));
    try {
      const out = await llm.complete({ system: 'Reply with the single word OK.', prompt: 'ping', maxTokens: 50 });
      setStatus((x) => ({ ...x, llm: `Works ✓ (${llm.lastModel ?? llm.name} said "${out.trim().slice(0, 20)}")` }));
    } catch (e) {
      setStatus((x) => ({ ...x, llm: `Failed: ${(e as Error).message}` }));
    }
  };

  const testYt = async () => {
    if (!s.youtubeKey) return setStatus((x) => ({ ...x, yt: 'Enter a key first.' }));
    setStatus((x) => ({ ...x, yt: 'Testing…' }));
    try {
      await testYoutubeKey(s.youtubeKey.trim());
      setStatus((x) => ({ ...x, yt: 'Works ✓' }));
    } catch (e) {
      setStatus((x) => ({ ...x, yt: `Failed: ${(e as Error).message}` }));
    }
  };

  const resetHistory = () =>
    Alert.alert('Reset watch history?', 'Forgets seen videos, likes/skips and cached searches. Your preferences and keys stay.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reset',
        style: 'destructive',
        onPress: async () => {
          await removeKeys('yt:search:');
          const legacy = ['agent:seen', 'agent:events', 'agent:affinity', 'agent:eventsSinceRefine'];
          await removeWhere((k) => legacy.includes(k) || /^mood:.*:(events|sinceRefine)$/.test(k));
          setStatus((x) => ({ ...x, reset: 'History cleared.' }));
        },
      },
    ]);

  return (
    <KeyboardSafe style={styles.root}>
      <ScrollView style={styles.root} contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <Section title="AI agent">
          <View style={styles.segment}>
            {(['gemini', 'anthropic', 'openai'] as ProviderId[]).map((p) => (
              <Pressable key={p} style={[styles.segBtn, s.provider === p && styles.segOn]} onPress={() => set('provider', p)}>
                <Text style={styles.segText}>{PROVIDER_LABEL[p]}</Text>
              </Pressable>
            ))}
          </View>
          {s.provider === 'gemini' ? (
            <>
              <Field label="Gemini API key" value={s.geminiKey} onChange={(v) => set('geminiKey', v)} secret />
              <Field label="Model" value={s.geminiModel} onChange={(v) => set('geminiModel', v)} />
              <Link text="Get a free key at aistudio.google.com/apikey" url="https://aistudio.google.com/apikey" />
            </>
          ) : s.provider === 'openai' ? (
            <>
              <Field label="OpenAI API key" value={s.openaiKey} onChange={(v) => set('openaiKey', v)} secret />
              <Field label="Model" value={s.openaiModel} onChange={(v) => set('openaiModel', v)} />
              <Link text="Get a key at platform.openai.com/api-keys" url="https://platform.openai.com/api-keys" />
            </>
          ) : (
            <>
              <Field label="Anthropic API key" value={s.anthropicKey} onChange={(v) => set('anthropicKey', v)} secret />
              <Field label="Model" value={s.anthropicModel} onChange={(v) => set('anthropicModel', v)} />
              <Link text="Get a key at console.anthropic.com" url="https://console.anthropic.com/settings/keys" />
            </>
          )}
          <Button text="Test AI key" onPress={testLlm} />
          {status.llm ? <Text style={styles.status}>{status.llm}</Text> : null}
        </Section>

        <Section title="YouTube">
          <Field label="YouTube Data API v3 key" value={s.youtubeKey} onChange={(v) => set('youtubeKey', v)} secret />
          <Link text="Create one in Google Cloud Console" url="https://console.cloud.google.com/apis/library/youtube.googleapis.com" />
          <Button text="Test YouTube key" onPress={testYt} />
          {status.yt ? <Text style={styles.status}>{status.yt}</Text> : null}
          <Text style={styles.status}>
            Quota used today: {quota.toLocaleString()} / {DAILY_QUOTA.toLocaleString()} units (≈{Math.max(0, Math.floor((DAILY_QUOTA - quota) / 100))} searches left)
          </Text>
        </Section>

        <Section title="Feed">
          <Field label="Longest Short (seconds)" value={s.maxSeconds ? String(s.maxSeconds) : ''} onChange={(v) => set('maxSeconds', Number(v.replace(/\D/g, '')))} numeric />
          <Field
            label="Preview length for full videos (seconds)"
            value={s.clipSeconds ? String(s.clipSeconds) : ''}
            onChange={(v) => set('clipSeconds', Number(v.replace(/\D/g, '')))}
            numeric
          />
          <Field label="Language code (e.g. en, hi, ta; blank = any)" value={s.language} onChange={(v) => set('language', v.trim().toLowerCase())} />
          <Field label="Country code (e.g. IN, US; blank = any)" value={s.region} onChange={(v) => set('region', v.trim().toUpperCase().slice(0, 2))} />
          <Button text="Reset watch history" onPress={resetHistory} subtle />
          {status.reset ? <Text style={styles.status}>{status.reset}</Text> : null}
        </Section>

        <Pressable style={[styles.save, !dirty && { opacity: 0.4 }]} disabled={!dirty} onPress={() => onSave(cleanNumbers(s))}>
          <Text style={styles.saveText}>{dirty ? 'Save' : 'Saved'}</Text>
        </Pressable>
        <Text style={styles.footnote}>Keys are stored only on this phone and sent only to Google / Anthropic.</Text>
      </ScrollView>
    </KeyboardSafe>
  );
}

/** Number fields may be empty while typing; an empty or zero value falls back to the default when saved. */
function cleanNumbers(s: Settings): Settings {
  return { ...s, maxSeconds: s.maxSeconds || DEFAULT_SETTINGS.maxSeconds, clipSeconds: s.clipSeconds || DEFAULT_SETTINGS.clipSeconds };
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Field(p: { label: string; value: string; onChange: (v: string) => void; secret?: boolean; numeric?: boolean }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={styles.label}>{p.label}</Text>
      <TextInput
        style={styles.input}
        value={p.value}
        onChangeText={p.onChange}
        secureTextEntry={p.secret}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType={p.numeric ? 'number-pad' : 'default'}
        placeholderTextColor={colors.muted}
      />
    </View>
  );
}

function Link({ text, url }: { text: string; url: string }) {
  return (
    <Text style={styles.link} onPress={() => Linking.openURL(url)}>
      {text} ↗
    </Text>
  );
}

function Button({ text, onPress, subtle }: { text: string; onPress: () => void; subtle?: boolean }) {
  return (
    <Pressable style={[styles.btn, subtle && { backgroundColor: 'transparent', borderColor: colors.border }]} onPress={onPress}>
      <Text style={styles.btnText}>{text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  section: { backgroundColor: colors.card, borderRadius: 14, padding: 14, marginBottom: 16, borderWidth: 1, borderColor: colors.border },
  sectionTitle: { color: colors.text, fontWeight: '700', fontSize: 16, marginBottom: 12 },
  label: { color: colors.muted, fontSize: 13, marginBottom: 6 },
  input: { color: colors.text, backgroundColor: colors.bg, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 10 },
  segment: { flexDirection: 'row', backgroundColor: colors.bg, borderRadius: 10, padding: 3, marginBottom: 14 },
  segBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  segOn: { backgroundColor: colors.accent },
  segText: { color: colors.text, fontWeight: '600' },
  link: { color: '#7aa7ff', marginBottom: 12 },
  btn: { borderWidth: 1, borderColor: colors.accent, borderRadius: 10, paddingVertical: 10, alignItems: 'center', backgroundColor: colors.accentSoft },
  btnText: { color: colors.text, fontWeight: '600' },
  status: { color: colors.muted, marginTop: 8, fontSize: 13 },
  save: { backgroundColor: colors.accent, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  saveText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  footnote: { color: colors.muted, fontSize: 12, textAlign: 'center', marginTop: 12 },
});
