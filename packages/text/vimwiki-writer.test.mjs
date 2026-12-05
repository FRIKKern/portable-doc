// toVimwiki writes a doc as a VimWiki page: %title, %date and a :tag: line from the doc, then = headings
// =, * _ ~~ ^ ,, and `code` marks, [[target|words]] links, {{src|alt}} images, - and 1. lists nested
// by indent with [ ] and [X] boxes, term:: definitions, | tables with a |---| line, {{{lang code,
// indented quotes and callouts and ---- dividers. Doc text goes through one escape, so { } < > [[ * and
// the like in it stay text, and the VimWiki reader reads the page back with the doc's words.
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
    { type: 'list', task: true, items: [{ content: [t('Pack')], checked: true }, { content: [t('Lock')], checked: false }] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'code', lang: 'sh', value: 'echo "{{x}}"\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')] },
    { type: 'divider' },
  ],
};

test('a doc with meta, headings, every mark, each link kind, an image, nested, task and definition lists, a table, code, a quote, a callout and a divider writes the expected VimWiki', () => {
  const out = toVimwiki(GUIDE);
  assert.equal(
    out,
    [
      '%title Field guide\n%date 2026-12-01\n:hiking:trail-notes:',
      '== Setup ==',
      'Bring *water*, _cold_ ~~old~~ `pd go`, x^2^ and H,,2,,O; see [[trail|the trail]], [[https://example.com/wiki|the wiki]], [[#packing|packing]] and bad.',
      '==== Packing ====',
      '{{https://example.com/map.png|The map}}',
      '- Food\n    1. bread\n    2. cheese\n- Tent',
      '- [X] Pack\n- [ ] Lock',
      'Cairn:: A pile of stones\nBlaze:: A painted mark',
      '| Item | Weight |\n|---|---|\n| Tent | 2 kg |\n| Stove | 1 kg |',
      '{{{sh\necho "{{x}}"\n}}}',
      '    Leave no trace.\n    — The ranger',
      '    *Warning — Storms*\n    Turn back early',
      '----',
    ].join('\n\n') + '\n',
  );
  // render --format vimwiki writes the same, and the registry writes the body alone.
  assert.equal(writer.format.write(GUIDE), out);
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, out.split('\n\n').slice(1).join('\n\n'));
  // The VimWiki reader reads it back: title, tags, headings, links, the box of each task and the table's head.
  const { doc } = fromVimwiki(out);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.meta.tags, ['hiking', 'trail-notes']);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'heading', 'image', 'list', 'list', 'list', 'table', 'code', 'blockquote', 'blockquote', 'divider']);
  const links = doc.blocks[1].content.filter((n) => n.type === 'link').map((n) => n.href);
  assert.deepEqual(links, ['./trail.json', 'https://example.com/wiki', '#packing']);
  assert.deepEqual(doc.blocks[5].items.map((it) => it.checked), [true, false]);
  assert.equal(doc.blocks[7].head.length, 2);
});

test('text holding { } < > and VimWiki markup stays text, through the one escape', () => {
  const words = '{{x}} <b>bold</b> {c} [[Page]] *no* _no_ ~~no~~ ^up^ ,,dn,, `tick` a::b |cell| snake_case';
  const out = toVimwiki([p(t(words)), p(t('= not a heading =')), p(t('- not an item')), p(t(':tag:')), { type: 'heading', level: 1, content: [t('a <b> {c} =')] }], { body: true });
  assert.equal(
    out,
    '`{{`x`}}` `<`b`>`bold`<`/b`>` `{`c`}` `[[`Page`]]` `*`no`*` `_`no`_` `~~`no`~~` `^`up`^` `,,`dn`,,` {{{`}}}tick{{{`}}} a`::`b `|`cell`|` snake_case\n\n' +
      '`=` not a heading =\n\n`-` not an item\n\n`:`tag:\n\n= a `<`b`>` `{`c`}` `=` =\n',
  );
  // Read back, each paragraph holds the words as written: every escaped run is code, nothing else.
  const read = fromVimwiki(out).doc.blocks;
  const plain = (nodes) => nodes.map((n) => n.value).join('');
  assert.equal(plain(read[0].content), words);
  assert.ok(read[0].content.every((n) => n.type === 'text' || n.type === 'code'));
  assert.deepEqual(read.slice(1, 4).map((b) => [b.type, plain(b.content)]), [['paragraph', '= not a heading ='], ['paragraph', '- not an item'], ['paragraph', ':tag:']]);
  assert.equal(plain(read[4].content), 'a <b> {c} =');
  // A link's words a [[ ]] cannot hold go before the link; an image's alt loses its brackets.
  assert.equal(toVimwiki([p(t('x]]|y', link('https://example.com/a b')))]), 'x`]]|`y [[https://example.com/a%20b]]\n');
  assert.equal(toVimwiki([{ type: 'image', src: 'https://example.com/a.png', alt: 'a|b}}' }]), '{{https://example.com/a.png|a b}}\n');
  // Code holding a line of }}} cannot be fenced: it is escaped words.
  assert.equal(toVimwiki([{ type: 'code', value: 'a\n}}}\n' }]), 'a\n`}}}`\n');
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toVimwiki(structuredClone(GUIDE)), toVimwiki(structuredClone(GUIDE)));
});
