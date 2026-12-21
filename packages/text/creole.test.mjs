// toCreole writes a doc as WikiCreole 1.0 for wikis that take it: = headings, ** // {{{ }}} marks,
// [[address|words]] links and [[page]] for another doc, {{src|alt}} images, * and # lists nested by
// repeat, |= head cells, {{{ }}} code blocks, a callout as its bold label line, and the notes as a
// numbered list at the end. Text Creole would read as markup gets its ~ escape, and a line of code
// opening with }}} one space in, so no word becomes markup and no code ends its block early.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromCreole } from './creole-import.js';
import { toCreole } from './creole.js';
import { writer } from './writers/creole.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  blocks: [
    h(2, 'Setup'),
    p(t('Bring '), t('water', ['bold']), t(', '), t('not', ['italic']), t(' '), t('old', ['strike']), t(' maps; '), t('under', ['underline']), t(' read '), t('the wiki', link('https://example.com/wiki')), t(', see '), t('the trail', link('./trail.json')), t(', '), t('bad', link('javascript:alert(1)')), t(' and run '), t('pd go', ['code']), t('.')),
    h(4, 'Packing'),
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', task: true, items: [{ content: [t('Boots')], checked: true }, { content: [t('Map')] }] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('=1 kg')]]] },
    { type: 'code', lang: 'sh', value: 'echo "{{{"\n}}}\n  }}} done\n' },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')] },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'divider' },
    p(t('Open since 1999[1].')),
    { type: 'footnote', notes: [{ text: 'Closed in winter.' }] },
  ],
};

test('a guide with headings, marks, links, a nested list, a checklist, a table, code holding }}}, a callout, a quote, an image and a footnote writes the expected Creole', () => {
  assert.equal(
    toCreole(GUIDE),
    [
      '**Field guide**',
      '== Setup',
      'Bring **water**, //not// old maps; __under__ read [[https://example.com/wiki|the wiki]], see [[trail|the trail]], bad and run {{{pd go}}}.',
      '==== Packing',
      '* Food\n*# bread\n*# cheese\n* Tent',
      '* ☒ Boots\n* ☐ Map',
      '|=Item|=Weight|\n|Tent|2 kg|\n|Stove|~=1 kg|',
      // A line opening with }}} gets one space more, which Creole takes away: the block ends only at the last line.
      '{{{\necho "{{{"\n }}}\n   }}} done\n}}}',
      '**Warning — Storms**\n\nTurn back early',
      '“Leave no trace.”\\\\\n— The ranger',
      '{{https://example.com/map.png|The map}}',
      '----',
      'Open since 1999[1].',
      '# Closed in winter.',
    ].join('\n\n') + '\n',
  );
  // A doc whose first heading says its title writes no lead line; a link to another doc with no words of its own is [[page]].
  assert.equal(toCreole({ title: 'Setup', blocks: [h(1, 'Setup'), p(t('trail', link('trail.json#top')))] }), '= Setup\n\n[[trail]]\n');
  assert.equal(toCreole([{ type: 'equation', tex: 'x^2', display: true }, { type: 'equation', tex: 'x_{i}' }]), '{{{\nx^2\n}}}\n\n{{{x_{i}}}}\n');
  assert.equal(toCreole([p(t('a'), { type: 'hardBreak' }, t('b'))]), 'a\\\\\nb\n');
  assert.equal(toCreole([]), '');
  // render --format creole and MCP render write it through its writer file.
  assert.equal(writer.format.write(GUIDE), toCreole(GUIDE));
});

test('text holding ** // [[ {{ {{{ ~ | and \\\\ is escaped with ~, as is a line that would open a block, and an unsafe address is its words alone', () => {
  const out = toCreole([
    p(t('**not bold** //not em// [[not a link]] {{not an image}} {{{not code}}} ~ a|b back\\slash x\\\\y')),
    p(t('* not a list\n# not numbered\n= not a heading\n| not a table\n---- not a rule')),
    h(2, 'Ends with ='),
    p(t('click', link('javascript:alert(1)')), t(' '), t('top', link('#setup'))),
    p(t('a }}} b', ['code'])),
    { type: 'image', src: 'javascript:alert(2)', alt: 'Unsafe {{x}}' },
    { type: 'image', src: 'maps/a b|c.png', alt: 'Local | map' },
    p(t('see https://example.com/a//b and x'), t('*', ['bold'])),
    p(t('see https://example.com/__init__ and http://x.io/?u=http://y.io/'), t('em', ['italic'])),
  ]);
  assert.deepEqual(out.trimEnd().split('\n\n'), [
    '~*~*not bold~*~* ~/~/not em~/~/ ~[~[not a link~]~] ~{~{not an image~}~} ~{~{~{not code~}~}~} ~~ a~|b back~\\slash x~\\~\\y',
    '~* not a list\\\\\n~# not numbered\\\\\n~= not a heading\\\\\n~| not a table\\\\\n~---- not a rule',
    '== Ends with ~=',
    // Creole has no anchors: a link to a section of the doc is its words, as an unsafe one is.
    'click top',
    // Inline code holding }}}, which would end a {{{ }}} early, is ##mono## with its markup escaped.
    '##a ~}~}~} b##',
    'Unsafe ~{~{x~}~}',
    '{{maps/a%20b%7Cc.png|Local ~| map}}',
    // A web address in text stays as written, so the wiki links it; a * beside bold is escaped, and so is a
    // mark run in an address that closes after it, which the wiki would read as a mark.
    'see https://example.com/a//b and x**~***',
    'see https://example.com/~_~_init~_~_ and http://x.io/?u=http://y.io///em//',
  ]);
  assert.ok(!out.includes('javascript:'), 'no unsafe address');
  // A heading's words opening or ending with = would move its level or close it: each such = is escaped.
  assert.equal(toCreole([h(3, '= x =')]), '=== ~= x ~=\n');
});

