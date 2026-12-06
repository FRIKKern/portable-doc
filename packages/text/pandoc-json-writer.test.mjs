// render --format pandoc-json writes a doc as Pandoc's JSON AST, api 1.23, as pandoc 3 reads it with
// pandoc -f json: meta, Header with the anchor as its id, Para of Str and Space with every mark, Link,
// Image and Math, a Note at a footnote's marker, the three list kinds, BlockQuote, CodeBlock, the 1.23
// Table, Figure, a callout Div and HorizontalRule. The tree is built as objects and written by
// JSON.stringify, so doc text stays text. Pandoc is not run: EXPECTED is written in the shape pandoc 3
// gives for the same document, and the output is read back by the Pandoc JSON importer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromPandocJson } from './pandoc-json-import.js';
import { writer } from './writers/pandoc-json.js';

const write = (doc) => writer.format.write(doc);
const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, text, id) => ({ type: 'heading', level, content: [t(text)], ...(id ? { id } : {}) });

const GUIDE = {
  title: 'Field guide',
  meta: { author: ['The rangers', 'Bo'], date: '2026-12-06', lang: 'en', description: 'How to walk', keywords: ['hiking', 'maps'] },
  blocks: [
    h(1, 'Setup'),
    p(t('Bring '), t('water', ['strong']), t(', '), t('cold', ['em']), t(', '), t('dry', ['underline']), t(', '), t('old', ['strike']), t(', x'), t('2', ['sup']), t(', H'), t('2', ['sub']), t('O and '), t('pd go', ['code']), t('; see '), t('the trail', [{ type: 'link', href: 'https://example.com/trail' }]), t(' and the rules[1].')),
    { type: 'figure', caption: 'The ridge', child: { type: 'image', src: 'maps/ridge.png', alt: 'Ridge' } },
    h(2, 'Packing', 'pack'),
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, start: 2, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['strong'])], children: [p(t('A pile'))] }] },
    h(3, 'Weights'),
    { type: 'figure', caption: 'Loads', child: { type: 'table', head: [[t('Item')], [t('Kg')]], rows: [[[t('Tent')], [t('2')]]] } },
    { type: 'code', lang: 'sh', value: 'echo hi\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back')] },
    { type: 'equation', tex: 'E = mc^2', display: true },
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'At the gate.' }] },
  ],
};

const A = ['', [], []];
const S = (c) => ({ t: 'Str', c });
const SP = { t: 'Space' };
const W = (s) => s.split(' ').flatMap((w, i) => (i ? [SP, S(w)] : [S(w)]));
const MI = (s) => ({ t: 'MetaInlines', c: W(s) });
const plain = (s) => ({ t: 'Plain', c: W(s) });
const cell = (s) => [A, { t: 'AlignDefault' }, 1, 1, [plain(s)]];

const EXPECTED = {
  'pandoc-api-version': [1, 23, 1],
  meta: {
    author: { t: 'MetaList', c: [MI('The rangers'), MI('Bo')] },
    date: MI('2026-12-06'),
    description: MI('How to walk'),
    keywords: { t: 'MetaList', c: [MI('hiking'), MI('maps')] },
    lang: MI('en'),
    title: MI('Field guide'),
  },
  blocks: [
    { t: 'Header', c: [1, ['setup', [], []], [S('Setup')]] },
    { t: 'Para', c: [
      S('Bring'), SP, { t: 'Strong', c: [S('water')] }, S(','), SP, { t: 'Emph', c: [S('cold')] }, S(','), SP, { t: 'Underline', c: [S('dry')] }, S(','), SP,
      { t: 'Strikeout', c: [S('old')] }, S(','), SP, S('x'), { t: 'Superscript', c: [S('2')] }, S(','), SP, S('H'), { t: 'Subscript', c: [S('2')] }, S('O'), SP, S('and'), SP,
      { t: 'Code', c: [A, 'pd go'] }, S(';'), SP, S('see'), SP, { t: 'Link', c: [A, W('the trail'), ['https://example.com/trail', '']] }, SP, S('and'), SP, S('the'), SP, S('rules'),
      { t: 'Note', c: [{ t: 'Para', c: W('At the gate.') }] }, S('.'),
    ] },
    { t: 'Figure', c: [A, [null, [plain('The ridge')]], [{ t: 'Plain', c: [{ t: 'Image', c: [A, [S('Ridge')], ['maps/ridge.png', '']] }] }]] },
    { t: 'Header', c: [2, ['pack', [], []], [S('Packing')]] },
    { t: 'BulletList', c: [
      [plain('Food'), { t: 'OrderedList', c: [[2, { t: 'Decimal' }, { t: 'Period' }], [[plain('bread')], [plain('cheese')]]] }],
      [plain('Tent')],
    ] },
    { t: 'DefinitionList', c: [[[S('Cairn')], [[{ t: 'Para', c: W('A pile') }]]]] },
    { t: 'Header', c: [3, ['weights', [], []], [S('Weights')]] },
    { t: 'Table', c: [
      A,
      [null, [plain('Loads')]],
      [[{ t: 'AlignDefault' }, { t: 'ColWidthDefault' }], [{ t: 'AlignDefault' }, { t: 'ColWidthDefault' }]],
      [A, [[A, [cell('Item'), cell('Kg')]]]],
      [[A, 0, [], [[A, [cell('Tent'), cell('2')]]]]],
      [A, []],
    ] },
    { t: 'CodeBlock', c: [['', ['sh'], []], 'echo hi'] },
    { t: 'BlockQuote', c: [{ t: 'Para', c: W('Leave no trace.') }, { t: 'Para', c: W('— The ranger') }] },
    { t: 'Div', c: [['', ['warning'], [['title', 'Storms']]], [{ t: 'Div', c: [['', ['title'], []], [{ t: 'Para', c: [S('Storms')] }]] }, { t: 'Para', c: W('Turn back') }]] },
    { t: 'Para', c: [{ t: 'Math', c: [{ t: 'DisplayMath' }, 'E = mc^2'] }] },
    { t: 'HorizontalRule' },
  ],
};

