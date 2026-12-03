// The playground Markdown tab's flavour picker: it lists every flavour toMarkdown writes (from
// @portable-doc/text's MARKDOWN_FLAVORS), shows that flavour's Markdown, names the download for it,
// rides in a share link beside the settings and is kept for the next visit.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MARKDOWN_FLAVORS, toMarkdown } from '@portable-doc/text';
import { downloadOf, flavorChoicesOf, flavoredFile, flavoredMarkdownOf, markdownWithAnchors, outputsOf, splitFlavor, storedFlavor, storeFlavor, withFlavor } from './playground/outputs.js';
import { splitSettings, withSettings } from './playground/settings.js';

const doc = {
  title: 'Guide',
  blocks: [
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'Setup' }] },
    { type: 'callout', tone: 'tip', title: 'Before you start', content: [{ type: 'text', value: 'Read this first.' }] },
  ],
};

test('the picker lists Readable, then every flavour toMarkdown accepts, the seven the sites use among them', () => {
  const names = flavorChoicesOf().map(([name]) => name);
  assert.deepEqual(names, ['', ...MARKDOWN_FLAVORS.map((f) => f.name)]);
  for (const name of ['github', 'gitlab', 'mkdocs', 'docusaurus', 'obsidian', 'hugo', 'myst']) assert.ok(names.includes(name), name);
  for (const f of MARKDOWN_FLAVORS) assert.doesNotThrow(() => toMarkdown(doc, f.options), f.name);
  assert.deepEqual(flavorChoicesOf([{ name: 'new', label: 'New' }]), [['', 'Readable'], ['new', 'New']]);
});

test('choosing mkdocs gives the text toMarkdown writes with the mkdocs options, front matter first', () => {
  const mkdocs = MARKDOWN_FLAVORS.find((f) => f.name === 'mkdocs');
  assert.deepEqual(mkdocs.options, { callouts: 'mkdocs' });
  const written = flavoredMarkdownOf(doc, 'mkdocs');
  assert.equal(written, toMarkdown(doc, { frontMatter: true, callouts: 'mkdocs' }));
  assert.match(written, /^---\ntitle: Guide\n---\n/);
  assert.match(written, /^!!! tip "Before you start"$/m);
  assert.equal(flavoredMarkdownOf(doc, 'myst'), toMarkdown(doc, { frontMatter: true, flavor: 'myst' }));
  assert.match(flavoredMarkdownOf(doc, 'hugo'), /^\+\+\+\ntitle = "Guide"\n\+\+\+\n/, 'a Hugo page keeps its TOML front matter');
});

test('Readable, or a name that is no flavour, is the readable Markdown; heading anchors add to any flavour', () => {
  assert.equal(flavoredMarkdownOf(doc, ''), outputsOf(doc).markdown);
  assert.equal(flavoredMarkdownOf(doc, 'pelican'), outputsOf(doc).markdown);
  assert.equal(flavoredMarkdownOf(doc, '', true), markdownWithAnchors(doc));
  assert.match(flavoredMarkdownOf(doc, 'github', true), /^## Setup \{#setup\}$/m);
});

test('the Markdown download carries the flavour in its name', () => {
  const markdown = flavoredMarkdownOf(doc, 'mkdocs');
  const file = flavoredFile(downloadOf('markdown', { markdown }, '{}', 'paper-surface.css', doc), 'mkdocs');
  assert.deepEqual(file, { name: 'guide.mkdocs.md', type: 'text/markdown;charset=utf-8', text: markdown });
  assert.equal(flavoredFile(downloadOf('markdown', { markdown }, '{}', 'paper-surface.css', doc), '').name, 'guide.md');
  assert.equal(flavoredFile(null, 'mkdocs'), null);
});

test('the share link round-trips the choice, beside the settings, and drops a name that is no flavour', () => {
  const settings = '{ "lint": { "maxWords": 30 } }';
  const start = '#doc=j.eyJibG9ja3MiOltdfQ';
  const hash = withFlavor(withSettings(start, settings), 'docusaurus');
  const back = splitFlavor(hash);
  assert.equal(back.flavor, 'docusaurus');
  assert.equal(back.hash, withSettings(start, settings));
  assert.equal(splitSettings(back.hash).hash, start);
  assert.deepEqual(splitFlavor(withFlavor(start, '')), { hash: start, flavor: '' });
  assert.deepEqual(splitFlavor(`${start}&flavor=pelican`), { hash: start, flavor: '' });
});

test('the choice is kept for the next visit; Readable forgets it, and a refusing store keeps nothing', () => {
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  assert.equal(storedFlavor(storage), '');
  storeFlavor(storage, 'obsidian');
  assert.equal(storedFlavor(storage), 'obsidian');
  storeFlavor(storage, '');
  assert.equal(storedFlavor(storage), '');
  const refusing = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); }, removeItem: () => {} };
  assert.doesNotThrow(() => storeFlavor(refusing, 'hugo'));
  assert.equal(storedFlavor(refusing), '');
});
