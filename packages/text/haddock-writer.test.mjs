// toHaddock writes a doc as Haddock markup for a Haskell package's docs: = headings, /emphasis/ __strong__
// @monospace@, <url words> links and "#id" for one inside the doc, <<src alt>> images, * (1) and [term]: lists
// nested by indent, > bird-track code, quotes as indented paragraphs, a callout's label in __strong__, \( \) and
// \[ \] math, #id# before a block with an id, and grid tables. Doc text goes through one escape, so { } < > stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromHaddock } from './haddock-import.js';
import { toHaddock, writer } from './writers/haddock.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  blocks: [
    { type: 'heading', level: 2, id: 'setup', content: [t('Setup')] },
    p(t('Bring '), t('dry socks', ['italic']), t(', '), t('water', ['bold']), t(', '), t('cabal run', ['code']), t(', '), t('old', ['strike']), t('; see '), t('the wiki', link('https://example.com/wiki')), t(', '), t('setup', link('#setup')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 6, content: [t('Packing')] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [{ content: [t('bread')], children: [{ type: 'list', items: [{ content: [t('Rye', ['bold'])], children: [p(t('dark'))] }] }] }, [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }] },
    { type: 'code', lang: 'haskell', value: 'main = putStrLn "{x}"\n\nexit\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'warning', content: [t('Mind the cliff')] },
    { type: 'equation', tex: 'e^{i\\pi}' },
    { type: 'equation', tex: '\\sum_i x_i', display: true },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'divider' },
  ],
};

test('a doc with headings, every mark, links, an image, nested lists, code, a quote, a warning callout, math and a table writes the expected Haddock', () => {
  const out = toHaddock(GUIDE);
  assert.equal(
    out,
    [
      '= Field guide',
      '#setup#\n== Setup',
      // Strike has no Haddock form: its words; an anchor link is its words then "#id"; an address safeUrl refuses is its words.
      'Bring /dry socks/, __water__, @cabal run@, old; see <https://example.com/wiki the wiki>, setup "#setup" and bad.',
      '====== Packing',
      '<<https://example.com/map.png The map>>',
      '* Food\n  (1) bread\n      [Rye]: dark\n  (2) cheese\n* Tent',
      '[Cairn]: A pile of stones',
      '> main = putStrLn "{x}"\n>\n> exit',
      '    Leave no trace.',
      '    — The ranger',
      '__Warning__',
      'Mind the cliff',
      '\\(e^{i\\pi}\\)',
      '\\[\\sum_i x_i\\]',
      '+-------+--------+\n| Item  | Weight |\n+=======+========+\n| Tent  | 2 kg   |\n+-------+--------+\n| Stove | 1 kg   |\n+-------+--------+',
    ].join('\n\n') + '\n',
  );
  // render --format haddock writes the same; the registry writes the blocks alone.
  assert.equal(writer.format.write(GUIDE), out);
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, out.split('\n\n').slice(1).join('\n\n'));
  // The Haddock reader takes the headings, anchor, marks, link, image, lists, code and math back.
  const back = fromHaddock(out).doc.blocks;
  assert.deepEqual(back.filter((b) => b.type === 'heading').map((b) => [b.level, b.id]), [[2, 'setup'], [6, undefined]]);
  assert.deepEqual(back[1].content.filter((n) => n.type !== 'text').map((n) => n.type), ['em', 'strong', 'code', 'link']);
  assert.deepEqual(back.find((b) => b.type === 'image'), { type: 'image', src: 'https://example.com/map.png', alt: 'The map' });
  assert.equal(back.find((b) => b.type === 'list').items[0].children[0].ordered, true);
  assert.equal(back.find((b) => b.type === 'code').value, 'main = putStrLn "{x}"\n\nexit');
  assert.deepEqual(back.filter((b) => b.type === 'equation').map((b) => [b.tex, b.display === true]), [['e^{i\\pi}', false], ['\\sum_i x_i', true]]);
});

test('text holding { } < > and Haddock markup stays text, through the one escape', () => {
  const words = ['{x} <script>alert(1)</script> a/b_c @d #e# \'f\' "g" `h` *i \\ \\(j', '> not code', '>>> not an example', '- not an item', '(1) not an item', '2. not an item', '= not a heading', '[a]: not a term'];
  const out = toHaddock(words.map((w) => p(t(w))));
  assert.equal(
    out,
    '{x} \\<script\\>alert(1)\\<\\/script\\> a\\/b\\_c \\@d \\#e\\# \\\'f\\\' \\"g\\" \\`h\\` \\*i \\\\ \\\\(j\n\n\\> not code\n\n\\>\\>\\> not an example\n\n\\- not an item\n\n(\\1) not an item\n\n2\\. not an item\n\n\\= not a heading\n\n[a]\\: not a term\n',
  );
  // Read back, each is the paragraph of text it was.
  assert.deepEqual(fromHaddock(out).doc.blocks.map((b) => [b.type, b.content.map((n) => n.value).join('')]), words.map((w) => ['paragraph', w]));
  // Code shows as written after its bird tracks, so no line of it leaves the block.
  assert.equal(toHaddock([{ type: 'code', value: '<script>{x}</script>\n= x' }]), '> <script>{x}</script>\n> = x\n');
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toHaddock(structuredClone(GUIDE)), toHaddock(structuredClone(GUIDE)));
});

test('a web address in text stays as written, so Haddock links it, and an empty code block writes nothing', () => {
  // A card holding only an action keeps its address whole, as the action alone writes it.
  const action = { type: 'action', label: 'Hazel only link', href: 'https://example.com/only_one' };
  assert.equal(toHaddock([{ type: 'card', slots: { action: [action] } }]), toHaddock([action]));
  assert.ok(toHaddock([action]).includes('https://example.com/only_one'));
  assert.equal(toHaddock([p(t('see https://example.com/a_b <now>'))]), 'see https://example.com/a_b \\<now\\>\n');
  assert.equal(toHaddock([{ type: 'code', value: '' }]), '');
  assert.equal(toHaddock([{ type: 'code', value: '\n  \n' }]), '');
});
