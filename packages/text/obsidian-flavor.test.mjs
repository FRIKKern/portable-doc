// toMarkdown's flavor 'obsidian': a vault imported and written back gives its notes again, with
// callouts, wikilinks, embeds, #tags, linked ^ids and $$ maths in Obsidian's own forms.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown, toMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content });
const OBS = { flavor: 'obsidian' };
// Whitespace aside: each run of it as one space.
const flat = (s) => s.replace(/\s+/g, ' ').trim();

const VAULT = {
  'Plan.md': '# Plan\n\nThe gist of the plan. ^summary\n\n> [!tip]- Folded tip\n>\n> Hidden until opened.\n\nSee [[Notes#Setup]] and #project/alpha for more.\n\n![[diagram.png|300]]\n\n$$\nE = mc^2\n$$\n',
  'Notes.md': '## Setup\n\nRead [[Plan#^summary|the summary]] first.\n\n> [!note] Keep the folder synced.\n',
  'Index.md': '#project/alpha starts at [[Plan]] and [[Notes#Setup|setup]].\n\n![[Plan]]\n',
};

test('a three-note vault imports and writes back with flavor obsidian as its own notes', () => {
  const docs = Object.fromEntries(Object.entries(VAULT).map(([file, md]) => [file, { blocks: fromMarkdown(md) }]));
  for (const [file, doc] of Object.entries(docs)) assert.deepEqual(validate(doc), { ok: true }, file);
  // The ids other notes link to, as a folder export gathers them.
  const linked = [...JSON.stringify(docs).matchAll(/#\^([A-Za-z0-9-]+)"/g)].map((m) => m[1]);
  assert.deepEqual(linked, ['summary']);
  for (const [file, md] of Object.entries(VAULT)) {
    const out = toMarkdown(docs[file], { ...OBS, blockIds: linked });
    assert.equal(flat(out), flat(md), `${file}:\n${out}`);
    assert.deepEqual(fromMarkdown(out), docs[file].blocks, file);
  }
});

test('a block id is written only when a link names it, or with blockIds always; a list item takes one too', () => {
  const blocks = [{ type: 'paragraph', id: 'summary', content: [t('The gist.')] }, { type: 'paragraph', id: 'other', content: [t('More.')] }];
  assert.equal(toMarkdown(blocks, OBS), 'The gist.\n\nMore.\n');
  assert.equal(toMarkdown([...blocks, para({ type: 'wikilink', target: '#^summary', children: [t('above')] })], OBS), 'The gist. ^summary\n\nMore.\n\n[[#^summary|above]]\n');
  assert.equal(toMarkdown(blocks, { ...OBS, blockIds: 'always' }), 'The gist. ^summary\n\nMore. ^other\n');
  const list = [{ type: 'list', items: [{ id: 'first', content: [t('First')] }, { id: 'not an id', content: [t('Second')] }] }];
  assert.equal(toMarkdown(list, { ...OBS, blockIds: 'always' }), '- First ^first\n- Second\n');
  // Readable Markdown without the flavor writes no ids.
  assert.equal(toMarkdown(blocks), 'The gist.\n\nMore.\n');
});

test('a relative link to a doc is a wikilink to its note; a web address stays a link', () => {
  const doc = [para(
    t('See '), { type: 'link', href: './Plan.json#^summary', children: [t('the gist')] },
    t(', '), { type: 'link', href: 'Notes.json', children: [t('Notes')] },
    t(' and '), { type: 'link', href: 'https://example.com/a.json', children: [t('the site')] }, t('.'),
  )];
  assert.equal(toMarkdown(doc, OBS), 'See [[Plan#^summary|the gist]], [[Notes]] and [the site](https://example.com/a.json).\n');
});

test('callouts take their fold sign and title; equations are dollar maths', () => {
  const callout = { type: 'callout', tone: 'warning', title: 'Mind the gap', collapsible: true, content: [t('Step back.')] };
  assert.equal(toMarkdown([callout], OBS), '> [!warning]+ Mind the gap\n>\n> Step back.\n');
  assert.equal(toMarkdown([{ type: 'callout', tone: 'danger', content: [t('Stop.')] }], OBS), '> [!danger] Stop.\n');
  assert.equal(toMarkdown([{ type: 'equation', tex: 'x^2', display: true }], OBS), '$$\nx^2\n$$\n');
  assert.equal(toMarkdown([{ type: 'equation', tex: 'x^2' }], OBS), '$x^2$\n');
});

test('import reads a $$ block or $$tex$$ line as a display equation; one never closed stays words', () => {
  assert.deepEqual(fromMarkdown('$$\nE = mc^2\n$$'), [{ type: 'equation', tex: 'E = mc^2', display: true }]);
  assert.deepEqual(fromMarkdown('$$x^2$$'), [{ type: 'equation', tex: 'x^2', display: true }]);
  assert.equal(fromMarkdown('$$ is a lot')[0].type, 'paragraph');
  assert.equal(fromMarkdown('$$\nno close')[0].type, 'paragraph');
});

test('any other flavor, blockIds without it, and callouts, resolveWikilink or round-trip with it are TypeErrors', () => {
  assert.throws(() => toMarkdown([], { flavor: 'bear' }), TypeError);
  assert.throws(() => toMarkdown([], { blockIds: 'always' }), TypeError);
  assert.throws(() => toMarkdown([], { ...OBS, blockIds: 3 }), TypeError);
  assert.throws(() => toMarkdown([], { ...OBS, callouts: 'github' }), TypeError);
  assert.throws(() => toMarkdown([], { ...OBS, resolveWikilink: () => null }), TypeError);
  assert.throws(() => toMarkdown([], { ...OBS, mode: 'round-trip' }), TypeError);
});
