import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toMan } from './index.js';

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });

const DOC = {
  title: 'Tool guide',
  meta: { date: '2026-12-02', version: 'tool 1.4' },
  blocks: [
    { type: 'heading', level: 1, content: [t('tool')] },
    { type: 'paragraph', content: [t('turn docs into pages')] },
    { type: 'heading', level: 2, content: [t('OPTIONS')] },
    {
      type: 'list',
      items: [
        { content: [t('--out', ['code']), t(' where to write')] },
        { content: [t('--force', ['bold'])], children: [{ type: 'list', ordered: true, items: [[t('even if invalid')]] }] },
      ],
    },
    { type: 'heading', level: 3, content: [t('Examples')] },
    { type: 'code', lang: 'sh', value: 'tool --out a\\b\n.hidden\n' },
    { type: 'table', head: [[t('Flag')], [t('Means')]], rows: [[[t('-o')], [t('_')]]] },
    { type: 'paragraph', text: 'Use it.\n.not a request' },
    { type: 'callout', tone: 'warning', title: 'Careful', content: [t('Back up first.')] },
    { type: 'paragraph', content: [t('See '), t('the site', [{ type: 'link', href: 'https://example.com/a' }]), t(' or '), t('this', ['italic'])] },
  ],
};

const PAGE = String.raw`'\" t
.TH "TOOL" "1" "2026\-12\-02" "tool 1.4"
.SH NAME
tool \- turn docs into pages
.SH "OPTIONS"
.IP "\[bu]" 4
\f[B]\-\-out\f[R] where to write
.IP "\[bu]" 4
\f[B]\-\-force\f[R]
.RS
.IP "1." 4
even if invalid
.RE
.SS "Examples"
.PP
.EX
.nf
tool \-\-out a\[rs]b
\&.hidden
.fi
.EE
.PP
.TS
lb lb
l l.
Flag	Means
\-o	\&_
.TE
.PP
Use it.
\&.not a request
.RS
.PP
\f[B]Warning: Careful\f[R]
Back up first.
.RE
.PP
See the site <https://example.com/a> or \f[I]this\f[R]
`;

test('toMan writes a man page line for line: NAME from the h1 and first paragraph, sections, lists, code, a tbl table, escapes', () => {
  assert.equal(toMan(DOC, { name: 'tool' }), PAGE);
});

test('toMan takes .TH and NAME from the title when there is no h1, the section given, and quotes a heading', () => {
  const doc = { title: 'my-tool', blocks: [{ type: 'paragraph', text: 'x' }, { type: 'heading', level: 2, content: [t('Say "hi"')] }] };
  assert.equal(toMan(doc, { section: '8' }), String.raw`.TH "MY\-TOOL" "8" "" ""
.SH NAME
my\-tool \- x
.SH "Say \[dq]hi\[dq]"
`);
  assert.equal(toMan([{ type: 'paragraph', text: 'one word' }]), '.TH "UNTITLED" "1" "" ""\n.PP\none word\n');
});

test('toMan writes a mark inside another in both fonts, then goes back to the outer one', () => {
  const nested = [{ type: 'paragraph', content: [{ type: 'strong', children: [t('bold '), { type: 'em', children: [t('both')] }, t(' tail '), { type: 'strong', children: [t('still')] }] }, t(' and '), t('x', ['strong', 'em'])] }];
  assert.ok(toMan(nested).endsWith('.PP\n\\f[B]bold \\f[BI]both\\f[B] tail still\\f[R] and \\f[BI]x\\f[R]\n'), toMan(nested));
});

test('toMan writes code, a diff or an equation holding a long run of blank lines in linear time, every line kept', () => {
  const n = 100_000;
  const run = '\n'.repeat(n);
  const doc = {
    blocks: [
      { type: 'code', value: `a${run}b${run}` },
      { type: 'diff', file: 'f.js', diff: `-x${run}+y\n` },
      { type: 'equation', tex: `x${run}y` },
    ],
  };
  const out = underBudget(250, () => toMan(doc));
  assert.equal(out, `.TH "UNTITLED" "1" "" ""
.PP
.EX
.nf
a${run}b
.fi
.EE
.PP
f.js
.PP
.EX
.nf
\\-x${run}+y
.fi
.EE
.PP
.EX
.nf
x${run}y
.fi
.EE
`);
});
