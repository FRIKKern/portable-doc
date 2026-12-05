// SPDX-License-Identifier: Apache-2.0
// fromPod: Perl POD reads as a doc, a .pm module keeps only its POD, addresses pass safeUrl, the words of the
// text stay words, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/pod.js';
import { fromPod } from './pod-import.js';

const t = (value) => ({ type: 'text', value });
const strong = (...children) => ({ type: 'strong', children });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const POD = `=encoding utf8

=head1 NAME

Camp::Pack - fill a bag

=head2 Codes

B<bold> I<it> C<code> F<bag.txt> S<no break> E<lt>E<gt>E<233>E<0x41>E<verbar> X<index>Z<>end C<< $a->b >> C<<< x >>> B<I<both>>.

L<https://example.com/a>, L<the site|https://example.com/b>, L<Camp::Map>, L<perlfunc/open>, L</Codes>, L<javascript:alert(1)>.

=over 4

=item * one

=item *

two

=over

=item 1. three

=item 2. four

=back

=back

=over

=item --verbose

Says more.

=back

    my $x = 1;
      deeper;

    again;

=begin html

<p>raw</p>

=end html

=for text plain words

=head4 Last
`;

test('POD reads as headings, every formatting code, links, bullet, numbered and definition lists, verbatim code and format blocks', () => {
  const { doc, notices } = fromPod(POD);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'heading', 'paragraph', 'paragraph', 'list', 'list', 'code', 'code', 'code', 'heading']);
  const [name, , codes, marks, links, bullets, terms, verbatim, html, forText, last] = doc.blocks;
  assert.deepEqual([name.level, codes.level, last.level], [1, 2, 4]);
  assert.deepEqual(marks.content, [
    strong(t('bold')), t(' '), { type: 'em', children: [t('it')] }, t(' '), { type: 'code', value: 'code' }, t(' '), { type: 'code', value: 'bag.txt' },
    t(' no break <>\u00e9A| end '), { type: 'code', value: '$a->b' }, t(' '), { type: 'code', value: 'x' }, t(' '), strong({ type: 'em', children: [t('both')] }), t('.'),
  ]);
  assert.deepEqual(links.content, [
    { type: 'link', href: 'https://example.com/a', children: [t('https://example.com/a')] },
    t(', '),
    { type: 'link', href: 'https://example.com/b', children: [t('the site')] },
    t(', Camp::Map, "open" in perlfunc, '),
    { type: 'link', href: '#codes', children: [t('Codes')] },
    t(', javascript:alert(1).'),
  ]);
  assert.deepEqual(bullets, {
    type: 'list',
    ordered: false,
    items: [[t('one')], { content: [t('two')], children: [{ type: 'list', ordered: true, items: [[t('three')], [t('four')]] }] }],
  });
  assert.deepEqual(terms, { type: 'list', ordered: false, items: [[strong(t('--verbose')), t(': Says more.')]] });
  assert.deepEqual(verbatim, { type: 'code', value: 'my $x = 1;\n  deeper;\n\nagain;' });
  assert.deepEqual(html, { type: 'code', value: '<p>raw</p>', lang: 'html' });
  assert.deepEqual(forText, { type: 'code', value: 'plain words', lang: 'text' });
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.count]), [
    ['pod_module_link_kept_as_text', 'pod', 2],
    ['pod_format_block_kept_as_code', 'pod', 2],
  ]);
});

test('a .pm module keeps only its POD sections; its code is left out', () => {
  const pm = 'package Camp::Pack;\nuse strict;\n\n=head1 NAME\n\nCamp::Pack\n\n=cut\n\nsub pack { return "secret" }\n\n=head2 More\n\nWords.\n\n=cut\n\n1;\n';
  const { doc } = fromPod(pm);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(strings(doc.blocks), ['NAME', 'Camp::Pack', 'More', 'Words.']);
});

test('{ } < > in the text stay text, as written', () => {
  const { doc } = fromPod('=head1 <b>{x}</b>\n\nA { brace } and E<lt>script>alert(1)E<lt>/script> and B<{y}> C<< <i> >>.\n');
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks[0].content, [t('<b>{x}</b>')]);
  assert.deepEqual(doc.blocks[1].content, [t('A { brace } and <script>alert(1)</script> and '), strong(t('{y}')), t(' '), { type: 'code', value: '<i>' }, t('.')]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'heading', 'list', 'code']);
  assert.deepEqual(format.ends, ['pod', 'pm']);
});

test('hostile inputs end with the budget notice in under 1 s, and unclosed codes read in one pass', () => {
  const hostile = [
    ['50,000 nested =over levels', `=pod\n\n${'=over\n\n=item * word\n\n'.repeat(50_000)}`, { budget: 1_000_000 }],
    ['100,000 unclosed B< codes', `=pod\n\n${'B<word\n\n'.repeat(100_000)}`, { budget: 1_000_000 }],
    ['10,000 nested C<<< >>> codes', `=pod\n\n${'C<<< word\n'.repeat(10_000)}${'>>>\n'.repeat(10_000)}\n\n${'C<<< word '.repeat(10_000)}\n\n${'x\n\n'.repeat(200_000)}`, { budget: 1_000_000 }],
  ];
  for (const [what, input, limits] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromPod(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.ok(strings(doc).join(' ').includes('word'), what);
  }
  for (const s of [`=pod\n\n${'B<word '.repeat(100_000)}`, `=pod\n\n${'C<<< '.repeat(10_000)}x${' >>>'.repeat(10_000)}`, `=pod\n\n${'=over\n\n'.repeat(50_000)}=item * x\n`, `=pod\n\nC<${'<'.repeat(100_000)} x`]) {
    const { doc } = underBudget(1000, () => fromPod(s));
    assert.equal(validate(doc).ok, true);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '=', '=pod', '=cut', '=over', '=back', '=item', '=item *', '=head1', '=begin', '=for', '=end x', '=pod\n\nL<>', '=pod\n\nL<|>', '=pod\n\nE<>', '=pod\n\nE<99999999>', '=pod\n\nB<', '=pod\n\n>', '=pod\n\nQ<x>', '=pod\n\n  ', '=pod\n\n=unknown words']) {
    assert.equal(validate(fromPod(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
