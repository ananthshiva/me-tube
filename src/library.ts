import { useEffect, useState } from 'react';
import { loadJSON, saveJSON } from './storage';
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

async function ensureLoaded() {
  if (loaded) return;
  const saved = await loadJSON<Partial<Library>>(KEY, {});
  // Merge rather than replace: anything added before loading finished is kept.
  const merged = { ...state };
  for (const k of Object.keys(CAPS) as (keyof Library)[]) {
    const extra = state[k].filter((v) => !(saved[k] ?? []).some((x) => x.id === v.id));
    merged[k] = [...extra, ...(saved[k] ?? [])].map(slimVideo);
  }
  state = merged;
  loaded = true;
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
    ensureLoaded().then(() => setLib(state));
    return () => {
      listeners.delete(setLib);
    };
  }, []);
  return lib;
}
