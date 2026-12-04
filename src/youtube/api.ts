import { loadJSON, pruneOlderThan, saveJSON } from '../storage';
import { parseDuration } from './duration';
import { CachedSearch, planSearch } from './plan';
import { addQuota, canSpend, markQuotaExhausted, SEARCH_COST } from './quota';
import { slimVideo, Video } from './types';

const BASE = 'https://www.googleapis.com/youtube/v3';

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
    if (reason === 'quotaExceeded') {
      // Our own counter can be behind (the same key used elsewhere); trust YouTube and stop searching.
      await markQuotaExhausted().catch(() => {});
      throw new QuotaExhaustedError();
    }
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
  /** Two-letter country code: only videos viewable there. */
  region?: string;
  duration?: DurationBucket;
}

function cacheKey(s: SearchQuery) {
  return `yt:search:${s.channelId ?? ''}|${(s.q ?? '').toLowerCase()}|${s.language ?? ''}|${s.region ?? ''}|${s.duration ?? 'short'}`;
}

/**
 * Returns unseen video ids for a query, spending a 100-unit search only when needed:
 * - unseen results already cached on the phone are used first (free, no expiry)
 * - when they run out, it continues to the next page rather than re-fetching page 1,
 *   which would mostly be videos you've already seen
 * - when every page is used up, a new search asks only for videos uploaded since last time
 */
export async function searchShorts(s: SearchQuery, key: string, seen: Set<string>): Promise<{ ids: string[]; searched: boolean }> {
  const ck = cacheKey(s);
  const cached = await loadJSON<CachedSearch | null>(ck, null);
  const unseen = cached ? cached.ids.filter((id) => !seen.has(id)) : [];
  const plan = planSearch(cached, unseen.length);
  if (plan.kind === 'cache') return { ids: unseen, searched: false };
  if (plan.kind === 'none') return { ids: [], searched: false };
  if (!(await canSpend(SEARCH_COST))) {
    if (unseen.length) return { ids: unseen, searched: false };
    throw new QuotaExhaustedError();
  }

  const params: Record<string, string> = {
    part: 'id',
    type: 'video',
    videoDuration: s.duration ?? 'short', // we filter further by real duration
    videoEmbeddable: 'true', // only videos that can play inside the app
    videoSyndicated: 'true', // only videos allowed to play outside youtube.com
    maxResults: '50',
    fields: 'nextPageToken,items/id/videoId', // smaller responses (quota is the same)
  };
  if (s.q) params.q = s.q;
  if (s.channelId) {
    params.channelId = s.channelId;
    params.order = 'date';
  }
  if (s.language) params.relevanceLanguage = s.language;
  if (s.region) params.regionCode = s.region;
  if (plan.kind === 'next') params.pageToken = plan.pageToken;
  if (plan.kind === 'fresh' && plan.publishedAfter) params.publishedAfter = plan.publishedAfter;

  await addQuota(SEARCH_COST);
  let data: any;
  try {
    data = await get('search', params, key);
  } catch (e) {
    // Old page tokens can expire; fall back to "anything new since last time".
    if (plan.kind !== 'next' || e instanceof QuotaExhaustedError) throw e;
    delete params.pageToken;
    params.publishedAfter = new Date((cached?.fetchedAt ?? Date.now()) - 3600_000).toISOString();
    await addQuota(SEARCH_COST);
    data = await get('search', params, key);
  }
  const ids: string[] = (data.items ?? []).map((it: any) => it.id?.videoId).filter(Boolean);
  // Keep only ids not yet seen so the cache stays small; remember where to continue.
  const keep = Array.from(new Set([...unseen, ...ids])).filter((id) => !seen.has(id));
  await saveJSON(ck, { ids: keep, nextPageToken: data.nextPageToken, fetchedAt: Date.now() } satisfies CachedSearch);
  return { ids: keep, searched: true };
}

