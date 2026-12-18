// render --format pandoc-json: a doc as Pandoc's JSON document tree (pandoc-api-version 1.23). The guide
// doc below writes the tree in pandoc-json-writer.expected.json, written by hand in the shape `pandoc -t json`
// gives (pandoc 3) for the same document in Markdown; no test runs pandoc. Doc text stays text: the tree is
// serialised once, so { } < > " and \ never leave their string. The writers-keep tests read no JSON tree,
// so this test also holds each word of the doc in one of the tree's strings.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toPandocJson } from './pandoc-json.js';
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { MAX_DEPTH, TOO_DEEP } from './util.js';
import { keeps, writer } from './writers/pandoc-json.js';

const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content });

const GUIDE = {
  title: 'Field guide',
  meta: { author: ['Ann Lee', 'Bo Ek'], date: '2026-12-05', lang: 'en', description: 'How to read the field', keywords: ['birds', 'notes'] },
  blocks: [
    { type: 'heading', level: 1, content: [t('Field guide')] },
    { type: 'heading', level: 2, content: [t('Marks')] },
    para(t('Some '), t('bold', 'strong'), t(', '), t('slanted', 'em'), t(', '), t('under', 'underline'), t(', '), t('gone', 'strike'), t(', x'), t('2', 'sup'), t(', H'), t('2', 'sub'), t('O, '), t('code', 'code'), t(' and '), t('a link', { type: 'link', href: 'https://example.com/guide' }), t('.')),
    { type: 'heading', level: 3, content: [t('Notes')] },
    para(t('A claim[1] and Euler:')),
    { type: 'equation', tex: 'e^{i\\pi} + 1 = 0', display: true },
    { type: 'figure', caption: 'A wren', child: { type: 'image', src: 'wren.png', alt: 'A small brown bird' } },
    { type: 'list', ordered: false, items: [[t('Dawn')], { content: [t('Dusk')], children: [{ type: 'list', ordered: true, start: 3, items: [[t('third')], [t('fourth')]] }] }] },
    { type: 'list', ordered: false, items: [{ content: [t('Wren', 'strong')], children: [para(t('A small bird.'))] }] },
    { type: 'list', ordered: false, task: true, items: [{ content: [t('Pack')], checked: true }, { content: [t('Go')] }] },
    { type: 'blockquote', content: [t('Look up.')], cite: 'An old guide' },
    { type: 'code', lang: 'js', value: 'const n = 1;\nlog(n);\n' },
    { type: 'figure', caption: 'Counts', child: { type: 'table', head: [[t('Bird')], [t('Seen')]], rows: [[[t('Wren')], [t('4')]]] } },
    { type: 'callout', tone: 'warning', title: 'Mind the cliff', content: [t('Stay on the path.')] },
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'Seen in 2026.' }] },
  ],
};

const EXPECTED = JSON.parse(fs.readFileSync(new URL('./pandoc-json-writer.expected.json', import.meta.url), 'utf8'));

/** Every string in a value, in order. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : []);
/** Every node of type `type` in the tree. */
const nodes = (x, type) => (Array.isArray(x) ? x.flatMap((y) => nodes(y, type)) : x && typeof x === 'object' ? [...(x.t === type ? [x] : []), ...Object.values(x).flatMap((y) => nodes(y, type))] : []);

test('the guide doc writes the Pandoc 1.23 tree: meta, headers with anchors, every mark, a note in place, lists, a quote, code, a figure, a table, a callout and a rule', () => {
  const out = toPandocJson(GUIDE);
  assert.ok(out.endsWith('}\n') && !out.slice(0, -1).includes('\n'), 'one line of JSON');
  assert.deepEqual(JSON.parse(out), EXPECTED);
  // The render row writes the same, and the registry writer the blocks with no meta.
  assert.equal(writer.format.write(GUIDE), out);
  assert.deepEqual(JSON.parse(writer.registry[0].write(GUIDE.blocks).output).meta, {});
});

test('doc text holding { } < > " \\ and JSON stays text, in every place it is written', () => {
  const nasty = 'a { b } <c> "d" \\e "]},{"t":"Str","c":"x';
  const doc = {
    title: nasty,
    meta: { author: nasty },
    blocks: [{ type: 'heading', level: 2, content: [t(nasty)] }, para(t(nasty), t(nasty, 'strong')), { type: 'code', lang: 'x"y', value: nasty }, { type: 'table', head: [[t(nasty)]], rows: [[[t(nasty)]]] }, { type: 'callout', tone: 'info', title: nasty, content: [t(nasty)] }],
  };
  const tree = JSON.parse(toPandocJson(doc));
  const joined = (list) => list.map((n) => (n.t === 'Space' ? ' ' : n.c)).join('');
  assert.equal(joined(tree.meta.title.c), nasty);
  assert.equal(joined(tree.meta.author.c[0].c), nasty);
  assert.equal(joined(tree.blocks[0].c[2]), nasty);
  assert.equal(joined(tree.blocks[1].c.slice(0, -1)), nasty);
  assert.equal(joined(tree.blocks[1].c.at(-1).c), nasty);
  assert.deepEqual(tree.blocks[2].c, [['', [], []], nasty], 'a language that is no word is no class');
  assert.equal(tree.blocks[4].c[0][2][0][1], nasty);
  // No string of the doc made a node: the Str nodes hold the doc's words, and only them.
  assert.deepEqual(new Set(nodes(tree, 'Str').map((n) => n.c)), new Set(nasty.split(' ')));
});

