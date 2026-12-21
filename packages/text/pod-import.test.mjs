// SPDX-License-Identifier: Apache-2.0
// fromPod: a Perl POD text reads as a doc, its headings, formatting codes, lists, verbatim code, links and
// =begin/=for blocks as their blocks, a .pm keeps only its POD, { } < > in its words stay words, and hostile
// inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromPod } from './pod-import.js';
import { format } from './formats/pod.js';
import { toPod } from './writers/pod.js';

const t = (value) => ({ type: 'text', value });
const b = (value) => ({ type: 'strong', children: [t(value)] });
const c = (value) => ({ type: 'code', value });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const PAGE = `=pod

=encoding utf8

=head1 NAME

Pack::Bag - fill a bag

=head2 Codes

B<bold> I<it> C<code> F<bag.conf> S<no break> E<lt>E<gt> E<233> E<0x263A> E<eacute> X<index>Z<>done
C<< $a->b >> C<<< $x >> 1 >>> B<I<deep>>

=head3 Links

L<Pack::Tent>, L<the tent|Pack::Tent>, L<Pack::Tent/Pitching>, L</Codes>, L<https://example.com/pack>
and L<site|https://example.com/>.

=head4 Lists

=over 4

=item * water

=item *

tent

=over

=item 1. one

=item 2. two

=back

=back

=over

=item B<--quiet>

Say nothing.

=back

  my $bag = Pack::Bag->new;

  $bag->fill;

=begin html

<p>hi</p>

=end html

=for text plain words

=cut
`;

test('a POD page reads as headings, every formatting code, lists, verbatim code, links and format blocks', () => {
  const { doc, notices } = fromPod(PAGE);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks.map((x) => x.type), ['heading', 'paragraph', 'heading', 'paragraph', 'heading', 'paragraph', 'heading', 'list', 'list', 'code', 'code', 'code']);
  const [h1, name, h2, codes, h3, links, h4, bullets, terms, verbatim, html, text] = doc.blocks;
  assert.deepEqual([h1, h2, h3, h4].map((h) => [h.level, h.content]), [[1, [t('NAME')]], [2, [t('Codes')]], [3, [t('Links')]], [4, [t('Lists')]]]);
  assert.deepEqual(name.content, [t('Pack::Bag - fill a bag')]);
  assert.deepEqual(codes.content, [
    b('bold'), t(' '), { type: 'em', children: [t('it')] }, t(' '), c('code'), t(' '), c('bag.conf'), t(' no break <> \u00E9 \u263A \u00E9 done '),
    c('$a->b'), t(' '), c('$x >> 1'), t(' '), { type: 'strong', children: [{ type: 'em', children: [t('deep')] }] },
  ]);
  assert.deepEqual(links.content, [
    t('Pack::Tent, the tent, "Pitching" in Pack::Tent, "Codes", '),
    { type: 'link', href: 'https://example.com/pack', children: [t('https://example.com/pack')] },
    t(' and '),
    { type: 'link', href: 'https://example.com/', children: [t('site')] },
    t('.'),
  ]);
  assert.deepEqual(bullets, { type: 'list', ordered: false, items: [[t('water')], { content: [t('tent')], children: [{ type: 'list', ordered: true, items: [[t('one')], [t('two')]] }] }] });
  assert.deepEqual(terms.items, [[b('--quiet'), t(': Say nothing.')]]);
  assert.deepEqual(verbatim, c('my $bag = Pack::Bag->new;\n\n$bag->fill;'));
  assert.deepEqual(html, { type: 'code', value: '<p>hi</p>', lang: 'html' });
  assert.deepEqual(text, { type: 'code', value: 'plain words', lang: 'text' });
  assert.deepEqual(notices.map((n) => [n.kind, n.count]), [['L<name>', 4], ['=begin', 1], ['=for', 1]]);
});

test('a .pm module keeps only its POD sections; its code is left out', () => {
  const pm = 'package Pack;\nuse strict;\nmy $x = 1;\n\n=head1 NAME\n\nPack - bags\n\n=cut\n\nsub fill { return "=head1 not pod" }\n\n=head2 fill\n\nFills.\n\n=cut\n\n1;\n';
  const { doc } = format.read(pm);
  assert.deepEqual(strings(doc.blocks), ['NAME', 'Pack - bags', 'fill', 'Fills.']);
});

test('{ } < > in the words stay words, an unsafe address is never a link', () => {
  const { doc } = fromPod('=pod\n\na {b} <c> d > e } $x<1> C<< { } < > >>\n\nL<bad|javascript:alert(1)> L<data:text/html,x>\n');
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks[0].content, [t('a {b} <c> d > e } $x<1> '), c('{ } < >')]);
  assert.equal(JSON.stringify(doc).includes('href'), false);
  assert.deepEqual(strings(doc.blocks[1]), ['bad data:text/html,x']);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  assert.deepEqual(format.ends, ['pod', 'pm']);
  const { doc, notices } = format.read(format.sample);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks.map((x) => x.type), ['heading', 'paragraph', 'heading', 'code', 'list']);
});

