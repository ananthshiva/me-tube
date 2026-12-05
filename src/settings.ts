import { secrets } from './secrets';
import { loadJSON, loadJSONForUpdate, saveJSON } from './storage';

export type ProviderId = 'gemini' | 'anthropic' | 'openai';

export interface Settings {
  provider: ProviderId;
  geminiKey: string;
  geminiModel: string;
  anthropicKey: string;
  anthropicModel: string;
  openaiKey: string;
  openaiModel: string;
  youtubeKey: string;
  /** Videos up to this long (seconds) count as Shorts and play whole. Shorts can be up to 3 minutes. */
  maxSeconds: number;
  /** Longer videos play as a preview clip of this many seconds, with a "Watch full video" button. */
  clipSeconds: number;
  /** Two-letter language code passed to YouTube search, e.g. "en". Empty = any. */
  language: string;
  /** Two-letter country code for YouTube search, e.g. "IN". Only videos viewable there. Empty = any. */
  region: string;
}

export const DEFAULT_SETTINGS: Settings = {
  provider: 'gemini',
  geminiKey: '',
  // "-latest" alias always points at Google's current Flash model, so it survives model retirements.
  geminiModel: 'gemini-flash-latest',
  anthropicKey: '',
  anthropicModel: 'claude-haiku-5-5',
  openaiKey: '',
  // A small, cheap model is plenty for ranking and preference edits. Any chat model name works here.
  openaiModel: 'gpt-5-mini',
  youtubeKey: '',
  maxSeconds: 180,
  clipSeconds: 60,
  language: 'en',
  region: '',
};

const KEY = 'settings:v1';

/** The API keys. These go to secure storage; everything else stays in plain app storage. */
export const SECRET_FIELDS = ['geminiKey', 'anthropicKey', 'openaiKey', 'youtubeKey'] as const;
type SecretField = (typeof SECRET_FIELDS)[number];

export async function loadSettings(): Promise<Settings> {
  const saved = await loadJSON<Partial<Settings>>(KEY, {});
  const s: Settings = { ...DEFAULT_SETTINGS, ...(saved && typeof saved === 'object' ? saved : {}) };
  for (const f of SECRET_FIELDS) {
    try {
      const v = await secrets.get(f);
      // A key in secure storage wins. Without one, a key still in plain storage (from before the
      // upgrade, or saved while secure storage failed) keeps the app working.
      if (v !== null) s[f] = v;
    } catch {
      // secure storage unavailable: use whatever plain storage has
    }
  }
  return s;
}

export async function saveSettings(s: Settings): Promise<void> {
  const plain: Settings = { ...s };
  for (const f of SECRET_FIELDS) {
    try {
      if (s[f]) await secrets.set(f, s[f]);
      else await secrets.remove(f);
      plain[f] = '';
    } catch {
      // Secure storage failed: keep the key in plain storage rather than lose it.
      await secrets.remove(f).catch(() => {});
    }
  }
  await saveJSON(KEY, plain);
}

/**
 * Upgrade step: moves keys saved by versions before secure storage out of plain storage.
 * Each key is copied and read back before the plain copy is cleared, so a failure part-way
 * loses nothing; the step just runs again on the next launch.
 */
export async function moveKeysToSecureStore(): Promise<void> {
  const saved = await loadJSONForUpdate<Partial<Settings> | null>(KEY, null);
  if (!saved || typeof saved !== 'object') return;
  const moved: SecretField[] = [];
  for (const f of SECRET_FIELDS) {
    const v = saved[f];
    if (typeof v !== 'string' || !v) continue;
    // A newer key already in secure storage wins; the old plain copy is just dropped.
    if ((await secrets.get(f)) === null) {
      await secrets.set(f, v);
      if ((await secrets.get(f)) !== v) throw new Error(`Secure storage did not keep ${f}`);
    }
    moved.push(f);
  }
  if (!moved.length) return;
  const cleared = { ...saved };
  for (const f of moved) cleared[f] = '';
  await saveJSON(KEY, cleared);
}

export function activeLlmKey(s: Settings): string {
  return s.provider === 'gemini' ? s.geminiKey : s.provider === 'openai' ? s.openaiKey : s.anthropicKey;
}
