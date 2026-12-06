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
