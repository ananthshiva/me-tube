import { createProvider } from '../llm';
import { Playlist, playlists, cleanName } from '../playlists';
import { Settings } from '../settings';
import { QuotaExhaustedError, searchManual, SearchFilter } from '../youtube/api';
import { Video } from '../youtube/types';
import { BadReplyError, completeJson, rankBatch, RankContext } from './agent';
import { aiFor, aiPausedReason, isOffline, markOffline, pauseAi } from './feed';
import { finalScore, prefilter } from './scoring';
import { EMPTY_PROFILE, Profile } from './types';

/**
 * "Create playlist with prompt": the user describes a playlist in their own words
 * ("30 min of beginner football drills") and the agent builds it with the same pieces the
 * feed uses: one AI call to plan searches, the Search tab's cached searches (a repeat within
 * 24 h is free), the free pre-filter, ONE AI ranking call, and keyword ranking whenever the AI
 * is unavailable.
 */

/** At most this many 100-unit searches per playlist; fewer when the first ones already found enough. */
export const MAX_PLAYLIST_SEARCHES = 3;
const RANK_BATCH = 30;
const MIN_SCORE = 4;
export const DEFAULT_COUNT = 15;
export const MAX_COUNT = 50;
const MAX_MINUTES = 600;
const MAX_VIDEO_SEC = 3 * 3600;

export interface PlaylistPlan {
  name: string;
  queries: string[];
  avoid: string[];
  /** Total running time asked for, if any. */
  targetMinutes?: number;
  /** Number of videos asked for (or a default when only a time is given). */
  count: number;
  /** YouTube's length buckets: short < 4 min, medium 4–20 min, long > 20 min. */
  videoLength: SearchFilter;
}

const TIME = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/i;
const COUNT = /\b(\d{1,3})\s*(videos?|clips?|shorts|songs?|tracks?|episodes?|tutorials?|drills?|workouts?)\b/i;

/** Reads "30 min", "1.5 hours" or "10 videos" out of a description. Pure. */
export function parseTarget(text: string): { minutes?: number; count?: number } {
  const out: { minutes?: number; count?: number } = {};
  const t = TIME.exec(text);
  if (t) {
    const n = Number(t[1]);
    const minutes = /^h/i.test(t[2]) ? n * 60 : n;
    if (minutes > 0) out.minutes = Math.min(MAX_MINUTES, Math.round(minutes));
  }
  const c = COUNT.exec(text);
  if (c) {
    const n = Number(c[1]);
    if (n > 0) out.count = Math.min(MAX_COUNT, n);
  }
  return out;
}

const clampCount = (n: unknown, fallback: number) =>
  typeof n === 'number' && Number.isFinite(n) && n >= 1 ? Math.min(MAX_COUNT, Math.round(n)) : fallback;
const clampMinutes = (n: unknown) =>
  typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.min(MAX_MINUTES, Math.round(n)) : undefined;

