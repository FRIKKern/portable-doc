// toXWiki writes a doc as XWiki 2.1 syntax: = headings =, ** // __ -- ## ^^ ,, marks, [[words>>url]],
// [[words>>slug]] and [[words>>||anchor="id"]] links, [[image:src||alt="alt"]], * and 1. lists nested by
// repeat, ; term and : words, |= and | tables, {{code}}, > quotes, {{warning}} and {{info}} callouts, {{toc/}}
// and ----. Doc text goes through one escape, a ~ before each character XWiki reads as markup, so
// {{groovy}}, { } < > and XWiki's marks in it stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { anchor } from './heading-anchors.js';
import { fromXWiki } from './xwiki-import.js';
import { toXWiki, writer } from './writers/xwiki.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  blocks: [
    { type: 'toc' },
    { type: 'heading', level: 2, content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(', '), t('wet', ['underline']), t(', '), t('old', ['strike']), t(', '), t('rake', ['code']), t(', x'), t('2', ['sup']), t(' and H'), t('2', ['sub']), t('O; see '), t('the trail', link('./trail.json')), t(', '), t('the wiki', link('https://example.com/wiki')), t(', '), t('setup', link('#setup')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 6, content: [t('Packing')] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [{ content: [t('bread')], children: [{ type: 'list', items: [[t('rye')]] }] }, [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'code', lang: 'ruby', value: 'puts "{x}"\n\nexit\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'warning', title: 'Bears', content: [t('Hang your food')] },
    { type: 'callout', tone: 'tip', content: [t('Start at dawn')] },
    { type: 'divider' },
  ],
};

test('a doc with headings, every mark, each link kind, an image, nested and term lists, a table, code, a quote, a warning and a tip, a contents block and a divider writes the expected XWiki', () => {
  const out = toXWiki(GUIDE);
  assert.equal(
    out,
    [
      '= Field guide =',
      '{{toc/}}',
      '== Setup ==',
      // An address safeUrl refuses is its words alone.
      'Bring **water**, //cold//, __wet__, --old--, ##rake##, x^^2^^ and H,,2,,O; see [[the trail>>trail]], [[the wiki>>https://example.com/wiki]], [[setup>>||anchor="HSetup"]] and bad.',
      '====== Packing ======',
      '[[image:https://example.com/map.png||alt="The map"]]',
      '* Food\n*1. bread\n*1*. rye\n*1. cheese\n* Tent',
      '; Cairn\n: A pile of stones\n; Blaze\n: A painted mark',
      '|= Item |= Weight\n| Tent | 2 kg\n| Stove | 1 kg',
      '{{code language="ruby"}}\nputs "{x}"\n\nexit\n{{/code}}',
      '> Leave no trace.\n> — The ranger',
      '{{warning}}\n**Warning — Bears**\n\nHang your food\n{{/warning}}',
      // A tip is an info box; its label still says the tone.
      '{{info}}\n**Success**\n\nStart at dawn\n{{/info}}',
      '----',
    ].join('\n\n') + '\n',
  );
  // render --format xwiki writes the same; the registry writes the blocks, with no title.
  assert.equal(writer.format.write(GUIDE), out);
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, out.split('\n\n').slice(1).join('\n\n'));
  // The XWiki reader takes the title, contents, headings, marks, links, image, lists, table, code, callouts and divider back.
  const { doc } = fromXWiki(out);
  assert.equal(doc.title, 'Field guide');
  const back = doc.blocks;
  assert.deepEqual(back.map((b) => b.type), ['toc', 'heading', 'paragraph', 'heading', 'image', 'list', 'paragraph', 'table', 'code', 'blockquote', 'callout', 'callout', 'divider']);
  assert.deepEqual(back.filter((b) => b.type === 'heading').map((b) => b.level), [2, 6]);
  assert.deepEqual(back[2].content.filter((n) => n.type !== 'text').map((n) => n.type), ['strong', 'em', 'underline', 'strikethrough', 'code', 'link', 'link', 'link']);
  assert.deepEqual(back[2].content.filter((n) => n.type === 'link').map((n) => n.href), ['./trail.json', 'https://example.com/wiki', '#setup']);
  assert.deepEqual(back[2].content.filter((n) => n.marks).map((n) => n.marks), [['sup'], ['sub']]);
  assert.deepEqual(back[4], { type: 'image', src: 'https://example.com/map.png', alt: 'The map' });
  assert.equal(back[5].items[0].children[0].ordered, true);
  assert.equal(back[5].items[0].children[0].items[0].children[0].ordered, false);
  assert.deepEqual(back[8], { type: 'code', value: 'puts "{x}"\n\nexit', lang: 'ruby' });
  assert.deepEqual(back.filter((b) => b.type === 'callout').map((b) => b.tone), ['warning', 'info']);
});

test('doc text holding {{groovy}} stays escaped text, and never opens a macro', () => {
  const out = toXWiki([p(t('{{groovy}}println "hi"{{/groovy}} and {{html}}<b>x</b>{{/html}}'))]);
  assert.equal(out, '~{~{groovy~}~}println "hi"~{~{/groovy~}~} and ~{~{html~}~}~<b~>x~</b~>~{~{/html~}~}\n');
  assert.ok(!/(?<!~)[{}]/.test(out), 'no { or } stands unescaped');
  const { doc, notices } = fromXWiki(out);
  assert.deepEqual(doc.blocks, [p(t('{{groovy}}println "hi"{{/groovy}} and {{html}}<b>x</b>{{/html}}'))]);
  assert.deepEqual(notices, []);
});

test('text holding { } < > and XWiki marks stays text, through the one escape', () => {
  const words = '{x} <script>alert(1)</script> a**b //c// __d-- ##e## ^^f,, ~g [[h]] i|j \\\\ (% k %) https://example.com/a?q=1';
  const out = toXWiki([p(t(words)), p(t('= not a heading')), p(t('* not an item')), p(t('1. not a step')), p(t('; not a term')), p(t('----')), { type: 'heading', level: 1, content: [t('a <b> {c} =')] }]);
  assert.equal(
    out,
    [
      '~{x~} ~<script~>alert(1)~</script~> a~*~*b ~/~/c~/~/ ~_~_d~-~- ~#~#e~#~# ~^~^f~,~, ~~g ~[~[h~]~] i~|j ~\\~\\ ~(% k ~%) https://example.com/a?q=1',
      '~= not a heading',
      '~* not an item',
      '~1. not a step',
      '~; not a term',
      '~-~-~-~-',
      '= a ~<b~> ~{c~} ~= =',
    ].join('\n\n') + '\n',
  );
  // Read back, each is the text it was; the address in the words is a link to itself.
  const back = fromXWiki(out).doc.blocks;
  const text = (b) => b.content.map((n) => (n.type === 'link' ? n.children.map((k) => k.value).join('') : n.value)).join('');
  assert.deepEqual(back.map(text), [words, '= not a heading', '* not an item', '1. not a step', '; not a term', '----', 'a <b> {c} =']);
  // Code is written as written inside {{code}}; code holding {{/code}} is escaped text instead.
  assert.equal(toXWiki([{ type: 'code', value: '<script>{x}</script>' }]), '{{code}}\n<script>{x}</script>\n{{/code}}\n');
  assert.equal(toXWiki([{ type: 'code', value: 'a {{/code}}\n= b' }]), 'a ~{~{/code~}~}\\\\\n~= b\n');
  // Inline code holding markup is verbatim; image alt text and anchor ids are quoted parameters.
  assert.equal(toXWiki([p(t('a**b', ['code']))]), '{{{a**b}}}\n');
  assert.equal(toXWiki([{ type: 'image', src: './a b.png', alt: 'say "hi"' }]), '[[image:a%20b.png||alt="say ~"hi~""]]\n');
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toXWiki(GUIDE), toXWiki(structuredClone(GUIDE)));
  assert.equal(toXWiki([]), '');
});

test('fallback code keeps indented block markers as text, including inside a callout', () => {
  const lines = ['  = foo', '  * item', '  1. item', '  ; term', '\t: definition', '  |= header', '  | cell'];
  for (const macro of ['code', 'warning']) {
    const source = [`{{/${macro}}}`, ...lines];
    const code = { type: 'code', value: source.join('\n') };
    const block = macro === 'code' ? code : { type: 'callout', tone: 'warning', slots: { body: [code] } };
    const out = toXWiki([block]);
    const { blocks } = fromXWiki(out).doc;
    const body = macro === 'code' ? blocks : blocks[0].slots.body;
    assert.deepEqual(body, [p(t(source.join('\n\n')))], out);
    for (const line of lines) assert.ok(out.includes(line.replace(/\S/, '~$&')), out);
  }
});