test('a doc with meta, three heading levels, every mark, a link, a figure, a footnote, each list kind, a table, code, a quote, a callout and a divider writes the expected Pandoc 1.23 AST', () => {
  const out = write(GUIDE);
  assert.ok(out.endsWith('}\n'), 'one line of JSON and a newline');
  assert.deepEqual(JSON.parse(out), EXPECTED);
  // The same twice: no state is carried from one call to the next.
  assert.equal(write(GUIDE), out);
  assert.equal(writer.format.name, 'pandoc-json');
  assert.equal(writer.format.ending, 'json');
});

test('the output reads back through the Pandoc JSON importer with its blocks, notes and meta', () => {
  const { doc } = fromPandocJson(write(GUIDE));
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.meta.author, ['The rangers', 'Bo']);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'figure', 'heading', 'list', 'list', 'heading', 'figure', 'code', 'blockquote', 'callout', 'equation', 'divider', 'footnote']);
  assert.equal(doc.blocks[3].id, 'pack');
  assert.deepEqual(doc.blocks.find((b) => b.type === 'callout'), { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back')] });
  assert.deepEqual(doc.blocks.at(-1).notes, [{ text: 'At the gate.' }]);
});

test('{ } < > " \\ in doc text stay text: each a Str, the JSON still parsing to the same tree', () => {
  const odd = 'a {b} <c> "d" \\e "}]}';
  const out = write({ title: odd, blocks: [h(1, odd), p(t(odd)), p(t(odd, ['strong'])), p(t(odd, [{ type: 'link', href: 'https://example.com/x' }])), { type: 'callout', tone: 'info', title: odd, content: [t(odd)] }, { type: 'code', lang: 'html', value: odd }, { type: 'table', head: [[t(odd)]], rows: [[[t(odd)]]] }] });
  const ast = JSON.parse(out);
  assert.deepEqual(Object.keys(ast), ['pandoc-api-version', 'meta', 'blocks']);
  const strs = [];
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      if (v.t === 'Str') strs.push(v.c);
      else walk(v.c);
    }
  };
  walk(ast.meta.title);
  assert.deepEqual(strs, odd.split(' '));
  assert.deepEqual(ast.blocks.map((b) => b.t), ['Header', 'Para', 'Para', 'Para', 'Div', 'CodeBlock', 'Table']);
  assert.equal(ast.blocks[5].c[1], odd);
  assert.deepEqual(ast.blocks[4].c[0][2], [['title', odd]]);
  // In the raw JSON " and \ are escaped, so no doc text ends a string.
  assert.ok(out.includes(String.raw`{"t":"Str","c":"\"}]}"}`), out);
  assert.ok(out.includes(String.raw`{"t":"Str","c":"\\e"}`), out);
});

test('an unsafe address keeps its words; an unmarked note and a block with no AST form keep their words as Para; empty blocks write none', () => {
  const ast = JSON.parse(write([p(t('bad', [{ type: 'link', href: 'javascript:alert(1)' }])), { type: 'kanban', title: 'Board', columns: [] }, { type: 'footnote', notes: [{ text: 'Lone note' }] }, h(2, ''), { type: 'list', items: [] }, { type: 'code', value: '' }]));
  assert.deepEqual(ast.meta, {});
  assert.deepEqual(ast.blocks[0], { t: 'Para', c: [S('bad')] });
  assert.equal(ast.blocks[1].t, 'Para');
  assert.deepEqual(ast.blocks.at(-1), { t: 'Para', c: W('[1] Lone note') });
  assert.equal(ast.blocks.length, 3);
});
