// toBBCode writes a doc as BBCode for phpBB, vBulletin, Steam and game forums: headings as [size=]
// and [b] (Steam's [h1] to [h3]), [list] and [list=1] ([olist]) with nested [*] items, [quote],
// [code], a table as aligned text in [code] (Steam's [table]), [url=] and [img] for web addresses
// only, and the notes as a numbered list at the end. A [ of the doc's text that could open a tag
// gets a zero-width space after it, so no word becomes a tag.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toBBCode } from './index.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];
const Z = '\u200b';

const GUIDE = {
  title: 'Raid guide',
  blocks: [
    h(2, 'Gear'),
    p(t('Bring '), t('potions', ['bold']), t(', '), t('not', ['italic']), t(' '), t('old', ['strike']), t(' ones; read '), t('the wiki', link('https://example.com/wiki')), t(', mail '), t('us', link('mailto:raid@example.com')), t(' and type '), t('/join', ['code']), t('.')),
    h(4, 'Roles'),
    { type: 'list', ordered: true, items: [{ content: [t('Tank')], children: [{ type: 'list', items: [[t('shield')], [t('taunt')]] }] }, [t('Heal')]] },
    { type: 'list', task: true, items: [{ content: [t('Repair')], checked: true }, { content: [t('Buff')] }] },
    { type: 'blockquote', content: [t('Stay together.')], cite: 'The leader' },
    { type: 'callout', tone: 'warning', title: 'Boss enrages', content: [t('Burn fast')] },
    { type: 'code', lang: 'lua', value: 'cast("heal")\nend\n' },
    { type: 'table', head: [[t('Class')], [t('Role')]], rows: [[[t('Priest')], [t('healer')]], [[t('Warrior')], [t('tank', ['bold'])]]] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'divider' },
    p(t('Patched in 1.2[1].')),
    { type: 'footnote', notes: [{ text: 'Since the winter patch.' }] },
  ],
};
// What both flavours write alike.
const PROSE = (s) => `Bring [b]potions[/b], [i]not[/i] [${s}]old[/${s}] ones; read [url=https://example.com/wiki]the wiki[/url], mail us (mailto:raid@example.com) and type [code]/join[/code].`;
const QUOTES = ['[quote]\nStay together.\n— The leader\n[/quote]', '[quote]\n[b]Warning — Boss enrages[/b]\nBurn fast\n[/quote]', '[code]cast("heal")\nend[/code]'];
const IMAGE = '[img]https://example.com/map.png[/img]\n[i]The map[/i]';

test('a guide with headings, a nested list, a checklist, a quote, a callout, code, a table, links, an image and a footnote writes the expected BBCode for phpBB', () => {
  assert.equal(
    toBBCode(GUIDE),
    [
      '[size=200][b]Raid guide[/b][/size]',
      '[size=150][b]Gear[/b][/size]',
      PROSE('s'),
      '[b]Roles[/b]',
      '[list=1]\n[*]Tank\n[list]\n[*]shield\n[*]taunt\n[/list]\n[*]Heal\n[/list]',
      '[list]\n[*]☒ Repair\n[*]☐ Buff\n[/list]',
      ...QUOTES,
      '[code]Class   | Role\n--------+-------\nPriest  | healer\nWarrior | tank[/code]',
      IMAGE,
      '────────',
      'Patched in 1.2[1].',
      '[list=1]\n[*]Since the winter patch.\n[/list]',
    ].join('\n\n') + '\n',
  );
});

test('the steam flavour writes [h1] to [h3], [strike], [olist], [table] and [hr]', () => {
  assert.equal(
    toBBCode(GUIDE, { flavor: 'steam' }),
    [
      '[h1]Raid guide[/h1]',
      '[h2]Gear[/h2]',
      PROSE('strike'),
      '[b]Roles[/b]',
      '[olist]\n[*]Tank\n[list]\n[*]shield\n[*]taunt\n[/list]\n[*]Heal\n[/olist]',
      '[list]\n[*]☒ Repair\n[*]☐ Buff\n[/list]',
      ...QUOTES,
      '[table]\n[tr][th]Class[/th][th]Role[/th][/tr]\n[tr][td]Priest[/td][td]healer[/td][/tr]\n[tr][td]Warrior[/td][td][b]tank[/b][/td][/tr]\n[/table]',
      IMAGE,
      '[hr][/hr]',
      'Patched in 1.2[1].',
      '[olist]\n[*]Since the winter patch.\n[/olist]',
    ].join('\n\n') + '\n',
  );
  assert.throws(() => toBBCode(GUIDE, { flavor: 'xenforo' }), /flavor must be 'phpbb' or 'steam'/);
});

