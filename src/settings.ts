import { loadJSON, saveJSON } from './storage';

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

export async function loadSettings(): Promise<Settings> {
  const saved = await loadJSON<Partial<Settings>>(KEY, {});
  return { ...DEFAULT_SETTINGS, ...saved };
}

export async function saveSettings(s: Settings): Promise<void> {
  await saveJSON(KEY, s);
}

export function activeLlmKey(s: Settings): string {
  return s.provider === 'gemini' ? s.geminiKey : s.provider === 'openai' ? s.openaiKey : s.anthropicKey;
}
