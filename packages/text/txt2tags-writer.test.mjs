// toTxt2tags writes a doc as txt2tags markup (.t2t): the three header lines (title, author, date), = to
// ===== headings with [anchor], **bold** //italic// __underline__ --strike-- ``mono``, [words address]
// links, [src] images, - + and : lists nested by indent and closed by an empty item, | rows with || on the
// head row, ``` code, tab-indented quotes and callouts and 20 dashes for a divider. Doc text goes through
// one escape, so txt2tags marks in it stay text in "" raw marks, and { } < > stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromTxt2tags } from './txt2tags-import.js';
import { keeps, toTxt2tags, writer } from './writers/txt2tags.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, text, id) => ({ type: 'heading', level, content: [t(text)], ...(id ? { id } : {}) });
const a = (href) => [{ type: 'link', href }];

const GUIDE = {
  title: 'Field guide',
  meta: { author: 'A. Walker', date: '2026-12-06' },
  blocks: [
    h(1, 'Setup', 'setup'),
    p(t('Bring '), t('water', ['strong']), t(', '), t('cold', ['em']), t(', '), t('wet', ['underline']), t(', '), t('old', ['strike']), t(' and '), t('pd go', ['code']), t('.')),
    p(t('See '), t('the trail', a('https://example.com/trail')), t(' and '), t('the rules', a('./rules.json')), t('.')),
    { type: 'image', src: 'maps/ridge.png', alt: 'The ridge' },
    h(2, 'Packing'),
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['strong'])], children: [p(t('A pile of stones'))] }] },
    { type: 'list', task: true, items: [{ content: [t('Pack')], checked: false }, { content: [t('Map')], checked: true }] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'code', lang: 'sh', value: 'echo "{x}"\n```\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'note', title: 'Maps', content: [t('Carry two')] },
    { type: 'divider' },
  ],
};

const EXPECTED = `Field guide
A. Walker
2026-12-06

= Setup =[setup]

Bring **water**, //cold//, __wet__, --old-- and \`\`pd go\`\`.

See [the trail https://example.com/trail] and [the rules ./rules.json].

[maps/ridge.png]

//The ridge//

== Packing ==

- Food
  + bread
  + cheese
  +
- Tent
-

: Cairn
  A pile of stones
:

- ""[ ]"" Pack
- ""[X]"" Map
-

|| Item | Weight |
| Tent | 2 kg |
| Stove | 1 kg |

\`\`\`
echo "{x}"
 \`\`\`
\`\`\`

\tLeave no trace.

\t— The ranger

\t**Info — Maps**

\tCarry two

--------------------
`;

test('a doc with meta, headings with an anchor, every mark, links, an image, each list kind, a table with a head row, code, a quote, a note callout and a divider writes the expected .t2t', () => {
  assert.equal(toTxt2tags(GUIDE), EXPECTED);
  // The same twice: no state is carried from one call to the next.
  assert.equal(toTxt2tags(GUIDE), EXPECTED);
  assert.equal(writer.format.write(GUIDE), EXPECTED);
});

