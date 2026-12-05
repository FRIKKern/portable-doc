// toHaddock writes a doc as Haddock markup, the doc comments Hackage shows: = headings, /emphasis/,
// __strong__ and @code@, <url words> links and "#id" for a section of this doc, <<src alt>> images,
// * (1) and [term]: lists nested four spaces in, > bird-track code, indented quotes, a callout's tone
// in __strong__, \( \) and \[ \] math, #id# anchors and +---+ grid tables. Doc text goes through one
// escape, so { } < > and Haddock's own marks in it stay text, and a line opening with > is no code.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toHaddock } from './haddock.js';
import { keeps, writer } from './writers/haddock.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  blocks: [
    { type: 'heading', level: 2, id: 'setup', content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(' '), t('pd go', ['code']), t(' and '), t('old', ['strike']), t('; see '), t('the wiki', link('https://example.com/wiki')), t(', '), t('setup', link('#setup')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 6, content: [t('Packing')] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [{ content: [t('bread')], children: [{ type: 'list', items: [[t('rye')]] }] }, [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'code', lang: 'haskell', value: 'main :: IO ()\n\nmain = putStrLn "<hi>"\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')] },
    { type: 'equation', tex: 'a^2' },
    { type: 'equation', tex: '\\sum_i x_i', display: true },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'divider' },
  ],
};

test('a doc with headings, every mark, a link, an anchor link, an image, nested lists of each kind, code, a quote, a warning callout, math and a table writes the expected Haddock', () => {
  assert.equal(
    toHaddock(GUIDE),
    [
      '__Field guide__',
      '#setup#\n== Setup',
      // Haddock has no strike: struck words are written as they are; an unsafe address is its words.
      'Bring __water__, /cold/ @pd go@ and old; see <https://example.com/wiki the wiki>, setup ("#setup") and bad.',
      '====== Packing',
      '<<https://example.com/map.png The map>>',
      '* Food\n\n    (1) bread\n\n        * rye\n\n    (2) cheese\n\n* Tent',
      '[Cairn]: A pile of stones\n[Blaze]: A painted mark',
      // Bird tracks hold the code as written; its language is dropped.
      '> main :: IO ()\n>\n> main = putStrLn "<hi>"',
      '    Leave no trace.\n    — The ranger',
      '__Warning — Storms__\n\nTurn back early',
      '\\(a^2\\)',
      '\\[\\sum_i x_i\\]',
      '+-------+--------+\n| Item  | Weight |\n+=======+========+\n| Tent  | 2 kg   |\n+-------+--------+\n| Stove | 1 kg   |\n+-------+--------+',
    ].join('\n\n') + '\n',
  );
  // render --format haddock and the registry write the same.
  assert.equal(writer.format.write(GUIDE), toHaddock(GUIDE));
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, toHaddock(GUIDE.blocks));
  assert.equal(writer.format.name, 'haddock');
  assert.ok(keeps.Haddock, 'its keeps are its own, by its registry name');
});

test('a paragraph opening with > or another block mark stays text', () => {
  assert.equal(
    toHaddock([p(t('> not code\n- not a bullet\n* nor this\n1. not numbered\n(2) nor this\n[x]: no term\n= no heading'))]),
    '\\> not code\n\\- not a bullet\n\\* nor this\n1\\. not numbered\n\\(2) nor this\n\\[x\\]: no term\n\\= no heading\n',
  );
});

test('text holding { } < > and Haddock markup stays text, through the one escape', () => {
  const out = toHaddock([
    p(t("{x} <script>alert(1)</script> /a/ __b__ @c@ 'd' `e` \"F\" #g# | h [i](j) \\k")),
    { type: 'heading', level: 1, content: [t('a <b> {c}')] },
    p(t('<x> {y}', link('https://example.com/a b>'))),
  ]);
  assert.equal(
    out,
    "{x} \\<script\\>alert(1)\\<\\/script\\> \\/a\\/ \\_\\_b\\_\\_ \\@c\\@ \\'d\\' \\`e\\` \\\"F\\\" \\#g\\# \\| h \\[i\\](j) \\\\k\n\n" +
      '= a \\<b\\> {c}\n\n' +
      // The address has its space and > encoded; the words keep their escapes.
      '<https://example.com/a%20b%3E \\<x\\> {y}>\n',
  );
  // Every < > in the output is either escaped or the link's own.
  assert.equal(out.replace(/\\[<>]/g, '').replace(/<https:[^\s>]+ [^\n]*>\n$/, '').match(/[<>]/g), null);
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toHaddock(structuredClone(GUIDE)), toHaddock(structuredClone(GUIDE)));
});
