import { createProvider } from '../llm';
import { NetworkError } from '../net';
import { activeLlmKey, Settings } from '../settings';
import { channelUploads, getVideos, QuotaExhaustedError, searchShorts } from '../youtube/api';
import { Video } from '../youtube/types';
import { BadReplyError, chatWithAgent, rankBatch, refineFromFeedback } from './agent';
import { anchorRefined, needsRebuild } from './anchor';
import { memory } from './memory';
import { Mood } from './moods';
import { durationFor, finalScore, fitsLength, isWeak, moodAffinity, moodChannels, pickQueries, prefilter, pruneStats, recordYield } from './scoring';
import { EMPTY_PROFILE, Profile } from './types';

const MAX_SEARCHES = 2;

/**
 * When the AI fails (rate limit, daily limit, no credit, outage), the feed stops calling it for
 * a few minutes and runs on keyword ranking instead. Without this, every refill and every
 * reaction would call it again, wait through retries, and burn more of the free allowance.
 */
const AI_PAUSE_MS = 5 * 60_000;
let aiPausedUntil = 0;
let aiPauseReason = '';
/** Which provider + key the pause is for: switching provider or pasting a new key lifts it at once. */
let aiPausedFor = '';
let aiCurrent = '';
/** When a request last failed for lack of a connection. Offline is not the AI's fault. */
let lastOffline = 0;
const OFFLINE_MEMORY_MS = 30_000;
const recentlyOffline = () => Date.now() - lastOffline < OFFLINE_MEMORY_MS;
/** No connection at all, as opposed to a slow or failing server. */
export const isOffline = (e: unknown) => e instanceof NetworkError && !e.timedOut;
export const OFFLINE_NOTICE = "You're offline. Showing videos already saved on the phone; pull down to refresh once you're back online.";
const OFFLINE_EMPTY = "You're offline. Pull down to try again once you're back online.";

export function pauseAi(e: unknown) {
  // An unreadable reply (already asked twice) is a one-off: the AI is up, so keep using it.
  if (e instanceof BadReplyError) return;
  // Offline: the AI is fine, so don't keep it off for minutes after the connection comes back.
  if (isOffline(e)) {
    lastOffline = Date.now();
    return;
  }
  aiPausedUntil = Date.now() + AI_PAUSE_MS;
  aiPausedFor = aiCurrent;
  aiPauseReason = (e as Error)?.message ?? 'unavailable';
}
/** The AI to use now, or null while it's paused after a failure (keyword ranking meanwhile). */
export function aiFor(settings: Settings) {
  aiCurrent = `${settings.provider}:${activeLlmKey(settings)}`;
  const paused = Date.now() < aiPausedUntil && aiPausedFor === aiCurrent;
  return paused ? null : createProvider(settings);
}
/** Why the AI is paused, for notices. */
export const aiPausedReason = () => aiPauseReason;
export const markOffline = () => {
  lastOffline = Date.now();
};
const CHANNELS_PER_REFILL = 2;
/** If liked channels already supplied this many fresh videos, one discovery search is enough. */
const POOL_ENOUGH = 20;
const RANK_BATCH = 30;
const MIN_SCORE = 4;
const REFINE_EVERY = 15;

export interface RefillResult {
  videos: Video[];
  /** Human-readable status for the UI, e.g. why nothing came back. */
  notice?: string;
  /** The mood's profile was rebuilt from its description before searching. */
  rebuilt?: boolean;
}

/**
 * Builds the next chunk of a mood's feed, spending as little quota as possible:
 * 1. channel pool: new uploads from channels this mood's reactions show you like, read from
 *    their free RSS feeds (or 1 unit via the uploads playlist)
 * 2. discovery: 1–2 searches (100 units each) from the mood's best-performing queries,
 *    served from the phone's cache or the next page whenever possible
 * 3. drop seen / wrong-length videos, then a free pre-filter (avoid-list, disliked channels,
 *    spam, duplicate titles), and send only the top 30 to ONE AI ranking call
 * 4. record how well each query did, so weak queries stop being used
 */
