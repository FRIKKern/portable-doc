// MkDocs and Docusaurus admonitions import as callouts, and MkDocs content tabs as one tabs block;
// inside a fence they stay code.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const read = (md) => {
  const blocks = fromMarkdown(md);
  assert.deepEqual(validate({ blocks }), { ok: true }, md);
  return blocks;
};

const DOC = [
  '!!! warning "Careful"',
  '    Read this first.',
  '',
  '    - one',
  '    - two',
  '',
  '???+ note',
  '    Open by default.',
  '',
  ':::tip[Fast]',
  'Use the cache.',
  ':::',
  '',
  ...['npm', 'pnpm', 'yarn'].flatMap((tool) => [`=== "${tool}"`, '', '    ```sh', `    ${tool} add x`, '    ```', '']),
].join('\n');

test('admonitions are callouts with their tone, title, fold and body, and a run of === tabs is one tabs block', () => {
  assert.deepEqual(read(DOC), [
    {
      type: 'callout',
      tone: 'warning',
      title: 'Careful',
      content: [t('Read this first.')],
      slots: { body: [{ type: 'list', ordered: false, items: [[t('one')], [t('two')]] }] },
    },
    { type: 'callout', tone: 'info', collapsible: true, content: [t('Open by default.')] },
    { type: 'callout', tone: 'success', title: 'Fast', content: [t('Use the cache.')] },
    {
      type: 'tabs',
      tabs: ['npm', 'pnpm', 'yarn'].map((tool) => ({ label: tool, blocks: [{ type: 'code', value: `${tool} add x`, lang: 'sh' }] })),
    },
  ]);
});

test('??? is folded, an unknown type is info, and :::type Title takes its title too', () => {
  assert.deepEqual(read('??? bug "Known"\n    Fixed soon.'), [
    { type: 'callout', tone: 'info', title: 'Known', collapsible: true, collapsed: true, content: [t('Fixed soon.')] },
  ]);
  assert.deepEqual(read(':::danger Stop here\nNo.\n:::'), [{ type: 'callout', tone: 'danger', title: 'Stop here', content: [t('No.')] }]);
});

test('::: admonitions nest by colon count, and a ::: inside a fence in the body does not close it', () => {
  const md = '::::note[Outer]\nLead.\n\n```\n:::\n```\n\n:::warning\nInner.\n:::\n::::\n\nAfter.';
  assert.deepEqual(read(md), [
    {
      type: 'callout',
      tone: 'info',
      title: 'Outer',
      content: [t('Lead.')],
      slots: { body: [{ type: 'code', value: ':::' }, { type: 'callout', tone: 'warning', content: [t('Inner.')] }] },
    },
    p('After.'),
  ]);
});

test('the same text inside a fence stays code', () => {
  assert.deepEqual(read(`\`\`\`md\n${DOC}\n\`\`\``), [{ type: 'code', value: DOC.replace(/\n+$/, ''), lang: 'md' }]);
});

test('a ::: never closed, and !!! with no type, read as before', () => {
  assert.deepEqual(read(':::note\nOpen.'), [p(':::note Open.')]);
  assert.deepEqual(read('!!! "Title"'), [p('!!! "Title"')]);
});
