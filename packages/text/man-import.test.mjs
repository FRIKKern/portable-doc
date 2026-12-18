// SPDX-License-Identifier: Apache-2.0
// fromMan: a man page reads as a doc, every shared case toMan writes reads back with its words, requests
// that read or run are never acted on, and hostile inputs end in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_DEPTH, validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { toMan } from './man.js';
import { fromMan } from './man-import.js';
import { format } from './formats/man.js';
import { CELL_WORK, IMPORT_WORK } from './import-work.js';

const t = (value) => ({ type: 'text', value });
const b = (value) => ({ type: 'strong', children: [t(value)] });
const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const PAGE = String.raw`.\" Written by hand.
.TH PACK 1 2026-01-05 "pack 2.0" "User Commands"
.SH NAME
pack \- fill a bag
.SH SYNOPSIS
.B pack
[\fIoptions\fR] \fIitem\fR...
.SH OPTIONS
.TP
.BR \-w ", " \-\-water
Pack water\(em always.
.TP
.B \-t
Bring the tent.
.RS
It\(aqs heavy.
.RE
.PP
See the
.UR https://example.com/pack
project page
.UE .
.SH EXAMPLE
.EX
pack \-w tent \e
  map
.EE
.SH SEE ALSO
.BR unpack (1),
.BR tent (5),
.BR gone (1)
`;

test('a man page reads as a title and date, headings, an option table, a link, code and SEE ALSO links to pages beside it', () => {
  const asked = [];
  const { doc, notices } = fromMan(PAGE, undefined, { beside: (name) => asked.push(name) && name !== 'gone.1' });
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'PACK');
  assert.deepEqual(doc.meta, { date: '2026-01-05' });
  assert.deepEqual(doc.blocks.map((x) => x.type), ['heading', 'paragraph', 'heading', 'paragraph', 'heading', 'table', 'paragraph', 'heading', 'code', 'heading', 'paragraph']);
  const [name, said, , synopsis, options, table, see, , code, also, links] = doc.blocks;
  assert.deepEqual(name, { type: 'heading', level: 2, content: [t('NAME')] });
  assert.deepEqual(said.content, [t('pack - fill a bag')]);
  assert.deepEqual(synopsis.content, [b('pack'), t(' ['), { type: 'em', children: [t('options')] }, t('] '), { type: 'em', children: [t('item')] }, t('...')]);
  assert.deepEqual(options.content, [t('OPTIONS')]);
  assert.deepEqual(table.rows, [
    [[b('-w'), t(', '), b('--water')], [t('Pack water\u2014 always.')]],
    [[b('-t')], [t('Bring the tent. It\'s heavy.')]],
  ]);
  assert.deepEqual(see.content, [t('See the '), { type: 'link', href: 'https://example.com/pack', children: [t('project page')] }, t('.')]);
  assert.deepEqual(code, { type: 'code', value: 'pack -w tent \\\n  map' });
  assert.deepEqual(also.content, [t('SEE ALSO')]);
  assert.deepEqual(links.content, [
    { type: 'link', href: './unpack.1', children: [t('unpack(1)')] },
    t(', '),
    { type: 'link', href: './tent.5', children: [t('tent(5)')] },
    t(', gone(1)'),
  ]);
  assert.deepEqual(asked, ['unpack.1', 'tent.5', 'gone.1'], 'only SEE ALSO names are asked about');
  // With no way to look beside the input, the names stay words.
  assert.deepEqual(fromMan(PAGE).doc.blocks.at(-1).content, [t('unpack(1), tent(5), gone(1)')]);
});

