import { loadJSON, saveJSON } from '../storage';
import { AFFINITY_DELTA } from './scoring';
import { ChannelAffinity, ChatMessage, EMPTY_PROFILE, FeedbackEvent, Profile } from './types';

/** Everything the agent remembers, stored on the phone. */
export const memory = {
  profile: () => loadJSON<Profile>('agent:profile', EMPTY_PROFILE),
  saveProfile: (p: Profile) => saveJSON('agent:profile', p),

  chat: () => loadJSON<ChatMessage[]>('agent:chat', []),
  saveChat: (c: ChatMessage[]) => saveJSON('agent:chat', c.slice(-60)),

  events: () => loadJSON<FeedbackEvent[]>('agent:events', []),
  affinity: () => loadJSON<ChannelAffinity>('agent:affinity', {}),

  async seen(): Promise<Set<string>> {
    return new Set(await loadJSON<string[]>('agent:seen', []));
  },
  async markSeen(ids: string[]) {
    const s = await loadJSON<string[]>('agent:seen', []);
    const merged = Array.from(new Set([...s, ...ids]));
    await saveJSON('agent:seen', merged.slice(-5000));
  },

  async recordEvent(e: FeedbackEvent) {
    const events = await loadJSON<FeedbackEvent[]>('agent:events', []);
    events.push(e);
    await saveJSON('agent:events', events.slice(-300));

    const aff = await loadJSON<ChannelAffinity>('agent:affinity', {});
    const cur = aff[e.channelId] ?? { title: e.channelTitle, score: 0 };
    aff[e.channelId] = { title: e.channelTitle, score: cur.score + AFFINITY_DELTA[e.action] };
    await saveJSON('agent:affinity', aff);

    const pending = (await loadJSON<number>('agent:eventsSinceRefine', 0)) + 1;
    await saveJSON('agent:eventsSinceRefine', pending);
  },

  eventsSinceRefine: () => loadJSON<number>('agent:eventsSinceRefine', 0),
  resetRefineCounter: () => saveJSON('agent:eventsSinceRefine', 0),

  cursor: () => loadJSON<number>('agent:queryCursor', 0),
  saveCursor: (n: number) => saveJSON('agent:queryCursor', n),
};
