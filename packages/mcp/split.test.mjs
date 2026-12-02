// The split tool cuts a doc as portable-doc split does: the same part names, #links pointed at their part.
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const heading = (value, level = 2) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const paragraph = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
const hrefs = (doc) => doc.blocks.filter((b) => b.content?.[0]?.marks).map((b) => b.content[0].marks[0].href);

// An intro paragraph and three h2 sections; Use it links #setup, which goes to another part.
const guide = {
  title: 'Guide',
  meta: { lang: 'en' },
  blocks: [paragraph('Read this first.'), heading('Install'), paragraph('Run the installer.'), heading('Setup'), paragraph('Set it up.'), heading('Use it'), linked('#setup')],
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

async function dryRun(doc) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => JSON.stringify(doc), stdinIsTTY: false };
  const folder = path.join(os.tmpdir(), `mcp-split-${process.pid}-never-written`);
  assert.equal(await main(['split', '-o', folder, '--dry-run', '--json'], io), 0);
  return JSON.parse(stdout).map((r) => path.basename(r.file));
}

test('split is listed after images, local, read-only and idempotent, level 1 to 6', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'images') + 1]?.name, 'split');
  const tool = TOOLS.find((t) => t.name === 'split');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.equal(tool.inputSchema.properties.level.minimum, 1);
  assert.equal(tool.inputSchema.properties.level.maximum, 6);
  assert.equal(tool.inputSchema.properties.level.default, 2);
});

test('a doc with an intro and three h2 sections gives four parts named as split --dry-run --json names them, the cross link pointed at its part', async () => {
  const sent = structuredClone(guide);
  const reply = await callTool({}, 'split', { doc: sent });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  const { parts, index } = reply.structuredContent;
  assert.equal(index, undefined);
  assert.deepEqual(parts.map((p) => p.name), ['00-intro.json', '01-install.json', '02-setup.json', '03-use-it.json']);
  assert.deepEqual(parts.map((p) => p.name), await dryRun(guide));
  assert.deepEqual(parts.map((p) => p.title), [null, 'Install', 'Setup', 'Use it']);
  assert.deepEqual(parts.map((p) => p.doc.title), ['Guide', 'Guide — Install', 'Guide — Setup', 'Guide — Use it']);
  for (const p of parts) assert.deepEqual(p.doc.meta, { lang: 'en' }, p.name);
  assert.deepEqual(hrefs(parts[3].doc), ['./02-setup.json#setup']);
  for (const p of parts) assert.deepEqual(validate(p.doc), { ok: true }, p.name);
  // Every block lands in exactly one part, and the doc sent is left as it was.
  assert.equal(parts.reduce((n, p) => n + p.doc.blocks.length, 0), guide.blocks.length);
  assert.deepEqual(sent, guide);
});

test('keep_links: true leaves #setup as it was', async () => {
  const { parts } = (await callTool({}, 'split', { doc: guide, keep_links: true })).structuredContent;
  assert.deepEqual(hrefs(parts[3].doc), ['#setup']);
});

test('index: true adds the index doc split --index writes, linking each part, and it validates', async () => {
  const { parts, index } = (await callTool({}, 'split', { doc: guide, index: true })).structuredContent;
  assert.equal(parts.length, 4);
  assert.equal(index.title, 'Guide');
  assert.deepEqual(index.blocks[0], heading('Guide', 1));
  assert.deepEqual(
    index.blocks[1].items.map((item) => [item[0].value, item[0].marks[0].href]),
    [['Introduction', './00-intro.json'], ['Install', './01-install.json'], ['Setup', './02-setup.json'], ['Use it', './03-use-it.json']],
  );
  assert.deepEqual(validate(index), { ok: true });
});

test('level 3 cuts at h3, and a blocks array gives parts as blocks-only docs with the heading as title', async () => {
  const doc = [heading('One', 3), paragraph('a'), heading('Two', 3), paragraph('b')];
  const { parts } = (await callTool({}, 'split', { doc, level: 3 })).structuredContent;
  assert.deepEqual(parts.map((p) => p.name), ['01-one.json', '02-two.json']);
  assert.deepEqual(parts[0].doc, { title: 'One', blocks: [heading('One', 3), paragraph('a')] });
});

test('a doc with no top-level heading at the level is InvalidParams naming the levels it has', async () => {
  await assert.rejects(callTool({}, 'split', { doc: guide, level: 3 }), invalid(/no top-level heading of level 3.*level 2/));
  await assert.rejects(callTool({}, 'split', { doc: { blocks: [] } }), invalid(/no top-level heading of level 2 to split at$/));
});

test('a bad level, keep_links or index, or a doc that is not a doc, is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'split', { doc: guide, level: 7 }), invalid(/level must be a whole number from 1 to 6/));
  await assert.rejects(callTool({}, 'split', { doc: guide, level: '2' }), invalid(/level must be a whole number from 1 to 6/));
  await assert.rejects(callTool({}, 'split', { doc: guide, keep_links: 'yes' }), invalid(/keep_links must be true or false/));
  await assert.rejects(callTool({}, 'split', { doc: guide, index: 1 }), invalid(/index must be true or false/));
  await assert.rejects(callTool({}, 'split', { doc: 'guide' }), invalid(/doc must be an object with a blocks array/));
});

test('a reply over MAX_REPLY_BYTES is a tool error naming the part count, not cut short', async () => {
  const big = 'x'.repeat(1024 * 1024);
  const doc = { blocks: Array.from({ length: 12 }, (_, i) => [heading(`Part ${i}`), paragraph(big)]).flat() };
  const reply = await callTool({}, 'split', { doc });
  assert.equal(reply.isError, true);
  assert.match(reply.structuredContent.error, /^the split reply would be \d+ bytes, over the \d+ one reply may carry; the doc splits into 12 parts/);
});
