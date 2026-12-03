// The playground's Citations setting (scripts/playground/citations.js): with a references doc, the
// doc's [@key] citations go through the pass render --cite runs (citeDoc, bundled, not copied) before
// the preview and every output tab; a key the references doc has not is a Check tab row with its
// closest key; off leaves the doc as it is; the style rides in the share link.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { renderPortableDocument } from '@portable-doc/react';
import { checkTabOf } from './playground/check.js';
import { citedOf, citeRows, citeStateOf, referencesOf, splitCite, withCite } from './playground/citations.js';
import { outputsOf, splitFlavor, withFlavor } from './playground/outputs.js';
import { blocksOf } from './playground/parse.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const t = (value) => ({ type: 'text', value });
const refs = {
  title: 'References',
  blocks: [
    { id: 'knuth1984', type: 'paragraph', content: [t('Knuth (1984). Literate programming.')] },
    { id: 'lamport1994', type: 'paragraph', content: [t('Lamport (1994). LaTeX.')] },
  ],
};
const doc = { title: 'Notes', blocks: [{ type: 'paragraph', content: [t('As shown '), { type: 'code', value: '[@knuth1984]' }, t('.')] }] };
const references = referencesOf(JSON.stringify(refs));
// A paragraph's words, each link as its words.
const words = (block) => block.content.map((n) => n.value ?? n.children.map((c) => c.value).join('')).join('');

test('numeric: [@key] is [1] in the preview and the Markdown tab, with References appended', () => {
  const shown = citedOf(doc, { style: 'numeric', references });
  assert.equal(words(shown.blocks[0]), 'As shown [1].');
  assert.deepEqual(shown.blocks.slice(1).map((b) => b.type), ['heading', 'paragraph']);
  const html = renderPortableDocument(blocksOf(shown), { headingIds: true });
  assert.match(html, /href="#ref-knuth1984"[^>]*>(?:<[^>]+>)*1</);
  assert.match(html, />References</);
  assert.doesNotMatch(html, /\[@knuth1984\]/);
  const { markdown, roundTrip } = outputsOf(shown, doc);
  assert.match(markdown, /\\\[\[1\]\(#ref-knuth1984\)\\\]/);
  assert.match(markdown, /^## References$/m);
  assert.match(markdown, /1\\?\] Knuth \\?\(1984\\?\)\\?\. Literate programming/);
  assert.match(roundTrip.markdown, /`\[@knuth1984\]`/, 'round-trip Markdown keeps the doc as typed');
  assert.deepEqual(doc.blocks[0].content[1], { type: 'code', value: '[@knuth1984]' }, 'the doc is not changed');
});

test('author-year gives (Knuth 1984)', () => {
  const shown = citedOf(doc, { style: 'author-year', references });
  assert.equal(words(shown.blocks[0]), 'As shown (Knuth 1984).');
  assert.match(outputsOf(shown).markdown, /\[Knuth 1984\]\(#ref-knuth1984\)/);
  assert.equal(citeStateOf({ style: 'author-year', references }).state, 'applied');
});

test('an unknown key is a Check tab row with its closest key, in its section', () => {
  const typo = { blocks: [{ type: 'heading', level: 2, content: [t('Sources')] }, { type: 'paragraph', content: [t('See '), { type: 'code', value: '[@knuth1985]' }] }] };
  const cite = { style: 'numeric', references };
  const rows = checkTabOf(typo, undefined, {}, cite).rows.filter((r) => r.check === 'cite');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].rule, 'citation-missing');
  assert.equal(rows[0].path, '/blocks/1/content');
  assert.equal(rows[0].section, 'Sources');
  assert.match(rows[0].message, /\[@knuth1985\] is not in the references doc.*did you mean \[@knuth1984\]\?/);
  assert.equal(checkTabOf(typo.blocks, undefined, {}, cite).rows.find((r) => r.check === 'cite').path, '/1/content', 'a bare array gives /N paths');
  assert.equal(words(citedOf(typo, cite).blocks[1]), 'See [@knuth1985]', 'the citation stays as written');
});

test('off, or no references doc, leaves the doc as it is and adds no rows', () => {
  assert.equal(citedOf(doc, { style: '', references }), doc);
  assert.equal(citedOf(doc, { style: 'numeric', references: null }), doc);
  assert.deepEqual(citeRows(doc, { style: '', references }), []);
  assert.equal(citeStateOf({ style: '', references }).state, 'off');
  assert.equal(citeStateOf({ style: 'numeric', references: null }).state, 'none');
  const broken = referencesOf('{ "blocks": [');
  assert.match(broken.error, /not JSON/);
  assert.equal(citedOf(doc, { style: 'numeric', references: broken }), doc);
  assert.equal(citeStateOf({ style: 'numeric', references: broken }).state, 'error');
});

test('the references doc comes from the folder: the one the settings name, else the one titled References', () => {
  const folder = { docs: [{ path: 'notes.json', text: JSON.stringify(doc) }, { path: 'other.json', text: JSON.stringify({ blocks: [] }) }, { path: 'refs/library.json', text: JSON.stringify(refs) }] };
  assert.equal(referencesOf('', folder).from, 'refs/library.json');
  assert.equal(referencesOf('', folder, { references: './other.json' }).from, 'other.json');
  assert.equal(referencesOf(JSON.stringify(refs), folder).from, 'pasted');
  assert.equal(referencesOf('', { docs: [folder.docs[0]] }), null);
});

test('the style rides in the share link, after the flavour', () => {
  const hash = withCite(withFlavor('#doc=abc', 'mkdocs'), 'author-year');
  assert.deepEqual(splitCite(hash), { hash: '#doc=abc&flavor=mkdocs', cite: 'author-year' });
  assert.equal(splitFlavor(splitCite(hash).hash).flavor, 'mkdocs');
  assert.equal(withCite('#doc=abc', ''), '#doc=abc');
  assert.deepEqual(splitCite('#doc=abc'), { hash: '#doc=abc', cite: null });
  assert.equal(splitCite('#doc=abc&cite=apa').cite, '');
});

test('the setting bundles for the browser with render --cite\'s own pass and no node: import', () => {
  const { metafile, outputFiles } = buildSync({
    absWorkingDir: root,
    entryPoints: ['scripts/playground/settings-pane.jsx'],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    jsx: 'automatic',
    external: ['react', 'react/jsx-runtime'],
    metafile: true,
    write: false,
    logLevel: 'silent',
  });
  const inputs = Object.keys(metafile.inputs);
  for (const file of ['packages/text/citations.js', 'scripts/playground/citations.js']) assert.ok(inputs.includes(file), `${file} is bundled, not copied`);
  assert.deepEqual(inputs.filter((file) => file.startsWith('node:')), []);
  assert.doesNotMatch(Buffer.from(outputFiles[0].contents).toString('utf8'), /\bfrom\s*["']node:/);
});