test('P2-1: inline code, code blocks, and callouts neutralize {{{/}}}, {{code}}/{{/code}}, and callout closing macros', () => {
  const inlineTriple = toXWiki([p(t('{{{open', ['code']), t(' '), t('close}}}', ['code']), t(' '), t('{{/warning}}', ['code']))]);
  assert.ok(!inlineTriple.includes('{{{'), `must not leave raw {{{: ${inlineTriple}`);
  assert.ok(!inlineTriple.includes('}}}'), `must not leave raw }}}: ${inlineTriple}`);
  assert.ok(!inlineTriple.includes('{{/warning}}'), `must not leave raw {{/warning}}: ${inlineTriple}`);

  const openCodeInCode = toXWiki([{ type: 'code', value: 'before\n{{code language="js"}}\nafter' }]);
  assert.ok(!/\{\{\s*code\b/i.test(openCodeInCode), `must not leave raw {{code}} in code block: ${openCodeInCode}`);
  assert.ok(!openCodeInCode.includes('{{/code}}'));

  for (const [tone, macro] of [['warning', 'warning'], ['info', 'info'], ['danger', 'error'], ['success', 'success']]) {
    const out = toXWiki([
      {
        type: 'callout',
        tone,
        content: [t(`inline {{/${macro}}}`, ['code'])],
        slots: {
          body: [
            { type: 'code', value: `inside {{/${macro}}} code` },
            { type: 'callout', tone, content: [t('nested same tone')] },
          ],
        },
      },
    ]);
    const opens = out.match(new RegExp(`\\{\\{${macro}\\}\\}`, 'gi')) ?? [];
    const closes = out.match(new RegExp(`\\{\\{/${macro}\\}\\}`, 'gi')) ?? [];
    assert.equal(opens.length, 2, `${tone} callout must have 2 balanced opens: ${out}`);
    assert.equal(closes.length, 2, `${tone} callout must have 2 balanced closes (none from code/inline): ${out}`);
    assert.ok(out.includes(`~{~{/${macro}~}~}`), `inline/code closing tag must be escaped: ${out}`);
    assert.ok(out.endsWith(`{{/${macro}}}\n`));
    assert.ok(out.includes('nested same tone'));
  }
});

test('P2-2: heading text escapes = everywhere while keeping link URLs intact', () => {
  assert.equal(toXWiki([{ type: 'heading', level: 2, content: [t('Cost = 3')] }]), '== Cost ~= 3 ==\n');
  assert.equal(toXWiki([{ type: 'heading', level: 1, content: [t('a == b')] }]), '= a ~=~= b =\n');
  assert.equal(
    toXWiki([{ type: 'heading', level: 2, content: [t('Cost = 3 '), t('ref', link('https://example.com/?a=1'))] }]),
    '== Cost ~= 3 [[ref>>https://example.com/?a=1]] ==\n',
  );
  const { doc } = fromXWiki(toXWiki([{ type: 'heading', level: 2, content: [t('Cost = 3')] }]));
  assert.deepEqual(doc.blocks, [{ type: 'heading', level: 2, content: [t('Cost = 3')] }]);
});

test('P2-3: raw-only line-start escaping preserves leading bold, prevents adjacent plain runs from forming marks, and escapes ((( / )))', () => {
  assert.equal(toXWiki([p(t('Bold start', ['bold']), t(' and rest'))]), '**Bold start** and rest\n');
  assert.equal(toXWiki([p(t('line 1\n'), t('Bold line 2', ['bold']))]), 'line 1\n**Bold line 2**\n');
  assert.equal(toXWiki([p(t('a*'), t('*b*'), t('*c'))]), 'a~*~*b~*~*c\n');
  assert.equal(toXWiki([p(t('a/'), t('/b'))]), 'a~/~/b\n');
  assert.equal(toXWiki([p(t('a*'), t('bold', ['bold']))]), 'a~***bold**\n');
  assert.equal(toXWiki([p(t('(((group)))'))]), '~(~(~(group~)~)~)\n');
  assert.equal(toXWiki([p(t('(('), t('(split)'), t('))'))]), '~(~(~(split~)~)~)\n');
});

test('P2-4: normalizes CRLF and bare CR and preserves bold/emphasis across paragraph breaks', () => {
  assert.equal(toXWiki([p(t('one\r= still prose'))]), 'one\n~= still prose\n');
  assert.equal(toXWiki([p(t('one\r\n\r\nsecond'))]), 'one\n\nsecond\n');
  assert.equal(toXWiki([p(t('first\n\nsecond', ['bold']))]), '**first**\n\n**second**\n');
  assert.equal(toXWiki([p(t('first\r\n\r\nsecond', ['italic']))]), '//first//\n\n//second//\n');
  assert.equal(toXWiki([p(t('first\n= still bold', ['bold']))]), '**first\n~= still bold**\n');
});

test('P2-5: escapes >> and ]] in link labels (including code labels), ~ as ~~ in URLs, and " and ]] in image alt', () => {
  assert.equal(
    toXWiki([p(t('a >> b ]] c', link('https://example.com/~alice')))]),
    '[[a ~~~>~~~> b ~~~]~~~] c>>https://example.com/~~alice]]\n',
  );
  assert.equal(
    toXWiki([p(t('a >> b', ['code', ...link('https://example.com/~bob')]))]),
    '[[##a ~~~>~~~> b##>>https://example.com/~~bob]]\n',
  );
  assert.equal(
    toXWiki([p({ type: 'link', href: 'https://example.com/~carol', children: [{ type: 'code', value: 'x]]y' }] })]),
    '[[##x~~~]~~~]y##>>https://example.com/~~carol]]\n',
  );
  assert.equal(
    toXWiki([{ type: 'image', src: 'https://example.com/~dan/pic.png', alt: 'say "hi" ]] now' }]),
    '[[image:https://example.com/~~dan/pic.png||alt="say ~"hi~" ~]~] now"]]\n',
  );
});

test('P2-6: emits {{id name="..."/}} for explicit ids and resolves same-page #anchor links consistently including hard-break headings', () => {
  const doc = [
    { type: 'heading', level: 2, id: 'custom-setup', content: [t('Setup')] },
    { type: 'heading', level: 2, content: [t('Getting Started')] },
    { type: 'heading', level: 2, content: [t('Line one'), { type: 'hardBreak' }, t('Line two')] },
    { type: 'heading', level: 2, content: [t('Notes')] },
    { type: 'heading', level: 2, content: [t('Notes')] },
    p(
      t('a', link('#custom-setup')),
      t(' '),
      t('b', link('#getting-started')),
      t(' '),
      t('c', link('#line-one-line-two')),
      t(' '),
      t('d', link('#line-oneline-two')),
      t(' '),
      t('e', link('#notes')),
      t(' '),
      t('f', link('#notes-2')),
    ),
  ];
  const out = toXWiki(doc);
  assert.ok(out.includes('{{id name="custom-setup"/}}\n== Setup =='));
  assert.ok(out.includes('[[a>>||anchor="custom-setup"]]'));
  assert.ok(out.includes('[[b>>||anchor="HGettingStarted"]]'));
  assert.ok(out.includes('== Line one\\\\Line two =='));
  assert.ok(out.includes('[[c>>||anchor="HLineoneLinetwo"]]'));
  assert.ok(out.includes('[[d>>||anchor="HLineoneLinetwo"]]'));
  assert.ok(out.includes('[[e>>||anchor="HNotes"]]'));
  assert.ok(out.includes('[[f>>||anchor="HNotes-1"]]'));
});

test('P2-7: mixed nested list markers follow XWiki 2.1 (1*. and *1.) and code children preserve blank lines', () => {
  const mixed = {
    type: 'list',
    ordered: true,
    items: [
      {
        content: [t('Ordered')],
        children: [{ type: 'list', items: [[t('Bullet inside ordered')]] }],
      },
      [t('Second')],
    ],
  };
  assert.equal(toXWiki([mixed]), '1. Ordered\n1*. Bullet inside ordered\n1. Second\n');

  const withCode = {
    type: 'list',
    ordered: true,
    items: [
      {
        content: [t('Run')],
        children: [{ type: 'code', lang: 'js', value: 'const a = 1;\n\n  const b = 2;' }],
      },
      [t('Done')],
    ],
  };
  const out = toXWiki([withCode]);
  assert.ok(out.includes('{{code language="js"}}\nconst a = 1;\n\n  const b = 2;\n{{/code}}'), out);
  assert.ok(out.includes('1. Done'), out);
});

test('P2-8: section and steps render child headings and callouts as proper XWiki blocks', () => {
  const sec = {
    type: 'section',
    title: 'Part one',
    blocks: [
      { type: 'heading', level: 2, content: [t('Details')] },
      { type: 'callout', tone: 'warning', title: 'Careful', content: [t('Hot surface')] },
    ],
  };
  assert.equal(
    toXWiki([sec]),
    '**Part one**\n\n== Details ==\n\n{{warning}}\n**Warning — Careful**\n\nHot surface\n{{/warning}}\n',
  );

  const st = {
    type: 'steps',
    steps: [
      {
        title: 'Prepare',
        blocks: [
          { type: 'heading', level: 3, content: [t('Check gear')] },
          { type: 'callout', tone: 'warning', content: [t('Mind the edge')] },
        ],
      },
      { title: 'Go' },
    ],
  };
  const stOut = toXWiki([st]);
  assert.ok(stOut.includes('=== Check gear ==='), stOut);
  assert.ok(stOut.includes('{{warning}}\n**Warning**\n\nMind the edge\n{{/warning}}'), stOut);
  assert.ok(stOut.includes('1. **Go**'), stOut);
});

test('P2-9: MAX_DEPTH is enforced across definition lists, image figures, and nested sections without restarting depth', () => {
  // Wrap a leaf block in `n` nested expandables (depths 0..n-1); leaf sits at depth n.
  const wrapInExpandables = (leaf, n) => {
    let cur = leaf;
    for (let i = 0; i < n; i++) cur = { type: 'expandable', summary: '', blocks: [cur] };
    return cur;
  };
  // Definition list at depth 99 -> its paragraph child is at depth 100 (MAX_DEPTH).
  const defAtLimit = wrapInExpandables(
    { type: 'list', items: [{ content: [t('Term', ['bold'])], children: [p(t('Hidden definition'))] }] },
    99,
  );
  const defOut = toXWiki([defAtLimit]);
  assert.ok(defOut.includes('Nested too deep to show'), defOut);
  assert.ok(!defOut.includes('Hidden definition'), defOut);

  // Image figure at depth 99 -> its image child is at depth 100 (MAX_DEPTH).
  const figAtLimit = wrapInExpandables(
    { type: 'figure', child: { type: 'image', src: 'https://example.com/deep.png', alt: 'Deep' }, caption: 'Cap' },
    99,
  );
  const figOut = toXWiki([figAtLimit]);
  assert.ok(figOut.includes('Nested too deep to show'), figOut);
  assert.ok(!figOut.includes('deep.png'), figOut);

  // Section at depth 99 -> its child paragraph is at depth 100 (MAX_DEPTH) and must not restart depth.
  const secAtLimit = wrapInExpandables({ type: 'section', blocks: [p(t('Too deep text'))] }, 99);
  const secOut = toXWiki([secAtLimit]);
  assert.ok(secOut.includes('Nested too deep to show'), secOut);
  assert.ok(!secOut.includes('Too deep text'), secOut);
});

test('P2-v2-1: image alt and link anchor parameters neutralize enclosing callout closing macros', () => {
  for (const [tone, macro] of [['warning', 'warning'], ['info', 'info'], ['danger', 'error'], ['success', 'success']]) {
    const out = toXWiki([
      {
        type: 'callout',
        tone,
        slots: {
          body: [
            { type: 'image', src: 'https://example.com/a.png', alt: `pic {{/${macro}}} tail` },
            p(t('jump', link(`./other.json#a{{/${macro}}}b`))),
          ],
        },
      },
    ]);
    const closes = out.match(new RegExp(`\\{\\{/${macro}\\}\\}`, 'gi')) ?? [];
    assert.equal(closes.length, 1, `${tone} callout must only close once: ${out}`);
    assert.ok(out.includes(`~{~{/${macro}~}~}`), `parameter closing tag must be escaped: ${out}`);
    assert.ok(out.endsWith(`{{/${macro}}}\n`), out);
  }
});

test('P2-v2-2: fromXWiki tracks nesting depth for same-tone callouts without premature close', () => {
  for (const [tone, macro, expectedTone] of [
    ['warning', 'warning', 'warning'],
    ['info', 'info', 'info'],
    ['danger', 'error', 'danger'],
    ['success', 'success', 'success'],
  ]) {
    const doc = [
      {
        type: 'callout',
        tone,
        content: [t('Outer lead')],
        slots: {
          body: [
            { type: 'callout', tone, content: [t('Inner lead')] },
            p(t('Outer tail')),
          ],
        },
      },
    ];
    const xwiki = toXWiki(doc);
    const { doc: back } = fromXWiki(xwiki);
    assert.equal(validate(back).ok, true, macro);
    assert.equal(back.blocks.length, 1, `${macro}: outer callout must remain a single block: ${JSON.stringify(back.blocks)}`);
    assert.equal(back.blocks[0].type, 'callout');
    assert.equal(back.blocks[0].tone, expectedTone);
    const innerBlocks = back.blocks[0].slots?.body ?? [];
    assert.ok(
      innerBlocks.some((b) => b.type === 'callout' && b.tone === expectedTone),
      `${macro}: inner callout must stay nested inside outer slots.body: ${JSON.stringify(back.blocks)}`,
    );
    assert.ok(
      innerBlocks.some((b) => b.type === 'paragraph' && b.content.map((n) => n.value).join('') === 'Outer tail'),
      `${macro}: trailing content after inner callout must remain inside outer callout: ${JSON.stringify(back.blocks)}`,
    );
  }
});

test('P2-v2-3: link label escaping survives XWiki escape-layer unwrap for **plain** and neutralizes || in code labels', () => {
  const plainLink = toXWiki([p(t('**plain**', link('https://example.com')))]);
  const m = /^\[\[(.*)>>https:\/\/example\.com\]\]\n$/.exec(plainLink);
  assert.ok(m, plainLink);
  // XWiki's link scanner unwraps one layer of ~ escapes before parsing the label as XWiki inline syntax.
  const afterLinkUnwrap = m[1].replace(/~([^])/g, '$1');
  const parsed = fromXWiki(afterLinkUnwrap).doc.blocks;
  assert.deepEqual(parsed, [p(t('**plain**'))], `unwrapped label "${afterLinkUnwrap}" must stay plain text, not bold`);

  const codePipeMark = toXWiki([p(t('a || b', ['code', ...link('https://example.com')]))]);
  assert.ok(!codePipeMark.includes('||'), `inline code in link must not emit raw ||: ${codePipeMark}`);

  const codePipeNode = toXWiki([p({ type: 'link', href: 'https://example.com', children: [{ type: 'code', value: 'x || y' }] })]);
  assert.ok(!codePipeNode.includes('||'), `code child in link must not emit raw ||: ${codePipeNode}`);
});

test('P2-v2-4: XWiki IdGenerator hex-encodes non-ASCII heading anchors and emits explicit ids on nested lists', () => {
  const doc = [
    { type: 'heading', level: 2, content: [t('Café')] },
    { type: 'heading', level: 2, content: [t('A & B')] },
    {
      type: 'list',
      items: [
        {
          content: [t('Parent')],
          children: [
            { type: 'list', id: 'sub-list', items: [[t('Child')]] },
          ],
        },
        [t('Sibling')],
      ],
    },
    p(t('cafe', link('#café')), t(' '), t('ab', link('#a-b')), t(' '), t('sub', link('#sub-list'))),
  ];
  const out = toXWiki(doc);
  assert.ok(out.includes('[[cafe>>||anchor="HCafE9"]]'), out);
  assert.ok(out.includes('[[ab>>||anchor="HA26B"]]'), out);
  assert.ok(out.includes('{{id name="sub-list"/}}'), `explicit id on nested list must be emitted: ${out}`);
  assert.ok(out.includes('[[sub>>||anchor="sub-list"]]'), out);
});

test('P2-v2-5: nested definition lists stay inside ((( ... ))) and fromXWiki parses ((( ... ))) list item groups without splitting the list', () => {
  const nestedDef = {
    type: 'list',
    items: [
      {
        content: [t('Glossary')],
        children: [
          {
            type: 'list',
            items: [
              { content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] },
            ],
          },
        ],
      },
      [t('Next item')],
    ],
  };
  const defOut = toXWiki([nestedDef]);
  assert.equal(defOut, '* (((\nGlossary\n\n; Cairn\n: A pile of stones\n)))\n* Next item\n');

  const backDef = fromXWiki(defOut).doc;
  assert.equal(validate(backDef).ok, true);
  assert.equal(backDef.blocks.length, 1, `list must not split on ((( ... ))): ${JSON.stringify(backDef.blocks)}`);
  assert.equal(backDef.blocks[0].type, 'list');
  assert.equal(backDef.blocks[0].items.length, 2);
  assert.deepEqual(backDef.blocks[0].items[0].content, [t('Glossary')]);
  assert.ok(!JSON.stringify(backDef.blocks[0]).includes('((('), `((( must not become literal item text: ${JSON.stringify(backDef.blocks[0])}`);
  assert.deepEqual(backDef.blocks[0].items[1], [t('Next item')]);

  // Also round-trip a list item containing a code block inside ((( ... ))).
  const withCode = {
    type: 'list',
    ordered: true,
    items: [
      {
        content: [t('Run')],
        children: [{ type: 'code', lang: 'js', value: 'const a = 1;\n\n  const b = 2;' }],
      },
      [t('Done')],
    ],
  };
  const backCode = fromXWiki(toXWiki([withCode])).doc;
  assert.equal(validate(backCode).ok, true);
  assert.equal(backCode.blocks.length, 1, `ordered list with code child must stay one list: ${JSON.stringify(backCode.blocks)}`);
  assert.equal(backCode.blocks[0].items.length, 2);
  assert.deepEqual(backCode.blocks[0].items[0], {
    content: [t('Run')],
    children: [{ type: 'code', value: 'const a = 1;\n\n  const b = 2;', lang: 'js' }],
  });
  assert.deepEqual(backCode.blocks[0].items[1], [t('Done')]);
});

test('P2-v2-6: coalesces adjacent text runs before normalizing split CRLF', () => {
  assert.equal(toXWiki([p(t('a\r'), t('\nb'))]), 'a\nb\n');
  assert.equal(toXWiki([p(t('a\r'), t('\n\r'), t('\nb'))]), 'a\n\nb\n');
  assert.equal(toXWiki([p({ type: 'strong', children: [t('a\r'), t('\nb')] })]), '**a\nb**\n');
});

test('P2-v2-7: fallback rendering respects MAX_DEPTH without restarting at depth 0', () => {
  const wrapInExpandables = (leaf, n) => {
    let cur = leaf;
    for (let i = 0; i < n; i++) cur = { type: 'expandable', summary: '', blocks: [cur] };
    return cur;
  };
  const termAtLimit = wrapInExpandables(
    { type: 'terminal', title: 'Shell', children: [p(t('Hidden at depth 100'))] },
    99,
  );
  const out = toXWiki([termAtLimit]);
  assert.ok(out.includes('Nested too deep to show'), out);
  assert.ok(!out.includes('Hidden at depth 100'), out);

  const cardAtLimit = wrapInExpandables(
    { type: 'card', slots: { body: [p(t('Hidden card child'))] } },
    99,
  );
  const cardOut = toXWiki([cardAtLimit]);
  assert.ok(cardOut.includes('Nested too deep to show'), cardOut);
  assert.ok(!cardOut.includes('Hidden card child'), cardOut);
});

test('P2-v3-1: literal macro tags inside code, verbatim, inline {{{...}}}, and ~-escapes do not break enclosing callouts', () => {
  const withCode = [
    '{{warning}}',
    'Lead',
    '',
    '{{code}}',
    '{{warning}}',
    '{{/code}}',
    '',
    'Tail',
    '{{/warning}}',
    '',
  ].join('\n');
  const codeDoc = fromXWiki(withCode).doc;
  assert.equal(validate(codeDoc).ok, true);
  assert.equal(codeDoc.blocks.length, 1, `callout must not break on {{warning}} inside {{code}}: ${JSON.stringify(codeDoc.blocks)}`);
  assert.equal(codeDoc.blocks[0].type, 'callout');
  assert.equal(codeDoc.blocks[0].tone, 'warning');
  assert.deepEqual(codeDoc.blocks[0].content, [t('Lead')]);
  assert.deepEqual(codeDoc.blocks[0].slots?.body, [
    { type: 'code', value: '{{warning}}' },
    p(t('Tail')),
  ]);

  const withVerbatimMacro = [
    '{{warning}}',
    'Before',
    '',
    '{{verbatim}}',
    '{{warning}}',
    '{{/verbatim}}',
    '',
    'After',
    '{{/warning}}',
    '',
  ].join('\n');
  const verbMacroDoc = fromXWiki(withVerbatimMacro).doc;
  assert.equal(validate(verbMacroDoc).ok, true);
  assert.equal(verbMacroDoc.blocks.length, 1, `callout must not break on {{warning}} inside {{verbatim}}: ${JSON.stringify(verbMacroDoc.blocks)}`);
  assert.equal(verbMacroDoc.blocks[0].type, 'callout');

  const withInlineVerbatim = [
    '{{warning}}',
    'See {{{{{warning}}}}} here',
    '',
    'Still inside',
    '{{/warning}}',
    '',
  ].join('\n');
  const inlineVerbDoc = fromXWiki(withInlineVerbatim).doc;
  assert.equal(validate(inlineVerbDoc).ok, true);
  assert.equal(inlineVerbDoc.blocks.length, 1, `callout must not break on {{{...}}}: ${JSON.stringify(inlineVerbDoc.blocks)}`);
  assert.equal(inlineVerbDoc.blocks[0].type, 'callout');

  const withEscaped = [
    '{{warning}}',
    'Escaped ~{{warning}} text',
    '',
    'Still inside',
    '{{/warning}}',
    '',
  ].join('\n');
  const escDoc = fromXWiki(withEscaped).doc;
  assert.equal(validate(escDoc).ok, true);
  assert.equal(escDoc.blocks.length, 1, `callout must not break on ~{{warning}}: ${JSON.stringify(escDoc.blocks)}`);
  assert.equal(escDoc.blocks[0].type, 'callout');
});

test('P2-v3-2: scanning 8,000 unfinished macro tags stays linear time (< 500ms)', () => {
  const inputs = [
    ['8000 unfinished {{warning after {{warning}}', `{{warning}}\n${'{{warning '.repeat(8000)}`],
    ['8000 unfinished {{warning on one line with {{warning}}', `{{warning}} ${'{{warning '.repeat(8000)}`],
    ['8000 unclosed {{warning}} lines', '{{warning}}\n'.repeat(8000)],
    ['20000-char unfinished macro name', `{{${'a'.repeat(20000)}`],
  ];
  for (const [label, input] of inputs) {
    const { doc } = underBudget(500, () => fromXWiki(input));
    assert.equal(validate(doc).ok, true, label);
  }
});

test('P2-v3-3: literal ))) in verbatim, image alt, ~)-escapes, and same-line ((( {{code}} do not split grouped list items', () => {
  const withVerbatim = [
    '* (((',
    'Run {{{)))}}} now',
    ')))',
    '* Next',
    '',
  ].join('\n');
  const verbDoc = fromXWiki(withVerbatim).doc;
  assert.equal(validate(verbDoc).ok, true);
  assert.equal(verbDoc.blocks.length, 1, `inline verbatim ))) must not split list: ${JSON.stringify(verbDoc.blocks)}`);
  assert.equal(verbDoc.blocks[0].items.length, 2);
  assert.deepEqual(verbDoc.blocks[0].items[0], [t('Run '), { type: 'code', value: ')))' }, t(' now')]);
  assert.deepEqual(verbDoc.blocks[0].items[1], [t('Next')]);

  const withAlt = [
    '* (((',
    'Intro',
    '',
    '[[image:https://example.com/a.png||alt="say ))) hi"]]',
    ')))',
    '* Next',
    '',
  ].join('\n');
  const altDoc = fromXWiki(withAlt).doc;
  assert.equal(validate(altDoc).ok, true);
  assert.equal(altDoc.blocks.length, 1, `image alt ))) must not split list: ${JSON.stringify(altDoc.blocks)}`);
  assert.equal(altDoc.blocks[0].items.length, 2);
  assert.deepEqual(altDoc.blocks[0].items[0], {
    content: [t('Intro')],
    children: [{ type: 'image', src: 'https://example.com/a.png', alt: 'say ))) hi' }],
  });
  assert.deepEqual(altDoc.blocks[0].items[1], [t('Next')]);

  const sameLineCode = [
    '* ((( {{code language="js"}}',
    "const x = ')))';",
    '{{/code}}',
    ')))',
    '* Next',
    '',
  ].join('\n');
  const codeDoc = fromXWiki(sameLineCode).doc;
  assert.equal(validate(codeDoc).ok, true);
  assert.equal(codeDoc.blocks.length, 1, `same-line ((( {{code}} must not split list: ${JSON.stringify(codeDoc.blocks)}`);
  assert.equal(codeDoc.blocks[0].items.length, 2);
  assert.deepEqual(codeDoc.blocks[0].items[0], {
    content: [],
    children: [{ type: 'code', value: "const x = ')))';", lang: 'js' }],
  });
  assert.deepEqual(codeDoc.blocks[0].items[1], [t('Next')]);

  const withEscapedClose = [
    '* (((',
    'Keep ~))) literal',
    ')))',
    '* Next',
    '',
  ].join('\n');
  const escDoc = fromXWiki(withEscapedClose).doc;
  assert.equal(validate(escDoc).ok, true);
  assert.equal(escDoc.blocks.length, 1, `escaped ~))) must not split list: ${JSON.stringify(escDoc.blocks)}`);
  assert.equal(escDoc.blocks[0].items.length, 2);
  assert.deepEqual(escDoc.blocks[0].items[0], [t('Keep ))) literal')]);
  assert.deepEqual(escDoc.blocks[0].items[1], [t('Next')]);

  const withEscapedBeforeClose = [
    '* (((',
    'Keep ~))))',
    '* Next',
    '',
  ].join('\n');
  const escBeforeDoc = fromXWiki(withEscapedBeforeClose).doc;
  assert.equal(validate(escBeforeDoc).ok, true);
  assert.equal(escBeforeDoc.blocks.length, 1, `~)))) must keep one ) and close group on the remaining ))): ${JSON.stringify(escBeforeDoc.blocks)}`);
  assert.equal(escBeforeDoc.blocks[0].items.length, 2);
  assert.deepEqual(escBeforeDoc.blocks[0].items[0], [t('Keep )')]);
  assert.deepEqual(escBeforeDoc.blocks[0].items[1], [t('Next')]);

  const sameLineVerbatim = [
    '* ((( {{verbatim}}',
    ')))',
    '{{/verbatim}}',
    ')))',
    '* Next',
    '',
  ].join('\n');
  const verbBlockDoc = fromXWiki(sameLineVerbatim).doc;
  assert.equal(validate(verbBlockDoc).ok, true);
  assert.equal(verbBlockDoc.blocks.length, 1, `same-line ((( {{verbatim}} must not split list: ${JSON.stringify(verbBlockDoc.blocks)}`);
  assert.equal(verbBlockDoc.blocks[0].items.length, 2);
  assert.deepEqual(verbBlockDoc.blocks[0].items[1], [t('Next')]);

  const oneLineCodeGroup = '* ((( {{code}} ))) {{/code}} )))\n* Next\n';
  const oneLineCodeDoc = fromXWiki(oneLineCodeGroup).doc;
  assert.equal(validate(oneLineCodeDoc).ok, true);
  assert.equal(oneLineCodeDoc.blocks.length, 1, `one-line ((( {{code}} ))) {{/code}} ))) must not split list: ${JSON.stringify(oneLineCodeDoc.blocks)}`);
  assert.equal(oneLineCodeDoc.blocks[0].items.length, 2);
  assert.deepEqual(oneLineCodeDoc.blocks[0].items[0], {
    content: [],
    children: [{ type: 'code', value: ' ))) ' }],
  });
  assert.deepEqual(oneLineCodeDoc.blocks[0].items[1], [t('Next')]);
});

test('P2-v3-4: link labels with **plain**, inline code, and delimiters round-trip cleanly with zero stray tildes', () => {
  const cases = [
    ['literal **plain**', [p(t('**plain**', link('https://example.com')))], [p({ type: 'link', href: 'https://example.com', children: [t('**plain**')] })]],
    ['inline code left || right', [p(t('left || right', ['code', ...link('https://example.com')]))], [p({ type: 'link', href: 'https://example.com', children: [{ type: 'code', value: 'left || right' }] })]],
    ['delimiters >> || [[ ]] ~', [p(t('a >> b || c [[ d ]] e ~ f', link('https://example.com/~alice')))], [p({ type: 'link', href: 'https://example.com/~alice', children: [t('a >> b || c [[ d ]] e ~ f')] })]],
    ['inline code with ~', [p(t('a~b', ['code', ...link('https://example.com')]))], [p({ type: 'link', href: 'https://example.com', children: [{ type: 'code', value: 'a~b' }] })]],
    ['code node with ~ in link', [p({ type: 'link', href: 'https://example.com', children: [{ type: 'code', value: 'a~b' }] })], [p({ type: 'link', href: 'https://example.com', children: [{ type: 'code', value: 'a~b' }] })]],
    ['inline code with **', [p(t('a**b', ['code', ...link('https://example.com')]))], [p({ type: 'link', href: 'https://example.com', children: [{ type: 'code', value: 'a**b' }] })]],
    ['inline code ending with # and ||', [p(t('|| foo#', ['code', ...link('https://example.com')]))], [p({ type: 'link', href: 'https://example.com', children: [{ type: 'code', value: '|| foo#' }] })]],
    ['formatted + plain in link', [p({ type: 'link', href: 'https://example.com', children: [{ type: 'strong', children: [t('bold')] }, t(' and **plain**')] })], [p({ type: 'link', href: 'https://example.com', children: [{ type: 'strong', children: [t('bold')] }, t(' and **plain**')] })]],
    ['image with ~ in URL and quotes/]] in alt', [{ type: 'image', src: 'https://example.com/~dan/pic.png', alt: 'say "hi" ]] now' }], [{ type: 'image', src: 'https://example.com/~dan/pic.png', alt: 'say "hi" ]] now' }]],
  ];
  for (const [label, input, expected] of cases) {
    const xwiki = toXWiki(input);
    const { doc } = fromXWiki(xwiki);
    assert.equal(validate(doc).ok, true, label);
    assert.deepEqual(doc.blocks, expected, `${label} failed round-trip via ${JSON.stringify(xwiki)}`);
  }
  // Ensure inline code with ~ inside a link does not place ~ inside {{{...}}} verbatim (where XWiki 2.1 does not unescape ~).
  const codeTildeXWiki = toXWiki([p(t('a~b', ['code', ...link('https://example.com')]))]);
  assert.ok(!codeTildeXWiki.includes('{{{'), `code with ~ in link must use ##...## not {{{...}}}: ${codeTildeXWiki}`);
});

test('P2-v3-5: nonbreaking spaces in headings normalize identically between heading render and XWiki anchor target', () => {
  const doc = [
    { type: 'heading', level: 2, content: [t('Café\u00A0Notes')] },
    { type: 'heading', level: 2, content: [t('Café Notes')] },
    { type: 'heading', level: 2, content: [t('Narrow\u202FSpace')] },
    { type: 'heading', level: 2, content: [t('Code\u00A0Head', ['code'])] },
    p(
      t('first', link('#café-notes')),
      t(' '),
      t('second', link('#café-notes-2')),
      t(' '),
      t('narrow', link('#narrow-space')),
      t(' '),
      t('code', link('#code-head')),
    ),
  ];
  const out = toXWiki(doc);
  assert.ok(out.includes('== Café Notes =='), out);
  assert.ok(out.includes('[[first>>||anchor="HCafE9Notes"]]'), `NBSP heading must link to HCafE9Notes, not HCafE9A0Notes: ${out}`);
  assert.ok(!out.includes('HCafE9A0Notes'), out);
  assert.ok(out.includes('[[second>>||anchor="HCafE9Notes-1"]]'), `duplicate heading after NBSP heading must deduplicate to HCafE9Notes-1: ${out}`);
  assert.ok(out.includes('[[narrow>>||anchor="HNarrowSpace"]]'), out);
  assert.ok(out.includes('[[code>>||anchor="HCodeHead"]]'), out);
});

test('P2-v4-1: link scanning stays strictly O(N) with quoted [[/]] inside parameters', () => {
  const cases = [
    ['16,000 unfinished [[a + ||alt="[[]]"', `${'[[a '.repeat(16_000)}||alt="[[]]"`],
    ['8,000 unfinished [[a || + alt="[[]]"', `${'[[a || '.repeat(8_000)}alt="[[]]"`],
    ['8,000 unfinished [[a >> + ||alt="[[]]"', `${'[[a >> '.repeat(8_000)}||alt="[[]]"`],
  ];
  for (const [label, input] of cases) {
    const { doc } = underBudget(500, () => fromXWiki(input));
    assert.equal(validate(doc).ok, true, label);
  }
  const { doc: validImg } = fromXWiki('[[image:pic.png||alt="[[]]"]]\n');
  assert.deepEqual(validImg.blocks, [{ type: 'image', src: 'pic.png', alt: '[[]]' }]);
  const { doc: quotedInner } = fromXWiki('[[a ||alt="[[b]]"\n');
  assert.equal(validate(quotedInner).ok, true);
  assert.ok(JSON.stringify(quotedInner).includes('"href":"./b.json"'), JSON.stringify(quotedInner));
});

test('P2-v4-2: odd-~-escaped closers do not truncate raw macros while even-~ closers close cleanly', () => {
  const escapedCode = '{{code language="xwiki"}}\nfirst\n~{{/code}}\nsecond\n~~~{{/code}}\nthird\n{{/code}}\n';
  const { doc: codeDoc } = fromXWiki(escapedCode);
  assert.equal(validate(codeDoc).ok, true);
  assert.deepEqual(codeDoc.blocks, [
    { type: 'code', lang: 'xwiki', value: 'first\n~{{/code}}\nsecond\n~~~{{/code}}\nthird' },
  ]);

  const evenCode = '{{code}}\nkeep~~{{/code}}\n\nAfter\n';
  const { doc: evenDoc } = fromXWiki(evenCode);
  assert.equal(validate(evenDoc).ok, true);
  assert.deepEqual(evenDoc.blocks, [
    { type: 'code', value: 'keep~~' },
    p(t('After')),
  ]);

  const escapedVerbatim = '{{verbatim}}\nline1\n~{{/verbatim}}\nline2\n{{/verbatim}}\n';
  const { doc: verbDoc } = fromXWiki(escapedVerbatim);
  assert.equal(validate(verbDoc).ok, true);
  assert.deepEqual(verbDoc.blocks, [p(t('line1\n~{{/verbatim}}\nline2'))]);

  const escapedGroovy = '{{groovy}}\nprintln "~{{/groovy}}"\nprintln "still"\n{{/groovy}}\n';
  const { doc: groovyDoc } = fromXWiki(escapedGroovy);
  assert.equal(validate(groovyDoc).ok, true);
  assert.deepEqual(groovyDoc.blocks, [p(t('println "~{{/groovy}}"\nprintln "still"'))]);
});

test('P2-v4-3: nested and ~-escaped verbatim spans stay intact inside grouped lists and run in O(N)', () => {
  const nestedVerb = '* (((\n{{{outer {{{inner}}} ))) kept}}}\n)))\n* Next\n';
  const { doc: nestedDoc } = fromXWiki(nestedVerb);
  assert.equal(validate(nestedDoc).ok, true);
  assert.equal(nestedDoc.blocks.length, 1, `nested verbatim must not split list: ${JSON.stringify(nestedDoc.blocks)}`);
  assert.equal(nestedDoc.blocks[0].type, 'list');
  assert.equal(nestedDoc.blocks[0].items.length, 2);
  assert.deepEqual(nestedDoc.blocks[0].items[0], [{ type: 'code', value: 'outer {{{inner}}} ))) kept' }]);
  assert.deepEqual(nestedDoc.blocks[0].items[1], [t('Next')]);

  // In XWiki 2.1, verbatim {{{...}}} is literal so ~ does not escape }}} inside verbatim.
  const trailingTildeVerb = '* (((\n{{{ends~}}}\n)))\n* Next\n';
  const { doc: tildeDoc } = fromXWiki(trailingTildeVerb);
  assert.equal(validate(tildeDoc).ok, true);
  assert.equal(tildeDoc.blocks.length, 1, `{{{ends~}}} inside grouped list must close cleanly: ${JSON.stringify(tildeDoc.blocks)}`);
  assert.equal(tildeDoc.blocks[0].items.length, 2);
  assert.deepEqual(tildeDoc.blocks[0].items[0], [{ type: 'code', value: 'ends~' }]);
  assert.deepEqual(tildeDoc.blocks[0].items[1], [t('Next')]);

  // Outside verbatim, ~{{{ still escapes opening {{{ so it does not swallow ))).
  const escapedOpen = '* (((\n~{{{not verbatim\n)))\n* Next\n';
  const { doc: openDoc } = fromXWiki(escapedOpen);
  assert.equal(validate(openDoc).ok, true);
  assert.equal(openDoc.blocks.length, 1, `~{{{ outside verbatim must not keep group open: ${JSON.stringify(openDoc.blocks)}`);
  assert.deepEqual(openDoc.blocks[0].items[0], [t('{{{not verbatim')]);
  assert.deepEqual(openDoc.blocks[0].items[1], [t('Next')]);

  const evenEscClose = '* (((\n{{{keep~~}}}\n)))\n* Next\n';
  const { doc: evenDoc } = fromXWiki(evenEscClose);
  assert.equal(validate(evenDoc).ok, true);
  assert.equal(evenDoc.blocks.length, 1);
  assert.deepEqual(evenDoc.blocks[0].items[0], [{ type: 'code', value: 'keep~~' }]);
  assert.deepEqual(evenDoc.blocks[0].items[1], [t('Next')]);

  for (const [label, input] of [
    ['8,000 unfinished {{{', '{{{a '.repeat(8_000)],
    ['8,000 unfinished {{{ inside grouped list', `* (((\n${'{{{a '.repeat(8_000)}\n)))\n* Next\n`],
  ]) {
    const { doc } = underBudget(500, () => fromXWiki(input));
    assert.equal(validate(doc).ok, true, label);
  }
});

test('P2-v4-4: monospace ##...## spans protect grouped lists and macros and run in O(N) when unmatched', () => {
  const monoGroup = '* (((\n##https://example.com/a)))##\n)))\n* Next\n';
  const { doc: groupDoc } = fromXWiki(monoGroup);
  assert.equal(validate(groupDoc).ok, true);
  assert.equal(groupDoc.blocks.length, 1, `##...## containing ))) must not split list: ${JSON.stringify(groupDoc.blocks)}`);
  assert.equal(groupDoc.blocks[0].type, 'list');
  assert.equal(groupDoc.blocks[0].items.length, 2);
  assert.deepEqual(groupDoc.blocks[0].items[0], [{ type: 'code', value: 'https://example.com/a)))' }]);
  assert.deepEqual(groupDoc.blocks[0].items[1], [t('Next')]);

  const monoEscaped = '* (((\n##a ~## )))##\n)))\n* Next\n';
  const { doc: escDoc } = fromXWiki(monoEscaped);
  assert.equal(validate(escDoc).ok, true);
  assert.equal(escDoc.blocks.length, 1);
  assert.deepEqual(escDoc.blocks[0].items[0], [{ type: 'code', value: 'a ## )))' }]);
  assert.deepEqual(escDoc.blocks[0].items[1], [t('Next')]);

  const monoInCallout = '{{warning}}\n##{{/warning}}##\n{{/warning}}\n';
  const { doc: calloutDoc } = fromXWiki(monoInCallout);
  assert.equal(validate(calloutDoc).ok, true);
  assert.deepEqual(calloutDoc.blocks, [{ type: 'callout', tone: 'warning', content: [{ type: 'code', value: '{{/warning}}' }] }]);

  for (const [label, input] of [
    ['8,000 unmatched ## with ~##', `##a ${'~## '.repeat(8_000)}`],
    ['8,000 unmatched ## inside grouped list', `* (((\n##a ${'~## '.repeat(8_000)}\n)))\n* Next\n`],
    ['8,000 lines starting with ##', '##a\n'.repeat(8_000)],
  ]) {
    const { doc } = underBudget(500, () => fromXWiki(input));
    assert.equal(validate(doc).ok, true, label);
  }
});

test('P2-v4-5: closer() skips verbatim, links, monospace, and ~-escapes so bold verbatim labels round-trip in O(N)', () => {
  const { doc: boldVerb } = fromXWiki('**{{{**plain**}}}**\n');
  assert.equal(validate(boldVerb).ok, true);
  assert.deepEqual(boldVerb.blocks, [p({ type: 'strong', children: [{ type: 'code', value: '**plain**' }] })]);

  const boldLinkInput = [p(t('**plain**', ['bold', 'code', ...link('https://example.com')]))];
  const boldLinkXWiki = toXWiki(boldLinkInput);
  const { doc: boldLinkBack } = fromXWiki(boldLinkXWiki);
  assert.equal(validate(boldLinkBack).ok, true);
  assert.deepEqual(boldLinkBack.blocks, [
    p({ type: 'link', href: 'https://example.com', children: [{ type: 'strong', children: [{ type: 'code', value: '**plain**' }] }] }),
  ]);

  const { doc: nestedBoldVerb } = fromXWiki('**{{{outer {{{**inner**}}} kept}}}**\n');
  assert.deepEqual(nestedBoldVerb.blocks, [p({ type: 'strong', children: [{ type: 'code', value: 'outer {{{**inner**}}} kept' }] })]);

  const { doc: boldMono } = fromXWiki('**##**code**##**\n');
  assert.deepEqual(boldMono.blocks, [p({ type: 'strong', children: [{ type: 'code', value: '**code**' }] })]);

  const { doc: boldLink } = fromXWiki('**[[**lbl**>>https://example.com]]**\n');
  assert.deepEqual(boldLink.blocks, [
    p({ type: 'strong', children: [{ type: 'link', href: 'https://example.com', children: [{ type: 'strong', children: [t('lbl')] }] }] }),
  ]);

  const { doc: boldEsc } = fromXWiki('**a ~** b**\n');
  assert.deepEqual(boldEsc.blocks, [p({ type: 'strong', children: [t('a ** b')] })]);

  for (const [label, input] of [
    ['8,000 unfinished ** with ~**', `**a ${'~** '.repeat(8_000)}`],
    ['8,000 repeated **a ', '**a '.repeat(8_000)],
    ['4,000 repeated ****', '****'.repeat(4_000)],
  ]) {
    const { doc } = underBudget(500, () => fromXWiki(input));
    assert.equal(validate(doc).ok, true, label);
  }
});

test('P2-v4-6: quoted braces in macro openers parse cleanly and unfinished quoted openers stay O(N)', () => {
  const { doc: oneBrace } = fromXWiki('{{warning title="a } b"}}Body{{/warning}}\n');
  assert.equal(validate(oneBrace).ok, true);
  assert.deepEqual(oneBrace.blocks, [{ type: 'callout', tone: 'warning', title: 'a } b', content: [t('Body')] }]);

  const { doc: twoBraces } = fromXWiki('{{warning title="a }} b"}}Body{{/warning}}\n');
  assert.equal(validate(twoBraces).ok, true);
  assert.deepEqual(twoBraces.blocks, [{ type: 'callout', tone: 'warning', title: 'a }} b', content: [t('Body')] }]);

  const { doc: singleQuoted } = fromXWiki("{{warning title='a } b'}}Body{{/warning}}\n");
  assert.equal(validate(singleQuoted).ok, true);
  assert.deepEqual(singleQuoted.blocks, [{ type: 'callout', tone: 'warning', title: 'a } b', content: [t('Body')] }]);

  const { doc: escQuotes } = fromXWiki('{{warning title="say \\"}} hi"}}One{{/warning}}\n\n{{info title="say ~"}} hi"}}Two{{/info}}\n');
  assert.equal(validate(escQuotes).ok, true);
  assert.deepEqual(escQuotes.blocks, [
    { type: 'callout', tone: 'warning', title: 'say "}} hi', content: [t('One')] },
    { type: 'callout', tone: 'info', title: 'say "}} hi', content: [t('Two')] },
  ]);

  for (const [label, input] of [
    ['8,000 unfinished {{warning title="', '{{warning title="'.repeat(8_000)],
    ['8,000 unfinished {{warning title="a" + y="}}"', `${'{{warning title="a" '.repeat(8_000)}y="}}"`],
    ['8,000 unfinished {{warning title=" inside {{warning}}', `{{warning}}\n${'{{warning title="a" '.repeat(8_000)}y="}}"`],
  ]) {
    const { doc } = underBudget(500, () => fromXWiki(input));
    assert.equal(validate(doc).ok, true, label);
  }
});

test('P2-v4-7: parameter values support both backslash-escapes and ~-escapes cleanly', () => {
  const { doc: bsQuote } = fromXWiki('[[image:pic.png||alt="say \\"hi\\""]]\n');
  assert.equal(validate(bsQuote).ok, true);
  assert.deepEqual(bsQuote.blocks, [{ type: 'image', src: 'pic.png', alt: 'say "hi"' }]);

  const { doc: bsSlash } = fromXWiki('[[image:pic.png||alt="a \\\\ b"]]\n');
  assert.deepEqual(bsSlash.blocks, [{ type: 'image', src: 'pic.png', alt: 'a \\ b' }]);

  const { doc: bsBrackets } = fromXWiki('[[image:pic.png||alt="say \\"hi\\" ]] now"]]\n');
  assert.deepEqual(bsBrackets.blocks, [{ type: 'image', src: 'pic.png', alt: 'say "hi" ]] now' }]);

  const { doc: tildeEsc } = fromXWiki('[[image:pic.png||alt="say ~"hi~" ~{~} ~~"]]\n');
  assert.deepEqual(tildeEsc.blocks, [{ type: 'image', src: 'pic.png', alt: 'say "hi" {} ~' }]);

  const { doc: winPath } = fromXWiki('[[image:pic.png||alt="C:\\path\\file.png"]]\n');
  assert.deepEqual(winPath.blocks, [{ type: 'image', src: 'pic.png', alt: 'C:pathfile.png' }]);
});

test('P2-v5-1: inline code ending in ~ round-trips via {{{...}}} while ~{{{ outside verbatim still escapes opening', () => {
  for (const val of ['ends~', 'ends~~', '~', 'a~b', 'ends~#']) {
    const xwiki = toXWiki([p(t(val, ['code']))]);
    assert.equal(xwiki, `{{{${val}}}}\n`, `writer emits verbatim for ${val}`);
    const { doc } = fromXWiki(xwiki);
    assert.equal(validate(doc).ok, true, val);
    assert.deepEqual(doc.blocks, [p({ type: 'code', value: val })], `round-trip failed for ${val} via ${xwiki}`);
  }

  // Bold inline code ending in ~ round-trips cleanly.
  const boldTildeXWiki = toXWiki([p(t('ends~', ['bold', 'code']))]);
  assert.deepEqual(fromXWiki(boldTildeXWiki).doc.blocks, [
    p({ type: 'strong', children: [{ type: 'code', value: 'ends~' }] }),
  ]);

  // Verbatim ending in ~ inside a grouped list item closes cleanly and does not swallow ))).
  const groupedTilde = '* (((\n{{{ends~}}}\n)))\n* Next\n';
  const { doc: groupedDoc } = fromXWiki(groupedTilde);
  assert.equal(validate(groupedDoc).ok, true);
  assert.equal(groupedDoc.blocks.length, 1);
  assert.deepEqual(groupedDoc.blocks[0].items, [[{ type: 'code', value: 'ends~' }], [t('Next')]]);

  // Outside verbatim, ~{{{ still escapes opening {{{ so it stays literal text and does not swallow ))).
  const escOpen = '* (((\n~{{{not verbatim\n)))\n* Next\n';
  const { doc: escOpenDoc } = fromXWiki(escOpen);
  assert.equal(validate(escOpenDoc).ok, true);
  assert.equal(escOpenDoc.blocks.length, 1);
  assert.deepEqual(escOpenDoc.blocks[0].items, [[t('{{{not verbatim')], [t('Next')]]);
});

test('P2-v5-2: image alt text with literal backslashes and quotes round-trips cleanly without regressing origin/main escapes', () => {
  for (const alt of ['ends\\', '\\\\server\\share', 'C:\\path\\file.png', 'say "hi"', 'say \\"hi\\"', 'ends~\\\\', 'a \\\\ b']) {
    const xwiki = toXWiki([{ type: 'image', src: 'pic.png', alt }]);
    const { doc } = fromXWiki(xwiki);
    assert.equal(validate(doc).ok, true, alt);
    assert.deepEqual(doc.blocks, [{ type: 'image', src: 'pic.png', alt }], `round-trip failed for alt=${JSON.stringify(alt)} via ${xwiki}`);
  }

  // Escaped quotes and raw backslash escapes parsed directly match origin/main.
  assert.deepEqual(fromXWiki('[[image:pic.png||alt="say \\"hi\\""]]\n').doc.blocks, [{ type: 'image', src: 'pic.png', alt: 'say "hi"' }]);
  assert.deepEqual(fromXWiki('[[image:pic.png||alt="C:\\path\\file.png"]]\n').doc.blocks, [{ type: 'image', src: 'pic.png', alt: 'C:pathfile.png' }]);
  assert.deepEqual(fromXWiki('[[image:pic.png||alt="say ~"hi~""]]\n').doc.blocks, [{ type: 'image', src: 'pic.png', alt: 'say "hi"' }]);
});

test('P2-v5-3: unfinished quotes in macros and links do not erase text and stay strictly O(N)', () => {
  const macroDq = fromXWiki('Before {{warning title="keep me }} after\n').doc;
  assert.equal(validate(macroDq).ok, true);
  assert.deepEqual(macroDq.blocks, [p(t('Before {{warning title="keep me }} after'))]);

  const macroSq = fromXWiki("Before {{warning title='keep me }} after\n").doc;
  assert.equal(validate(macroSq).ok, true);
  assert.deepEqual(macroSq.blocks, [p(t("Before {{warning title='keep me }} after"))]);

  const linkDq = fromXWiki('Before [[a||title="keep me ]] after\n').doc;
  assert.equal(validate(linkDq).ok, true);
  assert.deepEqual(linkDq.blocks, [p(t('Before [[a||title="keep me ]] after'))]);

  const linkSq = fromXWiki("Before [[image:pic.png||alt='keep me ]] after\n").doc;
  assert.equal(validate(linkSq).ok, true);
  assert.deepEqual(linkSq.blocks, [p(t("Before [[image:pic.png||alt='keep me ]] after"))]);

  // Inside a callout, an unfinished macro quote must not swallow or corrupt the callout.
  const inCallout = '{{info}}\nBefore {{warning title="keep me }} after\n{{/info}}\n';
  const inCalloutDoc = fromXWiki(inCallout).doc;
  assert.equal(validate(inCalloutDoc).ok, true);
  assert.deepEqual(inCalloutDoc.blocks, [
    { type: 'callout', tone: 'info', content: [t('Before {{warning title="keep me }} after')] },
  ]);

  for (const [label, input] of [
    ['8,001 unfinished {{warning title="keep }}', `${'{{warning title="'.repeat(8_001)}keep }}`],
    ['8,000 unfinished {{warning title="a" + title="keep }}', `${'{{warning title="a" '.repeat(8_000)}title="keep }}`],
    ['8,000 unfinished [[a||alt="keep ]]', `${'[[a '.repeat(8_000)}||alt="keep ]]`],
  ]) {
    const { doc } = underBudget(500, () => fromXWiki(input));
    assert.equal(validate(doc).ok, true, label);
  }
});

test('P2-v5-4: multi-line ##...## spans stay inside grouped lists and callouts, reset on block boundaries, and run in O(N)', () => {
  const twoLineGroup = '* (((\n##first\nliteral ))) text##\n)))\n* Next\n';
  const { doc: groupDoc } = fromXWiki(twoLineGroup);
  assert.equal(validate(groupDoc).ok, true);
  assert.equal(groupDoc.blocks.length, 1, `multi-line ##...## with ))) must not split list: ${JSON.stringify(groupDoc.blocks)}`);
  assert.equal(groupDoc.blocks[0].type, 'list');
  assert.deepEqual(groupDoc.blocks[0].items, [[{ type: 'code', value: 'first\nliteral ))) text' }], [t('Next')]]);

  // Multi-line ##...## with ~## escape inside and spanning 3 lines.
  const threeLineEsc = '* (((\n##first\n~## ))) middle\nend##\n)))\n* Next\n';
  const { doc: threeDoc } = fromXWiki(threeLineEsc);
  assert.equal(validate(threeDoc).ok, true);
  assert.equal(threeDoc.blocks.length, 1);
  assert.deepEqual(threeDoc.blocks[0].items, [[{ type: 'code', value: 'first\n## ))) middle\nend' }], [t('Next')]]);

  // Multi-line ##...## inside callout containing {{/warning}}.
  const multiCallout = '{{warning}}\n##first\nliteral {{/warning}} text##\n{{/warning}}\n';
  const { doc: calloutDoc } = fromXWiki(multiCallout);
  assert.equal(validate(calloutDoc).ok, true);
  assert.deepEqual(calloutDoc.blocks, [{ type: 'callout', tone: 'warning', content: [{ type: 'code', value: 'first\nliteral {{/warning}} text' }] }]);

  // Unclosed ## resets on blank line so it does not eat subsequent paragraphs or closing ))).
  const unclosedBlank = '* (((\n##unclosed\n\nSecond ##later## paragraph\n)))\n* Next\n';
  const { doc: unclosedBlankDoc } = fromXWiki(unclosedBlank);
  assert.equal(validate(unclosedBlankDoc).ok, true);
  assert.equal(unclosedBlankDoc.blocks.length, 1);
  assert.deepEqual(unclosedBlankDoc.blocks[0].items, [
    {
      content: [t('##unclosed')],
      children: [p(t('Second '), { type: 'code', value: 'later' }, t(' paragraph'))],
    },
    [t('Next')],
  ]);

  // Unclosed ## does not jump across standalone ))) or {{/warning}} into a following paragraph without a blank line.
  const unclosedGroupClose = '* (((\n##unclosed\n)))\nNext ##code##\n';
  const { doc: unclosedGroupDoc } = fromXWiki(unclosedGroupClose);
  assert.equal(validate(unclosedGroupDoc).ok, true);
  assert.equal(unclosedGroupDoc.blocks.length, 2);
  assert.equal(unclosedGroupDoc.blocks[0].type, 'list');
  assert.deepEqual(unclosedGroupDoc.blocks[0].items, [[t('##unclosed')]]);
  assert.deepEqual(unclosedGroupDoc.blocks[1], p(t('Next '), { type: 'code', value: 'code' }));

  const unclosedMacroClose = '{{warning}}\n##unclosed\n{{/warning}}\nNext ##code##\n';
  const { doc: unclosedMacroDoc } = fromXWiki(unclosedMacroClose);
  assert.equal(validate(unclosedMacroDoc).ok, true);
  assert.equal(unclosedMacroDoc.blocks.length, 2);
  assert.deepEqual(unclosedMacroDoc.blocks[0], { type: 'callout', tone: 'warning', content: [t('##unclosed')] });
  assert.deepEqual(unclosedMacroDoc.blocks[1], p(t('Next '), { type: 'code', value: 'code' }));

  // Verbatim {{{##}}} and escaped ~## do not open a multi-line monospace span.
  const verbNotMono = '* (((\n{{{##}}}\n)))\n* Next\n';
  const { doc: verbNotMonoDoc } = fromXWiki(verbNotMono);
  assert.equal(validate(verbNotMonoDoc).ok, true);
  assert.equal(verbNotMonoDoc.blocks.length, 1);
  assert.deepEqual(verbNotMonoDoc.blocks[0].items, [[{ type: 'code', value: '##' }], [t('Next')]]);

  const escNotMono = '* (((\n~##not mono\n)))\n* Next\n';
  const { doc: escNotMonoDoc } = fromXWiki(escNotMono);
  assert.equal(validate(escNotMonoDoc).ok, true);
  assert.equal(escNotMonoDoc.blocks.length, 1);
  assert.deepEqual(escNotMonoDoc.blocks[0].items, [[t('##not mono')], [t('Next')]]);

  // Linear-time O(N) on 16,000 lines with unclosed ##.
  for (const [label, input] of [
    ['16,000 unclosed ## lines in grouped list', `* (((\n${'##a\n\n'.repeat(16_000)})))\n* Next\n`],
    ['16,000 contiguous ## lines in grouped list', `* (((\n${'##a\n'.repeat(16_000)})))\n* Next\n`],
    ['4,000 #### + 16,000 plain lines in grouped list', `* (((\n${'####'.repeat(4_000)}\n${'plain\n'.repeat(16_000)})))\n* Next\n`],
  ]) {
    const { doc } = underBudget(500, () => fromXWiki(input));
    assert.equal(validate(doc).ok, true, label);
  }
});

test('P2-v6-1: unclosed ## stops at trailing-text closers, mid-line active macro closers, and quoted closers in O(N)', () => {
  const macroTail = '{{warning}}\n##unclosed\n{{/warning}} tail\nNext ##code##\n';
  const { doc: macroTailDoc } = fromXWiki(macroTail);
  assert.equal(validate(macroTailDoc).ok, true);
  assert.deepEqual(macroTailDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [t('##unclosed')] },
    p(t('tail')),
    p(t('Next '), { type: 'code', value: 'code' }),
  ]);

  const groupTail = '* (((\n##unclosed\n))) tail\nNext ##code##\n';
  const { doc: groupTailDoc } = fromXWiki(groupTail);
  assert.equal(validate(groupTailDoc).ok, true);
  assert.equal(groupTailDoc.blocks.length, 2);
  assert.equal(groupTailDoc.blocks[0].type, 'list');
  assert.deepEqual(groupTailDoc.blocks[0].items, [{ content: [t('##unclosed')], children: [p(t('tail'))] }]);
  assert.deepEqual(groupTailDoc.blocks[1], p(t('Next '), { type: 'code', value: 'code' }));

  const midLineMacro = '{{warning}}\n##unclosed{{/warning}}\nNext ##code##\n';
  const { doc: midLineDoc } = fromXWiki(midLineMacro);
  assert.equal(validate(midLineDoc).ok, true);
  assert.deepEqual(midLineDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [t('##unclosed')] },
    p(t('Next '), { type: 'code', value: 'code' }),
  ]);

  const midLineSameLineTail = '{{warning}}\n##unclosed{{/warning}} ##tail##\n';
  const { doc: sameLineTailDoc } = fromXWiki(midLineSameLineTail);
  assert.equal(validate(sameLineTailDoc).ok, true);
  assert.deepEqual(sameLineTailDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [t('##unclosed')] },
    p({ type: 'code', value: 'tail' }),
  ]);

  const multiLineMidClose = '{{warning}}\n##line1\nline2{{/warning}}\nNext ##code##\n';
  const { doc: multiLineMidDoc } = fromXWiki(multiLineMidClose);
  assert.equal(validate(multiLineMidDoc).ok, true);
  assert.deepEqual(multiLineMidDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [t('##line1\nline2')] },
    p(t('Next '), { type: 'code', value: 'code' }),
  ]);

  const quotedMacroTail = '{{warning}}\n> ##unclosed\n> {{/warning}} tail\nNext ##code##\n';
  const { doc: quotedDoc } = fromXWiki(quotedMacroTail);
  assert.equal(validate(quotedDoc).ok, true);
  assert.deepEqual(quotedDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [], slots: { body: [{ type: 'blockquote', content: [t('##unclosed')] }] } },
    p(t('tail')),
    p(t('Next '), { type: 'code', value: 'code' }),
  ]);

  const big = `{{warning}}\n##unclosed\n${'plain line\n'.repeat(16_000)}{{/warning}} tail\nNext ##code##\n`;
  const { doc: bigDoc } = underBudget(500, () => fromXWiki(big));
  assert.equal(validate(bigDoc).ok, true);
  assert.equal(bigDoc.blocks[0].type, 'callout');
  assert.deepEqual(bigDoc.blocks.at(-1), p(t('Next '), { type: 'code', value: 'code' }));
});

