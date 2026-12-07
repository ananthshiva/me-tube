/// <reference types="node" />
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { buildPlaylist, cleanPlan, fallbackPlan, fillPlaylist, nameFromPrompt, parseTarget, totalSeconds } from '../src/agent/playlist';
import { ops } from '../src/library';
import { playlistOps, playlists, Playlist, resetPlaylistsForTests, validPlaylists, MAX_PLAYLIST_VIDEOS } from '../src/playlists';
import { DEFAULT_SETTINGS } from '../src/settings';
import { KeyValueStore, setStorageBackend } from '../src/storage';
import { quotaUsed, SEARCH_COST } from '../src/youtube/quota';
import { Video } from '../src/youtube/types';

function memoryStore() {
  const data = new Map<string, string>();
  const store: KeyValueStore & { data: Map<string, string>; failReads: boolean } = {
    data,
    failReads: false,
    async getItem(k) {
      if (store.failReads) throw new Error('read failed');
      return data.get(k) ?? null;
    },
    async setItem(k, v) {
      data.set(k, v);
    },
    async getAllKeys() {
      return [...data.keys()];
    },
    async multiGet(keys) {
      return keys.map((k) => [k, data.get(k) ?? null] as const);
    },
    async multiRemove(keys) {
      keys.forEach((k) => data.delete(k));
    },
  };
  return store;
}

let store: ReturnType<typeof memoryStore>;
const realFetch = globalThis.fetch;
beforeEach(() => {
  store = memoryStore();
  setStorageBackend(store);
  resetPlaylistsForTests();
  globalThis.fetch = realFetch;
});

const v = (id: string, durationSec = 60, title = id): Video => ({
  id,
  title,
  description: '',
  channelId: 'c',
  channelTitle: 'C',
  thumbnail: '',
  durationSec,
  views: 0,
  publishedAt: '',
});
const ids = (l: Video[]) => l.map((x) => x.id);
const pl = (id: string, videos: Video[] = []): Playlist => ({ id, name: id, videos, createdAt: 0, updatedAt: 0 });

// Playlist list operations.

test('playlists: create, rename, add, reorder, remove videos, delete', () => {
  let list: Playlist[] = [];
  list = playlistOps.create(list, pl('a'));
  list = playlistOps.create(list, { ...pl('b'), name: '   Leg   day  ' });
  assert.deepEqual(
    list.map((p) => p.id),
    ['b', 'a'],
    'newest first',
  );
  assert.equal(list[0].name, 'Leg day', 'names are tidied');
  assert.equal(playlistOps.rename(list, 'a', '   ')[1].name, 'a', 'a blank name is ignored');
  list = playlistOps.rename(list, 'a', 'Drills', 5);
  assert.equal(list[1].name, 'Drills');
  assert.equal(list[1].updatedAt, 5);

  list = playlistOps.addVideo(list, 'a', v('x'));
  list = playlistOps.addVideo(list, 'a', v('y'));
  list = playlistOps.addVideo(list, 'a', v('x')); // no duplicates
  assert.deepEqual(ids(list[1].videos), ['x', 'y']);
  assert.deepEqual(list[0].videos, [], 'other playlists are untouched');
  list = playlistOps.moveVideo(list, 'a', 'y', -1);
  assert.deepEqual(ids(list[1].videos), ['y', 'x']);
  assert.deepEqual(ids(playlistOps.moveVideo(list, 'a', 'y', -1)[1].videos), ['y', 'x'], 'already first');
  list = playlistOps.removeVideo(list, 'a', 'y');
  assert.deepEqual(ids(list[1].videos), ['x']);
  list = playlistOps.remove(list, 'b');
  assert.deepEqual(
    list.map((p) => p.id),
    ['a'],
  );

  const full = [pl('f', Array.from({ length: MAX_PLAYLIST_VIDEOS }, (_, i) => v(`v${i}`)))];
  assert.equal(playlistOps.addVideo(full, 'f', v('one-more'))[0].videos.length, MAX_PLAYLIST_VIDEOS, 'a full playlist stays full');
});

