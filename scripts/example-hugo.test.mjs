import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { buildContent, readDocs, toHugo } from '../examples/hugo/src/build.mjs';

// The Hugo example's content build, run against the workspace package so the example cannot rot.
// Importing it writes nothing: only `npm start` in examples/hugo writes content/.

const docsDir = new URL('../examples/hugo/docs/', import.meta.url);

test('a doc with a title and two headings opens with front matter and ends each heading in its anchor', () => {
  const md = toHugo({
    title: 'Guide',
    blocks: [
      { type: 'heading', level: 2, text: 'Install' },
      { type: 'paragraph', text: 'Body.' },
      { type: 'heading', level: 2, id: 'setup', text: 'Set it up' },
    ],
  });
  assert.ok(md.startsWith('+++\ntitle = "Guide"\n+++\n'), md);
  assert.match(md, /^## Install \{#install\}$/m);
  assert.match(md, /^## Set it up \{#setup\}$/m);
});

test('a doc with no title or meta gets no front matter', () => {
  assert.equal(toHugo({ blocks: [{ type: 'heading', level: 2, text: 'Install' }] }), '## Install {#install}\n');
  assert.equal(toHugo([{ type: 'paragraph', text: 'Body.' }]), 'Body.\n');
});

test('the two sample docs become content/a.md and content/b.md, and their links name anchors the other writes', () => {
  const files = buildContent(readDocs(docsDir));
  assert.deepEqual(files.map((f) => f.file), ['content/a.md', 'content/b.md']);
  const [a, b] = files.map((f) => f.text);
  for (const text of [a, b]) assert.match(text, /^\+\+\+\ntitle = "/);
  assert.match(a, /\(\.\.\/b\/#options\)/);
  assert.match(b, /^## Options \{#options\}$/m);
  assert.match(b, /\(\.\.\/a\/#first-doc\)/);
  assert.match(a, /^## Write a first doc \{#first-doc\}$/m);
});

test('a figure, a YouTube video, a callout and a link to another doc are Hugo shortcodes', () => {
  const md = toHugo([
    { type: 'figure', caption: 'The map', child: { type: 'image', src: './map.png', alt: 'A map' } },
    { type: 'video', src: 'https://www.youtube.com/watch?v=abc123' },
    { type: 'callout', tone: 'warning', content: [{ type: 'text', value: 'Back up first.' }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'Next', marks: [{ type: 'link', href: './b.json' }] }] },
  ]);
  assert.equal(md, '{{< figure src="./map.png" alt="A map" caption="The map" >}}\n\n{{< youtube abc123 >}}\n\n{{< notice warning >}}\n\nBack up first.\n\n{{< /notice >}}\n\n[Next]({{< ref "b.md" >}})\n');
});

test('importing the module writes nothing', async () => {
  const content = new URL('../examples/hugo/content/', import.meta.url);
  const list = () => (fs.existsSync(content) ? fs.readdirSync(content, { recursive: true }).sort() : null);
  const before = list();
  await import('../examples/hugo/src/build.mjs?fresh');
  assert.deepEqual(list(), before);
});
