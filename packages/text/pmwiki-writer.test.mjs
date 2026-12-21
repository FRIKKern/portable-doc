// toPmWiki writes a doc as PmWiki page text: (:title:), ! headings, '''bold''' ''italic'' @@code@@
// {+underline+} {-strike-}, [[address | words]] and [[page | words]] links, Attach: images with the alt
// in a ''caption'' line, * and # lists nested by repeat, :term:definition, || tables with ||! head
// cells, [@ … @] code, -> quotes, >>tone<< callouts and ----. Doc text goes through one escape, so
// PmWiki markup in it (and { } < >) stays text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromPmWiki } from './pmwiki-import.js';
import { MAX_DEPTH, TOO_DEEP } from './util.js';
import { keeps, toPmWiki, writer } from './writers/pmwiki.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, text) => ({ type: 'heading', level, content: [t(text)] });

const GUIDE = {
  title: 'Field guide',
  blocks: [
    h(1, 'Setup'),
    p(t('Bring '), t('water', ['strong']), t(', '), t('cold', ['em']), t(', '), t('pd go', ['code']), t(', '), t('dry', ['underline']), t(' and '), t('old', ['strike']), t('; see '), t('the trail', [{ type: 'link', href: 'https://example.com/trail' }]), t(' and '), t('the camps', [{ type: 'wikilink', target: 'Camp sites' }]), t('.')),
    { type: 'image', src: 'maps/ridge.png', alt: 'The ridge' },
    h(2, 'Packing'),
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['strong'])], children: [p(t('A pile of stones'))] }] },
    h(3, 'Weights'),
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'code', lang: 'sh', value: 'echo "{x}" @]\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'warning', title: 'Bears', content: [t('Hang your food')] },
    { type: 'divider' },
  ],
};

const EXPECTED = `(:title Field guide:)

! Setup

Bring '''water''', ''cold'', @@pd go@@, {+dry+} and {-old-}; see [[https://example.com/trail | the trail]] and [[Camp sites | the camps]].

Attach:ridge.png\\\\
''The ridge''

!! Packing

* Food
## bread
## cheese
* Tent

:Cairn:A pile of stones

!!! Weights

|| border=1
||!Item ||!Weight ||
||Tent ||2 kg ||
||Stove ||1 kg ||

[@
echo "{x}" @ ]
@]

->Leave no trace.
->— The ranger

>>warning<<
'''Warning — Bears'''

Hang your food
>><<

----
`;

test('a doc with a title, headings, every mark, two links, an image, lists, a table, code, a quote, a callout and a divider writes the expected PmWiki', () => {
  assert.equal(toPmWiki(GUIDE), EXPECTED);
  // The same twice: no state is carried from one call to the next.
  assert.equal(toPmWiki(GUIDE), EXPECTED);
  assert.equal(writer.format.write(GUIDE), EXPECTED);
});

test('Hourly audit P2 1: nested list markers repeat the child kind and leave opposite markers as text', () => {
  for (const [ordered, parent, child] of [[false, '*', '#'], [true, '#', '*']]) {
    const blocks = [{
      type: 'list', ordered, items: [
        { content: [t('Parent')], children: [{ type: 'list', ordered: !ordered, items: [[t('Child')]] }] },
        [t('Sibling')],
      ],
    }];
    const output = `${parent} Parent\n${child.repeat(2)} Child\n${parent} Sibling\n`;
    assert.equal(toPmWiki(blocks), output);
    assert.deepEqual(fromPmWiki(output).doc.blocks, blocks);

    const mixed = `${parent}${child} Child\n${parent} Sibling\n`;
    assert.deepEqual(fromPmWiki(mixed).doc.blocks, [{
      type: 'list', ordered, items: [[t(`${child} Child`)], [t('Sibling')]],
    }]);
  }
});

test('Hourly audit P2 3: an escaped closing bracket pair stays inside its link label', () => {
  const href = 'https://example.com';
  const blocks = [p({ type: 'link', href, children: [t('Use ]]')] }, t(' after'))];
  const output = toPmWiki(blocks);
  assert.equal(output, '[[https://example.com | Use [=]]=]]] after\n');
  assert.deepEqual(fromPmWiki(output).doc.blocks, blocks);

  const escaped = '[[Use [=-> ]] |=] [@]] -> |@] -> https://example.com]] after\n';
  assert.deepEqual(fromPmWiki(escaped).doc.blocks, [
    p({ type: 'link', href, children: [t('Use -> ]] | '), { type: 'code', value: ']] -> |' }] }, t(' after')),
  ]);
  assert.deepEqual(fromPmWiki('||[[https://example.com | Use [=]] ||=]]]|| Next ||').doc.blocks, [{
    type: 'table', rows: [[[{ type: 'link', href, children: [t('Use ]] ||')] }], [t('Next')]]],
  }]);
});

test('Hourly audit P2 4: bare URL text stays literal while links and images keep their markup', () => {
  const src = 'https://example.com/a.png';
  const href = 'http://example.com/guide';
  const blocks = [
    p(t('See '), t(src), t(' and '), t(href)),
    p({ type: 'link', href: src, children: [t('Open image')] }),
    { type: 'image', src },
    p({ type: 'code', value: src }),
  ];
  const output = toPmWiki(blocks);
  assert.equal(output, `See [=${src}=] and [=${href}=]\n\n[[${src} | Open image]]\n\n${src}\n\n@@${src}@@\n`);
  const [, ...rest] = blocks;
  assert.deepEqual(fromPmWiki(output).doc.blocks, [p(t(`See ${src} and ${href}`)), ...rest]);
});

test('a bare URL in brackets, or after _, stays the words it was', () => {
  const cases = [
    ['[https://example.com/a.png]', '[=[https://example.com/a.png]=]'],
    ['_https://example.com/a.png', '_[=https://example.com/a.png=]'],
    ['_http://example.com/x', '_[=http://example.com/x=]'],
    ['é_https://example.com/a.png', 'é_[=https://example.com/a.png=]'],
    ['[[https://example.com/a.png]]', '[=[[=][=https://example.com/a.png]=]]'],
    ['a [https://example.com/x] b', 'a [=[https://example.com/x]=] b'],
    ['[{x}]', '[=[{=]x[=}]=]'],
  ];
  for (const [words, written] of cases) {
    const output = toPmWiki([p(t(words))]);
    assert.equal(output, `${written}\n`, words);
    assert.deepEqual(fromPmWiki(output).doc.blocks, [p(t(words))], words);
  }
});

