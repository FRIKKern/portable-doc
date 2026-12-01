import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { mirrorIn, mirrorOut } from '../examples/markdown-mirror/src/mirror.mjs';

// The Markdown mirror example's two ways, run against the workspace package so the example cannot
// rot. Importing it writes nothing: only `npm run out` and `npm run in` there write files.

const root = new URL('../examples/markdown-mirror/', import.meta.url);
const docsDir = new URL('docs/', root);
const samples = fs.readdirSync(docsDir).filter((f) => f.endsWith('.json')).sort();
const read = (f) => JSON.parse(fs.readFileSync(new URL(f, docsDir), 'utf8'));

test('each sample doc comes back from its mirror with the same title, meta and blocks, and loses nothing', () => {
  assert.deepEqual(samples, ['guide.json', 'notes.json']);
  for (const f of samples) {
    const doc = read(f);
    const { markdown, lost } = mirrorOut(doc);
    assert.deepEqual(lost, [], f);
    assert.ok(markdown.startsWith(`---\ntitle: ${doc.title}\n`), `${f}: ${markdown}`);
    assert.deepEqual(mirrorIn(markdown), doc, f);
  }
});

test('a word changed in the Markdown arrives in the doc', () => {
  const doc = read('guide.json');
  const { markdown } = mirrorOut(doc);
  assert.ok(markdown.includes('Add the package'), markdown);
  const back = mirrorIn(markdown.replace('Add the package', 'Add the module'));
  const want = JSON.parse(JSON.stringify(doc).replace('Add the package', 'Add the module'));
  assert.deepEqual(back, want);
});

test('a block round-trip cannot keep is listed in lost by its path, and the rest still comes back', () => {
  const image = { type: 'image', src: 'https://example.com/a.png', alt: 'A' };
  const kept = { type: 'paragraph', content: [{ type: 'text', value: 'Kept.' }] };
  const { markdown, lost } = mirrorOut({ title: 'With an image', blocks: [kept, image] });
  assert.deepEqual(lost.map((l) => [l.path, l.type, l.reason]), [['/blocks/1', 'image', 'type']]);
  const back = mirrorIn(markdown);
  assert.equal(back.title, 'With an image');
  assert.deepEqual(back.blocks[0], kept);
});

test('importing the module writes nothing', async () => {
  const list = () => fs.readdirSync(root, { recursive: true }).sort();
  const before = list();
  await import('../examples/markdown-mirror/src/mirror.mjs?fresh');
  assert.deepEqual(list(), before);
});
