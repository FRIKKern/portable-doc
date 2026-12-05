// toHaddock writes a doc as Haddock markup for a Hackage page: = headings, /emphasis/ __strong__ and
// @monospace@, <url words> links and "#id" anchor links, #id# before a block with an id, <<src alt>>
// images, * (1) and [term]: lists nested four spaces in, > bird-track code, indented quotes, a
// callout's label in __strong__, \( \) and \[ \] math and grid tables. Doc text goes through one
// escape, so { } < > and Haddock markup in it stay text, and a line opening with > is no code.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toHaddock } from './haddock.js';
import { writer } from './writers/haddock.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  blocks: [
    { type: 'heading', level: 1, content: [t('Field guide')] },
    { type: 'heading', level: 2, id: 'setup', content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(' '), t('pd go', ['code']), t(' and '), t('old', ['strike']), t('; see '), t('the wiki', link('https://example.com/wiki')), t(', '), t('setup', link('#setup')), t(', '), t('back', link('#setup')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'list', task: true, items: [{ content: [t('Pack')], checked: true }, [t('Go')]] },
    { type: 'code', lang: 'haskell', value: 'main :: IO ()\n\nmain = putStrLn "hi"\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')] },
    { type: 'equation', tex: 'E = mc^2' },
    { type: 'equation', display: true, tex: '\\sum_{i=1}^n i' },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'divider' },
  ],
};

test('a doc with headings, every mark, links, an image, nested lists of each kind, code, a quote, a callout, math and a table writes the expected Haddock', () => {
  assert.equal(
    toHaddock(GUIDE),
    [
      '= Field guide',
      '#setup#',
      '== Setup',
      // Strike has no Haddock form: its words stay. A refused address is its words alone.
      'Bring __water__, /cold/ @pd go@ and old; see <https://example.com/wiki the wiki>, "#setup", back ("#setup") and bad.',
      '<<https://example.com/map.png The map>>',
      '* Food\n\n    (1) bread\n    (2) cheese\n\n* Tent',
      '[Cairn]: A pile of stones\n[Blaze]: A painted mark',
      '* ☒ Pack\n* ☐ Go',
      // The language is dropped: Haddock has no place for it.
      '> main :: IO ()\n>\n> main = putStrLn "hi"',
      '    Leave no trace.\n    — The ranger',
      '__Warning — Storms__',
      'Turn back early',
      '\\(E = mc^2\\)',
      '\\[\\sum_{i=1}^n i\\]',
      '+-------+--------+\n| Item  | Weight |\n+=======+========+\n| Tent  | 2 kg   |\n+-------+--------+\n| Stove | 1 kg   |\n+-------+--------+',
    ].join('\n\n') + '\n',
  );
  // render --format haddock and the registry writer write the same.
  assert.equal(writer.format.write(GUIDE), toHaddock(GUIDE));
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, toHaddock(GUIDE));
  assert.equal(toHaddock({ blocks: [] }), '');
});

test('a paragraph opening with > or another block mark stays text, as does Haddock markup in doc text', () => {
  assert.equal(
    toHaddock([p(t('> not code\n- not a list\n= not a heading\n1. not a number\n(2) nor this'))]),
    '\\> not code\n\\- not a list\n\\= not a heading\n1\\. not a number\n(2\\) nor this\n',
  );
  assert.equal(
    toHaddock([p(t('[w](u) /em/ __b__ @c@ \'id\' "Mod" `x` #a# * & \\(m\\)'))]),
    '[w\\](u) \\/em\\/ \\_\\_b\\_\\_ \\@c\\@ \\\'id\\\' \\"Mod\\" \\`x\\` \\#a\\# \\* \\& \\\\(m\\\\)\n',
  );
  // TeX that would close its own math early is written as code instead.
  assert.equal(toHaddock([{ type: 'equation', display: true, tex: 'a \\] b' }]), '> a \\] b\n');
});

test('text holding { } < > stays text, through the one escape', () => {
  const out = toHaddock([p(t('{{x}} <script>alert(1)</script> <<img>>')), { type: 'heading', level: 3, content: [t('a <b> {c}')] }, p(t('a <b> {c}', link('https://example.com/a?q=<x>')))]);
  assert.equal(out, '{{x}} \\<script\\>alert(1)\\<\\/script\\> \\<\\<img\\>\\>\n\n=== a \\<b\\> {c}\n\n<https://example.com/a?q=%3Cx%3E a \\<b\\> {c}>\n');
  // Every < or > the doc's words hold has a \ before it.
  for (const line of out.split('\n')) assert.doesNotMatch(line.replace(/^<https:[^ ]+ /, '').replace(/>$/, ''), /(?<!\\)[<>]/);
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toHaddock(structuredClone(GUIDE)), toHaddock(structuredClone(GUIDE)));
});
