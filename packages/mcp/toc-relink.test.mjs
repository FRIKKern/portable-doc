// The toc and relink tools give what portable-doc toc and portable-doc relink --json give on the same doc.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

// The CLI on `doc` piped to stdin: { status, out } with stdout parsed as JSON.
async function cli(args, doc) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => JSON.stringify(doc), stdinIsTTY: false };
  const status = await main(args, io);
  return { status, out: JSON.parse(stdout) };
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const heading = (id, level, text) => ({ id, type: 'heading', level, text });
const stale = {
  blocks: [
    heading('guide', 1, 'Guide'),
    { id: 'contents', type: 'toc', items: [{ text: 'Old', level: 1, anchor: 'old' }] },
    heading('install', 2, 'Install'),
    { id: 'p', type: 'paragraph', text: 'Run it.' },
    heading('use', 2, 'Use'),
  ],
};

test('toc and relink come after images, local, read-only and idempotent', () => {
  const at = TOOLS.findIndex((t) => t.name === 'images');
  assert.deepEqual(TOOLS.slice(at + 1, at + 3).map((t) => t.name), ['toc', 'relink']);
  for (const name of ['toc', 'relink']) {
    const tool = TOOLS.find((t) => t.name === name);
    assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
    assert.equal(tool.inputSchema.additionalProperties, false);
  }
});

test('toc refreshes a stale toc from the three headings, as portable-doc toc does, then says it is current', async () => {
  const before = structuredClone(stale);
  const first = (await callTool({}, 'toc', { doc: stale })).structuredContent;
  assert.equal(first.changed, true);
  assert.equal(first.path, '/blocks/1');
  assert.deepEqual(first.toc.items.map((i) => [i.text, i.level, i.anchor]), [['Guide', 1, 'guide'], ['Install', 2, 'install'], ['Use', 2, 'use']]);
  assert.deepEqual(first.toc, first.doc.blocks[1]);
  const shell = await cli(['toc', '-'], stale);
  assert.equal(shell.status, 0);
  assert.deepEqual(first.doc, shell.out);
  assert.deepEqual(stale, before, 'the doc sent is not changed');
  const second = (await callTool({}, 'toc', { doc: first.doc })).structuredContent;
  assert.equal(second.changed, false);
  assert.deepEqual(second.doc, first.doc);
});

test('toc sets depth and numbered as --depth and --numbered do', async () => {
  const reply = (await callTool({}, 'toc', { doc: stale, depth: 2, numbered: true })).structuredContent;
  assert.deepEqual(reply.doc, (await cli(['toc', '-', '--depth', '2', '--numbered'], stale)).out);
  assert.equal(reply.toc.depth, 2);
  assert.equal(reply.toc.numbered, true);
  await assert.rejects(callTool({}, 'toc', { doc: stale, depth: 7 }), invalid(/depth must be a whole number from 1 to 6/));
  await assert.rejects(callTool({}, 'toc', { doc: stale, numbered: 'yes' }), invalid(/numbered must be true or false/));
});

test('a doc with no toc block is InvalidParams saying to add one; insert: true adds it after the first heading as the CLI does', async () => {
  const bare = { blocks: stale.blocks.filter((b) => b.type !== 'toc') };
  await assert.rejects(callTool({}, 'toc', { doc: bare }), invalid(/no toc block; add one .*insert: true/));
  const reply = (await callTool({}, 'toc', { doc: bare.blocks, insert: true })).structuredContent;
  assert.equal(reply.changed, true);
  assert.equal(reply.path, '/blocks/1');
  assert.deepEqual(reply.doc, (await cli(['toc', '-'], bare.blocks)).out);
  await assert.rejects(callTool({}, 'toc', { doc: 'x' }), invalid(/doc must be an object with a blocks array/));
});

const linked = {
  blocks: [
    { id: 'p', type: 'paragraph', content: [{ type: 'text', value: 'Read the old page', marks: [{ type: 'link', href: './old.json' }] }] },
    { id: 'map', type: 'image', src: './old.json', alt: 'A map' },
    { id: 'card', type: 'card', slots: { title: [{ type: 'heading', text: 'Tides' }], action: [{ type: 'action', href: './old.json#noon', label: 'Open' }] } },
    { id: 'other', type: 'paragraph', content: [{ type: 'text', value: 'Elsewhere', marks: [{ type: 'link', href: './old.json.bak' }] }] },
  ],
};

test('relink moves a link mark, an image src and a card action and lists them, matching portable-doc relink --json', async () => {
  const before = structuredClone(linked);
  const reply = (await callTool({}, 'relink', { doc: linked, from: './old.json', to: './new.json' })).structuredContent;
  assert.deepEqual(reply.moved, [
    { path: '/blocks/0', from: './old.json', to: './new.json' },
    { path: '/blocks/1', from: './old.json', to: './new.json' },
    { path: '/blocks/2/slots/action/0', from: './old.json#noon', to: './new.json#noon' },
  ]);
  const shell = await cli(['relink', './old.json', './new.json', '--json'], linked);
  assert.equal(shell.status, 1);
  assert.deepEqual(reply.moved, shell.out.filter((row) => row.path).map(({ path, from, to }) => ({ path, from, to })));
  assert.equal(reply.doc.blocks[0].content[0].marks[0].href, './new.json');
  assert.equal(reply.doc.blocks[1].src, './new.json');
  assert.equal(reply.doc.blocks[2].slots.action[0].href, './new.json#noon');
  assert.equal(reply.doc.blocks[3].content[0].marks[0].href, './old.json.bak');
  assert.deepEqual(reply.doc.blocks.map((b) => b.id), ['p', 'map', 'card', 'other']);
  assert.equal(reply.doc.blocks[0].content[0].value, 'Read the old page');
  assert.deepEqual(linked, before, 'the doc sent is not changed');
});

test('relink with prefix moves every address under the old prefix; nothing to move gives moved []', async () => {
  const doc = [{ type: 'image', src: 'https://old.example/docs/a.png', alt: 'A' }];
  const reply = (await callTool({}, 'relink', { doc, from: 'https://old.example/docs/', to: 'https://docs.example/', prefix: true })).structuredContent;
  assert.deepEqual(reply.moved, [{ path: '/blocks/0', from: 'https://old.example/docs/a.png', to: 'https://docs.example/a.png' }]);
  assert.deepEqual((await callTool({}, 'relink', { doc, from: './none.json', to: './new.json' })).structuredContent, { doc, moved: [] });
  await assert.rejects(callTool({}, 'relink', { doc, from: '/docs', to: '/help/', prefix: true }), invalid(/each prefix ends with \//));
});

test('relink to an address a reader would not follow is InvalidParams', async () => {
  for (const to of ['javascript:alert(1)', '//host.example/x', '']) {
    await assert.rejects(callTool({}, 'relink', { doc: linked, from: './old.json', to }), invalid(/to/), to);
  }
  await assert.rejects(callTool({}, 'relink', { doc: linked, from: './old.json', to: 'javascript:alert(1)' }), invalid(/not an address a reader follows/));
});
