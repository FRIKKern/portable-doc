import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const doc = { blocks: [{ type: 'heading', level: 2, content: [{ type: 'text', value: 'Installation' }] }, para('Run the installer, then open the settings.')] };
const reply = async (d, text) => (await callTool({}, 'find', { doc: d, text })).structuredContent;

test('a typo finds nothing and names the word the doc holds', async () => {
  const got = await reply(doc, 'instalation');
  assert.deepEqual(got.matches, []);
  assert.equal(got.near[0], 'installation');
});

test('words nothing in the doc is close to give no near', async () => {
  assert.deepEqual(await reply(doc, 'zzzz'), { matches: [] });
});

test('a hit gives no near', async () => {
  const got = await reply(doc, 'installer');
  assert.equal(got.matches.length, 1);
  assert.equal('near' in got, false);
});

test('near holds at most 3, closest first', async () => {
  const got = await reply({ blocks: [para('cast cats cab cap car can')] }, 'cax');
  assert.deepEqual(got, { matches: [], near: ['cab', 'cap', 'car'] });
});

test('a two-word typo is matched against two-word phrases, folded', async () => {
  const got = await reply({ blocks: [para('Open the Café menu now.')] }, 'cafe mneu');
  assert.deepEqual(got, { matches: [], near: ['cafe menu'] });
});
