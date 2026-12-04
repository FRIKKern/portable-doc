// SPDX-License-Identifier: Apache-2.0
// fromMan: a roff man page reads as a doc without running anything, every shared case toMan writes reads back
// with its words, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { toMan } from './man.js';
import { fromMan } from './man-import.js';
import { format } from './formats/man.js';

const t = (value) => ({ type: 'text', value });
const b = (value) => ({ type: 'strong', children: [t(value)] });
const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const PAGE = String.raw`'\" t
.\" Synthetic page.
.TH PACK 1 2026-12-01 "pack 1.0"
.SH NAME
pack \- fill a bag
.SH SYNOPSIS
.B pack
[\fB\-v\fR] \f[I]file\f[R]
.SH OPTIONS
.TP
.BR \-v ", " \-\-verbose
Say more \(em much more, with \[aq]quotes\[aq].
.TP
.B \-o
Write to
.UR https://example.com/out
the site
.UE .
.SH EXAMPLES
.EX
pack \-v bag
\&.hidden
.EE
.IP \(bu 2
one
.RS
.IP \(bu 2
two
.RE
.SH "SEE ALSO"
.BR unpack (1),
tar(1), gone(5)
`;

test('a page reads as a title, headings, an option table, a code block, a nested list and SEE ALSO links', () => {
  const asked = [];
  const { doc, notices } = fromMan(PAGE, undefined, { beside: (file) => asked.push(file) && file !== 'gone.5' });
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'PACK(1)');
  assert.deepEqual(doc.meta, { date: '2026-12-01' });
  assert.deepEqual(doc.blocks.map((x) => x.type), ['heading', 'paragraph', 'heading', 'paragraph', 'heading', 'table', 'heading', 'code', 'list', 'heading', 'paragraph']);
  const [name, said, , synopsis, , options, , code, list, , see] = doc.blocks;
  assert.deepEqual(name, { type: 'heading', level: 2, content: [t('NAME')] });
  assert.deepEqual(said.content, [t('pack - fill a bag')]);
  assert.deepEqual(synopsis.content, [b('pack'), t(' ['), b('-v'), t('] '), { type: 'em', children: [t('file')] }]);
  assert.deepEqual(options.rows, [
    [[b('-v'), t(', '), b('--verbose')], [t("Say more — much more, with 'quotes'.")]],
    [[b('-o')], [t('Write to '), { type: 'link', href: 'https://example.com/out', children: [t('the site')] }, t('.')]],
  ]);
  assert.deepEqual(code, { type: 'code', value: 'pack -v bag\n.hidden' });
  assert.deepEqual(list, { type: 'list', ordered: false, items: [{ content: [t('one')], children: [{ type: 'list', ordered: false, items: [[t('two')]] }] }] });
  assert.deepEqual(see.content, [
    { type: 'link', href: './unpack.1', children: [b('unpack'), t('(1)')] },
    t(', '),
    { type: 'link', href: './tar.1', children: [t('tar(1)')] },
    t(', gone(5)'),
  ]);
  assert.deepEqual(asked, ['unpack.1', 'tar.1', 'gone.5']);
  assert.deepEqual(notices, []);
});

test('requests that read files or run commands are never acted on, and no defined macro is expanded', () => {
  const asked = [];
  const src = '.TH X 1\n.so /etc/passwd\n.sy touch made\n.pso cat x\n.mso an.tmac\n.de XX\n.XX\n..\n.XX kept words\n.ds S string\n\\*S here\n';
  const { doc, notices } = fromMan(src, undefined, { beside: (f) => asked.push(f) });
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(asked, []);
  assert.deepEqual(notices.map((n) => [n.code, n.kind]), [['include_not_followed', 'so'], ['include_not_followed', 'sy'], ['include_not_followed', 'pso'], ['include_not_followed', 'mso'], ['markup_kept_as_text', 'de'], ['markup_kept_as_text', 'XX'], ['markup_kept_as_text', 'ds']]);
  assert.equal(JSON.stringify(doc).includes('passwd'), false);
  assert.deepEqual(doc.blocks, [{ type: 'code', value: '.de XX\n.XX' }, { type: 'paragraph', content: [t('kept words')] }, { type: 'code', value: '.ds S string' }, { type: 'paragraph', content: [t('here')] }]);
});

