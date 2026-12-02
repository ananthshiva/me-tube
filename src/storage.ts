import AsyncStorage from '@react-native-async-storage/async-storage';

/** Small JSON wrapper around AsyncStorage. Everything the app remembers lives on the phone. */
export async function loadJSON<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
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
