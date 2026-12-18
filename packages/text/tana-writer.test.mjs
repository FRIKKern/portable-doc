// toTana writes a doc as Tana Paste: %%tana%%, the title and meta.tags as the root node, then each
// block a node under it, two spaces an indent: a heading holds the blocks under it, a nested list
// nests, a task item opens with [ ] or [x], bold terms are term:: definition fields, a table row is a
// node with header:: value fields, code a ``` fence node, a callout its tone in bold. Doc text goes
// through one escape, so :: [[ # %% and marks in it stay text, and { } < > are written as they are.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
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

// A fence drops the line ends at the end of its source; a run of them anywhere is cut by one walk back
// from the end, not /\n+$/ tried again from each line end of the run.
test('code, a diff or a displayed equation holding a long run of line ends is written in linear time', () => {
  const n = 100_000;
  const run = '\n'.repeat(n);
  const gap = '\n'.repeat(n - 1);
  assert.equal(underBudget(250, () => toTana([{ type: 'code', value: `a${run}b` }], { body: true })), `- \`\`\`\n  a\n${gap}  b\n  \`\`\`\n`);
  assert.equal(underBudget(250, () => toTana([{ type: 'code', value: `a${run}\r` }], { body: true })), `- \`\`\`\n  a\n${gap}  \r\n  \`\`\`\n`);
  assert.equal(underBudget(250, () => toTana([{ type: 'diff', diff: `-a${run}+b` }], { body: true })), `- \`\`\`diff\n  -a\n${gap}  +b\n  \`\`\`\n`);
  assert.equal(underBudget(250, () => toTana([{ type: 'equation', tex: `x${run}y`, display: true }], { body: true })), `- \`\`\`latex\n  x\n${gap}  y\n  \`\`\`\n`);
  // The line ends at the end are dropped, and only those: a \r or a line separator stays.
  assert.equal(underBudget(250, () => toTana([{ type: 'code', value: `a${run}` }], { body: true })), '- ```\n  a\n  ```\n');
  assert.equal(underBudget(250, () => toTana([{ type: 'code', value: run }], { body: true })), '');
  assert.equal(toTana([{ type: 'code', value: 'a\n\n\r\n\n' }], { body: true }), '- ```\n  a\n\n  \r\n  ```\n');
  assert.equal(toTana([{ type: 'code', value: 'a\u2028\n' }], { body: true }), '- ```\n  a\u2028\n  ```\n');
  assert.equal(toTana([{ type: 'code', value: '' }], { body: true }), '');
});

// A text run's marks hug its words, the spaces around stay outside, innermost (its last mark) first;
// they are put on in one pass, not by trimming the whole text again for each mark.
test('a text run with many marks is written in linear time, its marks around the words and the spaces outside', () => {
  assert.equal(toTana([p(t('a'), t(' w ', ['bold', 'italic']), t('b'))], { body: true }), '- a **__w__** b\n');
  assert.equal(toTana([p(t('a'), t(' \u2028w\u00a0', ['strike', 'mark', 'bold']), t('b'))], { body: true }), '- a ~~^^**w**^^~~ b\n');
  assert.equal(toTana([p(t('a'), t('  ', ['bold', 'italic']), t('b'))], { body: true }), '- a b\n');
  assert.equal(toTana([p(t('a'), t('w', []), t('b'))], { body: true }), '- awb\n');
  // A mark Tana has no form for is its words; code is one trimmed line in backticks, inside the other marks.
  assert.equal(toTana([p(t('a'), t(' c ', ['code', 'bold', 'underline']), t('b'))], { body: true }), '- a**`c`**b\n');
  const k = 100_000;
  const words = 'x'.repeat(k);
  assert.equal(underBudget(250, () => toTana([p(t(words, Array(k).fill('bold')))], { body: true })), `- ${'**'.repeat(k)}${words}${'**'.repeat(k)}\n`);
  assert.equal(
    underBudget(250, () => toTana([p(t('a'), t(` ${words} `, Array.from({ length: k }, (_, i) => (i % 2 ? 'italic' : 'strike'))), t('b'))], { body: true })),
    `- a ${'~~__'.repeat(k / 2)}${words}${'__~~'.repeat(k / 2)} b\n`,
  );
  // Blank words under many marks are written as they are, read once.
  assert.equal(underBudget(250, () => toTana([p(t('a'), t(' '.repeat(200_000), Array(20_000).fill('bold')), t('b'))], { body: true })), '- a b\n');
});

// A keyed table's columns may share a key, so one row value fills many cells: each value is read once.
test('a table whose columns share a key is written in linear time, each cell as before', () => {
  const n = 100_000;
  const columns = Array.from({ length: n }, () => ({ key: 'x', text: 'X' }));
  assert.equal(underBudget(250, () => toTana([{ type: 'table', columns, rows: [{ x: ' '.repeat(n) }] }], { body: true })), `- X\n  -\n${'    - X::\n'.repeat(n - 1)}`);
  assert.equal(underBudget(250, () => toTana([{ type: 'table', columns, rows: [{ x: `a ${' '.repeat(n)}b` }] }], { body: true })), `- X\n  - a b\n${'    - X:: a b\n'.repeat(n - 1)}`);
  // Shared, odd and number cells write as they did: a shared object each time, 0 and -0 both 0.
  const shared = [t('s*')];
  const odd = [{ key: 'a', text: 'A:' }, { key: 'a', text: 'B' }, { key: 'b', text: 'C' }, { key: 'c', text: 'D' }, { key: 'd', text: 'E' }];
  assert.equal(
    toTana([{ type: 'table', columns: odd, rows: [{ a: shared, b: 0, c: -0, d: NaN }, { a: null, b: shared, c: '0', d: shared }] }], { body: true }),
    '- A:\n  - s\\*\n    - B:: s\\*\n    - C:: 0\n    - D:: 0\n    - E::\n  -\n    - B::\n    - C:: s\\*\n    - D:: 0\n    - E:: s\\*\n',
  );
});
