// toMoinMoin writes a doc as MoinMoin 1.9 text: = headings =, ''' '' __ ` ^ ,, --( )-- marks, [[target|words]]
// links, {{attachment:}} and {{url}} images, lists by a leading space, term:: words, || tables, {{{#!lang }}} code,
// indented quotes, {{{#!wiki tone}}} callouts, ---- and <<TableOfContents>>. Doc text goes through one
// escape, so { } < > and MoinMoin's markup in it stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromMoinMoin } from './moinmoin-import.js';
import { toMoinMoin, writer } from './writers/moinmoin.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  blocks: [
    { type: 'heading', level: 2, content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(', '), t('dry', ['underline']), t(', '), t('rake', ['code']), t(', H'), t('2', ['sub']), t('O, x'), t('2', ['sup']), t(', '), t('old', ['strikethrough']), t('; see '), t('the trail', link('./trail.json')), t(' and '), t('the wiki', link('https://example.com/wiki')), t('.')),
    { type: 'heading', level: 6, content: [t('Packing')] },
    { type: 'image', src: './map.png', alt: 'The map' },
    { type: 'image', src: 'https://example.com/sky.png', alt: 'Sky' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [{ content: [t('bread')], children: [{ type: 'list', items: [[t('rye')]] }] }, [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'code', lang: 'python', value: 'print("{x}")\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'caution', title: 'Ice', content: [t('Stay on the path')] },
    { type: 'divider' },
    { type: 'toc' },
  ],
};

test('a doc with headings, every mark, links, images, nested and term lists, a table, code, a quote, a caution callout, a divider and contents writes the expected MoinMoin', () => {
  const out = toMoinMoin(GUIDE);
  assert.equal(
    out,
    [
      "'''Field guide'''",
      '== Setup ==',
      "Bring '''water''', ''cold'', __dry__, `rake`, H,,2,,O, x^2^, --(old)--; see [[trail|the trail]] and [[https://example.com/wiki|the wiki]].",
      // MoinMoin has five heading levels.
      '===== Packing =====',
      '{{attachment:map.png|The map}}',
      '{{https://example.com/sky.png|Sky}}',
      ' * Food\n  1. bread\n   * rye\n  1. cheese\n * Tent',
      ' Cairn:: A pile of stones\n Blaze:: A painted mark',
      "||'''Item'''||'''Weight'''||\n||Tent||2 kg||\n||Stove||1 kg||",
      '{{{#!python\nprint("{x}")\n}}}',
      ' Leave no trace.\n — The ranger',
      "{{{#!wiki caution\n'''Danger — Ice'''\n\nStay on the path\n}}}",
      '----',
      '<<TableOfContents>>',
    ].join('\n\n') + '\n',
  );
  // render --format moinmoin writes the same; the registry writes the blocks.
  assert.equal(writer.format.write(GUIDE), out);
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, out.split('\n\n').slice(1).join('\n\n'));
  // The MoinMoin reader takes the headings, marks, links, images, list, table, code, divider and contents back.
  const back = fromMoinMoin(out).doc.blocks;
  assert.deepEqual(back.filter((b) => b.type === 'heading').map((b) => b.level), [2, 5]);
  assert.deepEqual(back[2].content.filter((n) => n.type !== 'text' || n.marks).map((n) => n.marks?.[0] ?? n.type), ['strong', 'em', 'underline', 'code', 'sub', 'sup', 'strikethrough', 'link', 'link']);
  assert.deepEqual(back[2].content.filter((n) => n.type === 'link').map((n) => n.href), ['./trail.json', 'https://example.com/wiki']);
  assert.deepEqual(back.filter((b) => b.type === 'image').map((b) => [b.src, b.alt]), [['map.png', 'The map'], ['https://example.com/sky.png', 'Sky']]);
  assert.equal(back.find((b) => b.type === 'list').items[0].children[0].ordered, true);
  assert.deepEqual(back.find((b) => b.type === 'code'), { type: 'code', value: 'print("{x}")', lang: 'python' });
  assert.ok(['table', 'divider', 'toc'].every((type) => back.some((b) => b.type === type)));
});

