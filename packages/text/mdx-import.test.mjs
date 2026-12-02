// An MDX page imports as Markdown (mdx-import.js): ESM left out, Tabs as tabs, Admonitions as callouts,
// other components as their words, {expressions} as inline code; inside a fence nothing changes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { MDX_COMPONENT_KEPT_AS_WORDS, MDX_ESM_DROPPED, MDX_EXPRESSION_KEPT_AS_CODE, readMdx } from './index.js';
import { mdxToMarkdown } from './mdx-import.js';

const t = (value) => ({ type: 'text', value });
const code = (value) => ({ type: 'code', value, lang: 'sh' });
const read = (mdx) => {
  const out = readMdx(mdx);
  assert.deepEqual(validate({ blocks: out.blocks }), { ok: true });
  return out;
};

const PAGE = [
  "import Tabs from '@theme/Tabs';",
  "import TabItem from '@theme/TabItem';",
  '',
  'export const versions = {',
  "  stable: '2.1',",
  '};',
  '',
  '# Install',
  '',
  '<Tabs groupId="pm">',
  '  <TabItem value="npm" label="npm">',
  '',
  '  ```sh',
  '  npm i x',
  '  ```',
  '',
  '  </TabItem>',
  '  <TabItem value="pnpm">',
  '',
  '  ```sh',
  '  pnpm add x',
  '  ```',
  '',
  '  </TabItem>',
  '</Tabs>',
  '',
  '<Admonition type="warning" title="Careful">',
  '  Back up first.',
  '</Admonition>',
  '',
  '<Chart data={x} />',
  '',
  '{/* note */}',
  '',
  'Version {versions.stable} is out.',
].join('\n');

test('an MDX page: no ESM, Tabs as a tabs block of code tabs, an Admonition as a callout, Chart named once, {expression} as code', () => {
  const { blocks, notices } = read(PAGE);
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, content: [t('Install')] },
    { type: 'tabs', tabs: [{ label: 'npm', blocks: [code('npm i x')] }, { label: 'pnpm', blocks: [code('pnpm add x')] }] },
    { type: 'callout', tone: 'warning', title: 'Careful', content: [t('Back up first.')] },
    { type: 'paragraph', content: [t('Version '), { type: 'code', value: 'versions.stable' }, t(' is out.')] },
  ]);
  assert.equal(/import|export|Chart|note \*/.test(JSON.stringify(blocks)), false);
  assert.deepEqual(notices, [
    { code: MDX_ESM_DROPPED, path: '/blocks', line: 1, lines: 6, count: 3 },
    { code: MDX_COMPONENT_KEPT_AS_WORDS, path: '/blocks', line: 31, lines: 1, name: 'Chart', fix: 'write <Chart> as Markdown to keep more than its words' },
    { code: MDX_EXPRESSION_KEPT_AS_CODE, path: '/blocks', line: 35, lines: 1, count: 1, fix: 'write the value each {expression} shows as text' },
  ]);
});

const FENCED = ['```mdx', "import Tabs from '@theme/Tabs';", '', '<Tabs>', '  <TabItem value="a">{x}</TabItem>', '</Tabs>', '{/* note */}', '<Chart />', '```'].join('\n');

test('the same lines in a code fence stay code, word for word, with no notice', () => {
  assert.equal(mdxToMarkdown(FENCED).markdown, FENCED);
  const { blocks, notices } = read(FENCED);
  assert.deepEqual(blocks, [{ type: 'code', value: FENCED.split('\n').slice(1, -1).join('\n'), lang: 'mdx' }]);
  assert.deepEqual(notices, []);
});

test('front matter stays, a one-line Admonition is a callout, inline components keep their words, and notices keep the page\'s lines', () => {
  const page = ['---', 'title: Setup', '---', '', "<Admonition type=\"tip\">Use <Kbd>Ctrl</Kbd>{' '}and {props.key}.</Admonition>", '', '- a', '  - b', '', '  c', ''].join('\n');
  const { blocks, notices, front } = read(page);
  assert.equal(front.keys.title, 'Setup');
  assert.deepEqual(blocks[0], { type: 'callout', tone: 'success', content: [t('Use Ctrl and '), { type: 'code', value: 'props.key' }, t('.')] });
  assert.deepEqual(notices.map((n) => [n.code, n.line, n.name]), [
    [MDX_COMPONENT_KEPT_AS_WORDS, 5, 'Kbd'],
    [MDX_EXPRESSION_KEPT_AS_CODE, 5, undefined],
    ['list_item_split', 10, undefined],
  ]);
});

test('an Admonition inside an Admonition gets more colons, so the inner close does not end the outer', () => {
  const page = ['<Admonition type="warning">', '  Outer.', '  <Admonition type="tip">', '    Inner.', '  </Admonition>', '</Admonition>'].join('\n');
  assert.deepEqual(mdxToMarkdown(page).markdown.split('\n').filter(Boolean), ['::::warning', 'Outer.', ':::tip', 'Inner.', ':::', '::::']);
  const { blocks } = read(page);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].tone, 'warning');
  assert.match(JSON.stringify(blocks[0]), /"tone":"success"/);
});
