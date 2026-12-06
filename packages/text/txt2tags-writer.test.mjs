// toTxt2tags writes a doc as txt2tags markup (.t2t): the three header lines, = headings with [anchor],
// **bold** //italic// __underline__ --strike-- ``mono``, [words url] links, [src] images, - + and : lists
// closed by an empty item, | tables with || on the head row, ``` code, tab-indented quotes and callouts and
// a 20-dash divider. Doc text goes through one escape, so { } < > and txt2tags marks in it stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keeps, toTxt2tags, writer } from './writers/txt2tags.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  meta: { author: ['Ada Lovelace', 'Kari Nordmann'], date: '2026-03-01' },
  blocks: [
    { type: 'heading', level: 1, id: 'setup', content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('dry socks', ['italic']), t(', '), t('rope', ['underline']), t(', '), t('old map', ['strike']), t(', '), t('rake', ['code']), t('; see '), t('the wiki', link('https://example.com/wiki')), t(', '), t('the trail', link('./trail.json')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 6, content: [t('Packing')] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [{ content: [t('bread')], children: [{ type: 'list', items: [[t('rye')]] }] }, [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'code', lang: 'sh', value: 'echo "{x}" --flag\n\nexit\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'note', content: [t('Start at dawn')] },
    { type: 'divider' },
  ],
};

test('a doc with meta, an anchored heading, every mark, links, an image, each list kind, a table, code, a quote, a note callout and a divider writes the expected .t2t', () => {
  const out = toTxt2tags(GUIDE);
  assert.equal(
    out,
    [
      // The header: title, authors, date; then the body after a blank line.
      'Field guide\nAda Lovelace, Kari Nordmann\n2026-03-01',
      '= Setup =[setup]',
      // An address safeUrl refuses is its words alone.
      'Bring **water**, //dry socks//, __rope__, --old map--, ``rake``; see [the wiki https://example.com/wiki], [the trail ./trail.json] and bad.',
      // txt2tags has five levels: a level 6 heading is a level 5 one.
      '===== Packing =====',
      '[https://example.com/map.png]',
      'The map',
      // Nested by indent, each list closed by an empty item.
      '- Food\n  + bread\n    - rye\n    -\n  + cheese\n  +\n- Tent\n-',
      ': Cairn\nA pile of stones\n: Blaze\nA painted mark\n:',
      '|| Item | Weight |\n| Tent | 2 kg |\n| Stove | 1 kg |',
      '```\necho "{x}" --flag\n\nexit\n```',
      '\tLeave no trace.\n\t— The ranger',
      '\t**Info**\n\tStart at dawn',
      '-'.repeat(20),
    ].join('\n\n') + '\n',
  );
  // render --format txt2tags writes the same; the registry writes the blocks under an empty first line.
  assert.equal(writer.format.write(GUIDE), out);
  assert.equal(writer.format.ending, 't2t');
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, `\n${out.split('\n\n').slice(1).join('\n\n')}`);
  // A doc with no title starts with an empty line, so txt2tags reads no header; a doc with nothing writes nothing.
  assert.equal(toTxt2tags({ blocks: [p(t('x'))] }), '\nx\n');
  assert.equal(toTxt2tags({ title: 'T', blocks: [] }), 'T\n\n\n');
  assert.equal(toTxt2tags([]), '');
  // An id txt2tags cannot hold as a label is left off.
  assert.equal(toTxt2tags([{ type: 'heading', level: 2, id: 'a b', content: [t('A')] }]), '\n== A ==\n');
});

test('text holding { } < > and txt2tags marks stays text, through the one escape', () => {
  const out = toTxt2tags([
    p(t('{{x}} <script>alert(1)</script> a**b //c d__e f--g ``h [i] j|k %%date \'\'raw\'\'')),
    p(t('= not a heading =')),
    p(t('- not an item')),
    p(t('% not a comment')),
    p(t('+ no')),
    p(t(': no')),
    { type: 'heading', level: 2, content: [t('a <b> {c}')] },
  ]);
  assert.equal(
    out,
    '\n{{x}} <script>alert(1)</script> ""a**b"" ""//c"" ""d__e"" ""f--g"" ""``h"" ""[i]"" ""j|k"" ""%%date"" ""\'\'raw\'\'""' +
      '\n\n""="" not a heading =\n\n""-"" not an item\n\n""%"" not a comment\n\n""+"" no\n\n"":"" no\n\n== a <b> {c} ==\n',
  );
  // { } < > are left for txt2tags to escape for its target: never inside a tagged '' mark, which passes text through.
  for (const line of out.split('\n')) assert.ok(!line.replace(/""\S+?""(?=\s|$)/g, '').includes("''"), line);
  // Code shows as written; code holding a ``` line of its own is ``` lines, so it cannot end the area early.
  assert.equal(toTxt2tags([{ type: 'code', value: '<b>{x}</b>\n```\nend' }]), '\n``` <b>{x}</b>\n``` ```\n``` end\n');
  assert.equal(toTxt2tags([{ type: 'code', value: '<b>{x}</b>' }]), '\n```\n<b>{x}</b>\n```\n');
});

test('the same doc writes the same bytes twice, and keeps declares its losses', () => {
  assert.equal(toTxt2tags(structuredClone(GUIDE)), toTxt2tags(structuredClone(GUIDE)));
  assert.deepEqual(Object.keys(keeps), [writer.registry[0].name]);
});
