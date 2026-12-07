import { useEffect, useState } from 'react';
import { loadJSONForUpdate, saveJSON } from './storage';
import { slimVideo, Video } from './youtube/types';

/**
 * Your personal lists, stored on the phone:
 * - queue: what plays next in the player (in order)
 * - later: watch later
 * - liked: videos you liked in the feed
 * - history: recently played in the player
 */
export interface Library {
  queue: Video[];
  later: Video[];
  liked: Video[];
  history: Video[];
}

const KEY = 'library:v1';
const CAPS: Record<keyof Library, number> = { queue: 200, later: 500, liked: 500, history: 100 };

let state: Library = { queue: [], later: [], liked: [], history: [] };
let loaded = false;
const listeners = new Set<(l: Library) => void>();

/** Keeps only entries that look like videos, so one bad entry can't break the whole list. */
export function validList(x: unknown): Video[] {
  return Array.isArray(x) ? x.filter((v): v is Video => !!v && typeof v === 'object' && typeof (v as Video).id === 'string') : [];
}

let loading: Promise<void> | null = null;

/**
 * Loads the saved library once. If reading storage fails, it throws and stays unloaded (the
 * next action tries again) instead of carrying on with empty lists: the next save would
 * otherwise replace the saved Library with nothing.
 */
function ensureLoaded(): Promise<void> {
  if (loaded) return Promise.resolve();
  loading ??= (async () => {
    let saved: Partial<Record<keyof Library, unknown>>;
    try {
      saved = await loadJSONForUpdate<Partial<Record<keyof Library, unknown>>>(KEY, {});
    } catch {
      // Storage can be briefly busy right after launch: one quick retry.
      await new Promise((r) => setTimeout(r, 300));
      saved = await loadJSONForUpdate<Partial<Record<keyof Library, unknown>>>(KEY, {});
    }
    if (!saved || typeof saved !== 'object') saved = {};
    // Merge rather than replace: anything added before loading finished is kept.
    const merged = { ...state };
    for (const k of Object.keys(CAPS) as (keyof Library)[]) {
      const stored = validList(saved[k]);
      const extra = state[k].filter((v) => !stored.some((x) => x.id === v.id));
      merged[k] = [...extra, ...stored].map(slimVideo);
    }
    state = merged;
    loaded = true;
  })().finally(() => {
    loading = null;
  });
  return loading;
}

/** For tests: forget the loaded state so the next call reads storage again. */
export function resetLibraryForTests() {
  state = { queue: [], later: [], liked: [], history: [] };
  loaded = false;
  loading = null;
}

function commit(next: Library) {
  state = { queue: next.queue.map(slimVideo), later: next.later.map(slimVideo), liked: next.liked.map(slimVideo), history: next.history.map(slimVideo) };
  listeners.forEach((fn) => fn(state));
  saveJSON(KEY, state).catch(() => {});
}

const without = (list: Video[], id: string) => list.filter((v) => v.id !== id);

/** Pure list operations (tested separately). */
export const ops = {
  /** Add to the end; no duplicates. */
  append: (list: Video[], v: Video, cap: number) => (list.some((x) => x.id === v.id) ? list : [...list, v].slice(-cap)),
  /** Put first (moving it if it was already there). */
  prepend: (list: Video[], v: Video, cap: number) => [v, ...without(list, v.id)].slice(0, cap),
  remove: without,
  /** Put a whole list first, in its order (moving any that were already queued). */
  prependMany: (list: Video[], vs: Video[], cap: number) => {
    const ids = new Set(vs.map((v) => v.id));
    const first = vs.filter((v, i) => vs.findIndex((x) => x.id === v.id) === i);
    return [...first, ...list.filter((v) => !ids.has(v.id))].slice(0, cap);
  },
  /** Move an item up (-1) or down (+1). */
  move: (list: Video[], id: string, dir: -1 | 1) => {
    const i = list.findIndex((v) => v.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return list;
    const out = list.slice();
    [out[i], out[j]] = [out[j], out[i]];
    return out;
  },
};

export const library = {
  async get(): Promise<Library> {
    await ensureLoaded();
    return state;
  },
  async addToQueue(v: Video) {
    await ensureLoaded();
    commit({ ...state, queue: ops.append(state.queue, v, CAPS.queue) });
  },
  async playNext(v: Video) {
    await ensureLoaded();
    commit({ ...state, queue: ops.prepend(state.queue, v, CAPS.queue) });
  },
  /** Puts a playlist at the front of the queue, so it plays now and in order. */
  async queueFirst(vs: Video[]) {
    await ensureLoaded();
    commit({ ...state, queue: ops.prependMany(state.queue, vs, CAPS.queue) });
  },
  /** Takes the first video off the queue (to play it). */
  async shiftQueue(): Promise<Video | undefined> {
    await ensureLoaded();
    const [first, ...rest] = state.queue;
    if (first) commit({ ...state, queue: rest });
    return first;
  },
  async toggle(list: 'later' | 'liked', v: Video) {
    await ensureLoaded();
    const has = state[list].some((x) => x.id === v.id);
    commit({ ...state, [list]: has ? without(state[list], v.id) : ops.prepend(state[list], v, CAPS[list]) });
  },
  async add(list: 'later' | 'liked' | 'history', v: Video) {
    await ensureLoaded();
    commit({ ...state, [list]: ops.prepend(state[list], v, CAPS[list]) });
  },
  async remove(list: keyof Library, id: string) {
    await ensureLoaded();
    commit({ ...state, [list]: without(state[list], id) });
  },
  async move(id: string, dir: -1 | 1) {
    await ensureLoaded();
    commit({ ...state, queue: ops.move(state.queue, id, dir) });
  },
  async clear(list: keyof Library) {
    await ensureLoaded();
    commit({ ...state, [list]: [] });
  },
};

/** React hook: the current library, re-rendering on every change. */
export function useLibrary(): Library {
  const [lib, setLib] = useState(state);
  useEffect(() => {
    listeners.add(setLib);
    ensureLoaded()
      .then(() => setLib(state))
      .catch(() => {}); // tried again on the next library action
    return () => {
      listeners.delete(setLib);
    };
  }, []);
  return lib;
}
