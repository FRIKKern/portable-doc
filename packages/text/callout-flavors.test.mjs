// The callouts option's 'mkdocs' and 'docusaurus': callouts as each site's admonitions, and tabs and
// code-tabs as its content tabs; import reads the admonitions and MkDocs tabs back as the same blocks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown, toPlainText } from './index.js';

const t = (value) => ({ type: 'text', value });
const code = (value) => ({ type: 'code', value, lang: 'sh' });
const INFO = {
  type: 'callout',
  tone: 'info',
  title: 'Before you start',
  content: [t('Check these.')],
  slots: { body: [{ type: 'list', ordered: false, items: [[t('Node 22')], [t('A clean tree')]] }] },
};
const FOLDED = { type: 'callout', tone: 'warning', title: 'Hidden', collapsible: true, collapsed: true, content: [t('Back up first.')] };
const TABS = {
  type: 'tabs',
  tabs: [
    { label: 'npm', blocks: [code('npm i x')] },
    { label: 'pnpm', blocks: [code('pnpm add x')] },
    { label: 'yarn', blocks: [code('yarn add x')] },
  ],
};
const DOC = [INFO, FOLDED, TABS];

const mkTab = (label, cmd) => [`=== "${label}"`, '', '    ```sh', `    ${cmd}`, '    ```'];
const duTab = (label, cmd) => [`<TabItem value="${label}" label="${label}">`, '', '```sh', cmd, '```', '', '</TabItem>'];

test("callouts 'mkdocs': !!! and ??? admonitions with the body indented four spaces, and === tabs", () => {
  const want = [
    '!!! note "Before you start"',
    '',
    '    Check these.',
    '',
    '    - Node 22',
    '    - A clean tree',
    '',
    '??? warning "Hidden"',
    '',
    '    Back up first.',
    '',
    ...mkTab('npm', 'npm i x'),
    '',
    ...mkTab('pnpm', 'pnpm add x'),
    '',
    ...mkTab('yarn', 'yarn add x'),
    '',
  ];
  assert.deepEqual(toMarkdown(DOC, { callouts: 'mkdocs' }).split('\n'), want);
});

test("callouts 'docusaurus': :::type[Title] admonitions and <Tabs> of <TabItem>, a blank line around each body", () => {
  const want = [
    ':::note[Before you start]',
    '',
    'Check these.',
    '',
    '- Node 22',
    '- A clean tree',
    '',
    ':::',
    '',
    ':::warning[Hidden]',
    '',
    'Back up first.',
    '',
    ':::',
    '',
    '<Tabs>',
    ...duTab('npm', 'npm i x'),
    ...duTab('pnpm', 'pnpm add x'),
    ...duTab('yarn', 'yarn add x'),
    '</Tabs>',
    '',
  ];
  assert.deepEqual(toMarkdown(DOC, { callouts: 'docusaurus' }).split('\n'), want);
});

test('each tone takes its type; ???+ is foldable and open; no title writes the type alone', () => {
  const kinds = { info: 'note', neutral: 'note', peace: 'note', success: 'tip', warning: 'warning', danger: 'danger', loss: 'danger', odd: 'note' };
  for (const [tone, kind] of Object.entries(kinds)) {
    const doc = [{ type: 'callout', tone, content: [t('Hi.')] }];
    assert.equal(toMarkdown(doc, { callouts: 'mkdocs' }), `!!! ${kind}\n\n    Hi.\n`, tone);
    assert.equal(toMarkdown(doc, { callouts: 'docusaurus' }), `:::${kind}\n\nHi.\n\n:::\n`, tone);
  }
  assert.equal(toMarkdown([{ type: 'callout', tone: 'success', collapsible: true, content: [t('Open.')] }], { callouts: 'mkdocs' }), '???+ tip\n\n    Open.\n');
});

test('a nested docusaurus admonition takes fewer colons than the one around it', () => {
  const doc = [{ type: 'callout', tone: 'info', title: 'Outer', content: [], slots: { body: [{ type: 'callout', tone: 'danger', content: [t('Inner.')] }] } }];
  const md = toMarkdown(doc, { callouts: 'docusaurus' });
  assert.equal(md, '::::note[Outer]\n\n:::danger\n\nInner.\n\n:::\n\n::::\n');
  assert.deepEqual(fromMarkdown(md), [{ type: 'callout', tone: 'info', title: 'Outer', content: [], slots: { body: [{ type: 'callout', tone: 'danger', content: [t('Inner.')] }] } }]);
});

test('import reads mkdocs output back as the same callouts and tabs, and docusaurus output as the same callouts', () => {
  assert.deepEqual(fromMarkdown(toMarkdown(DOC, { callouts: 'mkdocs' })), DOC);
  // Docusaurus has no folded admonition, so the fold is not written.
  const { collapsible, collapsed, ...open } = FOLDED;
  assert.deepEqual(fromMarkdown(toMarkdown([INFO, FOLDED], { callouts: 'docusaurus' })), [INFO, open]);
});

test('code-tabs are content tabs too, and plain text ignores the option', () => {
  const doc = [{ type: 'code-tabs', tabs: [{ label: 'Shell', language: 'sh', value: 'ls' }, { label: 'Shell', language: 'sh', value: 'pwd' }] }];
  assert.equal(toMarkdown(doc, { callouts: 'mkdocs' }), '=== "Shell"\n\n    ```sh\n    ls\n    ```\n\n=== "Shell"\n\n    ```sh\n    pwd\n    ```\n');
  assert.match(toMarkdown(doc, { callouts: 'docusaurus' }), /<TabItem value="shell" label="Shell">[\s\S]*<TabItem value="shell-2" label="Shell">/);
  assert.equal(toPlainText(DOC, { callouts: 'mkdocs' }), toPlainText(DOC));
});

test('callouts: another value names the four, and round-trip mode refuses mkdocs and docusaurus', () => {
  assert.throws(() => toMarkdown(DOC, { callouts: 'hugo' }), /'label', 'github', 'mkdocs' or 'docusaurus'/);
  for (const callouts of ['mkdocs', 'docusaurus']) assert.throws(() => toMarkdown(DOC, { mode: 'round-trip', callouts }), new RegExp(`callouts: '${callouts}'`));
});
