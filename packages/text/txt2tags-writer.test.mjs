// toTxt2tags writes a doc as txt2tags markup (.t2t): the three header lines, = headings with [anchor],
// ** // __ -- and ``mono``, [words url] links, [src] images, - + and : lists closed by an empty item,
// || and | tables, ``` areas, tab-indented quotes and callouts, and 20 dashes. Doc text goes through one
// escape, so { } < > stay text and txt2tags' own marks in it are wrapped in "" raw marks.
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
    { type: 'heading', level: 2, id: 'setup', content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold nights', ['italic']), t(', '), t('mine', ['underline']), t(', '), t('old', ['strike']), t(', '), t('make', ['code']), t('; see '), t('the wiki', link('https://example.com/wiki')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 6, content: [t('Packing')] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', ordered: true, items: [[t('Pack')], [t('Walk')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'code', lang: 'sh', value: 'make all\n```\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'info', title: 'Early', content: [t('Start at dawn')] },
    { type: 'divider' },
  ],
};

const BODY = [
  '== Setup ==[setup]',
  'Bring **water**, //cold nights//, __mine__, --old--, ``make``; see [the wiki https://example.com/wiki] and bad.',
  '===== Packing =====',
  '[https://example.com/map.png]',
  'The map',
  '- Food\n  + bread\n  + cheese\n- Tent\n-',
  '+ Pack\n+ Walk\n+',
  ': Cairn\n  A pile of stones\n: Blaze\n  A painted mark\n:',
  '|| Item | Weight |\n| Tent | 2 kg |\n| Stove | 1 kg |',
  // A line that would close the area goes one space in.
  '```\nmake all\n ```\n```',
  '\tLeave no trace.\n\t— The ranger',
  '\t**Info — Early**\n\tStart at dawn',
  '--------------------',
];

test('a doc with meta, an anchored heading, every mark, a link, an image, each list kind, a table, code, a quote, a note callout and a divider writes the expected txt2tags', () => {
  const out = toTxt2tags(GUIDE);
  assert.equal(out, `Field guide\nAda Lovelace, Kari Nordmann\n2026-03-01\n\n${BODY.join('\n\n')}\n`);
  // render --format txt2tags writes the same; the registry writes the body alone.
  assert.equal(writer.format.write(GUIDE), out);
  assert.equal(writer.format.ending, 't2t');
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, `${BODY.join('\n\n')}\n`);
  // No title: the first line is empty, so txt2tags reads no header.
  assert.equal(toTxt2tags([p(t('Hi'))]), '\n\nHi\n');
  assert.equal(toTxt2tags({ title: 'Only', blocks: [] }), 'Only\n\n\n');
  // An id txt2tags cannot take as a label is left off.
  assert.equal(toTxt2tags([{ type: 'heading', level: 1, id: 'a b', content: [t('A')] }], { body: true }), '= A =\n');
});

test('text holding { } < > stays text, and txt2tags marks in it go through the one escape', () => {
  const out = toTxt2tags([p(t('{{x}} <script>alert(1)</script> a**b //c __d --e ``f [g] %%date')), p(t('= not a heading')), p(t('- not an item')), p(t('% not a comment')), p(t('| not a table')), { type: 'heading', level: 1, content: [t('a <b> {c} ==')] }], { body: true });
  assert.equal(out, [
    '{{x}} <script>alert(1)</script> a""**""b ""//""c ""__""d ""--""e ""``""f ""[""g""]"" ""%%""date',
    '""="" not a heading',
    '""-"" not an item',
    '""%"" not a comment',
    '""|"" not a table',
    '= a <b> {c} ""=="" =',
  ].join('\n\n') + '\n');
  for (const ch of ['{', '}', '<', '>']) assert.ok(out.includes(ch), `${ch} stays as written`);
  // '' (tagged, passed to the target as is) and "" (raw) in doc text never pair: a zero-width space parts them.
  const quoted = toTxt2tags([p(t("''<b>x</b>'' and \"\"y\"\""))], { body: true });
  assert.ok(!quoted.includes("''") && !quoted.includes('""'), quoted);
  // A header line keeps its words; a %% macro there is parted too.
  assert.equal(toTxt2tags({ title: 'Plan %%date', blocks: [] }).split('\n')[0], 'Plan %\u200b%date');
  // Link words lose the [ ] that would end the link; code shows as written in its area.
  assert.equal(toTxt2tags([p(t('a [b]', link('https://example.com/a?q=<x>')))], { body: true }), '[a (b) https://example.com/a?q=%3Cx%3E]\n');
  assert.equal(toTxt2tags([{ type: 'code', value: '<script>{x}</script>\n= x' }], { body: true }), '```\n<script>{x}</script>\n= x\n```\n');
});

test('the writer declares what the writers-keep tests read of it, and writes the same bytes twice', () => {
  assert.deepEqual(Object.keys(keeps), ['txt2tags']);
  assert.equal(writer.registry[0].name, 'txt2tags');
  assert.equal(toTxt2tags(structuredClone(GUIDE)), toTxt2tags(structuredClone(GUIDE)));
});
