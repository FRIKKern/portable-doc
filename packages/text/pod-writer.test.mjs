// toPod writes a doc as Perl's POD for a CPAN module: =pod … =cut, =head1 to =head4, B<> I<> C<> F<>
// and C<< >> codes, L<words|url> and L<words|/"section"> links, an image as L<alt|src>, =over/=item/=back
// lists of each kind, verbatim code and tables four spaces in, quotes and callouts inside =over 4.
// Doc text outside verbatim goes through one escape, so { } < > and a line-opening = in it stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromPod } from './pod-import.js';
import { toPod, writer } from './writers/pod.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Trail::Guide',
  blocks: [
    { type: 'heading', level: 1, id: 'setup', content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold nights', ['italic']), t(', '), t('rake', ['code']), t(', '), t('lib/Trail.pm', ['code']), t(', '), t('$a->b', ['code']), t('; see '), t('the wiki', link('https://example.com/wiki')), t(', '), t('setup', link('#setup')), t(', '), t('the trail', link('./trail.json')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 2, content: [t('Packing')] },
    { type: 'heading', level: 3, content: [t('Food')] },
    { type: 'heading', level: 4, content: [t('Snacks')] },
    { type: 'heading', level: 6, content: [t('Deep')] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [{ content: [t('bread')], children: [{ type: 'list', items: [[t('rye')]] }] }, [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'code', lang: 'perl', value: 'my $x = <STDIN>;\n\nprint "{x}";\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'warning', title: 'Ice', content: [t('Slippery at dawn')] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'divider' },
  ],
};

const over = (...parts) => ['=over 4', ...parts, '=back'];

test('a doc with four heading levels, marks, links, nested lists of each kind, code, a quote, a warning callout and a table writes the expected POD', () => {
  const out = toPod(GUIDE);
  assert.equal(
    out,
    [
      '=pod',
      '=head1 NAME',
      'Trail::Guide',
      '=head1 Setup',
      // A file name is F<>, code holding a > is C<< >>; a #link names its heading; an address safeUrl refuses is its words.
      'Bring B<water>, I<cold nights>, C<rake>, F<lib/Trail.pm>, C<< $a->b >>; see L<the wiki|https://example.com/wiki>, L<setup|/"Setup">, the trail (F<./trail.json>) and bad.',
      '=head2 Packing',
      '=head3 Food',
      '=head4 Snacks',
      '=head4 Deep',
      'L<The map|https://example.com/map.png>',
      ...over('=item *', 'Food', ...over('=item 1.', 'bread', ...over('=item *', 'rye'), '=item 2.', 'cheese'), '=item *', 'Tent'),
      ...over('=item Cairn', 'A pile of stones', '=item Blaze', 'A painted mark'),
      '    my $x = <STDIN>;',
      '    print "{x}";',
      ...over('Leave no trace.', '— The ranger'),
      ...over('B<Warning — Ice>', 'Slippery at dawn'),
      '    Item  | Weight\n    ------+-------\n    Tent  | 2 kg\n    Stove | 1 kg',
      '=cut',
    ].join('\n\n') + '\n',
  );
  // render --format pod writes the same; the registry writes the blocks, and gives what they read back as.
  assert.equal(writer.format.write(GUIDE), out);
  const { output, readBack } = writer.registry[0].write(GUIDE.blocks);
  assert.equal(output, out.replace('=head1 NAME\n\nTrail::Guide\n\n', ''));
  // The POD reader takes the headings, marks, link, image, lists and code back.
  assert.deepEqual(readBack.filter((b) => b.type === 'heading').map((b) => b.level), [1, 2, 3, 4, 4]);
  assert.deepEqual(readBack[1].content.filter((n) => n.type !== 'text').map((n) => n.type), ['strong', 'em', 'code', 'code', 'code', 'link', 'code']);
  assert.deepEqual(readBack.find((b) => b.type === 'paragraph' && b.content[0].type === 'link').content[0].href, 'https://example.com/map.png');
  const lists = readBack.filter((b) => b.type === 'list');
  assert.equal(lists[0].items[0].children[0].ordered, true);
  assert.equal(lists[0].items[0].children[0].items[0].children[0].ordered, false);
  assert.deepEqual(lists[1].items[0][0], { type: 'strong', children: [t('Cairn')] });
  assert.equal(readBack.find((b) => b.type === 'code').value, 'my $x = <STDIN>;\n\nprint "{x}";');
});

test('a paragraph starting with = and text holding { } < > stay text, through the one escape', () => {
  const out = toPod([p(t('= not a command')), p(t('{{x}} <script>alert(1)</script> B<x> a > b')), { type: 'heading', level: 2, content: [t('a <b> {c}')] }, p(t('x', link('https://example.com/a?q=<x>|y')))]);
  assert.equal(out, '=pod\n\nZ<>= not a command\n\n{{x}} E<lt>scriptE<gt>alert(1)E<lt>/scriptE<gt> BE<lt>xE<gt> a E<gt> b\n\n=head2 a E<lt>bE<gt> {c}\n\nL<x|https://example.com/a?q=%3Cx%3E%7Cy>\n\n=cut\n');
  // Read back, each is the text it was: no command, code or link came of the doc's words.
  const back = fromPod(out).doc.blocks;
  assert.deepEqual(back.slice(0, 3).map((b) => [b.type, b.content.map((n) => n.value).join('')]), [['paragraph', '= not a command'], ['paragraph', '{{x}} <script>alert(1)</script> B<x> a > b'], ['heading', 'a <b> {c}']]);
  // Code holding > and < is C<< >>, a < and a > after a space escaped; verbatim code is as written.
  assert.equal(toPod([p(t('a < b >> c', ['code']))]), '=pod\n\nC<< a E<lt> b E<gt>> c >>\n\n=cut\n');
  assert.equal(fromPod(toPod([p(t('a < b >> c', ['code']))])).doc.blocks[0].content[0].value, 'a < b >> c');
  assert.equal(toPod([{ type: 'code', value: '=head1 x\nB<y>' }]), '=pod\n\n    =head1 x\n    B<y>\n\n=cut\n');
});

test('an empty doc writes nothing, and the same doc writes the same bytes twice', () => {
  assert.equal(toPod([]), '');
  assert.equal(toPod([p(), { type: 'divider' }]), '');
  assert.equal(toPod(structuredClone(GUIDE)), toPod(structuredClone(GUIDE)));
});
