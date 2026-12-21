// SPDX-License-Identifier: Apache-2.0
// fromBBCode reads a line all in bold at the top of a post as a heading. toBBCode guarded only a
// paragraph that was one bold line, so a paragraph whose first line was bold and went on under it
// (a bold "Note:" line, then its words) was written with no guard: it read back as a heading and a
// paragraph. Now the first line gets the zero-width space, and fromBBCode keeps the lines under it
// in the same paragraph. A post's own bold line is still a heading.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromBBCode, toBBCode } from './index.js';

const Z = '​';
const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const txt = (value) => ({ type: 'text', value });
const strong = (...children) => ({ type: 'strong', children });
const em = (...children) => ({ type: 'em', children });
const FLAVORS = ['phpbb', 'steam'];
const back = (blocks, flavor) => fromBBCode(toBBCode({ blocks }, { flavor })).doc.blocks;

test('a paragraph whose first line is bold, then plain words under it, reads back as that one paragraph', () => {
  const blocks = [p(t('Note', ['bold']), t('\nread this first')), p(t('next'))];
  for (const flavor of FLAVORS) {
    const out = toBBCode({ blocks }, { flavor });
    assert.equal(out, `${Z}[b]Note[/b]\nread this first\n\nnext\n`, flavor);
    assert.deepEqual(back(blocks, flavor), [
      { type: 'paragraph', content: [strong(txt('Note')), txt('\nread this first')] },
      { type: 'paragraph', content: [txt('next')] },
    ], flavor);
  }
});

test('bold lines on bold lines, one bold run over two lines, and marks, code, emoji and links under it read back whole', () => {
  const cases = [
    [p(t('one', ['bold']), t('\n'), t('two', ['bold'])), [strong(txt('one')), txt('\n'), strong(txt('two'))]],
    [p(t('one\ntwo', ['bold'])), [strong(txt('one\ntwo'))]],
    [p(t('Hi 😀', ['bold', 'italic']), t('\n'), t('y', ['italic'])), [strong(em(txt('Hi 😀'))), txt('\n'), em(txt('y'))]],
    [p(t('Step', ['bold']), t('\n'), t('npm i', ['code'])), [strong(txt('Step')), txt('\n'), { type: 'code', value: 'npm i' }]],
    [p(t('See', ['bold']), t('\n'), t('docs', [{ type: 'link', attrs: { href: 'https://example.com/d' } }])), [strong(txt('See')), txt('\n'), { type: 'link', href: 'https://example.com/d', children: [txt('docs')] }]],
    [p(t('a  b', ['bold']), t('\n  c  d')), [strong(txt('a  b')), txt('\nc  d')]],
  ];
  for (const [block, content] of cases) {
    for (const flavor of FLAVORS) assert.deepEqual(back([block], flavor), [{ type: 'paragraph', content }], `${flavor}: ${JSON.stringify(block)}`);
  }
});

test('the guard goes only where a bold first line would read as a heading, and a post with none reads as before', () => {
  // Not all bold, a bold link, or in a quote or a list: no line there reads as a heading, so no space.
  for (const block of [
    p(t('Half', ['bold']), t(' plain\nmore')),
    p(t('go', ['bold', { type: 'link', attrs: { href: 'https://example.com/' } }]), t('\nmore')),
    { type: 'blockquote', content: [t('Quoted', ['bold']), t('\nmore')] },
    { type: 'list', items: [[t('Item', ['bold']), t('\nmore')]] },
    p(t('plain\n'), t('bold below', ['bold'])),
  ]) {
    for (const flavor of FLAVORS) assert.ok(!toBBCode({ blocks: [block] }, { flavor }).includes(Z), `${flavor}: ${JSON.stringify(block)}`);
  }
  // A post's own bold line over words is a heading, then a paragraph, as before.
  assert.deepEqual(fromBBCode('[b]Rules[/b]\nBe kind.').doc.blocks, [
    { type: 'heading', level: 4, content: [txt('Rules')] },
    { type: 'paragraph', content: [txt('Be kind.')] },
  ]);
  // A one-line bold paragraph still reads back as itself, and its next paragraph stays its own.
  assert.deepEqual(back([p(t('Alone', ['bold'])), p(t('next'))], 'phpbb'), [{ type: 'paragraph', content: [strong(txt('Alone'))] }, { type: 'paragraph', content: [txt('next')] }]);
});

test('many paragraphs that open on a long bold line over many lines are written and read back in linear time', () => {
  const line = 'w '.repeat(2000);
  const blocks = Array.from({ length: 200 }, (_, i) => p(t(`${line}${i}`, ['bold']), t(`\n${'x\n'.repeat(500)}y${i}`)));
  const out = underBudget(600, () => toBBCode({ blocks }));
  assert.equal(out.split(Z).length - 1, 200, 'one guard a paragraph');
  const read = underBudget(1500, () => fromBBCode(out).doc.blocks);
  assert.equal(read.length, 200);
  assert.ok(read.every((b, i) => b.type === 'paragraph' && b.content.at(-1).value.endsWith(`y${i}`)));
});
