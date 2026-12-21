// An MDX page (Docusaurus, Nextra, Astro) imports as its Markdown: import and export lines left
// out, <Tabs> a tabs block, <Admonition> a callout, other components their words with a notice
// (mdx-import.js); in a fence the same lines stay code.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readMdx } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const code = (value) => ({ type: 'code', value, lang: 'sh' });
const read = (mdx) => {
  const out = readMdx(mdx);
  assert.deepEqual(validate({ blocks: out.blocks }), { ok: true }, mdx);
  return out;
};
const lineOf = (text, needle) => text.split('\n').findIndex((l) => l.includes(needle)) + 1;

const PAGE = [
  "import Tabs from '@theme/Tabs';",
  "import TabItem from '@theme/TabItem';",
  'export const sizes = {',
  '  small: 1,',
  '',
  '  large: 2,',
  '};',
  '',
  'Install it.',
  '',
  '<Tabs>',
  '  <TabItem value="npm" label="npm">',
  '',
  '    ```sh',
  '    npm i x',
  '    ```',
  '',
  '  </TabItem>',
  '  <TabItem value="pnpm" label="pnpm">',
  '',
  '    ```sh',
  '    pnpm add x',
  '    ```',
  '',
  '  </TabItem>',
  '</Tabs>',
  '',
  '<Admonition type="warning" title="Careful">',
  'Back up first.',
  '</Admonition>',
  '',
  '<Chart data={sizes} />',
  '',
  '{/* note */}',
  '',
  'Done.',
].join('\n');

test('imports and exports are left out, Tabs is a tabs block of code tabs, Admonition a callout, the Chart noticed', () => {
  const { blocks, notices } = read(PAGE);
  assert.deepEqual(blocks, [
    p('Install it.'),
    {
      type: 'tabs',
      tabs: [
        { label: 'npm', blocks: [code('npm i x')] },
        { label: 'pnpm', blocks: [code('pnpm add x')] },
      ],
    },
    { type: 'callout', tone: 'warning', title: 'Careful', content: [t('Back up first.')] },
    p('Done.'),
  ]);
  const text = JSON.stringify(blocks);
  for (const gone of ['import', 'export', '@theme', 'sizes', 'Chart', 'note', 'TabItem', 'Admonition']) assert.ok(!text.includes(gone), gone);
  assert.deepEqual(notices, [
    { code: 'mdx_esm_dropped', path: '/blocks', line: 1, count: 3 },
    { code: 'mdx_component_kept_as_text', path: '/blocks', line: lineOf(PAGE, '<Chart'), name: 'Chart' },
  ]);
});

test('in a fence the same lines stay code', () => {
  const { blocks, notices } = read(`~~~mdx\n${PAGE}\n~~~`);
  assert.deepEqual(blocks, [{ type: 'code', value: PAGE, lang: 'mdx' }]);
  assert.deepEqual(notices, []);
});

test('a component among words keeps its words, an {expression} keeps its source as inline code, lowercase HTML stays', () => {
  const mdx = ['Press <Kbd>Ctrl</Kbd> now.', '', 'Total: {count * 2} items, `{kept}` as is.', '', '<Steps>', '', 'First.', '', '</Steps>'].join('\n');
  const { blocks, notices } = read(mdx);
  assert.deepEqual(blocks, [
    p('Press Ctrl now.'),
    { type: 'paragraph', content: [t('Total: '), { type: 'code', value: '{count * 2}' }, t(' items, '), { type: 'code', value: '{kept}' }, t(' as is.')] },
    p('First.'),
  ]);
  assert.deepEqual(notices, [
    { code: 'mdx_component_kept_as_text', path: '/blocks', line: 1, name: 'Kbd' },
    { code: 'mdx_component_kept_as_text', path: '/blocks', line: 5, name: 'Steps' },
    { code: 'mdx_expression_kept_as_code', path: '/blocks', line: 3, count: 1 },
  ]);
});

test('Nextra tabs take their labels from items, a nested Admonition gets the outer colons, a Docusaurus :::tip is a callout', () => {
  const mdx = [
    "<Tabs items={['pnpm', 'npm']}>",
    '<Tabs.Tab>',
    'One.',
    '</Tabs.Tab>',
    '<Tabs.Tab>',
    'Two.',
    '</Tabs.Tab>',
    '</Tabs>',
    '',
    '<Admonition type="info">',
    'Outer.',
    '',
    '<Admonition type="tip">',
    'Inner.',
    '</Admonition>',
    '</Admonition>',
    '',
    ':::tip',
    'Fast.',
    ':::',
  ].join('\n');
  const { blocks, notices } = read(mdx);
  assert.deepEqual(blocks, [
    { type: 'tabs', tabs: [{ label: 'pnpm', blocks: [p('One.')] }, { label: 'npm', blocks: [p('Two.')] }] },
    { type: 'callout', tone: 'info', content: [t('Outer.')], slots: { body: [{ type: 'callout', tone: 'success', content: [t('Inner.')] }] } },
    { type: 'callout', tone: 'success', content: [t('Fast.')] },
  ]);
  assert.deepEqual(notices, []);
});

test('front matter stays the title, and a word that only starts with import is prose', () => {
  const { blocks, front, notices } = read('---\ntitle: Guide\n---\nimport the file first.\n');
  assert.deepEqual(front.keys, { title: 'Guide' });
  assert.deepEqual(blocks, [p('import the file first.')]);
  assert.deepEqual(notices, []);
});

test('lines that start with import or export but are no ESM are read once each: 20,000 of them finish in under 1 s', () => {
  for (const line of ['import a\n', 'export (\n', 'import {\n', 'export {\n']) {
    const { blocks } = underBudget(1000, () => readMdx(line.repeat(20_000)));
    assert.deepEqual(validate({ blocks }), { ok: true }, line);
  }
  // The same statements still go where they are ESM: a multi-line export whose brackets close past a blank line, then prose.
  const esm = readMdx("import a from 'a';\nexport const x = {\n\n  y: 1,\n};\nimport b from 'b';\n\nimport\n  the file.\n\nexport (\nmore\n");
  assert.deepEqual(esm.blocks, [p('import the file.'), p('export ( more')]);
  assert.deepEqual(esm.notices, [{ code: 'mdx_esm_dropped', path: '/blocks', line: 1, count: 3 }]);
  // An import whose from comes many lines down, and one whose brackets never close, which reads to the blank line.
  const far = readMdx(`import {\n${'  a,\n'.repeat(5000)}} from 'x';\n\ntext\n\nexport const y = (\n1\n\nafter\n`);
  assert.deepEqual(far.blocks, [p('text'), p('after')]);
});

test('an Admonition title keeps its backslashes as written: a JSX string holds no escapes', () => {
  const { blocks } = read('<Admonition type="tip" title="C:\\dir \\*x\\* [y]">\n\nBody.\n\n</Admonition>\n');
  assert.deepEqual(blocks, [{ type: 'callout', tone: 'success', title: 'C:\\dir \\*x\\* [y]', content: [t('Body.')] }]);
});