/** Latest uploads of a channel from its public RSS feed (about 15 videos). Costs no quota. */
async function channelRss(channelId: string): Promise<string[]> {
  const res = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`);
  if (!res.ok) throw new Error(`RSS ${res.status}`);
  const xml = await res.text();
  return Array.from(xml.matchAll(/<yt:videoId>([\w-]{11})<\/yt:videoId>/g), (m) => m[1]);
}

const UPLOADS_TTL_MS = 6 * 3600_000;

/**
 * A channel's recent uploads, for channels you keep liking. Tries the free RSS feed first,
 * then the uploads playlist (1 quota unit for 50 videos) — both far cheaper than a 100-unit search.
 */
export async function channelUploads(channelId: string, key: string, seen: Set<string>): Promise<string[]> {
  const ck = `yt:uploads:${channelId}`;
  const cached = await loadJSON<{ ids: string[]; fetchedAt: number } | null>(ck, null);
  if (cached && Date.now() - cached.fetchedAt < UPLOADS_TTL_MS) return cached.ids.filter((id) => !seen.has(id));

  let ids: string[] = [];
  try {
    ids = await channelRss(channelId);
  } catch {
    // fall through to the API
  }
  if (!ids.length && channelId.startsWith('UC')) {
    await addQuota(1);
    const data = await get(
      'playlistItems',
      { part: 'contentDetails', playlistId: `UU${channelId.slice(2)}`, maxResults: '50', fields: 'items/contentDetails/videoId' },
      key,
    );
    ids = (data.items ?? []).map((it: any) => it.contentDetails?.videoId).filter(Boolean);
  }
  await saveJSON(ck, { ids, fetchedAt: Date.now() });
  return ids.filter((id) => !seen.has(id));
}

const VIDEO_CACHE_CAP = 2000;

/** Full details for up to 50 ids per call (1 quota unit each call). Cached forever on the phone. */
export async function getVideos(ids: string[], key: string): Promise<Video[]> {
  const out: Video[] = [];
  const missing: string[] = [];
  const cache = await loadJSON<Record<string, Video>>('yt:videos', {});
  for (const id of ids) (cache[id] ? out.push(slimVideo(cache[id])) : missing.push(id));

  for (let i = 0; i < missing.length; i += 50) {
    const batch = missing.slice(i, i + 50);
    await addQuota(1);
    const data = await get('videos', { part: 'snippet,contentDetails,statistics,status', id: batch.join(',') }, key);
    for (const it of data.items ?? []) {
      if (it.status?.embeddable === false) continue;
      const v: Video = slimVideo({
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
      });
      cache[v.id] = v;
      out.push(v);
    }
  }
  // Keep the detail cache small: under ~1 MB, well inside what Android storage reads back.
  const entries = Object.entries(cache).map(([id, v]) => [id, slimVideo(v)] as const);
  await saveJSON('yt:videos', Object.fromEntries(entries.slice(-VIDEO_CACHE_CAP)));
  return out;
}

/**
 * Drops caches that are past use, so storage doesn't fill up over months: Search-tab pages
 * after 24 h, channel uploads after 6 h, and feed searches not touched for 2 weeks (a later
 * search for the same words simply starts fresh; seen videos are still skipped).
 */
export async function pruneCaches(): Promise<void> {
  await pruneOlderThan('yt:manual:', MANUAL_TTL_MS);
  await pruneOlderThan('yt:uploads:', UPLOADS_TTL_MS);
  await pruneOlderThan('yt:search:', 14 * 24 * 3600_000);
}

/** Cheap call used by the Settings "Test" button (1 unit). */
export async function testYoutubeKey(key: string): Promise<void> {
  await get('videos', { part: 'id', id: 'dQw4w9WgXcQ' }, key);
  await addQuota(1);
}

export type SearchFilter = 'any' | 'short' | 'medium' | 'long';

export interface ManualSearchResult {
  videos: Video[];
  nextPageToken?: string;
  /** True when served from the phone's cache (no quota used). */
  cached: boolean;
}

const MANUAL_TTL_MS = 24 * 3600_000;

/**
 * Search tab: one 100-unit search (plus 1 unit for durations) per page of 25 results.
 * The same search and page within 24 hours comes from the phone's cache for free.
 */
export async function searchManual(
  q: string,
  filter: SearchFilter,
  key: string,
  opts: { pageToken?: string; language?: string; region?: string } = {},
): Promise<ManualSearchResult> {
  const ck = `yt:manual:${q.trim().toLowerCase()}|${filter}|${opts.pageToken ?? ''}`;
  const cached = await loadJSON<{ ids: string[]; nextPageToken?: string; fetchedAt: number } | null>(ck, null);
  let ids: string[];
  let nextPageToken: string | undefined;
  const fromCache = !!cached && Date.now() - cached.fetchedAt < MANUAL_TTL_MS;
  if (fromCache) {
    ids = cached!.ids;
    nextPageToken = cached!.nextPageToken;
  } else {
    if (!(await canSpend(SEARCH_COST))) throw new QuotaExhaustedError();
    const params: Record<string, string> = {
      part: 'id',
      type: 'video',
      q: q.trim(),
      videoEmbeddable: 'true',
      maxResults: '25',
      fields: 'nextPageToken,items/id/videoId',
    };
    if (filter !== 'any') params.videoDuration = filter;
    if (opts.pageToken) params.pageToken = opts.pageToken;
    if (opts.language) params.relevanceLanguage = opts.language;
    if (opts.region) params.regionCode = opts.region;
    await addQuota(SEARCH_COST);
    const data = await get('search', params, key);
    ids = (data.items ?? []).map((it: any) => it.id?.videoId).filter(Boolean);
    nextPageToken = data.nextPageToken;
    await saveJSON(ck, { ids, nextPageToken, fetchedAt: Date.now() });
  }
  const byId = new Map((await getVideos(ids, key)).map((v) => [v.id, v]));
  return { videos: ids.map((id) => byId.get(id)).filter((v): v is Video => !!v), nextPageToken, cached: fromCache };
}

/** Details for one pasted link (1 unit, or free if cached). */
export async function getVideo(id: string, key: string): Promise<Video | null> {
  return (await getVideos([id], key))[0] ?? null;
}
