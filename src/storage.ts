import AsyncStorageImpl from '@react-native-async-storage/async-storage';
import { serialized } from './serial';

/** The few AsyncStorage methods the app uses. Tests swap in an in-memory version. */
export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  getAllKeys(): Promise<readonly string[]>;
  multiGet(keys: readonly string[]): Promise<readonly (readonly [string, string | null])[]>;
  multiRemove(keys: readonly string[]): Promise<void>;
}

let AsyncStorage: KeyValueStore = AsyncStorageImpl as unknown as KeyValueStore;

/** For tests. */
export function setStorageBackend(store: KeyValueStore) {
  AsyncStorage = store;
}

/** Small JSON wrapper around AsyncStorage. Everything the app remembers lives on the phone. */
export async function loadJSON<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Like loadJSON, but for data that will be written back. loadJSON turns a failed read into the
 * fallback, and saving that would replace the real data (e.g. an empty Library over the saved one).
 * Here a failed read throws instead, so nothing is overwritten. A value that can't be parsed is
 * copied aside to `<key>:corrupt` before the fallback is used, so it can still be recovered.
 */
export async function loadJSONForUpdate<T>(key: string, fallback: T): Promise<T> {
  const raw = await AsyncStorage.getItem(key); // throws on a failed read: don't overwrite
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    await AsyncStorage.setItem(`${key}:corrupt`, raw).catch(() => {});
    return fallback;
  }
}

export async function saveJSON(key: string, value: unknown): Promise<void> {
  await AsyncStorage.setItem(key, JSON.stringify(value));
}

export async function removeKeys(prefix: string): Promise<void> {
  const keys = await AsyncStorage.getAllKeys();
  const matching = keys.filter((k) => k.startsWith(prefix));
  if (matching.length) await AsyncStorage.multiRemove(matching);
}

export async function removeWhere(match: (key: string) => boolean): Promise<void> {
  const keys = (await AsyncStorage.getAllKeys()).filter(match);
  if (keys.length) await AsyncStorage.multiRemove(keys);
}

/**
 * Read-modify-write of one key, one at a time per key. Without this, two updates that overlap
 * (e.g. the feed marking videos seen while the player marks one too) each read the old value
 * and the second write silently drops the first one's change.
 */
export function updateJSON<T>(key: string, fallback: T, fn: (current: T) => T): Promise<T> {
  return serialized(key, async () => {
    const next = fn(await loadJSONForUpdate<T>(key, fallback));
    await saveJSON(key, next);
    return next;
  });
}

/**
 * Deletes cache entries whose `fetchedAt` is older than maxAgeMs. Android keeps app storage
 * in a database with a size limit (about 6 MB by default), so caches that only ever grow
 * would eventually make every save fail.
 */
export async function pruneOlderThan(prefix: string, maxAgeMs: number, now = Date.now()): Promise<number> {
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(prefix));
  if (!keys.length) return 0;
  const stale: string[] = [];
  for (const [k, raw] of await AsyncStorage.multiGet(keys)) {
    try {
      const at = raw ? (JSON.parse(raw) as { fetchedAt?: number }).fetchedAt : undefined;
      if (typeof at !== 'number' || now - at > maxAgeMs) stale.push(k);
    } catch {
      stale.push(k);
    }
  }
  if (stale.length) await AsyncStorage.multiRemove(stale);
  return stale.length;
}
