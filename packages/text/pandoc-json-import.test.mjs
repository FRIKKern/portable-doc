// SPDX-License-Identifier: Apache-2.0
// fromPandocJson: Pandoc's JSON AST (pandoc -t json) reads as a doc, its addresses pass safeUrl and safeImageUrl,
// raw blocks stay code, the words of the file stay words, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { format } from './formats/pandoc-json.js';
import { fromPandocJson, pandocRoot } from './pandoc-json-import.js';
import { toPandocJson } from './pandoc-json.js';

// A file in the shape pandoc 3 writes (api 1.23.1), with every node the reader maps; also import's claims sample.
const FILE = fs.readFileSync(new URL('../cli/fixtures/import-claims/pandoc-json.json', import.meta.url), 'utf8');
const t = (value) => ({ type: 'text', value });
const s = (c) => ({ t: 'Str', c });
const para = (...c) => ({ t: 'Para', c });
const ast = (blocks, version = [1, 23, 1]) => JSON.stringify({ 'pandoc-api-version': version, meta: {}, blocks });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

test('a pandoc 3 file reads as its meta and every mapped node: headings, marks, links, maths, notes, lists, quotes, code, tables, figures and callouts', () => {
  const { doc, notices } = fromPandocJson(FILE);
  assert.equal(validate(doc).ok, true, JSON.stringify(validate(doc)));
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.meta, { author: ['Kari Nordmann', 'Ola Nordmann'], date: '2026-12-01', lang: 'nb', tags: ['camp', 'gear'] });
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: [t('Set up')], id: 'set-up' },
    {
      type: 'paragraph',
      content: [
        t('Pack '), { type: 'em', children: [t('water')] }, t(', '), { type: 'strong', children: [t('stove')] }, t(' '), { type: 'underline', children: [t('pegs')] }, t(' '),
        { type: 'strikethrough', children: [t('rope')] }, t(' m'), { type: 'text', value: '2', marks: ['sup'] }, t(' H'), { type: 'text', value: '2', marks: ['sub'] },
        t('O map \u201cnow\u201d here '), { type: 'code', value: 'ls -a' }, t(' '), { type: 'code', value: 'e=mc^2' }, t(' '),
        { type: 'link', href: 'https://example.com/map', children: [t('the map')] }, t(' '), { type: 'code', value: '<br>' }, t('[1]\nSee [@key] and evil.'),
      ],
    },
    { type: 'image', src: 'img/logo.png', alt: 'logo' },
    { type: 'equation', tex: 'a^2+b^2=c^2', display: true },
    { type: 'list', ordered: false, items: [[t('one')], { content: [t('two')], children: [{ type: 'list', ordered: false, items: [[t('inner')]] }] }] },
    { type: 'list', ordered: true, items: [[t('first')], [t('second')]], start: 3 },
    { type: 'list', ordered: false, items: [[{ type: 'strong', children: [t('tent')] }, t(': a shelter')]] },
    { type: 'blockquote', content: [t('Leave no trace.')] },
    { type: 'code', value: 'def pack\n  bag\nend', lang: 'ruby' },
    { type: 'code', value: '<div>raw</div>', lang: 'html' },
    { type: 'divider' },
    { type: 'figure', caption: 'Gear list', child: { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove and pot')], []]] } },
    { type: 'figure', caption: 'The map', child: { type: 'image', src: 'map.png', alt: 'The map' } },
    { type: 'callout', tone: 'info', content: [t('Boil water.')] },
    { type: 'callout', tone: 'warning', title: 'Thin ice', content: [t('Mind the ice.')] },
    { type: 'paragraph', content: [t('Plain div.')] },
    { type: 'footnote', notes: [{ text: 'Check twice.' }] },
  ]);
  assert.deepEqual(notices.map(({ code, path, count }) => ({ code, path, count })), [{ code: 'table_spans_dropped', path: '/blocks/11', count: 1 }]);
});

