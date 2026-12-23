// The Changes tab's Compare with…: the editor's doc against a second doc opened or pasted, shown as
// portable-doc diff --html shows the changes. compareWith and secondDoc are the plain functions the tab draws.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { diffDocs } from '../packages/cli/diff-core.js';
import { countsLine, docSection } from '../packages/cli/diff-sections.js';
import { bundlePlayground } from './playground/build.mjs';
import { compareWith, secondDoc } from './playground/compare.js';
import { MAX_DOC_BYTES } from './playground/share.js';

const MINE = {
  title: 'Harbour notes',
  blocks: [
    { type: 'heading', id: 'h', level: 1, text: 'Harbour notes' },
    { type: 'paragraph', id: 'p', text: 'The tide turns at noon.' },
  ],
};
const COPY = {
  title: 'Harbour notes',
  blocks: [
    { type: 'heading', id: 'h', level: 1, text: 'Harbour notes' },
    { type: 'paragraph', id: 'p', text: 'The tide turns at one.' },
    { type: 'heading', id: 'k', level: 2, text: 'Moorings' },
  ],
};
const other = { doc: COPY, name: 'copy.json' };

test('a changed word and an added heading show as diff-core finds them, as diff --html draws them', () => {
  const shown = compareWith(MINE, other);
  const result = diffDocs({ blocks: MINE.blocks, rest: { title: MINE.title } }, { blocks: COPY.blocks, rest: { title: COPY.title } });
  assert.deepEqual(result.summary, { added: 1, removed: 0, moved: 0, changed: 1, doc: false });
  assert.equal(shown.summary, countsLine(result.summary));
  assert.equal(shown.summary, '1 added, 1 changed');
  assert.equal(shown.title, 'this doc → copy.json');
  const a = { blocks: MINE.blocks, rest: { title: MINE.title } };
  const b = { blocks: COPY.blocks, rest: { title: COPY.title } };
  assert.equal(shown.html, docSection({ title: shown.title, counts: shown.summary, result, a, b }));
  assert.match(shown.html, /<del>noon\.<\/del><ins>one\.<\/ins>/);
  assert.match(shown.html, /<article class="added">[\s\S]*<ins>Moorings<\/ins>/);
});

test('Swap turns the comparison round: added becomes removed, and the changed word the other way', () => {
  const shown = compareWith(MINE, other, true);
  assert.equal(shown.summary, '1 removed, 1 changed');
  assert.equal(shown.title, 'copy.json → this doc');
  assert.match(shown.html, /<del>one\.<\/del><ins>noon\.<\/ins>/);
  assert.match(shown.html, /<article class="removed">[\s\S]*<del>Moorings<\/del>/);
});

test('the same doc on both sides has nothing to list, and the comparison does not touch either doc', () => {
  const before = JSON.stringify(COPY);
  assert.deepEqual(compareWith(structuredClone(COPY), other), { note: 'No changes: this doc and copy.json are the same.' });
  assert.equal(JSON.stringify(COPY), before);
  assert.deepEqual(compareWith(42, other), { note: 'Nothing to compare: the editor does not hold a doc.' });
});

test('a Markdown file is imported first, by its ending, as Open file imports it', () => {
  const made = secondDoc('# Harbour notes\n\nThe tide turns at one.\n', 'copy.md');
  assert.equal(made.name, 'copy.md');
  assert.deepEqual(made.doc.blocks.map((b) => b.type), ['heading', 'paragraph']);
  // The editor's doc as the same Markdown, one word apart: the paragraphs pair by their words, as diff pairs them.
  const mine = secondDoc('# Harbour notes\n\nThe tide turns at noon.\n', 'mine.md').doc;
  const shown = compareWith(mine, made);
  assert.equal(shown.summary, '1 changed');
  assert.match(shown.html, /<del>noon\.<\/del><ins>one\.<\/ins>/);
});

test('pasted text is JSON when it starts with { or [, else Markdown', () => {
  assert.deepEqual(secondDoc(JSON.stringify(COPY)), { doc: COPY, name: 'the pasted doc' });
  const md = secondDoc('Just a line.');
  assert.equal(md.name, 'the pasted doc');
  assert.deepEqual(md.doc.blocks.map((b) => b.type), ['paragraph']);
});

test('a second doc is refused over the size limit, when only the command line opens it, and when it is not a doc', () => {
  assert.match(secondDoc('a'.repeat(MAX_DOC_BYTES + 1), 'big.md').error, /^big\.md is too big to compare \(over \d+(\.\d+)? MB\)$/);
  assert.match(secondDoc('PK', 'copy.docx').error, /only the command line opens/);
  assert.equal(secondDoc('{"title": "no blocks"}').error, 'the pasted doc is not a doc: it has no blocks');
  assert.match(secondDoc('{ "blocks": nope', 'copy.json').error, /^copy\.json is not JSON: /);
});

test('the compare code imports no Node built-in, and the playground bundle builds with it', () => {
  for (const file of ['packages/cli/diff-sections.js', 'packages/cli/shown.js', 'scripts/playground/compare.js']) {
    const source = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /from\s+['"]node:|\bBuffer\b|\bprocess\./, file);
  }
  // A browser build cannot resolve a node: import, so the bundle building at all is the proof.
  assert.ok(bundlePlayground().toString('utf8').includes('Compare with'));
});