test('requests that read or run are never acted on, definitions are never expanded, other macros keep their words', () => {
  const asked = [];
  const page = '.TH X 1\n.so /etc/passwd\n.mso an.tmac\n.sy rm -rf /\n.pi cat\n.nx other.1\n.de xx\n.sy touch x\n.xx\n..\n.ds q secret\n.xx\n.UR javascript:alert(1)\nbad\n.UE\n.ZZ kept words\n.ZZ more\n';
  const { doc, notices } = fromMan(page, undefined, { beside: (name) => asked.push(name) });
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(asked, []);
  assert.deepEqual(notices.map((n) => [n.code, n.kind, n.count]), [
    ['include_not_followed', 'so', 1],
    ['include_not_followed', 'mso', 1],
    ['markup_kept_as_text', 'sy', 1],
    ['markup_kept_as_text', 'pi', 1],
    ['markup_kept_as_text', 'nx', 1],
    ['markup_kept_as_text', 'de', 1],
    ['markup_kept_as_text', 'ds', 1],
    ['markup_kept_as_text', 'xx', 1],
    ['markup_kept_as_text', 'ZZ', 2],
  ]);
  assert.equal(JSON.stringify(doc).includes('href'), false);
  assert.deepEqual(strings(doc.blocks), ['bad kept words more']);
});

test('an mdoc page gets headings, paragraphs and code; its other macros keep their words', () => {
  const { doc, notices } = fromMan('.Dd $Mdocdate: May 3 2026 $\n.Dt PACK 1\n.Os\n.Sh NAME\n.Nm pack\n.Nd fill a bag\n.Sh DESCRIPTION\nPacks.\n.Pp\nUse\n.Fl w\nfor water.\n.Bd -literal\npack -w\n.Ed\n.Sh SEE ALSO\n.Xr unpack 1\n', undefined, { beside: () => true });
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'PACK');
  assert.equal(doc.meta.date, '2026-05-03');
  assert.deepEqual(doc.blocks.map((x) => [x.type, strings(x).join('|')]), [
    ['heading', 'NAME'],
    ['paragraph', 'pack fill a bag'],
    ['heading', 'DESCRIPTION'],
    ['paragraph', 'Packs.'],
    ['paragraph', 'Use -w for water.'],
    ['code', 'pack -w'],
    ['heading', 'SEE ALSO'],
    ['paragraph', './unpack.1|unpack(1)'],
  ]);
  assert.deepEqual(notices.map((n) => n.kind), ['Nm', 'Nd', 'Fl', 'Xr']);
});

test('the format file claims a page by its .TH or .Dd line and reads its sample', () => {
  assert.deepEqual(format.ends, ['man', '1', '2', '3', '4', '5', '6', '7', '8']);
  for (const page of ['.TH X 1\n', ".\\\" c\n'\\\" t\n\n.TH X 1\n", '.Dd May 3, 2026\n']) assert.equal(format.root(page, '1'), true, page);
  for (const other of ['Release 1\n', '.SH X\n.TH X 1\n', '.THING\n']) assert.equal(format.root(other, '1'), false, other);
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'PACK');
  assert.deepEqual(doc.blocks.map((x) => x.type), ['heading', 'paragraph', 'heading', 'table', 'heading', 'code']);
});

test('every shared case written by toMan imports back with every word the page holds', async () => {
  let seen = 0;
  for (const { name, blocks } of await fixtureCases()) {
    seen++;
    const out = toMan({ blocks });
    const { doc } = fromMan(out);
    assert.equal(validate(doc).ok, true, name);
    const back = new Set(wordsIn(strings(doc).join(' ')));
    // The words the page shows: its own words once its escapes are read.
    const shown = new Set(wordsIn(out.replace(/\\(?:f\[[A-Z]*\]|\[[a-z]{2}\]|.)/g, ' ')));
    const lost = [...new Set(wordsIn(strings(blocks).join(' ')))].filter((w) => shown.has(w) && !back.has(w));
    assert.deepEqual(lost, [], name);
  }
  assert.ok(seen > 100, 'no shared cases');
});

