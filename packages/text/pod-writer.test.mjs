// toPod writes a doc as Perl's POD: =pod, =head1 NAME and the title, =head1 to =head4 headings, B<>
// I<> C<> F<> codes (C<< >> round a >), L<> links, =over lists of each kind, verbatim code and tables,
// =over quotes and callouts, then =cut. Doc text goes through one escape, so { } < > and a line opening
// with = stay text.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { toPod, writer } from './writers/pod.js';
import { MAX_DEPTH, TOO_DEEP } from './util.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';

function checkPod(pod, label = '') {
  const r = spawnSync('podchecker', ['-'], { input: pod, encoding: 'utf8' });
  assert.equal(r.error, undefined, `${label}: podchecker failed to spawn: ${r.error}`);
  assert.equal(r.status, 0, `${label}: podchecker errors:\n${r.stderr}\n--- POD ---\n${pod}`);
  assert.doesNotMatch(r.stderr, /\*\*\* ERROR:/, `${label}: podchecker errors:\n${r.stderr}\n--- POD ---\n${pod}`);
}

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
  const pod = toPod(structuredClone(GUIDE));
  assert.equal(pod, toPod(structuredClone(GUIDE)));
  checkPod(pod, 'GUIDE');
});

test('P2-1: Unicode whitespace before = still escapes leading = after trimming', () => {
  const doc = {
    blocks: [
      p(t('\u00A0=cut')),
      p(t('\u2003=head1 fake')),
      p(t('before'), { type: 'hardBreak' }, t('\u00A0=cut')),
      p(t('cr\r=cut')),
    ],
  };
  const body = toPod(doc, { body: true });
  assert.equal(body, 'Z<>=cut\n\nZ<>=head1 fake\n\nbefore\nZ<>=cut\n\ncr\nZ<>=cut\n');
  checkPod(toPod(doc), 'P2-1');
});

test('P2-2: bare CR in diagrams and code normalizes to LF, and uncaptioned diagrams keep trailing spaces', () => {
  const doc = {
    blocks: [
      { type: 'diagram', source: 'graph TD\r\r=cut\r\rA --> B' },
      { type: 'code', lang: 'perl', value: 'my $x = 1;\r\r=cut\r\rprint $x;\r\n' },
      { type: 'diagram', source: 'graph LR\n  A --> B  ' },
      { type: 'diagram', source: 'graph LR\n  A --> B\n  ' },
    ],
  };
  const body = toPod(doc, { body: true });
  assert.ok(!body.includes('\r'), 'no CR bytes left in output');
  assert.equal(
    body,
    [
      'Diagram (mermaid):\n\n    graph TD\n    \n    =cut\n    \n    A --> B',
      '=for highlighter language=perl\n\n    my $x = 1;\n\n    =cut\n\n    print $x;',
      'Diagram (mermaid):\n\n    graph LR\n      A --> B  ',
      'Diagram (mermaid):\n\n    graph LR\n      A --> B\n      ',
    ].join('\n\n') + '\n',
  );
  checkPod(toPod(doc), 'P2-2');
});

test('P2-3: emphasis spanning blank lines or consecutive hard breaks closes and reopens per paragraph', () => {
  const doc = {
    blocks: [
      p(t('First\n\nSecond', ['bold'])),
      p(t('Alpha\r\rBeta', ['italic'])),
      p({ type: 'strong', children: [t('One'), { type: 'hardBreak' }, { type: 'hardBreak' }, t('Two')] }),
      p({ type: 'strong', children: [{ type: 'em', children: [t('Deep'), { type: 'hardBreak' }, { type: 'hardBreak' }, t('Nested')] }] }),
    ],
  };
  const body = toPod(doc, { body: true });
  assert.equal(
    body,
    [
      'B<First>\n\nB<Second>',
      'I<Alpha>\n\nI<Beta>',
      'B<One>\n\nB<Two>',
      'B<I<Deep>>\n\nB<I<Nested>>',
    ].join('\n\n') + '\n',
  );
  checkPod(toPod(doc), 'P2-3');
});