test('text holding { } < > and MoinMoin markup stays text, through the one escape', () => {
  const words = "{{x}} <<Macro>> <b>a</b> {X} :) a''b''c [[no]] ||c|| `t` }}} x^2^ a,,b,, --(s)-- {";
  const out = toMoinMoin([p(t(words)), p(t('= not a heading =')), p(t('----')), p(t('## not a comment')), p(t('See WikiWord'))]);
  assert.equal(
    out,
    "`{{`x`}}` {{{<<}}}Macro{{{>>}}} <b>a</b> `{`X`}` {{{:)}}} a{{{''}}}b{{{''}}}c {{{[[}}}no{{{]]}}} {{{||}}}c{{{||}}} {{{`}}}t{{{`}}} `}}}` x{{{^}}}2{{{^}}} a{{{,,}}}b{{{,,}}} {{{--(}}}s{{{)--}}} `{`\n\n" +
      '{{{=}}} not a heading =\n\n{{{-}}}---\n\n{{{#}}}# not a comment\n\nSee !WikiWord\n',
  );
  // Read back, each paragraph holds the characters it was written from, and no link, image, macro or heading.
  const back = fromMoinMoin(out).doc.blocks;
  assert.ok(back.every((b) => b.type === 'paragraph' && b.content.every((n) => n.type === 'text' || n.type === 'code')));
  assert.deepEqual(back.map((b) => b.content.map((n) => n.value).join('')), [words, '= not a heading =', '----', '## not a comment', 'See WikiWord']);
  // A ! the text holds before a CamelCase word is doubled, so the one MoinMoin reads as the escape is not the text's.
  const bangs = '!WikiWord, x!FieldGuide, !!CampSite and a ! !Camel';
  assert.equal(toMoinMoin([p(t(bangs))]), '!!WikiWord, x!!FieldGuide, !!!CampSite and a ! !Camel\n');
  assert.equal(fromMoinMoin(toMoinMoin([p(t(bangs))])).doc.blocks[0].content.map((n) => n.value).join(''), bangs);
  // Link words a | would end put the link after them; an alt MoinMoin would read goes under its image; code holding }}} gets more braces.
  assert.equal(toMoinMoin([p(t('a|b', link('https://example.com/?q=<x>')))]), 'a{{{|}}}b [[https://example.com/?q=%3Cx%3E]]\n');
  assert.equal(toMoinMoin([{ type: 'image', src: 'https://example.com/a.png', alt: 'a {b}' }]), '{{https://example.com/a.png}}\n\na `{`b`}`\n');
  assert.equal(toMoinMoin([{ type: 'code', value: 'x\n}}}\n<script>' }]), '{{{{\nx\n}}}\n<script>\n}}}}\n');
});

const back = (...content) => fromMoinMoin(toMoinMoin([p(...content)])).doc.blocks;

test("an address in a link's words reads back as written, as the writer leaves it: no ! left out, no mark read in it", () => {
  const a = (href, ...children) => ({ type: 'link', href, children });
  for (const words of ['https://example.com/!WikiWord', 'https://example.com/a__b__^c^,,d,,', '!WikiWord', 'WikiWord']) {
    assert.deepEqual(back(a('https://example.com/page', t(words))), [p(a('https://example.com/page', t(words)))], words);
  }
});

test('markup the escape wraps right after a CamelCase word ends the word, for the writer as for the importer', () => {
  assert.equal(toMoinMoin([p(t('!WikiWord__'))]), '!!WikiWord{{{__}}}\n');
  for (const run of ['__', "''", '^', ',,', '~-', '-~', '~+', '+~', '--(', ')--', '{{{', '}}}', '`', '[[', ']]', '<<', '>>', '|']) {
    for (const word of ['!WikiWord', 'WikiWord']) assert.deepEqual(back(t(`${word}${run}`)), [p(t(word), { type: 'code', value: run })], `${word}${run}`);
  }
  for (const words of ['!WikiWord_', '!WikiWord_x', '!WikiWord1', '!WikiWordx', '!WikiWord!']) assert.deepEqual(back(t(words)), [p(t(words))], words);
  // So does the mark of the text after it.
  for (const word of ['!WikiWord', 'WikiWord']) {
    assert.deepEqual(back(t(word), t('x', ['underline'])), [p(t(word), { type: 'underline', children: [t('x')] })], word);
    assert.deepEqual(back(t(word), t('x', ['italic'])), [p(t(word), { type: 'em', children: [t('x')] })], word);
  }
});