test('a callout\'s title attribute is its title: what toPandocJson writes reads back with it, and a title saying only the tone is none', () => {
  const callouts = [
    { type: 'callout', tone: 'warning', title: 'Mind the cliff', content: [t('Stay on the path.')] },
    { type: 'callout', tone: 'success', title: 'Pack light', content: [t('Less is more.')], slots: { body: [{ type: 'paragraph', content: [t('Really.')] }] } },
    { type: 'callout', tone: 'info', content: [t('No title.')] },
  ];
  const { doc, notices } = fromPandocJson(toPandocJson({ blocks: callouts }));
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks, callouts);
  assert.deepEqual(notices, []);
  // ::: {.note title="…"} in Pandoc's Markdown is the same attribute; a lead title Div still wins, and a div of no tone stays its blocks.
  const div = (classes, pairs, ...blocks) => ({ t: 'Div', c: [['', classes, pairs], blocks] });
  const lead = div(['title'], [], para(s('Lead')));
  const read = fromPandocJson(ast([div(['note'], [['title', ' Two\n words ']], para(s('a'))), div(['note'], [['title', 'Other']], lead, para(s('b'))), div(['note'], [['title', 'note']], para(s('c'))), div(['box'], [['title', 'Not a callout']], para(s('d')))])).doc;
  assert.deepEqual(read.blocks, [
    { type: 'callout', tone: 'info', title: 'Two words', content: [t('a')] },
    { type: 'callout', tone: 'info', title: 'Lead', content: [t('b')] },
    { type: 'callout', tone: 'info', content: [t('c')] },
    { type: 'paragraph', content: [t('d')] },
  ]);
});

test('api 1.22 and 1.23 read with no notice; any other version reads with one notice', () => {
  assert.deepEqual(fromPandocJson(ast([para(s('hi'))], [1, 22, 5])).notices, []);
  const { doc, notices } = fromPandocJson(ast([para(s('hi')), para(s('there'))], [1, 24]));
  assert.deepEqual(doc.blocks.map((b) => b.content), [[t('hi')], [t('there')]]);
  assert.deepEqual(notices.map(({ code, version }) => ({ code, version })), [{ code: 'pandoc_api_unknown', version: '1.24' }]);
  assert.equal(fromPandocJson('{"blocks": [').failure?.kind, 'usage');
  assert.equal(fromPandocJson('{"blocks": []}').failure?.kind, 'usage');
});

test('an unknown node keeps its words, one notice a node type', () => {
  const odd = { t: 'Oddity', c: [s('kept')] };
  const { doc, notices } = fromPandocJson(ast([{ t: 'Gizmo', c: [[para(s('one'))]] }, para(s('a '), odd, s(' b'), odd), { t: 'Gizmo', c: [] }]));
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('one')] }, { type: 'paragraph', content: [t('a kept bkept')] }]);
  assert.deepEqual(notices.map(({ code, kind, count, path }) => ({ code, kind, count, path })), [
    { code: 'markup_kept_as_text', kind: 'Gizmo', count: 2, path: '/blocks/0' },
    { code: 'markup_kept_as_text', kind: 'Oddity', count: 2, path: '/blocks/1' },
  ]);
});

