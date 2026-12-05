// toTxt2tags writes a doc as txt2tags markup: the three header lines (title, author, date, or one empty
// line with no title), = to ===== headings with [anchor], ** // __ -- `` marks, [words url] links, [src]
// images, - + and : lists nested by indent and closed by an empty item, || and | table rows, ``` code,
// tab-indented quotes and callouts and 20-dash dividers. Doc text goes through one escape, so markup
// and { } < > in it stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toTxt2tags, writer } from './writers/txt2tags.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];
const raw = (s) => `""${s}""`;

const GUIDE = {
  title: 'Field guide',
  meta: { author: ['Ada Lane', 'Bo Strand'], date: '2026-12-01' },
  blocks: [
    { type: 'heading', level: 2, id: 'setup', content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(' '), t('under', ['underline']), t(' '), t('old', ['strike']), t(' '), t('pd go', ['code']), t('; see '), t('the wiki', link('https://example.com/wiki')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 6, content: [t('Packing')] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], []]] },
    { type: 'code', lang: 'sh', value: 'echo "{{x}}" **a**\n```\ndone\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'note', title: 'Storms', content: [t('Turn back early')] },
    { type: 'divider' },
  ],
};

test('a doc with meta, an anchored heading, every mark, a link, an image, each list kind, a table, code, a quote, a note callout and a divider writes the expected .t2t', () => {
  assert.equal(
    toTxt2tags(GUIDE),
    [
      'Field guide\nAda Lane, Bo Strand\n2026-12-01',
      '== Setup ==[setup]',
      // A refused address keeps its words alone.
      'Bring **water**, //cold// __under__ --old-- ``pd go``; see [the wiki https://example.com/wiki] and bad.',
      // txt2tags has five levels: a sixth is written as the fifth.
      '===== Packing =====',
      '[https://example.com/map.png]\n//The map//',
      '- Food\n  + bread\n  + cheese\n  +\n- Tent\n-',
      ': Cairn\n  A pile of stones\n: Blaze\n  A painted mark\n:',
      '|| Item | Weight |\n| Tent | 2 kg |\n| Stove |   |',
      // A ``` line in the source gets a space first, so the area ends only at its last line.
      '```\necho "{{x}}" **a**\n ```\ndone\n```',
      '\tLeave no trace.\n\t— The ranger',
      '\t**Info — Storms**\n\tTurn back early',
      '-'.repeat(20),
    ].join('\n\n') + '\n',
  );
  // render --format txt2tags writes the same, and the registry writes the body alone.
  assert.equal(writer.format.write(GUIDE), toTxt2tags(GUIDE));
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, toTxt2tags(GUIDE).split('\n\n').slice(1).join('\n\n'));
  // No title: one empty first line, so txt2tags reads no header.
  assert.equal(toTxt2tags({ meta: { author: 'Ada' }, blocks: [p(t('Hi'))] }), '\nHi\n');
});

test('text holding { } < > and txt2tags marks stays text, through the one escape', () => {
  const out = toTxt2tags([p(t('{x} <script>alert(1)</script> **b** //i// __u__ --s-- ``m`` [l] a|b %%date')), p(t('- no list\n= no title =\n% no comment')), { type: 'heading', level: 1, content: [t('a = <b>')] }]);
  assert.equal(
    out,
    `{x} <script>alert(1)</script> ${raw('**')}b${raw('**')} ${raw('//')}i${raw('//')} ${raw('__')}u${raw('__')} ${raw('--')}s${raw('--')} ${raw('``')}m${raw('``')} ${raw('[')}l${raw(']')} a${raw('|')}b ${raw('%%')}date\n\n` +
      `${raw('-')} no list\n${raw('=')} no title =\n${raw('%')} no comment\n\n= a ${raw('=')} <b> =\n`,
  );
  // { } < > are no txt2tags markup: each stays as written, never inside a raw mark.
  for (const ch of ['{x}', '<script>', '</script>', '<b>']) assert.ok(out.includes(ch), ch);
  // Outside the raw marks no doubled mark or bracket is left.
  assert.ok(!/\*\*|\/\/|__|--|``|\[|\]/.test(out.replace(/""[^"\sA-Za-z0-9]*""/g, '')), 'every mark is inside "" "" raw marks');
  // A link's words and the header go through it too; a link's words hold no bracket.
  assert.equal(toTxt2tags([p(t('a <b> [c] **d**', link('https://example.com/x')))]), `[a <b> c ${raw('**')}d${raw('**')} https://example.com/x]\n`);
  assert.equal(toTxt2tags({ title: '<b> **x**', blocks: [] }), `<b> ${raw('**')}x${raw('**')}\n\n\n\n`);
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toTxt2tags(structuredClone(GUIDE)), toTxt2tags(structuredClone(GUIDE)));
});
