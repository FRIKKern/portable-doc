// toVimwiki writes a doc as a VimWiki page: %title, %date and a :tag: line, then = headings =, * _ ~~ ^
// ,, and ` marks, [[address|words]] links (another doc by its slug, a section as [[#anchor]]), {{src|alt}}
// images, - and 1. lists nested by indent with [ ] and [X] boxes, term:: definitions, | tables with a
// |---| line, {{{lang }}} code, quotes four spaces in, a callout as a quote led by its tone in bold and
// ---- dividers. Doc text goes through one escape, so { } < > [[ * and the like in it stay text: the
// VimWiki reader (vimwiki-import.js) reads them back as the words they were.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toVimwiki } from './vimwiki.js';
import { fromVimwiki } from './vimwiki-import.js';
import { writer } from './writers/vimwiki.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  meta: { tags: ['hiking', 'trail notes'], date: '2026-12-01' },
  blocks: [
    { type: 'heading', level: 2, content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(' '), t('old', ['strike']), t(' '), t('pd go', ['code']), t(', x'), t('2', ['sup']), t(' and H'), t('2', ['sub']), t('O; see '), t('the trail', link('./trail.json')), t(', '), t('the wiki', link('https://example.com/wiki')), t(', '), t('packing', link('#packing')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 4, content: [t('Packing')] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', task: true, items: [{ content: [t('Pack')], checked: true, children: [{ type: 'list', task: true, items: [{ content: [t('Stove')], checked: false }] }] }] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove | pot')], [t('1 kg')]]] },
    { type: 'code', lang: 'sh', value: 'echo "{{x}}"\n}}}\ndone\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'tip', title: 'Water', content: [t('Filter it')] },
    { type: 'divider' },
  ],
};

test('a doc with meta, headings, every mark, each link kind, an image, nested and task lists, definitions, a table, code, a quote, a tip callout and a divider writes the expected VimWiki page', () => {
  assert.equal(
    toVimwiki(GUIDE),
    [
      '%title Field guide\n%date 2026-12-01\n:hiking:trail-notes:',
      '== Setup ==',
      'Bring *water*, _cold_ ~~old~~ `pd go`, x^2^ and H,,2,,O; see [[trail|the trail]], [[https://example.com/wiki|the wiki]], [[#packing|packing]] and bad.',
      '==== Packing ====',
      '{{https://example.com/map.png|The map}}',
      '- Food\n  1. bread\n  2. cheese\n- Tent',
      '- [X] Pack\n  - [ ] Stove',
      'Cairn:: A pile of stones\nBlaze:: A painted mark',
      // A | in a cell is verbatim, so it splits no cell.
      '| Item | Weight |\n|---|---|\n| Tent | 2 kg |\n| Stove {{{|}}} pot | 1 kg |',
      // A line of only }}} gets a zero-width space before it: the block ends only at the last line.
      `{{{sh\necho "{{x}}"\n${String.fromCharCode(0x200b)}}}}\ndone\n}}}`,
      '    Leave no trace.\n    — The ranger',
      '    *Success — Water*\n    Filter it',
      '----',
    ].join('\n\n') + '\n',
  );
  // render --format vimwiki writes the same, and the registry writes the body alone.
  assert.equal(writer.format.write(GUIDE), toVimwiki(GUIDE));
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, toVimwiki(GUIDE).split('\n\n').slice(1).join('\n\n'));
  // The VimWiki reader reads the page back: title, tags, a level 4 heading, a done and an open box.
  const back = fromVimwiki(toVimwiki(GUIDE)).doc;
  assert.equal(back.title, 'Field guide');
  assert.deepEqual(back.meta.tags, ['hiking', 'trail-notes']);
  assert.equal(back.blocks[2].level, 4);
  assert.deepEqual([back.blocks[5].items[0].checked, back.blocks[5].items[0].children[0].items[0].checked], [true, false]);
});

const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');

test('text holding { } < > and other VimWiki markup stays text, through the one escape', () => {
  const words = ['{x} <b>bold</b> <script>alert(1)</script> a < b > c {{img}} [[Page]] *no* _no_ ~~no~~ `no` ^no^ ,,no,, x::y |cell|', '- not a list', '= not a heading =', '1. not a number', '> not a quote', '%title not a title', ':not:tags:'];
  const out = toVimwiki(words.map((w) => p(t(w))), { body: true });
  assert.equal(
    out.split('\n\n')[0],
    '`{`x`}` `<`b>bold`<`/b> `<`script>alert(1)`<`/script> a < b > c `{{`img`}}` `[[`Page`]]` `*`no`*` `_`no`_` `~~`no`~~` {{{`}}}no{{{`}}} `^`no`^` `,,`no`,,` x`::`y {{{|}}}cell{{{|}}}',
  );
  // Read back, each paragraph is its words again: no link, image, heading, list, mark or tag.
  const back = fromVimwiki(out).doc;
  assert.deepEqual(back.blocks.map((b) => b.type), words.map(() => 'paragraph'));
  assert.deepEqual(back.blocks.map((b) => plain(b.content)), words);
  assert.ok(back.blocks.every((b) => b.content.every((n) => n.type === 'text' || n.type === 'code')));
  assert.equal(back.title, undefined);
  // A link's words and an image's alt hold no bracket that would end them early.
  assert.equal(toVimwiki([p(t('a]]|b {c}', link('https://example.com/x y')))], { body: true }), '[[https://example.com/x%20y|a b `{`c`}`]]\n');
  assert.equal(toVimwiki([{ type: 'image', src: 'https://example.com/a.png', alt: 'x}}|y' }], { body: true }), '{{https://example.com/a.png|x y}}\n');
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toVimwiki(structuredClone(GUIDE)), toVimwiki(structuredClone(GUIDE)));
});