test('{ } < > in the file stay text, as written; unsafe and outside addresses keep their words', () => {
  const link = (words, url) => ({ t: 'Link', c: [['', [], []], [s(words)], [url, '']] });
  const image = (alt, url) => ({ t: 'Image', c: [['', [], []], [s(alt)], [url, '']] });
  const { doc } = fromPandocJson(ast([
    { t: 'Header', c: [2, ['', [], []], [s('<i>{h}</i')]] },
    para(s('A {brace} and <script>alert(1)</script>'), { t: 'Strong', c: [s('{x} <y>')] }),
    para(link('bad', 'javascript:alert(1)'), link('up', '../secret.json'), image('pic', '../../etc/x.png'), image('dot', 'data:image/svg+xml,<svg/>')),
  ]));
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks[0].content, [t('<i>{h}</i')]);
  assert.deepEqual(doc.blocks[1].content, [t('A {brace} and <script>alert(1)</script>'), { type: 'strong', children: [t('{x} <y>')] }]);
  assert.deepEqual(doc.blocks[2].content, [t('baduppicdot')]);
  assert.equal(JSON.stringify(doc).includes('"href"') || JSON.stringify(doc).includes('"src"'), false);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const n = 20_000;
  const wrap = (open, inner) => `${open.repeat(n)}${inner}${']}'.repeat(n)}`;
  const word = '{"t":"Str","c":"word"}';
  const cell = '[["",[],[]],{"t":"AlignDefault"},1,1,[]]';
  const row = `[["",[],[]],[${Array(1000).fill(cell).join(',')}]]`;
  const hostile = [
    ['a 20,000-deep nest of BlockQuote', `{"pandoc-api-version":[1,23,1],"meta":{},"blocks":[${wrap('{"t":"BlockQuote","c":[', `{"t":"Para","c":[${word}]}`)}]}`, 1000],
    ['a 20,000-deep nest of Emph', `{"pandoc-api-version":[1,23,1],"meta":{},"blocks":[{"t":"Para","c":[${wrap('{"t":"Emph","c":[', word)}]}]}`, 1000],
    ['a 5 MB Str', ast([para(s('word'.repeat(1_250_000)))]), 1000],
    ['a Table of 1,000 by 1,000 cells', `{"pandoc-api-version":[1,23,1],"meta":{},"blocks":[{"t":"Table","c":[["",[],[]],[null,[]],[],[["",[],[]],[]],[[["",[],[]],0,[],[${Array(1000).fill(row).join(',')}]]],[["",[],[]],[]]]}]}`, null],
  ];
  for (const [what, input, extra] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromPandocJson(input, extra === null ? undefined : { budget: input.length + extra }));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    if (extra !== null) assert.ok(strings(doc).join(' ').includes('word'), what);
  }
});

test('the format file reads its sample, and a .json is its only by a pandoc-api-version root', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list']);
  assert.deepEqual(format.ends, ['pandoc', 'json']);
  assert.equal(pandocRoot(FILE), true);
  assert.equal(format.root('{}', 'pandoc'), true);
  for (const other of ['{"title":"Doc","blocks":[]}', '{"openapi":"3.0.0","info":{"pandoc-api-version":1}}', '[{"pandoc-api-version":[1,23]}]', '']) assert.equal(pandocRoot(other), false, other);
});

test('anything at all reads without throwing, as a valid doc or a failure', () => {
  const odd = [undefined, '', 'null', '[]', '{"pandoc-api-version":[],"blocks":[null,1,"x",{},{"t":"Para"},{"t":"Header","c":[9]},{"t":"Table","c":[]},{"t":"Div","c":[]},{"t":"OrderedList","c":[[]]}]}'];
  for (const input of odd) {
    const { doc, failure } = fromPandocJson(input);
    assert.ok(failure || validate(doc).ok, String(input));
  }
});