test('E<verbar> and E<sol> in an L<> are its words: a link toPod writes reads back as written, with every mark', () => {
  const tm = (value, ...marks) => ({ type: 'text', value, marks: marks.map((type) => ({ type })) });
  const to = (href, value) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
  const doc = {
    blocks: [
      { type: 'paragraph', content: [to('https://x.org/', 'a|b/c'), t(' and '), to('https://x.org/a/b', 'x | y / z'), t(' then '), to('https://x.org/q?k=1|2', 'E<verbar> and E<sol>')] },
      { type: 'paragraph', content: [tm('a<b', 'strong'), t(' '), tm('c>d', 'em'), t(' '), tm('a|b/c', 'code'), t(' '), tm('x>', 'code'), t(' '), tm('up', 'sup'), tm('down', 'sub'), t(' E<lt> \\ \\\\ | /')] },
    ],
  };
  const pod = toPod(doc);
  assert.match(pod, /L<aE<verbar>bE<sol>c\|https:\/\/x\.org\/>/);
  const back = fromPod(pod);
  assert.deepEqual(back.notices, []);
  assert.deepEqual(back.doc, {
    blocks: [
      {
        type: 'paragraph',
        content: [
          { type: 'link', href: 'https://x.org/', children: [t('a|b/c')] },
          t(' and '),
          { type: 'link', href: 'https://x.org/a/b', children: [t('x | y / z')] },
          t(' then '),
          { type: 'link', href: 'https://x.org/q?k=1%7C2', children: [t('E<verbar> and E<sol>')] },
        ],
      },
      { type: 'paragraph', content: [b('a<b'), t(' '), { type: 'em', children: [t('c>d')] }, t(' '), c('a|b/c'), t(' '), c('x>'), t(' updown E<lt> \\ \\\\ | /')] },
    ],
  });
  // A | or / written as itself still parts the link, at any depth of codes inside it, even past an E<sol>.
  assert.deepEqual(fromPod('=pod\n\nL<B<a E<sol>> b|https://x.org/> L<Foo/bar E<sol> baz> L<a E<sol> b>\n').doc.blocks, [
    { type: 'paragraph', content: [{ type: 'link', href: 'https://x.org/', children: [t('a / b')] }, t(' "bar / baz" in Foo a / b')] },
  ]);
  // An L<> never closed keeps its words, each E<> in it a character, at every depth.
  assert.deepEqual(fromPod('=pod\n\nL<B<x E<verbar> y> z\n').doc.blocks, [{ type: 'paragraph', content: [t('L<'), b('x | y'), t(' z')] }]);
});

test('=for highlighter over verbatim is its language, no block of its own: a code block toPod writes reads back with its lang', () => {
  const code = [
    { type: 'code', lang: 'perl', value: 'my $x = 1;\n\nprint $x;' },
    { type: 'paragraph', content: [t('Then')] },
    { type: 'code', lang: 'c#', value: 'var x = 1;' },
    { type: 'code', lang: 'objective-c', value: '[x y];' },
    { type: 'list', ordered: false, items: [{ content: [t('Run')], children: [{ type: 'code', lang: 'bash', value: 'make' }] }] },
  ];
  const pod = toPod({ blocks: code });
  assert.match(pod, /^=for highlighter language=perl$/m);
  const back = fromPod(pod);
  assert.equal(validate(back.doc).ok, true);
  assert.deepEqual(back.notices, []);
  assert.deepEqual(back.doc, { blocks: code });
  // The language alone, other settings after it, and none at all; it gives only the verbatim right after it,
  // read as one block through blank lines, and a paragraph between drops it.
  const { doc, notices } = fromPod(
    '=pod\n\n=for highlighter perl\n\n  a\n\n  b\n\n  c\n\n=for highlighter language=js line_numbers=1\n\n  d\n\n' +
      '=for highlighter\n\n  e\n\n=for highlighter line_numbers=1\n\n  f\n\n=for highlighter ruby\n\nWords.\n\n  g\n',
  );
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks, [
    { type: 'code', value: 'a\n\nb\n\nc', lang: 'perl' },
    { type: 'code', value: 'd', lang: 'js' },
    c('e'),
    c('f'),
    { type: 'paragraph', content: [t('Words.')] },
    c('g'),
  ]);
  // Another =for format is still code in its language, with its notice.
  assert.deepEqual(fromPod('=pod\n\n=for text plain words\n').doc.blocks, [{ type: 'code', value: 'plain words', lang: 'text' }]);
});

