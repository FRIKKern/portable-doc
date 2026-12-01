import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { apply, extract, resolve } from '../examples/translate/src/catalog.mjs';

// The translation example's two steps, run against the workspace validate package so the example
// cannot rot. Importing it writes nothing: only `npm run extract` and `npm run apply` write.

const example = new URL('../examples/translate/', import.meta.url);
const read = (f) => JSON.parse(fs.readFileSync(new URL(`docs/${f}`, example), 'utf8'));
const sample = read('guide.json');
const catalog = read('guide.strings.json');
const ids = (doc) => JSON.stringify(doc.blocks, (k, v) => (k === 'id' || typeof v !== 'string' ? v : undefined));

test('extract lists each heading, paragraph, list item, alt and caption text with a pointer that resolves to it', () => {
  const strings = extract(sample);
  for (const [pointer, { source }] of Object.entries(strings)) assert.equal(resolve(sample, pointer), source, pointer);
  const sources = Object.values(strings).map((e) => e.source);
  for (const words of ['Before you start', 'Bring a ', 'warm coat', 'A map of the trail.', 'A valley under snow', 'The view from the top.']) assert.ok(sources.includes(words), words);
  assert.ok(!sources.includes('npm run extract'), 'code is not a reader text');
  assert.ok(!sources.includes('intro'), 'ids are not reader texts');
  assert.deepEqual(Object.keys(strings), Object.keys(catalog), 'the sample catalog matches a fresh extract');
});

test('apply with the sample catalog gives the Norwegian words, the same ids and block count, meta.lang nb, and validates', () => {
  const { doc, missing, stale } = apply(sample, catalog, 'nb');
  assert.deepEqual([missing, stale], [[], []]);
  for (const [pointer, entry] of Object.entries(catalog)) assert.equal(resolve(doc, pointer), entry.nb, pointer);
  assert.equal(doc.blocks[0].content[0].value, 'Før du begynner');
  assert.equal(doc.blocks.length, sample.blocks.length);
  assert.equal(ids(doc), ids(sample));
  assert.equal(doc.meta.lang, 'nb');
  assert.deepEqual(validate(doc), { ok: true });
  assert.equal(sample.blocks[0].content[0].value, 'Before you start', 'the source doc is not changed');
});

test('a missing target keeps the source words and is reported; a changed source is reported and left alone', () => {
  const partial = structuredClone(catalog);
  delete partial['/blocks/1/content/1/children/0/value'].nb;
  partial['/blocks/2/items/0/content/0/value'].source = 'An old line.';
  const { doc, missing, stale } = apply(sample, partial, 'nb');
  assert.deepEqual(missing, ['/blocks/1/content/1/children/0/value']);
  assert.deepEqual(stale, ['/blocks/2/items/0/content/0/value']);
  assert.equal(resolve(doc, '/blocks/1/content/1/children/0/value'), 'warm coat');
  assert.equal(resolve(doc, '/blocks/2/items/0/content/0/value'), 'A map of the trail.');
  assert.equal(resolve(doc, '/blocks/1/content/0/value'), 'Ta med en ');
});

test('importing the module writes nothing', async () => {
  const list = () => fs.readdirSync(example, { recursive: true }).sort();
  const before = list();
  await import('../examples/translate/src/catalog.mjs?fresh');
  assert.deepEqual(list(), before);
});
