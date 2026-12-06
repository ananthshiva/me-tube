/// <reference types="node" />
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { BadReplyError, completeJson, rankBatch } from '../src/agent/agent';
import { EMPTY_PROFILE } from '../src/agent/types';
import { loadMoods } from '../src/agent/moods';
import { library, resetLibraryForTests } from '../src/library';
import { LLMProvider } from '../src/llm/types';
import { runMigrations, SCHEMA_KEY } from '../src/migrations';
import { NetworkError, request } from '../src/net';
import { setSecretStore } from '../src/secrets';
import { loadSettings, moveKeysToSecureStore, saveSettings, DEFAULT_SETTINGS } from '../src/settings';
import { KeyValueStore, loadJSONForUpdate, setStorageBackend, updateJSON } from '../src/storage';
import { searchShorts, YouTubeError } from '../src/youtube/api';
import { embedErrorMessage, PLAYER_LOAD_FAILED } from '../src/youtube/embed';
import { quotaUsed } from '../src/youtube/quota';
import { Video } from '../src/youtube/types';

/** In-memory AsyncStorage. `failReads` makes getItem throw, like a busy or broken database. */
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

function memorySecrets() {
  const data = new Map<string, string>();
  return {
    data,
    broken: false,
    async get(n: string) {
      if (this.broken) throw new Error('keystore unavailable');
      return data.get(n) ?? null;
    },
    async set(n: string, v: string) {
      if (this.broken) throw new Error('keystore unavailable');
      data.set(n, v);
    },
    async remove(n: string) {
      if (this.broken) throw new Error('keystore unavailable');
      data.delete(n);
    },
  };
}

let store: ReturnType<typeof memoryStore>;
const realFetch = globalThis.fetch;
beforeEach(() => {
  store = memoryStore();
  setStorageBackend(store);
  globalThis.fetch = realFetch;
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const video = (id: string): Video => ({
  id,
  title: id,
  description: '',
  channelId: 'c',
  channelTitle: 'C',
  thumbnail: '',
  durationSec: 30,
  views: 0,
  publishedAt: '',
});

// 1. Quota is only counted when YouTube actually answered.

test('searching while offline uses no quota and is not retried', async () => {
  // A cached query with a next page, so the old code would also have tried the page-token fallback.
  store.data.set('yt:search:|cats|||short', JSON.stringify({ ids: [], nextPageToken: 'P2', fetchedAt: Date.now() }));
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    throw new TypeError('Network request failed');
  }) as typeof fetch;
  for (let i = 0; i < 30; i++) await assert.rejects(searchShorts({ q: 'cats' }, 'k', new Set()), NetworkError);
  assert.equal(calls, 30);
  assert.equal(await quotaUsed(), 0);
});

test('an expired page token falls back to a fresh search, and both searches count', async () => {
  store.data.set('yt:search:|cats|||short', JSON.stringify({ ids: [], nextPageToken: 'OLD', fetchedAt: Date.now() - 1000 }));
  const urls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    urls.push(url);
    return urls.length === 1
      ? json(400, { error: { message: 'Invalid page token', errors: [{ reason: 'invalidPageToken' }] } })
      : json(200, { items: [{ id: { videoId: 'aaaaaaaaaaa' } }] });
  }) as typeof fetch;
  const res = await searchShorts({ q: 'cats' }, 'k', new Set());
  assert.deepEqual(res.ids, ['aaaaaaaaaaa']);
  assert.match(urls[0], /pageToken=OLD/);
  assert.doesNotMatch(urls[1], /pageToken/);
  assert.equal(await quotaUsed(), 200);
});

test('a rejected key is explained and not retried', async () => {
  store.data.set('yt:search:|cats|||short', JSON.stringify({ ids: [], nextPageToken: 'P2', fetchedAt: Date.now() }));
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return json(400, { error: { message: 'API key not valid. Please pass a valid API key.', errors: [{ reason: 'badRequest' }] } });
  }) as typeof fetch;
  await assert.rejects(
    searchShorts({ q: 'cats' }, 'k', new Set()),
    (e: unknown) => e instanceof YouTubeError && /not valid/.test(e.message),
  );
  // Not retried without the page token: a bad key would fail the same way and cost another 100 units.
  assert.equal(calls, 1);
  assert.equal(await quotaUsed(), 100);
});

// 2. Timeouts.

