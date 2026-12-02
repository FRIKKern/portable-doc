import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { looksOutliner, readOutliner } from './index.js';

const t = (value) => ({ type: 'text', value });
const TAB = '\t';
const UUID = '6553a1b2-0000-4000-8000-000000000001';

const PAGE = [
  'title:: Garden plan',
  'tags:: [[gardening]], spring',
  'alias:: Plot',
  '',
  '- # Beds',
  '- The soil is ready for [[Tomatoes]].',
  `  id:: ${UUID}`,
  `${TAB}- loosen it`,
  `${TAB}- add compost`,
  `- See ((${UUID})) first.`,
  '- Planted with #companion and #[[Three sisters]].',
  '- TODO buy seeds',
  '- DONE build frame',
  '- Notes',
  '  collapsed:: true',
  `${TAB}- hidden child`,
  '',
].join('\n');

test('a Logseq page reads as a doc: properties as title and meta, a heading, paragraphs, a nested list, an id and a #link to it, a checklist, a tag and wikilinks', () => {
  const read = readOutliner(PAGE);
  assert.deepEqual(read.front.keys, { title: 'Garden plan', tags: ['gardening', 'spring'], aliases: ['Plot'] });
  assert.deepEqual(read.notices, []);
  assert.deepEqual(read.blocks, [
    { type: 'heading', level: 1, content: [t('Beds')] },
    { type: 'paragraph', id: UUID, content: [t('The soil is ready for '), { type: 'wikilink', target: 'Tomatoes', children: [t('Tomatoes')] }, t('.')] },
    { type: 'list', ordered: false, items: [[t('loosen it')], [t('add compost')]] },
    { type: 'paragraph', content: [t('See '), { type: 'link', href: `#${UUID}`, children: [t('The soil is ready for Tomatoes.')] }, t(' first.')] },
    { type: 'paragraph', content: [t('Planted with '), { type: 'tag', name: 'companion' }, t(' and '), { type: 'wikilink', target: 'Three sisters', children: [t('Three sisters')] }, t('.')] },
    { type: 'list', ordered: false, task: true, items: [{ content: [t('buy seeds')], checked: false }, { content: [t('build frame')], checked: true }] },
    { type: 'paragraph', content: [t('Notes')] },
    { type: 'list', ordered: false, items: [[t('hidden child')]] },
  ]);
  assert.ok(validate({ blocks: read.blocks }).ok);
});

test('a Roam page: properties in a first bullet, {{[[DONE]]}}, four-space nesting and a code fence in a bullet', () => {
  const page = ['- title:: Notes', '  tags:: a', '- {{[[DONE]]}} ship it', '- Steps', '    - one', '        - deeper', '- ```js', '  let x = 1;', '  ```', ''].join('\n');
  const read = readOutliner(page);
  assert.deepEqual(read.front.keys, { title: 'Notes', tags: ['a'] });
  const [done, steps, list, code] = read.blocks;
  assert.deepEqual(done, { type: 'list', ordered: false, task: true, items: [{ content: [t('ship it')], checked: true }] });
  assert.deepEqual(steps, { type: 'paragraph', content: [t('Steps')] });
  assert.deepEqual(list, { type: 'list', ordered: false, items: [{ content: [t('one')], children: [{ type: 'list', ordered: false, items: [[t('deeper')]] }] }] });
  assert.equal(code.type, 'code');
  assert.equal(code.value, 'let x = 1;');
  assert.equal(read.blocks.length, 4);
});

test('looksOutliner: a page led by key:: lines or of bullets with an outliner line is one; a plain Markdown list is not', () => {
  assert.equal(looksOutliner(PAGE), true);
  assert.equal(looksOutliner('title:: A\n\nWords.\n'), true);
  assert.equal(looksOutliner(`- a\n${TAB}- b\n- c\n`), true);
  assert.equal(looksOutliner('- a\n- b\n- c\n'), false);
  assert.equal(looksOutliner('# Title\n\nSome words.\n\n- a\n'), false);
});
