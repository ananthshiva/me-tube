import { loadJSON, updateJSON } from '../storage';

/** YouTube Data API v3 default quota is 10,000 units/day; a search costs 100, a videos.list call costs 1. */
export const DAILY_QUOTA = 10_000;
export const SEARCH_COST = 100;
const RESERVE = 300;
const KEY = 'yt:quota';

/** Quota resets at midnight Pacific time. UTC-8 is close enough (off by an hour in summer). */
export function quotaDay(now = Date.now()): string {
  return new Date(now - 8 * 3600_000).toISOString().slice(0, 10);
}

interface QuotaState {
  day: string;
  used: number;
}

export async function quotaUsed(): Promise<number> {
  const q = await loadJSON<QuotaState>(KEY, { day: quotaDay(), used: 0 });
  return q.day === quotaDay() ? q.used : 0;
}

export async function addQuota(units: number): Promise<void> {
  const day = quotaDay();
  await updateJSON<QuotaState>(KEY, { day, used: 0 }, (q) => ({ day, used: (q.day === day ? q.used : 0) + units }));
}

/** YouTube said the quota is used up (e.g. the key is also used elsewhere): stop searching until reset. */
export async function markQuotaExhausted(): Promise<void> {
  const day = quotaDay();
  await updateJSON<QuotaState>(KEY, { day, used: 0 }, () => ({ day, used: DAILY_QUOTA }));
}

export async function canSpend(units: number): Promise<boolean> {
  return (await quotaUsed()) + units <= DAILY_QUOTA - RESERVE;
}