test('an address after a run of _ starts where the importer reads one: a lone _ keeps it words, two or more are wrapped', () => {
  for (const url of ['https://example.com/!WikiWord', 'https://example.com/WikiWord']) {
    const linked = { type: 'link', href: url, children: [t(url)] };
    assert.deepEqual(back(t(`_${url}`)), [p(t(`_${url}`))], `_${url}`);
    for (const run of ['__', '___', '____']) assert.deepEqual(back(t(`${run}${url}`)), [p({ type: 'code', value: run }, linked)], `${run}${url}`);
    // The __ that closes an underline is not a _ before the address: after it, a lone _ still keeps the address words.
    const underlined = { type: 'underline', children: [t('x')] };
    assert.deepEqual(back(t('x', ['underline']), t(url)), [p(underlined, linked)], url);
    assert.deepEqual(back(t('x', ['underline']), t(`_${url}`)), [p(underlined, t(`_${url}`))], `_${url}`);
    // An underline's own _ at the end of its words is wrapped, so its closer is not read early and the address keeps its start.
    assert.deepEqual(back(t('x_', ['underline']), t(url)), [p({ type: 'underline', children: [t('x'), { type: 'code', value: '_' }] }, linked)], `x_ ${url}`);
  }
  assert.equal(toMoinMoin([p(t('__https://example.com/!WikiWord'))]), '{{{__}}}https://example.com/!WikiWord\n');
});

test("a __ or ,, mark whose words end on its own character keeps every character in the mark", () => {
  const code = (value) => ({ type: 'code', value });
  const u = (...children) => ({ type: 'underline', children });
  assert.equal(toMoinMoin([p(t('x_', ['underline']))]), '__x{{{_}}}__\n');
  assert.deepEqual(back(t('x_', ['underline'])), [p(u(t('x'), code('_')))]);
  // At the start its own character needs nothing (the closer is searched for after the opener), so an address there keeps its start.
  assert.equal(toMoinMoin([p(t('_x', ['underline']))]), '___x__\n');
  assert.deepEqual(back(t('_x', ['underline'])), [p(u(t('_x')))]);
  assert.deepEqual(back(t('_x_', ['underline'])), [p(u(t('_x'), code('_')))]);
  for (const url of ['https://example.com/!WikiWord', 'https://example.com/WikiWord']) assert.deepEqual(back(t(`_${url}`, ['underline'])), [p(u(t(`_${url}`)))], `_${url}`);
  assert.deepEqual(back(t('_', ['underline'])), [p(u(code('_')))]);
  assert.deepEqual(back(t('a_b', ['underline'])), [p(u(t('a_b')))]);
  for (const words of ['x,', ',x', ',', 'a,b']) assert.deepEqual(back(t(words, ['sub']), t('y')), [p(t(words, ['sub']), t('y'))], words);
});

test("a ' at the edge of a bold or italic's words, or beside one, keeps the mark: its closer is not read as a longer run", () => {
  const code = (value) => ({ type: 'code', value });
  const strong = (...children) => ({ type: 'strong', children });
  const em = (...children) => ({ type: 'em', children });
  const q = code("'");
  assert.equal(toMoinMoin([p(t("x'", ['bold']))]), "'''x{{{'}}}'''\n");
  assert.deepEqual(back(t("x'", ['bold'])), [p(strong(t('x'), q))]);
  assert.deepEqual(back(t("x'", ['italic'])), [p(em(t('x'), q))]);
  assert.deepEqual(back(t("'", ['italic'])), [p(em(q))]);
  assert.deepEqual(back(t("'x", ['italic'])), [p(em(q, t('x')))]);
  assert.deepEqual(back(t("x'", ['bold', 'italic'])), [p(strong(em(t('x'), q)))]);
  // A bold's opener before a lone ' needs nothing: '''' reads as ''' and a '.
  assert.equal(toMoinMoin([p(t("'x", ['bold']))]), "''''x'''\n");
  assert.deepEqual(back(t("'x", ['bold'])), [p(strong(t("'x")))]);
  assert.deepEqual(back(t("it's", ['bold'])), [p(strong(t("it's")))]);
  // A ' in the text beside the mark.
  assert.deepEqual(back(t("a'"), t('b', ['bold'])), [p(t('a'), q, strong(t('b')))]);
  assert.deepEqual(back(t('b', ['bold']), t("'s")), [p(strong(t('b')), q, t('s'))]);
  assert.deepEqual(back(t("a'"), t('b', ['italic'])), [p(t('a'), q, em(t('b')))]);
  assert.deepEqual(back(t('b', ['italic']), t("'s"), t('c', ['bold'])), [p(em(t('b')), q, t('s'), strong(t('c')))]);
  assert.deepEqual(back(t("'"), t('b', ['bold']), t("'")), [p(q, strong(t('b')), q)]);
});

test("a long run of marks and words side by side writes in linear time: the ' check beside a closer looks at the last piece only", () => {
  const content = [];
  for (let i = 0; i < 100_000; i++) content.push(t('b', ['bold']), t('x'));
  const out = underBudget(500, () => toMoinMoin([{ type: 'paragraph', content }]));
  assert.equal(out, `${"'''b'''x".repeat(100_000)}\n`);
  assert.equal(toMoinMoin([p(t('b', ['bold']), t("'x"), t('c', ['italic']), t("'y"))]), "'''b'''{{{'}}}x''c''{{{'}}}y\n");
});

