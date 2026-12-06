// toPod writes a doc as Perl's POD: =pod, =head1 NAME and the title, =head1 to =head4 headings, B<>
// I<> C<> F<> codes (C<< >> round a >), L<> links, =over lists of each kind, verbatim code and tables,
// =over quotes and callouts, then =cut. Doc text goes through one escape, so { } < > and a line opening
// with = stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toPod, writer } from './writers/pod.js';
import { MAX_DEPTH, TOO_DEEP } from './util.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Pack - fill a bag',
  blocks: [
    { type: 'heading', id: 'setup', level: 1, content: [t('Setup')] },
    { type: 'heading', level: 2, content: [t('Usage')] },
    { type: 'heading', level: 3, content: [t('Options')] },
    { type: 'heading', level: 4, content: [t('Flags')] },
    { type: 'heading', level: 5, content: [t('Deeper')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(' '), t('old', ['strike']), t(' '), t('pd go', ['code']), t(', '), t('lib/Pack.pm', ['code']), t(', '), t('$a->b', ['code']), t('; see '), t('the wiki', link('https://example.com/wiki')), t(', '), t('setup', link('#setup')), t(', '), t('the trail', link('./trail.json')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'list', task: true, items: [{ content: [t('Map')], checked: true }, [t('Compass')]] },
    { type: 'figure', caption: 'Pack weights', child: { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] } },
    { type: 'code', lang: 'perl', value: 'my $x = 1;\n\n=cut\nprint $x;\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')] },
    { type: 'divider' },
  ],
};

test('a doc with four heading levels, marks, links, nested lists of each kind, code, a quote, a warning callout and a table writes the expected POD', () => {
  const body = [
    '=head1 Setup',
    '=head2 Usage',
    '=head3 Options',
    '=head4 Flags',
    // POD has four levels: a deeper heading is =head4.
    '=head4 Deeper',
    // A file-like code is F<>, code holding > is C<< >>; a #link names the section by its heading's words,
    // a relative address is its words and the address in F<>, a refused one its words alone.
    'Bring B<water>, I<cold> old C<pd go>, F<lib/Pack.pm>, C<< $a->b >>; see L<the wiki|https://example.com/wiki>, L<setup|/"Setup">, the trail (F<./trail.json>) and bad.',
    'The map (L<https://example.com/map.png>)',
    '=over 4\n\n=item *\n\nFood\n\n=over 4\n\n=item 1.\n\nbread\n\n=item 2.\n\ncheese\n\n=back\n\n=item *\n\nTent\n\n=back',
    '=over 4\n\n=item Cairn\n\nA pile of stones\n\n=item Blaze\n\nA painted mark\n\n=back',
    '=over 4\n\n=item *\n\n☒ Map\n\n=item *\n\n☐ Compass\n\n=back',
    '    Item   Weight\n    -----  ------\n    Tent   2 kg\n    Stove  1 kg',
    'I<Pack weights>',
    // Verbatim, four spaces in, its language for MetaCPAN's highlighter: a line of =cut in code is no command.
    '=for highlighter language=perl\n\n    my $x = 1;\n\n    =cut\n    print $x;',
    '=over 4\n\nLeave no trace.\n\n— The ranger\n\n=back',
    '=over 4\n\nB<Warning — Storms>\n\nTurn back early\n\n=back',
  ];
  assert.equal(toPod(GUIDE), `=pod\n\n=encoding UTF-8\n\n=head1 NAME\n\nPack - fill a bag\n\n${body.join('\n\n')}\n\n=cut\n`);
  // render --format pod writes the same, and the registry writes the blocks alone.
  assert.equal(writer.format.write(GUIDE), toPod(GUIDE));
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, `${body.join('\n\n')}\n`);
  // No title and no blocks: =pod and =cut alone; an ASCII doc needs no =encoding.
  assert.equal(toPod({ blocks: [] }), '=pod\n\n=cut\n');
  assert.equal(toPod({ blocks: [p(t('Plain words'))] }), '=pod\n\nPlain words\n\n=cut\n');
});

