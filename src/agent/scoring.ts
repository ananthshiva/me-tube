import { Video } from '../youtube/types';
import { ChannelAffinity, FeedbackAction, Profile } from './types';

const WORD = /[\p{L}\p{N}]+/gu;
const words = (s: string) => (s.toLowerCase().match(WORD) ?? []).filter((w) => w.length > 2);

/** How each reaction moves a channel's affinity. */
export const AFFINITY_DELTA: Record<FeedbackAction, number> = { like: 2, dislike: -3, skip: -0.5, watch: 0.5, full: 3 };

/** A watch counts as a skip if you left in the first 3 seconds or the first 20% of the video. */
export function classifyView(watchedSec: number, durationSec: number): 'skip' | 'watch' {
  const threshold = Math.min(3, durationSec * 0.2 || 3);
  return watchedSec < threshold ? 'skip' : 'watch';
}

/** True if the video mentions something you asked to avoid. */
export function isAvoided(v: Video, profile: Profile): boolean {
  const text = `${v.title} ${v.description.slice(0, 300)} ${v.channelTitle}`.toLowerCase();
  return profile.avoid.some((a) => a.trim() && text.includes(a.trim().toLowerCase()));
}

/**
 * Keyword-overlap score (0-10) used when the LLM is unavailable (no key, rate limited).
 * Also blended into the LLM score so learned channel affinity always counts.
 */
export function heuristicScore(v: Video, profile: Profile): number {
  const interest = new Set(words([profile.summary, ...profile.queries, ...profile.favoriteChannels].join(' ')));
  if (!interest.size) return 5;
  const vw = new Set(words(`${v.title} ${v.channelTitle} ${v.description.slice(0, 200)}`));
  let hits = 0;
  for (const w of vw) if (interest.has(w)) hits++;
  return Math.min(10, 3 + hits * 1.5);
}

export function affinityBonus(v: Video, affinity: ChannelAffinity): number {
  const a = affinity[v.channelId]?.score ?? 0;
  return Math.max(-4, Math.min(3, a * 0.5));
}

/** Final ranking score: LLM (or heuristic) relevance plus what we learned about the channel. */
/**
 * Final ranking score: LLM (or heuristic) relevance plus what we learned about the channel.
 * A liked channel can only lift a video that is already on topic (relevance ≥ 5), so a channel
 * you love in one mood can't push its off-topic videos into another mood. Dislikes always count.
 */
export function finalScore(v: Video, profile: Profile, affinity: ChannelAffinity, llmScore?: number): number {
  const base = llmScore ?? heuristicScore(v, profile);
  const bonus = affinityBonus(v, affinity);
  return base + (bonus > 0 && base < 5 ? 0 : bonus);
}

/**
 * Affinity to use inside one mood: likes count only if earned in this mood,
 * dislikes count from anywhere (a channel you never want to see stays out everywhere).
 */
export function moodAffinity(
  global: ChannelAffinity,
  events: { channelId: string; channelTitle: string; action: FeedbackAction }[],
): ChannelAffinity {
  const out: ChannelAffinity = {};
  for (const [id, a] of Object.entries(global)) if (a.score < 0) out[id] = { ...a };
  const local: ChannelAffinity = {};
  for (const e of events) {
    const cur = local[e.channelId] ?? { title: e.channelTitle, score: 0 };
    local[e.channelId] = { title: e.channelTitle, score: cur.score + AFFINITY_DELTA[e.action] };
  }
  for (const [id, a] of Object.entries(local)) if (a.score > 0 && !(out[id]?.score < 0)) out[id] = a;
  return out;
}

/** How well a search query has worked for a mood. */
export interface QueryStat {
  searches: number;
  /** Videos the query brought in that passed the length/seen filters. */
  returned: number;
  /** Of those, how many the ranking kept for the feed. */
  kept: number;
}
export type QueryStats = Record<string, QueryStat>;

/** A query is weak once it has had a fair chance and still rarely produces videos the ranking keeps. */
export function isWeak(stat: QueryStat | undefined): boolean {
  if (!stat || stat.searches < 2 || stat.returned < 10) return false;
  return stat.kept / stat.returned < 0.15;
}

export function recordYield(stats: QueryStats, query: string, searched: boolean, returned: number, kept: number): QueryStats {
  const cur = stats[query] ?? { searches: 0, returned: 0, kept: 0 };
  return { ...stats, [query]: { searches: cur.searches + (searched ? 1 : 0), returned: cur.returned + returned, kept: cur.kept + kept } };
}

