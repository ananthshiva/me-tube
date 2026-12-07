import { extractJson, LLMProvider, LLMRequest } from '../llm';
import { Video } from '../youtube/types';
import type { Mood } from './moods';
import { ChannelAffinity, ChatMessage, FeedbackEvent, Profile } from './types';

/** What a ranking or setup is for: a mood's feed, or a playlist being built from a description. */
export type RankContext = Pick<Mood, 'name' | 'description'> & { playlist?: boolean };

const moodLine = (m?: RankContext) =>
  m?.playlist
    ? `You are building a playlist called "${m.name}" that the viewer described as: ${m.description}. Score how well each video fits that description; videos that don't fit score low.`
    : m ? `This feed is the viewer's "${m.name}" mood${m.description ? `: ${m.description}` : ''}. Every search and score must fit this mood.` : '';

const PROFILE_RULES = `The profile JSON has:
- "summary": 1-3 sentences describing what the user enjoys, in second person.
- "queries": 4-12 YouTube search queries that would surface videos they'd like. Each search is expensive, so make every query specific enough that most results fit: concrete topics, formats or creators (e.g. "one pan pasta recipe", not "food"). Append exclusions with a leading minus for things that commonly pollute that search, e.g. "street food india -mukbang -reaction". Use quotes for exact phrases when helpful. Vary them; don't add the word "shorts".
- "favoriteChannels": channel names the user explicitly mentioned liking.
- "avoid": lowercase words or short phrases for topics they don't want to see.`;

/**
 * The AI answered, but not with usable JSON (cut off, or chatter instead of JSON). That's a
 * one-off, not an outage, so the feed doesn't pause the AI for it.
 */
export class BadReplyError extends Error {
  constructor(readonly reply: string) {
    super('The AI sent back a reply the app could not read');
    this.name = 'BadReplyError';
  }
}

/**
 * Asks for JSON and parses it. A reply that can't be parsed is asked for once more; if that
 * one fails too, `salvage` (when given) gets a chance to pull what it can out of the raw text.
 */
export async function completeJson<T>(llm: LLMProvider, req: LLMRequest, salvage?: (text: string) => T | null): Promise<T> {
  let text = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    text = await llm.complete(req);
    try {
      return extractJson<T>(text);
    } catch {
      // ask again
    }
  }
  const rescued = salvage?.(text);
  if (rescued) return rescued;
  throw new BadReplyError(text);
}

/** Pulls {"id": "...", "s": 7} pairs out of a ranking reply that was cut off mid-way. */
export function salvageScores(text: string): { scores: { id: string; s: number }[] } | null {
  const pairs = text.matchAll(/"id"\s*:\s*"([\w-]{11})"\s*,\s*"s"\s*:\s*(\d+(?:\.\d+)?)/g);
  const scores = Array.from(pairs, (m) => ({ id: m[1], s: Number(m[2]) }));
  return scores.length ? { scores } : null;
}

function cleanProfile(raw: any, prev: Profile): Profile {
  const strs = (x: unknown, max: number) =>
    Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string' && !!s.trim()).map((s) => s.trim()).slice(0, max) : null;
  return {
    summary: typeof raw?.summary === 'string' ? raw.summary : prev.summary,
    queries: strs(raw?.queries, 12) ?? prev.queries,
    favoriteChannels: strs(raw?.favoriteChannels, 20) ?? prev.favoriteChannels,
    avoid: strs(raw?.avoid, 30) ?? prev.avoid,
    updatedAt: Date.now(),
  };
}

