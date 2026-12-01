import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { callTool } from './tools.js';

const golden = (name) => JSON.parse(fs.readFileSync(new URL(`../../goldens/blocks/${name}.golden.json`, import.meta.url), 'utf8')).input;
const detail = async (type) => (await callTool({}, 'blocks', { type })).structuredContent;

test('blocks for one type gives its golden example as Markdown and as plain text', async () => {
  const example = golden('callout');
  const callout = await detail('callout');
  assert.equal(callout.markdown, toMarkdown([example]));
  assert.equal(callout.text, toPlainText([example]));
  assert.ok(callout.markdown.length > 0 && callout.text.length > 0, 'callout reads as something outside HTML');
});

test('an alias gives the Markdown and text of the type it spells', async () => {
  const heading = golden('heading');
  const h2 = await detail('h2');
  assert.equal(h2.markdown, toMarkdown([heading]));
  assert.equal(h2.text, toPlainText([heading]));
});

test('a type with no golden example gives markdown and text null', async () => {
  const types = (await callTool({}, 'blocks', {})).structuredContent.blocks.map((b) => b.type);
  const bare = types.filter((t) => !fs.existsSync(new URL(`../../goldens/blocks/${t}.golden.json`, import.meta.url)));
  assert.ok(bare.length > 0, 'some block type has no golden to check');
  for (const type of bare) {
    const d = await detail(type);
    assert.deepEqual([d.example, d.markdown, d.text], [null, null, null], type);
  }
});
