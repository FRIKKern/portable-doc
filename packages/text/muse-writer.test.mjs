// toMuse writes a doc as Emacs Muse text for Amusewiki: #title, #author, #date and #lang directives, a
// blank line, then * headings, * ** _ =code= marks, [[url][words]] links and [[src][alt]] images, - and
// 1. lists nested by indent, term :: definitions, || and | table rows, <src> and <example> code, <quote>
// quotes and callouts, [1] notes at the end and ---- dividers. Doc text goes through one escape, so
// { } < > and Muse markup in it stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMuse } from './muse.js';
import { writer } from './writers/muse.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];
const V = (s) => `<verbatim>${s}</verbatim>`;

const GUIDE = {
  title: 'Field guide',
  meta: { author: ['Ada Lovelace', 'Alan Turing'], date: '2026-12-05', lang: 'en' },
  blocks: [
    { type: 'heading', level: 2, content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(' '), t('under', ['underline']), t(' '), t('old', ['strike']), t(' '), t('pd go', ['code']), t(' and '), t('a = b', ['code']), t(', x'), t('2', ['sup']), t(' and H'), t('2', ['sub']), t('O; see '), t('the trail', link('./trail.json')), t(', '), t('the [wiki]', link('https://example.com/wiki')), t(' and '), t('bad', link('javascript:alert(1)')), t('.[1]')),
    { type: 'heading', level: 6, content: [t('Packing')] },
    { type: 'image', src: 'https://example.com/map one.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [{ content: [t('bread')], children: [{ type: 'list', items: [[t('rye')]] }] }, [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'figure', caption: 'Pack weights', child: { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], []]] } },
    { type: 'code', lang: 'sh', value: 'echo "<b>*x*</b>"\n' },
    { type: 'code', value: 'plain = text\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'note', title: 'Storms', content: [t('Turn back early')] },
    { type: 'footnote', notes: [{ text: 'Carry *two* maps.' }] },
    { type: 'divider' },
  ],
};

test('a doc with meta, headings, every mark, links, an image, nested and definition lists, a table, code with and without a language, a quote, a note callout, a footnote and a divider writes the expected Muse', () => {
  assert.equal(
    toMuse(GUIDE),
    [
      '#title Field guide\n#author Ada Lovelace, Alan Turing\n#date 2026-12-05\n#lang en',
      // Level 2 is **; a level past 5 is *****.
      '** Setup',
      // = in code takes <code>; brackets in a link's words are parentheses; a refused address is its words; a typed [1] stays, so it links its note.
      'Bring **water**, *cold* _under_ <del>old</del> =pd go= and <code>a = b</code>, x<sup>2</sup> and H<sub>2</sub>O; see [[./trail.json][the trail]], [[https://example.com/wiki][the (wiki)]] and bad.[1]',
      '***** Packing',
      '[[https://example.com/map%20one.png][The map]]',
      // Nested by indent: each level opens where its parent's words do.
      ' - Food\n   1. bread\n      - rye\n   2. cheese\n - Tent',
      ' Cairn :: A pile of stones\n Blaze :: A painted mark',
      // An empty cell is ~~, a space.
      '|+ Pack weights +|\nItem || Weight\nTent | 2 kg\nStove | ~~',
      // Source is written as is: Muse reads no markup inside <src> and <example>.
      '<src lang="sh">\necho "<b>*x*</b>"\n</src>',
      '<example>\nplain = text\n</example>',
      '<quote>\nLeave no trace.\n\n— The ranger\n</quote>',
      '<quote>\n**Info — Storms**\n\nTurn back early\n</quote>',
      '----',
      `[1] Carry ${V('*')}two${V('*')} maps.`,
    ].join('\n\n') + '\n',
  );
  // render --format muse writes the same, and the registry writes the body alone.
  assert.equal(writer.format.write(GUIDE), toMuse(GUIDE));
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, toMuse(GUIDE).split('\n\n').slice(1).join('\n\n'));
  // A language that is no language tag is left out; no directives, no blank line before the text.
  assert.equal(toMuse({ meta: { lang: 'en"><x', date: 'soon' }, blocks: [] }), '#date soon\n\n');
  assert.equal(toMuse({ blocks: [p(t('x'))] }), 'x\n');
});

test('text holding { } < > and Muse markup stays text, through the one escape', () => {
  const out = toMuse([p(t('{{x}} <script>alert(1)</script> </verbatim> [[a][b]] *no* =no= _no_ ~~ a | b :: c # d')), p(t('#title no')), p(t('; no comment')), p(t('----')), p(t('[2] not a note')), { type: 'heading', level: 1, content: [t('a <b> {c}')] }], { body: true });
  assert.equal(
    out,
    [
      `{{x}} ${V('<')}script${V('>')}alert(1)${V('<')}/script${V('>')} ${V('<')}/verbatim${V('>')} ${V('[[')}a${V('][')}b${V(']]')} ${V('*')}no${V('*')} ${V('=')}no${V('=')} ${V('_')}no${V('_')} ${V('~~')} a ${V('|')} b ${V('::')} c ${V('#')} d`,
      // A directive, a comment, a divider and a note opening a line are escaped too.
      `${V('#')}title no`,
      `${V(';')} no comment`,
      V('----'),
      `${V('[')}2${V(']')} not a note`,
      `* a ${V('<')}b${V('>')} {c}`,
    ].join('\n\n') + '\n',
  );
  // Outside a <verbatim> run, no < or > is left; a run holds no letter, so none can end early.
  assert.equal(out.replace(/<verbatim>[^a-z]*?<\/verbatim>/g, '').replace(/[^<>]/g, ''), '');
  // A title is a directive of one line, escaped as the body is.
  assert.equal(toMuse({ title: 'A *b*\nc <d>', blocks: [] }), `#title A ${V('*')}b${V('*')} c ${V('<')}d${V('>')}\n\n`);
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toMuse(structuredClone(GUIDE)), toMuse(structuredClone(GUIDE)));
});
