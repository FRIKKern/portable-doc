// toRst and fromRst held to each other: every golden block and every shared writer case, written as
// reStructuredText and read back, gives the same top-level block types in order, the same heading
// words and levels, list item counts, code sources and languages, table sizes and callout titles,
// but for the few types rst cannot say, each named with what it reads back as and why.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { body, codeSource } from './blocks-prose.js';
import { goldenBlocks, writerCaseBlocks } from './golden-reads.mjs';
import { fromRst, toRst } from './index.js';
import { inlineText } from './inline.js';

const t = (value) => ({ type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });

// Each block is written under a title of its own, so a lone heading is not read back as the doc's title.
const roundTrip = (blocks) => fromRst(toRst({ title: 'Round trip', blocks })).doc.blocks;

// The block types rst carries, and the type each reads back as.
const READS_AS = { heading: 'heading', paragraph: 'paragraph', ingress: 'paragraph', eyebrow: 'paragraph', list: 'list', code: 'code', table: 'table', callout: 'callout', image: 'image' };

// The types toRst writes in a form fromRst reads as other blocks: what each golden reads back as, and why.
const CANNOT_SAY = {
  blockquote: [['paragraph', 'paragraph'], "rst's block quote is read as the blocks inside it, its -- attribution a paragraph"],
  pullquote: [['paragraph'], "rst's block quote is read as the blocks inside it"],
  equation: [['paragraph'], 'docutils math has no doc form in fromRst: the TeX is kept as words'],
  footnote: [['paragraph', 'paragraph'], 'a footnote definition has no doc form in fromRst: each note is kept as words'],
  figure: [['paragraph', 'paragraph'], 'a figure of anything but an image has no rst form: its child and its caption are written as paragraphs'],
  divider: [[], 'a transition stands only between two other blocks, so a divider alone is dropped'],
  'code-tabs': [['paragraph', 'code', 'paragraph', 'code'], 'rst has no tabs: each label is a bold paragraph over its code'],
  diff: [['paragraph', 'code'], 'a diff is its file over a diff code block'],
  terminal: [['paragraph', 'paragraph', 'paragraph'], 'a terminal is its title, its blocks and its footer as paragraphs'],
  expandable: [['paragraph', 'paragraph'], 'rst folds nothing: the summary is a bold paragraph over the blocks'],
};

/** What a block must keep through the round trip, under the type it reads back as. */
function shape(b, type = b.type) {
  switch (type) {
    case 'heading': return { type, level: b.level, words: inlineText(body(b)) };
    case 'list': return { type, items: b.items.length };
    case 'code': return { type, source: codeSource(b).replace(/\n+$/, ''), lang: b.lang ?? '' };
    case 'table': return { type, head: (b.head ?? []).length, rows: b.rows.length };
    case 'callout': return { type, title: b.title ?? '' };
    default: return { type };
  }
}

test('every golden and shared case of a type rst carries reads back through fromRst as the same blocks: types, headings, lists, code, tables and callout titles', () => {
  const types = new Set(Object.keys(READS_AS));
  const found = [...goldenBlocks(types), ...writerCaseBlocks(types)];
  // No skip-pass (Z8): a golden of each type.
  assert.deepEqual(Object.keys(READS_AS).filter((type) => !goldenBlocks(types).some(({ block }) => block.type === type)), [], 'a type with no golden');
  assert.ok(writerCaseBlocks(types).length > 0, 'no shared case');
  for (const { file, block } of found) {
    assert.deepEqual(roundTrip([block]).map((b) => shape(b)), [shape(block, READS_AS[block.type])], file);
  }
});

test('every golden of a type rst cannot say reads back as the blocks named for it', () => {
  const found = goldenBlocks(new Set(Object.keys(CANNOT_SAY)));
  assert.deepEqual(Object.keys(CANNOT_SAY).filter((type) => !found.some(({ block }) => block.type === type)), [], 'a type with no golden');
  for (const { file, block } of found) assert.deepEqual(roundTrip([block]).map((b) => b.type), CANNOT_SAY[block.type][0], file);
  // A divider between two other blocks is a transition, and reads back as one.
  assert.deepEqual(roundTrip([p(t('Before')), { type: 'divider' }, p(t('After'))]).map((b) => b.type), ['paragraph', 'divider', 'paragraph']);
});