test('P2-4: headings nested inside steps, callouts, or list items render without =headN inside =over', () => {
  const h = (text) => ({ type: 'heading', level: 2, content: [t(text)] });
  const doc = {
    blocks: [
      { type: 'steps', steps: [{ title: 'Prepare', blocks: [h('Step Heading'), p(t('Step body'))] }] },
      { type: 'callout', tone: 'info', content: [t('Lead')], slots: { body: [h('Callout Heading'), p(t('Callout body'))] } },
      {
        type: 'list',
        items: [
          {
            content: [t('Item')],
            children: [
              { type: 'heading', level: 3, content: [t('Item '), t('Heading', ['bold'])] },
              { type: 'section', blocks: [h('Section-in-List Heading')] },
            ],
          },
        ],
      },
    ],
  };
  const body = toPod(doc, { body: true });
  assert.doesNotMatch(body, /^=head\d/m, 'no =headN emitted inside =over');
  assert.ok(body.includes('B<Step Heading>'));
  assert.ok(body.includes('B<Callout Heading>'));
  assert.ok(body.includes('B<Item Heading>'));
  assert.ok(body.includes('B<Section-in-List Heading>'));
  checkPod(toPod(doc), 'P2-4');
});

test('P2-5: ordered lists with start !== 1 and whitespace-only bold definition terms emit valid POD lists', () => {
  const doc = {
    blocks: [
      { type: 'list', ordered: true, start: 0, items: [[t('Zero')], [t('One')]] },
      { type: 'list', ordered: true, start: 3, items: [[t('Three')], [t('Four')]] },
      {
        type: 'list',
        items: [
          { content: [t('   ', ['bold'])], children: [p(t('Blank term description'))] },
          { content: [t('Named', ['bold'])], children: [p(t('Named description'))] },
        ],
      },
    ],
  };
  const body = toPod(doc, { body: true });
  assert.ok(body.includes('=item Z<>0.\n\nZero\n\n=item Z<>1.\n\nOne'));
  assert.ok(body.includes('=item Z<>3.\n\nThree\n\n=item Z<>4.\n\nFour'));
  assert.doesNotMatch(body, /^=item[ \t]*$/m, 'no bare =item emitted');
  checkPod(toPod(doc), 'P2-5');
});

test('P2-6: internal #links resolve ID-less heading slugs and headings containing hard breaks consistently', () => {
  const doc = {
    blocks: [
      { type: 'heading', level: 2, content: [t('Setup guide')] },
      { type: 'heading', id: 'broken-id', level: 2, content: [t('Break'), { type: 'hardBreak' }, t('heading')] },
      { type: 'heading', level: 2, content: [t('Split'), { type: 'hardBreak' }, t('slug')] },
      { type: 'section', blocks: [{ type: 'heading', level: 2, content: [t('Inside section')] }] },
      p(
        t('one', link('#setup-guide')),
        t(', '),
        t('two', link('#broken-id')),
        t(', '),
        t('three', link('#split-slug')),
        t(', '),
        t('four', link('#inside-section')),
      ),
    ],
  };
  const body = toPod(doc, { body: true });
  assert.ok(
    body.includes('L<one|/"Setup guide">, L<two|/"Break heading">, L<three|/"Split slug">, L<four|/"Inside section">'),
    body,
  );
  checkPod(toPod(doc), 'P2-6');
});

test('P2-7: definition paragraphs and figure image/table children respect MAX_DEPTH', () => {
  const nestInExpandables = (leaf, depth) =>
    Array.from({ length: depth }).reduce((child, _, i) => ({ type: 'expandable', summary: `L${i}`, blocks: [child] }), leaf);
  const defList = {
    type: 'list',
    items: [{ content: [t('Term', ['bold'])], children: [p(t('DeepDefPara'))] }],
  };
  const figImg = {
    type: 'figure',
    caption: 'ImgCap',
    child: { type: 'image', src: 'https://example.com/x.png', alt: 'DeepImgAlt' },
  };
  const figTbl = {
    type: 'figure',
    caption: 'TblCap',
    child: { type: 'table', head: [[t('Col')]], rows: [[[t('DeepTblCell')]]] },
  };
  for (const [label, leaf, forbidden] of [
    ['definition paragraph', defList, 'DeepDefPara'],
    ['figure image', figImg, 'DeepImgAlt'],
    ['figure table', figTbl, 'DeepTblCell'],
  ]) {
    const doc = { blocks: [nestInExpandables(leaf, MAX_DEPTH - 1)] };
    const pod = toPod(doc);
    assert.ok(!pod.includes(forbidden), `${label} bypassed MAX_DEPTH:\n${pod}`);
    assert.equal(pod.split(TOO_DEEP).length - 1, 1, `${label} should emit TOO_DEEP once:\n${pod}`);
    checkPod(pod, `P2-7 ${label}`);
  }
});

