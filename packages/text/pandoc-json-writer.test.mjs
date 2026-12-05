// SPDX-License-Identifier: Apache-2.0
// toPandocJson writes a doc as Pandoc's JSON AST (api 1.23), for pandoc -f json: the meta, Header with its
// anchor, marks, Link, Image and Note inline, the three list kinds, BlockQuote, CodeBlock, Math, a
// captioned Table and Figure, a callout as a Div of its tone and a HorizontalRule. The expected tree is
// written in the shape pandoc 3 writes (pandoc -t json); pandoc is not run. Doc text stays text in JSON.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { fromPandocJson } from './pandoc-json-import.js';
import { toPlainText } from './index.js';
import { toPandocJson, writer } from './writers/pandoc-json.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field notes',
  meta: { author: ['Ada Byron', { name: 'Mary Somerville' }], date: '1843-07-01', lang: 'en', description: 'On the engine', tags: ['letters', 'engines'] },
  blocks: [
    { type: 'heading', level: 1, content: [t('The engine')] },
    p(t('Some '), t('bold', ['bold']), t(', '), t('italic', ['italic']), t(', '), t('under', ['underline']), t(', '), t('gone', ['strike']), t(', x'), t('2', ['sup']), t(', H'), t('2', ['sub']), t('O and '), t('run()', ['code']), t('; see '), t('the cards', link('#cards')), t(' and '), t('the archive', link('https://example.org/archive')), t('.[1]')),
    { type: 'heading', level: 2, id: 'cards', content: [t('Punched cards')] },
    { type: 'figure', caption: 'The loom', child: { type: 'image', src: 'https://example.org/loom.png', alt: 'A loom', width: 640 } },
    { type: 'heading', level: 3, content: [t('Operations')] },
    { type: 'figure', caption: 'Card kinds', child: { type: 'table', head: [[t('Card')], [t('Use')]], rows: [[[t('Number')], [t('Holds a value')]]] } },
    { type: 'list', items: [[t('Mill')], { content: [t('Store')], children: [{ type: 'list', ordered: true, start: 3, items: [[t('third')], [t('fourth')]] }] }] },
    { type: 'list', items: [{ content: [t('Mill', ['bold'])], children: [p(t('Where sums are done'))] }] },
    { type: 'list', task: true, items: [{ content: [t('Wind')], checked: true }, { content: [t('Oil')] }] },
    { type: 'blockquote', content: [t('It weaves.')], cite: 'Note A' },
    { type: 'code', lang: 'js', value: 'const n = 1;\nn + 1;\n' },
    { type: 'equation', tex: 'B_1 = -\\frac{1}{2}', display: true },
    { type: 'callout', tone: 'warning', title: 'Mind the cards', content: [t('Order matters')], slots: { body: [p(t('Check twice'))] } },
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'Menabrea, 1842.' }] },
  ],
};

// Pandoc's pieces: a Str, a Space, words spaced, an empty Attr.
const S = (c) => ({ t: 'Str', c });
const SP = { t: 'Space' };
const w = (s) => s.split(' ').flatMap((x, i) => (i ? [SP, S(x)] : [S(x)]));
const A = (id = '', classes = [], kv = []) => [id, classes, kv];
const N = (t, c) => (c === undefined ? { t } : { t, c });
const meta = (s) => N('MetaInlines', w(s));
const cell = (s) => [A(), N('AlignDefault'), 1, 1, [N('Plain', w(s))]];

