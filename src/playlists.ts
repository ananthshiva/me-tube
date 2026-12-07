import { useEffect, useState } from 'react';
import { loadJSONForUpdate, saveJSON } from './storage';
import { validList } from './library';
import { slimVideo, Video } from './youtube/types';

/**
 * Playlists you make, stored on the phone. Each one is an ordered list of videos with a name.
 * A playlist built by the agent from a description also remembers that description (`prompt`).
 */
export interface Playlist {
  id: string;
  name: string;
  videos: Video[];
  createdAt: number;
  updatedAt: number;
  /** The words the agent built this playlist from, if it was made with a prompt. */
  prompt?: string;
}

const KEY = 'playlists:v1';
export const MAX_PLAYLISTS = 100;
export const MAX_PLAYLIST_VIDEOS = 300;
export const MAX_NAME = 60;

let state: Playlist[] = [];
let loaded = false;
let loading: Promise<void> | null = null;
const listeners = new Set<(p: Playlist[]) => void>();

export function newPlaylistId(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export const cleanName = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);

/** Keeps only entries that look like playlists, so one bad entry can't break the rest. */
export function validPlaylists(x: unknown): Playlist[] {
  if (!Array.isArray(x)) return [];
  const out: Playlist[] = [];
  for (const p of x) {
    if (!p || typeof p !== 'object' || typeof p.id !== 'string' || typeof p.name !== 'string') continue;
    if (out.some((o) => o.id === p.id)) continue;
    out.push({
      id: p.id,
      name: cleanName(p.name) || 'Playlist',
      videos: validList(p.videos).slice(0, MAX_PLAYLIST_VIDEOS).map(slimVideo),
      createdAt: typeof p.createdAt === 'number' ? p.createdAt : 0,
      updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : 0,
      ...(typeof p.prompt === 'string' && p.prompt ? { prompt: p.prompt } : {}),
    });
  }
  return out.slice(0, MAX_PLAYLISTS);
}

/** Pure playlist operations (tested separately). Each returns a new list; unknown ids change nothing. */
export const playlistOps = {
  create(list: Playlist[], p: Omit<Playlist, 'name'> & { name: string }): Playlist[] {
    // Newest first, like the rest of the Library.
    return [{ ...p, name: cleanName(p.name) || 'Playlist', videos: p.videos.slice(0, MAX_PLAYLIST_VIDEOS) }, ...list].slice(0, MAX_PLAYLISTS);
  },
  rename(list: Playlist[], id: string, name: string, now = Date.now()): Playlist[] {
    const n = cleanName(name);
    if (!n) return list;
    return list.map((p) => (p.id === id ? { ...p, name: n, updatedAt: now } : p));
  },
  remove(list: Playlist[], id: string): Playlist[] {
    return list.filter((p) => p.id !== id);
  },
  /** Adds to the end of a playlist; a video already in it stays where it is. */
  addVideo(list: Playlist[], id: string, v: Video, now = Date.now()): Playlist[] {
    return list.map((p) =>
      p.id !== id || p.videos.some((x) => x.id === v.id) || p.videos.length >= MAX_PLAYLIST_VIDEOS
        ? p
        : { ...p, videos: [...p.videos, v], updatedAt: now },
    );
  },
  removeVideo(list: Playlist[], id: string, videoId: string, now = Date.now()): Playlist[] {
    return list.map((p) => (p.id === id ? { ...p, videos: p.videos.filter((v) => v.id !== videoId), updatedAt: now } : p));
  },
  moveVideo(list: Playlist[], id: string, videoId: string, dir: -1 | 1, now = Date.now()): Playlist[] {
    return list.map((p) => {
      if (p.id !== id) return p;
      const i = p.videos.findIndex((v) => v.id === videoId);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= p.videos.length) return p;
      const videos = p.videos.slice();
      [videos[i], videos[j]] = [videos[j], videos[i]];
      return { ...p, videos, updatedAt: now };
    });
  },
};

/**
 * Loads saved playlists once. A failed read throws and stays unloaded (the next action tries
 * again) instead of carrying on with nothing, which the next save would write over the real list.
 */
function ensureLoaded(): Promise<void> {
  if (loaded) return Promise.resolve();
  loading ??= (async () => {
    let saved: unknown;
    try {
      saved = await loadJSONForUpdate<unknown>(KEY, []);
    } catch {
      await new Promise((r) => setTimeout(r, 300));
      saved = await loadJSONForUpdate<unknown>(KEY, []);
    }
    const stored = validPlaylists(saved);
    // Anything made before loading finished is kept.
    state = [...state.filter((p) => !stored.some((s) => s.id === p.id)), ...stored];
    loaded = true;
  })().finally(() => {
    loading = null;
  });
  return loading;
}

/** For tests: forget the loaded state so the next call reads storage again. */
export function resetPlaylistsForTests() {
  state = [];
  loaded = false;
  loading = null;
}

function commit(next: Playlist[]) {
  state = next.map((p) => ({ ...p, videos: p.videos.map(slimVideo) }));
  listeners.forEach((fn) => fn(state));
  saveJSON(KEY, state).catch(() => {});
}

export const playlists = {
  async all(): Promise<Playlist[]> {
    await ensureLoaded();
    return state;
  },
  async get(id: string): Promise<Playlist | undefined> {
    await ensureLoaded();
    return state.find((p) => p.id === id);
  },
  /** Creates a playlist (optionally with videos already in it) and returns it. */
  async create(name: string, videos: Video[] = [], prompt?: string): Promise<Playlist> {
    await ensureLoaded();
    const now = Date.now();
    const p: Playlist = { id: newPlaylistId(), name, videos, createdAt: now, updatedAt: now, ...(prompt ? { prompt } : {}) };
    commit(playlistOps.create(state, p));
    return state.find((x) => x.id === p.id)!;
  },
  async rename(id: string, name: string) {
    await ensureLoaded();
    commit(playlistOps.rename(state, id, name));
  },
  async remove(id: string) {
    await ensureLoaded();
    commit(playlistOps.remove(state, id));
  },
  async addVideo(id: string, v: Video) {
    await ensureLoaded();
    commit(playlistOps.addVideo(state, id, v));
  },
  async removeVideo(id: string, videoId: string) {
    await ensureLoaded();
    commit(playlistOps.removeVideo(state, id, videoId));
  },
  async moveVideo(id: string, videoId: string, dir: -1 | 1) {
    await ensureLoaded();
    commit(playlistOps.moveVideo(state, id, videoId, dir));
  },
};

/** React hook: all playlists, re-rendering on every change. */
export function usePlaylists(): Playlist[] {
  const [list, setList] = useState(state);
  useEffect(() => {
    listeners.add(setList);
    ensureLoaded()
      .then(() => setList(state))
      .catch(() => {});
    return () => {
      listeners.delete(setList);
    };
  }, []);
  return list;
}