test('P2-v6-2: raw parameter decoding matches origin/main while writer round-trips remain 100% lossless', () => {
  // Raw parameter inputs matching origin/main.
  assert.deepEqual(fromXWiki('[[image:pic.png||alt="a~b"]]\n').doc.blocks, [{ type: 'image', src: 'pic.png', alt: 'a~b' }]);
  assert.deepEqual(fromXWiki('[[image:pic.png||alt="C:\\path\\file.png"]]\n').doc.blocks, [{ type: 'image', src: 'pic.png', alt: 'C:pathfile.png' }]);
  assert.deepEqual(fromXWiki('{{warning title="C:\\path\\file.png"}}Body{{/warning}}\n').doc.blocks, [
    { type: 'callout', tone: 'warning', title: 'C:pathfile.png', content: [t('Body')] },
  ]);
  assert.deepEqual(fromXWiki('[[image:pic.png||alt="say \\"hi\\""]]\n').doc.blocks, [{ type: 'image', src: 'pic.png', alt: 'say "hi"' }]);
  assert.deepEqual(fromXWiki("{{warning title='a~b C:\\path\\file.png say \\'hi\\''}}Body{{/warning}}\n").doc.blocks, [
    { type: 'callout', tone: 'warning', title: "a~b C:pathfile.png say 'hi'", content: [t('Body')] },
  ]);

  // Lossless writer -> importer round-trips for backslashes, tildes, quotes, and macro closers.
  for (const alt of ['ends\\', '\\\\server\\share', 'C:\\path\\file.png', 'a~b', 'a~"b', 'say "hi"', 'say \\"hi\\"', '{{/warning}}']) {
    const xwiki = toXWiki([{ type: 'image', src: 'pic.png', alt }]);
    const { doc } = fromXWiki(xwiki);
    assert.equal(validate(doc).ok, true, alt);
    assert.deepEqual(doc.blocks, [{ type: 'image', src: 'pic.png', alt }], `round-trip failed for alt=${JSON.stringify(alt)} via ${xwiki}`);
  }
});