export async function refillFeed(settings: Settings, mood: Mood, exclude: Set<string>): Promise<RefillResult> {
  if (!settings.youtubeKey) return { videos: [], notice: 'Add your YouTube API key in Settings.' };
  const key = settings.youtubeKey.trim();
  // Self-heal: a profile not built from this mood's current description (stale data from an
  // older version, or an edit that never got applied) is rebuilt before it can pick videos.
  const stored = await memory.profile(mood.id);
  // A mood set up while the AI was down got simple searches; upgrade it once the AI is back.
  // Not while offline: the AI can't be reached, and setup would start the mood over for nothing.
  const rebuilt = needsRebuild(stored, mood.description) || (!!stored.basic && !!aiFor(settings) && !recentlyOffline());
  if (rebuilt) await setupMood(settings, mood);
  const [profile, seen, events, stats, cursor] = await Promise.all([
    memory.profile(mood.id),
    memory.seen(),
    memory.events(mood.id),
    memory.queryStats(mood.id),
    memory.cursor(mood.id),
  ]);
  for (const id of exclude) seen.add(id);
  // Only reactions given in this mood shape this mood's feed; nothing carries over from others.
  const affinity = moodAffinity(events);
  await memory.saveCursor(mood.id, cursor + MAX_SEARCHES);

  /** Where each candidate came from: a query string, or "channel". */
  const source = new Map<string, string>();
  const add = (ids: string[], from: string) => ids.forEach((id) => !source.has(id) && !seen.has(id) && source.set(id, from));
  let notice: string | undefined;

  // 1. Channel pool (free or 1 unit).
  const channels = moodChannels(events);
  for (let i = 0; i < Math.min(CHANNELS_PER_REFILL, channels.length); i++) {
    try {
      add(await channelUploads(channels[(cursor + i) % channels.length], key, seen), 'channel');
    } catch {
      // a channel feed failing isn't worth surfacing
    }
  }

  // 2. Discovery searches.
  const searchCount = source.size >= POOL_ENOUGH ? 1 : MAX_SEARCHES;
  const queries = pickQueries(profile, cursor, searchCount, stats);
  if (!queries.length && !source.size) return { videos: [], notice: `Tell the agent what "${mood.name}" should show to start this feed.` };
  const searched = new Set<string>();
  for (const [i, q] of queries.entries()) {
    try {
      const res = await searchShorts(
        { q, language: settings.language || undefined, region: settings.region || undefined, duration: durationFor(mood.length, cursor + i) },
        key,
        seen,
      );
      if (res.searched) searched.add(q);
      add(res.ids, q);
    } catch (e) {
      if (isOffline(e)) {
        lastOffline = Date.now();
        notice = OFFLINE_NOTICE;
        break; // the next search would fail the same way
      }
      notice = e instanceof QuotaExhaustedError ? e.message : `Search failed: ${(e as Error).message}`;
      if (e instanceof QuotaExhaustedError) break;
    }
  }
  if (!source.size) {
    if (notice === OFFLINE_NOTICE) return { videos: [], notice: OFFLINE_EMPTY };
    return { videos: [], notice: notice ?? 'No new videos found for these searches. Pull down to try others.' };
  }

  // 3. Details (1 unit per 50), cheap filters, then the AI on the best 30 only.
  let details: Awaited<ReturnType<typeof getVideos>>;
  try {
    details = await getVideos(Array.from(source.keys()), key);
  } catch (e) {
    if (!isOffline(e)) throw e;
    lastOffline = Date.now();
    return { videos: [], notice: OFFLINE_EMPTY };
  }
  const fitting = details.filter((v) => fitsLength(v.durationSec, mood.length, settings.maxSeconds));
  const candidates = prefilter(fitting, profile, affinity).slice(0, RANK_BATCH);
  // Wrong-length and filtered-out videos are marked seen too, so they're never fetched again.
  const rejected = details.filter((v) => !fitting.includes(v) || !prefilter([v], profile, affinity).length).map((v) => v.id);

  let llmScores: Record<string, number> = {};
  const llm = aiFor(settings);
  if (llm && candidates.length) {
    try {
      llmScores = await rankBatch(llm, profile, affinity, candidates, mood);
    } catch (e) {
      pauseAi(e);
      notice = isOffline(e)
        ? OFFLINE_NOTICE
        : e instanceof BadReplyError
          ? 'The AI sent back something unreadable, so this batch used keyword ranking.'
          : `AI unavailable (${(e as Error).message}). Using keyword ranking for a few minutes.`;
    }
  } else if (!llm && createProvider(settings) && candidates.length) {
    notice = `Using keyword ranking while the AI is unavailable (${aiPauseReason}).`;
  }

  // When the AI ranked this batch, a video it left unscored doesn't get in on keywords alone.
  const scorable = Object.keys(llmScores).length ? candidates.filter((v) => llmScores[v.id] !== undefined) : candidates;
  const scored = scorable.map((v) => ({ v, score: finalScore(v, profile, affinity, llmScores[v.id]) }));
  const ranked = scored
    .filter((x) => x.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.v);

  // 4. Query yield: of what each query sent to ranking, how much was kept.
  let nextStats = stats;
  for (const q of queries) {
    const sent = candidates.filter((v) => source.get(v.id) === q).length;
    const kept = ranked.filter((v) => source.get(v.id) === q).length;
    nextStats = recordYield(nextStats, q, searched.has(q), sent, kept);
  }
  await memory.saveQueryStats(mood.id, pruneStats(nextStats, profile.queries.concat(profile.favoriteChannels.map((c) => `${c} shorts`))));

  await memory.markSeen([...candidates.map((v) => v.id), ...rejected]);
  return { rebuilt, videos: ranked, notice: ranked.length ? notice : notice ?? 'Nothing in this batch matched. Pull down to try again.' };
}

