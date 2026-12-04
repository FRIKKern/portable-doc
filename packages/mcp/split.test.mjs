// The split tool gives the parts portable-doc split writes for the same doc: names, docs and moved #links.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { main } from '../cli/index.js';
import { MAX_REPLY_BYTES, TOOLS, callTool } from './tools.js';

async function cli(args, doc) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => JSON.stringify(doc), stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

async function inTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-split-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const heading = (value, level = 2) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see setup', marks: [{ type: 'link', href }] }] });
const hrefs = (doc) => doc.blocks.filter((b) => b.content?.[0]?.marks).map((b) => b.content[0].marks[0].href);
const guide = {
  title: 'Guide',
  meta: { lang: 'en' },
  blocks: [para('Read this first.'), heading('Install'), linked('#setup'), heading('Setup'), para('Set it up.'), heading('Use it'), para('Open a doc.')],
};

test('split comes after relink, local, read-only and idempotent', () => {
  const at = TOOLS.findIndex((t) => t.name === 'relink');
  assert.equal(TOOLS[at + 1].name, 'split');
  assert.deepEqual(TOOLS[at + 1].annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.equal(TOOLS[at + 1].inputSchema.additionalProperties, false);
});

test('an intro and three h2 sections give four parts named as split --dry-run --json lists them, the cross link moved, each valid', () =>
  inTmp(async (dir) => {
    const before = structuredClone(guide);
    const { parts, index } = (await callTool({}, 'split', { doc: guide })).structuredContent;
    assert.equal(index, undefined);
    assert.deepEqual(parts.map((p) => p.name), ['00-intro.json', '01-install.json', '02-setup.json', '03-use-it.json']);
    assert.deepEqual(parts.map((p) => p.title), ['Guide', 'Guide — Install', 'Guide — Setup', 'Guide — Use it']);
    assert.deepEqual(hrefs(parts[1].doc), ['./02-setup.json#setup']);
    for (const p of parts) assert.deepEqual(validate(p.doc), { ok: true }, p.name);
    for (const p of parts) assert.deepEqual(p.doc.meta, { lang: 'en' });
    assert.deepEqual(guide, before, 'the doc sent is not changed');

    const out = path.join(dir, 'parts');
    const dry = await cli(['split', '-', '-o', out, '--dry-run', '--json'], guide);
    assert.equal(dry.status, 0, dry.stderr);
    assert.deepEqual(JSON.parse(dry.stdout).map((r) => path.basename(r.file)), parts.map((p) => p.name));
    const wrote = await cli(['split', '-', '-o', out, '--index'], guide);
    assert.equal(wrote.status, 0, wrote.stderr);
    for (const p of parts) assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, p.name), 'utf8')), p.doc, p.name);

    const indexed = (await callTool({}, 'split', { doc: guide, index: true })).structuredContent;
    assert.deepEqual(indexed.parts, parts);
    assert.deepEqual(indexed.index, JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8')));
    assert.deepEqual(validate(indexed.index), { ok: true });
  }));

test('keep_links leaves #setup, and level 3 cuts at h3 as --level 3 does', async () => {
  const kept = (await callTool({}, 'split', { doc: guide, keep_links: true })).structuredContent;
  assert.deepEqual(hrefs(kept.parts[1].doc), ['#setup']);
  const deep = { blocks: [heading('Guide', 2), heading('One', 3), para('a'), heading('Two', 3), para('b')] };
  const { parts } = (await callTool({}, 'split', { doc: deep.blocks, level: 3 })).structuredContent;
  assert.deepEqual(parts.map((p) => [p.name, p.title, p.doc.blocks.length]), [['00-intro.json', null, 1], ['01-one.json', 'One', 2], ['02-two.json', 'Two', 2]]);
});

test('a doc with no heading at the level, or a bad level or flag, is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'split', { doc: guide, level: 1 }), invalid(/no top-level heading of level 1/));
  await assert.rejects(callTool({}, 'split', { doc: { blocks: [] } }), invalid(/no top-level heading of level 2/));
  await assert.rejects(callTool({}, 'split', { doc: guide, level: 7 }), invalid(/level must be a whole number from 1 to 6/));
  await assert.rejects(callTool({}, 'split', { doc: guide, index: 'yes' }), invalid(/index must be true or false/));
  await assert.rejects(callTool({}, 'split', { doc: 'guide' }), invalid(/doc must be an object with a blocks array/));
});

test('a reply over MAX_REPLY_BYTES is refused with the part count, not cut', async () => {
  const big = 'x'.repeat(Math.ceil(MAX_REPLY_BYTES / 3));
  const doc = { blocks: [heading('One'), para(big), heading('Two'), para(big), heading('Three'), para(big)] };
  const reply = await callTool({}, 'split', { doc });
  assert.equal(reply.isError, true);
  assert.equal(reply.structuredContent.error.code, 'too_large');
  assert.match(reply.structuredContent.error.message, /over the \d+ one reply may carry.*; the split has 3 parts,/);
  assert.equal(reply.structuredContent.parts, undefined);
});