test('P2-v6-3: heading anchor deduplication preserves mixed collision order and stays O(N) on 8,000 identical headings', () => {
  const mixed = [
    { type: 'heading', level: 2, content: [t('Overview')] },
    { type: 'heading', level: 2, content: [t('Overview-1')] },
    { type: 'heading', level: 2, content: [t('Overview')] },
    { type: 'heading', level: 2, content: [t('Overview')] },
    p(
      t('a', link('#overview')),
      t(' '),
      t('b', link('#overview-1')),
      t(' '),
      t('c', link('#overview-2')),
      t(' '),
      t('d', link('#overview-3')),
    ),
  ];
  const mixedOut = toXWiki(mixed);
  assert.ok(mixedOut.includes('[[a>>||anchor="HOverview"]]'), mixedOut);
  assert.ok(mixedOut.includes('[[b>>||anchor="HOverview-1"]]'), mixedOut);
  assert.ok(mixedOut.includes('[[c>>||anchor="HOverview-2"]]'), mixedOut);
  assert.ok(mixedOut.includes('[[d>>||anchor="HOverview-3"]]'), mixedOut);

  const manyHeadings = Array.from({ length: 8_000 }, () => ({ type: 'heading', level: 2, content: [t('Overview')] }));
  manyHeadings.push(p(t('first', link('#overview')), t(' '), t('last', link('#overview-8000'))));
  const out = underBudget(200, () => toXWiki(manyHeadings));
  assert.ok(out.includes('[[first>>||anchor="HOverview"]]'));
  assert.ok(out.includes('[[last>>||anchor="HOverview-7999"]]'));
});

