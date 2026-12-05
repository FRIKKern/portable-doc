// render --format txt2tags writes a doc as txt2tags markup (.t2t): the three header lines, = headings with
// [id], ** // __ -- `` marks, [words url] links, [src] images, - + : lists closed by an empty item, | tables
// with a || head row, ``` areas, tab-indented quotes, a callout as a quote led by its tone in bold, and a
// divider of 20 dashes. Doc text goes through one escape, so txt2tags marks in it stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toTxt2tags, writer } from './writers/txt2tags.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  meta: { author: 'A. Ranger', date: '2026-12-01' },
  blocks: [
    { type: 'heading', level: 1, id: 'setup', content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(' '), t('under', ['underline']), t(' '), t('old', ['strike']), t(' '), t('pd go', ['code']), t('; see '), t('the wiki', link('https://example.com/wiki')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 6, content: [t('Packing')] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'code', lang: 'sh', value: 'echo "**x**"\n```\ndone\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'note', title: 'Storms', content: [t('Turn back early')] },
    { type: 'divider' },
  ],
};

test('a doc with meta, an anchored heading, every mark, a link, an image, each list kind, a table, code, a quote, a note callout and a divider writes the expected .t2t', () => {
  assert.equal(
    toTxt2tags(GUIDE),
    [
      'Field guide\nA. Ranger\n2026-12-01',
      '= Setup =[setup]',
      // A refused address is its words alone.
      'Bring **water**, //cold// __under__ --old-- ``pd go``; see [the wiki https://example.com/wiki] and bad.',
      '===== Packing =====',
      '[https://example.com/map.png]\n//The map//',
      '- Food\n  + bread\n  + cheese\n  +\n- Tent\n-',
      ': Cairn\n  A pile of stones\n: Blaze\n  A painted mark\n:',
      '|| Item | Weight |\n| Tent | 2 kg |\n| Stove | 1 kg |',
      // A line of only ``` gets a space before it: the area ends only at the last line.
      '```\necho "**x**"\n ```\ndone\n```',
      '\tLeave no trace.\n\t— The ranger',
      '\t**Info — Storms**\n\tTurn back early',
      '-'.repeat(20),
    ].join('\n\n') + '\n',
  );
  // render --format txt2tags writes the same, and the registry writes the body alone.
  assert.equal(writer.format.write(GUIDE), toTxt2tags(GUIDE));
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, toTxt2tags(GUIDE).split('\n\n').slice(1).join('\n\n'));
  // No title: the first line is empty, so txt2tags reads no header.
  assert.equal(toTxt2tags({ meta: { author: 'Nobody' }, blocks: [p(t('Hi'))] }), '\n\nHi\n');
});

test('text holding { } < > and txt2tags marks stays text, through the one escape', () => {
  const out = toTxt2tags([p(t('{x} <script>alert(1)</script> **b** //i// __u__ --s-- ``m`` [l] \'\'t\'\' "" %%date |c|')), p(t('= not a title =')), p(t('- not an item')), p(t('% not a comment'))], { body: true });
  assert.equal(
    out,
    '{x} <script>alert(1)</script> ""**""b""**"" ""//""i""//"" ""__""u""__"" ""--""s""--"" ""``""m""``"" ""[""l""]"" ""\'\'""t""\'\'"" \'\'""\'\' ""%%""date ""|""c""|""\n\n' +
      '""="" not a title =\n\n""-"" not an item\n\n""%"" not a comment\n',
  );
  // { } < > are no txt2tags marks: they are written as they are, never in a '' tagged run, which txt2tags passes through unescaped.
  for (const ch of ['{x}', '<script>', '</script>']) assert.ok(out.includes(ch), `${ch} stays text`);
  assert.ok(!/''[^']*[<>{}]/.test(out), 'no < > { } in a tagged run');
  // A link's words holding a bracket are written escaped, before the bare address.
  assert.equal(toTxt2tags([p(t('a [b] <c>', link('https://example.com/a')))], { body: true }), 'a ""[""b""]"" <c> https://example.com/a\n');
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toTxt2tags(structuredClone(GUIDE)), toTxt2tags(structuredClone(GUIDE)));
});
