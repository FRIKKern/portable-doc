// toMarkdown's flavor: 'notion': Markdown that pastes into Notion as blocks. A callout is a quote
// led by its tone's emoji and title, an expandable a - ▸ toggle with its body indented under it,
// an equation $$ … $$ or $tex$; checklists and code are Markdown's own. The doc's words never
// become Notion maths or a toggle, and render --flavor notion prints the same Markdown.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from '../cli/index.js';
import { MARKDOWN_FLAVORS, fromMarkdown, toMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const para = (value) => ({ type: 'paragraph', content: [t(value)] });
const notion = (blocks) => toMarkdown({ blocks }, { flavor: 'notion' });

const DOC = [
  { type: 'callout', tone: 'info', title: 'Before you start', content: [t('Read the notes.')] },
  { type: 'list', task: true, items: [{ checked: true, content: [t('Install')] }, { content: [t('Configure')] }] },
  { type: 'callout', tone: 'warning', content: [t('Back up first.')] },
  { type: 'expandable', summary: 'More detail', blocks: [{ type: 'list', items: [[t('One')], [t('Two')]] }, para('After the list.')] },
  { type: 'code', lang: 'js', value: 'let x = 1;' },
  { type: 'equation', tex: 'E = mc^2', display: true },
  { type: 'equation', tex: 'x^2' },
];

test('callouts lead with their emoji, an expandable is a ▸ toggle, and checklists, code and maths are Notion forms', () => {
  assert.equal(
    notion(DOC),
    [
      '> 💡 **Before you start**',
      '> Read the notes.',
      '',
      '- [x] Install',
      '- [ ] Configure',
      '',
      '> ⚠️ Back up first.',
      '',
      '- ▸ More detail',
      '  - One',
      '  - Two',
      '',
      '  After the list.',
      '',
      '```js',
      'let x = 1;',
      '```',
      '',
      '$$',
      'E = mc^2',
      '$$',
      '',
      '$x^2$',
      '',
    ].join('\n'),
  );
});

test('each tone leads with its emoji; neutral and peace lead as info', () => {
  const leads = ['info', 'success', 'warning', 'danger', 'loss', 'neutral', 'peace', 'tip'].map((tone) => /^> (\S+)/.exec(notion([{ type: 'callout', tone, content: [t('x')] }]))[1]);
  assert.deepEqual(leads, ['💡', '✅', '⚠️', '🛑', '🛑', '💡', '💡', '✅']);
});

test('text holding ▸ or $ stays words: no toggle and no maths, and fromMarkdown reads it back', () => {
  const words = '▸ not a toggle\n▸ again, $5 or $x$';
  const md = notion([para(words), { type: 'list', items: [[t('▸ an item')]] }, { type: 'callout', tone: 'info', title: '▸ $a$', content: [t('▸ b')] }]);
  assert.doesNotMatch(md, /^(?:[->*] )*▸/m);
  assert.doesNotMatch(md, /(^|[^\\])\$/m);
  const back = fromMarkdown(md);
  assert.deepEqual(back[0], para(words));
  assert.deepEqual(back[1], { type: 'list', ordered: false, items: [[t('▸ an item')]] });
});

test('a quote of the doc\'s words led by a callout emoji reads back as that quote, not a callout, in every flavor', () => {
  const quotes = [
    { type: 'blockquote', content: [t('💡 idea')] },
    { type: 'blockquote', content: [t('⚠️ careful\nnow')] },
    { type: 'blockquote', content: [t('🛑')] },
    { type: 'blockquote', content: [t('ℹ x')], cite: 'Ada' },
  ];
  for (const options of [{}, ...MARKDOWN_FLAVORS.map((f) => f.options)]) {
    for (const b of quotes) {
      const md = toMarkdown({ blocks: [b] }, options);
      assert.doesNotMatch(md, /^> (?:💡|⚠|🛑|ℹ)/, JSON.stringify(options));
      assert.deepEqual(fromMarkdown(md), [b], md);
    }
  }
  // Only the opening emoji is escaped: one later in the words, or one with no space after it, stays as typed.
  assert.equal(notion([{ type: 'blockquote', content: [t('💡 a 💡 b')] }]), '> &#128161; a 💡 b\n');
  assert.equal(notion([{ type: 'blockquote', content: [t('💡x')] }]), '> 💡x\n');
  // A callout still leads with its emoji.
  assert.equal(notion([{ type: 'callout', tone: 'info', content: [t('💡 x')] }]), '> 💡 💡 x\n');
});

test('an equation whose TeX holds a $ is a math fence, so it cannot close early', () => {
  assert.equal(notion([{ type: 'equation', tex: 'a $$ b', display: true }]), '```math\na $$ b\n```\n');
});

test('render --flavor notion prints the same Markdown; another value names notion', async () => {
  const run = async (args) => {
    const r = { stdout: '', stderr: '' };
    r.status = await main(args, { stdout: (s) => void (r.stdout += s), stderr: (s) => void (r.stderr += s), readStdin: async () => JSON.stringify({ blocks: DOC }), stdinIsTTY: false });
    return r;
  };
  const ok = await run(['render', '--format', 'markdown', '--flavor', 'notion']);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, notion(DOC));
  const bad = await run(['render', '--flavor', 'notions']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /myst, notion, jekyll or gitlab/);
});

test('notion is in the flavour list; callouts beside it and round-trip mode are TypeErrors', () => {
  assert.deepEqual(MARKDOWN_FLAVORS.find((f) => f.name === 'notion'), { name: 'notion', label: 'Notion', options: { flavor: 'notion' } });
  assert.throws(() => toMarkdown({ blocks: [] }, { flavor: 'notion', callouts: 'github' }), /give callouts or flavor/);
  assert.throws(() => toMarkdown({ blocks: [] }, { flavor: 'notion', mode: 'round-trip' }), /round-trip mode cannot take flavor: 'notion'/);
});

test('a 2 MB doc of toggles, emoji leads and dollars in words finishes under 1 s', () => {
  const HOSTILE = '▸ $x$ $$y$$ > 💡 **z** - [ ] ';
  const blocks = [
    para(`${HOSTILE}\n`.repeat(20_000)),
    { type: 'callout', tone: 'warning', title: HOSTILE.repeat(500), content: [t('▸\n$\n'.repeat(50_000))] },
    { type: 'expandable', summary: '▸ '.repeat(40_000), blocks: [para('$'.repeat(200_000))] },
    { type: 'equation', tex: '$'.repeat(100_000), display: true },
  ].concat(Array.from({ length: 5_000 }, () => ({ type: 'expandable', summary: '▸', blocks: [{ type: 'expandable', summary: '$', blocks: [para('▸')] }] })));
  assert.ok(JSON.stringify(blocks).length > 2_000_000);
  const md = underBudget(1000, () => notion(blocks));
  // Only the 10,001 expandables open a toggle; no word of the doc does.
  assert.equal(md.match(/^ *[-*] ▸/gm).length, 10_001);
  assert.doesNotMatch(md, /^(?:> )*▸/m);
});
