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