test('{ } < > and txt2tags marks in doc text stay text: each mark run in "" raw marks, in every place doc text goes', () => {
  const odd = 'a {b} <c> **d** [e] | f';
  const out = toTxt2tags({
    title: odd,
    meta: { author: '<script>' },
    blocks: [h(1, odd), p(t(odd)), p(t(odd, ['strong'])), p(t(odd, a('https://example.com/a b'))), { type: 'callout', tone: 'info', title: odd, content: [t(odd)] }, { type: 'table', head: [[t(odd)]], rows: [[[t(odd)]]] }],
  });
  const r = (s) => `""${s}""`;
  const escaped = `a {b} <c> ${r('**')}d${r('**')} ${r('[')}e${r(']')} ${r('|')} f`;
  // Header lines and headings are read for no marks: there the words are as written.
  for (const place of [`${odd}\n<script>\n\n\n`, `= ${odd} =\n`, `\n${escaped}\n`, `**${escaped}**`, `[${escaped} https://example.com/a%20b]`, `\t**Info — ${escaped}**`, `|| ${escaped} |\n| ${escaped} |`]) {
    assert.ok(out.includes(place), `${place}\n---\n${out}`);
  }
  // With each raw run read back, the doc's text is there as written, { } < > untouched.
  assert.ok(out.replace(/""(.*?)""/g, '$1').includes(odd), out);
  // Every mark, and a line that would open a list, a numbered title, a comment, a heading or a definition, stays text.
  assert.equal(
    toTxt2tags([p(t('//e// __f__ --g-- ``h`` \'\'k\'\' ""j""')), p(t('- not a list')), p(t('+ no')), p(t('% no')), p(t('= no =')), p(t(': no')), p(t('-word'))]),
    `\n${r('//')}e${r('//')} ${r('__')}f${r('__')} ${r('--')}g${r('--')} ${r('``')}h${r('``')} ${r("''")}k${r("''")} ${r('""')}j${r('""')}\n\n${r('-')} not a list\n\n${r('+')} no\n\n${r('%')} no\n\n${r('=')} no =\n\n${r(':')} no\n\n-word\n`,
  );
  // A mark run under a mark keeps the outer mark: --old-- struck through is --""--""old""--""--.
  assert.equal(toTxt2tags([p(t('--old--', ['strike']))]), `\n--${r('--')}old${r('--')}--\n`);
});

test('the registry row writes the body alone; keeps hold this one writer; empty blocks write nothing', () => {
  const { output } = writer.registry[0].write(GUIDE.blocks);
  assert.ok(output.startsWith('= Setup =[setup]\n'), output);
  assert.deepEqual(Object.keys(keeps), ['txt2tags']);
  assert.equal(writer.format.name, 'txt2tags');
  assert.equal(writer.format.ending, 't2t');
  assert.equal(toTxt2tags({ blocks: [h(2, ''), { type: 'list', items: [] }, { type: 'code', value: '' }, p()] }), '');
  // No title: an empty first line, which txt2tags reads as no header.
  assert.equal(toTxt2tags({ blocks: [p(t('x'))] }), '\nx\n');
  // Levels past five stay at =====; a heading inside an item is its words in bold.
  assert.equal(toTxt2tags([h(7, 'Deep'), { type: 'list', items: [{ content: [t('One')], children: [h(2, 'Inner')] }] }]), '\n===== Deep =====\n\n- One\n  **Inner**\n-\n');
  // An image address txt2tags cannot show as an image is a link, its alt as the words.
  assert.equal(toTxt2tags([{ type: 'image', src: 'https://example.com/x.png', alt: 'X' }]), '\n[X https://example.com/x.png]\n');
});

test('a mark next to one copy of its own sign keeps it: the copy goes in "" raw marks, and the doc reads back as written', () => {
  const r = (s) => `""${s}""`;
  const back = (content) => fromTxt2tags(toTxt2tags([p(...content)])).doc.blocks[0].content;
  const cases = [
    // Words that start with the mark's sign: txt2tags reads no mark whose words start with it.
    [[t('see '), t('/usr/bin', ['em'])], `see //${r('/')}usr/bin//`, [t('see '), { type: 'em', children: [t('/usr/bin')] }]],
    [[t('*a', ['strong'])], `**${r('*')}a**`, [{ type: 'strong', children: [t('*a')] }]],
    [[t('-5 degrees', ['strike'])], `--${r('-')}5 degrees--`, [{ type: 'strikethrough', children: [t('-5 degrees')] }]],
    [[t('_init', ['underline'])], `__${r('_')}init__`, [{ type: 'underline', children: [t('_init')] }]],
    [[{ type: 'strong', children: [t('*')] }], `**${r('*')}**`, [{ type: 'strong', children: [t('*')] }]],
    // The sign in the text just before or after the mark: a run of three, no mark or the wrong words.
    [[t('x*'), t('y', ['strong'])], `x${r('*')}**y**`, [t('x*'), { type: 'strong', children: [t('y')] }]],
    [[t('y', ['strong']), t('*z')], `**y**${r('*')}z`, [{ type: 'strong', children: [t('y')] }, t('*z')]],
    [[t('a', ['em']), t('/b')], `//a//${r('/')}b`, [{ type: 'em', children: [t('a')] }, t('/b')]],
    [[t('a-'), t('b', ['strike']), t('-c')], `a${r('-')}--b--${r('-')}c`, [t('a-'), { type: 'strikethrough', children: [t('b')] }, t('-c')]],
    [[t('_', ['em']), t('_u', ['underline'])], `//_//__${r('_')}u__`, [{ type: 'em', children: [t('_')] }, { type: 'underline', children: [t('_u')] }]],
  ];
  for (const [content, line, read] of cases) {
    assert.equal(toTxt2tags([p(...content)]), `\n${line}\n`);
    assert.deepEqual(back(content), read, line);
  }
  // A sign that touches no mark of its own is written as it was.
  assert.equal(toTxt2tags([p(t('a*'), t('b', ['em']), t('/c'), t('d', ['strong']))]), `\na*//b//${r('/')}c**d**\n`);
});