/** After enough reactions in a mood, ask the LLM to fold them into that mood's profile. Returns a chat note or null. */
const refining = new Set<string>();
export async function maybeRefine(settings: Settings, mood: Mood): Promise<string | null> {
  // Reactions come in quickly; without this, two of them could start two AI updates at once.
  if (refining.has(mood.id)) return null;
  refining.add(mood.id);
  try {
    return await refineNow(settings, mood);
  } finally {
    refining.delete(mood.id);
  }
}

async function refineNow(settings: Settings, mood: Mood): Promise<string | null> {
  const since = await memory.eventsSinceRefine(mood.id);
  const stats = await memory.queryStats(mood.id);
  const current = await memory.profile(mood.id);
  const weak = current.queries.filter((q) => isWeak(stats[q])).length;
  // Refine every 15 reactions, or sooner when half the queries are wasting searches.
  const due = since >= REFINE_EVERY || (since >= 5 && current.queries.length > 0 && weak * 2 >= current.queries.length);
  if (!due) return null;
  const llm = aiFor(settings);
  if (!llm) return null; // tried again after the pause; reactions keep counting meanwhile
  const profile = await memory.profile(mood.id);
  if (!profile.queries.length) return null;
  // Only the reactions since the last update go to the AI, never the whole history.
  const recent = (await memory.events(mood.id)).slice(-Math.min(since, 30));
  let res: Awaited<ReturnType<typeof refineFromFeedback>>;
  try {
    res = await refineFromFeedback(llm, profile, recent, mood, stats);
  } catch (e) {
    pauseAi(e);
    return null;
  }
  const { note, profile: refined } = res;
  // Reactions can add searches and channels, but never replace what the mood was set up for.
  const next = anchorRefined(profile, refined, await memory.events(mood.id));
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
  const queries = parts.length ? parts : [mood.name];
  return { ...EMPTY_PROFILE, summary: mood.description, queries, core: queries, builtFor: mood.description, basic: true, updatedAt: Date.now() };
}

/**
 * Sets up (or re-sets up after an edit) a mood's profile from its description.
 * Uses the LLM when a key is set; otherwise splits the description into searches.
 */
const settingUp = new Map<string, Promise<string>>();
export function setupMood(settings: Settings, mood: Mood): Promise<string> {
  // The editor and the feed can both ask for the same setup at once; do it only once.
  const key = `${mood.id}|${mood.description}`;
  const running = settingUp.get(key);
  if (running) return running;
  const p = doSetupMood(settings, mood).finally(() => settingUp.delete(key));
  settingUp.set(key, p);
  return p;
}

async function doSetupMood(settings: Settings, mood: Mood): Promise<string> {
  const llm = aiFor(settings);
  // Build from scratch: the description defines the mood, so earlier searches, liked channels
  // and chat from a previous description mustn't leak into it.
  const current = EMPTY_PROFILE;
  await memory.resetLearning(mood.id);
  let reply: string;
  let profile: Profile;
  if (llm && mood.description.trim()) {
    try {
      const res = await chatWithAgent(
        llm,
        current,
        [],
        `Set up my "${mood.name}" mood from scratch. In this mood I want only: ${mood.description}`,
        mood,
      );
      reply = res.reply;
      profile = { ...res.profile, core: res.profile.queries, builtFor: mood.description };
    } catch (e) {
      pauseAi(e);
      profile = fallbackProfile(mood);
      reply = isOffline(e)
        ? "You're offline, so I made simple searches from your description. I'll redo them properly once you're back online."
        : `I couldn't reach the AI (${(e as Error).message}), so I made simple searches from your description.`;
    }
  } else {
    profile = fallbackProfile(mood);
    reply = createProvider(settings)
      ? "The AI is busy or out of free requests right now, so I made simple searches from your description. I'll redo them properly once it's back."
      : 'I made simple searches from your description. Add an AI key in Settings for smarter picks.';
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
