// toTexinfo writes a doc as a Texinfo manual: a \input texinfo header, the Top node, a @node and
// @chapter, @section or @subsection for each heading with a @menu of the nodes under it, @emph @strong
// @code marks, @uref links, @image, @itemize and @enumerate, @table @asis, @multitable, @example,
// @quotation for quotes and callouts and @footnote. Doc text goes through one escape, so @ { } in it
// become @@ @{ @} and < > stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { keeps, toTexinfo, writer } from './writers/texinfo.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, text) => ({ type: 'heading', level, content: [t(text)] });

const GUIDE = {
  title: 'Field guide',
  meta: { author: 'The rangers' },
  blocks: [
    p(t('Read this before you go.')),
    h(1, 'Setup'),
    p(t('Bring '), t('water', ['strong']), t(', '), t('cold', ['em']), t(' and '), t('pd go', ['code']), t('; see '), t('the trail, north', [{ type: 'link', href: 'https://example.com/trail' }]), t(' and the rules[1].')),
    { type: 'image', src: 'maps/ridge.png', alt: 'The ridge, from the hut' },
    h(2, 'Packing'),
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['strong'])], children: [p(t('A pile of stones'))] }] },
    h(3, 'Weights'),
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'code', lang: 'sh', value: 'echo "{x}"\n' },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')] },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'divider' },
    h(1, 'Setup'),
    { type: 'footnote', notes: [{ text: 'Posted at the gate.' }, { text: 'Unmarked note.' }] },
  ],
};

const EXPECTED = `\\input texinfo
@setfilename field-guide.info
@settitle Field guide

@titlepage
@title Field guide
@author The rangers
@end titlepage

@ifnottex
@node Top
@top Field guide
@end ifnottex

Read this before you go.

@menu
* Setup::
* Setup 2::
@end menu

@node Setup
@chapter Setup

Bring @strong{water}, @emph{cold} and @code{pd go}; see @uref{https://example.com/trail, the trail@comma{} north} and the rules@footnote{Posted at the gate.}.

@image{maps/ridge,,,The ridge@comma{} from the hut,.png}

@menu
* Packing::
@end menu

@node Packing
@section Packing

@itemize @bullet
@item Food

@enumerate
@item bread
@item cheese
@end enumerate
@item Tent
@end itemize

@table @asis
@item Cairn

A pile of stones
@end table

@menu
* Weights::
@end menu

@node Weights
@subsection Weights

@multitable @columnfractions 0.5 0.5
@headitem Item @tab Weight
@item Tent @tab 2 kg
@item Stove @tab 1 kg
@end multitable

@c sh
@example
echo "@{x@}"
@end example

@quotation Warning — Storms
Turn back early
@end quotation

@quotation
Leave no trace.

@author The ranger
@end quotation

@sp 1

@node Setup 2
@chapter Setup

[2] Unmarked note.

@bye
`;

test('a doc with three heading levels, marks, a link, an image, lists, a table, code, a callout, a quote and a footnote writes the expected manual', () => {
  assert.equal(toTexinfo(GUIDE), EXPECTED);
  // The same twice: no state is carried from one call to the next.
  assert.equal(toTexinfo(GUIDE), EXPECTED);
  assert.equal(writer.format.write(GUIDE), EXPECTED);
});

test('@ { } in doc text are escaped as @@ @{ @}, and < > stay text, in every place doc text goes', () => {
  const odd = 'a@b {c} <d> @end x';
  const out = toTexinfo({
    title: odd,
    blocks: [h(1, odd), p(t(odd), t(odd, ['strong']), t(odd, [{ type: 'link', href: 'https://example.com/?q={x}' }])), { type: 'code', value: odd }, { type: 'callout', tone: 'info', title: odd, content: [t(odd)] }, { type: 'image', src: 'a.png', alt: odd }],
  });
  const escaped = 'a@@b @{c@} <d> @@end x';
  assert.match(out, /^@settitle a@@b @\{c@\} <d> @@end x$/m);
  assert.match(out, /^@chapter a@@b @\{c@\} <d> @@end x$/m);
  assert.ok(out.includes(`@strong{${escaped}}`), out);
  assert.ok(out.includes(`@uref{https://example.com/?q=@{x@}, ${escaped}}`), out);
  assert.ok(out.includes(`@example\n${escaped}\n@end example`), out);
  assert.ok(out.includes(`@quotation Info — ${escaped}`), out);
  // Each @ the writer did not write is doubled, and each brace is escaped: no doc @ opens a command.
  const body = out.replace(/@(?:@|\{|\})/g, '');
  assert.doesNotMatch(body, /@b\b|@end x/, out);
  // No node name holds what Info reads in a menu.
  assert.match(out, /^@node a b c <d> end x$/m);
});

