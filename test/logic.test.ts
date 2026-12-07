/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { affinityBonus, classifyView, finalScore, heuristicScore, isAvoided, likedChannels, pickQueries } from '../src/agent/scoring';
import { EMPTY_PROFILE, Profile } from '../src/agent/types';
import { GeminiProvider } from '../src/llm/gemini';
import { extractJson } from '../src/llm/json';
import { parseDuration } from '../src/youtube/duration';
import { quotaDay } from '../src/youtube/quota';
import { Video } from '../src/youtube/types';

const video = (over: Partial<Video> = {}): Video => ({
  id: 'abc',
  title: 'Crispy street food in Bangkok',
  description: 'Night market tour',
  channelId: 'ch1',
  channelTitle: 'Food Ranger',
  thumbnail: '',
  durationSec: 45,
  views: 1000,
  publishedAt: '',
  ...over,
});
const profile: Profile = { ...EMPTY_PROFILE, summary: 'You love street food', queries: ['street food asia', 'quick recipes'], avoid: ['prank'] };

test('parseDuration', () => {
  assert.equal(parseDuration('PT59S'), 59);
  assert.equal(parseDuration('PT1M5S'), 65);
  assert.equal(parseDuration('PT2M'), 120);
  assert.equal(parseDuration('PT1H'), 3600);
  assert.equal(parseDuration('P0D'), 0);
  assert.equal(parseDuration('garbage'), 0);
});

test('extractJson handles fences and chatter', () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
  assert.deepEqual(extractJson('```json\n{"a":2}\n```'), { a: 2 });
  assert.deepEqual(extractJson('Sure! Here you go: {"a":3} hope that helps'), { a: 3 });
  assert.throws(() => extractJson('no json here'));
});

test('classifyView treats quick swipes as skips', () => {
  assert.equal(classifyView(1, 40), 'skip');
  assert.equal(classifyView(5, 40), 'watch');
  assert.equal(classifyView(1, 8), 'skip');
  assert.equal(classifyView(2, 8), 'watch');
  assert.equal(classifyView(2, 0), 'skip');
});

test('pickQueries rotates through queries and channels', () => {
  const p = { ...profile, favoriteChannels: ['MrBeast'] };
  assert.deepEqual(pickQueries(p, 0, 2), ['street food asia', 'quick recipes']);
  assert.deepEqual(pickQueries(p, 2, 2), ['MrBeast shorts', 'street food asia']);
  assert.deepEqual(pickQueries(EMPTY_PROFILE, 0, 2), []);
});

test('heuristic and affinity scoring', () => {
  assert.ok(heuristicScore(video(), profile) > heuristicScore(video({ title: 'Car review', description: '', channelTitle: 'Cars' }), profile));
  assert.equal(heuristicScore(video(), EMPTY_PROFILE), 5);
  const aff = { ch1: { title: 'Food Ranger', score: 4 }, ch2: { title: 'Spam', score: -10 } };
  assert.equal(affinityBonus(video(), aff), 2);
  assert.equal(affinityBonus(video({ channelId: 'ch2' }), aff), -4);
  assert.equal(finalScore(video(), profile, aff, 7), 9);
  assert.deepEqual(likedChannels(aff), ['ch1']);
});

test('isAvoided matches avoid list', () => {
  assert.equal(isAvoided(video({ title: 'Epic PRANK on my dad' }), profile), true);
  assert.equal(isAvoided(video(), profile), false);
});

test('quotaDay rolls over at Pacific midnight (UTC-8)', () => {
  assert.equal(quotaDay(Date.parse('2026-12-02T07:59:00Z')), '2026-12-01');
  assert.equal(quotaDay(Date.parse('2026-12-02T08:01:00Z')), '2026-12-02');
});

test('GeminiProvider sends key in header and asks for JSON', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] }), { status: 200 });
  }) as typeof fetch;
  const out = await new GeminiProvider('KEY', 'gemini-flash-latest').complete({ system: 's', prompt: 'p', json: true });
  assert.equal(out, '{"ok":true}');
  assert.match(calls[0].url, /models\/gemini-flash-latest:generateContent$/);
  assert.equal((calls[0].init.headers as Record<string, string>)['x-goog-api-key'], 'KEY');
  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.equal(body.systemInstruction.parts[0].text, 's');
});