/** Chat turn: the user says what they want, the agent replies and rewrites the profile. */
export async function chatWithAgent(
  llm: LLMProvider,
  profile: Profile,
  history: ChatMessage[],
  userText: string,
  mood?: Mood,
): Promise<{ reply: string; profile: Profile }> {
  const system = `You are the curator of a personal YouTube feed. ${moodLine(mood)} The user tells you in plain language what they want to watch. Keep the profile up to date and reply briefly and warmly (1-3 sentences) saying what you changed. If the user asks a question about their feed, answer it from the profile.

${PROFILE_RULES}

Return JSON: {"reply": string, "profile": {summary, queries, favoriteChannels, avoid}}. Always return the full profile, not just changes.`;

  const recent = history
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'User' : 'You'}: ${m.text}`)
    .join('\n');
  const prompt = `Current profile:\n${JSON.stringify({ ...profile, updatedAt: undefined })}\n\nRecent conversation:\n${recent || '(none)'}\n\nUser: ${userText}`;

  const out = await completeJson<any>(llm, { system, prompt, json: true });
  const next = cleanProfile(out?.profile, profile);
  // What the user says in chat is part of the mood's core: refining from reactions won't drop it.
  return { reply: String(out?.reply ?? 'Updated your preferences.'), profile: { ...next, core: next.queries, builtFor: profile.builtFor } };
}

/**
 * Scores a batch of candidate videos in ONE call (free-tier friendly).
 * Returns id -> 0..10. Videos the model omits are treated as unscored.
 */
export async function rankBatch(
  llm: LLMProvider,
  profile: Profile,
  affinity: ChannelAffinity,
  videos: Video[],
  mood?: RankContext,
): Promise<Record<string, number>> {
  const liked = Object.values(affinity)
    .filter((a) => a.score >= 2)
    .map((a) => a.title)
    .slice(0, 15);
  const disliked = Object.values(affinity)
    .filter((a) => a.score <= -2)
    .map((a) => a.title)
    .slice(0, 15);

  const system = `You rank YouTube videos for one viewer${mood?.playlist ? " (for a playlist)" : "'s feed"}. ${moodLine(mood)} Score each candidate 0-10 for how likely this viewer enjoys it, judging by title, description, and channel. 10 = exactly their taste, 5 = neutral, 0 = something they want to avoid. Penalise clickbait, reuploads, and spam. Return JSON: {"scores": [{"id": string, "s": number}]} covering every candidate.`;

  const candidates = videos.map((v) => ({
    id: v.id,
    t: v.title.slice(0, 120),
    c: v.channelTitle,
    d: v.description.replace(/\s+/g, ' ').slice(0, 140),
    min: Math.round(v.durationSec / 6) / 10,
  }));
  const prompt = `Viewer taste: ${profile.summary || '(not set)'}
Avoid: ${profile.avoid.join(', ') || '(nothing)'}
Channels they keep liking: ${liked.join(', ') || '(none yet)'}
Channels they skip/dislike: ${disliked.join(', ') || '(none yet)'}

Candidates:
${JSON.stringify(candidates)}`;

  const out = await completeJson<{ scores?: { id: string; s: unknown }[] }>(
    llm,
    { system, prompt, json: true, maxTokens: 4096 },
    salvageScores,
  );
  const ids = new Set(videos.map((v) => v.id));
  const scores: Record<string, number> = {};
  for (const r of Array.isArray(out?.scores) ? out.scores : []) {
    // Models sometimes send "7" instead of 7; ids it made up are ignored.
    const s = typeof r?.s === 'number' ? r.s : typeof r?.s === 'string' ? Number(r.s) : NaN;
    if (Number.isFinite(s) && ids.has(r?.id)) scores[r.id] = Math.max(0, Math.min(10, s));
  }
  return scores;
}

/** Periodically folds recent likes/skips back into the profile. Returns a short note for the chat. */
export async function refineFromFeedback(
  llm: LLMProvider,
  profile: Profile,
  events: FeedbackEvent[],
  mood?: Mood,
  yields: Record<string, { searches: number; returned: number; kept: number }> = {},
): Promise<{ note: string; profile: Profile }> {
  const system = `You maintain a viewer's YouTube taste profile. ${moodLine(mood)} Given their recent reactions and how well each search query has performed, adjust the profile: add queries for things they like, replace queries with a low kept rate (they waste searches), narrow queries that produce skips (more specific words or -exclusions), and add to "avoid" only for clear repeated dislikes. Keep what the user explicitly asked for unless the reactions clearly contradict it.

${PROFILE_RULES}

Return JSON: {"note": string (one sentence telling the viewer what you adjusted), "profile": {summary, queries, favoriteChannels, avoid}}.`;

  const yieldLines = Object.entries(yields).map(
    ([q, y]) => `"${q}": ${y.searches} searches, ${y.kept}/${y.returned} kept${y.returned >= 10 && y.kept / y.returned < 0.15 ? ' (WEAK)' : ''}`,
  );
  const lines = events.slice(-30).map((e) => {
    const pct = e.durationSec ? Math.round((100 * e.watchedSec) / e.durationSec) : 0;
    if (e.action === 'full') return `WATCHED FULL VIDEO "${e.title.slice(0, 90)}" by ${e.channelTitle}`;
    return `${e.action.toUpperCase()} (${pct}% watched) "${e.title.slice(0, 90)}" by ${e.channelTitle}`;
  });
  const prompt = `Current profile:\n${JSON.stringify({ ...profile, updatedAt: undefined })}\n\nQuery performance:\n${yieldLines.join('\n') || '(no data yet)'}\n\nReactions since your last update (oldest first):\n${lines.join('\n')}`;

  const out = await completeJson<any>(llm, { system, prompt, json: true });
  return { note: String(out?.note ?? 'Tuned your feed from recent likes and skips.'), profile: cleanProfile(out?.profile, profile) };
}