test('leaves side by side under one mark go in it once, and code side by side is one span, so the row reads back whole', () => {
  const back = (content) => fromTxt2tags(toTxt2tags([p(...content)])).doc.blocks[0].content;
  const cases = [
    // Each wrapped on its own, the closer and the next opener make one run of four: **a****b**.
    [[t('a', ['bold']), t('b', ['bold'])], '**ab**', [{ type: 'strong', children: [t('ab')] }]],
    [[t('a', ['italic']), t('b', ['italic'])], '//ab//', [{ type: 'em', children: [t('ab')] }]],
    [[t('a', ['strike']), t('b', ['strike'])], '--ab--', [{ type: 'strikethrough', children: [t('ab')] }]],
    [[t('a', ['underline']), t('b', ['underline'])], '__ab__', [{ type: 'underline', children: [t('ab')] }]],
    [[t('a', ['code']), t('b', ['code'])], '``ab``', [{ type: 'code', value: 'ab' }]],
    // A row that shares one mark goes in it once, the other marks inside.
    [[t('a', ['strike']), t('b', ['italic', 'strike'])], '--a//b//--', [{ type: 'strikethrough', children: [t('a'), { type: 'em', children: [t('b')] }] }]],
    [[t('a', ['italic', 'code']), t('b', ['italic'])], '//``a``b//', [{ type: 'em', children: [{ type: 'code', value: 'a' }, t('b')] }]],
    [[t('a', ['bold']), t('b', ['bold', 'italic']), t('c', ['italic'])], '**a//b//**//c//', [{ type: 'strong', children: [t('a'), { type: 'em', children: [t('b')] }] }, { type: 'em', children: [t('c')] }]],
    [[t('a', ['bold', ...a('https://x.io/a')]), t('b', ['bold'])], '**[a https://x.io/a]b**', [{ type: 'strong', children: [{ type: 'link', href: 'https://x.io/a', children: [t('a')] }, t('b')] }]],
  ];
  for (const [content, line, read] of cases) {
    assert.equal(toTxt2tags([p(...content)]), `\n${line}\n`);
    assert.deepEqual(back(content), read, line);
  }
  // A lone leaf, or leaves that share no mark, are written as before.
  assert.equal(toTxt2tags([p(t('a', ['bold']), t(' and '), t('b', ['bold']))]), '\n**a** and **b**\n');
  assert.equal(toTxt2tags([p(t('a', ['bold']), t('b', ['italic']))]), '\n**a**//b//\n');
});

test('a long row of leaves under shared marks is written in linear time', () => {
  const n = 20000;
  const row = Array.from({ length: n }, (_, i) => t('x', i % 2 ? ['bold', 'italic'] : ['bold']));
  const out = underBudget(250, () => toTxt2tags([p(...row)]));
  assert.equal(out, `\n**${'x//x//'.repeat(n / 2)}**\n`);
});