test('mdoc pages get headings, paragraphs and code; other mdoc macros keep their words with one notice per kind', () => {
  const { doc, notices } = fromMan('.Dd December 1, 2026\n.Dt PACK 1\n.Os\n.Sh NAME\n.Nm pack\n.Nd fill a bag\n.Sh DESCRIPTION\n.Op Fl v Ar file\n.Pp\n.Xr tar 1\n.Xr cp 1\n.Bd -literal\npack -v\n.Ed\n');
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'PACK(1)');
  assert.equal(doc.meta.date, 'December 1, 2026');
  assert.deepEqual(doc.blocks.map((x) => x.type), ['heading', 'paragraph', 'heading', 'paragraph', 'paragraph', 'code']);
  assert.deepEqual(strings(doc.blocks[3]).join(''), '-v file');
  assert.deepEqual(notices.map((n) => [n.kind, n.count]), [['Op', 1], ['Xr', 2]]);
});

test('the format file claims a page by its .TH or .Dd line and reads its sample', () => {
  assert.equal(format.root('.\\" comment\n\n.TH A 1\n'), true);
  assert.equal(format.root('.Dd today\n'), true);
  assert.equal(format.root('Version 1 notes\n.TH late\n'), false);
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks.map((x) => x.type), ['heading', 'paragraph', 'heading', 'table']);
});

test('every shared case written by toMan imports back with every word the page holds', async () => {
  let seen = 0;
  for (const { name, blocks } of await fixtureCases()) {
    seen++;
    const out = toMan({ blocks });
    const written = new Set(wordsIn(out.replace(/\\(?:\[\w+\]|\(\w\w|f\[?\w*\]?)/g, ' ')));
    const { doc } = fromMan(out);
    assert.equal(validate(doc).ok, true, name);
    const back = new Set(wordsIn(strings(doc).join(' ')));
    const lost = [...new Set(wordsIn(strings(blocks).join(' ')))].filter((w) => written.has(w) && !back.has(w));
    assert.deepEqual(lost, [], name);
  }
  assert.ok(seen > 100, 'no shared cases');
});

test('hostile inputs end with the budget notice in under 1 s', () => {
  const escapes = '\\fB\\-\\(em\\[rs]\\fR\\h\'1\\*[x]word'.repeat(Math.ceil(4_000_000 / 32));
  const hostile = [
    ['60,000 nested .RS', `.TH X 1\n${'.RS\n'.repeat(60_000)}word\n`, undefined],
    ['a .de that calls itself', '.de X\n.X\n..\n.X word\n'.repeat(100_000), { budget: 500_000 }],
    ['a 4 MB line of escapes', `${escapes}\n${escapes}\nword\n`, { budget: 6_000_000 }],
    ['an unclosed .EX', `.EX\n${'code word\n'.repeat(200_000)}`, { budget: 500_000 }],
    ['a table that never ends', `.TS\nl l.\n${'a\tword\n'.repeat(200_000)}`, { budget: 500_000 }],
  ];
  for (const [what, input, limits] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromMan(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.ok(strings(doc.blocks.at(-1)).join(' ').includes('word'), what);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '.', "'", '.TH', '.SH', '.TP', '.TP\n', '.IP', '.RE\n.RE', '.UR\n', '.UE', '.TS', '.TS\n.TE', '.EX', '\\', '\\f', '\\[', '\\(', '\\h\'', '\\[u110000]', '\\[ud800]', '.de', '.de X', '..', '.B', '.BR', '.SY', '.OP']) {
    assert.equal(validate(fromMan(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
