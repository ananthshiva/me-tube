import { extractJson, LLMProvider } from '../llm';
import { Video } from '../youtube/types';
import { ChannelAffinity, ChatMessage, FeedbackEvent, Profile } from './types';

const PROFILE_RULES = `The profile JSON has:
- "summary": 1-3 sentences describing what the user enjoys, in second person.
- "queries": 4-12 short YouTube search queries (2-5 words each) that would surface Shorts they'd like. Be specific and varied; mix broad and niche. Don't add the word "shorts".
- "favoriteChannels": channel names the user explicitly mentioned liking.
- "avoid": lowercase words or short phrases for topics they don't want to see.`;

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
): Promise<{ reply: string; profile: Profile }> {
  const system = `You are the curator of a personal YouTube Shorts feed. The user tells you in plain language what they want to watch. Keep the profile up to date and reply briefly and warmly (1-3 sentences) saying what you changed. If the user asks a question about their feed, answer it from the profile.

${PROFILE_RULES}

Return JSON: {"reply": string, "profile": {summary, queries, favoriteChannels, avoid}}. Always return the full profile, not just changes.`;

  const recent = history
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'User' : 'You'}: ${m.text}`)
    .join('\n');
  const prompt = `Current profile:\n${JSON.stringify({ ...profile, updatedAt: undefined })}\n\nRecent conversation:\n${recent || '(none)'}\n\nUser: ${userText}`;

  const out = extractJson<any>(await llm.complete({ system, prompt, json: true }));
  return { reply: String(out?.reply ?? 'Updated your preferences.'), profile: cleanProfile(out?.profile, profile) };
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
): Promise<Record<string, number>> {
  const liked = Object.values(affinity)
    .filter((a) => a.score >= 2)
    .map((a) => a.title)
    .slice(0, 15);
  const disliked = Object.values(affinity)
    .filter((a) => a.score <= -2)
    .map((a) => a.title)
    .slice(0, 15);

  const system = `You rank YouTube Shorts for one viewer. Score each candidate 0-10 for how likely this viewer enjoys it, judging by title, description, and channel. 10 = exactly their taste, 5 = neutral, 0 = something they want to avoid. Penalise clickbait, reuploads, and spam. Return JSON: {"scores": [{"id": string, "s": number}]} covering every candidate.`;

  const candidates = videos.map((v) => ({
    id: v.id,
    t: v.title.slice(0, 120),
    c: v.channelTitle,
    d: v.description.replace(/\s+/g, ' ').slice(0, 140),
    sec: v.durationSec,
  }));
  const prompt = `Viewer taste: ${profile.summary || '(not set)'}
Avoid: ${profile.avoid.join(', ') || '(nothing)'}
Channels they keep liking: ${liked.join(', ') || '(none yet)'}
Channels they skip/dislike: ${disliked.join(', ') || '(none yet)'}

Candidates:
${JSON.stringify(candidates)}`;

  const out = extractJson<{ scores?: { id: string; s: number }[] }>(
    await llm.complete({ system, prompt, json: true, maxTokens: 4096 }),
  );
  const scores: Record<string, number> = {};
  for (const r of out.scores ?? []) if (typeof r?.s === 'number') scores[r.id] = Math.max(0, Math.min(10, r.s));
  return scores;
}

/** Periodically folds recent likes/skips back into the profile. Returns a short note for the chat. */
export async function refineFromFeedback(
  llm: LLMProvider,
  profile: Profile,
  events: FeedbackEvent[],
): Promise<{ note: string; profile: Profile }> {
  const system = `You maintain a viewer's YouTube Shorts taste profile. Given their recent reactions, adjust the profile: add queries for things they like, drop or narrow queries that produce skips, and add to "avoid" only for clear repeated dislikes. Keep what the user explicitly asked for unless the reactions clearly contradict it.

${PROFILE_RULES}

Return JSON: {"note": string (one sentence telling the viewer what you adjusted), "profile": {summary, queries, favoriteChannels, avoid}}.`;

  const lines = events.slice(-40).map((e) => {
    const pct = e.durationSec ? Math.round((100 * e.watchedSec) / e.durationSec) : 0;
    return `${e.action.toUpperCase()} (${pct}% watched) "${e.title.slice(0, 90)}" by ${e.channelTitle}`;
  });
  const prompt = `Current profile:\n${JSON.stringify({ ...profile, updatedAt: undefined })}\n\nRecent reactions (oldest first):\n${lines.join('\n')}`;

  const out = extractJson<any>(await llm.complete({ system, prompt, json: true }));
  return { note: String(out?.note ?? 'Tuned your feed from recent likes and skips.'), profile: cleanProfile(out?.profile, profile) };
}
