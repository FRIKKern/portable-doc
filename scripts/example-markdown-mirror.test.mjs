import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { mirrorIn, mirrorOut } from '../examples/markdown-mirror/src/mirror.mjs';

// The Markdown mirror example's two ways, run against the workspace package so the example cannot
// rot. Importing it writes nothing: only `npm run out` and `npm run in` in the example write.

const example = new URL('../examples/markdown-mirror/', import.meta.url);
const docsDir = new URL('docs/', example);
const samples = fs.readdirSync(docsDir).filter((f) => f.endsWith('.json')).sort();
const sample = (f) => JSON.parse(fs.readFileSync(new URL(f, docsDir), 'utf8'));

test('each sample doc goes out to Markdown and comes back with the same title, meta and blocks, nothing lost', () => {
  assert.deepEqual(samples, ['guide.json', 'notes.json']);
  for (const f of samples) {
    const doc = sample(f);
    const { markdown, lost } = mirrorOut(doc);
    assert.deepEqual(lost, [], f);
    assert.ok(markdown.startsWith(`---\ntitle: ${doc.title}\n`), `${f}: ${markdown}`);
    assert.deepEqual(mirrorIn(markdown), doc, f);
  }
});

test('a word changed in the Markdown arrives in the doc', () => {
  const doc = sample('guide.json');
  const { markdown } = mirrorOut(doc);
  assert.ok(markdown.includes('Add the package to your project.'), markdown);
  const back = mirrorIn(markdown.replace('your project', 'your app'));
  assert.deepEqual(back.blocks[1], { type: 'paragraph', content: [{ type: 'text', value: 'Add the package to your app.' }] });
  assert.deepEqual({ ...back, blocks: back.blocks.filter((_, i) => i !== 1) }, { ...doc, blocks: doc.blocks.filter((_, i) => i !== 1) });
});

test('a block round-trip mode cannot keep is listed in lost by its path and type', () => {
  const unsafe = { type: 'paragraph', content: [{ type: 'link', href: 'javascript:alert(1)', children: [{ type: 'text', value: 'bad' }] }] };
  const { lost } = mirrorOut({ title: 'T', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'kept' }] }, unsafe] });
  assert.deepEqual(lost.map((l) => [l.path, l.type]), [['/blocks/1', 'paragraph']]);
});

test('importing the module writes nothing', async () => {
  const list = () => fs.readdirSync(example, { recursive: true }).sort();
  const before = list();
  await import('../examples/markdown-mirror/src/mirror.mjs?fresh');
  assert.deepEqual(list(), before);
});
