import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { toMan } from './man.js';
import { fromMan } from './man-import.js';
import { toPlainText } from './index.js';

const t = (value) => ({ type: 'text', value });
const b = (value) => ({ type: 'strong', children: [t(value)] });
const i = (value) => ({ type: 'em', children: [t(value)] });
const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];

const PAGE = String.raw`.\" A page for the test.
.TH PACK 1 "2026-12-04" "Pack 1.0" "User Commands"
.SH NAME
pack \- fill a bag for the trail
.SH SYNOPSIS
.B pack
[\fIOPTION\fR]... \f[I]BAG\f[]
.SH OPTIONS
.TP
.BR \-w ", " \-\-water
pack water before noon, the \(lqfirst\(rq thing \(em always
.TP
\fB\-m\fR \fImap\fR
take a map
.RS
.IP \(bu 2
paper
.IP \(bu 2
phone
.RE
.SH EXAMPLES
.EX
$ pack \-w day.bag
.EE
Read
.UR https://example.com/pack
the guide
.UE .
.SH "SEE ALSO"
.BR bag (5),
trail(1), stove(8)
`;

test('a page with .TH, NAME, SYNOPSIS, .TP options, an .EX example and SEE ALSO imports to headings, an option table, a code block and links', () => {
  const asked = [];
  const beside = (name) => (asked.push(name), name === 'bag.5' || name === 'trail.1');
  const { doc, notices } = fromMan(PAGE, undefined, { beside });
  assert.deepEqual(doc, {
    title: 'PACK(1)',
    meta: { date: '2026-12-04', version: 'Pack 1.0' },
    blocks: [
      { type: 'heading', level: 2, content: [t('NAME')] },
      { type: 'paragraph', content: [t('pack - fill a bag for the trail')] },
      { type: 'heading', level: 2, content: [t('SYNOPSIS')] },
      { type: 'paragraph', content: [b('pack'), t(' ['), i('OPTION'), t(']... '), i('BAG')] },
      { type: 'heading', level: 2, content: [t('OPTIONS')] },
      {
        type: 'table',
        head: [[t('Option')], [t('Meaning')]],
        rows: [
          [[b('-w'), t(', '), b('--water')], [t('pack water before noon, the “first” thing — always')]],
          [[b('-m'), t(' '), i('map')], [t('take a map paper phone')]],
        ],
      },
      { type: 'heading', level: 2, content: [t('EXAMPLES')] },
      { type: 'code', value: '$ pack -w day.bag' },
      { type: 'paragraph', content: [t('Read '), { type: 'link', href: 'https://example.com/pack', children: [t('the guide')] }, t('.')] },
      { type: 'heading', level: 2, content: [t('SEE ALSO')] },
      { type: 'paragraph', content: [{ type: 'link', href: './bag.5', children: [b('bag'), t('(5)')] }, t(', '), { type: 'link', href: './trail.1', children: [t('trail(1)')] }, t(', stove(8)')] },
    ],
  });
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.deepEqual(asked, ['bag.5', 'trail.1', 'stove.8']);
  // With no beside, no file is looked for and SEE ALSO stays words.
  assert.equal(fromMan(PAGE).doc.blocks.at(-1).content.some((n) => n.type === 'link'), false);
});

