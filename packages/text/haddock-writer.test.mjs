// toHaddock writes a doc as Haddock markup for Hackage pages: = headings, /emphasis/ __strong__ @code@,
// <url words> links and "#id" for an anchor, #id# before a block with an id, <<src alt>> images, * and
// (1) lists and [term]: definitions nested by indent, > bird-track code, indented quotes, a callout's
// tone label in __strong__, \( \) and \[ \] math and +---+ grid tables. Doc text goes through one
// escape, so { } < > and Haddock's own markup in it stay text.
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
    { type: 'heading', level: 1, id: 'setup', content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(' '), t('old', ['strike']), t(' '), t('cabal run', ['code']), t('; see '), t('the wiki', link('https://example.com/wiki page')), t(', '), t('setup', link('#setup')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 3, content: [t('Packing')] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'code', lang: 'haskell', value: 'main :: IO ()\n\nmain = putStrLn "<hi>"\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')] },
    { type: 'equation', tex: 'e^{i\\pi} + 1 = 0', display: true },
    { type: 'equation', tex: 'x_1' },
    { type: 'divider' },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
  ],
};

test('a doc with headings, every mark, links, an anchor, an image, nested lists of each kind, code, a quote, a callout, math and a table writes the expected Haddock', () => {
  assert.equal(
    toHaddock(GUIDE),
    [
      '__Field guide__',
      '#setup#',
      '= Setup',
      // Haddock has no strike: the struck words are written as they are.
      'Bring __water__, /cold/ old @cabal run@; see <https://example.com/wiki%20page the wiki>, setup "#setup" and bad.',
      '=== Packing',
      '<<https://example.com/map.png The map>>',
      '* Food\n\n    (1) bread\n    (2) cheese\n\n* Tent',
      '[Cairn]: A pile of stones\n[Blaze]: A painted mark',
      // The language is dropped; a blank line inside stays in the bird tracks.
      '> main :: IO ()\n>\n> main = putStrLn "<hi>"',
      '    Leave no trace.\n    — The ranger',
      '__Warning — Storms__\n\nTurn back early',
      '\\[e^{i\\pi} + 1 = 0\\]',
      '\\(x_1\\)',
      '+-------+--------+\n| Item  | Weight |\n+=======+========+\n| Tent  | 2 kg   |\n+-------+--------+\n| Stove | 1 kg   |\n+-------+--------+',
    ].join('\n\n') + '\n',
  );
  // render --format haddock writes the same, and so does the registry writer for the blocks alone.
  assert.equal(writer.format.write(GUIDE), toHaddock(GUIDE));
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, toHaddock(GUIDE.blocks));
  assert.equal(writer.format.name, 'haddock');
  assert.ok(keeps.Haddock.code.unread.includes('language is dropped'));
});

test('text holding { } < > and Haddock markup stays text, through the one escape', () => {
  const out = toHaddock([p(t('{x} <script>alert(1)</script> /no/ __no__ @no@ \'f\' "M" #a# *b* \\(c\\) [d]'))]);
  assert.equal(out, '{x} \\<script\\>alert(1)\\<\\/script\\> \\/no\\/ \\_\\_no\\_\\_ \\@no\\@ \\\'f\\\' \\"M\\" \\#a\\# \\*b\\* \\\\(c\\\\) \\[d\\]\n');
  for (const ch of ['<', '>', '/', '@', '#']) assert.ok(!new RegExp(`(?<!\\\\)\\${ch}`).test(out), `${ch} is escaped`);
  // { } are no Haddock markup: they stay as written.
  assert.ok(out.startsWith('{x} '));
  // A paragraph opening with > is no bird track; nor is one opening with - a list, = a heading or (1) an item.
  assert.equal(toHaddock([p(t('> not code')), p(t('- not a list')), p(t('= not a heading')), p(t('(1) not an item')), p(t('2. nor this'))]), '\\> not code\n\n\\- not a list\n\n\\= not a heading\n\n\\(1) not an item\n\n\\2. nor this\n');
  // Escaped in link words, an image's alt, a table cell and a callout title too.
  assert.equal(toHaddock([p(t('a <b> {c}', link('https://example.com/"q>')))]), '<https://example.com/%22q%3E a \\<b\\> {c}>\n');
  assert.equal(toHaddock([{ type: 'image', src: 'https://example.com/a b.png', alt: '<x> {y}' }]), '<<https://example.com/a%20b.png \\<x\\> {y}>>\n');
  assert.equal(toHaddock([{ type: 'table', rows: [[[t('a|b')], [t('<c>')]]] }]), '+------+-------+\n| a\\|b | \\<c\\> |\n+------+-------+\n');
  assert.equal(toHaddock([{ type: 'callout', tone: 'info', title: '<t>', content: [t('x')] }]), '__Info — \\<t\\>__\n\nx\n');
  // TeX that would end its math early is escaped code; an id keeps only the characters an anchor holds.
  assert.equal(toHaddock([{ type: 'equation', tex: 'a \\) <b>' }]), '@a \\\\) \\<b\\>@\n');
  assert.equal(toHaddock([{ type: 'heading', level: 2, id: 'a"b#c d', content: [t('H')] }]), '#abcd#\n\n== H\n');
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toHaddock(structuredClone(GUIDE)), toHaddock(structuredClone(GUIDE)));
});