test('each word of the doc is in a string of the tree', () => {
  const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
  const have = new Set(strings(JSON.parse(toPandocJson(GUIDE))).flatMap(wordsIn));
  // A node's type and a mark's name are no words of the doc.
  const text = (x, key) => (typeof x === 'string' ? (key === 'type' || key === 'marks' ? [] : [x]) : Array.isArray(x) ? x.flatMap((y) => text(y, key)) : x && typeof x === 'object' ? Object.entries(x).flatMap(([k, v]) => text(v, k)) : []);
  const want = text(GUIDE).flatMap(wordsIn);
  assert.ok(want.length > 60, `${want.length} words`);
  assert.deepEqual(want.filter((w) => !have.has(w)), []);
});

test('an empty doc and empty blocks write an empty block list; a doc deeper than allowed says so once', () => {
  const empty = toPandocJson([]);
  assert.equal(empty, '{"pandoc-api-version":[1,23,1],"meta":{},"blocks":[]}\n');
  for (const b of [para(), { type: 'list', items: [] }, { type: 'table', head: [], rows: [] }, { type: 'code', value: '' }, { type: 'heading', level: 2, content: [] }]) assert.equal(toPandocJson([b]), empty, b.type);
  // A block of no Pandoc form is its plain text as Para.
  const stat = { type: 'stat', label: 'Birds seen', value: 42 };
  assert.deepEqual(nodes(JSON.parse(toPandocJson([stat])), 'Para').length > 0, true);
  const chain = (n) => Array.from({ length: n - 1 }).reduce((b, _, i) => ({ type: 'list', items: [{ content: [t(`w${n - 1 - i}`)], children: [b] }] }), { type: 'list', items: [[t(`w${n}`)]] });
  const count = (s) => s.split(TOO_DEEP).length - 1;
  assert.equal(count(toPandocJson([chain(MAX_DEPTH)])), 0);
  const cut = toPandocJson([chain(MAX_DEPTH + 1)]);
  assert.deepEqual([new Set(cut.match(/\bw\d+\b/g)).size, cut.includes(`w${MAX_DEPTH + 1}`), count(cut)], [MAX_DEPTH, false, 1]);
  // A wikilink's words come as one string, the notice in it: the notice stays one Str there too.
  const ems = (k) => [{ type: 'em', children: Array.from({ length: k - 1 }).reduce((kids, _, i) => [t(`w${k - 1 - i} `), { type: 'em', children: kids }], [t(`w${k}`), t(' end')]) }];
  const deep = [para({ type: 'wikilink', target: 'page', children: ems(MAX_VALUE_DEPTH / 2) })];
  for (const out of [toPandocJson(deep), writer.registry[0].write(deep).output]) assert.equal(count(out), 1);
});

test('the registry writer keeps each run of words one Str, a line end a SoftBreak, as pandoc -f json reads it', () => {
  const { output } = writer.registry[0].write([para(t('one word')), para(t('  two  words \nthree '), t('bold', 'strong'))]);
  assert.match(output, /one word/);
  assert.deepEqual(JSON.parse(output).blocks, [
    { t: 'Para', c: [{ t: 'Str', c: 'one word' }] },
    { t: 'Para', c: [{ t: 'Str', c: 'two  words' }, { t: 'SoftBreak' }, { t: 'Str', c: 'three' }, { t: 'Space' }, { t: 'Strong', c: [{ t: 'Str', c: 'bold' }] }] },
  ]);
  // The render row splits words at spaces, as pandoc itself writes them.
  assert.deepEqual(JSON.parse(toPandocJson([para(t('one word'))])).blocks[0].c, [{ t: 'Str', c: 'one' }, { t: 'Space' }, { t: 'Str', c: 'word' }]);
});

test('the output is the same twice, and the writer file declares its keeps under its registry name', () => {
  assert.equal(toPandocJson(GUIDE), toPandocJson(structuredClone(GUIDE)));
  assert.deepEqual(Object.keys(keeps), [writer.registry[0].name]);
  assert.deepEqual(keeps['Pandoc JSON'].parse, { parse: { as: 'json' } });
});

test('code or a diff holding a long run of line ends is written in linear time, its last line ends cut as before', () => {
  const tree = (src, lang) => `${JSON.stringify({ 'pandoc-api-version': [1, 23, 1], meta: {}, blocks: [{ t: 'CodeBlock', c: [['', [lang], []], src] }] })}\n`;
  // A run of line ends in the middle, with more at the end: /\n+$/ tried each of the run again, a square.
  const run = '\n'.repeat(100_000);
  assert.equal(underBudget(250, () => toPandocJson([{ type: 'code', value: `a${run}x\n\n`, lang: 'js' }])), tree(`a${run}x`, 'js'));
  assert.equal(underBudget(250, () => toPandocJson([{ type: 'diff', diff: `-a${run}+b\n` }])), tree(`-a${run}+b`, 'diff'));
  assert.equal(underBudget(250, () => toPandocJson([{ type: 'code', value: `a${run}`, lang: 'js' }])), tree('a', 'js'));
  // Only \n is cut: a \r, a U+2028 or U+2029 and spaces before the last line ends stay.
  for (const [value, src] of [['a\r\n\n', 'a\r'], ['a\u2028\n', 'a\u2028'], ['a\u2029', 'a\u2029'], ['a \n', 'a '], ['\na\n\nb', '\na\n\nb']]) {
    assert.equal(toPandocJson([{ type: 'code', value, lang: 'js' }]), tree(src, 'js'), JSON.stringify(value));
  }
  for (const value of ['', '\n', '\n\n', '\r\n']) assert.equal(toPandocJson([{ type: 'code', value }]), toPandocJson([]), JSON.stringify(value));
});