test('a verbatim keeps the tabs past its indent, counted with a stop every 8: tabbed code toPod writes reads back exact', () => {
  const code = [
    { type: 'code', lang: 'make', value: 'all: x\n\tcc -o x x.c\n\n.PHONY: all' },
    { type: 'code', lang: 'go', value: 'func f() int {\n\tif x {\n\t\treturn 1 // a\ttab\n\t}\n\treturn 0\n}' },
    { type: 'list', ordered: false, items: [{ content: [t('Run')], children: [c('make\n\tdone')] }] },
  ];
  const pod = toPod({ blocks: code });
  assert.match(pod, /^ {4}\tcc -o x x\.c$/m);
  const back = fromPod(pod);
  assert.equal(validate(back.doc).ok, true);
  assert.deepEqual(back.notices, []);
  assert.deepEqual(back.doc, { blocks: code });
  // Four spaces and a tab reach column 8, as one tab does; a tab that reaches past the indent leaves the rest as spaces.
  assert.deepEqual(fromPod('=pod\n\n    \ta\n\tb\n\t  c\n').doc.blocks, [c('a\nb\n  c')]);
  assert.deepEqual(fromPod('=pod\n\n  a\n\tb\n  \t\tc\n').doc.blocks, [c('a\n      b\n\t\tc')]);
  // Many tabbed lines read in linear time, every tab kept.
  const lines = 50_000;
  const { doc } = underBudget(1000, () => fromPod(`=pod\n\n    go\n${'    \t\tx\n'.repeat(lines)}`));
  assert.deepEqual(doc.blocks, [c(`go\n${Array(lines).fill('\t\tx').join('\n')}`)]);
});

test('E<> in an L<> reads in linear time, and a budget cut after it keeps the link and its notice', () => {
  for (const [what, input] of [
    ['100,000 E<verbar> in one L<>', `=pod\n\nL<${'E<verbar>'.repeat(100_000)}|https://x.org/>\n`],
    ['100,000 E<sol> in one L<name>', `=pod\n\nL<Foo${'E<sol>'.repeat(100_000)}>\n`],
    ['50,000 L<> each with an E<verbar>', `=pod\n\n${'L<aE<verbar>b|https://x.org/> '.repeat(50_000)}\n`],
    ['100,000 unclosed L<E<verbar>', `=pod\n\n${'L<E<verbar>'.repeat(100_000)}\n`],
  ]) {
    const { doc } = underBudget(1000, () => fromPod(input));
    assert.equal(validate(doc).ok, true, what);
  }
  const big = fromPod(`=pod\n\nL<${'E<verbar>'.repeat(1000)}|https://x.org/>\n`).doc.blocks[0].content;
  assert.deepEqual(big, [{ type: 'link', href: 'https://x.org/', children: [t('|'.repeat(1000))] }]);
  const cut = fromPod(`=pod\n\nL<a E<verbar> b|https://x.org/>\n\n${'words '.repeat(100)}\n`.repeat(200), { budget: 5_000 });
  assert.equal(cut.notices.at(-1)?.code, 'import_work_spent');
  assert.equal(cut.notices.filter((n) => n.code !== 'import_work_spent').length, 0);
  const links = cut.doc.blocks.filter((x) => x.content?.[0]?.type === 'link');
  assert.ok(links.length > 0);
  for (const x of links) assert.deepEqual(x, { type: 'paragraph', content: [{ type: 'link', href: 'https://x.org/', children: [t('a | b')] }] });
});

