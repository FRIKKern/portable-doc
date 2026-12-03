// The playground Markdown tab's flavor picker: every flavor toMarkdown takes, each one's text as
// toMarkdown writes it, the download named for it, and the choice kept and carried in a share link.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MARKDOWN_FLAVORS, toMarkdown } from '@portable-doc/text';
import { FLAVOR_KEY, flavoredOf, flavorsOf, splitFlavor, storedFlavor, storeFlavor, withFlavor } from './playground/markdown-flavor.js';
import { copyOf, downloadOf } from './playground/outputs.js';
import { splitSettings, withSettings } from './playground/settings.js';

const doc = {
  title: 'Guide',
  blocks: [
    { type: 'heading', level: 2, text: 'Setup' },
    { type: 'callout', tone: 'warning', title: 'Careful', text: 'Back up first.' },
  ],
};

test('the picker lists readable Markdown, then every flavor toMarkdown takes, the seven site forms among them', () => {
  const names = flavorsOf().map(([name]) => name);
  assert.deepEqual(names, ['', ...MARKDOWN_FLAVORS]);
  for (const name of ['github', 'gitlab', 'mkdocs', 'docusaurus', 'obsidian', 'hugo', 'myst']) assert.ok(names.includes(name), name);
  assert.deepEqual(flavorsOf().slice(0, 4), [['', 'Readable'], ['github', 'GitHub'], ['gitlab', 'GitLab'], ['mkdocs', 'MkDocs']]);
  // A flavor added to the list is a choice with no other edit, its name as its label.
  assert.deepEqual(flavorsOf(['github', 'newsite']).at(-1), ['newsite', 'newsite']);
  // Every one writes without a TypeError.
  for (const name of MARKDOWN_FLAVORS) assert.equal(typeof toMarkdown(doc, { flavor: name }), 'string', name);
});

test('choosing a flavor gives the text toMarkdown writes for it; github, mkdocs and docusaurus are their callouts', () => {
  for (const name of MARKDOWN_FLAVORS) assert.equal(flavoredOf(doc, name), toMarkdown(doc, { flavor: name }), name);
  const mkdocs = flavoredOf(doc, 'mkdocs');
  assert.equal(mkdocs, toMarkdown(doc, { callouts: 'mkdocs' }));
  assert.match(mkdocs, /^!!! warning "Careful"\n {4}Back up first\.$/m);
  assert.equal(flavoredOf(doc, 'github'), toMarkdown(doc, { callouts: 'github' }));
  assert.equal(flavoredOf(doc, 'docusaurus'), toMarkdown(doc, { callouts: 'docusaurus' }));
  assert.notEqual(flavoredOf(doc, 'hugo'), flavoredOf(doc, 'mkdocs'));
  assert.throws(() => toMarkdown(doc, { flavor: 'mkdocs', callouts: 'github' }), /give callouts or flavor/);
  assert.throws(() => toMarkdown(doc, { flavor: 'mkdocs', mode: 'round-trip' }), /round-trip mode cannot take flavor: 'mkdocs'/);
  assert.throws(() => toMarkdown(doc, { flavor: 'wiki' }), /flavor must be 'github', 'gitlab', .* or 'jekyll'/);
});

test('the download carries the flavor in its name; copy copies the flavored text', () => {
  const markdown = flavoredOf(doc, 'mkdocs');
  const view = { markdown, flavor: 'mkdocs' };
  assert.deepEqual(downloadOf('markdown', view, '{}', undefined, doc), { name: 'guide.mkdocs.md', type: 'text/markdown;charset=utf-8', text: markdown });
  assert.equal(downloadOf('markdown', { markdown: '# Guide\n' }, '{}', undefined, doc).name, 'guide.md', 'readable Markdown keeps the plain name');
  assert.equal(downloadOf('text', { text: 'Guide\n', flavor: 'mkdocs' }, '{}', undefined, doc).name, 'guide.txt', 'only the Markdown tab takes the flavor');
  assert.deepEqual(copyOf('markdown', view, '{}'), { label: 'Markdown', text: markdown });
});

test('the share link round-trips the choice, beside the settings, and drops one that names no flavor', () => {
  const doc = '#doc=json.eyJibG9ja3MiOltdfQ';
  assert.equal(withFlavor(doc, ''), doc, 'readable Markdown adds nothing');
  assert.deepEqual(splitFlavor(withFlavor(doc, 'mkdocs')), { hash: doc, flavor: 'mkdocs' });
  assert.deepEqual(splitFlavor(doc), { hash: doc, flavor: null });
  const settings = '{"lint":{"maxWords":10}}';
  const both = withFlavor(withSettings(doc, settings), 'docusaurus');
  const { hash, flavor } = splitFlavor(both);
  assert.equal(flavor, 'docusaurus');
  assert.equal(hash, withSettings(doc, settings));
  assert.equal(splitSettings(hash).hash, doc);
  assert.deepEqual(splitFlavor(`${doc}&flavor=nope`), { hash: doc, flavor: null });
  assert.deepEqual(splitFlavor('#example=intro&flavor=hugo'), { hash: '#example=intro', flavor: 'hugo' });
});

test('the choice is kept per browser; readable Markdown, a bad value or a refusing store keeps nothing', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  assert.equal(storedFlavor(storage), '');
  storeFlavor(storage, 'obsidian');
  assert.equal(store.get(FLAVOR_KEY), 'obsidian');
  assert.equal(storedFlavor(storage), 'obsidian');
  storeFlavor(storage, '');
  assert.equal(store.has(FLAVOR_KEY), false);
  store.set(FLAVOR_KEY, 'nope');
  assert.equal(storedFlavor(storage), '');
  const refusing = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); }, removeItem: () => {} };
  assert.equal(storedFlavor(refusing), '');
  assert.doesNotThrow(() => storeFlavor(refusing, 'hugo'));
  assert.equal(storedFlavor(null), '');
});
