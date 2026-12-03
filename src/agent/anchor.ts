import { AFFINITY_DELTA } from './scoring';
import { FeedbackEvent, Profile } from './types';

/**
 * Guards that keep a mood's profile tied to what the user asked for.
 *
 * Root cause these exist for: a mood's searches were only checked against its description
 * when the mood was created. After that, refining from reactions could rewrite every query and
 * add any channel, so reactions recorded in the wrong mood (or older app versions sharing
 * liked channels across moods) could turn e.g. a History mood into an AI/Tech feed while
 * its summary still read "history". Nothing ever re-checked it.
 */

const norm = (s: string) => s.trim().toLowerCase();

/** True when the stored profile wasn't built from the mood's current description. */
export function needsRebuild(profile: Profile, description: string): boolean {
  if (!description.trim()) return false; // a mood driven only by chat (like the default one)
  return profile.builtFor === undefined || norm(profile.builtFor) !== norm(description);
}

/** Refined learned queries may at most match the core ones in number, so the core is always at least half the rotation. */
export function anchorRefined(prev: Profile, next: Profile, events: Pick<FeedbackEvent, 'channelTitle' | 'action'>[]): Profile {
  const core = prev.core?.length ? prev.core : prev.queries;
  const coreSet = new Set(core.map(norm));
  const learned = next.queries.filter((q) => !coreSet.has(norm(q))).slice(0, Math.max(2, core.length));
  // Channels: only ones already in the profile, or ones you reacted well to inside this mood.
  const earned: Record<string, number> = {};
  for (const e of events) earned[norm(e.channelTitle)] = (earned[norm(e.channelTitle)] ?? 0) + AFFINITY_DELTA[e.action];
  const known = new Set(prev.favoriteChannels.map(norm));
  const channels = next.favoriteChannels.filter((c) => known.has(norm(c)) || (earned[norm(c)] ?? 0) >= 2);
  return { ...next, queries: [...core, ...learned].slice(0, 12), core, favoriteChannels: channels, builtFor: prev.builtFor };
}
