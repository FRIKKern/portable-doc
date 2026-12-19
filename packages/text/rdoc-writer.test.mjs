// toRdoc writes a doc as Ruby RDoc markup for a README.rdoc: = headings, *bold* _italic_ +code+ on a word
// and <b> <em> <tt> on more, {words}[url] links, an image as its address on its own line, * and 1. lists
// nested by indent, [term] words, code, quotes, a callout's words and tables as verbatim text, and ---.
// Doc text outside verbatim goes through one escape, so { } < > and RDoc's marks in it stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromRdoc } from './rdoc-import.js';
import { toRdoc, writer } from './writers/rdoc.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  blocks: [
    { type: 'heading', level: 2, content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('dry socks', ['bold']), t(', '), t('cold', ['italic']), t(' '), t('cold nights', ['italic']), t(', '), t('rake', ['code']), t(' and '), t('gem install', ['code']), t('; see '), t('the trail', link('./trail.json')), t(', '), t('the wiki', link('https://example.com/wiki')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 6, content: [t('Packing')] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [{ content: [t('bread')], children: [{ type: 'list', items: [[t('rye')]] }] }, [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'code', lang: 'ruby', value: 'puts "{x}"\n\nexit\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'tip', title: 'Early', content: [t('Start at dawn')] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'divider' },
    { type: 'expandable', summary: 'More', blocks: [p(t('Hidden'))] },
  ],
};

test('a doc with headings, marks on words and runs, links, an image, nested and term lists, code, a quote, a tip callout, a table and a divider writes the expected RDoc', () => {
  const out = toRdoc(GUIDE);
  assert.equal(
    out,
    [
      '<b>Field guide</b>',
      '== Setup',
      // A mark on one word is RDoc's short form, on more its tag; an address safeUrl refuses is its words.
      'Bring *water*, <b>dry socks</b>, _cold_ <em>cold nights</em>, +rake+ and <tt>gem install</tt>; see {the trail}[link:./trail.json], {the wiki}[https://example.com/wiki] and bad.',
      '====== Packing',
      'https://example.com/map.png',
      'The map',
      '* Food\n  1. bread\n     * rye\n  2. cheese\n* Tent',
      '[Cairn] A pile of stones\n[Blaze] A painted mark',
      '  puts "{x}"',
      '  exit',
      '  Leave no trace.\n  — The ranger',
      '<b>Success — Early</b>',
      '  Start at dawn',
      '  Item  | Weight\n  ------+-------\n  Tent  | 2 kg\n  Stove | 1 kg',
      '---',
      '*More*',
      'Hidden',
    ].join('\n\n') + '\n',
  );
  // render --format rdoc writes the same; the registry writes the blocks.
  assert.equal(writer.format.write(GUIDE), out);
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, out.split('\n\n').slice(1).join('\n\n'));
  // The RDoc reader takes the headings, marks, links, image, lists and divider back.
  const back = fromRdoc(out).doc.blocks;
  assert.deepEqual(back.filter((b) => b.type === 'heading').map((b) => b.level), [2, 6]);
  assert.deepEqual(back[2].content.filter((n) => n.type !== 'text').map((n) => n.type), ['strong', 'strong', 'em', 'em', 'code', 'code', 'link', 'link']);
  assert.deepEqual(back.find((b) => b.type === 'image'), { type: 'image', src: 'https://example.com/map.png' });
  assert.equal(back.find((b) => b.type === 'list').items[0].children[0].ordered, true);
  assert.ok(back.some((b) => b.type === 'divider'));
});

test('text holding { } < > and RDoc marks stays text, through the one escape', () => {
  const out = toRdoc([p(t('{{x}} <script>alert(1)</script> a*b_c+d [e] f::g link:h \\ x')), p(t('= not a heading')), p(t('- not an item')), { type: 'heading', level: 1, content: [t('a <b> {c}')] }]);
  assert.equal(out, '\\{\\{x\\}\\} \\<script\\>alert(1)\\</script\\> a\\*b\\_c\\+d \\[e\\] f\\:\\:g \\link:h \\\\ x\n\n\\= not a heading\n\n\\- not an item\n\n= a \\<b\\> \\{c\\}\n');
  for (const ch of ['{', '}', '<', '>', '*', '_', '+', '[', ']']) assert.ok(out.split('\n').every((l) => !new RegExp(`(?<!\\\\)\\${ch}`).test(l)), `${ch} is escaped`);
  // Read back, each is the text it was.
  assert.deepEqual(fromRdoc(out).doc.blocks.map((b) => b.content.map((n) => n.value).join('')), ['{{x}} <script>alert(1)</script> a*b_c+d [e] f::g link:h \\ x', '= not a heading', '- not an item', 'a <b> {c}']);
  // Link words a } would end early put the address after them; verbatim shows code as written, each line indented.
  assert.equal(toRdoc([p(t('a {c}', link('https://example.com/a?q=<x>')))]), 'a \\{c\\} (https://example.com/a?q=%3Cx%3E)\n');
  assert.equal(toRdoc([{ type: 'code', value: '<script>{x}</script>\n= x' }]), '  <script>{x}</script>\n  = x\n');
});

test('code of more than one word reads back as the code it was, every \\ the escape put in <tt> gone', () => {
  const codes = ['a + b', 'x <y> z', 'f(*args, **kw)', 'a::b c', 'go link:x', '{a} [b]', 'snake_case x', 'C:\\dir name', 'a \\\\ b', 'say \\n now', 'x \\', 'a </tt> b', '\\+ x', 'go link::x', 'go \\link::x', 'a::link::b c'];
  for (const value of codes) {
    const out = toRdoc([p(t('Run '), t(value, ['code']), t(' now.'))]);
    assert.match(out, /^Run <tt>.*<\/tt> now\.\n$/, value);
    const { doc } = fromRdoc(out);
    assert.equal(validate(doc).ok, true, value);
    assert.deepEqual(doc.blocks[0].content, [t('Run '), { type: 'code', value }, t(' now.')], value);
  }
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toRdoc(structuredClone(GUIDE)), toRdoc(structuredClone(GUIDE)));
});