test('hostile inputs end in under 1 s, and past a small budget with its notice', () => {
  const hostile = [
    ['60,000 nested .RS', `.TH X 1\n${'.RS\n'.repeat(60_000)}deep words\n${'.RE\n'.repeat(60_000)}`, 'deep words'],
    ['a .de that calls itself', `.TH X 1\n.de xx\n.xx\n..\n${'.xx\n'.repeat(60_000)}after words\n`, 'after words'],
    ['a 4 MB line of escapes', `.TH X 1\n${'\\(em\\fB\\[u00E9]\\*(xx\\'.repeat(200_000)}words\n`, 'words'],
  ];
  for (const [what, input, word] of hostile) {
    const { doc } = underBudget(1000, () => fromMan(input));
    assert.equal(validate(doc).ok, true, what);
    assert.ok(strings(doc).join(' ').includes(word), what);
    const small = underBudget(1000, () => fromMan(input, { budget: 100_000 }));
    assert.equal(validate(small.doc).ok, true, what);
    assert.equal(small.notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(small.doc.blocks.at(-1).type, 'paragraph', what);
  }
});

test('a list toMan writes inside an item reads back nested in that item, not as lists beside it', () => {
  const ol = (...words) => ({ type: 'list', ordered: true, items: words.map((w) => [t(w)]) });
  const ul = (...items) => ({ type: 'list', ordered: false, items });
  const blocks = [ul({ content: [t('fruit')], children: [ol('apple', 'pear')] }, { content: [t('bread')], children: [ul([t('rye')], [t('wheat')])] }, [t('milk')])];
  const page = toMan({ blocks });
  assert.match(page, /^\.RS$/m, 'toMan writes the inner lists inside .RS');
  const { doc, notices } = fromMan(page);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks, blocks);
  // Words after the inner list's .RE, or after a .PP that ends it inside the .RS, stay the outer item's.
  const by = fromMan('.IP "\\[bu]" 4\nfruit\n.RS\n.IP "1." 4\napple\n.PP\nripe\n.RE\nsweet\n.IP "\\[bu]" 4\nmilk\n').doc;
  assert.deepEqual(by.blocks, [ul({ content: [t('fruit ripe sweet')], children: [ol('apple')] }, [t('milk')])]);
});

test('lists inside items nest as deep as validate allows, then the deeper items join the deepest list, in linear time', () => {
  const n = 60_000;
  const input = `.TH X 1\n${'.IP "\\[bu]" 4\nw\n.RS\n'.repeat(n)}end\n${'.RE\n'.repeat(n)}.IP "\\[bu]" 4\nlast\n`;
  const { doc, notices } = underBudget(1000, () => fromMan(input));
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  let lists = 0;
  let at = doc.blocks[0];
  for (; !Array.isArray(at.items[0]); at = at.items[0].children[0]) lists++;
  assert.equal(lists + 1, MAX_DEPTH);
  assert.equal(at.items.length, n - MAX_DEPTH + 1);
  assert.deepEqual(at.items.at(-1), [t('w end')]);
  assert.equal(doc.blocks.length, 1);
  assert.deepEqual(doc.blocks[0].items.at(-1), [t('last')]);
});

test('an item of another kind past the deepest list joins it, and the lists around it stay one', () => {
  const src = `${'.IP "*" 4\nw\n.RS\n'.repeat(MAX_DEPTH)}.IP "1." 4\ninner\n${'.RE\n'.repeat(MAX_DEPTH)}.IP "*" 4\nlast\n`;
  const { doc, notices } = fromMan(src);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.equal(doc.blocks.length, 1);
  assert.deepEqual(doc.blocks[0].items.at(-1), [t('last')]);
  let lists = 1;
  let at = doc.blocks[0];
  for (; !Array.isArray(at.items[0]); at = at.items[0].children[0]) lists++;
  assert.equal(lists, MAX_DEPTH);
  assert.deepEqual(at, { type: 'list', ordered: false, items: [[t('w')], [t('inner')]] });
});

