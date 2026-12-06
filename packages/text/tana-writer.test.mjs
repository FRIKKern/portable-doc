// toTana writes a doc as Tana Paste: %%tana%%, the title and meta.tags as the root node, then each
// block a node under it, two spaces an indent: a heading holds the blocks under it, a nested list
// nests, a task item opens with [ ] or [x], bold terms are term:: definition fields, a table row is a
// node with header:: value fields, code a ``` fence node, a callout its tone in bold. Doc text goes
// through one escape, so :: [[ # %% and marks in it stay text, and { } < > are written as they are.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toTana } from './tana.js';
import { writer } from './writers/tana.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  meta: { tags: ['hiking', 'trail notes'] },
  blocks: [
    p(t('Read this first.')),
    h(1, 'Setup'),
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(', '), t('old', ['strike']), t(', '), t('bright', ['mark']), t(', '), t('pd go', ['code']), t('; see '), t('the trail', link('./trail.json')), t(', '), t('the wiki', link('https://example.com/wiki')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    h(2, 'Packing'),
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', task: true, items: [{ content: [t('bread')], checked: true }, { content: [t('cheese')] }] }] }, [t('Tent')]] },
    h(3, 'Words'),
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    h(2, 'On the trail'),
    { type: 'code', lang: 'sh', value: 'echo "{{x}}"\n```\ndone\n' },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')], slots: { body: [p(t('Watch the sky'))] } },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'figure', caption: 'Pack weights', child: { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] } },
    { type: 'divider' },
    h(1, 'Home'),
    p(t('Dry the tent.')),
  ],
};

test('a doc with tags, three heading levels, every mark, links, lists, terms, code, a callout, an image and a table writes the expected Tana Paste tree', () => {
  assert.equal(
    toTana(GUIDE),
    [
      '%%tana%%',
      '- Field guide #hiking #[[trail notes]]',
      '  - Read this first.',
      '  - Setup',
      // Another doc is a [[reference]]; a refused address is its words.
      '    - Bring **water**, __cold__, ~~old~~, ^^bright^^, `pd go`; see [[the trail]], [the wiki](https://example.com/wiki) and bad.',
      '    - Packing',
      '      - Food',
      '        - [x] bread',
      '        - [ ] cheese',
      '      - Tent',
      '      - Words',
      '        - Cairn:: A pile of stones',
      '        - Blaze:: A painted mark',
      '    - On the trail',
      // A line of only ``` gets a space before it: the fence ends only at the last line.
      '      - ```sh',
      '        echo "{{x}}"',
      '         ```',
      '        done',
      '        ```',
      '      - **Warning — Storms** Turn back early',
      '        - Watch the sky',
      '      - ![The map](https://example.com/map.png)',
      '      - Pack weights — Item',
      '        - Tent',
      '          - Weight:: 2 kg',
      '        - Stove',
      '          - Weight:: 1 kg',
      '  - Home',
      '    - Dry the tent.',
      '',
    ].join('\n'),
  );
  // render --format tana writes the same; the registry writes the blocks alone, with no root node.
  assert.equal(writer.format.write(GUIDE), toTana(GUIDE));
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, toTana(GUIDE).split('\n').slice(2).map((l) => l.slice(2)).join('\n'));
  // No title and no tags: the blocks are the top nodes; a tag of odd characters keeps its words.
  assert.equal(toTana({ blocks: [p(t('one'))] }), '%%tana%%\n- one\n');
  assert.equal(toTana({ meta: { tags: ['[[odd]] #tag'] }, blocks: [] }), '%%tana%%\n- #[[odd tag]]\n');
});

test('text holding :: [[ #tag %% marks { } < > stays text, through the one escape', () => {
  const out = toTana([p(t('{x} <script>alert(1)</script> [[Page]] #tag key:: value %%tana%% **b** __i__ ~~s~~ ^^h^^ `c` \\ ok')), p(t('- not a bullet')), h(2, '!! not a <b> heading')], { body: true });
  assert.equal(
    out,
    '- {x} <script>alert(1)</script> \\[\\[Page\\]\\] \\#tag key:\\: value %\\%tana%\\% \\*\\*b\\*\\* \\_\\_i\\_\\_ \\~\\~s\\~\\~ \\^\\^h\\^\\^ \\`c\\` \\\\ ok\n' +
      '- \\- not a bullet\n' +
      '- \\!! not a <b> heading\n',
  );
  // { } < > are no Tana Paste: they are written as they are, as text, never as a node, field or reference.
  for (const ch of ['{x}', '<script>', '</script>', '<b>']) assert.ok(out.includes(ch), `${ch} is text`);
  for (const markup of ['[[', '::', '%%', '**', '__', '~~', '^^']) assert.ok(!out.includes(markup), `${markup} is escaped`);
  assert.doesNotMatch(out, /(?<!\\)#/, 'each # is escaped, so no tag is made');
  // A link's words and a table's header are escaped too; a title is one line.
  assert.equal(toTana([p(t('a [b] #c', link('https://example.com/a b')))], { body: true }), '- [a \\[b\\] \\#c](https://example.com/a%20b)\n');
  assert.equal(toTana([{ type: 'table', head: [[t('K::')], [t('V#')]], rows: [[[t('1')], [t('{2}')]]] }], { body: true }), '- K:\\:\n  - 1\n    - V\\#:: {2}\n');
  assert.equal(toTana({ title: 'Two\nlines', blocks: [] }), '%%tana%%\n- Two lines\n');
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toTana(structuredClone(GUIDE)), toTana(structuredClone(GUIDE)));
});
