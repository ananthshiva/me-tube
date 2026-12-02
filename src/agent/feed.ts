import { createProvider } from '../llm';
import { Settings } from '../settings';
import { getVideos, QuotaExhaustedError, searchShorts } from '../youtube/api';
import { Video } from '../youtube/types';
import { rankBatch, refineFromFeedback } from './agent';
import { memory } from './memory';
import { finalScore, isAvoided, likedChannels, pickQueries } from './scoring';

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
 * Builds the next chunk of the feed:
 * 1. pick 2 searches (rotating through your profile queries, plus a channel you keep liking)
 * 2. search YouTube (cached 24h) and fetch details, keep only real Shorts you haven't seen
 * 3. rank the whole batch with a single LLM call, blend in channel affinity, drop low scores
 */
export async function refillFeed(settings: Settings, exclude: Set<string>): Promise<RefillResult> {
  if (!settings.youtubeKey) return { videos: [], notice: 'Add your YouTube API key in Settings.' };
  const profile = await memory.profile();
  const affinity = await memory.affinity();
  const seen = await memory.seen();
  for (const id of exclude) seen.add(id);

  const cursor = await memory.cursor();
  const queries = pickQueries(profile, cursor, QUERIES_PER_REFILL);
  await memory.saveCursor(cursor + QUERIES_PER_REFILL);
  if (!queries.length) return { videos: [], notice: 'Tell the agent what you like to watch to start your feed.' };

  const searches: { q?: string; channelId?: string }[] = queries.map((q) => ({ q }));
  const liked = likedChannels(affinity);
  if (liked.length && cursor % 3 === 0) searches.push({ channelId: liked[(cursor / 3) % liked.length] });

  const ids = new Set<string>();
  let notice: string | undefined;
  for (const s of searches) {
    try {
      for (const id of await searchShorts({ ...s, language: settings.language || undefined }, settings.youtubeKey.trim(), seen)) ids.add(id);
    } catch (e) {
      notice = e instanceof QuotaExhaustedError ? e.message : `Search failed: ${(e as Error).message}`;
      if (e instanceof QuotaExhaustedError) break;
    }
  }
  if (!ids.size) return { videos: [], notice: notice ?? 'No new Shorts found for these searches. Pull down to try others.' };

  const details = await getVideos(Array.from(ids), settings.youtubeKey.trim());
  const candidates = details
    .filter((v) => v.durationSec > 0 && v.durationSec <= settings.maxSeconds)
    .filter((v) => !isAvoided(v, profile))
    .slice(0, RANK_BATCH);

  let llmScores: Record<string, number> = {};
  const llm = createProvider(settings);
  if (llm && candidates.length) {
    try {
      llmScores = await rankBatch(llm, profile, affinity, candidates);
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
  return { videos: ranked, notice: ranked.length ? notice : notice ?? 'Nothing in this batch matched your taste. Pull down to try again.' };
}

/** After enough reactions, ask the LLM to fold them into the profile. Returns a chat note or null. */
export async function maybeRefine(settings: Settings): Promise<string | null> {
  if ((await memory.eventsSinceRefine()) < REFINE_EVERY) return null;
  const llm = createProvider(settings);
  if (!llm) return null;
  const profile = await memory.profile();
  if (!profile.queries.length) return null;
  const { note, profile: next } = await refineFromFeedback(llm, profile, await memory.events());
  await memory.saveProfile(next);
  await memory.resetRefineCounter();
  const chat = await memory.chat();
  await memory.saveChat([...chat, { role: 'agent', text: note, at: Date.now() }]);
  return note;
}