test('P2-v7-1: macro closer pre-pass skips verbatim, ~-escapes, and raw macro bodies while preserving inline ##{{/macro}}##', () => {
  const verbCloser = '{{warning}}\n##unclosed {{/warning}} tail ##code##\n{{{literal {{/warning}} end}}}\n';
  const { doc: verbDoc } = fromXWiki(verbCloser);
  assert.equal(validate(verbDoc).ok, true);
  assert.deepEqual(verbDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [t('##unclosed')] },
    p(t('tail '), { type: 'code', value: 'code' }),
    p({ type: 'code', value: 'literal {{/warning}} end' }),
  ]);

  const codeCloser = '{{warning}}\n##unclosed {{/warning}} tail ##code##\n{{code}}\n{{/warning}}\n{{/code}}\n';
  const { doc: codeDoc } = fromXWiki(codeCloser);
  assert.equal(validate(codeDoc).ok, true);
  assert.deepEqual(codeDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [t('##unclosed')] },
    p(t('tail '), { type: 'code', value: 'code' }),
    { type: 'code', value: '{{/warning}}' },
  ]);

  const verbatimMacroCloser = '{{warning}}\n##unclosed {{/warning}} tail ##code##\n{{verbatim}}\n{{/warning}}\n{{/verbatim}}\n';
  const { doc: verbatimMacroDoc } = fromXWiki(verbatimMacroCloser);
  assert.equal(validate(verbatimMacroDoc).ok, true);
  assert.deepEqual(verbatimMacroDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [t('##unclosed')] },
    p(t('tail '), { type: 'code', value: 'code' }),
    p(t('{{/warning}}')),
  ]);

  const escCloser = '{{warning}}\n##unclosed {{/warning}} tail ##code##\n~{{/warning}}\n';
  const { doc: escDoc } = fromXWiki(escCloser);
  assert.equal(validate(escDoc).ok, true);
  assert.deepEqual(escDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [t('##unclosed')] },
    p(t('tail '), { type: 'code', value: 'code' }),
    p(t('{{/warning}}')),
  ]);

  // Valid ##{{/warning}}## inside a callout continues to work.
  const validMono = '{{warning}}\n##{{/warning}}##\n{{/warning}}\n';
  const { doc: validMonoDoc } = fromXWiki(validMono);
  assert.equal(validate(validMonoDoc).ok, true);
  assert.deepEqual(validMonoDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [{ type: 'code', value: '{{/warning}}' }] },
  ]);
});

