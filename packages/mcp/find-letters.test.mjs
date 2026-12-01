import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const para = (value, id) => ({ ...(id ? { id } : {}), type: 'paragraph', content: [{ type: 'text', value }] });
const found = async (doc, text) => (await callTool({}, 'find', { doc, text })).structuredContent.matches;

test('blabaer finds Blåbær, and the snippet keeps the letters', async () => {
  const doc = { blocks: [para('Blåbær syltetøy', 'jam'), para('Tea')] };
  assert.deepEqual(await found(doc, 'blabaer'), [{ id: 'jam', type: 'paragraph', path: '/blocks/0', snippet: 'Blåbær syltetøy', section: null }]);
  assert.deepEqual((await found(doc, 'BLÅBÆR SYLTETOY')).map((m) => m.id), ['jam']);
});

test('strasse finds Straße and lodz finds Łódź', async () => {
  const doc = { blocks: [para('Große Straße', 'street'), para('Łódź', 'city'), para('Þing in Đakovo', 'thing')] };
  assert.deepEqual((await found(doc, 'strasse')).map((m) => m.snippet), ['Große Straße']);
  assert.deepEqual((await found(doc, 'lodz')).map((m) => m.snippet), ['Łódź']);
  assert.deepEqual((await found(doc, 'thing in dakovo')).map((m) => m.id), ['thing']);
});

test('oe alone finds Œuvre and shoe, both', async () => {
  const doc = { blocks: [para('Œuvre', 'art'), para('A shoe', 'shoe'), para('Bread')] };
  assert.deepEqual((await found(doc, 'oe')).map((m) => m.id), ['art', 'shoe']);
});

test('a long block is cut around a hit whose letter folds to two, in its own text', async () => {
  const doc = { blocks: [para(`${'a'.repeat(100)} Blåbær ${'b'.repeat(100)}`)] };
  const want = `${'a'.repeat(36)} Blåbær ${'b'.repeat(36)}`;
  assert.equal((await found(doc, 'blabaer'))[0].snippet, want);
});
