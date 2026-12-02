import { createProvider } from '../llm';
import { Settings } from '../settings';
import { getVideos, QuotaExhaustedError, searchShorts } from '../youtube/api';
import { Video } from '../youtube/types';
import { chatWithAgent, rankBatch, refineFromFeedback } from './agent';
import { memory } from './memory';
import { Mood } from './moods';
import { durationFor, finalScore, fitsLength, isAvoided, likedChannels, pickQueries } from './scoring';
import { EMPTY_PROFILE, Profile } from './types';

const QUERIES_PER_REFILL = 2;
const RANK_BATCH = 30;
const MIN_SCORE = 4;
const REFINE_EVERY = 15;

export interface RefillResult {
  videos: Video[];
  /** Human-readable status for the UI, e.g. why nothing came back. */
  notice?: string;
}

/**
 * Builds the next chunk of a mood's feed:
 * 1. pick 2 searches (rotating through the mood's queries, plus a channel you keep liking),
 *    aimed at Shorts, longer videos, or both depending on the mood's length setting
 * 2. search YouTube (cached 24h) and fetch details, keep only videos that fit and you haven't seen
 * 3. rank the whole batch with a single LLM call, blend in channel affinity, drop low scores
 * Quota per refill is the same whatever the video length: 2 searches (200 units) + 1 details call.
 */
export async function refillFeed(settings: Settings, mood: Mood, exclude: Set<string>): Promise<RefillResult> {
  if (!settings.youtubeKey) return { videos: [], notice: 'Add your YouTube API key in Settings.' };
  const profile = await memory.profile(mood.id);
  const affinity = await memory.affinity();
  const seen = await memory.seen();
  for (const id of exclude) seen.add(id);

  const cursor = await memory.cursor(mood.id);
  const queries = pickQueries(profile, cursor, QUERIES_PER_REFILL);
  await memory.saveCursor(mood.id, cursor + QUERIES_PER_REFILL);
  if (!queries.length) return { videos: [], notice: `Tell the agent what "${mood.name}" should show to start this feed.` };

  const searches: { q?: string; channelId?: string }[] = queries.map((q) => ({ q }));
  const liked = likedChannels(affinity);
  if (liked.length && cursor % 3 === 0) searches.push({ channelId: liked[(cursor / 3) % liked.length] });

  const ids = new Set<string>();
  let notice: string | undefined;
  for (const [i, s] of searches.entries()) {
    try {
      const query = { ...s, language: settings.language || undefined, duration: durationFor(mood.length, cursor + i) };
      for (const id of await searchShorts(query, settings.youtubeKey.trim(), seen)) ids.add(id);
    } catch (e) {
      notice = e instanceof QuotaExhaustedError ? e.message : `Search failed: ${(e as Error).message}`;
      if (e instanceof QuotaExhaustedError) break;
    }
  }
  if (!ids.size) return { videos: [], notice: notice ?? 'No new videos found for these searches. Pull down to try others.' };

  const details = await getVideos(Array.from(ids), settings.youtubeKey.trim());
  const candidates = details
    .filter((v) => fitsLength(v.durationSec, mood.length, settings.maxSeconds))
    .filter((v) => !isAvoided(v, profile))
    .slice(0, RANK_BATCH);

  let llmScores: Record<string, number> = {};
  const llm = createProvider(settings);
  if (llm && candidates.length) {
    try {
      llmScores = await rankBatch(llm, profile, affinity, candidates, mood);
    } catch (e) {
      notice = `AI ranking unavailable (${(e as Error).message}); using keyword ranking.`;
    }
  }

  const ranked = candidates
    .map((v) => ({ v, score: finalScore(v, profile, affinity, llmScores[v.id]) }))
    .filter((x) => x.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.v);

  // Everything we looked at counts as seen, so low scorers don't come back tomorrow.
  await memory.markSeen(candidates.map((v) => v.id));
  return { videos: ranked, notice: ranked.length ? notice : notice ?? 'Nothing in this batch matched. Pull down to try again.' };
}

/** After enough reactions in a mood, ask the LLM to fold them into that mood's profile. Returns a chat note or null. */
export async function maybeRefine(settings: Settings, mood: Mood): Promise<string | null> {
  if ((await memory.eventsSinceRefine(mood.id)) < REFINE_EVERY) return null;
  const llm = createProvider(settings);
  if (!llm) return null;
  const profile = await memory.profile(mood.id);
  if (!profile.queries.length) return null;
  const { note, profile: next } = await refineFromFeedback(llm, profile, await memory.events(mood.id), mood);
  await memory.saveProfile(mood.id, next);
  await memory.resetRefineCounter(mood.id);
  const chat = await memory.chat(mood.id);
  await memory.saveChat(mood.id, [...chat, { role: 'agent', text: note, at: Date.now() }]);
  return note;
}

/** Turns a mood's plain-language description into search queries (no LLM needed). */
export function fallbackProfile(mood: Mood): Profile {
  const parts = mood.description
    .split(/[,.;\n]|\band\b/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 2)
    .slice(0, 8);
  return { ...EMPTY_PROFILE, summary: mood.description, queries: parts.length ? parts : [mood.name], updatedAt: Date.now() };
}

/**
 * Sets up (or re-sets up after an edit) a mood's profile from its description.
 * Uses the LLM when a key is set; otherwise splits the description into searches.
 */
export async function setupMood(settings: Settings, mood: Mood): Promise<string> {
  const llm = createProvider(settings);
  const current = await memory.profile(mood.id);
  let reply: string;
  let profile: Profile;
  if (llm && mood.description.trim()) {
    try {
      const res = await chatWithAgent(
        llm,
        current,
        await memory.chat(mood.id),
        `Set up my "${mood.name}" mood. In this mood I want: ${mood.description}`,
        mood,
      );
      reply = res.reply;
      profile = res.profile;
    } catch (e) {
      profile = fallbackProfile(mood);
      reply = `I couldn't reach the AI (${(e as Error).message}), so I made simple searches from your description.`;
    }
  } else {
    profile = fallbackProfile(mood);
    reply = 'I made simple searches from your description. Add an AI key in Settings for smarter picks.';
  }
  await memory.saveProfile(mood.id, profile);
  const chat = await memory.chat(mood.id);
  await memory.saveChat(mood.id, [
    ...chat,
    { role: 'user', text: `${mood.emoji} ${mood.name}: ${mood.description}`, at: Date.now() },
    { role: 'agent', text: reply, at: Date.now() },
  ]);
  return reply;
}