test('Attach: in doc text stays the words it was, never an image or a file link', () => {
  const cases = [
    ['See Attach:a.png', 'See [=Attach:a.png=]'],
    ['[Attach:a.png]', '[=[Attach:a.png]=]'],
    ['_Attach:a.png', '_[=Attach:a.png=]'],
    ['é_Attach:a.png', 'é_[=Attach:a.png=]'],
    ['(Attach:a.png)', '([=Attach:a.png)=]'],
    ['Attach:a.png"alt"', '[=Attach:a.png=]"alt"'],
    ['Attach:notes.txt', '[=Attach:notes.txt=]'],
    ['x [Attach:notes.txt] y', 'x [=[Attach:notes.txt]=] y'],
    ['[[Attach:a.png]]', '[=[[=][=Attach:a.png]=]]'],
    ['reAttach:a.png', 're[=Attach:a.png=]'],
    ['Attach: a.png', 'Attach: a.png'],
  ];
  for (const [words, written] of cases) {
    const output = toPmWiki([p(t(words))]);
    assert.equal(output, `${written}\n`, words);
    assert.deepEqual(fromPmWiki(output).doc.blocks, [p(t(words))], words);
  }
  // Every other place doc text goes: a heading, a list item, a table cell, marked words.
  const blocks = [
    h(2, 'Use Attach:a.png'),
    { type: 'list', items: [[t('[Attach:b.gif]')]] },
    { type: 'table', head: [[t('_Attach:c.jpg')]], rows: [[[t('Attach:d.pdf')]]] },
    p(t('Attach:e.png', ['strong'])),
  ];
  const back = fromPmWiki(toPmWiki(blocks)).doc.blocks;
  assert.equal(back.some((b) => b.type === 'image'), false);
  assert.equal(JSON.stringify(back).includes('"href"'), false);
  assert.deepEqual(back[0], h(2, 'Use Attach:a.png'));
  assert.deepEqual(back[3], p({ type: 'strong', children: [t('Attach:e.png')] }));
});

test('an Attach: or a bare scheme ending one run stays words when a marked run follows it', () => {
  const cases = [
    [[t('Attach:'), t('a.png', ['code'])], '[=Attach:=]@@a.png@@', [t('Attach:'), { type: 'code', value: 'a.png' }]],
    [[t('https://'), t('example.com', ['code'])], '[=https://=]@@example.com@@', [t('https://'), { type: 'code', value: 'example.com' }]],
    [[t('See Attach:'), t('photo.jpg', ['strong'])], "See [=Attach:=]'''photo.jpg'''", [t('See Attach:'), { type: 'strong', children: [t('photo.jpg')] }]],
    [[t('http://'), t('x.png', ['em'])], "[=http://=]''x.png''", [t('http://'), { type: 'em', children: [t('x.png')] }]],
    [[t('ftp://'), t('x', ['underline'])], '[=ftp://=]{+x+}', [t('ftp://'), { type: 'underline', children: [t('x')] }]],
    [[t('Attach:'), t('x', ['strike'])], '[=Attach:=]{-x-}', [t('Attach:'), { type: 'strikethrough', children: [t('x')] }]],
    [[t('Attach:'), t('x', ['strong', 'em'])], "[=Attach:=]'''''x'''''", [t('Attach:'), { type: 'strong', children: [{ type: 'em', children: [t('x')] }] }]],
    [[t('x', ['code']), t('Attach:'), t('y', ['code'])], '@@x@@[=Attach:=]@@y@@', [{ type: 'code', value: 'x' }, t('Attach:'), { type: 'code', value: 'y' }]],
    [[t('Attach:'), t('y', [{ type: 'link', href: 'https://example.com' }])], '[=Attach:=][[https://example.com | y]]', [t('Attach:'), { type: 'link', href: 'https://example.com', children: [t('y')] }]],
    // A [ before it joins the escape, and a ] after the code is escaped as #3059 and #3186 do.
    [[t('[Attach:'), t('x', ['code']), t(']')], '[=[Attach:=]@@x@@[=]=]', [t('[Attach:'), { type: 'code', value: 'x' }, t(']')]],
    [[t('[https://'), t('x', ['code']), t(']')], '[=[https://=]@@x@@[=]=]', [t('[https://'), { type: 'code', value: 'x' }, t(']')]],
    // Unchanged: a space ends the name, a name already there is escaped whole, a marked Attach: is closed by its mark.
    [[t('Attach: '), t('y', ['code'])], 'Attach: @@y@@', [t('Attach: '), { type: 'code', value: 'y' }]],
    [[t('Attach:x'), t('y', ['code'])], '[=Attach:x=]@@y@@', [t('Attach:x'), { type: 'code', value: 'y' }]],
    [[t('Attach:', ['strong']), t('y', ['code'])], "'''Attach:'''@@y@@", [{ type: 'strong', children: [t('Attach:')] }, { type: 'code', value: 'y' }]],
    [[t('y', ['code']), t('Attach:')], '@@y@@Attach:', [{ type: 'code', value: 'y' }, t('Attach:')]],
  ];
  for (const [content, written, read] of cases) {
    const output = toPmWiki([p(...content)]);
    assert.equal(output, `${written}\n`, written);
    assert.deepEqual(fromPmWiki(output).doc.blocks, [{ type: 'paragraph', content: read }], written);
  }
  // Before a break: the words stay, never a file link.
  for (const prefix of ['Attach:', 'https://']) {
    const output = toPmWiki([p(t(prefix), { type: 'hardBreak' }, t('y'))]);
    assert.equal(output, `[=${prefix}=]\\\\\ny\n`, prefix);
    const back = JSON.stringify(fromPmWiki(output).doc.blocks);
    assert.equal(back.includes('"href"'), false, back);
    assert.equal(back.includes(prefix), true, back);
  }
});

// What PmWiki shows of [= =]: the text inside, up to the first =].
const shown = (s) => s.replace(/\[=(.*?)=\]/gs, '$1');