test('a : just before a // mark is escaped, as Creole would read :// as an address and never as italics', () => {
  assert.equal(toCreole([p(t('Note:', ['italic']), t(' then'))]), '//Note~:// then\n');
  assert.equal(toCreole([p(t('see:'), t('this', ['italic']))]), 'see~://this//\n');
  // An address stays as written, and a : with a space or other words after it is as written.
  assert.equal(toCreole([p(t('see: https://example.com/'), t('x', ['italic']), t(':y'))]), 'see: https://example.com///x//:y\n');
  // A ~ before the : is escaped on its own: the : keeps its ~.
  assert.equal(toCreole([p(t('a~:', ['italic']))]), '//a~~~://\n');
});

test('an address in text keeps a mark run that closes nowhere in its block, and ends before one that closes', () => {
  // Nothing closes the // or __: the address is written whole, so the wiki links all of it.
  assert.equal(toCreole([p(t('see http://x.io/a//b and http://y.io/c__d'), t('e', ['bold']))]), 'see http://x.io/a//b and http://y.io/c__d**e**\n');
  // A // or __ after it in the block would close it: the address ends there, the rest escaped words.
  assert.equal(toCreole([p(t('see http://x.io/a//b then '), t('x', ['italic']))]), 'see http://x.io/a~/~/b then //x//\n');
  assert.equal(toCreole([p(t('see http://x.io/__init__'))]), 'see http://x.io/~_~_init~_~_\n');
  // Each block is settled on its own: the title, a heading, a list, a table and the notes.
  const out = toCreole({
    title: 'T http://x.io/^^a^^',
    blocks: [
      h(2, 'h http://x.io/,,a,,'),
      { type: 'list', items: [[t('i http://x.io/a//b')], [t('j http://x.io/a__b'), t('u', ['underline'])]] },
      { type: 'table', rows: [[[t('c http://x.io/##a##')], [t('d')]]] },
      p(t('a//b http://x.io/a//b')),
      { type: 'footnote', notes: [{ text: 'n http://x.io/__a__' }] },
    ],
  });
  assert.deepEqual(out.trimEnd().split('\n\n'), [
    '**T http://x.io/~^~^a~^~^**',
    '== h http://x.io/~,~,a~,~,',
    '* i http://x.io/a//b\n* j http://x.io/a~_~_b__u__',
    '|c http://x.io/~#~#a~#~#|d|',
    // The words' own // is escaped, so it closes nothing: the address stays whole.
    'a~/~/b http://x.io/a//b',
    '# n http://x.io/~_~_a~_~_',
  ]);
});

test('a , or ^ ending sub or sup words, or words just before a ,, or ^^, gets its ~ and reads back whole', () => {
  const para = (...content) => toCreole([p(...content)]);
  const back = (s) => fromCreole(s).doc.blocks;
  const cases = [
    // A , or ^ ending the marked words would join the closing ,, or ^^: ,,a,,, read as a then a stray ,.
    [[t('a,', ['sub'])], ',,a~,,,\n'],
    [[t('b^', ['sup'])], '^^b~^^^\n'],
    // Only a , or ^: ,,,,, has no words between its marks.
    [[t(',', ['sub'])], ',,~,,,\n'],
    [[t('^', ['sup'])], '^^~^^^\n'],
    // Words ending in , or ^ just before the mark: x,,,a,, read as x then ,a in sub.
    [[t('x,'), t('a', ['sub'])], 'x~,,,a,,\n'],
    [[t('x^'), t('b', ['sup'])], 'x~^^^b^^\n'],
    [[t('a,', ['sub']), t('b', ['sub'])], ',,a~,,,,,b,,\n'],
    // A ~ before the , is escaped on its own: the , keeps its ~.
    [[t('x~,'), t('a', ['sub'])], 'x~~~,,,a,,\n'],
    [[t('a~,', ['sub'])], ',,a~~~,,,\n'],
    // A leading , or ^, an escaped run, a closing mark before a , and a ~ before the mark need nothing more.
    [[t(',a', ['sub'])], ',,,a,,\n'],
    [[t('^b', ['sup'])], '^^^b^^\n'],
    [[t('a,,', ['sub'])], ',,a~,~,,,\n'],
    [[t('a', ['sub']), t(',x')], ',,a,,,x\n'],
    [[t('a~', ['sub'])], ',,a~~,,\n'],
  ];
  for (const [content, creole] of cases) {
    assert.equal(para(...content), creole, creole);
    assert.deepEqual(back(creole), [p(...content)], creole);
  }
  // A , or ^ on its own, or before other words, is as written.
  assert.equal(para(t('a, b^ c,')), 'a, b^ c,\n');
});

