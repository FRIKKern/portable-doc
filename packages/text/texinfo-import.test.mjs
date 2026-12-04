// SPDX-License-Identifier: Apache-2.0
// fromTexinfo: a Texinfo manual reads as a doc (headings with their node ids, marks, links, code, lists, a
// two-column table, a quote), @include is never followed, and hostile inputs end on the budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromTexinfo } from './texinfo-import.js';
import { format } from './formats/texinfo.js';

const t = (value) => ({ type: 'text', value });
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const MANUAL = `\\input texinfo
@setfilename trail.info
@settitle Trail Guide
@author Ola Nordmann

@titlepage
@title Trail Guide
@page
@end titlepage

@node Top
@top Trail Guide

@menu
* Packing::   What to bring.
@end menu

@node Packing
@chapter Packing

@cindex water
@noindent
Pack @emph{water}, @strong{bread} and @code{map.txt}; run @samp{pack --all} with @var{n} bags, @file{list.txt} and @kbd{C-x}.
Read @uref{https://example.com/trail, the trail notes} or @url{https://example.com/}. Mail @@home @{soon@}.

@section Bags
@xref{Camp Site}, for where to sleep.

@example
pack @var{bag} @{tent@}
@end example

@itemize @bullet
@item tent
@item pegs
@end itemize

@enumerate
@item first
@item second
@end enumerate

@table @code
@item tent
@itemx tarp
Shelter for the night.
@item stove
Hot food.
@end table

@quotation
Leave no trace.
@end quotation

@node Camp Site
@chapter Camp Site
@include extra.texi
See @ref{Nowhere} too.

@macro trail{x}
\\x\\ trail
@end macro
@bye
after the end
`;

test('a manual reads as its title, author, headings with node ids, marks, links, code, lists, a table and a quote', () => {
  const { doc, notices } = fromTexinfo(MANUAL);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Trail Guide');
  assert.equal(doc.meta.author, 'Ola Nordmann');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'heading', 'paragraph', 'code', 'list', 'list', 'table', 'blockquote', 'heading', 'paragraph']);
  const [packing, marks, bags, xref, code, bullets, numbers, table, quote, camp, ref] = doc.blocks;
  assert.deepEqual(packing, { type: 'heading', level: 1, content: [t('Packing')], id: 'packing' });
  assert.deepEqual(bags, { type: 'heading', level: 2, content: [t('Bags')] });
  assert.deepEqual(camp, { type: 'heading', level: 1, content: [t('Camp Site')], id: 'camp-site' });
  assert.deepEqual(marks.content.slice(0, 12), [
    t('Pack '),
    { type: 'em', children: [t('water')] },
    t(', '),
    { type: 'strong', children: [t('bread')] },
    t(' and '),
    { type: 'code', value: 'map.txt' },
    t('; run '),
    { type: 'code', value: 'pack --all' },
    t(' with '),
    { type: 'em', children: [t('n')] },
    t(' bags, '),
    { type: 'code', value: 'list.txt' },
  ]);
  assert.deepEqual(marks.content.slice(14), [
    t('. Read '),
    { type: 'link', href: 'https://example.com/trail', children: [t('the trail notes')] },
    t(' or '),
    { type: 'link', href: 'https://example.com/', children: [t('https://example.com/')] },
    t('. Mail @home {soon}.'),
  ]);
  assert.deepEqual(xref.content, [t('See '), { type: 'link', href: '#camp-site', children: [t('Camp Site')] }, t(', for where to sleep.')]);
  assert.deepEqual(code, { type: 'code', value: 'pack bag {tent}' });
  assert.deepEqual(bullets, { type: 'list', ordered: false, items: [[t('tent')], [t('pegs')]] });
  assert.deepEqual(numbers, { type: 'list', ordered: true, items: [[t('first')], [t('second')]] });
  assert.deepEqual(table, { type: 'table', rows: [[[{ type: 'code', value: 'tent' }, t(', '), { type: 'code', value: 'tarp' }], [t('Shelter for the night.')]], [[{ type: 'code', value: 'stove' }], [t('Hot food.')]]] });
  assert.deepEqual(quote, { type: 'blockquote', content: [t('Leave no trace.')] });
  assert.deepEqual(ref.content, [t('See Nowhere too.')], 'a node no heading has keeps its words');
  assert.equal(strings(doc).join(' ').includes('after the end'), false, '@bye ends the manual');
  assert.equal(strings(doc).join(' ').includes('What to bring'), false, 'a @menu is skipped');
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.line]), [['include_not_followed', 'texinfo', 57], ['markup_kept_as_text', 'texinfo', 60]]);
  assert.equal(notices[0].file, 'extra.texi');
  assert.match(notices[0].fix, /extra\.texi is not read/);
});

test('@include reads nothing: a file beside the manual is never opened', () => {
  const { doc, notices } = fromTexinfo('@include /etc/passwd\n@include ../secret.texi\n\nWords.\n');
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('Words.')] }]);
  assert.deepEqual(notices.map((n) => n.file), ['/etc/passwd', '../secret.texi']);
});

test('nested lists sit in their item; an unsafe address is its words', () => {
  const { doc } = fromTexinfo('@itemize\n@item outer\n@enumerate 3\n@item inner\n@end enumerate\n@end itemize\n\n@uref{javascript:alert(1), bad}\n');
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks[0], { type: 'list', ordered: false, items: [{ content: [t('outer')], children: [{ type: 'list', ordered: true, start: 3, items: [[t('inner')]] }] }] });
  assert.deepEqual(doc.blocks[1], { type: 'paragraph', content: [t('bad')] });
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list']);
  assert.deepEqual(format.ends, ['texi', 'texinfo', 'txi']);
});

test('hostile inputs end with the budget notice in under 1 s', () => {
  const hostile = [
    ['50,000 nested @itemize', `${'@itemize\n@item word\n'.repeat(50_000)}`],
    ['an unclosed @example of 1 MB', `@example\n${'some code here\n'.repeat(70_000)}`],
    ['100,000 unbalanced braces', `Some @emph{${'{'.repeat(100_000)} word\n\n${'@strong{'.repeat(100_000)}\n`],
    ['50,000 nested marks', `${'@emph{'.repeat(50_000)}word${'}'.repeat(50_000)}\n`],
  ];
  for (const [what, input] of hostile) {
    const whole = underBudget(1000, () => fromTexinfo(input));
    assert.equal(validate(whole.doc).ok, true, what);
    const { doc, notices } = underBudget(1000, () => fromTexinfo(input, { budget: 200_000 }));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '@', '@@', '@{', '@}', '{', '}', '@end itemize', '@item', '@itemx x', '@table', '@example', '@node', '@chapter', '@xref{}', '@uref{}', '@verb{}', '@end', '@macro', '@titlepage']) {
    assert.equal(validate(fromTexinfo(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