/** Drop stats for queries the profile no longer has. */
export function pruneStats(stats: QueryStats, queries: string[]): QueryStats {
  return Object.fromEntries(Object.entries(stats).filter(([q]) => queries.includes(q)));
}

/**
 * Picks the next searches to run, rotating through profile queries and favourite channels,
 * skipping queries that keep producing poor results (unless every query is weak).
 * `cursor` is a persisted counter so each refill explores different queries.
 */
export function pickQueries(profile: Profile, cursor: number, n: number, stats: QueryStats = {}): string[] {
  const all = [...profile.queries, ...profile.favoriteChannels.map((c) => `${c} shorts`)].filter((q) => q.trim());
  const strong = all.filter((q) => !isWeak(stats[q]));
  const pool = strong.length ? strong : all;
  if (!pool.length) return [];
  const out: string[] = [];
  for (let i = 0; i < Math.min(n, pool.length); i++) out.push(pool[(cursor + i) % pool.length]);
  return out;
}

const SPAM = /(free\s+(robux|vbucks|diamonds|gift\s*cards?)|giveaway|subscribe\s+to\s+win|\bhack(ed)?\s+(apk|mod)\b|earn\s+\$?\d+\s*(per|a)\s*day)/i;
const norm = (t: string) => t.toLowerCase().replace(/#\w+/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Free filter run before the AI sees anything: drops videos from channels you clearly dislike,
 * topics on your avoid list, obvious spam, and re-uploads of a title already in the batch.
 * What's left is ordered by keyword match + channel affinity, so the AI ranks the most
 * promising ones first.
 */
export function prefilter(videos: Video[], profile: Profile, affinity: ChannelAffinity): Video[] {
  const titles = new Set<string>();
  const out: { v: Video; pre: number }[] = [];
  for (const v of videos) {
    if ((affinity[v.channelId]?.score ?? 0) <= -3) continue;
    if (isAvoided(v, profile)) continue;
    if (SPAM.test(v.title)) continue;
    const t = norm(v.title);
    if (t && titles.has(t)) continue;
    titles.add(t);
    out.push({ v, pre: heuristicScore(v, profile) + affinityBonus(v, affinity) });
  }
  return out.sort((a, b) => b.pre - a.pre).map((x) => x.v);
}

/** Channels this mood's reactions show you like, strongest first (likes and full watches count most). */
export function moodChannels(events: { channelId: string; action: FeedbackAction }[], min = 2): string[] {
  const score: Record<string, number> = {};
  for (const e of events) score[e.channelId] = (score[e.channelId] ?? 0) + AFFINITY_DELTA[e.action];
  return Object.entries(score)
    .filter(([id, s]) => id && s >= min)
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);
}

/** Top channels by learned affinity, used to search channels you keep liking. */
export function likedChannels(affinity: ChannelAffinity, min = 2): string[] {
  return Object.entries(affinity)
    .filter(([, a]) => a.score >= min)
    .sort((a, b) => b[1].score - a[1].score)
    .map(([id]) => id);
}

export type LengthMode = 'shorts' | 'mix' | 'long';
export type DurationBucket = 'short' | 'medium' | 'long';

/**
 * Which YouTube duration bucket each search uses. Each search costs the same 100 quota units
 * whatever the bucket, so longer videos cost nothing extra: we just aim the same searches differently.
 */
export function durationFor(mode: LengthMode, slot: number): DurationBucket {
  if (mode === 'shorts') return 'short';
  if (mode === 'long') return slot % 2 === 0 ? 'medium' : 'long';
  return slot % 2 === 0 ? 'short' : 'medium';
}

/** Does a video belong in a feed with this length mode? `maxShort` is the Shorts cutoff in seconds. */
export function fitsLength(durationSec: number, mode: LengthMode, maxShort: number): boolean {
  if (durationSec <= 0) return false;
  if (mode === 'shorts') return durationSec <= maxShort;
  if (mode === 'long') return durationSec > maxShort && durationSec <= 3 * 3600;
  return durationSec <= 3 * 3600;
}

/** Shorts play whole; anything longer plays as a preview clip. */
export function isShort(durationSec: number, maxShort: number): boolean {
  return durationSec > 0 && durationSec <= maxShort;
}
