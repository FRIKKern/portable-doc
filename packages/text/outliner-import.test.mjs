// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromOutliner, isOutliner } from './index.js';

const t = (value) => ({ type: 'text', value });
const ID = '6566a1b2-0c1d-4e2f-9a3b-1c2d3e4f5a6b';

const LOGSEQ = [
  'title:: Garden plan',
  'tags:: planning, [[Spring work]]',
  '',
  '- # Beds',
  '- Raised beds need [[Compost]] first.',
  `  id:: ${ID}`,
  '\t- Dig the rows',
  '\t- Rake the soil',
  `- See ((${ID})) before planting.`,
  '- TODO Order seeds',
  '- DONE Fix the fence',
  '  collapsed:: true',
  '',
].join('\n');

test('a Logseq page reads as a title and tags, a heading, paragraphs, a nested list, an id and a #link to it, a checklist and a wikilink', () => {
  assert.equal(isOutliner(LOGSEQ), true);
  const { doc, notices } = fromOutliner(LOGSEQ);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Garden plan');
  assert.deepEqual(doc.meta, { tags: ['planning', 'Spring work'] });
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: [t('Beds')] },
    { type: 'paragraph', id: ID, content: [t('Raised beds need '), { type: 'wikilink', target: 'Compost', children: [t('Compost')] }, t(' first.')] },
    { type: 'list', ordered: false, items: [[t('Dig the rows')], [t('Rake the soil')]] },
    { type: 'paragraph', content: [t('See '), { type: 'link', href: `#${ID}`, children: [t('Raised beds need Compost first.')] }, t(' before planting.')] },
    {
      type: 'list',
      ordered: false,
      task: true,
      items: [
        { content: [t('Order seeds')], checked: false },
        { content: [t('Fix the fence')], checked: true },
      ],
    },
  ]);
});

const ROAM = [
  '- ## Week notes',
  '    - Met about #[[Long page]] and #garden',
  '    - {{[[TODO]]}} Call the nursery',
  '- ```js',
  '  const rows = 4;',
  '  ```',
  '- Ask ((abcdef123456)) later',
  '  priority:: high',
].join('\n');

test("a Roam page: a heading's children are its section, #[[Long page]] a wikilink, #tag a tag, {{[[TODO]]}} a checklist, a fenced bullet code; an unknown ref and other properties noticed", () => {
  assert.equal(isOutliner(ROAM), true);
  const { doc, notices } = fromOutliner(ROAM);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.equal(doc.title, undefined);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'code', 'paragraph']);
  assert.deepEqual(doc.blocks[0], { type: 'heading', level: 2, content: [t('Week notes')] });
  assert.deepEqual(doc.blocks[1].content, [t('Met about '), { type: 'wikilink', target: 'Long page', children: [t('Long page')] }, t(' and '), { type: 'tag', name: 'garden' }]);
  assert.deepEqual(doc.blocks[2].items, [{ content: [t('Call the nursery')], checked: false }]);
  assert.ok(JSON.stringify(doc.blocks[3]).includes('const rows = 4;'));
  assert.deepEqual(doc.blocks[4].content, [t('Ask ((abcdef123456)) later')]);
  assert.deepEqual(
    notices.map((n) => [n.code, n.line, n.id ?? n.keys]),
    [
      ['outliner_ref_kept_as_text', 7, 'abcdef123456'],
      ['outliner_properties_dropped', 8, ['priority']],
    ],
  );
});

test('isOutliner: a plain Markdown list, prose or front matter is not an outliner page', () => {
  assert.equal(isOutliner('- one\n- two\n- three\n'), false);
  assert.equal(isOutliner('# Notes\n\nSome words.\n\n- a\n- b\n'), false);
  assert.equal(isOutliner('---\ntitle: x\n---\n- TODO a\n- DONE b\n'), false);
  assert.equal(isOutliner(''), false);
});

test('a block named by many ((refs)) has its first words read once: 10,000 refs to a 50 kB line finish in under 1 s', () => {
  const page = `- ${'w '.repeat(25_000)}\n  id:: 6500000a-0000\n- ${'((6500000a-0000)) '.repeat(10_000)}\n`;
  const { doc } = underBudget(1000, () => fromOutliner(page));
  assert.equal(doc.blocks[1].content.filter((n) => n.type === 'link').length, 10_000);
  assert.deepEqual(doc.blocks[1].content[0].children, [{ type: 'text', value: 'w w w w w w' }]);
});