test('text holding [b] and [url=javascript:x] is escaped, and an unsafe link or image is its words alone', () => {
  const out = toBBCode([
    p(t('[b]bold?[/b] [url=javascript:x]y[/url] [*] [1]')),
    p(t('click', link('javascript:alert(1)'))),
    { type: 'table', head: [[t('[td]')]], rows: [[[t('a [/code] b')]]] },
    { type: 'code', value: 'x = a[0]\n[/code][url=javascript:x]y[/url]' },
    { type: 'image', src: 'javascript:alert(2)', alt: 'Unsafe [img]' },
    { type: 'image', src: 'maps/raid.png', alt: 'Local map' },
  ]);
  const [text, linked, table, code, unsafe, local] = out.trimEnd().split('\n\n');
  assert.equal(text, `[${Z}b]bold?[${Z}/b] [${Z}url=javascript:x]y[${Z}/url] [${Z}*] [1]`);
  assert.equal(linked, 'click');
  assert.equal(table, `[code][${Z}td]\n-----------\na [${Z}/code] b[/code]`);
  // Code is as written but for the [/code that would end it early.
  assert.equal(code, `[code]x = a[0]\n[${Z}/code][url=javascript:x]y[/url][/code]`);
  assert.equal(unsafe, `Unsafe [${Z}img]`);
  assert.equal(local, 'Local map (maps/raid.png)');
  assert.ok(!out.includes('javascript:alert'), 'no unsafe address');
});

