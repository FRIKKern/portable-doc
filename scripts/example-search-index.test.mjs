import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { headingAnchors } from '@portable-doc/react';
import { buildIndex, search } from '../examples/search-index/src/index.mjs';

// The search index example: one record per heading section with the anchor the rendered page
// writes, and word search over them. Importing it writes nothing: only `npm start` there writes.

const example = new URL('../examples/search-index/', import.meta.url);
const docsDir = new URL('docs/', example);
const files = fs.readdirSync(docsDir).filter((f) => f.endsWith('.json')).sort();
const docs = files.map((file) => ({ file, doc: JSON.parse(fs.readFileSync(new URL(file, docsDir), 'utf8')) }));
const index = buildIndex(docs);

test('the samples give one record per heading section, each anchor the one headingAnchors gives', () => {
  assert.deepEqual(files, ['guide.json', 'notes.json']);
  for (const { file, doc } of docs) {
    const records = index.filter((r) => r.file === file);
    const anchors = headingAnchors(doc);
    assert.deepEqual(records.map((r) => [r.heading, r.anchor]), anchors.map((a) => [a.text, a.id]), file);
    for (const r of records) {
      assert.equal(r.href, `${file.replace('.json', '.html')}#${r.anchor}`);
      assert.ok(r.text.length > 0, `${r.href} has text`);
    }
  }
  assert.ok(index.find((r) => r.anchor === 'install').text.includes('npm install @portable-doc/text'));
});

test("'install node' ranks the install section first, with its link and a snippet holding the words", () => {
  const found = search(index, 'install node');
  assert.ok(found.length >= 2, 'the publish section matches too');
  assert.equal(found[0].href, 'guide.html#install');
  assert.equal(found[0].heading, 'Install');
  assert.match(found[0].snippet, /Install/);
  assert.match(found[0].snippet, /Node/);
  assert.ok(found[0].hits > found[1].hits);
  assert.equal(found[1].href, 'guide.html#publish');
});

test('a word in no doc gives [], and so does a search with no words', () => {
  assert.deepEqual(search(index, 'zebra'), []);
  assert.deepEqual(search(index, 'install zebra'), []);
  assert.deepEqual(search(index, '  -- '), []);
});

test('case and accents fold, both ways', () => {
  const hrefs = (q) => search(index, q).map((m) => m.href);
  assert.deepEqual(hrefs('cafe resume'), ['notes.html#what-changed']);
  assert.deepEqual(hrefs('CAFÉ Résumé'), ['notes.html#what-changed']);
  assert.deepEqual(hrefs('INSTALL'), hrefs('install'));
});

test('importing the module writes nothing', async () => {
  const list = () => fs.readdirSync(example, { recursive: true }).sort();
  const before = list();
  await import('../examples/search-index/src/index.mjs?fresh');
  assert.deepEqual(list(), before);
});
