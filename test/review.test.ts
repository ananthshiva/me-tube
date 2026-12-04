/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OpenAIProvider } from '../src/llm/openai';
import { serialized } from '../src/serial';
import { slimVideo, Video } from '../src/youtube/types';

test('overlapping read-modify-write updates on one key never lose a change', async () => {
  let stored: string[] = [];
  const tick = () => new Promise((r) => setTimeout(r, Math.random() * 5));
  const add = (id: string) =>
    serialized('seen', async () => {
      const cur = stored; // read
      await tick(); // storage is async
      stored = [...cur, id]; // write
    });
  await Promise.all(['a', 'b', 'c', 'd', 'e'].map(add));
  assert.deepEqual(stored.sort(), ['a', 'b', 'c', 'd', 'e']);
  // A failing task doesn't block later ones.
  await assert.rejects(serialized('seen', async () => { throw new Error('x'); }));
  await serialized('seen', async () => void stored.push('f'));
  assert.ok(stored.includes('f'));
});

test('stored videos keep only the part of the description the app uses', () => {
  const v: Video = { id: 'a', title: 't', description: 'x'.repeat(5000), channelId: 'c', channelTitle: 'C', thumbnail: '', durationSec: 30, views: 0, publishedAt: '' };
  assert.equal(slimVideo(v).description.length, 300);
  const short = { ...v, description: 'hi' };
  assert.equal(slimVideo(short), short);
});

test('OpenAIProvider calls Chat Completions with JSON mode', async () => {
  const calls: { url: string; init: any }[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: any) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }] }), { status: 200 });
  }) as any;
  try {
    const out = await new OpenAIProvider('sk-test', 'gpt-5-mini').complete({ system: 'sys', prompt: 'hi', json: true, maxTokens: 100 });
    assert.equal(out, '{"ok":true}');
    const body = JSON.parse(calls[0].init.body);
    assert.equal(calls[0].url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(calls[0].init.headers.authorization, 'Bearer sk-test');
    assert.deepEqual(body.response_format, { type: 'json_object' });
    assert.equal(body.reasoning_effort, 'low');
    assert.equal(body.temperature, undefined);
    assert.match(body.messages[0].content, /JSON/);
  } finally {
    globalThis.fetch = orig;
  }
});

test('OpenAIProvider explains an account with no credit instead of retrying', async () => {
  const orig = globalThis.fetch;
  let n = 0;
  globalThis.fetch = (async () => {
    n++;
    return new Response(JSON.stringify({ error: { code: 'insufficient_quota', message: 'quota' } }), { status: 429 });
  }) as any;
  try {
    await assert.rejects(new OpenAIProvider('k', 'gpt-4.1-mini', async () => {}).complete({ system: 's', prompt: 'p' }), /no API credit/);
    assert.equal(n, 1);
  } finally {
    globalThis.fetch = orig;
  }
});
