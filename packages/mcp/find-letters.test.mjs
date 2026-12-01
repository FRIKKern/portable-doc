import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const para = (value, id) => ({ ...(id ? { id } : {}), type: 'paragraph', content: [{ type: 'text', value }] });
const found = async (doc, text) => (await callTool({}, 'find', { doc, text })).structuredContent.matches;

test('blabaer finds Blåbær, and the snippet keeps the letters', async () => {
  const doc = { blocks: [para('Blåbærsyltetøy på brødskiva', 'jam'), para('Bread')] };
  assert.deepEqual(await found(doc, 'blabaer'), [{ id: 'jam', type: 'paragraph', path: '/blocks/0', snippet: 'Blåbærsyltetøy på brødskiva' }]);
  assert.deepEqual((await found(doc, 'syltetoy pa brod')).map((m) => m.id), ['jam']);
  // Typed with the letters themselves, it still finds them.
  assert.deepEqual((await found(doc, 'BLÅBÆR')).map((m) => m.id), ['jam']);
});

test('strasse finds Straße, and lodz finds Łódź', async () => {
  const doc = { blocks: [para('Hauptstraße 5', 'street'), para('Łódź, Poland', 'city'), para('Þorgeir and Đorđe', 'names')] };
  assert.deepEqual((await found(doc, 'strasse')).map((m) => m.id), ['street']);
  assert.deepEqual((await found(doc, 'lodz')).map((m) => m.id), ['city']);
  assert.deepEqual((await found(doc, 'thorgeir and dorde')).map((m) => m.id), ['names']);
});

test('oe finds Œuvre and shoe, both', async () => {
  const doc = { blocks: [para('Œuvre complète', 'art'), para('One shoe', 'shoe')] };
  assert.deepEqual((await found(doc, 'oe')).map((m) => m.id), ['art', 'shoe']);
});

test('a long block is cut around a hit whose letters fold to two, in its own text', async () => {
  const doc = { blocks: [para(`${'a'.repeat(100)} Straße ${'b'.repeat(100)}`)] };
  const want = `${'a'.repeat(36)} Straße ${'b'.repeat(36)}`;
  assert.equal((await found(doc, 'strasse'))[0].snippet, want);
});
