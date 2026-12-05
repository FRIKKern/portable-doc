// toPod writes a doc as Perl POD for CPAN: =pod first and =cut last, =head1 to =head4 headings, B<> I<>
// C<> F<> codes (C<< >> round code holding a >), L<words|address> and L<words|/"section"> links,
// =over 4 / =item / =back lists of every kind, verbatim code and tables four spaces in, quotes and
// callouts in =over 4 blocks, and no divider. Doc text goes through one escape, so < and > in it are
// E<lt> and E<gt>, { } stay as they are, and a line opening with = gets a Z<> so it opens no command.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toPod } from './pod.js';
import { writer } from './writers/pod.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  blocks: [
    { type: 'heading', level: 1, id: 'setup', content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(' '), t('pd go', ['code']), t(', '), t('lib/Trail.pm', ['code']), t(', '), t('$a->b', ['code']), t('; see '), t('the wiki', link('https://example.com/wiki')), t(', '), t('setup', link('#setup')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 2, content: [t('Packing')] },
    { type: 'heading', level: 3, content: [t('Food')] },
    { type: 'heading', level: 4, content: [t('Snacks')] },
    { type: 'heading', level: 5, content: [t('Nuts')] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', task: true, items: [{ content: [t('Packed')], checked: true }, { content: [t('Fed')] }] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'figure', caption: 'Pack weights', child: { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] } },
    { type: 'code', lang: 'perl', value: 'my $x = <STDIN>;\n=cut\nprint $x;\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')] },
    { type: 'divider' },
  ],
};

test('a doc with four heading levels, marks, links, nested, numbered, checked and term lists, an image, a captioned table, code, a quote and a warning callout writes the expected POD', () => {
  assert.equal(
    toPod(GUIDE),
    [
      '=pod',
      '=head1 Setup',
      // A bad address is its words alone; a section link names the heading by its words.
      'Bring B<water>, I<cold> C<pd go>, F<lib/Trail.pm>, C<< $a->b >>; see L<the wiki|https://example.com/wiki>, L<setup|/"Setup"> and bad.',
      '=head2 Packing',
      '=head3 Food',
      '=head4 Snacks',
      // Deeper than four is =head4.
      '=head4 Nuts',
      'The map L<https://example.com/map.png>',
      '=over 4\n\n=item *\n\nFood\n\n=over 4\n\n=item 1.\n\nbread\n\n=item 2.\n\ncheese\n\n=back\n\n=item *\n\nTent\n\n=back',
      '=over 4\n\n=item *\n\n☒ Packed\n\n=item *\n\n☐ Fed\n\n=back',
      '=over 4\n\n=item Cairn\n\nA pile of stones\n\n=item Blaze\n\nA painted mark\n\n=back',
      '    Item   Weight\n    -----  ------\n    Tent   2 kg\n    Stove  1 kg',
      'I<Pack weights>',
      // Verbatim: no code is read in it, and a =cut four spaces in ends nothing.
      '    my $x = <STDIN>;\n    =cut\n    print $x;',
      '=over 4\n\nLeave no trace.\n\n— The ranger\n\n=back',
      '=over 4\n\nB<Warning — Storms>\n\nTurn back early\n\n=back',
      // The divider is dropped.
      '=cut',
    ].join('\n\n') + '\n',
  );
  // render --format pod and the registry write the same.
  assert.equal(writer.format.write(GUIDE), toPod(GUIDE));
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, toPod(GUIDE));
  // A doc with nothing in it, and blocks with nothing to say, write =pod and =cut alone.
  assert.equal(toPod({ blocks: [] }), '=pod\n\n=cut\n');
  assert.equal(toPod([p(), { type: 'list', items: [] }, { type: 'code', value: '' }, { type: 'divider' }]), '=pod\n\n=cut\n');
});

test('a paragraph opening with = stays text, and so does text holding { } < >, through the one escape', () => {
  assert.equal(toPod([p(t('=head1 not a heading\n  =cut not the end'))]), '=pod\n\nZ<>=head1 not a heading\nZ<>=cut not the end\n\n=cut\n');
  const out = toPod([p(t('{x} <script>alert(1)</script> B<bold> a->b')), { type: 'heading', level: 2, content: [t('=a <b> {c}')] }]);
  assert.equal(out, '=pod\n\n{x} E<lt>scriptE<gt>alert(1)E<lt>/scriptE<gt> BE<lt>boldE<gt> a-E<gt>b\n\n=head2 Z<>=a E<lt>bE<gt> {c}\n\n=cut\n');
  for (const s of ['<script', 'B<bold>', '->']) assert.ok(!out.includes(s), `${s} is escaped`);
  // In code, a > is kept in C<< >>, and one that could end it is escaped; a link's words are escaped,
  // and words a link cannot hold go before it.
  assert.equal(toPod([p(t('a >> b', ['code']))]), '=pod\n\nC<< a E<gt>> b >>\n\n=cut\n');
  assert.equal(toPod([p(t('<b>', link('https://example.com/a b')))]), '=pod\n\nL<E<lt>bE<gt>|https://example.com/a%20b>\n\n=cut\n');
  assert.equal(toPod([p(t('in/out', link('https://example.com/a')))]), '=pod\n\nin/out (L<https://example.com/a>)\n\n=cut\n');
  // A diagram's source is verbatim, as written, so no E<lt> joins its words; its caption goes through the escape.
  assert.equal(
    toPod([{ type: 'diagram', source: 'graph LR\n  A --> B["</script>"]', caption: 'Flow <x>' }]),
    '=pod\n\n    graph LR\n      A --> B["</script>"]\n\nI<Flow E<lt>xE<gt>>\n\n=cut\n',
  );
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toPod(structuredClone(GUIDE)), toPod(structuredClone(GUIDE)));
});