test('a paragraph opening with = stays text, and text holding { } < > stays text, through the one escape', () => {
  assert.equal(toPod([p(t('=head1 not a heading')), p(t('one\n  =cut either'))], { body: true }), 'Z<>=head1 not a heading\n\none\nZ<>=cut either\n');
  const out = toPod([p(t('{x} <script>alert(1)</script> a>b B<bold> E<lt> L<x|y>')), { type: 'heading', level: 2, content: [t('a <b> {c}')] }], { body: true });
  assert.equal(out, '{x} E<lt>scriptE<gt>alert(1)E<lt>/scriptE<gt> aE<gt>b BE<lt>boldE<gt> EE<lt>ltE<gt> LE<lt>x|yE<gt>\n\n=head2 a E<lt>bE<gt> {c}\n');
  // No < or > of the doc's is left to open or close a code.
  assert.ok(!/[A-Z]<(?!lt>|gt>)/.test(out.replace(/E<(?:lt|gt)>/g, '')), out);
  // A link's words cannot end it early: | and / are escaped in them.
  assert.equal(toPod([p(t('a|b/c <d>', link('https://example.com/a')))], { body: true }), 'L<aE<verbar>bE<sol>c E<lt>dE<gt>|https://example.com/a>\n');
  // Code holding >> takes one more bracket than its longest run; a language that is no plain name is left out.
  assert.equal(toPod([p(t('a >> b', ['code']))], { body: true }), 'C<<< a >> b >>>\n');
  assert.equal(toPod([{ type: 'code', lang: 'x\n=head1 y', value: 'z' }], { body: true }), '    z\n');
  // A diagram's source is verbatim under "Diagram (mermaid):", byte for byte, so its ``` and </script> stay as
  // written, a blank line in it too; its caption is a paragraph after it, through the escape.
  assert.equal(toPod([{ type: 'diagram', source: 'graph LR\n  A["```"] --> B["</script>"]\n  \n  B --> C\n', caption: 'Fences & </pre>' }], { body: true }), 'Diagram (mermaid):\n\n    graph LR\n      A["```"] --> B["</script>"]\n      \n      B --> C\n\nFences & E<lt>/preE<gt>\n');
  assert.equal(toPod([{ type: 'diagram', source: 'pie\n  "A" : 1' }], { body: true }), 'Diagram (mermaid):\n\n    pie\n      "A" : 1\n');
});

test('steps are a numbered =item list, each title in B<> over its blocks; a step with neither is left out', () => {
  const s = (title, ...blocks) => ({ ...(title && { title }), ...(blocks.length && { blocks }) });
  const out = toPod([{ type: 'steps', steps: [s('Install', p(t('Fetch it'))), s(''), s('', p(t('Run it')))] }], { body: true });
  assert.equal(out, '=over 4\n\n=item 1.\n\nB<Install>\n\nFetch it\n\n=item 2.\n\nRun it\n\n=back\n');
});

test('lists nest as =over 4 to =back pairs down to MAX_DEPTH, then the too-deep notice once', () => {
  const chain = (n) => Array.from({ length: n - 1 }).reduce((b, _, i) => ({ type: 'list', items: [{ content: [t(`w${n - 1 - i}`)], children: [b] }] }), { type: 'list', items: [[t(`w${n}`)]] });
  const at = toPod([chain(MAX_DEPTH)], { body: true });
  assert.deepEqual([at.split('=over 4').length - 1, at.split('=back').length - 1, at.includes(TOO_DEEP)], [MAX_DEPTH, MAX_DEPTH, false]);
  const past = toPod([chain(MAX_DEPTH + 1)], { body: true });
  assert.deepEqual([past.split(TOO_DEEP).length - 1, past.includes(`w${MAX_DEPTH}\n`), past.includes(`w${MAX_DEPTH + 1}`)], [1, true, false]);
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toPod(structuredClone(GUIDE)), toPod(structuredClone(GUIDE)));
});
