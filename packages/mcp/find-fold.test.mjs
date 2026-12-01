import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const para = (value, id) => ({ ...(id ? { id } : {}), type: 'paragraph', content: [{ type: 'text', value }] });
const found = async (doc, text) => (await callTool({}, 'find', { doc, text })).structuredContent.matches;

test('cafe finds Café, and the snippet keeps the accent', async () => {
  const doc = { blocks: [para('Café au lait', 'drink'), para('Tea')] };
  assert.deepEqual(await found(doc, 'cafe'), [{ id: 'drink', type: 'paragraph', path: '/blocks/0', snippet: 'Café au lait', section: null }]);
  // Typed with the accent, or the doc holding e plus a combining accent, finds it the same way.
  assert.deepEqual((await found(doc, 'CAFÉ')).map((m) => m.id), ['drink']);
  assert.deepEqual((await found({ blocks: [para('Café noir')] }, 'café'))[0].snippet, 'Café noir');
});

test("don't finds don’t, and dashes read as -", async () => {
  const doc = { blocks: [para('We don’t sail – not in “fog”.', 'rule')] };
  assert.deepEqual((await found(doc, "don't sail - not")).map((m) => m.snippet), ['We don’t sail – not in “fog”.']);
  assert.deepEqual((await found(doc, '"fog"')).map((m) => m.id), ['rule']);
  assert.deepEqual((await found(doc, 'don’t')).map((m) => m.id), ['rule']);
});

test('naive finds naïve nested in a callout, with its pointer', async () => {
  const doc = { blocks: [{ type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Note' }], slots: { body: [para('A naïve plan.', 'plan')] } }] };
  const hit = (await found(doc, 'naive')).find((m) => m.id === 'plan');
  assert.deepEqual(hit, { id: 'plan', type: 'paragraph', path: '/blocks/0/slots/body/0', snippet: 'A naïve plan.', section: null });
});

test('a long block is cut around the hit at the same place, in its own text', async () => {
  const doc = { blocks: [para(`${'a'.repeat(100)} Café ${'b'.repeat(100)}`)] };
  const want = `${'a'.repeat(37)} Café ${'b'.repeat(37)}`;
  assert.equal((await found(doc, 'cafe'))[0].snippet, want);
  assert.equal((await found(doc, 'Café'))[0].snippet, want);
});

test('words that fold to nothing find nothing', async () => {
  assert.deepEqual(await found({ blocks: [para('Café')] }, '́'), []);
});
