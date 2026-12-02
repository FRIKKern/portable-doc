// The callouts option's site forms: 'mkdocs' writes !!! / ??? admonitions and === tabs, 'docusaurus'
// writes ::: admonitions and <Tabs> MDX; fromMarkdown reads the MkDocs form back as the same blocks,
// and portable-doc render --callouts takes both.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fromMarkdown, toMarkdown } from './index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, '..', 'cli', 'bin', 'portable-doc.mjs');
const cli = (args, input) => spawnSync(process.execPath, [bin, ...args], { cwd: path.join(here, '..', '..'), input, encoding: 'utf8' });

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });

const DOC = [
  {
    type: 'callout',
    tone: 'info',
    title: 'Before you start',
    content: [t('Check these:')],
    slots: { body: [{ type: 'list', ordered: false, items: [[t('Node 20')], [t('A terminal')]] }] },
  },
  { type: 'callout', tone: 'warning', title: 'Details', collapsible: true, collapsed: true, content: [t('Hidden at first.')] },
  {
    type: 'tabs',
    tabs: [
      { label: 'npm', blocks: [p('Use npm.')] },
      { label: 'pnpm', blocks: [p('Use pnpm.')] },
      { label: 'Yarn', blocks: [p('Use Yarn.')] },
    ],
  },
];

const MKDOCS = [
  '!!! note "Before you start"',
  '    Check these:',
  '',
  '    - Node 20',
  '    - A terminal',
  '',
  '??? warning "Details"',
  '    Hidden at first.',
  '',
  '=== "npm"',
  '',
  '    Use npm.',
  '',
  '=== "pnpm"',
  '',
  '    Use pnpm.',
  '',
  '=== "Yarn"',
  '',
  '    Use Yarn.',
  '',
].join('\n');

const DOCUSAURUS = [
  ':::note[Before you start]',
  '',
  'Check these:',
  '',
  '- Node 20',
  '- A terminal',
  '',
  ':::',
  '',
  ':::warning[Details]',
  '',
  'Hidden at first.',
  '',
  ':::',
  '',
  '<Tabs>',
  '<TabItem value="npm" label="npm">',
  '',
  'Use npm.',
  '',
  '</TabItem>',
  '<TabItem value="pnpm" label="pnpm">',
  '',
  'Use pnpm.',
  '',
  '</TabItem>',
  '<TabItem value="yarn" label="Yarn">',
  '',
  'Use Yarn.',
  '',
  '</TabItem>',
  '</Tabs>',
  '',
].join('\n');

const lines = (s) => s.split('\n');

test("callouts 'mkdocs': admonitions with their body indented four, ??? when collapsed, and === tabs", () => {
  assert.deepEqual(lines(toMarkdown(DOC, { callouts: 'mkdocs' })), lines(MKDOCS));
});

test("callouts 'mkdocs': fromMarkdown reads the output back as the same callouts and tabs", () => {
  assert.deepEqual(fromMarkdown(toMarkdown(DOC, { callouts: 'mkdocs' })), DOC);
});

test("callouts 'docusaurus': :::type[title] admonitions and <Tabs> of <TabItem> with a blank line around each body", () => {
  assert.deepEqual(lines(toMarkdown(DOC, { callouts: 'docusaurus' })), lines(DOCUSAURUS));
});

test('each tone takes the site name: info note, success tip, warning warning, danger danger', () => {
  const kinds = { info: 'note', neutral: 'note', success: 'tip', warning: 'warning', danger: 'danger', loss: 'danger' };
  for (const [tone, kind] of Object.entries(kinds)) {
    const doc = [{ type: 'callout', tone, content: [t('Hi.')] }];
    assert.equal(lines(toMarkdown(doc, { callouts: 'mkdocs' }))[0], `!!! ${kind}`, tone);
    assert.equal(lines(toMarkdown(doc, { callouts: 'docusaurus' }))[0], `:::${kind}`, tone);
  }
});

test("callouts 'mkdocs': a collapsible callout that is open is ???+; 'docusaurus': one callout in another takes more colons", () => {
  const open = [{ type: 'callout', tone: 'success', collapsible: true, content: [t('Shown.')] }];
  assert.equal(toMarkdown(open, { callouts: 'mkdocs' }), '???+ tip\n    Shown.\n');
  const nested = [{ type: 'callout', tone: 'info', content: [t('Out.')], slots: { body: [{ type: 'callout', tone: 'success', content: [t('In.')] }] } }];
  assert.equal(toMarkdown(nested, { callouts: 'docusaurus' }), '::::note\n\nOut.\n\n:::tip\n\nIn.\n\n:::\n\n::::\n');
});

test('code tabs are content tabs too', () => {
  const doc = [{ type: 'code-tabs', tabs: [{ label: 'sh', language: 'sh', value: 'ls' }] }];
  assert.equal(toMarkdown(doc, { callouts: 'mkdocs' }), '=== "sh"\n\n    ```sh\n    ls\n    ```\n');
});

test('callouts: an unknown value names the forms, and round-trip mode refuses mkdocs and docusaurus', () => {
  assert.throws(() => toMarkdown(DOC, { callouts: 'hugo' }), { name: 'TypeError', message: /'label', 'github', 'mkdocs' or 'docusaurus'/ });
  for (const callouts of ['mkdocs', 'docusaurus']) assert.throws(() => toMarkdown(DOC, { mode: 'round-trip', callouts }), TypeError);
});

test('render --callouts docusaurus prints it; an unknown value is a usage error naming the three', () => {
  const input = JSON.stringify({ blocks: DOC });
  const r = cli(['render', '--format', 'markdown', '--callouts', 'docusaurus'], input);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(lines(r.stdout), lines(DOCUSAURUS));
  const bad = cli(['render', '--callouts', 'hugo'], input);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /github, mkdocs or docusaurus/);
  const text = cli(['render', '--format', 'text', '--callouts', 'mkdocs'], input);
  assert.equal(text.status, 2);
});