test('P2-v7-2: unclosed ## stops at active mid-line grouped-list closer while preserving literal ))) inside closed ##...##', () => {
  const midLineGroup = '* (((\n##unclosed))) tail\nNext ##code##\n';
  const { doc: midDoc } = fromXWiki(midLineGroup);
  assert.equal(validate(midDoc).ok, true);
  assert.equal(midDoc.blocks.length, 2);
  assert.equal(midDoc.blocks[0].type, 'list');
  assert.deepEqual(midDoc.blocks[0].items, [{ content: [t('##unclosed')], children: [p(t('tail'))] }]);
  assert.deepEqual(midDoc.blocks[1], p(t('Next '), { type: 'code', value: 'code' }));

  const midLineVerbGroup = '* (((\n##unclosed))) tail\n{{{literal ))) end}}}\nNext ##code##\n';
  const { doc: verbDoc } = fromXWiki(midLineVerbGroup);
  assert.equal(validate(verbDoc).ok, true);
  assert.equal(verbDoc.blocks.length, 2);
  assert.equal(verbDoc.blocks[0].type, 'list');
  assert.deepEqual(verbDoc.blocks[0].items, [{ content: [t('##unclosed')], children: [p(t('tail'))] }]);
  assert.deepEqual(verbDoc.blocks[1], p({ type: 'code', value: 'literal ))) end' }, t('\nNext '), { type: 'code', value: 'code' }));

  const midLineFollowedByGroup = '* (((\n##unclosed))) tail\nNext ##code##\n\n* (((\nsecond\n)))\n';
  const { doc: followedDoc } = fromXWiki(midLineFollowedByGroup);
  assert.equal(validate(followedDoc).ok, true);
  assert.equal(followedDoc.blocks.length, 3);
  assert.equal(followedDoc.blocks[0].type, 'list');
  assert.deepEqual(followedDoc.blocks[0].items, [{ content: [t('##unclosed')], children: [p(t('tail'))] }]);
  assert.deepEqual(followedDoc.blocks[1], p(t('Next '), { type: 'code', value: 'code' }));
  assert.deepEqual(followedDoc.blocks[2].items, [[t('second')]]);

  // Closed multi-line ##...## containing literal ))) inside a grouped list still stays in one group.
  const closedMonoGroup = '* (((\n##first\nliteral ))) text##\n)))\n* Next\n';
  const { doc: closedDoc } = fromXWiki(closedMonoGroup);
  assert.equal(validate(closedDoc).ok, true);
  assert.equal(closedDoc.blocks.length, 1);
  assert.deepEqual(closedDoc.blocks[0].items, [[{ type: 'code', value: 'first\nliteral ))) text' }], [t('Next')]]);
});

test('P2-v7-3: later explicit IDs do not overwrite earlier heading anchors in collectAnchors', () => {
  const doc = [
    { type: 'heading', level: 2, content: [t('Overview')] },
    { type: 'heading', level: 2, content: [t('Overview')] },
    { type: 'heading', level: 2, id: 'overview-2', content: [t('Custom')] },
    { type: 'paragraph', id: 'overview', content: [t('Shadow paragraph')] },
    p(
      t('first', link('#overview')),
      t(' '),
      t('second', link('#overview-2')),
      t(' '),
      t('custom', link('#overview-2-2')),
    ),
  ];
  const out = toXWiki(doc);
  assert.ok(out.includes('[[first>>||anchor="HOverview"]]'), `first #overview must link to HOverview: ${out}`);
  assert.ok(out.includes('[[second>>||anchor="HOverview-1"]]'), `second #overview-2 must link to HOverview-1, not overview-2: ${out}`);
  assert.ok(out.includes('[[custom>>||anchor="overview-2"]]'), `deduplicated #overview-2-2 must link to explicit overview-2: ${out}`);
});