test('a ragged tbl table is charged every padded cell, so a wide row beside many short ones is cut, not squared', () => {
  const cellsOf = (doc) => doc.blocks.filter((x) => x.type === 'table').reduce((n, x) => n + [x.head ?? [], ...x.rows].reduce((m, r) => m + r.length, 0), 0);
  const wide = (n) => `${'a\t'.repeat(n)}a`;
  const short = (n) => 'x\n'.repeat(n);
  for (const [what, n, limits, rows] of [
    ['a wide row, then short rows', 4000, undefined, (n) => `${wide(n)}\n${short(n)}`],
    ['short rows, then a wide row', 4000, undefined, (n) => `${short(n)}${wide(n)}\n`],
    ['a wide row, then short rows, small budget', 300, { budget: 100_000 }, (n) => `${wide(n)}\n${short(n)}`],
  ]) {
    const input = `.TH X 1\n.TS\nl.\n${rows(n)}.TE\nlast words\n`;
    const { doc, notices } = underBudget(1000, () => fromMan(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.ok(cellsOf(doc) * CELL_WORK <= (limits?.budget ?? IMPORT_WORK.budget), `${what}: ${cellsOf(doc)} cells`);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc.blocks.at(-1)).join(' ').endsWith('.TE last words'), what);
  }
  // A ragged table inside the budget is still padded to its widest row, with no notice.
  const { doc, notices } = fromMan('.TS\nl.\na\tb\tc\nd\n.TE\n');
  assert.deepEqual(doc.blocks, [{ type: 'table', rows: [[[t('a')], [t('b')], [t('c')]], [[t('d')], [], []]] }]);
  assert.deepEqual(notices, []);
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '.', "'", '.TH', '.TP', '.TP\n.TP\n', '.IP', '.IP "\\(bu"', '.RE\n.RE', '.UR', '.UE', '.EX', '.TS', '.TS\nl.\na\tb', '.de', '..', '\\', '\\f', '\\[', '\\(', '\\[u0000]', '\\[uD800]', '.SH', '.SH\n', '.Dd', '.Bd -literal', '.Xr', '.Fl']) {
    assert.equal(validate(fromMan(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});

test("a quote's cite, which toMan writes as the paragraph \\[em] name after its words, reads back as that cite", () => {
  const quote = { type: 'blockquote', content: [t('Go '), b('slowly'), t('.')], cite: 'Ada Example-Lee' };
  const { doc, notices } = fromMan(toMan({ blocks: [{ type: 'heading', level: 2, content: [t('Words')] }, quote] }));
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks.slice(1), [quote]);
  // A quote whose only paragraph opens with an em dash keeps it as words; so does a marked run, or one in another .RS.
  const lone = fromMan('.RS\n.PP\n\\[em] Ada\n.RE\n').doc.blocks;
  assert.deepEqual(lone, [{ type: 'blockquote', content: [t('— Ada')] }]);
  const marked = fromMan('.RS\n.PP\nGo.\n.PP\n\\[em] \\f[B]Ada\\f[R]\n.RE\n').doc.blocks;
  assert.deepEqual(marked, [{ type: 'blockquote', content: [t('Go.')] }, { type: 'blockquote', content: [t('— '), b('Ada')] }]);
  const apart = fromMan('.RS\n.PP\nGo.\n.RE\n.RS\n.PP\n\\[em] Ada\n.RE\n').doc.blocks;
  assert.deepEqual(apart, [{ type: 'blockquote', content: [t('Go.')] }, { type: 'blockquote', content: [t('— Ada')] }]);
  // Words then a cite, many times over, read in linear time: each cite joins the quote just before it.
  const n = 40_000;
  const many = underBudget(1000, () => fromMan('.RS\n.PP\nGo.\n.PP\n\\[em] Ada\n.RE\n'.repeat(n)));
  assert.equal(many.doc.blocks.length, n);
  assert.deepEqual(many.doc.blocks.at(-1), { type: 'blockquote', content: [t('Go.')], cite: 'Ada' });
});
