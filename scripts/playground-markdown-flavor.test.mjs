// The playground Markdown tab's flavor picker: every flavor toMarkdown takes, its output as
// toMarkdown writes it, the download named for it, and the choice kept per browser and in a share link.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MARKDOWN_FLAVORS, toMarkdown } from '@portable-doc/text';
import { downloadOf, flavorChoicesOf, FLAVOR_KEY, markdownInFlavor, outputsOf, splitFlavor, storedFlavor, storeFlavor, withFlavor } from './playground/outputs.js';

const doc = {
  title: 'Guide',
  blocks: [
    { type: 'heading', level: 2, text: 'Setup' },
    { type: 'callout', tone: 'warning', title: 'Careful', content: [{ type: 'text', value: 'Back up first.' }] },
  ],
};

test('the picker lists Readable, then every flavor toMarkdown takes, each one toMarkdown accepts', () => {
  const choices = flavorChoicesOf();
  assert.deepEqual(choices[0], ['', 'Readable']);
  assert.deepEqual(choices.slice(1).map(([name]) => name), [...MARKDOWN_FLAVORS]);
  for (const name of ['github', 'gitlab', 'mkdocs', 'docusaurus', 'obsidian', 'hugo', 'myst']) assert.ok(MARKDOWN_FLAVORS.includes(name), name);
  for (const flavor of MARKDOWN_FLAVORS) assert.equal(typeof toMarkdown(doc, { flavor }), 'string', flavor);
  assert.deepEqual(flavorChoicesOf(['mkdocs', 'newsite']), [['', 'Readable'], ['mkdocs', 'MkDocs'], ['newsite', 'newsite']], 'a new flavor is a choice with no other edit');
});

test('choosing mkdocs gives toMarkdown in flavor mkdocs, its callouts as admonitions, with front matter', () => {
  const out = markdownInFlavor(doc, 'mkdocs');
  assert.equal(out, toMarkdown(doc, { frontMatter: true, flavor: 'mkdocs' }));
  assert.equal(toMarkdown(doc, { flavor: 'mkdocs' }), toMarkdown(doc, { callouts: 'mkdocs' }));
  assert.match(out, /^---\ntitle: Guide\n---\n/);
  assert.match(out, /^!!! warning "Careful"$/m);
  assert.equal(markdownInFlavor(doc, ''), outputsOf(doc).markdown, 'Readable is the tab\'s own Markdown');
  assert.equal(markdownInFlavor(doc, 'hugo'), toMarkdown(doc, { flavor: 'hugo' }), 'Hugo keeps its +++ front matter');
});

test('a callout flavor refuses callouts and round-trip mode as the others do', () => {
  assert.throws(() => toMarkdown(doc, { flavor: 'github', callouts: 'mkdocs' }), /give callouts or flavor/);
  assert.throws(() => toMarkdown(doc, { flavor: 'docusaurus', mode: 'round-trip' }), /round-trip mode cannot take flavor: 'docusaurus'/);
  assert.throws(() => toMarkdown(doc, { flavor: 'nope' }), /flavor must be one of 'github', 'gitlab'/);
});

test('the download carries the flavor in its name; Readable keeps guide.md', () => {
  const markdown = markdownInFlavor(doc, 'mkdocs');
  const file = downloadOf('markdown', { markdown, flavor: 'mkdocs' }, '', undefined, doc);
  assert.deepEqual([file.name, file.text], ['guide.mkdocs.md', markdown]);
  assert.equal(downloadOf('markdown', { markdown: 'x' }, '', undefined, doc).name, 'guide.md');
  assert.equal(downloadOf('text', { text: 'x', flavor: 'mkdocs' }, '', undefined, doc).name, 'guide.txt', 'only the Markdown tab takes it');
});

test('the share link round-trips the choice, before the settings field, and drops a flavor no one takes', () => {
  const hash = '#doc=json.eyJibG9ja3MiOltdfQ';
  for (const flavor of MARKDOWN_FLAVORS) assert.deepEqual(splitFlavor(withFlavor(hash, flavor)), { hash, flavor });
  assert.equal(withFlavor(hash, ''), hash);
  assert.deepEqual(splitFlavor(hash), { hash, flavor: '' });
  assert.deepEqual(splitFlavor(`${hash}&flavor=nope`), { hash, flavor: '' });
  assert.deepEqual(splitFlavor('#example=guide&flavor=myst'), { hash: '#example=guide', flavor: 'myst' });
});

test('the choice is kept per browser; Readable forgets it, a refusing store keeps nothing', () => {
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  assert.equal(storedFlavor(storage), '');
  storeFlavor(storage, 'obsidian');
  assert.equal(kept.get(FLAVOR_KEY), 'obsidian');
  assert.equal(storedFlavor(storage), 'obsidian');
  storeFlavor(storage, '');
  assert.equal(kept.has(FLAVOR_KEY), false);
  kept.set(FLAVOR_KEY, 'gone');
  assert.equal(storedFlavor(storage), '', 'a flavor no longer taken is Readable');
  const refusing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); }, removeItem() { throw new Error('blocked'); } };
  assert.equal(storedFlavor(refusing), '');
  assert.doesNotThrow(() => storeFlavor(refusing, 'hugo'));
});
