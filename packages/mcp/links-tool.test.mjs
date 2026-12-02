import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { links } from '../cli/commands/links.js';
import { allLinks } from '../cli/wikilinks.js';
import { TOOLS, callTool } from './tools.js';

const doc = {
  blocks: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', value: 'See the ' },
        { type: 'text', value: 'tide tables', marks: [{ type: 'link', href: 'https://example.com/tides' }] },
        { type: 'text', value: '.' },
      ],
    },
    { type: 'card', title: 'Fuel', slots: { action: [{ type: 'action', href: 'https://example.com/fuel', label: 'Open the fuel dock' }] } },
  ],
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('links is listed after get, local, read-only and idempotent, and takes doc or docs', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'get') + 1]?.name, 'links');
  const tool = TOOLS.find((t) => t.name === 'links');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, []); // doc, or docs with check: the handler asks for one
});

test('links tool returns href, words and pointer for a paragraph link and a card action', async () => {
  const reply = await callTool({}, 'links', { doc });
  assert.equal(reply.isError, undefined);
  const out = reply.structuredContent;
  assert.deepEqual(out, {
    links: [
      { href: 'https://example.com/tides', text: 'tide tables', path: '/blocks/0' },
      { href: 'https://example.com/fuel', text: 'Open the fuel dock', path: '/blocks/1/slots/action/0' },
    ],
  });
  assert.deepEqual(JSON.parse(reply.content[0].text), out);
  // The same list as portable-doc links --json.
  assert.deepEqual(out.links, links(doc.blocks));
  // A blocks array is a doc too.
  assert.deepEqual((await callTool({}, 'links', { doc: doc.blocks })).structuredContent, out);
});

test('a doc without links, or with no blocks, gives an empty list', async () => {
  assert.deepEqual((await callTool({}, 'links', { doc: { blocks: [] } })).structuredContent, { links: [] });
  assert.deepEqual((await callTool({}, 'links', { doc: [{ type: 'paragraph', text: 'Only words.' }] })).structuredContent, { links: [] });
});

test('a doc that is not a doc, or a missing doc, is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'links', { doc: 'x' }), invalid(/doc must be an object with a blocks array, or a blocks array, got "x"$/));
  await assert.rejects(callTool({}, 'links', {}), invalid(/links needs doc/));
  await assert.rejects(callTool({}, 'links', { doc, extra: 1 }), invalid(/links takes no argument "extra"; it takes doc/));
});

test('a wikilink is listed as portable-doc links --json lists it, with kind and target', async () => {
  const wiki = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Read ' }, { type: 'wikilink', target: 'Guide', children: [{ type: 'text', value: 'the guide' }] }] }] };
  const out = (await callTool({}, 'links', { doc: wiki })).structuredContent;
  assert.deepEqual(out, { links: [{ href: '[[Guide]]', text: 'the guide', path: '/blocks/0', kind: 'wikilink', target: 'Guide' }] });
  assert.deepEqual(out.links, allLinks(wiki.blocks));
  const grouped = (await callTool({}, 'links', { doc: wiki, by_address: true })).structuredContent;
  assert.deepEqual(grouped, { addresses: [{ href: '[[Guide]]', count: 1, paths: ['/blocks/0'] }] });
});