test('a 1 MB doc of Creole markup as words, headings, lists and code is written in under 1 s of CPU, every mark the words made escaped', () => {
  const evil = '**b** //i// [[javascript:x|y]] {{z.png|q}} {{{c}}} }}} ~ | \\\\ = * # ---- ';
  const blocks = [];
  for (let i = 0, size = 0; size < 1e6; i++, size += 330) {
    blocks.push(h((i % 6) + 1, `${evil}${i}`), p(t(`${evil.repeat(2)} w${i}[1]`)), { type: 'list', items: [[t(`${evil}${i}`)]] }, { type: 'code', value: `}}}\n${evil}${i}` });
  }
  blocks.push({ type: 'footnote', notes: [{ text: evil }] });
  const out = underBudget(1000, () => toCreole(blocks));
  const n = (blocks.length - 1) / 4;
  assert.equal(out.match(/^\{\{\{$/gm).length, n, 'one {{{ a code block');
  assert.equal(out.match(/^\}\}\}$/gm).length, n, 'one }}} a code block, none from the code');
  // Outside code, with each ~ escape taken out: no mark the words made.
  const read = out.replace(/^\{\{\{\n[\s\S]*?\n\}\}\}$/gm, '').replace(/~./g, '');
  assert.deepEqual(read.match(/\*\*|\/\/|\[\[|\]\]|\{\{|\}\}|\\\\|\|/g), null, 'no mark from the words');
  assert.equal(read.match(/^=+ /gm).length, n, 'one heading line a heading');
  assert.equal(read.match(/^[*#]+ /gm).length, n + 1, 'one line an item and the note');
  assert.equal(read.match(/w\d+\[1\]/g).length, n, 'each footnote marker kept as typed');
});

// The line ends after code and the = run ending a heading are found by a walk back from the end, not by
// /\n+$/ and /=+$/, which retry from each break or = of a long run that more text follows: a square.
const RUN = 100_000;
const inside = `a${'\n'.repeat(RUN)}b`;

test('code, a displayed equation, a diff or a code tab holding a long run of line ends is written in linear time', () => {
  assert.equal(underBudget(250, () => toCreole([{ type: 'code', value: `${inside}\n\n\n` }])), `{{{\n${inside}\n}}}\n`);
  assert.equal(underBudget(250, () => toCreole([{ type: 'equation', display: true, tex: inside }])), `{{{\n${inside}\n}}}\n`);
  assert.equal(underBudget(250, () => toCreole([{ type: 'diff', diff: `${inside}\n\n` }])), `{{{\n${inside}\n}}}\n`);
  assert.equal(underBudget(250, () => toCreole([{ type: 'code-tabs', tabs: [{ label: 'sh', value: `${inside}\n` }] }])), `**sh**\n\n{{{\n${inside}\n}}}\n`);
});

test('a heading holding a long run of = that more words follow is written in linear time', () => {
  const run = '='.repeat(RUN);
  assert.equal(underBudget(250, () => toCreole([h(2, `a${run}b`)])), `== a${run}b\n`);
  assert.equal(underBudget(250, () => toCreole([h(2, `${run}b`)])), `== ~${run}b\n`);
  assert.equal(underBudget(250, () => toCreole([h(2, `a ${run}`)])), `== a ${'~='.repeat(RUN)}\n`);
});

test('only the line ends after code go, and only a = opening or ending a heading gets its ~', () => {
  assert.equal(toCreole([{ type: 'code', value: '\n  x  \n\n' }]), '{{{\n\n  x  \n}}}\n');
  assert.equal(toCreole([{ type: 'code', value: 'x\r\n' }]), '{{{\nx\r\n}}}\n');
  assert.equal(toCreole([{ type: 'code', value: 'x \n' }]), '{{{\nx \n}}}\n');
  assert.equal(toCreole([{ type: 'code', value: '\n\n\n' }]), '');
  assert.equal(toCreole([h(2, '=a==b==')]), '== ~=a==b~=~=\n');
  assert.equal(toCreole([h(2, '=')]), '== ~=\n');
  assert.equal(toCreole([h(2, '===')]), '== ~=~=~=\n');
  assert.equal(toCreole([h(2, 'a=b')]), '== a=b\n');
});
