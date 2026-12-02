// The split tool gives the parts portable-doc split writes, by the same names, with #links pointed at their new part.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const text = (value, marks) => [{ type: 'text', value, ...(marks ? { marks } : {}) }];
const heading = (value, level = 2) => ({ type: 'heading', level, content: text(value) });
const para = (value) => ({ type: 'paragraph', content: text(value) });
const linked = (href) => ({ type: 'paragraph', content: text('see setup', [{ type: 'link', href }]) });
const guide = {
  title: 'Guide',
  meta: { lang: 'en' },
  blocks: [para('Welcome.'), heading('Install'), para('Get it.'), linked('#setup'), heading('Setup'), para('Set it up.'), heading('Use it'), para('Go.')],
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

async function dryRunNames(doc) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => JSON.stringify(doc), stdinIsTTY: false };
  assert.equal(await main(['split', '-o', 'parts', '--dry-run', '--json'], io), 0);
  return JSON.parse(stdout).map((row) => path.basename(row.file));
}

test('split is listed after images, local, read-only and idempotent, and takes doc, level, keep_links and index', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'images') + 1]?.name, 'split');
  const tool = TOOLS.find((t) => t.name === 'split');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'level', 'keep_links', 'index']);
  assert.equal(tool.inputSchema.properties.level.default, 2);
});

test('an intro and three h2 sections give four parts named as split --dry-run names them, #setup pointed at its part, each valid', async () => {
  assert.deepEqual(validate(guide), { ok: true });
  const reply = await callTool({}, 'split', { doc: guide });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  const { parts } = reply.structuredContent;
  assert.equal(Object.hasOwn(reply.structuredContent, 'index'), false);
  assert.deepEqual(parts.map((p) => p.name), await dryRunNames(guide));
  assert.deepEqual(parts.map((p) => p.name), ['00-intro.json', '01-install.json', '02-setup.json', '03-use-it.json']);
  assert.deepEqual(parts.map((p) => p.title), ['Introduction', 'Install', 'Setup', 'Use it']);
  assert.deepEqual(parts.map((p) => p.doc.title), ['Guide', 'Guide — Install', 'Guide — Setup', 'Guide — Use it']);
  assert.deepEqual(parts[1].doc.meta, { lang: 'en' });
  assert.equal(parts[1].doc.blocks[2].content[0].marks[0].href, './02-setup.json#setup');
  for (const p of parts) assert.deepEqual(validate(p.doc), { ok: true }, p.name);
  // The doc sent is left as it was.
  assert.equal(guide.blocks[3].content[0].marks[0].href, '#setup');
});

test('keep_links: true leaves #setup as it was', async () => {
  const { parts } = (await callTool({}, 'split', { doc: guide, keep_links: true })).structuredContent;
  assert.equal(parts[1].doc.blocks[2].content[0].marks[0].href, '#setup');
});

test('index: true adds the index doc split --index writes, linking each part, and it validates', async () => {
  const { parts, index } = (await callTool({}, 'split', { doc: guide, index: true })).structuredContent;
  assert.equal(parts.length, 4);
  assert.equal(index.title, 'Guide');
  assert.deepEqual(index.blocks[0], { type: 'heading', level: 1, content: text('Guide') });
  assert.deepEqual(index.blocks[1].items.map((item) => item[0].marks[0].href), ['./00-intro.json', './01-install.json', './02-setup.json', './03-use-it.json']);
  assert.deepEqual(validate(index), { ok: true });
});

test('level 1 cuts at h1, and a blocks array works too', async () => {
  const doc = [heading('One', 1), para('a'), heading('Two', 1), heading('Sub'), para('b')];
  const { parts } = (await callTool({}, 'split', { doc, level: 1 })).structuredContent;
  assert.deepEqual(parts.map((p) => p.name), ['01-one.json', '02-two.json']);
  assert.deepEqual(parts.map((p) => p.doc), [{ title: 'One', blocks: doc.slice(0, 2) }, { title: 'Two', blocks: doc.slice(2) }]);
});

test('a doc with no heading of that level, or no blocks, is InvalidParams saying so', async () => {
  await assert.rejects(callTool({}, 'split', { doc: guide, level: 3 }), invalid(/no heading of level 3/));
  await assert.rejects(callTool({}, 'split', { doc: { blocks: [] } }), invalid(/no heading of level 2/));
});

test('a bad level, keep_links or index, or a doc that is not a doc, is InvalidParams', async () => {
  for (const level of [0, 7, 2.5, '2']) await assert.rejects(callTool({}, 'split', { doc: guide, level }), invalid(/level must be a whole number from 1 to 6/));
  await assert.rejects(callTool({}, 'split', { doc: guide, keep_links: 'yes' }), invalid(/keep_links must be true or false/));
  await assert.rejects(callTool({}, 'split', { doc: guide, index: 1 }), invalid(/index must be true or false/));
  await assert.rejects(callTool({}, 'split', { doc: 'guide' }), invalid(/doc must be an object with a blocks array/));
});

test('a reply over MAX_REPLY_BYTES is refused with the part count, not cut', async () => {
  const big = 'x'.repeat(1024 * 1024);
  const doc = { blocks: Array.from({ length: 12 }, (_, i) => [heading(`Part ${i}`), para(big)]).flat() };
  const reply = await callTool({}, 'split', { doc });
  assert.equal(reply.isError, true);
  assert.equal(Object.hasOwn(reply.structuredContent, 'parts'), false);
  assert.match(reply.structuredContent.error, /over the \d+ one reply may carry: it holds 12 parts/);
});