test('playing a playlist puts it at the front of the queue, in order', () => {
  const queue = [v('q1'), v('b'), v('q2')];
  assert.deepEqual(ids(ops.prependMany(queue, [v('a'), v('b'), v('c'), v('a')], 10)), ['a', 'b', 'c', 'q1', 'q2']);
});

test('saved playlists with junk entries keep the good ones', () => {
  const list = validPlaylists([null, { id: 'p', name: 'Good', videos: [v('a'), 7, { title: 'no id' }] }, { id: 'p', name: 'dupe' }, { name: 'no id' }, 'x']);
  assert.equal(list.length, 1);
  assert.deepEqual(ids(list[0].videos), ['a']);
  assert.deepEqual(validPlaylists('broken'), []);
});

test('a failed read does not wipe saved playlists', async () => {
  store.data.set('playlists:v1', JSON.stringify([pl('keep', [v('a')])]));
  store.failReads = true;
  await assert.rejects(playlists.create('New'));
  store.failReads = false;
  await playlists.create('New');
  const saved = JSON.parse(store.data.get('playlists:v1')!) as Playlist[];
  assert.deepEqual(
    saved.map((p) => p.name),
    ['New', 'keep'],
  );
});

// Reading the description.

test('a length or a number of videos is read from the description', () => {
  assert.deepEqual(parseTarget('30 min of beginner football drills'), { minutes: 30 });
  assert.deepEqual(parseTarget('1.5 hours of science explainers'), { minutes: 90 });
  assert.deepEqual(parseTarget('a 2h playlist'), { minutes: 120 });
  assert.deepEqual(parseTarget('10 lofi videos'), {});
  assert.deepEqual(parseTarget('10 videos of lofi'), { count: 10 });
  assert.deepEqual(parseTarget('chill songs'), {});
  assert.equal(parseTarget('999 hours').minutes, 600, 'capped');
});

test('without the AI, the description becomes a cheap plan', () => {
  const p = fallbackPlan('30 min of beginner football drills');
  assert.equal(p.name, 'Beginner football drills');
  assert.deepEqual(p.queries, ['beginner football drills']);
  assert.equal(p.targetMinutes, 30);
  assert.ok(fallbackPlan('cats, dogs, birds and fish').queries.length <= 2, 'at most two searches');
  assert.equal(nameFromPrompt('x'.repeat(80)).length <= 41, true);
});

test("the AI's plan is checked field by field", () => {
  const p = cleanPlan({ name: 'Drills', queries: ['a', 'b', 'c', 'd'], targetMinutes: '30', count: 500, videoLength: 'huge', avoid: ['Gossip', 3] }, '30 min of drills');
  assert.equal(p.name, 'Drills');
  assert.deepEqual(p.queries, ['a', 'b', 'c'], 'at most three searches');
  assert.equal(p.targetMinutes, 30, 'falls back to the description when the AI sends junk');
  assert.equal(p.count, 50);
  assert.equal(p.videoLength, 'any');
  assert.deepEqual(p.avoid, ['gossip']);
  const empty = cleanPlan(null, 'cat videos');
  assert.deepEqual(empty.queries, ['cat videos']);
  assert.equal(empty.count, 15);
});

test('a playlist is filled to the time asked for, skipping videos that would overshoot', () => {
  const ranked = [v('a', 600), v('b', 900), v('c', 1200), v('d', 240), v('e', 300)];
  const out = fillPlaylist(ranked, { targetMinutes: 30, count: 50 });
  assert.deepEqual(ids(out), ['a', 'b', 'd']);
  assert.ok(totalSeconds(out) <= 30 * 60 * 1.1);
  assert.deepEqual(ids(fillPlaylist(ranked, { count: 2 })), ['a', 'b'], 'by count when no time is given');
  assert.deepEqual(ids(fillPlaylist([v('long', 7200)], { targetMinutes: 10, count: 50 })), ['long'], 'never empty');
});

// The whole build, against fake YouTube and AI servers.