test('AnthropicProvider calls the Messages API with fetch', async () => {
  const { AnthropicProvider } = await import('../src/llm/anthropic');
  const calls: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"ok":1}' }] }), { status: 200 });
  }) as typeof fetch;
  const out = await new AnthropicProvider('KEY', 'claude-haiku-5-5').complete({ system: 's', prompt: 'p', json: true });
  assert.equal(out, '{"ok":1}');
  assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
  const h = calls[0].init.headers as Record<string, string>;
  assert.equal(h['x-api-key'], 'KEY');
  assert.equal(h['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(JSON.parse(String(calls[0].init.body)).model, 'claude-haiku-5-5');
});

function geminiFetch(script: { status: number; body?: unknown }[], seen: string[]) {
  let i = 0;
  globalThis.fetch = (async (url: string) => {
    seen.push(String(url).match(/models\/([^:]+):/)![1]);
    const step = script[Math.min(i++, script.length - 1)];
    const body = step.body ?? (step.status === 200 ? { candidates: [{ content: { parts: [{ text: 'ok' }] } }] } : { error: { message: 'busy' } });
    return new Response(JSON.stringify(body), { status: step.status });
  }) as typeof fetch;
}
const noSleep = async () => {};

test('Gemini retries a 503 on the same model, then succeeds', async () => {
  const { GeminiProvider, resetGeminiCooldowns } = await import('../src/llm/gemini');
  resetGeminiCooldowns();
  const seen: string[] = [];
  geminiFetch([{ status: 503 }, { status: 503 }, { status: 200 }], seen);
  const p = new GeminiProvider('K', 'gemini-flash-latest', noSleep);
  assert.equal(await p.complete({ system: 's', prompt: 'p' }), 'ok');
  assert.deepEqual(seen, ['gemini-flash-latest', 'gemini-flash-latest', 'gemini-flash-latest']);
  assert.equal(p.lastModel, 'gemini-flash-latest');
});

test('Gemini falls back to the lite model when the main one stays overloaded', async () => {
  const { GeminiProvider, resetGeminiCooldowns } = await import('../src/llm/gemini');
  resetGeminiCooldowns();
  const seen: string[] = [];
  geminiFetch([{ status: 503 }, { status: 503 }, { status: 503 }, { status: 200 }], seen);
  const p = new GeminiProvider('K', 'gemini-flash-latest', noSleep);
  assert.equal(await p.complete({ system: 's', prompt: 'p' }), 'ok');
  assert.equal(seen[3], 'gemini-flash-lite-latest');
  assert.equal(p.lastModel, 'gemini-flash-lite-latest');

  // The overloaded model is skipped on the next call instead of being retried again.
  const seen2: string[] = [];
  geminiFetch([{ status: 200 }], seen2);
  await p.complete({ system: 's', prompt: 'p' });
  assert.deepEqual(seen2, ['gemini-flash-lite-latest']);
});

test('Gemini skips straight to the next model when quota wait is long', async () => {
  const { GeminiProvider, resetGeminiCooldowns } = await import('../src/llm/gemini');
  resetGeminiCooldowns();
  const seen: string[] = [];
  const quota = { error: { message: 'quota', details: [{ retryDelay: '45s' }] } };
  geminiFetch([{ status: 429, body: quota }, { status: 200 }], seen);
  await new GeminiProvider('K', 'gemini-flash-latest', noSleep).complete({ system: 's', prompt: 'p' });
  assert.deepEqual(seen, ['gemini-flash-latest', 'gemini-flash-lite-latest']);
});

test('Gemini does not retry a bad key', async () => {
  const { GeminiProvider, resetGeminiCooldowns } = await import('../src/llm/gemini');
  resetGeminiCooldowns();
  const seen: string[] = [];
  geminiFetch([{ status: 400, body: { error: { message: 'API key not valid' } } }], seen);
  await assert.rejects(new GeminiProvider('K', 'gemini-flash-latest', noSleep).complete({ system: 's', prompt: 'p' }), /API key not valid/);
  assert.equal(seen.length, 1);
});

test('moods aim searches at the right video lengths', async () => {
  const { durationFor, fitsLength, isShort } = await import('../src/agent/scoring');
  assert.deepEqual([0, 1, 2].map((i) => durationFor('shorts', i)), ['short', 'short', 'short']);
  assert.deepEqual([0, 1].map((i) => durationFor('mix', i)), ['short', 'medium']);
  assert.deepEqual([0, 1].map((i) => durationFor('long', i)), ['medium', 'long']);

  assert.equal(fitsLength(45, 'shorts', 180), true);
  assert.equal(fitsLength(600, 'shorts', 180), false);
  assert.equal(fitsLength(45, 'long', 180), false);
  assert.equal(fitsLength(600, 'long', 180), true);
  assert.equal(fitsLength(45, 'mix', 180), true);
  assert.equal(fitsLength(600, 'mix', 180), true);
  assert.equal(fitsLength(5 * 3600, 'mix', 180), false);
  assert.equal(fitsLength(0, 'mix', 180), false);

  assert.equal(isShort(59, 180), true);
  assert.equal(isShort(900, 180), false);
});

