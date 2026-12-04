// SPDX-License-Identifier: Apache-2.0
// fromTexinfo: a Texinfo manual reads as a doc with its title, headings and node ids, marks, links, code,
// lists, a table and a quote; @include is never followed, and hostile inputs end on the work meter's budget
// notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromTexinfo } from './texinfo-import.js';
import { format } from './formats/texinfo.js';

const t = (value) => ({ type: 'text', value });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const MANUAL = `\\input texinfo
@setfilename guide.info
@settitle Field Guide
@author A. Writer

@titlepage
@title Ignored Title
@end titlepage

@node Top
@top Field Guide

@node Setting Up
@chapter Setting Up
@cindex setup

@noindent
Read @emph{this} and @strong{that}, run @code{make}, edit @file{camp.cfg}, press @kbd{C-x} @c a remark
and set @var{n} to @samp{3}; see @uref{https://example.com/a, the site} or @url{https://example.com/b}.
Braces @{ and @} and @@ stay; @xref{Packing List}.

@section The Tent
@example
pitch(@var{tent}) @{
  stake();
@}
@end example

@itemize @bullet
@item pegs
@item poles
@itemize @minus
@item short
@end itemize
@end itemize

@enumerate
@item first
@item second
@end enumerate

@node Packing List
@chapter Packing List

@table @code
@item water
@itemx juice
What to drink.
@item food
What to eat.
@end table

@quotation
Leave no trace.
@end quotation

@lisp
(setq x 1)
@end lisp

@verbatim
@not{a command}
@end verbatim

@include extra.texi
@macro shout{word}
\\word\\!
@end macro
@bye
After the end.
`;

const lineOf = (l) => MANUAL.split('\n').indexOf(l) + 1;

test('a Texinfo manual reads as a title, author, headings with node ids, marks, links, code, lists, a table and a quote', () => {
  const { doc, notices } = fromTexinfo(MANUAL);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field Guide');
  assert.deepEqual(doc.meta, { author: 'A. Writer' });
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'heading', 'code', 'list', 'list', 'heading', 'table', 'blockquote', 'code', 'code']);
  const [setup, para, tent, example, bullets, numbers, packing, table, quote, lisp, verbatim] = doc.blocks;
  assert.deepEqual(setup, { type: 'heading', level: 1, content: [t('Setting Up')], id: 'setting-up' });
  assert.deepEqual(para.content.slice(0, 10), [
    t('Read '), { type: 'em', children: [t('this')] }, t(' and '), { type: 'strong', children: [t('that')] }, t(', run '), { type: 'code', value: 'make' },
    t(', edit '), { type: 'code', value: 'camp.cfg' }, t(', press '), { type: 'code', value: 'C-x' },
  ]);
  assert.deepEqual(para.content.slice(10, 17), [
    t(' and set '), { type: 'em', children: [t('n')] }, t(' to '), { type: 'code', value: '3' }, t('; see '),
    { type: 'link', href: 'https://example.com/a', children: [t('the site')] }, t(' or '),
  ]);
  assert.deepEqual(para.content.slice(17), [
    { type: 'link', href: 'https://example.com/b', children: [t('https://example.com/b')] },
    t('. Braces { and } and @ stay; See '),
    { type: 'link', href: '#packing-list', children: [t('Packing List')] },
    t('.'),
  ]);
  assert.deepEqual(tent, { type: 'heading', level: 2, content: [t('The Tent')] });
  assert.deepEqual(example, { type: 'code', value: 'pitch(tent) {\n  stake();\n}' });
  assert.deepEqual(bullets, { type: 'list', ordered: false, items: [[t('pegs')], { content: [t('poles')], children: [{ type: 'list', ordered: false, items: [[t('short')]] }] }] });
  assert.deepEqual(numbers, { type: 'list', ordered: true, items: [[t('first')], [t('second')]] });
  assert.equal(packing.id, 'packing-list');
  assert.deepEqual(table, { type: 'table', rows: [[[{ type: 'code', value: 'water' }, t(', '), { type: 'code', value: 'juice' }], [t('What to drink.')]], [[{ type: 'code', value: 'food' }], [t('What to eat.')]]] });
  assert.deepEqual(quote, { type: 'blockquote', content: [t('Leave no trace.')] });
  assert.deepEqual(lisp, { type: 'code', value: '(setq x 1)', lang: 'lisp' });
  assert.deepEqual(verbatim, { type: 'code', value: '@not{a command}' });
  assert.equal(strings(doc).join(' ').includes('After the end'), false, '@bye ends the manual');
  assert.equal(strings(doc).join(' ').includes('remark'), false, '@c is a remark');
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.line]), [['include_not_followed', 'texinfo', lineOf('@include extra.texi')], ['markup_kept_as_text', 'texinfo', lineOf('@macro shout{word}')]]);
  assert.match(notices[0].fix, /extra\.texi/);
  assert.equal(notices[1].kind, 'macro');
});

test('@include reads nothing, a reference to a node no heading takes is its words, and a second node of one name gets its own id', () => {
  const { doc, notices } = fromTexinfo('@include /etc/passwd\n@include ../secret.texi\n\n@node A\n@section Same\n@node A b\n@section Same\n\n@ref{Nowhere} and @xref{A, , words, other, Other Manual}.\n');
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices.map((n) => n.code), ['include_not_followed', 'include_not_followed']);
  assert.equal(strings(doc).join(' ').includes('root'), false);
  assert.deepEqual(doc.blocks.map((b) => b.id), ['a', 'a-b', undefined]);
  assert.deepEqual(doc.blocks[2].content, [t('Nowhere'), t(' and See words.')]);
});

test('an unsafe address is kept as words, never a link', () => {
  const { doc } = fromTexinfo('@uref{javascript:alert(1), bad} @url{data:text/html,x}\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.ok(strings(doc).join(' ').includes('bad'));
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list']);
  assert.equal(doc.blocks[1].content.at(-2).href, '#tent');
  assert.deepEqual(format.ends, ['texi', 'texinfo', 'txi']);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['50,000 nested @itemize', '@itemize\n@item word\n'.repeat(50_000), undefined, 'word'],
    ['an unclosed @example of 1 MB', `@example\n${'some code here\n'.repeat(70_000)}`, { budget: 500_000 }, 'some code here'],
    ['100,000 unbalanced braces', `${'{word '.repeat(100_000)}\n`, { budget: 500_000 }, 'word'],
    ['100,000 unclosed commands', `${'@strong{word '.repeat(50_000)}\n\n${'@code{x\n\n'.repeat(50_000)}`, { budget: 500_000 }, 'word'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromTexinfo(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc).join(' ').includes(word), what);
  }
  // Within the budget, unbalanced and unclosed runs of 300 kB each read in under 1 s.
  for (const unit of ['{a ', '}a ', '@b{a ', '@xref{a, ', '@', '@c', '@end itemize\n', '@itemize\n', '@item a\n', '@table\n@item a\n', '@example\n']) {
    const { doc } = underBudget(1000, () => fromTexinfo(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '@', '@{', '@}', '{', '}', '@end', '@item', '@itemx', '@node', '@chapter', '@uref{}', '@xref{}', '@\'', '@\'{', '@table @code\n@itemx a', '@macro\n', '@end macro', '@settitle']) {
    assert.equal(validate(fromTexinfo(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
