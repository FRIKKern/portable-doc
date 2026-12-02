// A Logseq or Roam page imports by its outline, not as one deep list: top-level bullets as
// paragraphs and headings, nested bullets as lists, key:: lines as title and meta, id:: and
// ((uuid)) as a block id and a #link to it, TODO/DONE as a checklist (outliner-import.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { convert } from '../cli/commands/import.js';
import { looksLikeOutliner, readOutliner } from './index.js';

const t = (value) => ({ type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content });
const wiki = (target) => ({ type: 'wikilink', target, children: [t(target)] });
const UUID = '6571a2b3-1c2d-4e5f-8a9b-0c1d2e3f4a5b';

const PAGE = [
  'title:: Garden plan',
  'tags:: planning, [[Spring]]',
  '',
  '- # Beds',
  '- Dig the beds before the frost.',
  `  id:: ${UUID}`,
  '- Seeds to buy',
  '\t- Carrots',
  '\t- Beans',
  '- TODO Order compost',
  '- DONE Fix the fence',
  `- As said in ((${UUID})), see [[Tools]].`,
  '  collapsed:: true',
].join('\n');

test('a Logseq page imports as a doc: title and meta.tags, a heading, paragraphs, a nested list, the id and a #link to it, a checklist and a wikilink', () => {
  const { blocks, front } = readOutliner(PAGE);
  assert.deepEqual(validate({ blocks }), { ok: true });
  assert.deepEqual(front, { lines: 2, keys: { title: 'Garden plan', tags: ['planning', 'Spring'] } });
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, content: [t('Beds')] },
    { type: 'paragraph', id: UUID, content: [t('Dig the beds before the frost.')] },
    para(t('Seeds to buy')),
    { type: 'list', ordered: false, items: [[t('Carrots')], [t('Beans')]] },
    { type: 'list', ordered: false, task: true, items: [{ content: [t('Order compost')], checked: false }, { content: [t('Fix the fence')], checked: true }] },
    para(t('As said in '), { type: 'link', href: `#${UUID}`, children: [t('Dig the beds before the frost.')] }, t(', see '), wiki('Tools'), t('.')),
  ]);
  // The import command finds the page by its key:: lines and puts them on the doc.
  const { doc } = convert(PAGE);
  assert.equal(doc.title, 'Garden plan');
  assert.deepEqual(doc.meta, { tags: ['planning', 'Spring'] });
  assert.deepEqual(doc.blocks, blocks);
});

test("a first bullet of key:: lines is the page's keys; a heading's children read as blocks, #[[...]] as a wikilink or tag, a fence bullet as code", () => {
  const page = [
    '- title:: Pre',
    '  alias:: P1, [[P2]]',
    '- ## Notes',
    '\t- First note #[[Long page]] and #[[short]]',
    '\t- ```js',
    '\t  let a = 1;',
    '\t  ```',
    '- Ref to ((abcdef12-0000)) stays as written',
  ].join('\n');
  const { blocks, front } = readOutliner(page);
  assert.deepEqual(validate({ blocks }), { ok: true });
  assert.deepEqual(front.keys, { title: 'Pre', aliases: ['P1', 'P2'] });
  assert.deepEqual(blocks, [
    { type: 'heading', level: 2, content: [t('Notes')] },
    para(t('First note '), wiki('Long page'), t(' and '), { type: 'tag', name: 'short' }),
    { type: 'code', value: 'let a = 1;', lang: 'js' },
    para(t('Ref to ((abcdef12-0000)) stays as written')),
  ]);
});

test('looksLikeOutliner: key:: lines or marked bullets say yes; plain Markdown lists and notes say no', () => {
  assert.equal(looksLikeOutliner(PAGE), true);
  assert.equal(looksLikeOutliner('- one\n\t- two\n- three'), true);
  assert.equal(looksLikeOutliner('- [[A]]\n- [[B]]\n  - c'), false);
  assert.equal(looksLikeOutliner('# Title\n\nSome text.\n\n- a\n- b'), false);
  assert.equal(looksLikeOutliner(''), false);
});