test('a paragraph holding a long run of spaces and code holding a long run of blank lines are written in linear time, each kept', () => {
  // 100,000 spaces inside a paragraph and 100,000 newlines inside code. Cutting a block's end with /\s+$/
  // tried each space of the run as a start, and cutting the code's last newlines with /\n+$/ each newline.
  const spaces = ' '.repeat(100_000);
  const newlines = '\n'.repeat(100_000);
  const out = underBudget(250, () => toRdoc([p(t(`a${spaces}b`)), { type: 'code', lang: 'ruby', value: `first${newlines}last\n\n` }]));
  assert.equal(out, `a${spaces}b\n\n  first${newlines}  last\n`);
});

test('a web address in text next to an escaped mark reads back as the address alone, its escape no part of it', () => {
  const read = (s) => fromRdoc(toRdoc([p(t(s))])).doc.blocks[0].content;
  const web = (href, before = '', after = '') => [...(before ? [t(before)] : []), { type: 'link', href, children: [t(href)] }, ...(after ? [t(after)] : [])];
  assert.equal(toRdoc([p(t('<https://example.com/a>'))]), '\\<https://example.com/a\\>\n');
  assert.deepEqual(read('<https://example.com/a>'), web('https://example.com/a', '<', '>'));
  assert.deepEqual(read('see https://example.com/b] now'), web('https://example.com/b', 'see ', '] now'));
  assert.deepEqual(read('https://example.com/c{x}'), web('https://example.com/c', '', '{x}'));
  // Written by hand, a link: address ends before its \ too.
  assert.deepEqual(fromRdoc('link:doc/a.rdoc\\] x\n').doc.blocks[0].content, [{ type: 'link', href: './doc/a.rdoc', children: [t('doc/a.rdoc')] }, t('] x')]);
});

// *word* _word_ +word+ open and close only with no letter or digit beside them, so one glued to a word is its tag.
test('a one-word bold, italic or code beside a letter or digit is written as its tag, so it reads back marked', () => {
  const cases = [
    [[t('a'), t('b', ['bold'])], 'a<b>b</b>'],
    [[t('b', ['italic']), t('c')], '<em>b</em>c'],
    [[t('x'), t('y', ['code']), t('2')], 'x<tt>y</tt>2'],
    [[t('é'), t('a_b', ['code'])], 'é<tt>a\\_b</tt>'],
    [[t('a'), t('-', ['code'])], 'a<tt>-</tt>'],
    [[t('1'), t('b', ['bold']), t('c', ['italic'])], '1<b>b</b>_c_'],
    [[t('a', ['bold']), t('b', ['italic'])], '*a*_b_'],
    [[t('w '), t('b', ['bold']), t(' z')], 'w *b* z'],
    [[t('('), t('b', ['bold']), t('.')], '(*b*.'],
    [[t('a'), t(' b', ['bold']), t('c')], 'a <b>b</b>c'],
    [[t('a'), t('b ', ['bold']), t('c')], 'a<b>b</b> c'],
    [[t('a'), { type: 'strong', children: [t('b')] }], 'a<b>b</b>'],
    [[t('a'), t(''), t(''), t('b', ['bold'])], 'a<b>b</b>'],
    // A letter past U+FFFF, two UTF-16 units, is a letter on either side.
    [[t('b', ['bold']), t('\u{10400}')], '<b>b</b>\u{10400}'],
    [[t('\u{10400}'), t('b', ['bold'])], '\u{10400}<b>b</b>'],
    [[t('x\u{10400}'), t('b', ['italic']), t('\u{1D7CE}y')], 'x\u{10400}<em>b</em>\u{1D7CE}y'],
  ];
  for (const [content, want] of cases) {
    const out = toRdoc([p(...content)]);
    assert.equal(out, `${want}\n`, JSON.stringify(content));
    const back = fromRdoc(out).doc.blocks;
    assert.equal(back.length, 1, out);
    const runs = [];
    const walk = (nodes, marks) => {
      for (const n of nodes) {
        if (n.type === 'text') runs.push([n.value, marks]);
        else if (n.type === 'code') runs.push([n.value, [...marks, 'code']]);
        else walk(n.children, [...marks, n.type === 'strong' ? 'bold' : 'italic']);
      }
    };
    walk(back[0].content, []);
    const flat = (pairs) => pairs.reduce((o, [v, m]) => (o.length && o.at(-1)[1].join() === m.join() ? (o.at(-1)[0] += v, o) : [...o, [v, m]]), []);
    // A mark's edge spaces are written outside it, as toRdoc keeps them.
    const edges = ([v, m]) => (m.length ? [[v.slice(0, v.length - v.trimStart().length), []], [v.trim(), m], [v.slice(v.trimEnd().length), []]] : [[v, m]]);
    const expected = flat(content.flatMap((n) => (n.type === 'strong' ? n.children.map((k) => [k.value, ['bold']]) : [[n.value, n.marks ?? []]])).flatMap(edges).filter(([v]) => v !== ''));
    assert.deepEqual(flat(runs), expected, out);
  }
});

test('marks glued to words, many of them with empty runs between, are written in linear time', () => {
  const n = 20_000;
  const content = [];
  for (let i = 0; i < n; i++) content.push(t('a'), t(''), t(''), t('b', ['bold']));
  const out = underBudget(120, () => toRdoc([p(...content)]));
  assert.equal(out, `${'a<b>b</b>'.repeat(n)}\n`);
});