test('a row under one mark is not parted by a piece that writes nothing, a mark node, an unknown mark or a line end', () => {
  const back = (content) => fromTxt2tags(toTxt2tags([p(...content)])).doc.blocks[0].content;
  const strong = (...children) => ({ type: 'strong', children });
  const ab = [{ type: 'strong', children: [t('ab')] }];
  const cases = [
    // A piece that writes nothing, flat or nested, is left out, so the bold on each side is one run.
    [[t('a', ['bold']), t(''), t('b', ['bold'])], '**ab**', ab],
    [[t('a', ['bold']), { type: 'em', children: [strong(t(''))] }, t('b', ['bold'])], '**ab**', ab],
    // A mark node is grouped as its mark, beside another or beside a marked leaf.
    [[strong(t('a')), strong(t('b'))], '**ab**', ab],
    [[strong(t('a')), t('b', ['bold'])], '**ab**', ab],
    // A mark the writer shows no sign for parts nothing.
    [[t('a', ['bold', 'highlight']), t('b', ['bold'])], '**ab**', ab],
  ];
  for (const [content, line, read] of cases) {
    assert.equal(toTxt2tags([p(...content)]), `\n${line}\n`);
    assert.deepEqual(back(content), read, line);
  }
  // A mark that writes its own words keeps them on empty text, and is not grouped.
  assert.equal(toTxt2tags([p(t('a', ['bold']), { type: 'text', value: '', marks: [{ type: 'tag', attrs: { name: 'x' } }] }, t('b', ['bold']))]), '\n**a**#x**b**\n');
  // A link with no words writes its address, so it is no empty piece.
  assert.equal(toTxt2tags([p(t('', ['bold', ...a('https://x.io/a')]), t('b', ['bold']))]), '\n**[https:""//""x.io/a https://x.io/a]b**\n');
  // A line end stays outside the marks: no mark spans a line it did not before.
  assert.equal(toTxt2tags([p(t('a\n', ['bold']), t('b', ['bold']))]), '\n**a**\n**b**\n');
});

test('a long row of mark nodes and empty pieces under one mark is written in linear time', () => {
  const n = 20000;
  const row = Array.from({ length: n }, (_, i) => (i % 2 ? { type: 'strong', children: [{ type: 'em', children: [t('')] }, t('x')] } : t('x', ['bold'])));
  const out = underBudget(250, () => toTxt2tags([p(...row)]));
  assert.equal(out, `\n**${'x'.repeat(n)}**\n`);
});

test('empty code parts no row, words on a line end\'s line still join the row there, and a changed doc is read anew', () => {
  const ab = [{ type: 'strong', children: [t('ab')] }];
  // Empty code writes nothing, so the bold on each side is one run.
  const code = [t('a', ['bold']), { type: 'code', value: '' }, t('b', ['bold'])];
  assert.equal(toTxt2tags([p(...code)]), '\n**ab**\n');
  assert.deepEqual(fromTxt2tags(toTxt2tags([p(...code)])).doc.blocks[0].content, ab);
  // Code of only spaces is a space, so the words on each side stay apart.
  assert.equal(toTxt2tags([p(t('a', ['bold']), t('  ', ['code']), t('b', ['bold']))]), '\n**a** **b**\n');
  // A leaf holding a line end: its words on a neighbour's line join that neighbour's row, none spans the line end.
  assert.equal(toTxt2tags([p(t('a', ['bold']), t('b\n', ['bold']), t('c', ['bold']))]), '\n**ab**\n**c**\n');
  assert.equal(toTxt2tags([p(t('a', ['bold']), t('\nb', ['bold']), t('c', ['bold']))]), '\n**a**\n**bc**\n');
  assert.equal(toTxt2tags([p(t('a', ['bold']), t('x\ny\nz', ['bold']), t('c', ['bold']))]), '\n**ax**\n**y**\n**zc**\n');
  // A leaf with no neighbour of its mark is written whole, as before.
  assert.equal(toTxt2tags([p(t('a\nb', ['bold']))]), '\n**a\nb**\n');
  assert.equal(toTxt2tags([p(t('a\nb', ['bold']), t('c', ['italic']))]), '\n**a\nb**//c//\n');
  // What a node writes is read in each write: words set after one write are written by the next.
  const empty = t('');
  const doc = [p(t('a', ['bold']), empty)];
  assert.equal(toTxt2tags(doc), '\n**a**\n');
  empty.value = 'x';
  assert.equal(toTxt2tags(doc), '\n**a**x\n');
});

