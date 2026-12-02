import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromOutliner, isOutliner } from './index.js';

const t = (value) => ({ type: 'text', value });
const ID = '6487a1b2-0000-4000-8000-000000000001';

test('a Logseq page imports as a doc: title and meta.tags, a heading, paragraphs, a nested list, a block id and a #link to it, a checklist, wikilinks and code', () => {
  const page = [
    'title:: Garden plan',
    'tags:: [[garden]], planning',
    'alias:: Beds',
    '',
    '- # Beds',
    '- Dig the north bed first.',
    '\t- Remove stones',
    '\t- Add compost',
    '\t\t- Two barrows',
    '- The soil test came back fine.',
    `  id:: ${ID}`,
    '  collapsed:: true',
    `- See ((${ID})) before planting [[Seeds]] and #[[Spring list]].`,
    '- TODO Buy seeds',
    '- DONE Order compost',
    '- ```js',
    '  plant(4)',
    '  ```',
    '',
  ].join('\n');
  assert.ok(isOutliner(page));
  const { doc } = fromOutliner(page);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Garden plan');
  assert.deepEqual(doc.meta, { tags: ['garden', 'planning'], aliases: ['Beds'] });
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: [t('Beds')] },
    { type: 'paragraph', content: [t('Dig the north bed first.')] },
    {
      type: 'list',
      ordered: false,
      items: [[t('Remove stones')], { content: [t('Add compost')], children: [{ type: 'list', ordered: false, items: [[t('Two barrows')]] }] }],
    },
    { type: 'paragraph', id: ID, content: [t('The soil test came back fine.')] },
    {
      type: 'paragraph',
      content: [
        t('See '),
        { type: 'link', href: `#${ID}`, children: [t('The soil test came back fine.')] },
        t(' before planting '),
        { type: 'wikilink', target: 'Seeds', children: [t('Seeds')] },
        t(' and '),
        { type: 'wikilink', target: 'Spring list', children: [t('Spring list')] },
        t('.'),
      ],
    },
    { type: 'list', ordered: false, task: true, items: [{ content: [t('Buy seeds')], checked: false }, { content: [t('Order compost')], checked: true }] },
    { type: 'code', value: 'plant(4)', lang: 'js' },
  ]);
});

test('a Roam page: a heading:: true bullet is a heading whose bullets read as top-level ones, {{[[TODO]]}} a checklist item', () => {
  const page = ['- Overview', '    heading:: true', '    - Kick off on Monday.', '    - {{[[TODO]]}} Book the room', '- Notes'].join('\n');
  assert.ok(isOutliner(page));
  assert.deepEqual(fromOutliner(page).doc, {
    blocks: [
      { type: 'heading', level: 2, content: [t('Overview')] },
      { type: 'paragraph', content: [t('Kick off on Monday.')] },
      { type: 'list', ordered: false, task: true, items: [{ content: [t('Book the room')], checked: false }] },
      { type: 'paragraph', content: [t('Notes')] },
    ],
  });
});

test('a ref to a block that keeps no id (a list item) reads as its words', () => {
  const page = ['- Parent', '\t- Child words here', '\t  id:: aaaaaaaa-1111', '- Read ((aaaaaaaa-1111)) again.'].join('\n');
  assert.deepEqual(fromOutliner(page).doc.blocks, [
    { type: 'paragraph', content: [t('Parent')] },
    { type: 'list', ordered: false, items: [[t('Child words here')]] },
    { type: 'paragraph', content: [t('Read Child words here again.')] },
  ]);
});

test('plain Markdown is not an outliner page: a heading first, or bullets with no outliner sign', () => {
  assert.equal(isOutliner('# Title\n\n- one\n- two\n'), false);
  assert.equal(isOutliner('- one\n- two [[Page]]\n'), false);
  assert.equal(isOutliner('Some words.\n\nMore words.\n'), false);
  assert.equal(isOutliner(''), false);
});
