/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { redact, REDACTED, scrubBreadcrumb, scrubEvent, setKnownSecrets, stripQuery } from '../src/telemetry/scrub';

const GOOGLE = 'AIzaSyD-abcdefghijklmnopqrstuvwxyz012345';
const ANTHROPIC = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz';
const OPENAI = 'sk-proj-abcdefghijklmnopqrstuvwxyz0123';

test('redact removes known key shapes', () => {
  setKnownSecrets([]);
  const out = redact(`g=${GOOGLE} a=${ANTHROPIC} o=${OPENAI} auth: Bearer abc.def`);
  assert.ok(!out.includes(GOOGLE) && !out.includes(ANTHROPIC) && !out.includes(OPENAI) && !out.includes('abc.def'));
  assert.match(out, /Bearer \[redacted\]/);
});

test('redact removes key query params but keeps the rest of the URL', () => {
  setKnownSecrets([]);
  assert.equal(
    redact('https://www.googleapis.com/youtube/v3/search?q=cats&key=whatever123'),
    `https://www.googleapis.com/youtube/v3/search?q=cats&key=${REDACTED}`,
  );
});

test('redact removes saved keys of any shape, ignoring short values', () => {
  setKnownSecrets(['custom-secret-value', 'ab', '', undefined]);
  assert.equal(redact('boom custom-secret-value boom'), `boom ${REDACTED} boom`);
  assert.equal(redact('ab cd'), 'ab cd');
  setKnownSecrets([]);
});

test('stripQuery', () => {
  assert.equal(stripQuery('https://x.test/a/b?key=1#frag'), 'https://x.test/a/b');
  assert.equal(stripQuery('https://x.test/a'), 'https://x.test/a');
});

test('scrubEvent drops user and request details and redacts nested strings', () => {
  setKnownSecrets([]);
  const event = {
    user: { ip_address: '1.2.3.4' },
    request: { url: 'https://x.test/p?key=1', query_string: 'key=1', headers: { authorization: 'x' }, data: 'body' },
    exception: { values: [{ value: `YouTube 400 for ${GOOGLE}` }] },
    extra: { list: [`${ANTHROPIC}`] },
  };
  const out = scrubEvent(event);
  assert.equal(out.user, undefined);
  assert.deepEqual(out.request, { url: 'https://x.test/p' });
  assert.equal(out.exception.values[0].value, `YouTube 400 for ${REDACTED}`);
  assert.deepEqual(out.extra.list, [REDACTED]);
  // The original is not mutated.
  assert.ok(event.user);
});

test('scrubBreadcrumb strips fetch URLs, bodies and console output', () => {
  const fetchCrumb = scrubBreadcrumb({
    category: 'fetch',
    data: { url: 'https://www.googleapis.com/youtube/v3/search?key=abc', method: 'GET', status_code: 200, request_body: 'secret' },
  });
  assert.deepEqual(fetchCrumb?.data, { url: 'https://www.googleapis.com/youtube/v3/search', method: 'GET', status_code: 200 });
  assert.equal(scrubBreadcrumb({ category: 'console', message: 'prompt text' }), null);
  assert.deepEqual(scrubBreadcrumb({ category: 'navigation', message: 'ok' }), { category: 'navigation', message: 'ok' });
});
