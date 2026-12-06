// toPandocJson writes a doc as Pandoc's JSON document tree (pandoc-types 1.23), for pandoc -f json:
// meta, Header with the anchor as its id, Para of Str and Space, every mark, Link, Image, Note at the
// marker, BulletList, OrderedList, DefinitionList, BlockQuote, CodeBlock, the 1.23 Table, Figure,
// a callout as a Div, Math and HorizontalRule. The tree is serialised by JSON.stringify alone, so
// { } < > " \ in doc text stay text in a Str and no text opens a node. Pandoc is not run here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keeps, toPandocJson, writer } from './writers/pandoc-json.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, text) => ({ type: 'heading', level, content: [t(text)] });

const GUIDE = {
  title: 'Field guide',
  meta: { author: ['Ann Lee', 'Bo Ek'], date: '2026-12-01', lang: 'en', description: 'How to walk', keywords: ['hiking', 'safety'] },
  blocks: [
    h(1, 'Setup'),
    p(t('Bring '), t('water', ['strong']), t(', '), t('cold', ['em']), t(', '), t('under', ['underline']), t(', '), t('gone', ['strike']), t(', x'), t('2', ['sup']), t(', H'), t('2', ['sub']), t('O and '), t('pd go', ['code']), t('; see '), t('the trail', [{ type: 'link', href: 'https://example.com/trail' }]), t(' and the rules[1].')),
    { type: 'figure', caption: 'The ridge at dawn', child: { type: 'image', src: 'https://example.com/ridge.png', alt: 'Ridge' } },
    h(2, 'Packing'),
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, start: 3, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['strong'])], children: [p(t('A pile of stones'))] }] },
    h(3, 'Weights'),
    { type: 'figure', caption: 'Pack weights', child: { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]]] } },
    { type: 'code', lang: 'sh', value: 'echo "{x}"\n' },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')] },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'equation', tex: 'E = mc^2', display: true },
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'Posted at the gate.' }] },
  ],
};

// The tree pandoc 3 (pandoc-types 1.23) reads, written out by hand in its JSON shape.
const NA = ['', [], []];
const S = (c) => ({ t: 'Str', c });
const SP = { t: 'Space' };
const say = (s) => s.split(' ').flatMap((w, i) => (i ? [SP, S(w)] : [S(w)]));
const Para = (...c) => ({ t: 'Para', c });
const Plain = (...c) => ({ t: 'Plain', c });
const MI = (s) => ({ t: 'MetaInlines', c: say(s) });
const AD = { t: 'AlignDefault' };
const cell = (s) => [NA, AD, 1, 1, [Plain(...say(s))]];

const EXPECTED = {
  'pandoc-api-version': [1, 23, 1],
  meta: {
    author: { t: 'MetaList', c: [MI('Ann Lee'), MI('Bo Ek')] },
    date: MI('2026-12-01'),
    description: MI('How to walk'),
    keywords: { t: 'MetaList', c: [MI('hiking'), MI('safety')] },
    lang: MI('en'),
    title: MI('Field guide'),
  },
  blocks: [
    { t: 'Header', c: [1, ['setup', [], []], [S('Setup')]] },
    Para(
      S('Bring'), SP, { t: 'Strong', c: [S('water')] }, S(','), SP, { t: 'Emph', c: [S('cold')] }, S(','), SP,
      { t: 'Underline', c: [S('under')] }, S(','), SP, { t: 'Strikeout', c: [S('gone')] }, S(','), SP, S('x'),
      { t: 'Superscript', c: [S('2')] }, S(','), SP, S('H'), { t: 'Subscript', c: [S('2')] }, S('O'), SP, S('and'), SP,
      { t: 'Code', c: [NA, 'pd go'] }, S(';'), SP, S('see'), SP,
      { t: 'Link', c: [NA, say('the trail'), ['https://example.com/trail', '']] },
      SP, S('and'), SP, S('the'), SP, S('rules'), { t: 'Note', c: [Para(...say('Posted at the gate.'))] }, S('.'),
    ),
    { t: 'Figure', c: [NA, [null, [Plain(...say('The ridge at dawn'))]], [Plain({ t: 'Image', c: [NA, [S('Ridge')], ['https://example.com/ridge.png', '']] })]] },
    { t: 'Header', c: [2, ['packing', [], []], [S('Packing')]] },
    { t: 'BulletList', c: [[Plain(S('Food')), { t: 'OrderedList', c: [[3, { t: 'Decimal' }, { t: 'Period' }], [[Plain(S('bread'))], [Plain(S('cheese'))]]] }], [Plain(S('Tent'))]] },
    { t: 'DefinitionList', c: [[[S('Cairn')], [[Para(...say('A pile of stones'))]]]] },
    { t: 'Header', c: [3, ['weights', [], []], [S('Weights')]] },
    {
      t: 'Table',
      c: [NA, [null, [Plain(...say('Pack weights'))]], [[AD, { t: 'ColWidthDefault' }], [AD, { t: 'ColWidthDefault' }]], [NA, [[NA, [cell('Item'), cell('Weight')]]]], [[NA, 0, [], [[NA, [cell('Tent'), cell('2 kg')]]]]], [NA, []]],
    },
    { t: 'CodeBlock', c: [['', ['sh'], []], 'echo "{x}"'] },
    { t: 'Div', c: [['', ['warning'], [['title', 'Storms']]], [Para(...say('Turn back early'))]] },
    { t: 'BlockQuote', c: [Para(...say('Leave no trace.')), Para(S('—'), SP, ...say('The ranger'))] },
    Para({ t: 'Math', c: [{ t: 'DisplayMath' }, 'E = mc^2'] }),
    { t: 'HorizontalRule' },
  ],
};

