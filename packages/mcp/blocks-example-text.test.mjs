import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { callTool } from './tools.js';
import { blockDetail } from './catalog.js';

const golden = (name) => JSON.parse(fs.readFileSync(new URL(`../../goldens/blocks/${name}.golden.json`, import.meta.url), 'utf8')).input;
const detail = async (type) => {
  const reply = await callTool({}, 'blocks', { type });
  assert.equal(reply.isError, undefined);
  return reply.structuredContent;
};

test('blocks { type } gives the golden example as Markdown and as plain text', async () => {
  const example = golden('callout');
  const got = await detail('callout');
  assert.deepEqual(got.example, example);
  assert.equal(typeof got.markdown, 'string');
  assert.ok(got.markdown.length > 0);
  assert.equal(got.markdown, toMarkdown([example]));
  assert.equal(got.text, toPlainText([example]));
});

test('an alias gives the Markdown and text of the type it is an alias of', async () => {
  const example = golden('heading');
  const got = await detail('h2');
  assert.equal(got.aliasOf, 'heading');
  assert.equal(got.markdown, toMarkdown([example]));
  assert.equal(got.text, toPlainText([example]));
});

test('a type with no golden gives markdown null and text null', async () => {
  // A catalog type with no example, so the case is there whatever the pack holds (after Barkpark's split every
  // block type in the spec has a golden).
  const got = blockDetail({ blocks: { lone: { type: 'object' } }, aliases: {}, examples: new Map() }, 'lone');
  assert.equal(got.example, null);
  assert.equal(got.markdown, null);
  assert.equal(got.text, null);
  // And each type of the real catalog with no golden (master-ref, before the split), through the tool.
  const { blocks } = (await callTool({}, 'blocks', {})).structuredContent;
  for (const { type } of blocks.filter((b) => !fs.existsSync(new URL(`../../goldens/blocks/${b.type}.golden.json`, import.meta.url)))) {
    const real = await detail(type);
    assert.deepEqual([real.example, real.markdown, real.text], [null, null, null], type);
  }
});

test('a writer that throws gives null for that field only', () => {
  const catalog = { blocks: { odd: {} }, aliases: {}, examples: new Map([['odd', new Proxy({}, { get() { throw new Error('boom'); } })]]) };
  const got = blockDetail(catalog, 'odd');
  assert.equal(got.markdown, null);
  assert.equal(got.text, null);
});
