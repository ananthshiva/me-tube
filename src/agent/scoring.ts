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
export function finalScore(v: Video, profile: Profile, affinity: ChannelAffinity, llmScore?: number): number {
  const base = llmScore ?? heuristicScore(v, profile);
  return base + affinityBonus(v, affinity);
}

/**
 * Picks the next searches to run, rotating through profile queries and favourite channels.
 * `cursor` is a persisted counter so each refill explores different queries.
 */
export function pickQueries(profile: Profile, cursor: number, n: number): string[] {
  const all = [...profile.queries, ...profile.favoriteChannels.map((c) => `${c} shorts`)].filter((q) => q.trim());
  if (!all.length) return [];
  const out: string[] = [];
  for (let i = 0; i < Math.min(n, all.length); i++) out.push(all[(cursor + i) % all.length]);
  return out;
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
