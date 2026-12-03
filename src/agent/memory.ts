import { loadJSON, saveJSON } from '../storage';
import { DEFAULT_MOOD_ID } from './moods';
import { AFFINITY_DELTA, QueryStats } from './scoring';
import { ChannelAffinity, ChatMessage, EMPTY_PROFILE, FeedbackEvent, Profile } from './types';

/**
 * Watch history is kept small on purpose:
 * - "seen" is just video ids (11 chars each), capped at SEEN_CAP, shared by all moods. It is only
 *   used on the phone to drop repeats before anything reaches the AI.
 * - reactions are capped at EVENTS_CAP per mood. The AI never sees this list; it only sees the
 *   reactions since its last profile update (at most ~30), and then folds them into the profile.
 */
const SEEN_CAP = 10_000;
const EVENTS_CAP = 200;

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
    await saveJSON('agent:seen', merged.slice(-SEEN_CAP));
  },

  async recordEvent(mood: string, e: FeedbackEvent) {
    const events = await memory.events(mood);
    events.push(e);
    await saveJSON(k(mood, 'events'), events.slice(-EVENTS_CAP));

    const aff = await memory.affinity();
    const cur = aff[e.channelId] ?? { title: e.channelTitle, score: 0 };
    aff[e.channelId] = { title: e.channelTitle, score: cur.score + AFFINITY_DELTA[e.action] };
    await saveJSON('agent:affinity', aff);

    const pending = (await memory.eventsSinceRefine(mood)) + 1;
    await saveJSON(k(mood, 'sinceRefine'), pending);
  },

  eventsSinceRefine: (mood: string) => loadMood<number>(mood, 'sinceRefine', 'agent:eventsSinceRefine', 0),
  resetRefineCounter: (mood: string) => saveJSON(k(mood, 'sinceRefine'), 0),

  queryStats: (mood: string) => loadJSON<QueryStats>(k(mood, 'queryStats'), {}),
  saveQueryStats: (mood: string, st: QueryStats) => saveJSON(k(mood, 'queryStats'), st),

  /** Fresh start for a mood whose description changed: its old reactions and query stats no longer apply. */
  async resetLearning(mood: string) {
    await Promise.all([
      saveJSON(k(mood, 'events'), []),
      saveJSON(k(mood, 'sinceRefine'), 0),
      saveJSON(k(mood, 'queryStats'), {}),
      saveJSON(k(mood, 'cursor'), 0),
    ]);
  },

  cursor: (mood: string) => loadMood<number>(mood, 'cursor', 'agent:queryCursor', 0),
  saveCursor: (mood: string, n: number) => saveJSON(k(mood, 'cursor'), n),
};