test('every other golden, a type with no rst form, is written as its words and reads back as paragraphs only', () => {
  const said = new Set([...Object.keys(READS_AS), ...Object.keys(CANNOT_SAY)]);
  const found = goldenBlocks({ has: (type) => typeof type === 'string' && !said.has(type) });
  assert.ok(found.length > 0, 'no golden of another type');
  const wrong = found.filter(({ block }) => roundTrip([block]).some((b) => b.type !== 'paragraph'));
  assert.deepEqual(wrong.map(({ file }) => file), []);
});

test('a label before a heading reads back as its id, case kept, and a :ref: to it as its link; a list-table keeps its head row; code keeps its language; an admonition its title', () => {
  const doc = {
    title: 'Field guide',
    blocks: [
      { type: 'heading', level: 2, id: 'Get-Started', content: [t('Get started')] },
      p(t('Back to '), { type: 'text', value: 'the start', marks: [{ type: 'link', attrs: { href: '#Get-Started' } }] }, t('.')),
      { type: 'heading', level: 3, id: 'setup', content: [t('Set up')] },
      { type: 'code', lang: 'python', value: 'print("hi")\n' },
      { type: 'code', value: 'plain words' },
      { type: 'table', head: [[t('Name')], [t('Size')]], rows: [[[t('a.txt')], [t('2')]]] },
      { type: 'table', rows: [[[t('x')], [t('y')]]] },
      { type: 'callout', tone: 'warning', title: 'Mind', content: [t('Back up first.')], slots: { body: [p(t('Then upgrade.'))] } },
      { type: 'callout', tone: 'tip', content: [t('No title here.')] },
    ],
  };
  assert.deepEqual(fromRst(toRst(doc)).doc, {
    title: 'Field guide',
    blocks: [
      { type: 'heading', level: 2, id: 'Get-Started', content: [t('Get started')] },
      p(t('Back to '), { type: 'link', href: '#Get-Started', children: [t('the start')] }, t('.')),
      { type: 'heading', level: 3, id: 'setup', content: [t('Set up')] },
      { type: 'code', value: 'print("hi")', lang: 'python' },
      { type: 'code', value: 'plain words' },
      { type: 'table', head: [[t('Name')], [t('Size')]], rows: [[[t('a.txt')], [t('2')]]] },
      { type: 'table', rows: [[[t('x')], [t('y')]]] },
      { type: 'callout', tone: 'warning', title: 'Mind', content: [t('Back up first.')], slots: { body: [p(t('Then upgrade.'))] } },
      { type: 'callout', tone: 'success', content: [t('No title here.')] },
    ],
  });
});

test("a mark against a word reads back without the space toRst's \\ escape stands for, and an escaped \\ still ends in a backslash", () => {
  const strong = (value) => ({ type: 'text', value, marks: ['bold'] });
  const em = (value) => ({ type: 'text', value, marks: ['italic'] });
  const code = (value) => ({ type: 'text', value, marks: ['code'] });
  const cases = [
    [p(t('x'), em('a'), t('y')), 'x\\ *a*\\ y'],
    [p(t('x*'), strong('a'), t('.')), 'x\\*\\ **a**.'],
    [p(t('un'), code('do'), t('ne')), 'un\\ ``do``\\ ne'],
  ];
  for (const [block, rst] of cases) {
    assert.equal(toRst({ blocks: [block] }).trim(), rst);
    const [back] = fromRst(rst).doc.blocks;
    assert.equal(inlineText(back.content), inlineText(block.content), rst);
  }
  assert.deepEqual(fromRst('a\\\\ b').doc.blocks[0].content, [t('a\\ b')]);
});
