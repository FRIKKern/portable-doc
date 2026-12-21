// MkDocs and Docusaurus admonitions import as callouts, and MkDocs content tabs as one tabs block
// (admonition-import.js); in a fence they stay code.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown, readMarkdown, toMarkdown } from './index.js';
import { parsedWork } from './from-markdown.js';
import { planText } from './import-work.js';

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const read = (md) => {
  const blocks = fromMarkdown(md);
  assert.deepEqual(validate({ blocks }), { ok: true }, md);
  return blocks;
};
const tab = (label, cmd) => [`=== "${label}"`, '', '    ```sh', `    ${cmd}`, '    ```', ''];
const code = (value) => ({ type: 'code', value, lang: 'sh' });

const DOC = [
  '!!! warning "Careful"',
  '    Back up first.',
  '',
  '    - one',
  '    - two',
  '',
  '???+ note',
  '    Open by default.',
  '',
  ':::tip[Fast]',
  'Use the cache.',
  '',
  'More.',
  ':::',
  '',
  ...tab('npm', 'npm i x'),
  ...tab('pnpm', 'pnpm add x'),
  ...tab('yarn', 'yarn add x'),
].join('\n');

test('!!!, ???+ and ::: admonitions are callouts with tone, title and body, and a run of === tabs is one tabs block', () => {
  assert.deepEqual(read(DOC), [
    {
      type: 'callout',
      tone: 'warning',
      title: 'Careful',
      content: [t('Back up first.')],
      slots: { body: [{ type: 'list', ordered: false, items: [[t('one')], [t('two')]] }] },
    },
    { type: 'callout', tone: 'info', collapsible: true, content: [t('Open by default.')] },
    { type: 'callout', tone: 'success', title: 'Fast', content: [t('Use the cache.')], slots: { body: [p('More.')] } },
    {
      type: 'tabs',
      tabs: [
        { label: 'npm', blocks: [code('npm i x')] },
        { label: 'pnpm', blocks: [code('pnpm add x')] },
        { label: 'yarn', blocks: [code('yarn add x')] },
      ],
    },
  ]);
  assert.deepEqual(readMarkdown(DOC).notices, []);
});

test('in a fence the same text stays code', () => {
  assert.deepEqual(read(`\`\`\`md\n${DOC}\n\`\`\``), [{ type: 'code', value: DOC.replace(/\n+$/, ''), lang: 'md' }]);
});

test('??? is folded, an unknown type is info, and a body that opens with no paragraph has empty content', () => {
  assert.deepEqual(read('??? danger "Gone"\n    Hidden.'), [
    { type: 'callout', tone: 'danger', title: 'Gone', collapsible: true, collapsed: true, content: [t('Hidden.')] },
  ]);
  assert.deepEqual(read('!!! abstract\n    ```sh\n    ls\n    ```'), [{ type: 'callout', tone: 'info', content: [], slots: { body: [code('ls')] } }]);
});

test('::: nests by colon count, takes `:::type Title`, and one never closed stays text', () => {
  assert.deepEqual(read('::::info Outer\n:::warning\nInner.\n:::\n::::'), [
    { type: 'callout', tone: 'info', title: 'Outer', content: [], slots: { body: [{ type: 'callout', tone: 'warning', content: [t('Inner.')] }] } },
  ]);
  assert.deepEqual(read(':::note\n\nNo end.'), [p(':::note'), p('No end.')]);
});

test("the text's count stays above markdown-it's for nested and unclosed admonitions and tabs", () => {
  const NO_LIMIT = { budget: Infinity, lineBytes: null };
  const nested = Array.from({ length: 30 }, (_, i) => `${':'.repeat(33 - i)}note`).concat('x', Array.from({ length: 30 }, (_, i) => ':'.repeat(i + 3)));
  const indented = Array.from({ length: 20 }, (_, i) => `${'    '.repeat(i)}!!! note "${i}"`).concat(`${'    '.repeat(20)}deep`);
  for (const md of [nested.join('\n'), ':::a\n'.repeat(200), indented.join('\n'), `${DOC}\n${DOC.replace(/^/gm, '> ')}`]) {
    assert.ok(planText(md, NO_LIMIT).work >= parsedWork(md), md.slice(0, 80));
  }
});

test('a ::: or !!! title reads its backslash escapes as the characters, so a title toMarkdown escapes reads back exact', () => {
  assert.deepEqual(read(':::note[My \\[title\\] \\*x\\* C:\\\\dir]\nBody.\n:::'), [
    { type: 'callout', tone: 'info', title: 'My [title] *x* C:\\dir', content: [t('Body.')] },
  ]);
  assert.deepEqual(read('!!! tip "a\\_b\\_ \\`c\\`"\n    Body.'), [{ type: 'callout', tone: 'success', title: 'a_b_ `c`', content: [t('Body.')] }]);
  // A backslash before what is no punctuation stays.
  assert.equal(read(':::note[C:\\Users]\nBody.\n:::')[0].title, 'C:\\Users');
  for (const title of ['My [title]', 'a*b* x_y_', 'a] b', 'use `x`', 'a\\*b', 'C:\\Users']) {
    const blocks = [{ type: 'callout', tone: 'warning', title, content: [t('Body.')] }];
    for (const callouts of ['docusaurus', 'mkdocs']) assert.deepEqual(read(toMarkdown(blocks, { callouts })), blocks, `${callouts} ${title}`);
  }
});