test('a list of ☐ and ☒ items, which toPandocJson writes for a checklist, reads back as that checklist', () => {
  const blocks = [
    { type: 'list', ordered: false, task: true, items: [{ content: [t('pack water')], checked: true }, { content: [t('check the stove')], checked: false }] },
    {
      type: 'list', ordered: true, start: 4, task: true, items: [
        { content: [{ type: 'strong', children: [t('bold')] }, t(' first')], checked: true },
        { content: [], checked: false, children: [{ type: 'list', ordered: false, task: true, items: [{ content: [t('nested')], checked: true }] }] },
      ],
    },
  ];
  const inside = { type: 'list', ordered: false, task: true, items: [{ content: [t('inside')], checked: false }] };
  const all = [...blocks, { type: 'callout', tone: 'success', content: [t('tip')], slots: { body: [inside] } }];
  for (const runs of [false, true]) {
    const { doc, notices } = fromPandocJson(toPandocJson({ blocks: all }, { runs }));
    assert.deepEqual(validate(doc), { ok: true });
    assert.deepEqual(notices, []);
    assert.deepEqual(doc.blocks, [...blocks, { type: 'callout', tone: 'success', content: [t('tip')], slots: { body: [inside] } }]);
  }
  // pandoc's own task list, - [x] done, is the same Plain: ☒, a Space, the words.
  const box = (c, ...rest) => [{ t: 'Plain', c: [s(c), { t: 'Space' }, ...rest] }];
  assert.deepEqual(fromPandocJson(ast([{ t: 'BulletList', c: [box('☒', s('done')), box('☐', s('to'), { t: 'Space' }, s('do'))] }])).doc.blocks, [
    { type: 'list', ordered: false, task: true, items: [{ content: [t('done')], checked: true }, { content: [t('to do')], checked: false }] },
  ]);
  // A list where only some items lead with a box is no checklist: its words stay as written.
  assert.deepEqual(fromPandocJson(ast([{ t: 'BulletList', c: [box('☐', s('a')), [{ t: 'Plain', c: [s('plain')] }]] }])).doc.blocks, [
    { type: 'list', ordered: false, items: [[t('☐ a')], [t('plain')]] },
  ]);
  // A box with no Space after it is a word, not a box; so is a box that is not the item's first node.
  assert.deepEqual(fromPandocJson(ast([{ t: 'BulletList', c: [[{ t: 'Plain', c: [s('☒done')] }], [{ t: 'Plain', c: [s('☒'), s('x')] }]] }])).doc.blocks, [
    { type: 'list', ordered: false, items: [[t('☒done')], [t('☒x')]] },
  ]);
  assert.deepEqual(fromPandocJson(ast([{ t: 'BulletList', c: [[{ t: 'Plain', c: [{ t: 'Emph', c: [s('☒')] }, { t: 'Space' }, s('x')] }]] }])).doc.blocks, [
    { type: 'list', ordered: false, items: [[{ type: 'em', children: [t('☒')] }, t(' x')]] },
  ]);
});

test('a long checklist and one nested deep read in under 1 s', () => {
  const item = (c) => [{ t: 'Plain', c: [s(c), { t: 'Space' }, s('item')] }];
  const long = ast([{ t: 'BulletList', c: Array.from({ length: 100_000 }, (_, k) => item(k % 2 ? '☒' : '☐')) }]);
  const { doc } = underBudget(1000, () => fromPandocJson(long));
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.blocks[0].task, true);
  assert.equal(doc.blocks[0].items.length, 100_000);
  let deep = item('☐');
  for (let k = 0; k < 200; k++) deep = [...item('☒'), { t: 'BulletList', c: [deep] }];
  const nested = underBudget(1000, () => fromPandocJson(ast([{ t: 'BulletList', c: [deep] }])));
  assert.equal(validate(nested.doc).ok, true);
  assert.equal(nested.doc.blocks[0].task, true);
});

test("a callout's title comes before its words where the callout is read as words, in a list, a quote or a cell", () => {
  const read = (json) => {
    const { doc, notices } = importText('a.json', json);
    assert.equal(validate(doc).ok, true);
    assert.deepEqual(notices, []);
    return doc.blocks;
  };
  const box = (title) => ({ t: 'Div', c: [['', ['warning'], [['title', title]]], [para(s('inside'))]] });
  assert.deepEqual(read(ast([{ t: 'BulletList', c: [[para(s('one')), box('Thin ice')]] }])), [{ type: 'list', ordered: false, items: [[t('one Thin ice inside')]] }]);
  assert.deepEqual(read(ast([{ t: 'BlockQuote', c: [para(s('a')), box('Thin ice')] }])), [{ type: 'blockquote', content: [t('a\nThin ice inside')] }]);
  // A title that only says the tone is none, as it is for a callout of its own.
  assert.deepEqual(read(ast([{ t: 'BlockQuote', c: [box('Warning')] }])), [{ type: 'blockquote', content: [t('inside')] }]);
  // What toPandocJson writes reads back with the title.
  const own = toPandocJson({ blocks: [{ type: 'list', items: [{ content: [t('one')], children: [{ type: 'callout', tone: 'warning', title: 'Thin ice', content: [t('inside')] }] }] }] });
  assert.deepEqual(read(own), [{ type: 'list', ordered: false, items: [[t('one Thin ice inside')]] }]);
});
