/** Pure decision logic for how to get more results for a query, with as few 100-unit searches as possible. */

export interface CachedSearch {
  ids: string[];
  nextPageToken?: string;
  fetchedAt: number;
}

export type SearchPlan =
  | { kind: 'cache' } // enough unseen results already on the phone: free
  | { kind: 'next'; pageToken: string } // continue deeper instead of re-fetching page 1 (mostly seen)
  | { kind: 'fresh'; publishedAfter?: string } // new search; if we searched before, only ask for newer uploads
  | { kind: 'none' }; // searched today and exhausted: wait for tomorrow

const DAY = 24 * 3600_000;
/** Below this many unseen cached results, it's worth paying for more. */
export const MIN_UNSEEN = 8;

export function planSearch(cached: CachedSearch | null, unseen: number, now = Date.now()): SearchPlan {
  if (!cached) return { kind: 'fresh' };
  if (unseen >= MIN_UNSEEN) return { kind: 'cache' };
  if (cached.nextPageToken) return { kind: 'next', pageToken: cached.nextPageToken };
  if (now - cached.fetchedAt < DAY) return unseen > 0 ? { kind: 'cache' } : { kind: 'none' };
  // Every page is used up: only ask for videos uploaded since we last searched.
  return { kind: 'fresh', publishedAfter: new Date(cached.fetchedAt - 3600_000).toISOString() };
}