test('code of only spaces keeps a space: inside a span of code, and outside it beside other words', () => {
  const code = (value) => ({ type: 'code', value });
  for (const [content, line, read] of [
    [[code('npm'), code(' '), code('install')], '``npm install``', [code('npm install')]],
    [[code('npm'), code(' '), t('install')], '``npm`` install', [code('npm'), t(' install')]],
    [[t('run'), code(' '), code('npm')], 'run ``npm``', [t('run '), code('npm')]],
    [[t('a'), code(' '), t('b')], 'a b', [t('a b')]],
    [[t('a', ['bold']), t(' ', ['bold', 'code']), t('b', ['bold'])], '**a b**', [{ type: 'strong', children: [t('a b')] }]],
  ]) {
    assert.equal(toTxt2tags([p(...content)]), `\n${line}\n`);
    assert.deepEqual(fromTxt2tags(toTxt2tags([p(...content)])).doc.blocks[0].content, read, line);
  }
  assert.equal(toTxt2tags([p(code(' '))]), '');
  const n = 20000;
  const row = Array.from({ length: n }, (_, i) => code(i % 2 ? ' ' : 'x'));
  assert.equal(underBudget(250, () => toTxt2tags([p(...row, t('y'))])), `\n\`\`${Array(n / 2).fill('x').join(' ')}\`\` y\n`);
});

test('a long row of marked leaves holding line ends is written in linear time', () => {
  const n = 20000;
  const row = Array.from({ length: n }, (_, i) => t(i % 2 ? 'x\ny' : 'x', ['bold']));
  const out = underBudget(250, () => toTxt2tags([p(...row)]));
  assert.equal(out, `\n**${'xx**\n**y'.repeat(n / 2)}**\n`);
});

test('mark nodes side by side with marked or code leaves inside, and code or links holding a line end, read back whole', () => {
  const back = (content) => fromTxt2tags(toTxt2tags([p(...content)])).doc.blocks[0].content;
  const strong = (...children) => ({ type: 'strong', children });
  const cases = [
    // The leaves inside a mark node, less that mark, join the row as leaves, so their own shared mark is written once.
    [[strong(t('a', ['italic'])), strong(t('b', ['italic']))], '**//ab//**', [{ type: 'strong', children: [{ type: 'em', children: [t('ab')] }] }]],
    [[strong(t('a', ['code'])), strong(t('b', ['code']))], '**``ab``**', [{ type: 'strong', children: [{ type: 'code', value: 'ab' }] }]],
    [[strong(t('a', ['italic'])), t('b', ['bold', 'italic'])], '**//ab//**', [{ type: 'strong', children: [{ type: 'em', children: [t('ab')] }] }]],
    [[strong(t('a', ['italic']), t('b', ['code'])), t('c', ['bold'])], '**//a//``b``c**', [{ type: 'strong', children: [{ type: 'em', children: [t('a')] }, { type: 'code', value: 'b' }, t('c')] }]],
    // Code and links are written on one line, so a line end in their words parts no row.
    [[t('a\n', ['code']), t('b', ['code'])], '``a b``', [{ type: 'code', value: 'a b' }]],
    [[t('a\nb', ['bold', 'code']), t('c', ['bold'])], '**``a b``c**', [{ type: 'strong', children: [{ type: 'code', value: 'a b' }, t('c')] }]],
    [[t('a\nb', ['bold', ...a('https://x.io/a')]), t('c', ['bold'])], '**[a b https://x.io/a]c**', [{ type: 'strong', children: [{ type: 'link', href: 'https://x.io/a', children: [t('a b')] }, t('c')] }]],
  ];
  for (const [content, line, read] of cases) {
    assert.equal(toTxt2tags([p(...content)]), `\n${line}\n`);
    assert.deepEqual(back(content), read, line);
  }
});