test('a request that never answers times out with a NetworkError', async () => {
  const hang: typeof fetch = (_url, init) =>
    new Promise((_r, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
  await assert.rejects(
    request('https://x', {}, { timeoutMs: 50, fetchImpl: hang }),
    (e: unknown) => e instanceof NetworkError && e.timedOut,
  );
});

// 3. Storage reads that fail never overwrite saved data.

test('a failed library read does not wipe the saved library', async () => {
  resetLibraryForTests();
  store.data.set('library:v1', JSON.stringify({ queue: [], later: [video('saved_one_1')], liked: [], history: [] }));
  store.failReads = true;
  await assert.rejects(library.add('liked', video('new_liked_1')));
  assert.ok(store.data.get('library:v1')!.includes('saved_one_1'));
  store.failReads = false;
  await library.add('liked', video('new_liked_1'));
  const saved = JSON.parse(store.data.get('library:v1')!);
  assert.deepEqual(
    saved.later.map((v: Video) => v.id),
    ['saved_one_1'],
  );
  assert.deepEqual(
    saved.liked.map((v: Video) => v.id),
    ['new_liked_1'],
  );
});

test('a library with junk entries keeps the good ones', async () => {
  resetLibraryForTests();
  store.data.set('library:v1', JSON.stringify({ queue: 'oops', later: [null, 5, video('good_video_1')] }));
  const lib = await library.get();
  assert.deepEqual(lib.queue, []);
  assert.deepEqual(
    lib.later.map((v) => v.id),
    ['good_video_1'],
  );
});

test('read-modify-write keeps data when the read fails, and keeps a copy of unreadable data', async () => {
  store.data.set('agent:seen', JSON.stringify(['a', 'b']));
  store.failReads = true;
  await assert.rejects(updateJSON<string[]>('agent:seen', [], (s) => [...s, 'c']));
  store.failReads = false;
  assert.equal(store.data.get('agent:seen'), JSON.stringify(['a', 'b']));

  store.data.set('broken', '{not json');
  assert.deepEqual(await loadJSONForUpdate('broken', []), []);
  assert.equal(store.data.get('broken:corrupt'), '{not json');
});

// 4. Startup.

test('moods load even when the saved list is damaged', async () => {
  store.data.set('moods:list', JSON.stringify([{ id: 'x', name: 'Cooking' }, null, { name: 'no id' }]));
  const moods = await loadMoods();
  assert.equal(moods.length, 1);
  assert.equal(moods[0].length, 'shorts');
  store.data.set('moods:list', '"not a list"');
  assert.equal((await loadMoods())[0].id, 'default');
});

// 5. Player errors.

test('embed errors get plain-language messages', () => {
  assert.match(embedErrorMessage(150), /owner/);
  assert.match(embedErrorMessage(101), /owner/);
  assert.match(embedErrorMessage(100), /removed or made private/);
  assert.match(embedErrorMessage(PLAYER_LOAD_FAILED), /internet/);
  assert.match(embedErrorMessage(999), /error 999/);
});

// 6. Malformed AI replies.

const fakeLlm = (replies: string[]): LLMProvider & { calls: number } => ({
  name: 'fake',
  calls: 0,
  async complete() {
    return replies[Math.min(this.calls++, replies.length - 1)];
  },
});

test('an unreadable AI reply is asked for once more', async () => {
  const llm = fakeLlm(['Sure! Here you go', '{"ok": true}']);
  assert.deepEqual(await completeJson(llm, { system: '', prompt: '' }), { ok: true });
  assert.equal(llm.calls, 2);

  const bad = fakeLlm(['nope', 'still nope']);
  await assert.rejects(completeJson(bad, { system: '', prompt: '' }), BadReplyError);
  assert.equal(bad.calls, 2);
});

test('a ranking reply cut off mid-way still gives the scores it got to', async () => {
  const vids = [video('aaaaaaaaaaa'), video('bbbbbbbbbbb'), video('ccccccccccc')];
  const cut = '{"scores": [{"id": "aaaaaaaaaaa", "s": 8}, {"id": "bbbbbbbbbbb", "s": "6"}, {"id": "cccc';
  const scores = await rankBatch(fakeLlm([cut]), EMPTY_PROFILE, {}, vids);
  assert.deepEqual(scores, { aaaaaaaaaaa: 8 });

  // String scores are accepted, made-up ids are ignored.
  const ok = '{"scores": [{"id": "aaaaaaaaaaa", "s": "7"}, {"id": "zzzzzzzzzzz", "s": 9}]}';
  assert.deepEqual(await rankBatch(fakeLlm([ok]), EMPTY_PROFILE, {}, vids), { aaaaaaaaaaa: 7 });
});

// 7. Upgrades between versions.

test('upgrade steps run once, in order, and a failed step is retried next launch', async () => {
  const ran: number[] = [];
  let failOnce = true;
  const steps = [
    { version: 2, name: 'two', run: async () => void ran.push(2) },
    {
      version: 1,
      name: 'one',
      run: async () => {
        if (failOnce) {
          failOnce = false;
          throw new Error('boom');
        }
        ran.push(1);
      },
    },
  ];
  assert.deepEqual(await runMigrations(steps), { from: 0, to: 0, failed: 'one' });
  assert.deepEqual(ran, []);
  assert.deepEqual(await runMigrations(steps), { from: 0, to: 2 });
  assert.deepEqual(ran, [1, 2]);
  assert.equal(store.data.get(SCHEMA_KEY), '2');
  assert.deepEqual(await runMigrations(steps), { from: 2, to: 2 });
  assert.deepEqual(ran, [1, 2]);
});

// 8. Keys in secure storage.

test('keys saved by older versions move to secure storage and still load', async () => {
  const secrets = memorySecrets();
  setSecretStore(secrets);
  store.data.set('settings:v1', JSON.stringify({ ...DEFAULT_SETTINGS, youtubeKey: 'yt-old', geminiKey: 'gm-old', language: 'ta' }));

  await moveKeysToSecureStore();
  const plain = JSON.parse(store.data.get('settings:v1')!);
  assert.equal(plain.youtubeKey, '');
  assert.equal(plain.geminiKey, '');
  assert.equal(plain.language, 'ta');
  assert.equal(secrets.data.get('youtubeKey'), 'yt-old');

  const s = await loadSettings();
  assert.equal(s.youtubeKey, 'yt-old');
  assert.equal(s.geminiKey, 'gm-old');
  assert.equal(s.language, 'ta');

  // Saving keeps keys out of plain storage; clearing a key removes it.
  await saveSettings({ ...s, youtubeKey: 'yt-new', geminiKey: '' });
  assert.ok(!store.data.get('settings:v1')!.includes('yt-new'));
  assert.equal(secrets.data.get('youtubeKey'), 'yt-new');
  assert.equal(secrets.data.has('geminiKey'), false);
});

test('when secure storage is broken, keys stay in plain storage and nothing is lost', async () => {
  const secrets = memorySecrets();
  secrets.broken = true;
  setSecretStore(secrets);
  store.data.set('settings:v1', JSON.stringify({ ...DEFAULT_SETTINGS, youtubeKey: 'yt-old' }));
  await assert.rejects(moveKeysToSecureStore());
  assert.equal((await loadSettings()).youtubeKey, 'yt-old');
  await saveSettings({ ...DEFAULT_SETTINGS, youtubeKey: 'yt-new' });
  assert.equal((await loadSettings()).youtubeKey, 'yt-new');
});

// Offline feed refresh (found on a phone in airplane mode).

test('refreshing the feed offline says so, spends no quota, and leaves the AI on for when you reconnect', async () => {
  const { refillFeed, OFFLINE_NOTICE } = await import('../src/agent/feed');
  const mood = { id: 'm1', name: 'Cats', emoji: '🐱', description: '', length: 'shorts' as const, createdAt: 0 };
  store.data.set('mood:m1:profile', JSON.stringify({ ...EMPTY_PROFILE, summary: 'cat videos', queries: ['funny cats'] }));
  const saveBatch = (ids: string[]) => {
    store.data.set('yt:search:|funny cats|en||short', JSON.stringify({ ids, fetchedAt: Date.now() }));
    store.data.set('yt:videos', JSON.stringify(Object.fromEntries(ids.map((id) => [id, { ...video(id), title: `funny cats ${id}` }]))));
  };
  const batch = (from: number) => Array.from({ length: 10 }, (_, i) => `catvideo${String(from + i).padStart(3, '0')}`);
  const settings = { ...DEFAULT_SETTINGS, provider: 'openai' as const, openaiKey: 'sk-test', youtubeKey: 'yt' };

  saveBatch(batch(0));
  const urls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    urls.push(url);
    throw new TypeError('Network request failed');
  }) as typeof fetch;
  const offline = await refillFeed(settings, mood, new Set());
  assert.equal(offline.notice, OFFLINE_NOTICE);
  assert.ok(offline.videos.length > 0, 'videos already saved on the phone still play');
  assert.ok(
    urls.some((u) => u.includes('openai.com')),
    'the AI was tried',
  );
  assert.equal(await quotaUsed(), 0);

  // Back online: the AI ranks the next batch straight away instead of being paused for minutes.
  const more = batch(10);
  saveBatch(more);
  let aiCalls = 0;
  globalThis.fetch = (async (url: string) => {
    aiCalls++;
    assert.match(url, /openai\.com/);
    return json(200, { choices: [{ message: { content: JSON.stringify({ scores: more.map((id) => ({ id, s: 9 })) }) } }] });
  }) as typeof fetch;
  const online = await refillFeed(settings, mood, new Set());
  assert.equal(aiCalls, 1);
  assert.equal(online.notice, undefined);
  assert.equal(online.videos.length, 10);
});
