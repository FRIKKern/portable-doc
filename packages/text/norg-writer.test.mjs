// toNorg writes a doc as a Neorg note: the @document.meta block, * headings by level, the six marks, the
// three link kinds, .image, - and ~ lists nested by repeat with ( ) and (x) tasks, > quotes, $ definitions,
// @code and @math blocks, a callout as a quote opening with its tone in bold, ^ footnotes, ___ and @table.
// Doc text goes through one escape, so { } < > and Norg markup in it stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toNorg, writer } from './writers/norg.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  meta: { description: 'Notes for the trail', author: ['Ada', 'Bo'], tags: ['hiking', 'trail notes'], date: '2026-05-01' },
  blocks: [
    h(1, 'Setup'),
    p(t('Bring '), t('water', ['bold']), t(' '), t('cold', ['italic']), t(' '), t('lined', ['underline']), t(' '), t('old', ['strike']), t(' '), t('pd go', ['code']), t(' x'), t('2', ['sup']), t(' H'), t('2', ['sub']), t('O; see '), t('the trail', link('./trail.json')), t(' '), t('packing', link('#packing-list')), t(' '), t('the wiki', link('https://example.com/wiki')), t(' and '), t('bad', link('javascript:alert(1)'))),
    h(2, 'Packing list'),
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', task: true, items: [{ content: [t('bread')], checked: true }, { content: [t('cheese')] }] }] }, [t('Tent')]] },
    { type: 'list', ordered: true, items: [[t('Pack')], [t('Go')]] },
    h(3, 'Words'),
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }] },
    { type: 'blockquote', content: [t('Leave no trace')], cite: 'Park sign' },
    { type: 'code', lang: 'sh', value: 'echo "{x}"\n@end\ndone\n' },
    { type: 'equation', tex: 'E = mc^2', display: true },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')], slots: { body: [p(t('Watch the sky'))] } },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]]] },
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'Check the forecast.' }] },
    h(1, 'Home'),
  ],
};

const BODY = [
  '* Setup',
  '',
  // Another doc is {:path:}, a section {# heading}, an address {url}; a refused address is its words.
  'Bring *water* /cold/ _lined_ -old- `pd go` x^2^ H,2,O; see {:trail:}[the trail] {# packing list}[packing] {https://example.com/wiki}[the wiki] and bad',
  '',
  '** Packing list',
  '',
  '- Food',
  '-- (x) bread',
  '-- ( ) cheese',
  '- Tent',
  '',
  '~ Pack',
  '~ Go',
  '',
  '*** Words',
  '',
  '$ Cairn',
  'A pile of stones',
  '',
  '> Leave no trace',
  '> — Park sign',
  '',
  // A line of only @end gets a backslash: the block ends only at the last line.
  '@code sh',
  'echo "{x}"',
  '\\@end',
  'done',
  '@end',
  '',
  '@math',
  'E = mc^2',
  '@end',
  '',
  '> *Warning — Storms* Turn back early',
  '> Watch the sky',
  '',
  '.image https://example.com/map.png',
  '',
  'The map',
  '',
  '@table',
  'Item | Weight',
  'Tent | 2 kg',
  '@end',
  '',
  '___',
  '',
  '* Home',
  '',
  '^ 1',
  'Check the forecast.',
  '',
].join('\n');

test('a doc with meta, three heading levels, every mark, each link kind, lists, tasks, a quote, terms, code, math, a callout, an image, a table, a divider and a footnote writes the expected .norg', () => {
  const meta = ['@document.meta', 'title: Field guide', 'description: Notes for the trail', 'authors: [', '  Ada', '  Bo', ']', 'categories: [', '  hiking', '  trail notes', ']', 'created: 2026-05-01', 'version: 1.1.1', '@end', '', ''].join('\n');
  assert.equal(toNorg(GUIDE), meta + BODY);
  // render --format norg writes the same; the registry writes the blocks alone, with no meta block.
  assert.equal(writer.format.write(GUIDE), toNorg(GUIDE));
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, BODY);
  // An empty doc is its meta block alone; a heading deeper than six stays at six; a nested quote gains a >.
  assert.equal(toNorg({ blocks: [] }), '@document.meta\nversion: 1.1.1\n@end\n');
  assert.equal(toNorg([h(9, 'Deep')], { body: true }), '****** Deep\n');
  assert.equal(toNorg([{ type: 'callout', tone: 'danger', content: [], slots: { body: [{ type: 'quote', content: [t('Inner')] }] } }], { body: true }), '> *Danger*\n>> Inner\n');
});

test('text holding { } < > * / and other Norg markup stays text, through the one escape', () => {
  const out = toNorg([p(t('{x} <script>alert(1)</script> *b* /i/ _u_ -s- `c` ^p^ ,b, [w] | !x! %y% $z$ &v& \\ ok')), p(t('> not a quote')), p(t('@code not a tag')), p(t('.image not one')), h(2, '* not <b> a heading')], { body: true });
  assert.equal(
    out,
    [
      '\\{x\\} \\<script\\>alert(1)\\<\\/script\\> \\*b\\* \\/i\\/ \\_u\\_ \\-s\\- \\`c\\` \\^p\\^ \\,b\\, \\[w\\] \\| \\!x\\! \\%y\\% \\$z\\$ \\&v\\& \\\\ ok',
      '\\> not a quote',
      '\\@code not a tag',
      '\\.image not one',
      '** \\* not \\<b\\> a heading',
      '',
    ].join('\n\n').replace(/\n\n$/, '\n'),
  );
  // Every { } < > * / in the doc's text is behind a backslash, so none is a link, a target or a mark.
  assert.doesNotMatch(out.replace(/^\*\* /m, ''), /(?<!\\)[{}<>*/]/);
  // A link's words and an address's braces are escaped too; meta values are one line each.
  assert.equal(toNorg([p(t('a {b} *c*', link('https://example.com/a b}')))], { body: true }), '{https://example.com/a%20b%7D}[a \\{b\\} \\*c\\*]\n');
  assert.equal(toNorg({ title: 'Two\nlines', meta: { tags: ['@end'] }, blocks: [] }), '@document.meta\ntitle: Two lines\ncategories: [\n  \\@end\n]\nversion: 1.1.1\n@end\n');
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toNorg(structuredClone(GUIDE)), toNorg(structuredClone(GUIDE)));
});
