// Text that opens a line the way an MkDocs admonition (!!! ??? ???+), an MkDocs content tab (=== "…")
// or a Docusaurus :::type does is escaped by toMarkdown, so it reads back as the words it is, not as
// a callout or a tabs block.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const MODES = [{}, { callouts: 'mkdocs' }, { callouts: 'docusaurus' }, { roundTrip: true }];

test('a paragraph that reads like an admonition or a tab opener reads back as that paragraph', () => {
  const lines = ['!!! note "x"', '!!! note', '??? tip', '???+ warning "y"', '=== "Tab"', '===+ "Open"', ':::note[x]', '::::tip Title'];
  for (const value of lines) {
    for (const opts of MODES) {
      const md = toMarkdown({ blocks: [p(value)] }, opts);
      assert.equal(md, `\\${value.replace(/\[|\]/g, '\\$&')}\n`, `${JSON.stringify(opts)} ${value}`);
      assert.deepEqual(fromMarkdown(md), [p(value)], `${JSON.stringify(opts)} ${value}`);
    }
  }
});

test('a :::note paragraph and a later ::: paragraph stay three paragraphs', () => {
  const blocks = [p(':::note'), p('words'), p(':::')];
  const md = toMarkdown({ blocks });
  assert.equal(md, '\\:::note\n\nwords\n\n:::\n');
  assert.deepEqual(fromMarkdown(md), blocks);
});

test('a line of a callout\'s text that reads like an admonition stays its text under callouts: mkdocs', () => {
  const callout = { type: 'callout', tone: 'info', title: 'Outer', content: [t('!!! danger "Inner"')] };
  const md = toMarkdown({ blocks: [callout] }, { callouts: 'mkdocs' });
  assert.equal(md, '!!! note "Outer"\n    \\!!! danger "Inner"\n');
  assert.deepEqual(fromMarkdown(md), [callout]);
});

test('words that only share the opener\'s signs are left as they are', () => {
  for (const value of ['!!!', 'wow !!! note', '???', '=== x', ':::', '::: {.x}', '!!!note']) {
    const md = toMarkdown({ blocks: [p(value)] });
    assert.ok(!md.startsWith('\\'), value);
    assert.deepEqual(fromMarkdown(md), [p(value)], value);
  }
});