const searchIds = Array.from({ length: 20 }, (_, i) => `drill${String(i).padStart(6, '0')}`);
function fakeServers(ai: (body: any) => Response | Promise<Response>) {
  const calls = { search: 0, ai: 0 };
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (url.includes('openai.com')) {
      calls.ai++;
      return ai(JSON.parse(String(init?.body)));
    }
    if (url.includes('/search?')) {
      calls.search++;
      return json(200, { items: searchIds.map((videoId) => ({ id: { videoId } })) });
    }
    if (url.includes('/videos?')) {
      const want = new URL(url).searchParams.get('id')!.split(',');
      return json(200, {
        items: want.map((id, i) => ({
          id,
          snippet: { title: i % 2 ? `football drill for beginners ${i}` : `cooking pasta ${i}`, channelId: 'c', channelTitle: 'Coach' },
          contentDetails: { duration: 'PT5M' },
          status: { embeddable: true },
        })),
      });
    }
    throw new Error(`unexpected ${url}`);
  }) as typeof fetch;
  return calls;
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const reply = (content: unknown) => json(200, { choices: [{ message: { content: JSON.stringify(content) } }] });

test('a prompt builds a playlist: one plan call, one search, one ranking call, filled to time', async () => {
  const settings = { ...DEFAULT_SETTINGS, provider: 'openai' as const, openaiKey: 'sk-ok', youtubeKey: 'yt' };
  const calls = fakeServers((body) => {
    const system: string = body.messages[0].content;
    if (system.includes('search plan')) return reply({ name: 'Football basics', queries: ['beginner football drills'], targetMinutes: 30, videoLength: 'medium' });
    // Ranking: the drills score high, the pasta low.
    const scores = searchIds.map((id, i) => ({ id, s: i % 2 ? 9 : 1 }));
    return reply({ scores });
  });
  const res = await buildPlaylist(settings, '30 min of beginner football drills');
  assert.equal(calls.ai, 2);
  assert.equal(calls.search, 1, 'stopped searching once there was enough to choose from');
  assert.equal(await quotaUsed(), SEARCH_COST + 1);
  assert.ok(res.playlist);
  assert.equal(res.playlist.name, 'Football basics');
  assert.equal(res.playlist.prompt, '30 min of beginner football drills');
  assert.equal(totalSeconds(res.playlist.videos), 30 * 60, 'six 5-minute drills');
  assert.ok(res.playlist.videos.every((x) => /football/.test(x.title)));
  assert.equal(res.notice, undefined);
  assert.equal((await playlists.all())[0].id, res.playlist.id, 'saved to the Library');

  // The same prompt again is served from the search cache: no quota.
  const before = await quotaUsed();
  await buildPlaylist(settings, '30 min of beginner football drills');
  assert.equal(await quotaUsed(), before);
});

test('when the AI fails, the playlist is still built from keywords and says so', async () => {
  const settings = { ...DEFAULT_SETTINGS, provider: 'openai' as const, openaiKey: 'sk-bad', youtubeKey: 'yt' };
  const calls = fakeServers(() => json(401, { error: { message: 'bad key' } }));
  const res = await buildPlaylist(settings, '30 min of football drills');
  assert.equal(calls.ai, 1, 'the AI is paused after the first failure, not called again for ranking');
  assert.ok(res.playlist);
  assert.match(res.notice ?? '', /keywords/);
  assert.ok(res.playlist.videos.length > 0);
  assert.ok(res.playlist.videos.every((x) => /football/.test(x.title)), 'keyword ranking keeps it on topic');
});

test('with the daily search quota used up, nothing is searched and the user is told', async () => {
  const settings = { ...DEFAULT_SETTINGS, youtubeKey: 'yt' };
  const calls = fakeServers(() => reply({}));
  const { markQuotaExhausted } = await import('../src/youtube/quota');
  await markQuotaExhausted();
  const res = await buildPlaylist(settings, 'football drills');
  assert.equal(calls.search, 0);
  assert.equal(res.playlist, undefined);
  assert.match(res.notice ?? '', /quota/);
});
