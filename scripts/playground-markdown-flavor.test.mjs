// The playground Markdown tab's Flavour picker: its choices are toMarkdown's flavours from the one
// list @portable-doc/text exports, each shows toMarkdown's text for it, the .md Download carries the
// flavour's name, and the choice rides in a share link and is kept per browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MARKDOWN_FLAVORS, toMarkdown } from '@portable-doc/text';
import { copyOf, downloadOf, flavorChoicesOf, flavoredMarkdownOf, knownFlavor, outputsOf, splitFlavor, storedFlavor, storeFlavor, withFlavor } from './playground/outputs.js';
import { splitSettings, withSettings } from './playground/settings.js';

const doc = {
  title: 'Guide',
  blocks: [
    { type: 'heading', level: 2, text: 'Setup' },
    { type: 'callout', tone: 'info', title: 'Before you start', content: [{ type: 'text', value: 'Read the notes.' }] },
    { type: 'paragraph', text: 'One.' },
  ],
};

test('the picker lists Readable, then every flavour toMarkdown accepts, from the exported list', () => {
  const names = flavorChoicesOf().map(([name]) => name);
  assert.deepEqual(names, ['', ...MARKDOWN_FLAVORS.map((f) => f.name)]);
  for (const name of ['github', 'gitlab', 'mkdocs', 'docusaurus', 'obsidian', 'hugo', 'myst']) assert.ok(names.includes(name), name);
  assert.equal(flavorChoicesOf()[0][1], 'Readable');
  // A flavour added to the list is a choice with no other edit.
  assert.deepEqual(flavorChoicesOf([...MARKDOWN_FLAVORS, { name: 'new', label: 'New', options: {} }]).at(-1), ['new', 'New']);
});

test('every flavour of the list is one toMarkdown writes, and none writes the readable text', () => {
  const readable = outputsOf(doc).markdown;
  for (const { name, options } of MARKDOWN_FLAVORS) {
    const text = flavoredMarkdownOf(doc, name);
    assert.equal(typeof text, 'string', name);
    assert.equal(text, toMarkdown(doc, { ...options, ...(options.flavor === 'hugo' ? {} : { frontMatter: true }) }), name);
    assert.notEqual(text, readable, `${name} writes its own callouts`);
  }
});

test('Readable is the tab as it was, and mkdocs is toMarkdown in mkdocs form', () => {
  assert.equal(flavoredMarkdownOf(doc, ''), outputsOf(doc).markdown);
  const mkdocs = flavoredMarkdownOf(doc, 'mkdocs');
  assert.equal(mkdocs, toMarkdown(doc, { callouts: 'mkdocs', frontMatter: true }));
  assert.match(mkdocs, /^!!! note "Before you start"$/m);
});

test('Heading anchors still apply in a flavour', () => {
  assert.equal(flavoredMarkdownOf(doc, 'github', { headingIds: true }), toMarkdown(doc, { callouts: 'github', frontMatter: true, headingIds: true }));
});

test('Download names the file with the flavour; Readable keeps the plain name; Copy takes the same text', () => {
  const markdown = flavoredMarkdownOf(doc, 'mkdocs');
  assert.deepEqual(downloadOf('markdown', { markdown, flavor: 'mkdocs' }, '{}', 'paper-surface.css', doc), { name: 'guide.mkdocs.md', type: 'text/markdown;charset=utf-8', text: markdown });
  assert.equal(downloadOf('markdown', { markdown: 'x\n', flavor: '' }, '{}', 'paper-surface.css', doc).name, 'guide.md');
  assert.equal(downloadOf('markdown', { markdown: 'x\n', flavor: '../evil' }, '{}', 'paper-surface.css', doc).name, 'guide.md');
  assert.equal(downloadOf('text', { text: 'x\n', flavor: 'mkdocs' }, '{}', 'paper-surface.css', doc).name, 'guide.txt');
  assert.equal(copyOf('markdown', { markdown, flavor: 'mkdocs' }, '{}').text, markdown);
});

test('the share link round-trips the choice, after the settings, and Readable adds nothing', () => {
  for (const { name } of MARKDOWN_FLAVORS) {
    assert.deepEqual(splitFlavor(withFlavor('#doc=json.e30', name)), { hash: '#doc=json.e30', flavor: name });
  }
  assert.equal(withFlavor('#doc=json.e30', ''), '#doc=json.e30');
  assert.deepEqual(splitFlavor('#doc=json.e30'), { hash: '#doc=json.e30', flavor: null });
  assert.deepEqual(splitFlavor('#doc=json.e30&flavor=nope'), { hash: '#doc=json.e30', flavor: '' });
  const settings = withSettings('#doc=json.e30', '{"lint":{"maxWords":30}}');
  const { hash, flavor } = splitFlavor(withFlavor(settings, 'hugo'));
  assert.equal(flavor, 'hugo');
  assert.equal(hash, settings);
  assert.notEqual(splitSettings(hash).field, null);
});

test('the choice is kept per browser; Readable, an unknown name or a refusing store keep nothing', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  assert.equal(storedFlavor(storage), '');
  storeFlavor(storage, 'obsidian');
  assert.equal(storedFlavor(storage), 'obsidian');
  storeFlavor(storage, '');
  assert.equal(storedFlavor(storage), '');
  store.set('portable-doc:playground-flavor', 'gone');
  assert.equal(storedFlavor(storage), '');
  const refusing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); }, removeItem() {} };
  assert.equal(storedFlavor(refusing), '');
  assert.doesNotThrow(() => storeFlavor(refusing, 'myst'));
  assert.equal(knownFlavor(undefined), '');
});
