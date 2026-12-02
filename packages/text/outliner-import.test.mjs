// Logseq and Roam pages import as their outline (outliner-import.js): top-level bullets as
// paragraphs and headings, nested ones as lists, TODO and DONE as a checklist, leading key:: lines
// as title and meta, id:: as the block id with ((id)) a #link to it, page links as wikilinks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { convert } from '../cli/commands/import.js';
import { readMarkdown } from './index.js';
import { isOutliner } from './outliner-import.js';

const t = (value) => ({ type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content });
const UUID = '6507e5b2-1c3d-4e5f-8a9b-0c1d2e3f4a5b';

const PAGE = [
  'title:: Garden plan',
  'tags:: gardening, [[Spring work]]',
  '',
  '- # Beds',
  '- The north bed gets morning sun.',
  `  id:: ${UUID}`,
  '\t- Tomatoes',
  '\t- Beans',
  `- See ((${UUID})) before planting.`,
  '- TODO Buy seeds',
  '- DONE Turn the soil',
  '- Notes on [[Compost]]',
].join('\n');

test('a Logseq page imports as a doc with title and meta.tags, a heading, paragraphs, a nested list, the id and a #link to it, a checklist and a wikilink', () => {
  const { doc, notices } = convert(PAGE);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Garden plan');
  assert.deepEqual(doc.meta, { tags: ['gardening', 'Spring work'] });
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: [t('Beds')] },
    { type: 'paragraph', id: UUID, content: [t('The north bed gets morning sun.')] },
    { type: 'list', ordered: false, items: [[t('Tomatoes')], [t('Beans')]] },
    para(t('See '), { type: 'link', href: `#${UUID}`, children: [t('The north bed gets morning sun.')] }, t(' before planting.')),
    { type: 'list', ordered: false, task: true, items: [{ content: [t('Buy seeds')], checked: false }, { content: [t('Turn the soil')], checked: true }] },
    para(t('Notes on '), { type: 'wikilink', target: 'Compost', children: [t('Compost')] }),
  ]);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(readMarkdown(PAGE).front, { lines: 2, keys: { title: 'Garden plan', tags: ['gardening', 'Spring work'] } });
});

test('#[[Long page]] is a wikilink, #tag a tag, collapsed:: goes, alias:: is meta.aliases and a fence in a bullet is a code block', () => {
  const page = ['alias:: Plot, [[Veg patch]]', '- Filed under #[[Long page]] and #garden', '  collapsed:: true', '\t- child', '- ```sh', '  npm start', '  ```'].join('\n');
  const { doc } = convert(page);
  assert.deepEqual(doc.meta, { aliases: ['Plot', 'Veg patch'] });
  assert.deepEqual(doc.blocks.slice(0, 2), [
    para(t('Filed under '), { type: 'wikilink', target: 'Long page', children: [t('Long page')] }, t(' and '), { type: 'tag', name: 'garden' }),
    { type: 'list', ordered: false, items: [[t('child')]] },
  ]);
  assert.equal(doc.blocks.length, 3);
  assert.equal(doc.blocks[2].type, 'code');
  assert.equal(doc.blocks[2].lang, 'sh');
  assert.equal(doc.blocks[2].value.trimEnd(), 'npm start');
});

test('a plain Markdown list stays a list; { outliner: true } forces the outline and { outliner: false } never reads one', () => {
  assert.equal(isOutliner('- a\n- b\n- c'), false);
  assert.equal(isOutliner(PAGE), true);
  assert.deepEqual(readMarkdown('- a\n- b').blocks, [{ type: 'list', ordered: false, items: [[t('a')], [t('b')]] }]);
  assert.deepEqual(readMarkdown('- a\n- b', { outliner: true }).blocks, [para(t('a')), para(t('b'))]);
  assert.equal(convert('- a\n- b', false, false, true).doc.blocks.length, 2);
  assert.equal(isOutliner('- one\n- two ((abcdef123))'), true);
  const kept = readMarkdown('- one\n- two ((abcdef123))', { outliner: false });
  assert.equal(kept.blocks.length, 1);
  assert.equal(kept.blocks[0].type, 'list');
  assert.equal(kept.front, undefined);
});

test('a ((ref)) to a block of another page stays as written; one to a list item is its words', () => {
  const page = ['- # Refs', '- Top', '\t- Deep thought here', `\t  id:: ${UUID}`, `- See ((${UUID})) and ((abcdef123))`].join('\n');
  const { blocks } = readMarkdown(page);
  assert.deepEqual(blocks.at(-1), para(t('See Deep thought here and ((abcdef123))')));
});