/** A short name from the description, e.g. "Beginner football drills". */
export function nameFromPrompt(prompt: string): string {
  const core = prompt
    .replace(TIME, '')
    .replace(COUNT, (_m, _n, what) => what)
    .replace(/^\s*(of|with|for)\b/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const base = core || prompt.trim() || 'Playlist';
  const short = base.length > 40 ? `${base.slice(0, 40).replace(/\s+\S*$/, '')}…` : base;
  return cleanName(short.charAt(0).toUpperCase() + short.slice(1));
}

/** Builds a plan from the description alone, for when the AI can't be used. Pure. */
export function fallbackPlan(prompt: string): PlaylistPlan {
  const { minutes, count } = parseTarget(prompt);
  const cleaned = prompt.replace(TIME, '').replace(/^\s*(of|with|for)\b/i, '').trim();
  const parts = cleaned
    .split(/[,;\n]|\band\b/i)
    .map((s) => s.replace(/^\s*(of|with|for)\b/i, '').trim())
    .filter((s) => s.length > 2);
  // Keep keyword-only builds cheap: two searches at most.
  const queries = (parts.length ? parts : [cleaned || prompt.trim()]).slice(0, 2);
  return {
    name: nameFromPrompt(prompt),
    queries,
    avoid: [],
    targetMinutes: minutes,
    count: count ?? (minutes ? MAX_COUNT : DEFAULT_COUNT),
    videoLength: 'any',
  };
}

/** Checks the AI's plan field by field, using the description-only plan for anything missing. Pure. */
export function cleanPlan(raw: any, prompt: string): PlaylistPlan {
  const fb = fallbackPlan(prompt);
  const strs = (x: unknown, max: number) =>
    Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string' && !!s.trim()).map((s) => s.trim()).slice(0, max) : [];
  const queries = strs(raw?.queries, MAX_PLAYLIST_SEARCHES);
  const targetMinutes = clampMinutes(raw?.targetMinutes) ?? fb.targetMinutes;
  const lengths: SearchFilter[] = ['any', 'short', 'medium', 'long'];
  return {
    name: (typeof raw?.name === 'string' && cleanName(raw.name)) || fb.name,
    queries: queries.length ? queries : fb.queries,
    avoid: strs(raw?.avoid, 20).map((a) => a.toLowerCase()),
    targetMinutes,
    count: clampCount(raw?.count, targetMinutes ? MAX_COUNT : fb.count),
    videoLength: lengths.includes(raw?.videoLength) ? raw.videoLength : 'any',
  };
}

/**
 * Picks videos in ranked order until the playlist is full: by running time when a time was
 * asked for (within about 10% over), otherwise by count. A video that would overshoot is
 * skipped so a shorter one further down can still fit. Pure.
 */
export function fillPlaylist(ranked: Video[], plan: Pick<PlaylistPlan, 'targetMinutes' | 'count'>): Video[] {
  if (!plan.targetMinutes) return ranked.slice(0, plan.count);
  const target = plan.targetMinutes * 60;
  const out: Video[] = [];
  let total = 0;
  for (const v of ranked) {
    if (out.length >= plan.count || total >= target * 0.95) break;
    if (total + v.durationSec <= target * 1.1) {
      out.push(v);
      total += v.durationSec;
    }
  }
  // Every candidate was longer than the whole target: one good video beats an empty playlist.
  if (!out.length && ranked.length) out.push(ranked[0]);
  return out;
}

export const totalSeconds = (vs: Video[]) => vs.reduce((n, v) => n + v.durationSec, 0);

/** Enough candidates that ranking has room to choose: twice the target time or count. */
function haveEnough(pool: Video[], plan: PlaylistPlan): boolean {
  if (plan.targetMinutes) return totalSeconds(pool) >= plan.targetMinutes * 60 * 2 && pool.length >= 8;
  return pool.length >= Math.min(RANK_BATCH, plan.count * 2);
}

async function planWithAi(settings: Settings, prompt: string): Promise<{ plan: PlaylistPlan; notice?: string; ai: boolean; offline?: boolean }> {
  const llm = aiFor(settings);
  if (!llm) {
    const notice = createProvider(settings)
      ? `The AI is unavailable right now (${aiPausedReason()}), so this playlist was built from keywords.`
      : 'Built from keywords. Add an AI key in Settings for smarter playlists.';
    return { plan: fallbackPlan(prompt), notice, ai: false };
  }
  const system = `You turn a viewer's description of a YouTube playlist into a search plan. Return JSON:
{"name": string (2-5 words, a title for the playlist),
 "queries": 1-${MAX_PLAYLIST_SEARCHES} YouTube search queries (each search is expensive, so make every one specific enough that most results fit; add -exclusions for things that commonly pollute that search; most descriptions need only 1-2),
 "avoid": lowercase words for topics to keep out,
 "targetMinutes": number or null (total running time, only if the viewer gave one),
 "count": number or null (how many videos, only if the viewer gave one),
 "videoLength": "any" | "short" (under 4 min) | "medium" (4-20 min) | "long" (over 20 min), the length of each video that best fits}`;
  try {
    const raw = await completeJson<any>(llm, { system, prompt: `Playlist description: ${prompt}`, json: true });
    return { plan: cleanPlan(raw, prompt), ai: true };
  } catch (e) {
    pauseAi(e);
    if (isOffline(e)) return { plan: fallbackPlan(prompt), ai: false, offline: true };
    const notice =
      e instanceof BadReplyError
        ? 'The AI sent back something unreadable, so this playlist was built from keywords.'
        : `The AI is unavailable (${(e as Error).message}), so this playlist was built from keywords.`;
    return { plan: fallbackPlan(prompt), notice, ai: false };
  }
}

export interface BuildResult {
  playlist?: Playlist;
  /** What to tell the user: why it failed, or how the build went. */
  notice?: string;
}

/**
 * Builds and saves a playlist from a plain-language description. Costs one AI call to plan,
 * 1–3 searches (free when the same search ran in the last 24 hours), and one AI ranking call.
 */
export async function buildPlaylist(settings: Settings, prompt: string): Promise<BuildResult> {
  const description = prompt.trim();
  if (!description) return { notice: 'Describe the playlist first.' };
  if (!settings.youtubeKey) return { notice: 'Add your YouTube API key in Settings.' };
  const key = settings.youtubeKey.trim();

  const planned = await planWithAi(settings, description);
  if (planned.offline) return { notice: "You're offline. Try again once you're back online." };
  const { plan } = planned;
  let notice = planned.notice;

  // Searches, stopping early once there's enough to choose from.
  const pool: Video[] = [];
  const ids = new Set<string>();
  for (const q of plan.queries.slice(0, MAX_PLAYLIST_SEARCHES)) {
    try {
      const res = await searchManual(q, plan.videoLength, key, { language: settings.language || undefined, region: settings.region || undefined });
      for (const v of res.videos) {
        if (ids.has(v.id) || v.durationSec <= 0 || v.durationSec > MAX_VIDEO_SEC) continue;
        ids.add(v.id);
        pool.push(v);
      }
    } catch (e) {
      if (isOffline(e)) {
        markOffline();
        if (!pool.length) return { notice: "You're offline. Try again once you're back online." };
        break;
      }
      if (e instanceof QuotaExhaustedError) {
        if (!pool.length) return { notice: e.message };
        notice = `${e.message} The playlist uses what was found before that.`;
        break;
      }
      notice = `Search failed: ${(e as Error).message}`;
    }
    if (haveEnough(pool, plan)) break;
  }
  if (!pool.length) return { notice: notice ?? 'No playable videos found for that description. Try wording it differently.' };

  // The same free pre-filter and single ranking call the feed uses.
  const profile: Profile = { ...EMPTY_PROFILE, summary: description, queries: plan.queries, avoid: plan.avoid, updatedAt: Date.now() };
  const candidates = prefilter(pool, profile, {}).slice(0, RANK_BATCH);
  const context: RankContext = { name: plan.name, description, playlist: true };
  let llmScores: Record<string, number> = {};
  const llm = planned.ai ? aiFor(settings) : null;
  if (llm && candidates.length) {
    try {
      llmScores = await rankBatch(llm, profile, {}, candidates, context);
    } catch (e) {
      pauseAi(e);
      notice = isOffline(e)
        ? 'Lost the connection while ranking, so this playlist was ranked by keywords.'
        : e instanceof BadReplyError
          ? 'The AI sent back something unreadable, so this playlist was ranked by keywords.'
          : `The AI is unavailable (${(e as Error).message}), so this playlist was ranked by keywords.`;
    }
  }
  const scorable = Object.keys(llmScores).length ? candidates.filter((v) => llmScores[v.id] !== undefined) : candidates;
  const ranked = scorable
    .map((v) => ({ v, score: finalScore(v, profile, {}, llmScores[v.id]) }))
    .filter((x) => x.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.v);
  if (!ranked.length) return { notice: notice ?? 'Nothing found matched that description well enough. Try wording it differently.' };

  const videos = fillPlaylist(ranked, plan);
  if (plan.targetMinutes) {
    const got = Math.round(totalSeconds(videos) / 60);
    if (got < plan.targetMinutes * 0.8) notice = [notice, `Found about ${got} of the ${plan.targetMinutes} minutes you asked for.`].filter(Boolean).join(' ');
  }
  const playlist = await playlists.create(plan.name, videos, description);
  return { playlist, notice };
}