test('P2-v7-4: 3-arg anchor() recovers freed suffixes after delete/clear while toXWiki stays O(N) on 8,000 identical headings', () => {
  const seen = new Set();
  assert.equal(anchor(seen, '', 'Overview'), 'overview');
  assert.equal(anchor(seen, '', 'Overview'), 'overview-2');
  assert.equal(anchor(seen, '', 'Overview'), 'overview-3');

  // Deleting a suffix must allow 3-arg anchor() to reuse it instead of skipping via a stale WeakMap.
  seen.delete('overview-2');
  assert.equal(anchor(seen, '', 'Overview'), 'overview-2');

  // Clearing and repopulating must also recover overview-2.
  seen.clear();
  seen.add('overview');
  assert.equal(anchor(seen, '', 'Overview'), 'overview-2');

  const manyHeadings = Array.from({ length: 8_000 }, () => ({ type: 'heading', level: 2, content: [t('Overview')] }));
  manyHeadings.push(p(t('first', link('#overview')), t(' '), t('last', link('#overview-8000'))));
  const out = underBudget(200, () => toXWiki(manyHeadings));
  assert.ok(out.includes('[[first>>||anchor="HOverview"]]'));
  assert.ok(out.includes('[[last>>||anchor="HOverview-7999"]]'));
});

test('P2-v8-1: closed ##...## containing closer + opener keeps one code run inside its container while unclosed ## still stops before real closers', () => {
  const sameLineMacro = '{{warning}}\n##{{/warning}} {{warning}}##\n{{/warning}}';
  const { doc: macroDoc } = fromXWiki(sameLineMacro);
  assert.equal(validate(macroDoc).ok, true);
  assert.deepEqual(macroDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [{ type: 'code', value: '{{/warning}} {{warning}}' }] },
  ]);

  const sameLineGroup = '* (((\n##))) (((##\n)))';
  const { doc: groupDoc } = fromXWiki(sameLineGroup);
  assert.equal(validate(groupDoc).ok, true);
  assert.deepEqual(groupDoc.blocks, [
    { type: 'list', ordered: false, items: [[{ type: 'code', value: '))) (((' }]] },
  ]);

  const multiLineMacro = '{{warning}}\n##first {{/warning}}\ntext {{warning}}##\n{{/warning}}';
  const { doc: multiDoc } = fromXWiki(multiLineMacro);
  assert.equal(validate(multiDoc).ok, true);
  assert.deepEqual(multiDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [{ type: 'code', value: 'first {{/warning}}\ntext {{warning}}' }] },
  ]);

  // Unclosed ## still stops before a real closer followed by another container.
  const unclosedFollowedByMacro = '{{warning}}\n##unclosed {{/warning}}\n{{warning}}\nInner ##code##\n{{/warning}}\n';
  const { doc: unclosedDoc } = fromXWiki(unclosedFollowedByMacro);
  assert.equal(validate(unclosedDoc).ok, true);
  assert.deepEqual(unclosedDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [t('##unclosed')] },
    { type: 'callout', tone: 'warning', content: [t('Inner '), { type: 'code', value: 'code' }] },
  ]);
});

test('P2-v8-2: multiline ##...## closing on a line that starts with a literal macro or group closer stays inside its container', () => {
  const quotedMacro = '{{warning}}\n> ##first\n> {{/warning}}##\n{{/warning}}';
  const { doc: quotedDoc } = fromXWiki(quotedMacro);
  assert.equal(validate(quotedDoc).ok, true);
  assert.deepEqual(quotedDoc.blocks, [
    {
      type: 'callout',
      tone: 'warning',
      content: [],
      slots: { body: [{ type: 'blockquote', content: [{ type: 'code', value: 'first\n{{/warning}}' }] }] },
    },
  ]);

  const unquotedMacro = '{{warning}}\n##first\n{{/warning}}##\n{{/warning}}';
  const { doc: unquotedDoc } = fromXWiki(unquotedMacro);
  assert.equal(validate(unquotedDoc).ok, true);
  assert.deepEqual(unquotedDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [{ type: 'code', value: 'first\n{{/warning}}' }] },
  ]);

  const groupCloseLine = '* (((\n##first\n)))##\n)))';
  const { doc: groupDoc } = fromXWiki(groupCloseLine);
  assert.equal(validate(groupDoc).ok, true);
  assert.deepEqual(groupDoc.blocks, [
    { type: 'list', ordered: false, items: [[{ type: 'code', value: 'first\n)))' }]] },
  ]);
});

test('P2-v8-3: explicit block id matching title slug takes precedence over title anchor while unclaimed title slug still links to title', () => {
  const claimedDoc = {
    title: 'Overview',
    blocks: [
      { type: 'heading', level: 2, id: 'overview', content: [t('Details')] },
      p(t('go', link('#overview'))),
    ],
  };
  const claimedOut = toXWiki(claimedDoc);
  assert.ok(claimedOut.includes('[[go>>||anchor="overview"]]'), `expected explicit id anchor="overview": ${claimedOut}`);

  const unclaimedDoc = {
    title: 'Overview',
    blocks: [
      { type: 'heading', level: 2, content: [t('Details')] },
      p(t('go', link('#overview'))),
    ],
  };
  const unclaimedOut = toXWiki(unclaimedDoc);
  assert.ok(unclaimedOut.includes('[[go>>||anchor="HOverview"]]'), `expected title anchor="HOverview": ${unclaimedOut}`);
});

test('P2-v8-4: grouped lists and macros with 128,000 leading blank lines trim in O(N)', () => {
  const bigGroup = `* (((\n${'\n'.repeat(128_000)}item\n)))`;
  const { doc: groupDoc } = underBudget(200, () => fromXWiki(bigGroup));
  assert.equal(validate(groupDoc).ok, true);
  assert.deepEqual(groupDoc.blocks, [{ type: 'list', ordered: false, items: [[t('item')]] }]);

  const bigMacro = `{{warning}}\n${'\n'.repeat(128_000)}item\n{{/warning}}`;
  const { doc: macroDoc } = underBudget(200, () => fromXWiki(bigMacro));
  assert.equal(validate(macroDoc).ok, true);
  assert.deepEqual(macroDoc.blocks, [{ type: 'callout', tone: 'warning', content: [t('item')] }]);
});

test('P2-v9-1: unclosed ## stops at a following leading block macro so the next callout and its ##code## stay intact', () => {
  const input = '{{warning}}\n##unclosed {{/warning}}\n{{warning}}Inner ##code##\n{{/warning}}';
  const { doc } = fromXWiki(input);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks, [
    { type: 'callout', tone: 'warning', content: [t('##unclosed')] },
    { type: 'callout', tone: 'warning', content: [t('Inner '), { type: 'code', value: 'code' }] },
  ]);
});

test('P2-v9-2: literal openers inside later closed ##...## code spans do not cancel the real container closer', () => {
  const macroWithOpener = '{{warning}}\n##literal {{/warning}}##\n##literal {{warning}}##\n{{/warning}}';
  const { doc: macroDoc } = fromXWiki(macroWithOpener);
  assert.equal(validate(macroDoc).ok, true);
  assert.deepEqual(macroDoc.blocks, [
    {
      type: 'callout',
      tone: 'warning',
      content: [
        { type: 'code', value: 'literal {{/warning}}' },
        t('\n'),
        { type: 'code', value: 'literal {{warning}}' },
      ],
    },
  ]);

  const groupWithOpener = '* (((\n##literal )))##\n##literal (((##\n)))';
  const { doc: groupDoc } = fromXWiki(groupWithOpener);
  assert.equal(validate(groupDoc).ok, true);
  assert.deepEqual(groupDoc.blocks, [
    {
      type: 'list',
      ordered: false,
      items: [[
        { type: 'code', value: 'literal )))' },
        t('\n'),
        { type: 'code', value: 'literal (((' },
      ]],
    },
  ]);

  const macroWithMixedOpeners = '{{warning}}\n##literal {{/warning}}##\n##literal {{info}} {{/info}} {{warning}}##\n{{/warning}}';
  const { doc: mixedDoc } = fromXWiki(macroWithMixedOpeners);
  assert.equal(validate(mixedDoc).ok, true);
  assert.deepEqual(mixedDoc.blocks, [
    {
      type: 'callout',
      tone: 'warning',
      content: [
        { type: 'code', value: 'literal {{/warning}}' },
        t('\n'),
        { type: 'code', value: 'literal {{info}} {{/info}} {{warning}}' },
      ],
    },
  ]);
});

test('P2-v9-3: bare URL containing ))) escapes in toXWiki so grouped list items round-trip while normal bare URLs stay unescaped', () => {
  const doc = {
    blocks: [
      {
        type: 'list',
        ordered: false,
        items: [
          {
            content: [t('https://example.com/a)))b')],
            children: [p(t('Keep me in the item'))],
          },
          [t('Second item')],
        ],
      },
    ],
  };
  const xwiki = toXWiki(doc);
  const { doc: roundTripped } = fromXWiki(xwiki);
  assert.equal(validate(roundTripped).ok, true);
  assert.deepEqual(roundTripped.blocks, doc.blocks);

  const normalUrlDoc = { blocks: [p(t('Visit https://example.com/wiki?a=1&b=2 today'))] };
  const normalOut = toXWiki(normalUrlDoc);
  assert.ok(normalOut.includes('https://example.com/wiki?a=1&b=2'), `expected normal bare URL unescaped: ${normalOut}`);
});

test('P2-v10-1: multiline ##...## inside blockquote crosses quoted block-opener lines while unquoted unclosed ## still stops at block openers', () => {
  const quotedMacroOpener = '{{warning}}\n> ##A\n> {{warning}} literal##\n{{/warning}}';
  const { doc: quotedDoc, notices: quotedNotices } = fromXWiki(quotedMacroOpener);
  assert.equal(validate(quotedDoc).ok, true);
  assert.deepEqual(quotedNotices, []);
  assert.deepEqual(quotedDoc.blocks, [
    {
      type: 'callout',
      tone: 'warning',
      content: [],
      slots: { body: [{ type: 'blockquote', content: [{ type: 'code', value: 'A\n{{warning}} literal' }] }] },
    },
  ]);

  const quotedBlankLine = '{{warning}}\n> ##A\n>\n> {{/warning}} literal##\n{{/warning}}';
  const { doc: blankQuoteDoc, notices: blankQuoteNotices } = fromXWiki(quotedBlankLine);
  assert.equal(validate(blankQuoteDoc).ok, true);
  assert.deepEqual(blankQuoteNotices, []);
  assert.deepEqual(blankQuoteDoc.blocks, [
    {
      type: 'callout',
      tone: 'warning',
      content: [],
      slots: { body: [{ type: 'blockquote', content: [{ type: 'code', value: 'A\n\n{{/warning}} literal' }] }] },
    },
  ]);

  const unclosedTwoCallouts = '{{warning}}\n##unclosed {{/warning}}\n{{warning}}Inner ##code##\n{{/warning}}';
  const { doc: twoDoc } = fromXWiki(unclosedTwoCallouts);
  assert.equal(validate(twoDoc).ok, true);
  assert.deepEqual(twoDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [t('##unclosed')] },
    { type: 'callout', tone: 'warning', content: [t('Inner '), { type: 'code', value: 'code' }] },
  ]);
});

test('P2-v10-2: single-pass inMonoEnd keeps closed ##...## spans with closer+opener pairs intact without breaking unclosed ## containers', () => {
  const multiSpanMacro = '{{warning}}\n##A {{/warning}} {{warning}}##\n##B {{warning}} {{/warning}} {{warning}}##\n{{/warning}}';
  const { doc: macroDoc, notices: macroNotices } = fromXWiki(multiSpanMacro);
  assert.equal(validate(macroDoc).ok, true);
  assert.deepEqual(macroNotices, []);
  assert.deepEqual(macroDoc.blocks, [
    {
      type: 'callout',
      tone: 'warning',
      content: [
        { type: 'code', value: 'A {{/warning}} {{warning}}' },
        t('\n'),
        { type: 'code', value: 'B {{warning}} {{/warning}} {{warning}}' },
      ],
    },
  ]);

  const multiSpanGroup = '* (((\n##A ))) (((##\n##B ((( ))) (((##\n)))\n* next';
  const { doc: groupDoc } = fromXWiki(multiSpanGroup);
  assert.equal(validate(groupDoc).ok, true);
  assert.deepEqual(groupDoc.blocks, [
    {
      type: 'list',
      ordered: false,
      items: [
        [
          { type: 'code', value: 'A ))) (((' },
          t('\n'),
          { type: 'code', value: 'B ((( ))) (((' },
        ],
        [t('next')],
      ],
    },
  ]);

  const unclosedInlineTail = '{{warning}}\n##unclosed {{/warning}} tail ##code##';
  const { doc: tailDoc } = fromXWiki(unclosedInlineTail);
  assert.equal(validate(tailDoc).ok, true);
  assert.deepEqual(tailDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [t('##unclosed')] },
    p(t('tail '), { type: 'code', value: 'code' }),
  ]);

  const twoCalloutsAfterSplit = '{{warning}}\n##a {{/warning}} b##\n{{warning}}\nsecond\n{{/warning}}';
  const { doc: splitDoc } = fromXWiki(twoCalloutsAfterSplit);
  assert.equal(validate(splitDoc).ok, true);
  assert.deepEqual(splitDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [t('##a')] },
    p(t('b##')),
    { type: 'callout', tone: 'warning', content: [t('second')] },
  ]);

  const unclosedFollowedByMacro = '{{warning}}\n##unclosed {{/warning}}\n{{warning}}Inner ##code##\n{{/warning}}';
  const { doc: followDoc } = fromXWiki(unclosedFollowedByMacro);
  assert.equal(validate(followDoc).ok, true);
  assert.deepEqual(followDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [t('##unclosed')] },
    { type: 'callout', tone: 'warning', content: [t('Inner '), { type: 'code', value: 'code' }] },
  ]);
});

