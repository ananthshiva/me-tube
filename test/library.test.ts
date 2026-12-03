/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Video } from '../src/youtube/types';

// The library module imports AsyncStorage; only its pure list helpers are tested here.
const v = (id: string) => ({ id }) as Video;
const ids = (l: Video[]) => l.map((x) => x.id);

test('queue list operations', async () => {
  const { ops } = await import('../src/library');
  let q: Video[] = [];
  q = ops.append(q, v('a'), 10);
  q = ops.append(q, v('b'), 10);
  q = ops.append(q, v('a'), 10); // no duplicates
  assert.deepEqual(ids(q), ['a', 'b']);
  q = ops.prepend(q, v('c'), 10); // play next
  assert.deepEqual(ids(q), ['c', 'a', 'b']);
  q = ops.prepend(q, v('b'), 10); // moves to the front
  assert.deepEqual(ids(q), ['b', 'c', 'a']);
  q = ops.move(q, 'a', -1);
  assert.deepEqual(ids(q), ['b', 'a', 'c']);
  assert.deepEqual(ids(ops.move(q, 'b', -1)), ['b', 'a', 'c']); // already first
  assert.deepEqual(ids(ops.remove(q, 'a')), ['b', 'c']);
  assert.deepEqual(ids(ops.append(['x', 'y'].map(v), v('z'), 2)), ['y', 'z']); // cap keeps newest
});