const PANDOC = {
  'pandoc-api-version': [1, 23, 1],
  meta: {
    author: N('MetaList', [meta('Ada Byron'), meta('Mary Somerville')]),
    date: meta('1843-07-01'),
    description: meta('On the engine'),
    keywords: N('MetaList', [meta('letters'), meta('engines')]),
    lang: meta('en'),
    title: meta('Field notes'),
  },
  blocks: [
    N('Header', [1, A('the-engine'), w('The engine')]),
    N('Para', [
      ...w('Some'), SP, N('Strong', [S('bold')]), S(','), SP, N('Emph', [S('italic')]), S(','), SP, N('Underline', [S('under')]), S(','), SP, N('Strikeout', [S('gone')]), S(','), SP,
      S('x'), N('Superscript', [S('2')]), S(','), SP, S('H'), N('Subscript', [S('2')]), ...w('O and'), SP, N('Code', [A(), 'run()']), S(';'), SP, S('see'), SP,
      N('Link', [A(), w('the cards'), ['#cards', '']]), SP, S('and'), SP, N('Link', [A(), w('the archive'), ['https://example.org/archive', '']]), S('.'), N('Note', [N('Para', w('Menabrea, 1842.'))]),
    ]),
    N('Header', [2, A('cards'), w('Punched cards')]),
    N('Figure', [A(), [null, [N('Plain', w('The loom'))]], [N('Plain', [N('Image', [A('', [], [['width', '640px']]), w('A loom'), ['https://example.org/loom.png', '']])])]]),
    N('Header', [3, A('operations'), w('Operations')]),
    N('Table', [A(), [null, [N('Plain', w('Card kinds'))]], [[N('AlignDefault'), N('ColWidthDefault')], [N('AlignDefault'), N('ColWidthDefault')]], [A(), [[A(), [cell('Card'), cell('Use')]]]], [[A(), 0, [], [[A(), [cell('Number'), cell('Holds a value')]]]]], [A(), []]]),
    N('BulletList', [[N('Plain', w('Mill'))], [N('Plain', w('Store')), N('OrderedList', [[3, N('Decimal'), N('Period')], [[N('Plain', w('third'))], [N('Plain', w('fourth'))]]])]]),
    N('DefinitionList', [[w('Mill'), [[N('Para', w('Where sums are done'))]]]]),
    N('BulletList', [[N('Plain', w('\u2612 Wind'))], [N('Plain', w('\u2610 Oil'))]]),
    N('BlockQuote', [N('Para', w('It weaves.')), N('Para', w('\u2014 Note A'))]),
    N('CodeBlock', [A('', ['js']), 'const n = 1;\nn + 1;']),
    N('Para', [N('Math', [N('DisplayMath'), 'B_1 = -\\frac{1}{2}'])]),
    N('Div', [A('', ['warning'], [['title', 'Mind the cards']]), [N('Para', w('Order matters')), N('Para', w('Check twice'))]]),
    N('HorizontalRule'),
  ],
};

test('a doc of every kind writes the Pandoc 1.23 tree pandoc 3 writes for it, the same twice', () => {
  const out = toPandocJson(GUIDE);
  assert.deepEqual(JSON.parse(out), PANDOC);
  assert.equal(toPandocJson(structuredClone(GUIDE)), out);
  assert.ok(out.endsWith('}\n') && !out.slice(0, -1).includes('\n'), 'one line of JSON');
  assert.equal(writer.format.write(GUIDE), out);
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, toPandocJson(GUIDE.blocks, { body: true }));
});

test('{ } < > " and \\ in doc text stay text: each is a Str, in a JSON that parses', () => {
  const tricky = '{ } < > " \\ "},{"t":"RawBlock","c":["html","<script>"]}';
  const out = toPandocJson({ title: tricky, blocks: [p(t(tricky)), { type: 'code', value: tricky }] });
  const doc = JSON.parse(out);
  assert.deepEqual(doc.blocks[0], N('Para', w(tricky)));
  assert.deepEqual(doc.blocks[1].c[1], tricky);
  assert.deepEqual(doc.meta.title, meta(tricky));
  assert.doesNotMatch(JSON.stringify(doc.blocks.map((b) => b.t)), /RawBlock/);
});

test('a heading anchor and a #link to it match, and an unsafe address keeps its words only', () => {
  const doc = JSON.parse(toPandocJson([{ type: 'heading', level: 2, content: [t('Tides')] }, { type: 'heading', level: 2, content: [t('Tides')] }, p(t('to', link('#tides-2')), t(' and '), t('bad', link('javascript:alert(1)')))]));
  assert.deepEqual(doc.blocks.slice(0, 2).map((b) => b.c[1][0]), ['tides', 'tides-2']);
  assert.deepEqual(doc.blocks[2].c, [N('Link', [A(), [S('to')], ['#tides-2', '']]), SP, S('and'), SP, S('bad')]);
});

// The word test cannot read JSON's \n escapes, so this one reads the tree's strings as Pandoc would. Words
// are folded to lower case (a callout's tone is the class warning, plain text's label Warning), and plain
// text's Unicode math (mc^2 as mc\u00b2) is left out: this writer keeps the TeX.
const wordsIn = (s) => (s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? []).map((x) => x.toLowerCase());
const UNICODE_MATH = /[\u00b2\u00b3\u00b9\u2070-\u209f]/u;
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : []);

test('every shared case writes JSON that the Pandoc JSON import reads, holding each word of its plain text', async () => {
  const cases = await fixtureCases();
  assert.ok(cases.length > 390, `${cases.length} cases`);
  const lost = [];
  for (const { name, blocks } of cases) {
    const out = toPandocJson(blocks);
    const tree = JSON.parse(out);
    assert.equal(fromPandocJson(out).failure, undefined, name);
    const have = new Set(wordsIn(strings(tree.blocks).join(' ')));
    const missing = [...new Set(wordsIn(toPlainText(blocks)))].filter((x) => !have.has(x) && !UNICODE_MATH.test(x));
    if (missing.length) lost.push(`${name}: ${missing.slice(0, 5).join(' ')}`);
  }
  assert.deepEqual(lost.slice(0, 10), [], `${lost.length} cases lose words`);
});
