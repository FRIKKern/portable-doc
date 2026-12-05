// toNorg writes a doc as a Neorg .norg note: an @document.meta block from the title and meta, then Norg:
// * headings, * / _ - ^ , and `code` marks, {address}[words], {:doc:}[words] and {# heading}[words]
// links, .image lines, - and ~ lists with ( ) and (x) tasks, > quotes, $ terms, @code, @math and
// @table blocks, a callout as a quote led by its tone in bold, ^ footnotes and ___ dividers. Doc text
// goes through one escape, so { } < > * / and the like in it stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toNorg } from './norg.js';
import { writer } from './writers/norg.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  meta: { description: 'Notes for the trail', author: 'Ada Lane', tags: ['hiking', 'trail notes'], date: '2026-12-01T09:00:00Z' },
  blocks: [
    { type: 'heading', level: 1, content: [t('Setup')] },
    { type: 'heading', level: 2, content: [t('Gear')], id: 'kit' },
    { type: 'heading', level: 8, content: [t('Deep')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(' '), t('under', ['underline']), t(' '), t('old', ['strike']), t(' '), t('pd go', ['code']), t(', x'), t('2', ['sup']), t(' and H'), t('2', ['sub']), t('O.')),
    p(t('See '), t('the trail', link('./maps/trail.json')), t(', '), t('the wiki', link('https://example.com/wiki?q=a b')), t(', '), t('the kit', link('#kit')), t(', '), t('setup', link('#setup')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, { content: [t('Chores')], children: [{ type: 'list', task: true, items: [{ content: [t('Pack')], checked: true }, { content: [t('Leave')] }] }] }] },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'code', lang: 'sh', value: 'echo "{x}"\n@end\ndone\n' },
    { type: 'equation', display: true, tex: 'e = mc^2' },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')], slots: { body: [{ type: 'blockquote', content: [t('Really.')] }] } },
    { type: 'figure', caption: 'Pack weights', child: { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('- 1 kg')]]] } },
    { type: 'footnote', notes: [{ text: 'Check the forecast.' }] },
    { type: 'divider' },
  ],
};

test('a doc with meta, headings, every mark, each link kind, an image, nested and task lists, a quote, terms, code, math, a callout, a table, a footnote and a divider writes the expected .norg', () => {
  assert.equal(
    toNorg(GUIDE),
    [
      '@document.meta\ntitle: Field guide\ndescription: Notes for the trail\nauthors: Ada Lane\ncategories: [\n  hiking\n  trail notes\n]\ncreated: 2026-12-01\nversion: 1.1.1\n@end',
      '* Setup',
      '** Gear',
      // Norg has six levels: a deeper heading is written at the sixth.
      '****** Deep',
      // A mark inside a word gets Norg's link modifier : beside it.
      'Bring *water*, /cold/ _under_ -old- `pd go`, x:^2^ and H:,2,:O.',
      'See {:maps/trail:}[the trail], {https://example.com/wiki?q=a%20b}[the wiki], {# Gear}[the kit], {# Setup}[setup] and bad.',
      '.image https://example.com/map.png\n\n/The map/',
      '- Food\n~~ bread\n~~ cheese\n- Chores\n-- (x) Pack\n-- ( ) Leave',
      '> Leave no trace.\n> — The ranger',
      '$ Cairn\nA pile of stones\n\n$ Blaze\nA painted mark',
      // A line of only @end in the source gets a \: the block ends only at the last line.
      '@code sh\necho "{x}"\n\\@end\ndone\n@end',
      '@math\ne = mc^2\n@end',
      '> *Warning — Storms*\n> Turn back early\n>> Really.',
      // A - a cell starts with could close a -strike- span: it is escaped.
      '@table\nItem | Weight\n-\nTent | 2 kg\nStove | \\- 1 kg\n@end',
      '/Pack weights/',
      '___',
      '^ 1\nCheck the forecast.',
    ].join('\n\n') + '\n',
  );
  // render --format norg writes the same, and the registry writes the body alone.
  assert.equal(writer.format.write(GUIDE), toNorg(GUIDE));
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, toNorg(GUIDE).split('@end\n\n').slice(1).join('@end\n\n'));
  // No meta and no title: the meta block is the version alone; a date that is no date is left out.
  assert.equal(toNorg({ meta: { date: 'soon', author: [{ name: 'A' }, 'B'] }, blocks: [] }), '@document.meta\nauthors: [\n  A\n  B\n]\nversion: 1.1.1\n@end\n\n');
});

test('text holding { } < > * / and other Norg markup stays text, through the one escape', () => {
  const out = toNorg([p(t('{:x:}[y] <script>alert(1)</script> *no* /no/ _no_ -no- `no` ^no^ $no$ !no! %no% &no& |no| a\\b x~')), p(t('* not a heading')), p(t('@end')), { type: 'heading', level: 1, content: [t('a <b> {c}')] }], { body: true });
  assert.equal(
    out,
    '\\{:x:\\}\\[y\\] \\<script\\>alert(1)\\<\\/script\\> \\*no\\* \\/no\\/ \\_no\\_ \\-no\\- \\`no\\` \\^no\\^ \\$no\\$ \\!no\\! \\%no\\% \\&no\\& \\|no\\| a\\\\b x\\~\n\n' +
      '\\* not a heading\n\n\\@end\n\n* a \\<b\\> \\{c\\}\n',
  );
  for (const ch of ['{', '}', '<', '>']) assert.ok(!out.replace(/\\./g, '').includes(ch), `${ch} is escaped`);
  // A link's words are escaped inside [ ], its address has no } or ] to end it early.
  assert.equal(toNorg([p(t('a] {b}', link('https://example.com/}]')))], { body: true }), '{https://example.com/%7D%5D}[a\\] \\{b\\}]\n');
  // Meta values are one line each; one that would end the block or open a list is escaped.
  assert.equal(toNorg({ title: '@end\nnow', meta: { tags: ['[x]'] }, blocks: [] }), '@document.meta\ntitle: \\@end now\ncategories: [\n  \\[x]\n]\nversion: 1.1.1\n@end\n\n');
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toNorg(structuredClone(GUIDE)), toNorg(structuredClone(GUIDE)));
});