test('a doc with meta, three heading levels, every mark, a link, a captioned image, a note, each list kind, a quote, code, a captioned table, a callout, math and a divider writes the expected tree', () => {
  const out = toPandocJson(GUIDE);
  assert.ok(out.endsWith('}\n') && !out.slice(0, -1).includes('\n'), 'one line of JSON and a line end');
  assert.deepEqual(JSON.parse(out), EXPECTED);
});

test('{ } < > " and \\ in doc text stay text in a Str, and no text opens a node', () => {
  const sly = '"}]},{"t":"RawBlock","c":["html","<script>x</script>"]},{"t":"Str","c":"';
  const doc = { title: 'A {b} <c>', blocks: [p(t('a {b} <c> "d" \\e')), p(t(sly)), { type: 'code', lang: 'js', value: 'if (a < b) { "\\n" }' }] };
  const out = toPandocJson(doc);
  const tree = JSON.parse(out);
  const strs = tree.blocks[0].c.filter((n) => n.t === 'Str').map((n) => n.c);
  assert.deepEqual(strs, ['a', '{b}', '<c>', '"d"', '\\e']);
  assert.ok(out.includes('"c":"\\"d\\""') && out.includes('"c":"\\\\e"'), 'the quote and the backslash are JSON escapes');
  assert.deepEqual(tree.blocks[1], Para(S(sly)));
  assert.ok(!JSON.stringify(tree).includes('"t":"RawBlock"'), 'no RawBlock node');
  assert.deepEqual(tree.blocks[2], { t: 'CodeBlock', c: [['', ['js'], []], 'if (a < b) { "\\n" }'] });
  assert.deepEqual(tree.meta.title, MI('A {b} <c>'));
  assert.equal(tree.blocks.length, 3);
});

test('the same doc writes the same bytes twice; an empty doc writes the bare tree', () => {
  assert.equal(toPandocJson(GUIDE), toPandocJson(structuredClone(GUIDE)));
  assert.equal(toPandocJson({ blocks: [] }), '{"pandoc-api-version":[1,23,1],"meta":{},"blocks":[]}\n');
  assert.equal(toPandocJson([p()]), toPandocJson([]));
});

test('a note no marker names stays as a [n] paragraph; a task list keeps its boxes; a refused address keeps its words', () => {
  const tree = JSON.parse(toPandocJson([
    p(t('Go '), t('here', [{ type: 'link', href: 'javascript:alert(1)' }])),
    { type: 'list', task: true, items: [{ content: [t('Pack')], checked: true }, { content: [t('Leave')] }] },
    { type: 'footnote', notes: [{ text: 'Spare note' }] },
  ]));
  assert.deepEqual(tree.blocks, [
    Para(S('Go'), SP, S('here')),
    { t: 'BulletList', c: [[Plain(S('☒'), SP, S('Pack'))], [Plain(S('☐'), SP, S('Leave'))]] },
    Para(S('[1]'), SP, ...say('Spare note')),
  ]);
});

test('the writer file gives render its pandoc-json row and the registry its Pandoc JSON writer, parsed as JSON', () => {
  assert.equal(writer.format.name, 'pandoc-json');
  assert.equal(writer.format.ending, 'json');
  assert.equal(writer.format.write(GUIDE), toPandocJson(GUIDE));
  const [entry] = writer.registry;
  assert.equal(entry.write(GUIDE.blocks).output, toPandocJson(GUIDE.blocks));
  assert.deepEqual(keeps['Pandoc JSON'].parse, { parse: { as: 'json' } });
});
