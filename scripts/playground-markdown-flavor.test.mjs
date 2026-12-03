// The playground Markdown tab's flavour picker: every flavour toMarkdown writes, from its one
// exported list; the tab's text in a flavour is toMarkdown's in it; the .md Download is named for
// it; and the choice is kept per browser and rides in the share link.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MARKDOWN_FLAVORS, toMarkdown } from '@portable-doc/text';
import { downloadOf, FLAVOR_KEY, flavorChoicesOf, flavoredMarkdownOf, flavorNameOf, outputsOf, splitFlavor, storedFlavor, storeFlavor, withFlavor } from './playground/outputs.js';
import { splitSettings, withSettings } from './playground/settings.js';

const doc = {
  title: 'Guide',
  blocks: [
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'Setup' }] },
    { type: 'callout', tone: 'success', title: 'Before you start', content: [{ type: 'text', value: 'Back up first.' }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'One.' }] },
  ],
};

test('the picker lists readable Markdown, then every flavour toMarkdown accepts', () => {
  const names = flavorChoicesOf().map(([name]) => name);
  assert.deepEqual(names, ['', ...MARKDOWN_FLAVORS.map((f) => f.name)]);
  assert.deepEqual(names.slice(1).sort(), ['docusaurus', 'github', 'hugo', 'mkdocs', 'myst', 'obsidian']);
  for (const [name, label] of flavorChoicesOf()) assert.ok(label && label !== name, `${name || 'readable'} has a label`);
  // Each flavour is one toMarkdown takes: its options write without a TypeError.
  for (const f of MARKDOWN_FLAVORS) assert.equal(typeof toMarkdown(doc, f.options), 'string', f.name);
});

test('a flavour added to the list is in the picker with no other edit', () => {
  const more = [...MARKDOWN_FLAVORS, { name: 'next', label: 'Next', options: {} }];
  assert.deepEqual(flavorChoicesOf(more).at(-1), ['next', 'Next']);
  assert.equal(flavorNameOf('next', more), 'next');
});

test('choosing mkdocs gives the text toMarkdown writes for mkdocs callouts, front matter first', () => {
  const text = flavoredMarkdownOf(doc, 'mkdocs');
  assert.equal(text, toMarkdown(doc, { callouts: 'mkdocs', frontMatter: true }));
  assert.match(text, /^---\ntitle: Guide\n---\n/);
  assert.match(text, /^!!! tip "Before you start"$/m);
});

test('each flavour is its own options, readable is the tab as it was, and a Hugo page keeps its +++ front matter', () => {
  assert.equal(flavoredMarkdownOf(doc, ''), outputsOf(doc).markdown);
  assert.equal(flavoredMarkdownOf(doc, 'gone'), outputsOf(doc).markdown, 'a name no longer a flavour shows readable Markdown');
  assert.equal(flavoredMarkdownOf(doc, 'myst'), toMarkdown(doc, { flavor: 'myst', frontMatter: true }));
  assert.match(flavoredMarkdownOf(doc, 'hugo'), /^\+\+\+\ntitle = "Guide"\n\+\+\+\n/);
  assert.equal(flavoredMarkdownOf(doc, 'github', true), toMarkdown(doc, { callouts: 'github', frontMatter: true, headingIds: true }), 'Heading anchors still apply');
});

test('Download on the Markdown tab names the file for its flavour', () => {
  const markdown = flavoredMarkdownOf(doc, 'mkdocs');
  assert.deepEqual(downloadOf('markdown', { markdown }, '{}', 'paper-surface.css', doc, undefined, 'mkdocs'), { name: 'guide.mkdocs.md', type: 'text/markdown;charset=utf-8', text: markdown });
  assert.equal(downloadOf('markdown', { markdown }, '{}', 'paper-surface.css', doc).name, 'guide.md', 'readable Markdown stays guide.md');
  assert.equal(downloadOf('markdown', { markdown }, '{}', 'paper-surface.css', doc, undefined, '../x').name, 'guide.md', 'a name that is no flavour is not put in the file name');
  assert.equal(downloadOf('text', { text: 'x' }, '{}', 'paper-surface.css', doc, undefined, 'mkdocs').name, 'guide.txt', 'only the Markdown tab takes it');
});

test('the share link round-trips the choice, after the settings, and readable adds nothing', () => {
  const settings = '{ "lint": { "maxWords": 30 } }';
  const hash = withFlavor(withSettings('#doc=json.e30', settings), 'obsidian');
  assert.match(hash, /&flavor=obsidian$/);
  const { hash: rest, flavor } = splitFlavor(hash);
  assert.equal(flavor, 'obsidian');
  assert.deepEqual(splitSettings(rest), splitSettings(withSettings('#doc=json.e30', settings)));
  assert.equal(withFlavor('#doc=json.e30', ''), '#doc=json.e30');
  assert.deepEqual(splitFlavor('#example=guide'), { hash: '#example=guide', flavor: '' });
  assert.deepEqual(splitFlavor('#doc=json.e30&flavor=nope'), { hash: '#doc=json.e30', flavor: '' }, 'a link naming no flavour opens readable');
});

test('the choice is kept per browser; readable forgets it, and a refusing store changes nothing', () => {
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  assert.equal(storedFlavor(storage), '');
  storeFlavor(storage, 'docusaurus');
  assert.equal(kept.get(FLAVOR_KEY), 'docusaurus');
  assert.equal(storedFlavor(storage), 'docusaurus');
  storeFlavor(storage, '');
  assert.equal(kept.has(FLAVOR_KEY), false);
  kept.set(FLAVOR_KEY, 'gone');
  assert.equal(storedFlavor(storage), '');
  const refusing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); }, removeItem() { throw new Error('blocked'); } };
  assert.equal(storedFlavor(refusing), '');
  assert.doesNotThrow(() => storeFlavor(refusing, 'hugo'));
  assert.equal(storedFlavor(null), '');
});