test('P2-v10-3: verbatim lookahead in scanStructure scales linearly via single O(N) verbMap', () => {
  for (const n of [2000, 4000, 8000]) {
    const input = `{{warning}}\n${'##A {{{##\n'.repeat(n)}${'}}}'.repeat(n)}\n{{/warning}}`;
    const { doc, notices } = underBudget(80, () => fromXWiki(input));
    assert.equal(validate(doc).ok, true, `n=${n}`);
    assert.deepEqual(notices, [], `n=${n}`);
    assert.equal(doc.blocks.length, 1, `n=${n}`);
    assert.equal(doc.blocks[0].type, 'callout', `n=${n}`);
  }

  // Literal {{{ inside a closed ##...## span whose matching }}} lies past {{/warning}} must not skip the closer.
  const verbPastCloser = '{{warning}}\n##A {{{##\n{{/warning}}\n}}}';
  const { doc: pastDoc, notices: pastNotices } = fromXWiki(verbPastCloser);
  assert.equal(validate(pastDoc).ok, true);
  assert.deepEqual(pastNotices, []);
  assert.deepEqual(pastDoc.blocks, [
    { type: 'callout', tone: 'warning', content: [{ type: 'code', value: 'A {{{' }] },
    p(t('}}}')),
  ]);
});

test('P2-v10-4: URL_RUN matches importer WEB across ~ and \\ while escaping hazard URLs cleanly', () => {
  const headingHazard = {
    blocks: [{ type: 'heading', level: 2, content: [t('https://example.com/~name/a)))b.')] }],
  };
  const headingXWiki = toXWiki(headingHazard);
  const { doc: headingRoundTrip } = fromXWiki(headingXWiki);
  assert.equal(validate(headingRoundTrip).ok, true);
  assert.deepEqual(headingRoundTrip.blocks, headingHazard.blocks, `heading hazard failed via ${JSON.stringify(headingXWiki)}`);

  const headingQuery = {
    blocks: [{ type: 'heading', level: 2, content: [t('https://example.com/~name?a=1')] }],
  };
  const queryXWiki = toXWiki(headingQuery);
  const { doc: queryRoundTrip } = fromXWiki(queryXWiki);
  assert.equal(validate(queryRoundTrip).ok, true);
  assert.deepEqual(queryRoundTrip.blocks, headingQuery.blocks, `heading query failed via ${JSON.stringify(queryXWiki)}`);

  const backslashUrls = {
    blocks: [p(t('See https://example.com/a\\b and https://example.com/a\\\\b here'))],
  };
  const bsXWiki = toXWiki(backslashUrls);
  const { doc: bsRoundTrip } = fromXWiki(bsXWiki);
  assert.equal(validate(bsRoundTrip).ok, true);
  assert.deepEqual(bsRoundTrip.blocks, backslashUrls.blocks, `backslash URL failed via ${JSON.stringify(bsXWiki)}`);

  const normalTilde = { blocks: [p(t('Visit https://example.com/~name today'))] };
  const normalTildeOut = toXWiki(normalTilde);
  assert.equal(normalTildeOut, 'Visit https://example.com/~name today\n');
});

test('P2-v11-1: verbMap stays synchronized across raw macros, macro tags, and link spans in O(N)', () => {
  const codeRepro = '{{warning}}\n{{code}}\n{{{\n{{/code}}\n~{{{{x {{/warning}} y}}}\n{{/warning}}';
  const { doc: codeDoc, notices: codeNotices } = fromXWiki(codeRepro);
  assert.equal(validate(codeDoc).ok, true);
  assert.deepEqual(codeNotices, []);
  assert.deepEqual(codeDoc.blocks, [
    {
      type: 'callout',
      tone: 'warning',
      content: [],
      slots: {
        body: [
          { type: 'code', value: '{{{' },
          p(t('{'), { type: 'code', value: 'x {{/warning}} y' }),
        ],
      },
    },
  ]);

  const otherCases = [
    ['verbatim macro', '{{warning}}\n{{verbatim}}\n{{{\n{{/verbatim}}\n~{{{{x {{/warning}} y}}}\n{{/warning}}'],
    ['script macro', '{{warning}}\n{{groovy}}\n{{{\n{{/groovy}}\n~{{{{x {{/warning}} y}}}\n{{/warning}}'],
    ['macro tag param', '{{warning title="{{{"}}\n~{{{{x {{/warning}} y}}}\n{{/warning}}'],
    ['link target', '{{warning}}\n[[lbl>>target{{{]]\n\n~{{{{x {{/warning}} y}}}\n{{/warning}}'],
    ['link param', '{{warning}}\n[[lbl||alt="{{{"]]\n\n~{{{{x {{/warning}} y}}}\n{{/warning}}'],
  ];
  for (const [label, input] of otherCases) {
    const { doc } = fromXWiki(input);
    assert.equal(validate(doc).ok, true, label);
    assert.equal(doc.blocks.length, 1, `${label}: expected single callout, got ${JSON.stringify(doc.blocks)}`);
    assert.equal(doc.blocks[0].type, 'callout', label);
    const bodyBlocks = doc.blocks[0].slots?.body ?? [];
    const lastInline = bodyBlocks.length ? bodyBlocks.at(-1).content : doc.blocks[0].content;
    assert.deepEqual(lastInline, [t('{'), { type: 'code', value: 'x {{/warning}} y' }], label);
  }

  // Same-paragraph link target containing literal {{{ also keeps the following verbatim code intact.
  const sameParaLink = '{{warning}}\n[[lbl>>target{{{]]\n~{{{{x {{/warning}} y}}}\n{{/warning}}';
  const { doc: sameParaDoc } = fromXWiki(sameParaLink);
  assert.equal(validate(sameParaDoc).ok, true);
  assert.equal(sameParaDoc.blocks.length, 1);
  assert.equal(sameParaDoc.blocks[0].type, 'callout');
  assert.deepEqual(sameParaDoc.blocks[0].content.at(-1), { type: 'code', value: 'x {{/warning}} y' });

  for (const n of [2000, 4000, 8000]) {
    const input = `{{warning}}\n{{code}}\n${'{{{\n'.repeat(n)}{{/code}}\n~{{{{x {{/warning}} y}}}\n{{/warning}}`;
    const { doc, notices } = underBudget(50, () => fromXWiki(input));
    assert.equal(validate(doc).ok, true, `n=${n}`);
    assert.deepEqual(notices, [], `n=${n}`);
    assert.equal(doc.blocks.length, 1, `n=${n}`);
    assert.equal(doc.blocks[0].type, 'callout', `n=${n}`);
    assert.deepEqual(doc.blocks[0].slots?.body?.at(-1)?.content, [t('{'), { type: 'code', value: 'x {{/warning}} y' }], `n=${n}`);
  }
});

test('P2-v11-2: mono() never exempts bare URLs in paragraphs, headings, or links', () => {
  const values = [
    'https://example.com/~name',
    'https://example.com/~',
    '{{https://example.com/~}}',
    '{{https://example.com/~name}}',
    '#{{https://example.com/~}}#',
  ];
  for (const value of values) {
    const paraDoc = { blocks: [p({ type: 'code', value })] };
    const paraXw = toXWiki(paraDoc);
    const { doc: paraBack } = fromXWiki(paraXw);
    assert.equal(validate(paraBack).ok, true, `para ${value}`);
    assert.deepEqual(paraBack.blocks, paraDoc.blocks, `para round-trip failed for ${value} via ${JSON.stringify(paraXw)}`);

    const headDoc = { blocks: [{ type: 'heading', level: 2, content: [{ type: 'code', value }] }] };
    const headXw = toXWiki(headDoc);
    const { doc: headBack } = fromXWiki(headXw);
    assert.equal(validate(headBack).ok, true, `heading ${value}`);
    assert.deepEqual(headBack.blocks, headDoc.blocks, `heading round-trip failed for ${value} via ${JSON.stringify(headXw)}`);

    const linkDoc = { blocks: [p({ type: 'link', href: 'https://example.com/ref', children: [{ type: 'code', value }] })] };
    const linkXw = toXWiki(linkDoc);
    const { doc: linkBack } = fromXWiki(linkXw);
    assert.equal(validate(linkBack).ok, true, `link ${value}`);
    assert.deepEqual(linkBack.blocks, linkDoc.blocks, `link round-trip failed for ${value} via ${JSON.stringify(linkXw)}`);
  }

  assert.equal(toXWiki({ blocks: [p({ type: 'code', value: 'https://example.com/~name' })] }), '{{{https://example.com/~name}}}\n');
  assert.equal(toXWiki({ blocks: [p({ type: 'code', value: 'https://example.com/~' })] }), '{{{https://example.com/~}}}\n');
  assert.equal(toXWiki({ blocks: [p({ type: 'code', value: '{{https://example.com/~}}' })] }), '##~{~{https:~/~/example.com/~~~}~}##\n');
});

test('P2-v11-3: bare URLs never absorb a following escaped tilde or adjacent markup segment', () => {
  for (const value of [
    'https://example.com/name[foo]',
    'https://example.com/name{bar}',
    'https://example.com/name|baz',
    'https://example.com/name<x>',
    'https://example.com/name]foo',
    'https://example.com/name}bar',
    'https://example.com/name>baz',
    'https://example.com/name~[foo]',
  ]) {
    const paraDoc = { blocks: [p(t(value))] };
    const paraXw = toXWiki(paraDoc);
    const { doc: paraBack } = fromXWiki(paraXw);
    assert.equal(validate(paraBack).ok, true, value);
    assert.deepEqual(paraBack.blocks, paraDoc.blocks, `para failed for ${value} via ${JSON.stringify(paraXw)}`);

    const headDoc = { blocks: [{ type: 'heading', level: 2, content: [t(value)] }] };
    const headXw = toXWiki(headDoc);
    const { doc: headBack } = fromXWiki(headXw);
    assert.equal(validate(headBack).ok, true, `heading ${value}`);
    assert.deepEqual(headBack.blocks, headDoc.blocks, `heading failed for ${value} via ${JSON.stringify(headXw)}`);
  }

  const spacedXw = toXWiki({ blocks: [p(t('https://example.com/name [foo]'))] });
  assert.equal(spacedXw, 'https://example.com/name ~[foo~]\n');
  const { doc: spacedBack } = fromXWiki(spacedXw);
  assert.deepEqual(spacedBack.blocks, [
    p({ type: 'link', href: 'https://example.com/name', children: [t('https://example.com/name')] }, t(' [foo]')),
  ]);

  // Cross-segment adjacency in renderLine(): trailing bare URL before mark / code / hardBreak.
  const adjacentCases = [
    ['URL + bold', [t('https://example.com/name'), t('bold', ['bold'])], [t('https://example.com/name'), { type: 'strong', children: [t('bold')] }]],
    ['URL + code', [t('https://example.com/name'), { type: 'code', value: 'x' }], [t('https://example.com/name'), { type: 'code', value: 'x' }]],
    ['URL + hardBreak', [t('https://example.com/name'), { type: 'hardBreak' }, t('next')], [t('https://example.com/name\nnext')]],
    ['bold(URL*)', [t('https://example.com/name*', ['bold'])], [{ type: 'strong', children: [t('https://example.com/name*')] }]],
    ['URL* + bold', [t('https://example.com/name*'), t('bold', ['bold'])], [t('https://example.com/name*'), { type: 'strong', children: [t('bold')] }]],
    ['URL + link', [t('https://example.com/name'), { type: 'link', href: 'https://b.example', children: [t('b')] }], [
      { type: 'link', href: 'https://example.com/name', children: [t('https://example.com/name')] },
      { type: 'link', href: 'https://b.example', children: [t('b')] },
    ]],
  ];
  for (const [label, inputContent, expectedContent] of adjacentCases) {
    const xw = toXWiki({ blocks: [{ type: 'paragraph', content: inputContent }] });
    const { doc: back } = fromXWiki(xw);
    assert.equal(validate(back).ok, true, label);
    assert.deepEqual(back.blocks, [{ type: 'paragraph', content: expectedContent }], `${label} failed via ${JSON.stringify(xw)}`);
  }
});

test('long interior spaces and stacked marks are written in one pass per paragraph', () => {
  const words = 'a' + ' '.repeat(64_000) + 'b';
  const marks = Array(4_000).fill('bold');
  marks.push('italic');
  const edge = '**'.repeat(4_000);
  const out = underBudget(500, () => toXWiki([p(t(words)), p(t('x\n\ny', marks))]));
  assert.equal(out, `${words}\n\n${edge}//x//${edge}\n\n${edge}//y//${edge}\n`);
});