test('P2-8: section containers render child diagrams, steps, lists, and headings as real POD blocks', () => {
  const doc = {
    blocks: [
      {
        type: 'section',
        title: 'Overview',
        blocks: [
          { type: 'heading', level: 2, content: [t('Flow')] },
          { type: 'diagram', source: 'graph LR\n  A --> B', caption: 'Pipeline' },
          { type: 'steps', steps: [{ title: 'Run', blocks: [p(t('Execute it'))] }] },
          { type: 'list', items: [[t('Alpha')], [t('Beta')]] },
        ],
      },
    ],
  };
  const body = toPod(doc, { body: true });
  assert.equal(
    body,
    [
      'B<Overview>',
      '=head2 Flow',
      'Diagram (mermaid):\n\n    graph LR\n      A --> B\n\nPipeline',
      '=over 4\n\n=item 1.\n\nB<Run>\n\nExecute it\n\n=back',
      '=over 4\n\n=item *\n\nAlpha\n\n=item *\n\nBeta\n\n=back',
    ].join('\n\n') + '\n',
  );
  checkPod(toPod(doc), 'P2-8');
});

test('unresolved #links to block-ids, headings inside =over, or missing anchors emit plain text and pass podchecker', () => {
  const doc = {
    blocks: [
      { type: 'heading', id: 'real-head', level: 2, content: [t('Real heading')] },
      { type: 'paragraph', id: 'note-1', content: [t('A paragraph with an id.')] },
      {
        type: 'list',
        items: [
          {
            content: [t('Item')],
            children: [{ type: 'heading', id: 'tip-head', level: 3, content: [t('Tip heading')] }],
          },
        ],
      },
      {
        type: 'callout',
        tone: 'info',
        content: [t('Lead')],
        slots: {
          body: [{ type: 'heading', id: 'hidden', level: 2, content: [t('Hidden heading')] }],
        },
      },
      {
        type: 'steps',
        steps: [{ title: 'Do', blocks: [{ type: 'heading', id: 'step-head', level: 3, content: [t('Step heading')] }] }],
      },
      p(
        t('real', link('#real-head')),
        t(', '),
        t('see', link('#note-1')),
        t(', '),
        t('tip', link('#tip-head')),
        t(', '),
        t('callout heading', link('#hidden')),
        t(', '),
        t('step heading', link('#step-head')),
        t(', '),
        t('nowhere', link('#missing')),
      ),
    ],
  };
  const body = toPod(doc, { body: true });
  assert.ok(
    body.includes('L<real|/"Real heading">, see, tip, callout heading, step heading, nowhere'),
    body,
  );
  assert.doesNotMatch(body, /L<[^>]*(?:note-1|tip-head|hidden|step-head|missing)/, body);
  checkPod(toPod(doc), 'unresolved internal links');
});

test('code or a diagram holding a long run of blank lines is written in linear time, each line kept', () => {
  // 100,000 newlines between two lines. Cutting the last newlines with /\n+$/ tried each one as a start.
  const code = { type: 'code', lang: 'text', value: `first${'\n'.repeat(100_000)}last\n\n` };
  assert.equal(underBudget(250, () => toPod([code])), `=pod\n\n=for highlighter language=text\n\n    first${'\n'.repeat(100_000)}    last\n\n=cut\n`);
  const diagram = { type: 'diagram', source: `graph TD${'\n'.repeat(100_000)}A-->B\n` };
  assert.equal(underBudget(250, () => toPod([diagram])), `=pod\n\nDiagram (mermaid):\n\n    graph TD${'\n    '.repeat(99_999)}\n    A-->B\n\n=cut\n`);
});

test('text holding a long run of line separators is escaped in linear time, a = opening a line still guarded', () => {
  // 100,000 U+2028s, each a line start to a multiline ^: /^([^\S\n]*)=/gm scanned the run from each one.
  const run = '\u2028'.repeat(100_000);
  const out = underBudget(250, () => toPod([p(t(`a${run} =b`)), p(t(`c${run}`))]));
  // They stay as written inside a line; the ones ending a paragraph go, as its spaces do.
  assert.equal(out, `=pod\n\n=encoding UTF-8\n\na${run} Z<>=b\n\nc\n\n=cut\n`);
});