test('text split over neighbouring nodes is escaped as the importer reads it: as one text, and apart from the marks beside it', () => {
  const code = (value) => ({ type: 'code', value });
  const url = 'https://example.com/!WikiWord';
  const linked = { type: 'link', href: url, children: [t(url)] };
  // A letter before the address in another node: no address, so its ! escape is doubled and read back as one !.
  assert.equal(toMoinMoin([p(t('x'), t(url))]), 'xhttps://example.com/!!WikiWord\n');
  assert.deepEqual(back(t('x'), t(url)), [p(t(`x${url}`))]);
  // A lone _ before the __ that opens an underline is wrapped, so the opener stays two and the address keeps its start.
  assert.equal(toMoinMoin([p(t('a_'), t(url, ['underline']))]), 'a{{{_}}}__https://example.com/!WikiWord__\n');
  assert.deepEqual(back(t('a_'), t(url, ['underline'])), [p(t('a'), code('_'), { type: 'underline', children: [linked] })]);
  // An underline left off (its words hold __) is text, escaped with the address after it.
  assert.deepEqual(back(t('__x', ['underline']), t(url)), [p(code('__'), t(`x${url}`))]);
  // Likewise a lone , before a sub, two nodes that make one CamelCase word, and an address that would run on into a mark.
  assert.deepEqual(back(t('a,'), t('x', ['sub'])), [p(t('a'), code(','), t('x', ['sub']))]);
  assert.deepEqual(back(t('Wiki'), t('Word')), [p(t('WikiWord'))]);
  assert.equal(toMoinMoin([p(t('Wiki'), t('Word'))]), '!WikiWord\n');
  assert.deepEqual(back(t('https://example.com/a'), t('!WikiWord', ['underline'])), [p({ type: 'link', href: 'https://example.com/', children: [t('https://example.com/')] }, code('a'), { type: 'underline', children: [t('!WikiWord')] })]);
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toMoinMoin(structuredClone(GUIDE)), toMoinMoin(structuredClone(GUIDE)));
});

test('a long run of - writes in linear time: the --( of a strike is looked for once a run, from its first - or a ~- before it', () => {
  const dashes = '-'.repeat(100_000);
  const write = (value) => toMoinMoin([p(t(value))]);
  // A run of - that ends in no ( is text as written; its first - is wrapped only where a line opening ---- would be a rule.
  assert.equal(underBudget(100, () => write(dashes)), `{{{-}}}${dashes.slice(1)}\n`);
  assert.equal(underBudget(100, () => write(`a ${dashes} b`)), `a ${dashes} b\n`);
  // One that ends in a ( would open a strike, so it is wrapped whole, from its first - to the (.
  assert.equal(underBudget(100, () => write(`a ${dashes}( b`)), `a {{{${dashes}(}}} b\n`);
  // A ~ before the run joins it as ~-, and the --( after that ~- is the same wrapped run.
  assert.equal(underBudget(100, () => write(`a ~${dashes}( b`)), `a {{{~${dashes}(}}} b\n`);
  // A ~ after it: only the -~ at its end is markup.
  assert.equal(underBudget(100, () => write(`a ${dashes}~ b`)), `a ${dashes.slice(1)}{{{-~}}} b\n`);
  // A ) before it: )-- closes a strike, so the run is wrapped with the ) and the ( after it is text.
  assert.equal(underBudget(100, () => write(`a )${dashes}( b`)), `a {{{)${dashes}}}}( b\n`);
  // Short runs read back as written.
  const code = (value) => ({ type: 'code', value });
  for (const [value, written, read] of [
    ['a --- b', 'a --- b\n', [t('a --- b')]],
    ['a ---( b', 'a {{{---(}}} b\n', [t('a '), code('---('), t(' b')]],
    ['a ~---( b', 'a {{{~---(}}} b\n', [t('a '), code('~---('), t(' b')]],
    ['a -~--( b', 'a {{{-~--(}}} b\n', [t('a '), code('-~--('), t(' b')]],
    ['x---(y)---z', 'x{{{---(}}}y{{{)---}}}z\n', [t('x'), code('---('), t('y'), code(')---'), t('z')]],
  ]) {
    assert.equal(write(value), written, value);
    assert.deepEqual(fromMoinMoin(written).doc.blocks, [p(...read)], value);
  }
});
