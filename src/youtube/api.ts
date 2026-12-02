import { loadJSON, saveJSON } from '../storage';
import { parseDuration } from './duration';
import { addQuota, canSpend, SEARCH_COST } from './quota';
import { Video } from './types';

const BASE = 'https://www.googleapis.com/youtube/v3';
const SEARCH_TTL_MS = 24 * 3600_000;

export class QuotaExhaustedError extends Error {
  constructor() {
    super("Today's YouTube search quota is used up. It resets at midnight Pacific time.");
  }
}

async function get(path: string, params: Record<string, string>, key: string) {
  const qs = new URLSearchParams({ ...params, key }).toString();
  const res = await fetch(`${BASE}/${path}?${qs}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = data?.error?.errors?.[0]?.reason;
    if (reason === 'quotaExceeded') throw new QuotaExhaustedError();
    throw new Error(`YouTube ${res.status}: ${data?.error?.message ?? res.statusText}`);
  }
  return data;
}

/** YouTube's own buckets: short < 4 min, medium 4–20 min, long > 20 min. */
export type { DurationBucket } from '../agent/scoring';
import type { DurationBucket } from '../agent/scoring';

export interface SearchQuery {
  q?: string;
  channelId?: string;
  language?: string;
  duration?: DurationBucket;
}

interface CachedSearch {
  ids: string[];
  nextPageToken?: string;
  fetchedAt: number;
}

function cacheKey(s: SearchQuery) {
  return `yt:search:${s.channelId ?? ''}|${(s.q ?? '').toLowerCase()}|${s.language ?? ''}|${s.duration ?? 'short'}`;
}

/**
 * Returns video ids for a query, using a 24h on-phone cache so we spend as few
 * 100-unit searches as possible. If every cached id has already been seen, it
 * fetches the next page instead of repeating the first one.
 */
export async function searchShorts(s: SearchQuery, key: string, seen: Set<string>): Promise<string[]> {
  const ck = cacheKey(s);
  const cached = await loadJSON<CachedSearch | null>(ck, null);
  const fresh = cached && Date.now() - cached.fetchedAt < SEARCH_TTL_MS;
  const unseen = cached ? cached.ids.filter((id) => !seen.has(id)) : [];
  if (fresh && unseen.length) return unseen;

  const pageToken = fresh && cached?.nextPageToken ? cached.nextPageToken : undefined;
  if (fresh && !pageToken) return [];
  if (!(await canSpend(SEARCH_COST))) throw new QuotaExhaustedError();

  const params: Record<string, string> = {
    part: 'id',
    type: 'video',
    videoDuration: s.duration ?? 'short', // we filter further by real duration
    videoEmbeddable: 'true',
    maxResults: '50',
  };
  if (s.q) params.q = s.q;
  if (s.channelId) {
    params.channelId = s.channelId;
    params.order = 'date';
  }
  if (s.language) params.relevanceLanguage = s.language;
  if (pageToken) params.pageToken = pageToken;

  await addQuota(SEARCH_COST);
  const data = await get('search', params, key);
  const ids: string[] = (data.items ?? []).map((it: any) => it.id?.videoId).filter(Boolean);
  await saveJSON(ck, {
    ids: [...(pageToken && cached ? cached.ids : []), ...ids],
    nextPageToken: data.nextPageToken,
    fetchedAt: pageToken && cached ? cached.fetchedAt : Date.now(),
  } satisfies CachedSearch);
  return ids.filter((id) => !seen.has(id));
}

/** Full details for up to 50 ids per call (1 quota unit each call). Cached forever on the phone. */
export async function getVideos(ids: string[], key: string): Promise<Video[]> {
  const out: Video[] = [];
  const missing: string[] = [];
  const cache = await loadJSON<Record<string, Video>>('yt:videos', {});
  for (const id of ids) (cache[id] ? out.push(cache[id]) : missing.push(id));

  for (let i = 0; i < missing.length; i += 50) {
    const batch = missing.slice(i, i + 50);
    await addQuota(1);
    const data = await get('videos', { part: 'snippet,contentDetails,statistics,status', id: batch.join(',') }, key);
    for (const it of data.items ?? []) {
      if (it.status?.embeddable === false) continue;
      const v: Video = {
        id: it.id,
        title: it.snippet?.title ?? '',
        description: it.snippet?.description ?? '',
        channelId: it.snippet?.channelId ?? '',
        channelTitle: it.snippet?.channelTitle ?? '',
        thumbnail:
          it.snippet?.thumbnails?.high?.url ?? it.snippet?.thumbnails?.medium?.url ?? `https://i.ytimg.com/vi/${it.id}/hqdefault.jpg`,
        durationSec: parseDuration(it.contentDetails?.duration),
        views: Number(it.statistics?.viewCount ?? 0),
        publishedAt: it.snippet?.publishedAt ?? '',
      };
      cache[v.id] = v;
      out.push(v);
    }
  }
  // Keep the detail cache from growing without bound.
  const entries = Object.entries(cache);
  await saveJSON('yt:videos', Object.fromEntries(entries.slice(-3000)));
  return out;
}

/** Cheap call used by the Settings "Test" button (1 unit). */
export async function testYoutubeKey(key: string): Promise<void> {
  await get('videos', { part: 'id', id: 'dQw4w9WgXcQ' }, key);
  await addQuota(1);
}