test('a 2 MB doc of tags as words, headings, lists, code and footnote markers is written in under 1 s of CPU', () => {
  const evil = '[b]x[/b] [url=javascript:x]y[/url] [img]z[/img] [*] [/list] [/code] [quote] ';
  const blocks = [];
  for (let i = 0, size = 0; size < 2e6; i++, size += 300) {
    blocks.push(h((i % 6) + 1, `${evil}${i}`), p(t(`${evil.repeat(2)} w${i}[1]`)), { type: 'list', items: [[t(`${evil}${i}`)]] }, { type: 'code', value: `${evil}${i}` });
  }
  blocks.push({ type: 'footnote', notes: [{ text: evil }] });
  const out = underBudget(1000, () => toBBCode(blocks));
  const n = (blocks.length - 1) / 4;
  assert.equal(out.match(/\[\/code\]/g).length, n, 'one [/code] a code block, none from the code');
  // Outside code, where a forum reads tags: only the ones the writer made.
  const read = out.replace(/\[code\][\s\S]*?\[\/code\]/g, '');
  assert.equal(read.match(/\[b\]/g).length, n, 'one [b] a heading, none from the words');
  assert.equal(read.match(/\[\*\]/g).length, n + 1, 'one [*] an item and the note');
  assert.equal(read.match(/w\d+\[1\]/g).length, n, 'each footnote marker kept as typed');
  assert.ok(!/\[(?:url|img|quote|\/list)/.test(read.replace(/^\[\/list\]$/gm, '')), 'no tag the words made');
});

test('code, a diff or a displayed equation holding a long run of blank lines is written in linear time, each line kept', () => {
  // 100,000 newlines between two lines. Cutting the last newlines with /\n+$/ tried each one as a start.
  const run = '\n'.repeat(100_000);
  const value = `first${run}last\n\n`;
  const blocks = [{ type: 'code', lang: 'text', value }, { type: 'diff', file: 'a.txt', diff: value }, { type: 'equation', display: true, tex: `x${run}y` }];
  const out = underBudget(250, () => toBBCode(blocks));
  assert.equal(out, `[code]first${run}last[/code]\n\na.txt\n\n[code]first${run}last[/code]\n\n[code]x${run}y[/code]\n`);
});

// A run's marks wrap it in one pass. Each mark used to trim the whole run again, so a long run under many
// marks took their product: 50,000 spaces under 50,000 marks took seconds.
const RUN = 50_000;
test('a long run under many marks is written in linear time, each tag round the words and the spaces outside', () => {
  const lead = ' '.repeat(RUN);
  const run = (value) => [p(t(value, Array(RUN).fill('bold')))];
  assert.equal(underBudget(250, () => toBBCode(run(`${lead}x `))), `${Z}${'[b]'.repeat(RUN)}x${'[/b]'.repeat(RUN)}\n`);
  assert.equal(underBudget(250, () => toBBCode([p(t(`a${lead}b`, Array(RUN).fill('italic')))], { flavor: 'steam' })), `${'[i]'.repeat(RUN)}a${lead}b${'[/i]'.repeat(RUN)}\n`);
  assert.equal(underBudget(250, () => toBBCode(run(`${lead}\t${lead}`))), '');
  // In a phpBB table the grid is in [code], so a cell's marks write no tags.
  assert.equal(underBudget(250, () => toBBCode([{ type: 'table', rows: [[[t(`${lead}x${lead}`, Array(RUN).fill('bold'))]]] }])), '[code]x[/code]\n');
});

test('marks on one run nest as written: the first outermost, the white space round the words outside them all', () => {
  const marked = [p(t('a'), t(' \t b c\u00a0', ['bold', 'italic', 'strike', { type: 'underline' }]), t('z'))];
  assert.equal(toBBCode(marked), 'a \t [b][i][s][u]b c[/u][/s][/i][/b]\u00a0z\n');
  assert.equal(toBBCode(marked, { flavor: 'steam' }), 'a \t [b][i][strike][u]b c[/u][/strike][/i][/b]\u00a0z\n');
  assert.equal(toBBCode([p(t('see '), t(' docs ', ['italic', { type: 'link', attrs: { href: 'https://example.com' } }, 'bold']))]), 'see  [url=https://example.com][i][b]docs[/b][/i][/url]\n');
  assert.equal(toBBCode([p(t('a'), t(' \n ', ['bold', 'italic']), t('b'))]), 'a\nb\n');
  assert.equal(toBBCode([p(t('x'), t('😀\ud83d', ['bold', 'underline']), t('y'))]), 'x[b][u]😀\ud83d[/u][/b]y\n');
});

// Inline content is joined once. Each strong or em node used to trim and copy all it held, so words deep
// in nested nodes took the depth times their length: 2,000,000 spaces under 490 nodes took a second.
const DEEP = 490;
test('words deep in nested strong, em and link nodes are written in linear time, the tags round the words', () => {
  const lead = ' '.repeat(2_000_000);
  let nest = t(`${lead}x${lead}`);
  for (let i = 0; i < DEEP; i++) nest = { type: i % 2 ? 'strong' : 'em', children: [nest] };
  const tags = Array.from({ length: DEEP }, (_, i) => (i % 2 ? 'b' : 'i'));
  const open = tags.map((tag) => `[${tag}]`).reverse().join('');
  const close = tags.map((tag) => `[/${tag}]`).join('');
  // All in bold, so the zero-width space that keeps it from reading as a heading goes before it.
  assert.equal(underBudget(250, () => toBBCode([p(nest)])), `${Z}${open}x${close}\n`);
  const linked = [p({ type: 'link', href: 'https://example.com', children: [nest] })];
  assert.equal(underBudget(250, () => toBBCode(linked)), `[url=https://example.com]${open}x${close}[/url]\n`);
});

test('nested nodes put each tag round the words they hold, the white space outside, a link round its own', () => {
  const nested = [p(t('a'), { type: 'strong', children: [t(' '), { type: 'em', children: [t(' b ')] }, { type: 'em', children: [t('  ')] }, t(' c\t')] }, t('z'))];
  assert.equal(toBBCode(nested), 'a  [b][i]b[/i]    c[/b]\tz\n');
  const links = [
    p(
      { type: 'em', children: [{ type: 'link', href: 'https://example.com/a b', children: [t(' '), { type: 'strong', children: [t(' go ')] }, t(' ')] }] },
      t('|'),
      { type: 'link', href: 'mailto:a@example.com', children: [{ type: 'strong', children: [t(' mailto:a@example.com ')] }] },
      t('|'),
      { type: 'link', href: '/p', children: [{ type: 'strong', children: [t(' see ')] }] },
      t('|'),
      { type: 'link', href: 'https://example.com', children: [t('  ')] },
      t('|'),
      { type: 'link', href: '/p', children: [t('  /p'), t(' ')] },
    ),
  ];
  assert.equal(toBBCode(links), '[i][url=https://example.com/a%20b][b]go[/b][/url][/i]  | [b]mailto:a@example.com[/b]  (mailto:a@example.com)| [b]see[/b]  (/p)|[url]https://example.com[/url]|/p\n');
});

// A keyed table's columns may share a key, so a row holds one value in each of them. Each cell value is
// written once: writing it again per column took the value's length times the column count.
const COLUMNS = 50_000;
test('a keyed table of many columns sharing a key and one long value is written in linear time', () => {
  const columns = Array.from({ length: COLUMNS }, () => ({ key: 'x', text: 'X' }));
  const doc = [{ type: 'table', columns, rows: [{ x: ' '.repeat(COLUMNS) }, { x: `a${' '.repeat(COLUMNS)}b` }] }];
  const grid = (cell, last) => [...Array(COLUMNS - 1).fill(cell), last].join(' | ').trimEnd();
  const phpbb = ['[code]' + grid('X  ', 'X'), Array(COLUMNS).fill('---').join('-+-'), grid('   ', ''), `${grid('a b', 'a b')}[/code]`];
  assert.equal(underBudget(250, () => toBBCode(doc)), `${phpbb.join('\n')}\n`);
  const steam = ['[table]', `[tr]${'[th]X[/th]'.repeat(COLUMNS)}[/tr]`, `[tr]${'[td][/td]'.repeat(COLUMNS)}[/tr]`, `[tr]${'[td]a b[/td]'.repeat(COLUMNS)}[/tr]`, '[/table]'];
  assert.equal(underBudget(250, () => toBBCode(doc, { flavor: 'steam' })), `${steam.join('\n')}\n`);
});

test('a cell value shared by many cells writes the same in each, its note marker too, and 0, -0 and NaN as read', () => {
  const shared = [t('a'), t('b[1]', ['bold'])];
  const doc = [{ type: 'table', head: [shared, shared], rows: [[shared, 'x', shared], { cells: [shared] }] }, { type: 'footnote', notes: [{ text: 'Seen.' }] }];
  assert.equal(toBBCode(doc), '[code]ab[1] | ab[1] |\n------+-------+------\nab[1] | x     | ab[1]\nab[1] |       |[/code]\n\n[list=1]\n[*]Seen.\n[/list]\n');
  assert.equal(toBBCode(doc, { flavor: 'steam' }), '[table]\n[tr][th]a[b]b[1][/b][/th][th]a[b]b[1][/b][/th][th][/th][/tr]\n[tr][td]a[b]b[1][/b][/td][td]x[/td][td]a[b]b[1][/b][/td][/tr]\n[tr][td]a[b]b[1][/b][/td][td][/td][td][/td][/tr]\n[/table]\n\n[olist]\n[*]Seen.\n[/olist]\n');
  const numbers = [{ type: 'table', head: [[t('a')], [t('b')], [t('c')], [t('d')], [t('e')]], rows: [[-0, 0, NaN, null, 'x'], [0, -0, 'NaN', '', 'y']] }];
  assert.equal(toBBCode(numbers), '[code]a | b | c   | d | e\n--+---+-----+---+--\n0 | 0 |     |   | x\n0 | 0 | NaN |   | y[/code]\n');
});

// A row's end is cut, so the last column is not padded: padding each row to a long last cell, only to cut
// it, took the cell's width times the row count.
const ROWS = 50_000;
test('a table whose last column holds one long cell is written in linear time, each row cut at its end', () => {
  const wide = 'w'.repeat(ROWS);
  const two = [{ type: 'table', rows: [...Array.from({ length: ROWS }, () => ['a', '']), ['a', wide]] }];
  assert.equal(underBudget(250, () => toBBCode(two)), `[code]${'a |\n'.repeat(ROWS)}a | ${wide}[/code]\n`);
  const one = [{ type: 'table', rows: [...Array.from({ length: ROWS }, () => ['']), [wide]] }];
  assert.equal(underBudget(250, () => toBBCode(one)), `[code]${'\n'.repeat(ROWS)}${wide}[/code]\n`);
  assert.equal(toBBCode([{ type: 'table', rows: [['a', ''], ['a', 'www'], ['', ''], ['bb']] }]), '[code]a  |\na  | www\n   |\nbb |[/code]\n');
  assert.equal(toBBCode([{ type: 'table', rows: [[''], ['www'], ['a']] }]), '[code]\nwww\na[/code]\n');
});