test('{ } < > and PmWiki markup in doc text stay text: each run inside [= =], in every place doc text goes', () => {
  const odd = "a {b} <c> [[e]] @@f@@ | g ''h'' %red% (:x:) [=y=] &amp; \\\\";
  const out = toPmWiki({
    title: odd,
    blocks: [h(1, odd), p(t(odd)), p(t(odd, ['strong'])), p(t(odd, [{ type: 'link', href: 'https://example.com/x' }])), { type: 'callout', tone: 'info', title: odd, content: [t(odd)] }, { type: 'image', src: 'a.png', alt: odd }, { type: 'table', head: [[t(odd)]], rows: [[[t(odd)]]] }],
  });
  // With the escapes taken out, none of the doc's markup is left (the image's own \\ break aside): no { } < > % \, [[ '' @@ (: :) [= or &entity;.
  assert.doesNotMatch(out.replace(/\[=.*?=\]/gs, '').replace(/^>>info<<$|^>><<$/gm, '').replace(/\\\\\n/g, '\n'), /[{}<>%\\]|\[\[e|''h|@@|\(:x|x:\)|\[=|&amp;/);
  // Read as PmWiki reads it, the doc's text is there as written, in each place.
  const read = shown(out);
  for (const place of [`(:title ${odd}:)`, `! ${odd}\n`, `\n${odd}\n`, `'''${odd}'''`, `[[https://example.com/x | ${odd}]]`, `'''Info — ${odd}'''`, `''${odd}''`, `||!${odd} ||`, `||${odd} ||`]) {
    assert.ok(read.includes(place), `${place}\n---\n${out}`);
  }
  // A line that would open a heading, a list, an indent, a rule or a definition stays a line of words.
  const starts = toPmWiki([p(t('! not a heading')), p(t('* not a list')), p(t('# not a step')), p(t('-> not indented')), p(t('---- not a rule')), p(t(':not:def'))]);
  assert.equal(starts, '[=!=] not a heading\n\n[=*=] not a list\n\n[=#=] not a step\n\n-[=>=] not indented\n\n[=----=] not a rule\n\n[=:=]not:def\n');
  // A body cell opening with ! is not a head cell; a code block's @] is spaced so it cannot end the block.
  assert.match(toPmWiki([{ type: 'table', rows: [[[t('!x')]]] }]), /^\|\|\[=!=\]x \|\|$/m);
  assert.equal(toPmWiki([{ type: 'code', value: '<p>{x}</p> @]' }]), '[@\n<p>{x}</p> @ ]\n@]\n');
});

test('the registry row writes the body without (:title:); keeps hold this one writer; empty blocks write nothing', () => {
  const { output } = writer.registry[0].write(GUIDE.blocks);
  assert.doesNotMatch(output, /\(:title/);
  assert.match(output, /^! Setup$/m);
  assert.deepEqual(Object.keys(keeps), ['PmWiki']);
  assert.equal(writer.format.name, 'pmwiki');
  assert.equal(toPmWiki([{ type: 'heading', level: 2, content: [] }, { type: 'list', items: [] }, { type: 'code', value: '' }]), '');
  // Levels past six stay at !!!!!!; a heading under an item continues it, in bold; a remote image is its address.
  assert.equal(toPmWiki([h(9, 'Deep')]), '!!!!!! Deep\n');
  assert.equal(toPmWiki([{ type: 'list', items: [{ content: [t('One')], children: [h(2, 'Inner')] }] }]), "* One\\\\\n'''Inner'''\n");
  assert.equal(toPmWiki([{ type: 'image', src: 'https://example.com/a b.png', alt: 'Map' }]), "https://example.com/a%20b.png\\\\\n''Map''\n");
  // A callout inside another uses PmWiki numbered (:div1 class=tone:) ... (:div1end:) instead of nested unnumbered >>tone<< divs.
  assert.equal(toPmWiki([{ type: 'callout', tone: 'danger', title: 'Out', slots: { body: [{ type: 'callout', tone: 'info', title: 'In' }] } }]), ">>danger<<\n'''Danger — Out'''\n\n(:div1 class=info:)\n'''Info — In'''\n(:div1end:)\n>><<\n");
});

const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');

test('P1-1: escapes inline ^ _ + - quote markup in text and code, and protects cross-leaf directives and entities', () => {
  const inlineOdd = "a '^sup^' '_sub_' '+big+' '-small-' b";
  const outText = toPmWiki([p(t(inlineOdd))]);
  assert.doesNotMatch(outText.replace(/\[=.*?=\]/gs, ''), /'[\^_+-]|[\^_+-]'/);
  assert.equal(shown(outText), `${inlineOdd}\n`);
  assert.equal(plain(fromPmWiki(outText).doc.blocks[0].content), inlineOdd);

  const outCode = toPmWiki([p(t(inlineOdd, ['code'])), p(t('@edge@', ['code'])), p(t(']x[', ['code']))]);
  const codeStripped = outCode.replace(/\[=.*?=\]/gs, '');
  assert.doesNotMatch(codeStripped, /'[\^_+-]|[\^_+-]'|@@@|\[@|@\]/);
  assert.equal(shown(outCode), `@@${inlineOdd}@@\n\n@@@edge@@@\n\n@@]x[@@\n`);

  // Cross-leaf directive smuggling: adjacent leaves (including empty marked leaf or valueref) cannot form (:...:)
  for (const leaves of [
    [t('('), t(':title evil:)')],
    [t('('), t(':divend'), t(':'), t(')')],
    [t('('), t('', ['strong']), t(':title hidden:)')],
    [t('('), { type: 'valueref', resolved: ':divend:)' }],
  ]) {
    const out = toPmWiki([p(...leaves)]);
    assert.doesNotMatch(out.replace(/\[=.*?=\]/gs, ''), /\(:|:\)/, out);
    const parsed = fromPmWiki(out);
    assert.equal(parsed.doc.title, undefined, out);
    assert.deepEqual(parsed.notices, [], out);
  }
  assert.equal(plain(fromPmWiki(toPmWiki([p(t('('), t(':title evil:)'))])).doc.blocks[0].content), '(:title evil:)');

  // Cross-leaf HTML entities: adjacent leaves cannot form &amp; or &#60;
  for (const [leaves, expected] of [
    [[t('&'), t('amp;')], '&amp;'],
    [[t('&a'), t('mp;')], '&amp;'],
    [[t('&'), t('#'), t('60'), t(';')], '&#60;'],
  ]) {
    const out = toPmWiki([p(...leaves)]);
    assert.doesNotMatch(out.replace(/\[=.*?=\]/gs, ''), /&(?=#?\w+;)/, out);
    assert.equal(shown(out), `${expected}\n`);
    assert.equal(plain(fromPmWiki(out).doc.blocks[0].content), expected);
  }

  // Cross-leaf quotes, @, brackets, and quote-adjacent punctuation
  const crossEm = toPmWiki([p(t("'"), t("'not em'"), t("'"))]);
  assert.doesNotMatch(crossEm.replace(/\[=.*?=\]/gs, ''), /''/);
  assert.deepEqual(fromPmWiki(crossEm).doc.blocks, [{ type: 'paragraph', content: [{ type: 'text', value: "''not em''" }] }]);

  const crossCode = toPmWiki([p(t('@'), t('@not code@'), t('@'))]);
  assert.doesNotMatch(crossCode.replace(/\[=.*?=\]/gs, ''), /@@/);
  assert.deepEqual(fromPmWiki(crossCode).doc.blocks, [{ type: 'paragraph', content: [{ type: 'text', value: '@@not code@@' }] }]);

  const crossLink = toPmWiki([p(t('['), t('[NotLink]'), t(']'))]);
  assert.doesNotMatch(crossLink.replace(/\[=.*?=\]/gs, ''), /\[\[|\]\]/);
  assert.deepEqual(fromPmWiki(crossLink).doc.blocks, [{ type: 'paragraph', content: [{ type: 'text', value: '[[NotLink]]' }] }]);

  const boldPossessive = toPmWiki([p(t('Ada', ['strong']), t("'s"))]);
  assert.doesNotMatch(boldPossessive.replace(/\[=.*?=\]/gs, ''), /'{4,}/);
  assert.deepEqual(fromPmWiki(boldPossessive).doc.blocks[0].content, [
    { type: 'strong', children: [{ type: 'text', value: 'Ada' }] },
    { type: 'text', value: "'s" },
  ]);

  const boldHyphen = toPmWiki([p(t('a', ['strong']), t('-mid-'), t('b', ['strong']))]);
  assert.doesNotMatch(boldHyphen.replace(/\[=.*?=\]/gs, ''), /'-|-'/);
  assert.deepEqual(fromPmWiki(boldHyphen).doc.blocks[0].content, [
    { type: 'strong', children: [{ type: 'text', value: 'a' }] },
    { type: 'text', value: '-mid-' },
    { type: 'strong', children: [{ type: 'text', value: 'b' }] },
  ]);
});

test('P1-2: normalizes CRLF and bare CR across para, lines, list, quote and code', () => {
  // para: bare CR cannot break out into heading, preformatted code, or split paragraphs
  const paraOut = toPmWiki([p(t('ok\r ! heading\r  pre\r\rpara2'))]);
  assert.ok(!paraOut.includes('\r'), paraOut);
  const paraParsed = fromPmWiki(paraOut).doc.blocks;
  assert.equal(paraParsed.length, 1, JSON.stringify(paraParsed));
  assert.equal(paraParsed[0].type, 'paragraph');

  // lines(): CRLF-CRLF and CR-CR preserve paragraph breaks, and bare CR cannot open a heading
  const linesOut = toPmWiki([{ type: 'terminal', title: 'Run', footer: 'first\r\n\r\nsecond\r\rthird\r ! not heading' }]);
  assert.ok(!linesOut.includes('\r'), linesOut);
  assert.ok(linesOut.includes('first\n\nsecond\n\nthird\n[=!=] not heading'), linesOut);

  // list: bare CR cannot break out into heading or preformatted code
  const listOut = toPmWiki([{ type: 'list', items: [[t('one\r ! fake\r  pre')]] }]);
  assert.ok(!listOut.includes('\r'), listOut);
  const listParsed = fromPmWiki(listOut).doc.blocks;
  assert.equal(listParsed.length, 1, JSON.stringify(listParsed));
  assert.equal(listParsed[0].type, 'list');

  // quote: bare CR and CRLF prefix every line with ->
  const quoteOut = toPmWiki([{ type: 'blockquote', content: [t('a\rb\r\nc')], cite: 'Author\r!bad' }]);
  assert.ok(!quoteOut.includes('\r'), quoteOut);
  assert.equal(quoteOut, '->a\n->b\n->c\n->— Author !bad\n');
  assert.equal(fromPmWiki(quoteOut).doc.blocks.length, 1);
  assert.equal(fromPmWiki(quoteOut).doc.blocks[0].type, 'blockquote');

  // code: normalizes CRLF / bare CR and strips trailing CR
  assert.equal(toPmWiki([{ type: 'code', value: 'a\r\nb\r\r\n' }]), '[@\na\nb\n@]\n');
  assert.equal(toPmWiki([{ type: 'code', value: 'hi\r' }]), '[@\nhi\n@]\n');
});

test('P2-3: prevents quote/@ delimiter collisions across nested marks, container headings, adjacent leaves and multiline marks', () => {
  // Nested marks: sup/sub sit outside strong/em so quotes never merge into '''^ or ''''^
  assert.equal(toPmWiki([p(t('2', ['em', 'sup']))]), "'^''2''^'\n");
  assert.equal(toPmWiki([p({ type: 'em', children: [{ type: 'sup', children: [t('2')] }] })]), "'^''2''^'\n");
  assert.equal(toPmWiki([p(t('2', ['em', 'sub']))]), "'_''2''_'\n");
  assert.equal(toPmWiki([p(t('2', ['strong', 'sup']))]), "'^'''2'''^'\n");
  assert.equal(toPmWiki([p(t('2', ['strong', 'sub']))]), "'_'''2'''_'\n");
  assert.equal(toPmWiki([p(t('x', ['strong', 'em']))]), "'''''x'''''\n");

  // Container headings (c.depth > 0): no '''''' or ''''^ collisions
  const innerHeadings = toPmWiki([{
    type: 'callout',
    tone: 'info',
    slots: {
      body: [
        { type: 'heading', level: 2, content: [t('Already bold', ['strong'])] },
        { type: 'heading', level: 2, content: [t('x', ['sup'])] },
        { type: 'heading', level: 2, content: [t('a', ['em']), t('b')] },
      ],
    },
  }]);
  assert.doesNotMatch(innerHeadings, /'{6,}|''''[\^_]/, innerHeadings);
  assert.ok(innerHeadings.includes("\n'''Already bold'''\n"), innerHeadings);
  assert.ok(innerHeadings.includes("\n'^'''x'''^'\n"), innerHeadings);
  assert.ok(innerHeadings.includes("\n'''''a'''''[==]'''b'''\n"), innerHeadings);

  // Adjacent marked leaves: same-mark leaves merge; distinct colliding quote marks separate with [==]
  const emEm = toPmWiki([p(t('a', ['em']), t('b', ['em']))]);
  assert.equal(emEm, "''ab''\n");
  assert.deepEqual(fromPmWiki(emEm).doc.blocks[0].content, [{ type: 'em', children: [{ type: 'text', value: 'ab' }] }]);

  const strongEm = toPmWiki([p(t('a', ['strong']), t('b', ['em']))]);
  assert.equal(strongEm, "'''a'''[==]''b''\n");
  assert.doesNotMatch(strongEm, /'{4,}/);

  const codeCode = toPmWiki([p(t('a', ['code']), t('b', ['code']))]);
  assert.equal(codeCode, '@@ab@@\n');
  assert.deepEqual(fromPmWiki(codeCode).doc.blocks[0].content, [{ type: 'code', value: 'ab' }]);

  const emSup = toPmWiki([p(t('a', ['em']), t('2', ['sup']))]);
  assert.equal(emSup, "''a''[==]'^2^'\n");
  assert.doesNotMatch(emSup, /'''/);

  // Line-scoped marks close and reopen cleanly across raw \n and hardBreak
  assert.equal(toPmWiki([p(t('line 1\nline 2', ['strong']))]), "'''line 1'''\n'''line 2'''\n");
  assert.equal(toPmWiki([p({ type: 'em', children: [t('a'), { type: 'hardBreak' }, t('b')] })]), "''a''\\\\\n''b''\n");
  assert.equal(toPmWiki([p(t('u1\nu2', ['underline']))]), '{+u1+}\n{+u2+}\n');
  assert.equal(toPmWiki([p(t('s1\ns2', ['strike']))]), '{-s1-}\n{-s2-}\n');
  assert.equal(toPmWiki([p(t('x1\nx2', ['sup']))]), "'^x1^'\n'^x2^'\n");
});

test('P2-4: nested callouts use numbered (:divN:)...(:divNend:) instead of nested unnumbered >>tone<< ... >><< divs', () => {
  const out = toPmWiki([{
    type: 'callout',
    tone: 'warning',
    title: 'Outer',
    content: [t('Before')],
    slots: {
      body: [
        { type: 'callout', tone: 'info', title: 'Mid', slots: { body: [{ type: 'callout', tone: 'danger', title: 'Deep', content: [t('Bottom')] }] } },
        p(t('After')),
      ],
    },
  }]);
  assert.equal((out.match(/^>>\w+<<$/gm) ?? []).length, 1, out);
  assert.equal((out.match(/^>><<$/gm) ?? []).length, 1, out);
  assert.ok(out.includes('(:div1 class=info:)\n'), out);
  assert.ok(out.includes('(:div2 class=danger:)\n'), out);
  assert.ok(out.includes('(:div2end:)\n(:div1end:)\n'), out);
  assert.ok(out.includes("'''Warning — Outer'''") && out.includes("'''Info — Mid'''") && out.includes("'''Danger — Deep'''") && out.includes('After'));
});

test('P2-5: multiline block children inside list items keep their block structure instead of flattening', () => {
  const out = toPmWiki([{
    type: 'list',
    items: [
      {
        content: [t('With table')],
        children: [{ type: 'table', head: [[t('A')], [t('B')]], rows: [[[t('1')], [t('2')]]] }],
      },
      {
        content: [t('With code')],
        children: [{ type: 'code', value: 'line 1\nline 2\n' }],
      },
      {
        content: [t('With quote')],
        children: [{ type: 'blockquote', content: [t('Quoted')], cite: 'Author' }],
      },
      {
        content: [t('With divider')],
        children: [{ type: 'divider' }],
      },
      {
        content: [t('Next item')],
      },
    ],
  }]);
  assert.ok(out.includes('\n|| border=1\n||!A ||!B ||\n||1 ||2 ||\n'), out);
  assert.ok(out.includes('\n[@\nline 1\nline 2\n@]\n'), out);
  assert.ok(out.includes('\n->Quoted\n->— Author\n'), out);
  assert.ok(out.includes('\n----\n'), out);
  assert.doesNotMatch(out, /\[=----=\]|\[=->=\]/, out);

  const types = fromPmWiki(out).doc.blocks.map((b) => b.type);
  assert.ok(types.includes('table'), JSON.stringify(types));
  assert.ok(types.includes('code'), JSON.stringify(types));
  assert.ok(types.includes('blockquote'), JSON.stringify(types));
  assert.ok(types.includes('divider'), JSON.stringify(types));
  assert.equal(fromPmWiki(out).doc.blocks.find((b) => b.type === 'code').value, 'line 1\nline 2');
});

for (const [ordered, mark] of [[true, '#'], [false, '*']]) {
  test(`nested definitions keep the ${ordered ? 'ordered' : 'bullet'} list together`, () => {
    const definitions = {
      type: 'list', ordered: false, items: [
        { content: [{ type: 'strong', children: [t('Trail: north')] }], children: [p(t('Follow the ridge'))] },
        { content: [{ type: 'strong', children: [t('Cairn')] }], children: [p({ type: 'em', children: [t('Pile of stones')] })] },
      ],
    };
    const blocks = [{
      type: 'list', ordered, items: [
        { content: [t('Read the guide')], children: [definitions] },
        [t('Pack your bag')],
      ],
    }];
    const expected = `${mark} Read the guide\n::Trail[=:=] north:Follow the ridge\n::Cairn:''Pile of stones''\n${mark} Pack your bag\n`;
    const output = toPmWiki(blocks);
    assert.equal(output, expected);
    const imported = fromPmWiki(output).doc.blocks;
    assert.deepEqual(imported, blocks);
    assert.equal(toPmWiki(imported), output);
    assert.equal(toPmWiki([definitions]), ":Trail[=:=] north:Follow the ridge\n:Cairn:''Pile of stones''\n");
  });
}

test('P2-6: quote with hardBreak does not emit trailing \\\\ that turns the next -> into literal text', () => {
  const out = toPmWiki([{ type: 'blockquote', content: [t('First'), { type: 'hardBreak' }, t('Second')], cite: 'Ranger' }]);
  assert.equal(out, '->First\n->Second\n->— Ranger\n');
  assert.doesNotMatch(out, /\\\\\n->/);
  const parsed = fromPmWiki(out).doc.blocks;
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].type, 'blockquote');
  assert.equal(plain(parsed[0].content), 'First Second — Ranger');

  // Escaped literal \\ at line end in a quote stays preserved.
  const lit = toPmWiki([{ type: 'blockquote', content: [t('End \\\\'), { type: 'hardBreak' }, t('Next')] }]);
  assert.equal(lit, '->End [=\\\\=]\n->Next\n');
});

test('a hardBreak is written as \\\\ at the line end and reads back as a line break; a literal backslash stays a backslash', () => {
  const br = { type: 'hardBreak' };
  const cases = [
    [[p(t('a'), br, t('y'))], 'a\\\\\ny\n', [p(t('a\ny'))]],
    [[p(t('a\\\\'), br, t('b \\ c \\\\\\'))], 'a[=\\\\=]\\\\\nb [=\\=] c [=\\\\\\=]\n', [p(t('a\\\\\nb \\ c \\\\\\'))]],
    [[{ type: 'list', ordered: false, items: [[t('a'), br, t('b')], [t('c')]] }], '* a\\\\\nb\n* c\n', [{ type: 'list', ordered: false, items: [[t('a\nb')], [t('c')]] }]],
    [[p({ type: 'em', children: [t('a'), br, t('b')] })], "''a''\\\\\n''b''\n", [p({ type: 'em', children: [t('a')] }, t('\n'), { type: 'em', children: [t('b')] })]],
  ];
  for (const [blocks, written, read] of cases) {
    const output = toPmWiki(blocks);
    assert.equal(output, written);
    assert.deepEqual(fromPmWiki(output).doc.blocks, read, written);
  }
  // A literal \\ at a line's end is escaped, so it never joins the next line.
  assert.deepEqual(fromPmWiki(toPmWiki([p(t('end \\\\')), p(t('next'))])).doc.blocks, [p(t('end \\\\')), p(t('next'))]);
});

test('a hardBreak at the end of a block writes no \\\\, so PmWiki never joins the blank line and the next block to it', () => {
  const br = { type: 'hardBreak' };
  const b = p(t('b'));
  const cases = [
    [[p(t('a'), br), b], 'a\n\nb\n'],
    [[p(t('a'), br, br), b], 'a\n\nb\n'],
    [[p(t('a'), br, t('  ')), b], 'a\n\nb\n'],
    [[p(t('a', ['strong']), br), b], "'''a'''\n\nb\n"],
    [[p(br), b], 'b\n'],
    [[p(t('a'), br, t('c'), br), b], 'a\\\\\nc\n\nb\n'],
    [[{ type: 'list', ordered: false, items: [[t('x'), br], [t('y'), br]] }, b], '* x\n* y\n\nb\n'],
    [[{ type: 'list', ordered: false, items: [{ content: [t('x')], children: [p(t('k'), br)] }] }, b], '* x\\\\\nk\n\nb\n'],
    [[{ type: 'callout', tone: 'info', content: [t('x'), br] }, b], ">>info<<\n'''Info'''\n\nx\n>><<\n\nb\n"],
  ];
  for (const [blocks, written] of cases) {
    const output = toPmWiki(blocks);
    assert.equal(output, written);
    assert.doesNotMatch(output, /\\\\\n(?:\n|$)/, written);
  }
  // Read back: two paragraphs stay two, two items stay two.
  assert.deepEqual(fromPmWiki(toPmWiki([p(t('a'), br), b])).doc.blocks, [p(t('a')), b]);
  assert.deepEqual(fromPmWiki(toPmWiki([{ type: 'list', ordered: false, items: [[t('x'), br], [t('y')]] }])).doc.blocks, [{ type: 'list', ordered: false, items: [[t('x')], [t('y')]] }]);
});

test('P2-7: preserves rich inline children inside link labels and prevents invisible [[#anchor]] wikilinks', () => {
  const richLink = toPmWiki([p({
    type: 'link',
    href: 'https://example.com/p',
    children: [
      t('See '),
      { type: 'tag', name: 'urgent' },
      t(' '),
      { type: 'valueref', resolved: '42', fallback: '0' },
      t(' '),
      { type: 'blockref', anchor: 'b1' },
      { type: 'hardBreak' },
      t('bold', ['strong']),
    ],
  })]);
  assert.equal(richLink, "[[https://example.com/p | See #urgent 42 ^b1 '''bold''']]\n");
  const parsedLink = fromPmWiki(richLink).doc.blocks[0].content[0];
  assert.equal(parsedLink.type, 'link');
  assert.equal(parsedLink.href, 'https://example.com/p');
  assert.equal(plain(parsedLink.children), 'See #urgent 42 ^b1 bold');

  // In-doc anchor link still preserves rich children and hardBreak space
  const hashLink = toPmWiki([p({ type: 'link', href: '#sec', children: [t('a'), { type: 'hardBreak' }, t('b'), t(' '), { type: 'tag', name: 'x' }] })]);
  assert.equal(hashLink, 'a\\\\\nb #x\n');

  // Wikilink with #anchor target and no alias must NOT emit invisible [[#section-1]]
  const anchorWiki = toPmWiki([p(t('Jump '), { type: 'wikilink', target: '#section-1' })]);
  assert.equal(anchorWiki, 'Jump #section-1\n');
  assert.doesNotMatch(anchorWiki, /\[\[#section-1\]\]/);

  const anchorWikiMark = toPmWiki([p(t('Jump '), t('#section-1', [{ type: 'wikilink', target: '#section-1' }]))]);
  assert.equal(anchorWikiMark, 'Jump #section-1\n');
  assert.doesNotMatch(anchorWikiMark, /\[\[#section-1\]\]/);

  // Wikilink to Page#section-1 (non-empty page name) still links
  assert.equal(toPmWiki([p({ type: 'wikilink', target: 'Guide#section-1' })]), '[[Guide#section-1]]\n');
});

test('P2-8: enforces MAX_DEPTH in figure and definition list, and rejects whitespace-only bold definition terms', () => {
  const nestTo = (depth, leaf) => {
    let b = leaf;
    for (let i = 0; i < depth; i++) b = { type: 'expandable', summary: `L${i}`, blocks: [b] };
    return b;
  };
  // figure at MAX_DEPTH - 1: its image or table child sits at MAX_DEPTH and must emit TOO_DEEP
  const figImg = toPmWiki([nestTo(MAX_DEPTH - 1, { type: 'figure', caption: 'Cap', child: { type: 'image', src: 'a.png', alt: 'Alt' } })]);
  assert.ok(figImg.includes(TOO_DEEP), figImg);
  assert.doesNotMatch(figImg, /Attach:a\.png/, figImg);

  const figTbl = toPmWiki([nestTo(MAX_DEPTH - 1, { type: 'figure', caption: 'Cap', child: { type: 'table', rows: [[[t('Cell')]]] } })]);
  assert.ok(figTbl.includes(TOO_DEEP), figTbl);
  assert.doesNotMatch(figTbl, /\|\| border=1/, figTbl);

  // definition list at MAX_DEPTH - 1: its paragraph child sits at MAX_DEPTH and must emit TOO_DEEP
  const defDeep = toPmWiki([nestTo(MAX_DEPTH - 1, { type: 'list', items: [{ content: [t('Term', ['strong'])], children: [p(t('Secret'))] }] })]);
  assert.ok(defDeep.includes(TOO_DEEP), defDeep);
  assert.doesNotMatch(defDeep, /Secret/, defDeep);

  // whitespace-only bold term must not emit malformed ::Def
  const wsDef = toPmWiki([{ type: 'list', items: [{ content: [t('   ', ['strong'])], children: [p(t('Def'))] }] }]);
  assert.doesNotMatch(wsDef, /^::/m, wsDef);
  assert.ok(wsDef.includes('Def'), wsDef);
});

test('ReDoS bounds: 50k adversarial inputs complete linearly well under budget', () => {
  const N = 50_000;
  const cases = [
    [p(t('='.repeat(N) + 'x'))],
    [p(t('x' + '='.repeat(N) + 'x'))],
    [p(t('&' + 'a'.repeat(N)))],
    [p(t("'".repeat(N) + 'x'))],
    [p(t('-'.repeat(N) + 'x'))],
    [p(t('^'.repeat(N) + 'x'))],
    [p(t('('.repeat(N) + 'x'))],
    [p(...Array.from({ length: 10_000 }, (_, i) => t(i % 2 ? 'a' : 'b', i % 2 ? ['strong'] : ['em'])))],
  ];
  for (const doc of cases) {
    const out = underBudget(500, () => toPmWiki(doc));
    assert.ok(out.length > 0);
  }
});

test('P2-1 (v2): underline {+ +} and strike {- -} boundaries never collide with big/small/size markup across nested marks and edge punctuation', () => {
  const COLLISION = /'[+-]|[+-]'|\[\+|\+\]|\[-|-\]/;

  // Nested marks inside underline/strike insert [==] so {+''x''+} cannot form +' / '+ or -' / '-
  const nestedCases = [
    [['em', 'underline'], "{+[==]''x''[==]+}\n"],
    [['strong', 'underline'], "{+[==]'''x'''[==]+}\n"],
    [['em', 'strike'], "{-[==]''x''[==]-}\n"],
    [['sup', 'underline'], "{+[==]'^x^'[==]+}\n"],
    [['sub', 'strike'], "{-[==]'_x_'[==]-}\n"],
    [['strong', 'em', 'underline'], "{+[==]'''''x'''''[==]+}\n"],
    [['code', 'strong', 'underline'], "{+[==]'''@@x@@'''[==]+}\n"],
  ];
  for (const [marks, expected] of nestedCases) {
    const out = toPmWiki([p(t('x', marks))]);
    assert.equal(out, expected, JSON.stringify(marks));
    assert.doesNotMatch(out, COLLISION, `${JSON.stringify(marks)} -> ${out}`);
  }

  // Edge quotes inside underline/strike: {+students'+} and {+'quoted+}
  const edgeQuotes = toPmWiki([p(t("students'", ['underline']), t(' and '), t("'quoted", ['underline']))]);
  assert.doesNotMatch(edgeQuotes, COLLISION, edgeQuotes);
  assert.doesNotMatch(edgeQuotes.replace(/\[=.*?=\]/gs, ''), COLLISION, edgeQuotes);
  assert.equal(shown(edgeQuotes), "{+students'+} and {+'quoted+}\n");
  assert.deepEqual(fromPmWiki(edgeQuotes).doc.blocks[0].content, [
    { type: 'underline', children: [{ type: 'text', value: "students'" }] },
    { type: 'text', value: ' and ' },
    { type: 'underline', children: [{ type: 'text', value: "'quoted" }] },
  ]);

  const edgeQuotesStrike = toPmWiki([p(t("students'", ['strike']), t(' and '), t("'quoted", ['strike']))]);
  assert.doesNotMatch(edgeQuotesStrike, COLLISION, edgeQuotesStrike);
  assert.equal(shown(edgeQuotesStrike), "{-students'-} and {-'quoted-}\n");
  assert.deepEqual(fromPmWiki(edgeQuotesStrike).doc.blocks[0].content, [
    { type: 'strikethrough', children: [{ type: 'text', value: "students'" }] },
    { type: 'text', value: ' and ' },
    { type: 'strikethrough', children: [{ type: 'text', value: "'quoted" }] },
  ]);

  // Edge brackets inside underline/strike: {+w0[+} x {+]w3+} cannot form [+ ... +] or [- ... -]
  const edgeBrackets = toPmWiki([p(t('w0[', ['underline']), t(' x '), t(']w3', ['underline']))]);
  assert.doesNotMatch(edgeBrackets, COLLISION, edgeBrackets);
  assert.doesNotMatch(edgeBrackets, /\[\[|\]\]/, edgeBrackets);
  assert.equal(shown(edgeBrackets), '{+w0[+} x {+]w3+}\n');
  assert.deepEqual(fromPmWiki(edgeBrackets).doc.blocks[0].content, [
    { type: 'underline', children: [{ type: 'text', value: 'w0[' }] },
    { type: 'text', value: ' x ' },
    { type: 'underline', children: [{ type: 'text', value: ']w3' }] },
  ]);

  const edgeBracketsStrike = toPmWiki([p(t('w0[', ['strike']), t(' x '), t(']w3', ['strike']))]);
  assert.doesNotMatch(edgeBracketsStrike, COLLISION, edgeBracketsStrike);
  assert.doesNotMatch(edgeBracketsStrike, /\[\[|\]\]/, edgeBracketsStrike);
  assert.equal(shown(edgeBracketsStrike), '{-w0[-} x {-]w3-}\n');
  assert.deepEqual(fromPmWiki(edgeBracketsStrike).doc.blocks[0].content, [
    { type: 'strikethrough', children: [{ type: 'text', value: 'w0[' }] },
    { type: 'text', value: ' x ' },
    { type: 'strikethrough', children: [{ type: 'text', value: ']w3' }] },
  ]);

  // Exhaustive check across all 127 non-empty mark combinations and edge punctuation strings
  const ALL_MARKS = ['strong', 'em', 'underline', 'strike', 'sup', 'sub', 'code'];
  const EDGE_TEXTS = ['x', "'x", "x'", "'x'", '[x', 'x[', ']x', 'x]', ']x[', '[x]', "'[", "]'", "'", '[', ']'];
  for (let mask = 1; mask < 1 << ALL_MARKS.length; mask++) {
    const marks = ALL_MARKS.filter((_, idx) => mask & (1 << idx));
    for (const sample of EDGE_TEXTS) {
      const out = toPmWiki([p(t(sample, marks))]);
      assert.doesNotMatch(out, COLLISION, `${JSON.stringify(marks)} on ${JSON.stringify(sample)} -> ${out}`);
    }
  }
});

test('P2-2 (v2): addr() percent-encodes @@ runs in URLs while keeping single @ readable', () => {
  // Link containing @@ paired with inline @@code@@ on the same line
  const linkAndCode = toPmWiki([
    p(
      t('Search', [{ type: 'link', href: 'https://plone.example/@@search' }]),
      t(' with '),
      t('pd go', ['code']),
    ),
  ]);
  assert.equal(linkAndCode, '[[https://plone.example/%40%40search | Search]] with @@pd go@@\n');
  assert.doesNotMatch(linkAndCode, /https:\/\/[^\s|\]]*@@/, linkAndCode);
  const parsedLine = fromPmWiki(linkAndCode).doc.blocks[0].content;
  assert.equal(parsedLine[0].type, 'link');
  assert.equal(parsedLine[0].href, 'https://plone.example/%40%40search');
  assert.deepEqual(parsedLine[2], { type: 'code', value: 'pd go' });

  // Bare URL link whose label equals the URL also avoids raw @@
  const bareUrl = toPmWiki([p(t('https://plone.example/@@search', [{ type: 'link', href: 'https://plone.example/@@search' }]))]);
  assert.equal(bareUrl, '[[https://plone.example/%40%40search]]\n');
  assert.doesNotMatch(bareUrl, /@@/, bareUrl);

  // Remote image URL containing @@...@@ cannot trigger inline code
  const imgOut = toPmWiki([{ type: 'image', src: 'https://e.com/@@a@@.png', alt: 'Logo' }]);
  assert.equal(imgOut, "https://e.com/%40%40a%40%40.png\\\\\n''Logo''\n");
  assert.doesNotMatch(imgOut, /@@/, imgOut);
  const bareImg = toPmWiki([{ type: 'image', src: 'https://e.com/@@a@@.png' }]);
  assert.equal(bareImg, 'https://e.com/%40%40a%40%40.png\n');
  assert.doesNotMatch(bareImg, /@@/, bareImg);
  assert.equal(fromPmWiki(bareImg).doc.blocks[0].type, 'image');
  assert.equal(fromPmWiki(bareImg).doc.blocks[0].src, 'https://e.com/%40%40a%40%40.png');

  // Single @ stays readable; 3+ @ runs are fully percent-encoded
  const singleAt = toPmWiki([p(t('profile', [{ type: 'link', href: 'https://user@example.com/a' }]), t(' '), t('triple', [{ type: 'link', href: 'https://e.com/@@@x' }]))]);
  assert.equal(singleAt, '[[https://user@example.com/a | profile]] [[https://e.com/%40%40%40x | triple]]\n');
});

test('P2-3 (v2): 50k and 100k interior whitespace runs on code, paragraph, diff and fallback blocks run linearly under budget', () => {
  for (const N of [50_000, 100_000]) {
    const gap = `a${' '.repeat(N)}b`;
    const cases = [
      { blocks: [{ type: 'code', value: gap }] },
      { blocks: [{ type: 'code', value: `${'\n'.repeat(N)}x` }] },
      { blocks: [p(t(gap))] },
      { blocks: [{ type: 'diff', file: 'a.js', diff: gap }] },
      { blocks: [{ type: 'custom-unknown', text: gap }] },
    ];
    for (const doc of cases) {
      const out = underBudget(250, () => toPmWiki(doc));
      assert.ok(out.length > N);
    }
  }
});

test('the [==] toPmWiki writes between marks reads back as nothing: marks, nested marks, link words and table cells', () => {
  const s = (...children) => ({ type: 'strong', children });
  const e = (...children) => ({ type: 'em', children });
  const docs = [
    [p(t('a', ['strong']), t('b', ['em']))],
    [p(t('a', ['strong', 'em']), t('b', ['strong']))],
    [p(t('x', ['em', 'underline']))],
    [p(t('x', ['strong', 'strike']))],
    [p(t('see '), t('x', ['strong', 'em', 'underline']), t(' then'))],
    [p({ type: 'link', href: 'https://example.com/a', children: [s(t('a')), e(t('b'))] })],
    [{ type: 'table', head: [[s(t('a')), e(t('b'))], [t('c')]], rows: [[[e(t('x')), s(t('y'))], [{ type: 'underline', children: [e(t('z'))] }]]] }],
    [{ type: 'heading', level: 2, content: [s(t('a')), e(t('b'))] }],
  ];
  const read = [
    [p(s(t('a')), e(t('b')))],
    [p(s(e(t('a'))), s(t('b')))],
    [p({ type: 'underline', children: [e(t('x'))] })],
    [p({ type: 'strikethrough', children: [s(t('x'))] })],
    [p(t('see '), { type: 'underline', children: [s(e(t('x')))] }, t(' then'))],
    [p({ type: 'link', href: 'https://example.com/a', children: [s(t('a')), e(t('b'))] })],
    [{ type: 'table', head: [[s(t('a')), e(t('b'))], [t('c')]], rows: [[[e(t('x')), s(t('y'))], [{ type: 'underline', children: [e(t('z'))] }]]] }],
    [{ type: 'heading', level: 2, content: [s(t('a')), e(t('b'))] }],
  ];
  docs.forEach((blocks, i) => {
    const written = toPmWiki(blocks);
    assert.ok(written.includes('[==]'), written);
    const { doc } = fromPmWiki(written);
    assert.equal(validate(doc).ok, true, written);
    assert.deepEqual(doc.blocks, read[i], written);
  });
  // Doc text holding [==] is escaped, and reads back as the words it was.
  for (const words of ['[==]', 'a[==]b', '[=[==]=]']) {
    const { doc } = fromPmWiki(toPmWiki([p(t(words))]));
    assert.equal(validate(doc).ok, true, words);
    assert.deepEqual(doc.blocks, [p(t(words))], words);
  }
});
