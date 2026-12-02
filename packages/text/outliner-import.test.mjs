import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromOutliner, looksLikeOutliner } from './index.js';

const t = (value) => ({ type: 'text', value });
const ID = '6489c0a2-1111-4222-8333-444455556666';

const PAGE = [
  'title:: Garden plan',
  'tags:: [[gardening]], #spring',
  'alias:: Beds',
  '',
  '- # Beds',
  '- Plant the beds early.',
  '\t- Tomatoes',
  '\t- Beans',
  '\t\t- Runner beans',
  '- The soil is ready.',
  `  id:: ${ID}`,
  '  collapsed:: true',
  `- See ((${ID})) before digging.`,
  '- TODO Buy seeds',
  '- DONE Order compost',
  '- Read [[Companion planting]] first.',
  '- ```js',
  '  plant();',
  '  ```',
  '',
].join('\n');

test('a Logseq page imports as a doc: properties as title and meta, a heading, paragraphs, a nested list, an id and a #link to it, a checklist and a wikilink', () => {
  assert.equal(looksLikeOutliner(PAGE), true);
  const { doc, notices } = fromOutliner(PAGE);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Garden plan');
  assert.deepEqual(doc.meta, { tags: ['gardening', 'spring'], aliases: ['Beds'] });
  const [heading, plant, list, soil, see, todo, read, code, ...rest] = doc.blocks;
  assert.deepEqual(rest, []);
  assert.equal(heading.type, 'heading');
  assert.equal(heading.level, 1);
  assert.deepEqual(heading.content, [t('Beds')]);
  assert.deepEqual(plant, { type: 'paragraph', content: [t('Plant the beds early.')] });
  assert.deepEqual(list, {
    type: 'list',
    ordered: false,
    items: [[t('Tomatoes')], { content: [t('Beans')], children: [{ type: 'list', ordered: false, items: [[t('Runner beans')]] }] }],
  });
  // id:: is the block's id, and collapsed:: is dropped.
  assert.deepEqual(soil, { type: 'paragraph', id: ID, content: [t('The soil is ready.')] });
  assert.deepEqual(see, { type: 'paragraph', content: [t('See '), { type: 'link', href: `#${ID}`, children: [t('The soil is ready.')] }, t(' before digging.')] });
  assert.deepEqual(todo, { type: 'list', ordered: false, task: true, items: [{ content: [t('Buy seeds')], checked: false }, { content: [t('Order compost')], checked: true }] });
  assert.equal(read.type, 'paragraph');
  assert.deepEqual(read.content[1], { type: 'wikilink', target: 'Companion planting', children: [t('Companion planting')] });
  assert.equal(code.type, 'code');
  assert.equal(code.value, 'plant();');
  assert.equal(code.lang, 'js');
  assert.ok(validate({ blocks: doc.blocks }).ok);
});

test('heading:: makes a heading whose bullets follow it as blocks; #[[Long page]] is a wikilink, #tag a tag, Roam {{[[TODO]]}} a checklist item', () => {
  const page = [
    '- Soil',
    '  heading:: true',
    '\t- Dig it over.',
    '- About #[[Long page]] and #compost',
    '- {{[[TODO]]}} Water',
  ].join('\n');
  const { doc } = fromOutliner(page);
  assert.deepEqual(doc.blocks[0], { type: 'heading', level: 2, content: [t('Soil')] });
  assert.deepEqual(doc.blocks[1], { type: 'paragraph', content: [t('Dig it over.')] });
  assert.deepEqual(doc.blocks[2].content.filter((n) => n.type !== 'text'), [
    { type: 'wikilink', target: 'Long page', children: [t('Long page')] },
    { type: 'tag', name: 'compost' },
  ]);
  assert.deepEqual(doc.blocks[3], { type: 'list', ordered: false, task: true, items: [{ content: [t('Water')], checked: false }] });
});

test('a ((ref)) to a bullet that became a list item keeps its words, as no block holds its id', () => {
  const page = ['- Top', `\t- Inner words`, `\t  id:: ${ID}`, `- See ((${ID}))`].join('\n');
  const { doc } = fromOutliner(page);
  assert.deepEqual(doc.blocks[2], { type: 'paragraph', content: [t('See Inner words')] });
});

test('plain Markdown lists and front matter do not look like an outliner page', () => {
  assert.equal(looksLikeOutliner('- one\n- two\n\t- three\n'), false);
  assert.equal(looksLikeOutliner('---\ntitle: x\n---\n- a:: b\n'), false);
  assert.equal(looksLikeOutliner('# Notes\n\nSome words.\n'), false);
  assert.equal(looksLikeOutliner('- a\n  id:: abcdef12\n- b\n'), true);
});