test('watching a full video is the strongest positive signal', async () => {
  const { AFFINITY_DELTA } = await import('../src/agent/scoring');
  assert.ok(AFFINITY_DELTA.full > AFFINITY_DELTA.like);
});

test('planSearch: cache first, then next page, then only newer uploads', async () => {
  const { planSearch, MIN_UNSEEN } = await import('../src/youtube/plan');
  const now = Date.parse('2026-12-02T12:00:00Z');
  assert.deepEqual(planSearch(null, 0, now), { kind: 'fresh' });
  const c = { ids: [], nextPageToken: 'TOKEN', fetchedAt: now - 3600_000 };
  assert.deepEqual(planSearch(c, MIN_UNSEEN, now), { kind: 'cache' });
  assert.deepEqual(planSearch(c, 2, now), { kind: 'next', pageToken: 'TOKEN' });
  const exhausted = { ids: [], fetchedAt: now - 3600_000 };
  assert.deepEqual(planSearch(exhausted, 0, now), { kind: 'none' });
  assert.deepEqual(planSearch(exhausted, 3, now), { kind: 'cache' });
  const old = { ids: [], fetchedAt: now - 3 * 24 * 3600_000 };
  const p = planSearch(old, 0, now);
  assert.equal(p.kind, 'fresh');
  assert.equal((p as { publishedAfter?: string }).publishedAfter, new Date(old.fetchedAt - 3600_000).toISOString());
});

test('weak queries are retired from rotation', async () => {
  const { isWeak, recordYield, pickQueries } = await import('../src/agent/scoring');
  let st = recordYield({}, 'bad query', true, 20, 1);
  assert.equal(isWeak(st['bad query']), false); // one search isn't a fair chance
  st = recordYield(st, 'bad query', true, 20, 1);
  assert.equal(isWeak(st['bad query']), true);
  st = recordYield(st, 'good query', true, 25, 12);
  st = recordYield(st, 'good query', true, 25, 10);
  assert.equal(isWeak(st['good query']), false);
  const p = { ...EMPTY_PROFILE, queries: ['bad query', 'good query', 'new query'] };
  assert.deepEqual(pickQueries(p, 0, 2, st), ['good query', 'new query']);
  // If everything is weak, still search rather than stall.
  const allBad = { ...EMPTY_PROFILE, queries: ['bad query'] };
  assert.deepEqual(pickQueries(allBad, 0, 2, st), ['bad query']);
});

test('prefilter drops disliked channels, spam, avoided topics and duplicate titles, best first', async () => {
  const { prefilter } = await import('../src/agent/scoring');
  const vids = [
    video({ id: 'a', title: 'Random vlog', channelId: 'x', channelTitle: 'X' }),
    video({ id: 'b', title: 'Crispy street food in Bangkok #shorts' }),
    video({ id: 'c', title: 'Crispy street food in Bangkok', channelId: 'reup' }),
    video({ id: 'd', title: 'FREE ROBUX giveaway' }),
    video({ id: 'e', title: 'Funny prank on dad' }),
    video({ id: 'f', title: 'Street food', channelId: 'hated' }),
  ];
  const out = prefilter(vids, profile, { hated: { title: 'H', score: -5 } }).map((v) => v.id);
  assert.deepEqual(out, ['b', 'a']);
});

test('moodChannels comes from this mood’s likes and full watches', async () => {
  const { moodChannels } = await import('../src/agent/scoring');
  const ev = [
    { channelId: 'a', action: 'like' as const },
    { channelId: 'b', action: 'full' as const },
    { channelId: 'c', action: 'skip' as const },
    { channelId: 'a', action: 'watch' as const },
  ];
  assert.deepEqual(moodChannels(ev), ['b', 'a']);
});

