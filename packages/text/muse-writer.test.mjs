// toMuse writes a doc as Emacs Muse text, as Amusewiki publishes it: #title, #author, #date and #lang
// directives from the doc, a blank line, then * headings, ** * _ =code= marks, [[url][words]] links,
// [[src][alt]] images, " - " and " 1. " lists nested by indent, term :: definition, || and | table rows,
// <src lang="x"> and <example> code, <quote> quotes and callouts, [n] notes at the end and ---- dividers.
// Doc text goes through one escape, so { } < > [[ * = _ and the like in it stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMuse } from './muse.js';
import { writer } from './writers/muse.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];
const v = (s) => `<verbatim>${s}</verbatim>`;

const GUIDE = {
  title: 'Field guide',
  meta: { author: ['Ada Lane', 'Bo Strand'], date: '2026-12-01', lang: 'en' },
  blocks: [
    { type: 'heading', level: 2, content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(' '), t('under', ['underline']), t(' '), t('old', ['strike']), t(' '), t('pd go', ['code']), t(', x'), t('2', ['sup']), t(' and H'), t('2', ['sub']), t('O; see '), t('the trail', link('./trail.json')), t(', '), t('the wiki', link('https://example.com/wiki')), t(' and '), t('bad', link('javascript:alert(1)')), t('.[1]')),
    { type: 'heading', level: 6, content: [t('Packing')] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'figure', caption: 'Pack weights', child: { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], []]] } },
    { type: 'code', lang: 'sh', value: 'echo "{{x}}" *a*\n</src>\ndone\n' },
    { type: 'code', value: 'plain <b>\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')] },
    { type: 'footnote', notes: [{ text: 'Carry a map.' }] },
    { type: 'divider' },
  ],
};

test('a doc with meta, headings, every mark, links, an image, nested and definition lists, a captioned table, code with and without a language, a quote, a callout, a footnote and a divider writes the expected Muse', () => {
  assert.equal(
    toMuse(GUIDE),
    [
      '#title Field guide\n#author Ada Lane, Bo Strand\n#date 2026-12-01\n#lang en',
      '** Setup',
      'Bring **water**, *cold* _under_ <del>old</del> =pd go=, x<sup>2</sup> and H<sub>2</sub>O; see [[trail][the trail]], [[https://example.com/wiki][the wiki]] and bad.[1]',
      // Muse has five levels: a sixth is written as the fifth.
      '***** Packing',
      '[[https://example.com/map.png][The map]]',
      ' - Food\n   1. bread\n   2. cheese\n - Tent',
      ' Cairn :: A pile of stones\n Blaze :: A painted mark',
      // An empty cell holds a no-break space, so the row stays a row.
      ' Item || Weight\n Tent | 2 kg\n Stove | ~~\n |+ Pack weights +|',
      // A closing tag in the source gets a space before its >: the block ends only at its last line.
      '<src lang="sh">\necho "{{x}}" *a*\n</src >\ndone\n</src>',
      '<example>\nplain <b>\n</example>',
      '<quote>\nLeave no trace.\n\n— The ranger\n</quote>',
      '<quote>\n**Warning — Storms**\n\nTurn back early\n</quote>',
      '----',
      // The notes at the end, each [n] as its marker in the text names it.
      '[1] Carry a map.',
    ].join('\n\n') + '\n',
  );
  // render --format muse writes the same, and the registry writes the body alone.
  assert.equal(writer.format.write(GUIDE), toMuse(GUIDE));
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, toMuse(GUIDE).split('\n\n').slice(1).join('\n\n'));
  // No meta and no title: no directives; a language that is no tag is left out.
  assert.equal(toMuse({ meta: { lang: 'en us' }, blocks: [p(t('Hi'))] }), 'Hi\n');
});

test('text holding { } < > [[ and other Muse markup stays text, through the one escape', () => {
  const out = toMuse([p(t('{{x}} <script>alert(1)</script> [[Page]] *no* =no= _no_ |cell| a :: b ~~ [2]')), p(t('#title not a directive')), p(t('; not a comment\n---- no rule')), { type: 'heading', level: 1, content: [t('a <b> {c}')] }], { body: true });
  assert.equal(
    out,
    `${v('{{')}x${v('}}')} ${v('<')}script${v('>')}alert(1)${v('<')}/script${v('>')} ${v('[[')}Page${v(']]')} ${v('*')}no${v('*')} ${v('=')}no${v('=')} ${v('_')}no${v('_')} ${v('|')}cell${v('|')} a ${v('::')} b ${v('~~')} ${v('[')}2${v(']')}\n\n` +
      `${v('#')}title not a directive\n\n${v(';')} not a comment<br>\n${v('----')} no rule\n\n* a ${v('<')}b${v('>')} ${v('{')}c${v('}')}\n`,
  );
  // Outside the <verbatim> tags and the writer's own <br>, no { } < > is left.
  assert.ok(!/[{}<>]/.test(out.replace(/<verbatim>[^a-z]*?<\/verbatim>|<br>/g, '')), 'every { } < > is inside <verbatim>');
  // A link's words and a directive go through it too; a link's words hold no bracket.
  assert.equal(toMuse([p(t('a <b> [c]', link('https://example.com/"q')))], { body: true }), `[[https://example.com/%22q][a ${v('<')}b${v('>')} c]]\n`);
  assert.equal(toMuse({ title: '<b> *x*', blocks: [] }), `#title ${v('<')}b${v('>')} ${v('*')}x${v('*')}\n\n`);
  // Inline code holding = or < goes in <code>.
  assert.equal(toMuse([p(t('a=<b>', ['code']))], { body: true }), '<code>a=<b></code>\n');
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toMuse(structuredClone(GUIDE)), toMuse(structuredClone(GUIDE)));
});
