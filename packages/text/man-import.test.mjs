// SPDX-License-Identifier: Apache-2.0
// fromMan reads a roff man page (man-import.js) without running it: its headings, option table, code and links,
// every shared case toMan writes read back with its words, requests that read or run never acted on, and hostile
// inputs cut by the work meter in well under a second.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { importText } from '../cli/commands/import.js';
import { fromMan } from './man-import.js';
import { toMan, toPlainText } from './index.js';

const t = (value) => ({ type: 'text', value });
const PAGE = String.raw`'\" t
.\" A comment line.
.TH TOOL 1 "2026-12-02" "tool 1.4"
.SH NAME
tool \- turn docs into pages
.SH SYNOPSIS
.B tool
[\fIoptions\fR] \fBfile\fP
.SH OPTIONS
.TP
.B \-o
where to \fIwrite\fR it
.TP
\fB\-\-force\fR
even if \(lqinvalid\(rq
.IP \(bu 2
a bullet
.RS
.PP
nested words
.RE
.SH EXAMPLES
.EX
tool \-o out.html in.md
\&.hidden
.EE
See
.UR https://example.com/tool
the site
.UE .
.SH "SEE ALSO"
.BR ls (1),
.BR gone (5)
`;

test('a page imports to its title and date, headings, an option table, a nested list, code and links', () => {
  const { doc, notices } = fromMan(PAGE, undefined, { beside: (file) => file === 'ls.1' });
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'TOOL(1)');
  assert.deepEqual(doc.meta, { date: '2026-12-02', version: 'tool 1.4' });
  const b = doc.blocks;
  assert.deepEqual(b.filter((x) => x.type === 'heading').map((x) => x.content[0].value), ['NAME', 'SYNOPSIS', 'OPTIONS', 'EXAMPLES', 'SEE ALSO']);
  assert.deepEqual(b[1], { type: 'paragraph', content: [t('tool - turn docs into pages')] });
  assert.deepEqual(b[3].content, [{ type: 'strong', children: [t('tool')] }, t(' ['), { type: 'em', children: [t('options')] }, t('] '), { type: 'strong', children: [t('file')] }]);
  assert.deepEqual(b[5], {
    type: 'table',
    rows: [
      [[{ type: 'strong', children: [t('-o')] }], [t('where to '), { type: 'em', children: [t('write')] }, t(' it')]],
      [[{ type: 'strong', children: [t('--force')] }], [t('even if “invalid”')]],
    ],
  });
  assert.deepEqual(b[6], { type: 'list', ordered: false, items: [{ content: [t('a bullet')], children: [{ type: 'paragraph', content: [t('nested words')] }] }] });
  assert.deepEqual(b[8], { type: 'code', value: 'tool -o out.html in.md\n.hidden' });
  assert.deepEqual(b[9].content, [t('See '), { type: 'link', href: 'https://example.com/tool', children: [t('the site')] }, t('.')]);
  // ls.1 sits beside the page, gone.5 does not.
  assert.deepEqual(b[11].content, [{ type: 'link', href: './ls.1', children: [t('ls(1)')] }, t(', gone(5)')]);
  assert.equal(fromMan(PAGE).doc.blocks[11].content[0].type, 'strong');
});

test('import reads a .1 to .8 file as a man page only when it opens with .TH or .Dd, mdoc too', () => {
  assert.equal(importText('tool.1', PAGE).doc.title, 'TOOL(1)');
  assert.equal(importText('notes.1', 'Just notes.\n').doc.title, undefined);
  const mdoc = '.\\" mdoc\n.Dd December 2, 2026\n.Dt TOOL 1\n.Sh NAME\n.Nm tool\n.Nd turn docs\n.Sh EXAMPLES\n.Bd -literal\ntool -o x\n.Ed\n';
  const { doc, notices } = importText('tool.8', mdoc);
  assert.equal(doc.title, 'TOOL(1)');
  assert.deepEqual(doc.blocks.map((x) => x.type), ['heading', 'paragraph', 'heading', 'code']);
  assert.deepEqual(notices.map((n) => n.kind), ['Nm', 'Nd']);
});

test('.so, .sy and the other requests that read or run are never acted on, one notice per kind', () => {
  const { doc, notices } = fromMan('.TH X 1\n.so /etc/passwd\n.sy touch /tmp/owned\n.so ../other.1\n.de evil\n.sy rm\n..\n.evil\nwords\n');
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices.map((n) => [n.code, n.kind]), [['man_request_not_run', 'so'], ['man_request_not_run', 'sy'], ['man_kept_as_text', 'de'], ['man_kept_as_text', 'evil']]);
  assert.doesNotMatch(JSON.stringify(doc), /root:/);
  // The reader reads no file and fetches nothing: it imports no Node module and calls no fetch.
  const source = fs.readFileSync(new URL('man-import.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from 'node:|\bfetch\(|\bimport\(|\brequire\(/);
});

const words = (s) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
test('what toMan writes of every shared case imports back valid, with every word it wrote', async () => {
  const lost = [];
  for (const { name, blocks } of await fixtureCases()) {
    const man = toMan({ blocks });
    const { doc } = fromMan(man);
    assert.ok(validate(doc).ok, name);
    const written = words(man);
    const got = words(`${toPlainText(doc.blocks)} ${doc.title ?? ''}`);
    for (const w of words(toPlainText(blocks))) if (written.has(w) && !got.has(w)) lost.push(`${name}: ${w}`);
  }
  assert.deepEqual(lost, []);
});

test('60,000 nested .RS, a .de that calls itself and a 4 MB line of escapes end with the budget notice, each under 1 s', () => {
  const hostile = {
    nested: `.TH X 1\n${'.RS\n'.repeat(60_000)}x\n`,
    macro: `.TH X 1\n.de x\n.x\n..\n${'.x\n'.repeat(300_000)}`,
    escapes: `.TH X 1\n${'\\(em\\fB'.repeat(500_000)}\n`,
  };
  for (const [name, text] of Object.entries(hostile)) {
    for (const limits of [undefined, { budget: 1_000_000 }]) {
      const { doc, notices } = underBudget(1000, () => fromMan(text, limits));
      assert.ok(validate(doc).ok, name);
      if (limits || name !== 'macro') assert.equal(notices.at(-1).code, 'import_work_spent', name);
    }
  }
});