test('hostile inputs end in under 1 s, and past a small budget with its notice', () => {
  const hostile = [
    ['50,000 nested =over', `=pod\n\n${'=over\n\n'.repeat(50_000)}=item * deep words\n\n${'=back\n\n'.repeat(50_000)}`, 'deep words'],
    ['100,000 unclosed B<', `=pod\n\n${'B<'.repeat(100_000)}words\n`, 'words'],
    ['10,000 nested C<<< >>>', `=pod\n\n${'C<<< '.repeat(10_000)}words${' >>>'.repeat(10_000)}\n`, 'words'],
  ];
  for (const [what, input, word] of hostile) {
    const { doc } = underBudget(1000, () => fromPod(input));
    assert.equal(validate(doc).ok, true, what);
    assert.ok(strings(doc).join(' ').includes(word), what);
    const small = underBudget(1000, () => fromPod(input, { budget: 20_000 }));
    assert.equal(validate(small.doc).ok, true, what);
    assert.equal(small.notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(small.doc.blocks.at(-1).type, 'paragraph', what);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '=', '=pod', '=over', '=back', '=item', '=item *', '=begin', '=for', '=end', '=cut', 'B<', '=pod\n\nB<', '=pod\n\nL<>', '=pod\n\nE<>', '=pod\n\nE<0x110000>', '=pod\n\nC<<', '=pod\n\n=over\n\n=item 3', '=head1', '=head5 x', '=pod\n\n  code']) {
    assert.equal(validate(fromPod(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});

test('an =over of paragraphs alone is a quote, its last paragraph "— name" the cite: a quote toPod writes reads back whole', () => {
  const quote = (content, cite) => ({ type: 'blockquote', content, ...(cite ? { cite } : {}) });
  const p = (...content) => ({ type: 'paragraph', content });
  const read = (s) => {
    const { doc } = fromPod(s);
    assert.equal(validate(doc).ok, true, s);
    return doc.blocks;
  };
  // Round trip: a quote and its cite, written and read back whole.
  const one = quote([t('Leave no trace.')], 'Ranger Ada');
  assert.equal(toPod({ blocks: [one] }, { body: true }), '=over 4\n\nLeave no trace.\n\n— Ranger Ada\n\n=back\n');
  assert.deepEqual(read(toPod({ blocks: [one] })), [one]);
  // Marked words, a cite holding < > toPod escapes, two paragraphs, a quote with no cite and a block after.
  const marked = quote([b('Pack'), t(' light.\n\nThen go.')], 'A <co> & B');
  const plain = quote([t('No source.')]);
  const after = p(t('After.'));
  assert.deepEqual(read(toPod({ blocks: [marked, plain, after] })), [marked, plain, after]);
  // A quote under a list item stays the item's.
  assert.deepEqual(read('=pod\n\n=over\n\n=item * Pack\n\n=over 4\n\nWords.\n\n— Bo\n\n=back\n\n=back\n'), [
    { type: 'list', ordered: false, items: [{ content: [t('Pack')], children: [quote([t('Words.')], 'Bo')] }] },
  ]);
  // A quote right under an =item with no words of its own is the item's child, with its cite; the item's words stay empty.
  assert.deepEqual(read('=over 4\n\n=item *\n\n=over 4\n\nWords.\n\n— Bo\n\n=back\n\n=back\n'), [
    { type: 'list', ordered: false, items: [{ content: [], children: [quote([t('Words.')], 'Bo')] }] },
  ]);
  // Not a cite: a lone "— name", a dash with no space after it, or one with words under it in its paragraph.
  assert.deepEqual(read('=pod\n\n=over\n\n— Ada\n\n=back\n'), [quote([t('— Ada')])]);
  assert.deepEqual(read('=pod\n\n=over\n\nWords.\n\n—Ada\n\n=back\n'), [quote([t('Words.\n\n—Ada')])]);
  assert.deepEqual(read('=pod\n\n=over\n\nWords.\n— Ada\n\n=back\n'), [quote([t('Words. — Ada')])]);
  // Not a quote: an =over holding an =item, code, a callout's B<> label first, or never closed.
  assert.deepEqual(read('=pod\n\n=over\n\nWords.\n\n  code\n\n=back\n'), [p(t('Words.')), { type: 'code', value: 'code' }]);
  assert.deepEqual(read('=pod\n\n=over 4\n\nB<Note>\n\nhi\n\n=back\n'), [p(b('Note')), p(t('hi'))]);
  assert.deepEqual(read('=pod\n\n=over\n\nWords.\n\n=head1 Next\n\n=back\n'), [p(t('Words.')), { type: 'heading', level: 1, content: [t('Next')] }]);
  assert.deepEqual(read('=pod\n\n=over\n\nWords.\n'), [p(t('Words.'))]);
  // Nested: the inner quote is one block of the outer =over, which then is no quote.
  assert.deepEqual(read('=pod\n\n=over\n\na\n\n=over\n\nb\n\n=back\n\n=back\n'), [p(t('a')), quote([t('b')])]);
});

test('quotes with a cite read in linear time', () => {
  for (const input of [
    `=pod\n\n${'=over 4\n\na\n\n— b\n\n=back\n\n'.repeat(30_000)}`,
    `=pod\n\n=over\n\n${'a\n\n'.repeat(150_000)}— b\n\n=back\n`,
    `=pod\n\n${'=over\n\na\n\n'.repeat(8)}${'=over\n\n'.repeat(50_000)}${'a\n\n'.repeat(100_000)}${'=back\n\n'.repeat(50_008)}`,
    `=pod\n\n=over\n\na\n\n— ${'b '.repeat(150_000)}\n\n=back\n`,
  ]) {
    const { doc } = underBudget(1000, () => fromPod(input));
    assert.equal(validate(doc).ok, true);
  }
});