test('headings deeper than four, or past a skipped level, keep the outline; the registry row writes the body alone', () => {
  const out = toTexinfo([h(2, 'One'), h(4, 'Two'), h(5, 'Three'), h(6, 'Four'), h(6, 'Five')]);
  assert.match(out, /@node One\n@chapter One[\s\S]*@node Two\n@section Two[\s\S]*@node Three\n@subsection Three[\s\S]*@node Four\n@subsubsection Four[\s\S]*@subsubheading Five/);
  assert.doesNotMatch(out, /@node Five/);
  const { output } = writer.registry[0].write(GUIDE.blocks);
  assert.doesNotMatch(output, /\\input|@node|@menu|@bye/);
  assert.match(output, /^@chapter Setup$/m);
  assert.deepEqual(Object.keys(keeps), ['Texinfo']);
});

test('a heading with no words writes no node: the doc reads as if it were not there', () => {
  const empty = { type: 'heading', level: 2, content: [] };
  assert.equal(toTexinfo([empty]), toTexinfo([]));
  assert.equal(toTexinfo([h(1, 'One'), empty, p(t('Body'))]), toTexinfo([h(1, 'One'), p(t('Body'))]));
});

test('code holding a long run of blank lines is written in linear time, each line kept', () => {
  // 100,000 newlines between two lines of code. Cutting the last newlines with /\n+$/ tried each one as a start.
  const value = `first${'\n'.repeat(100_000)}last\n\n`;
  const out = underBudget(250, () => toTexinfo([{ type: 'code', lang: 'text', value }]));
  assert.equal(out.split('\n\n@bye')[0].split('@end ifnottex\n\n')[1], `@c text\n@example\nfirst${'\n'.repeat(100_000)}last\n@end example`);
});

test('a text under many marks is written in linear time, each mark around the words', () => {
  // 60,000 strong marks on one word. Each mark trimmed the whole string written so far again: a square.
  const out = underBudget(250, () => toTexinfo([p(t('w', Array(60_000).fill('strong')))], { body: true }));
  assert.equal(out, `${'@strong{'.repeat(60_000)}w${'}'.repeat(60_000)}\n`);
});

test('a long run of white space under many marks is written in linear time, the white space outside them', () => {
  // 400,000 spaces before a word under 4,000 em marks: each mark read the run again to find where the words start.
  const out = underBudget(250, () => toTexinfo([p(t('a'), t(`${' '.repeat(400_000)}w`, Array(4_000).fill('em')), t('b'))], { body: true }));
  assert.equal(out, `a${' '.repeat(400_000)}${'@emph{'.repeat(4_000)}w${'}'.repeat(4_000)}b\n`);
  assert.equal(toTexinfo([p(t('a'), t('   x\r\n ', ['strong', 'em', 'underline']), t('b'))], { body: true }), 'a   @strong{@emph{x}}\nb\n');
  assert.equal(toTexinfo([p(t('a'), t(' \t ', ['strong']), t('b'))], { body: true }), 'a \t b\n');
});

test('words deep in nested marks are written in linear time, the white space around them outside every mark', () => {
  // 490 em nodes, one in another, over 4,000,000 spaces and a word: each level trimmed all it held again.
  let deep = t(`${' '.repeat(4_000_000)}w`);
  for (let i = 0; i < 490; i++) deep = { type: 'em', children: [deep] };
  const out = underBudget(250, () => toTexinfo([p(t('a'), deep)], { body: true }));
  assert.equal(out, `a${' '.repeat(4_000_000)}${'@emph{'.repeat(490)}w${'}'.repeat(490)}\n`);
  const mixed = { type: 'strong', children: [t(' x '), { type: 'em', children: [t(' '), t('y', ['sup']), t(' ')] }, [t(' z')], ' '] };
  assert.equal(toTexinfo([p(t('a'), mixed, t('b'))], { body: true }), 'a @strong{x  @emph{@sup{y}}  z} b\n');
  assert.equal(toTexinfo([p(t('a'), { type: 'em', children: [t(' '), { type: 'strong', children: ['\t'] }] }, t('b'))], { body: true }), 'a \tb\n');
});

test('a doc whose footnote block stands in it many times writes the notes no marker wrote once each time, in linear time', () => {
  // The same footnote block 14,000 times, each of its 14,000 notes written by a marker: each time read every note again.
  const notes = { type: 'footnote', notes: Array.from({ length: 14_000 }, (_, i) => ({ text: `n${i}` })) };
  const words = p(t(Array.from({ length: 14_000 }, (_, i) => `a[${i + 1}]`).join(' ')));
  const out = underBudget(250, () => toTexinfo([words, ...Array(14_000).fill(notes)], { body: true }));
  assert.equal(out, `${Array.from({ length: 14_000 }, (_, i) => `a@footnote{n${i}}`).join(' ')}\n`);
  const two = { type: 'footnote', notes: [{ text: 'one' }, { text: 'two' }] };
  assert.equal(toTexinfo([p(t('a[1]')), two, p(t('b')), two], { body: true }), 'a@footnote{one}\n\n[2] two\n\nb\n\n[2] two\n');
});