test('bullets, numbers and boxes make lists, nested by .RS; mdoc gets its headings, paragraphs and code', () => {
  const { doc } = fromMan('.TH A 7\n.IP \\(bu\none\n.RS\n.IP 2.\na\n.IP 3.\nb\n.RE\n.IP \\[bu]\ntwo\n.PP\n.IP "[x]"\ndone\n.IP "[ ]"\ntodo\n');
  assert.deepEqual(doc.blocks, [
    { type: 'list', ordered: false, items: [{ content: [t('one')], children: [{ type: 'list', ordered: true, start: 2, items: [{ content: [t('a')] }, { content: [t('b')] }] }] }, { content: [t('two')] }] },
    { type: 'list', ordered: false, task: true, items: [{ content: [t('done')], checked: true }, { content: [t('todo')], checked: false }] },
  ]);
  const mdoc = fromMan('.Dd $Mdocdate: March 3 2026 $\n.Dt LS 1\n.Sh NAME\n.Nm ls\n.Nd list files\n.Sh SYNOPSIS\n.Nm\n.Op Fl a\n.Pp\nWords.\n.Bd -literal\nls -a\n.Ed\n');
  assert.deepEqual(mdoc.doc, {
    title: 'LS(1)',
    meta: { date: '2026-03-03' },
    blocks: [
      { type: 'heading', level: 2, content: [t('NAME')] },
      { type: 'paragraph', content: [b('ls'), t(' - list files')] },
      { type: 'heading', level: 2, content: [t('SYNOPSIS')] },
      { type: 'paragraph', content: [b('ls -a')] },
      { type: 'paragraph', content: [t('Words.')] },
      { type: 'code', value: 'ls -a' },
    ],
  });
  assert.deepEqual(mdoc.notices.map((n) => [n.code, n.name]), [['man_mdoc_kept_as_text', 'Op']]);
});

test('.so and .sy give notices and read or run nothing; .de and .ds are never defined, their words kept', () => {
  const asked = [];
  const { doc, notices } = fromMan('.TH A 1\n.so /etc/passwd\n.sy touch /tmp/x\n.pi cat\n.de XX\n.so other\n..\n.XX\n.ds Q quoted words\n\\*Q stays\n', undefined, { beside: (n) => asked.push(n) });
  assert.deepEqual(notices.map((n) => [n.code, n.name, n.line]), [['man_request_ignored', 'so', 2], ['man_request_ignored', 'sy', 3], ['man_request_ignored', 'pi', 4], ['man_macro_not_defined', 'de', 5], ['man_macro_kept_as_text', 'XX', 8], ['man_macro_not_defined', 'ds', 9]]);
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('.so other')] }, { type: 'paragraph', content: [t('quoted words')] }, { type: 'paragraph', content: [t('stays')] }]);
  assert.deepEqual(asked, []);
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '.', '.TH', '.TP', '.RE', '.EX', '.TS', '.UR', '\\', '\\f', '\\(', '\\[', "\\w'", '.B', '.de', '.SH', '.IP', '"', '.TS\nl.\na\tb\n']) {
    assert.equal(validate(fromMan(s).doc).ok, true, String(s));
  }
});

test('every shared case written by toMan imports back with the words it holds', async () => {
  const lost = [];
  let seen = 0;
  for (const c of await fixtureCases()) {
    seen++;
    const out = toMan({ blocks: c.blocks });
    const { doc } = fromMan(out);
    assert.equal(validate(doc).ok, true, `${c.folder}/${c.name}`);
    const back = new Set(wordsIn(toPlainText(doc)));
    const held = new Set(wordsIn(out));
    for (const w of new Set(wordsIn(toPlainText({ blocks: c.blocks })))) if (held.has(w) && !back.has(w)) lost.push(`${c.folder}/${c.name}: ${w}`);
  }
  assert.deepEqual(lost, []);
  assert.ok(seen > 50, 'no shared cases');
});

test('60,000 nested .RS, a .de that calls itself and a 4 MB line of escapes each end with the budget notice in under 1 s', () => {
  const hostile = [
    ['60,000 nested .RS', '.TP\n\\-x\nword\n.RS\n'.repeat(60_000), { budget: 2_000_000 }],
    ['a .de that calls itself', `.de X\n.X\n..\n${'.X\n'.repeat(400_000)}`, { budget: 1_000_000 }],
    ['a 4 MB line of escapes', '\\(em'.repeat(1_000_000), undefined],
  ];
  for (const [what, input, limits] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromMan(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
  }
  // Long runs that a careless reader would scan again and again: each is read once.
  for (const input of ['\\fBa\\fR \\fBb\\fR '.repeat(150_000), `.SH "SEE ALSO"\n${'a'.repeat(3_000_000)} x(1)`, `.EX\n${'\n'.repeat(1_000_000)}x\n`, '\\['.repeat(1_500_000)]) {
    assert.equal(validate(underBudget(1000, () => fromMan(input, undefined, { beside: () => true })).doc).ok, true);
  }
});
