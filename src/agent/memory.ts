import { loadJSON, saveJSON } from '../storage';
import { DEFAULT_MOOD_ID } from './moods';
import { AFFINITY_DELTA } from './scoring';
import { ChannelAffinity, ChatMessage, EMPTY_PROFILE, FeedbackEvent, Profile } from './types';

/** Per-mood keys. The default mood falls back to the keys used before moods existed. */
const k = (mood: string, name: string) => `mood:${mood}:${name}`;
async function loadMood<T>(mood: string, name: string, legacyKey: string, fallback: T): Promise<T> {
  const v = await loadJSON<T | null>(k(mood, name), null);
  if (v !== null) return v;
  return mood === DEFAULT_MOOD_ID ? loadJSON<T>(legacyKey, fallback) : fallback;
}

/**
 * Everything the agent remembers, stored on the phone.
 * Profile, chat, reactions and search rotation are per mood. Channel affinity and the
 * "already seen" list are shared, so a video never repeats across moods.
 */
export const memory = {
  profile: (mood: string) => loadMood<Profile>(mood, 'profile', 'agent:profile', EMPTY_PROFILE),
  saveProfile: (mood: string, p: Profile) => saveJSON(k(mood, 'profile'), p),

  chat: (mood: string) => loadMood<ChatMessage[]>(mood, 'chat', 'agent:chat', []),
  saveChat: (mood: string, c: ChatMessage[]) => saveJSON(k(mood, 'chat'), c.slice(-60)),

  events: (mood: string) => loadMood<FeedbackEvent[]>(mood, 'events', 'agent:events', []),
  affinity: () => loadJSON<ChannelAffinity>('agent:affinity', {}),

  async seen(): Promise<Set<string>> {
    return new Set(await loadJSON<string[]>('agent:seen', []));
  },
  async markSeen(ids: string[]) {
    const s = await loadJSON<string[]>('agent:seen', []);
    const merged = Array.from(new Set([...s, ...ids]));
    await saveJSON('agent:seen', merged.slice(-5000));
  },

  async recordEvent(mood: string, e: FeedbackEvent) {
    const events = await memory.events(mood);
    events.push(e);
    await saveJSON(k(mood, 'events'), events.slice(-300));

    const aff = await memory.affinity();
    const cur = aff[e.channelId] ?? { title: e.channelTitle, score: 0 };
    aff[e.channelId] = { title: e.channelTitle, score: cur.score + AFFINITY_DELTA[e.action] };
    await saveJSON('agent:affinity', aff);

    const pending = (await memory.eventsSinceRefine(mood)) + 1;
    await saveJSON(k(mood, 'sinceRefine'), pending);
  },

  eventsSinceRefine: (mood: string) => loadMood<number>(mood, 'sinceRefine', 'agent:eventsSinceRefine', 0),
  resetRefineCounter: (mood: string) => saveJSON(k(mood, 'sinceRefine'), 0),

  cursor: (mood: string) => loadMood<number>(mood, 'cursor', 'agent:queryCursor', 0),
  saveCursor: (mood: string, n: number) => saveJSON(k(mood, 'cursor'), n),
};
