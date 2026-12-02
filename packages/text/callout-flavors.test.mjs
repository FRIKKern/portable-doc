// The callouts option's 'mkdocs' and 'docusaurus': callouts as those sites' admonitions and tabs as
// their content tabs, line for line; the MkDocs form reads back as the same blocks, and
// portable-doc render --callouts takes them.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fromMarkdown, toMarkdown } from './index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, '..', 'cli', 'bin', 'portable-doc.mjs');
const run = (args, input) => spawnSync(process.execPath, [bin, ...args], { input, encoding: 'utf8' });

const t = (value) => ({ type: 'text', value });
const code = (value) => ({ type: 'code', value, lang: 'sh' });
const DOC = [
  {
    type: 'callout',
    tone: 'info',
    title: 'Before you start',
    content: [t('Install the tools.')],
    slots: { body: [{ type: 'list', ordered: false, items: [[t('Node')], [t('Git')]] }] },
  },
  { type: 'callout', tone: 'warning', title: 'Hidden', collapsible: true, collapsed: true, content: [t('Only when asked.')] },
  {
    type: 'tabs',
    tabs: [
      { label: 'npm', blocks: [code('npm i x')] },
      { label: 'pnpm', blocks: [code('pnpm add x')] },
      { label: 'yarn', blocks: [code('yarn add x')] },
    ],
  },
];

const fenced = (cmd, pad = '') => [`${pad}\`\`\`sh`, `${pad}${cmd}`, `${pad}\`\`\``];

const MKDOCS = [
  '!!! note "Before you start"',
  '    Install the tools.',
  '',
  '    - Node',
  '    - Git',
  '',
  '??? warning "Hidden"',
  '    Only when asked.',
  '',
  '=== "npm"',
  '',
  ...fenced('npm i x', '    '),
  '',
  '=== "pnpm"',
  '',
  ...fenced('pnpm add x', '    '),
  '',
  '=== "yarn"',
  '',
  ...fenced('yarn add x', '    '),
  '',
];

const item = (value, label, cmd) => [`<TabItem value="${value}" label="${label}">`, '', ...fenced(cmd), '', '</TabItem>'];
const DOCUSAURUS = [
  "import Tabs from '@theme/Tabs';",
  "import TabItem from '@theme/TabItem';",
  '',
  ':::note[Before you start]',
  '',
  'Install the tools.',
  '',
  '- Node',
  '- Git',
  '',
  ':::',
  '',
  ':::warning[Hidden]',
  '',
  'Only when asked.',
  '',
  ':::',
  '',
  '<Tabs>',
  ...item('npm', 'npm', 'npm i x'),
  ...item('pnpm', 'pnpm', 'pnpm add x'),
  ...item('yarn', 'yarn', 'yarn add x'),
  '</Tabs>',
  '',
];

test("callouts 'mkdocs': admonitions with their body four spaces in, ??? when folded, and === content tabs, line for line", () => {
  assert.deepEqual(toMarkdown(DOC, { callouts: 'mkdocs' }).split('\n'), MKDOCS);
});

test("callouts 'docusaurus': :::type[title] admonitions and <Tabs> MDX with its imports, line for line", () => {
  assert.deepEqual(toMarkdown(DOC, { callouts: 'docusaurus' }).split('\n'), DOCUSAURUS);
});

test('the MkDocs form reads back as the same callouts and tabs', () => {
  assert.deepEqual(fromMarkdown(toMarkdown(DOC, { callouts: 'mkdocs' })), DOC);
});

test('each tone takes its type; ???+ is open; a nested Docusaurus admonition is closed by fewer colons than its outer one', () => {
  const kinds = { info: 'note', neutral: 'note', peace: 'note', success: 'tip', warning: 'warning', danger: 'danger', loss: 'danger' };
  for (const [tone, kind] of Object.entries(kinds)) {
    const say = [{ type: 'callout', tone, content: [t('Hi.')] }];
    assert.equal(toMarkdown(say, { callouts: 'mkdocs' }), `!!! ${kind}\n    Hi.\n`, tone);
    assert.equal(toMarkdown(say, { callouts: 'docusaurus' }), `:::${kind}\n\nHi.\n\n:::\n`, tone);
  }
  assert.equal(toMarkdown([{ type: 'callout', tone: 'info', collapsible: true, content: [t('Open.')] }], { callouts: 'mkdocs' }), '???+ note\n    Open.\n');
  const nested = [{ type: 'callout', tone: 'info', content: [t('Outer.')], slots: { body: [{ type: 'callout', tone: 'warning', content: [t('Inner.')] }] } }];
  const md = toMarkdown(nested, { callouts: 'docusaurus' });
  assert.equal(md, '::::note\n\nOuter.\n\n:::warning\n\nInner.\n\n:::\n\n::::\n');
  assert.deepEqual(fromMarkdown(md), nested);
});

test("a code-tabs block is === tabs for mkdocs; round-trip mode refuses both", () => {
  const tabs = [{ type: 'code-tabs', tabs: [{ label: 'JS', language: 'js', value: 'a()' }] }];
  assert.equal(toMarkdown(tabs, { callouts: 'mkdocs' }), '=== "JS"\n\n    ```js\n    a()\n    ```\n');
  for (const callouts of ['mkdocs', 'docusaurus']) assert.throws(() => toMarkdown(DOC, { mode: 'round-trip', callouts }), TypeError);
});

test('render --callouts docusaurus prints it; an unknown value is a usage error naming the three', () => {
  const doc = JSON.stringify({ blocks: DOC });
  const r = run(['render', '--format', 'markdown', '--callouts', 'docusaurus'], doc);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, DOCUSAURUS.join('\n'));
  assert.equal(run(['render', '--callouts', 'mkdocs'], doc).stdout, MKDOCS.join('\n'));
  const bad = run(['render', '--callouts', 'hugo'], doc);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /github, mkdocs or docusaurus/);
  assert.equal(run(['render', '--format', 'text', '--callouts', 'mkdocs'], doc).status, 2);
});