test('parseVideoId recognises links and bare ids', async () => {
  const { parseVideoId } = await import('../src/youtube/links');
  assert.equal(parseVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s'), 'dQw4w9WgXcQ');
  assert.equal(parseVideoId('https://youtu.be/dQw4w9WgXcQ?si=abc'), 'dQw4w9WgXcQ');
  assert.equal(parseVideoId('https://youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseVideoId('https://m.youtube.com/watch?feature=share&v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseVideoId('street food bangkok'), null);
});

test('a liked channel cannot lift an off-topic video into a mood', async () => {
  const { finalScore, moodAffinity } = await import('../src/agent/scoring');
  const aff = { ch1: { title: 'Food Ranger', score: 6 } };
  assert.equal(finalScore(video(), profile, aff, 2), 2); // off topic: no boost
  assert.equal(finalScore(video(), profile, aff, 6), 9); // on topic: boosted
  assert.equal(finalScore(video(), profile, { ch1: { title: 'x', score: -6 } }, 6), 3); // dislikes always count

});

test('only reactions in a mood shape that mood: nothing crosses over', async () => {
  const { moodAffinity, moodChannels } = await import('../src/agent/scoring');
  const tech = [
    { channelId: 'a', channelTitle: 'AI Channel', action: 'full' as const },
    { channelId: 'a', channelTitle: 'AI Channel', action: 'like' as const },
    { channelId: 'b', channelTitle: 'Gossip', action: 'dislike' as const },
  ];
  const history = [{ channelId: 'c', channelTitle: 'History Hub', action: 'like' as const }];
  const h = moodAffinity(history);
  assert.deepEqual(Object.keys(h), ['c']); // likes and dislikes from the tech mood don't reach History
  assert.equal(h.c.score, 2);
  assert.deepEqual(moodChannels(history), ['c']);
  assert.equal(moodAffinity(tech).b.score, -3); // a dislike counts in the mood it was given in
});

test('a slow Gemini model hands over to the next one, within one overall time limit', async () => {
  const { GeminiProvider, resetGeminiCooldowns } = await import('../src/llm/gemini');
  resetGeminiCooldowns();
  const seen: string[] = [];
  const bodies: any[] = [];
  // The main model never answers; the lite one answers at once.
  globalThis.fetch = ((url: string, init: RequestInit) => {
    const model = String(url).match(/models\/([^:]+):/)![1];
    seen.push(model);
    bodies.push(JSON.parse(String(init.body)));
    if (model === 'gemini-flash-latest') {
      return new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted'))));
    }
    return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }), { status: 200 }));
  }) as typeof fetch;
  const p = new GeminiProvider('K', 'gemini-flash-latest', noSleep, { perModelMs: 50, totalMs: 5000 });
  assert.equal(await p.complete({ system: 's', prompt: 'p' }), 'ok');
  assert.deepEqual(seen, ['gemini-flash-latest', 'gemini-flash-lite-latest']);
  assert.deepEqual(bodies[0].generationConfig.thinkingConfig, { thinkingLevel: 'low' }, 'Flash is asked to think less');
  assert.equal(bodies[1].generationConfig.thinkingConfig, undefined, 'Flash-Lite keeps its own (minimal) default');

  // Every model slow: one clear error, no "check your internet", and never past the overall limit.
  resetGeminiCooldowns();
  globalThis.fetch = ((_url: string, init: RequestInit) =>
    new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted'))))) as typeof fetch;
  const t0 = Date.now();
  await assert.rejects(new GeminiProvider('K', 'gemini-flash-latest', noSleep, { perModelMs: 100, totalMs: 150 }).complete({ system: 's', prompt: 'p' }), (e: Error) => {
    assert.match(e.message, /too slow/);
    assert.doesNotMatch(e.message, /internet/);
    return true;
  });
  assert.ok(Date.now() - t0 < 400);
});

test('a Gemini model that refuses the thinking setting is asked again without it', async () => {
  const { GeminiProvider, resetGeminiCooldowns, thinkingFor } = await import('../src/llm/gemini');
  resetGeminiCooldowns();
  assert.equal(thinkingFor('gemini-2.5-flash'), undefined);
  assert.equal(thinkingFor('gemini-pro-latest'), undefined);
  assert.deepEqual(thinkingFor('gemini-3.8-flash'), { thinkingLevel: 'low' });
  const seen: string[] = [];
  geminiFetch([{ status: 400, body: { error: { message: 'thinking_level is not supported for this model' } } }, { status: 200 }], seen);
  const out = await new GeminiProvider('K', 'gemini-flash-latest', noSleep).complete({ system: 's', prompt: 'p' });
  assert.equal(out, 'ok');
  assert.deepEqual(seen, ['gemini-flash-latest', 'gemini-flash-latest']);
});
