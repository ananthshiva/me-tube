/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anchorRefined, needsRebuild } from '../src/agent/anchor';
import { EMPTY_PROFILE, Profile } from '../src/agent/types';

const history: Profile = {
  ...EMPTY_PROFILE,
  summary: 'You want history documentaries and stories.',
  queries: ['roman empire history', 'world war 2 stories', 'ancient egypt facts'],
  core: ['roman empire history', 'world war 2 stories', 'ancient egypt facts'],
  favoriteChannels: ['Kings and Generals'],
  builtFor: 'history documentaries',
};

test('a profile saved by an older version, or for another description, is rebuilt', () => {
  assert.equal(needsRebuild({ ...history, builtFor: undefined }, 'history documentaries'), true);
  assert.equal(needsRebuild(history, 'medieval castles'), true);
  assert.equal(needsRebuild(history, '  History Documentaries '), false);
  // The default mood has no description: its profile comes only from chat.
  assert.equal(needsRebuild({ ...EMPTY_PROFILE }, ''), false);
});

test('refining from reactions cannot replace a mood’s core searches', () => {
  // The AI, fed reactions to AI/Tech videos, tries to turn History into a tech feed.
  const drifted: Profile = {
    ...history,
    queries: ['chatgpt tips', 'ai tools 2026', 'tech news', 'gadget reviews', 'coding tricks'],
    favoriteChannels: ['Fireship', 'MKBHD'],
  };
  const out = anchorRefined(history, drifted, [{ channelTitle: 'Fireship', action: 'watch' }]);
  for (const q of history.core!) assert.ok(out.queries.includes(q), `kept ${q}`);
  // Learned searches never outnumber the core ones.
  assert.ok(out.queries.length - history.core!.length <= history.core!.length);
  // Channels it was never shown liking in this mood are dropped.
  assert.deepEqual(out.favoriteChannels, []);
  assert.equal(out.builtFor, 'history documentaries');
});

test('channels earned in the mood, and learned searches that fit, are kept', () => {
  const refined: Profile = { ...history, queries: [...history.queries, 'byzantine empire history'], favoriteChannels: ['Kings and Generals', 'Historia Civilis'] };
  const out = anchorRefined(history, refined, [{ channelTitle: 'Historia Civilis', action: 'like' }]);
  assert.ok(out.queries.includes('byzantine empire history'));
  assert.deepEqual(out.favoriteChannels, ['Kings and Generals', 'Historia Civilis']);
});
