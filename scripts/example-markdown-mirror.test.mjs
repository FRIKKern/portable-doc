import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { mirrorIn, mirrorOut } from '../examples/markdown-mirror/src/mirror.mjs';

// The Markdown mirror example's two ways, run against the workspace package so the example cannot rot.
// Importing it writes nothing: only `npm run out` and `npm run in` in examples/markdown-mirror write.

const dir = new URL('../examples/markdown-mirror/', import.meta.url);
const docsDir = new URL('docs/', dir);
const samples = fs.readdirSync(docsDir).filter((f) => f.endsWith('.json')).sort();
const read = (file) => JSON.parse(fs.readFileSync(new URL(file, docsDir), 'utf8'));

test('each sample doc goes out as Markdown and comes back in with the same title, meta and blocks', () => {
  assert.deepEqual(samples, ['guide.json', 'notes.json']);
  for (const file of samples) {
    const doc = read(file);
    const { markdown, lost } = mirrorOut(doc);
    assert.deepEqual(lost, [], file);
    assert.ok(markdown.startsWith(`---\ntitle: ${doc.title}\n`), markdown);
    const back = mirrorIn(markdown);
    assert.deepEqual(back.notices, [], file);
    assert.equal(back.doc.title, doc.title, file);
    assert.deepEqual(back.doc.blocks, doc.blocks, file);
    assert.deepEqual(back.doc, doc, file);
  }
});

test('a word changed in the Markdown arrives in the doc', () => {
  const doc = read('notes.json');
  const { markdown } = mirrorOut(doc);
  assert.match(markdown, /^Each option has a default\.$/m);
  const back = mirrorIn(markdown.replace('has a default.', 'has a fallback.')).doc;
  assert.deepEqual(back.blocks[1], { type: 'paragraph', content: [{ type: 'text', value: 'Each option has a fallback.' }] });
  assert.deepEqual(back.blocks.filter((_, i) => i !== 1), doc.blocks.filter((_, i) => i !== 1));
});

test('a block round-trip Markdown cannot keep is listed in lost by its path', () => {
  const unsafe = { type: 'paragraph', content: [{ type: 'link', href: 'javascript:alert(1)', children: [{ type: 'text', value: 'bad' }] }] };
  const { lost } = mirrorOut({ title: 'Kept', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Fine.' }] }, unsafe] });
  assert.deepEqual(lost, [{ path: '/blocks/1', id: null, type: 'paragraph', reason: 'address' }]);
});

test('importing the module writes nothing', async () => {
  const state = () => ({
    mirror: fs.existsSync(new URL('mirror/', dir)) ? fs.readdirSync(new URL('mirror/', dir)).sort() : null,
    docs: samples.map((f) => fs.readFileSync(new URL(f, docsDir), 'utf8')),
    files: fs.readdirSync(docsDir).sort(),
  });
  const before = state();
  await import('../examples/markdown-mirror/src/mirror.mjs?fresh');
  assert.deepEqual(state(), before);
});
