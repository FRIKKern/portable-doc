// An .mdx page (mdx-import.js) imports with its import and export statements left out, <Tabs> as a
// tabs block, <Admonition> as a callout and any other component kept as its words, with notices;
// in a fence the same lines stay code.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { readMdx } from './index.js';

const t = (value) => ({ type: 'text', value });
const code = (value) => ({ type: 'code', value, lang: 'sh' });
const read = (mdx) => {
  const out = readMdx(mdx);
  assert.deepEqual(validate({ blocks: out.blocks }), { ok: true }, mdx);
  return out;
};
const mdxCodes = (notices) => notices.filter((n) => n.code.startsWith('mdx_'));

const PAGE = [
  '---',
  'title: Install',
  '---',
  "import Tabs from '@theme/Tabs';",
  'import TabItem from "@theme/TabItem";',
  'export const meta = {',
  '  draft: true,',
  '};',
  '',
  '# Install',
  '',
  '{/* note */}',
  '',
  '<Tabs>',
  '  <TabItem value="npm" label="npm">',
  '',
  '```sh',
  'npm i x',
  '```',
  '',
  '  </TabItem>',
  '  <TabItem value="pnpm">',
  '',
  '```sh',
  'pnpm add x',
  '```',
  '',
  '  </TabItem>',
  '</Tabs>',
  '',
  '<Admonition type="warning" title="Careful">',
  '  Back up first.',
  '</Admonition>',
  '',
  '<Chart',
  '  data={x}',
  '/>',
  '',
  'Hello {props.name}.',
].join('\n');

test('an .mdx page: statements left out, Tabs a tabs block of code tabs, Admonition a callout, Chart named in a notice', () => {
  const { blocks, notices, front } = read(PAGE);
  assert.deepEqual(front.keys, { title: 'Install' });
  assert.deepEqual(blocks.map((b) => b.type), ['heading', 'tabs', 'callout', 'paragraph']);
  assert.deepEqual(blocks[1], {
    type: 'tabs',
    tabs: [
      { label: 'npm', blocks: [code('npm i x')] },
      { label: 'pnpm', blocks: [code('pnpm add x')] },
    ],
  });
  assert.deepEqual(blocks[2], { type: 'callout', tone: 'warning', title: 'Careful', content: [t('Back up first.')] });
  const json = JSON.stringify(blocks);
  for (const gone of ['import', 'export', '@theme', 'draft', 'note', 'Chart', '<', ':::']) assert.ok(!json.includes(gone), gone);
  assert.ok(json.includes('{props.name}'));
  assert.deepEqual(mdxCodes(notices).map(({ code: c, line, name, count }) => ({ code: c, line, ...(name ? { name } : {}), ...(count ? { count } : {}) })), [
    { code: 'mdx_statements_dropped', line: 4, count: 3 },
    { code: 'mdx_component_kept_as_words', line: 35, name: 'Chart' },
    { code: 'mdx_expressions_kept_as_code', line: 39, count: 1 },
  ]);
});

test('another component keeps its children as Markdown, named once', () => {
  const { blocks, notices } = read('<Card title="A">\n\nOne **bold** word.\n\n</Card>\n\n<Card>\nTwo.\n</Card>');
  assert.deepEqual(blocks.map((b) => b.type), ['paragraph', 'paragraph']);
  assert.ok(!JSON.stringify(blocks).includes('Card'));
  assert.deepEqual(mdxCodes(notices).map((n) => n.name), ['Card']);
});

test('in a fence the same lines stay code, with no notice', () => {
  const inner = "import Tabs from '@theme/Tabs';\nexport const x = 1;\n<Chart data={x} />\n{/* note */}\nHello {name}.";
  const { blocks, notices } = read(`\`\`\`mdx\n${inner}\n\`\`\``);
  assert.deepEqual(blocks, [{ type: 'code', value: inner, lang: 'mdx' }]);
  assert.deepEqual(mdxCodes(notices), []);
});
