// The new tool gives the starter portable-doc new writes; set_doc sets a doc's title and meta as set --doc does.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-new-setdoc-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const ok = async (name, args) => {
  const reply = await callTool({}, name, args);
  assert.ok(!reply.isError, reply.content[0].text);
  return reply.structuredContent;
};

const DATE = '2026-12-02';

test('new and set_doc follow strings in TOOLS', () => {
  const at = TOOLS.findIndex((t) => t.name === 'strings');
  assert.deepEqual(TOOLS.slice(at + 1, at + 3).map((t) => t.name), ['new', 'set_doc']);
});

test('new with template changelog and title Release 2 equals portable-doc new --template changelog --title "Release 2"', async () => {
  const { doc } = await ok('new', { template: 'changelog', title: 'Release 2', date: DATE });
  const written = await cli(['new', '--template', 'changelog', '--title', 'Release 2']);
  assert.equal(written.status, 0, written.stderr);
  assert.deepEqual(doc, JSON.parse(written.stdout));
  assert.deepEqual(validate(doc), { ok: true });
});

test('new gives the plain starter by default, and each template as the command writes it', async () => {
  assert.deepEqual((await ok('new', {})).doc, JSON.parse((await cli(['new'])).stdout));
  for (const template of ['guide', 'meeting']) {
    const { doc } = await ok('new', { template, title: 'Weekly' });
    assert.deepEqual(doc, JSON.parse((await cli(['new', '--template', template, '--title', 'Weekly'])).stdout), template);
  }
});

test("new fills the meeting starter's date line with date", async () => {
  const { doc } = await ok('new', { template: 'meeting', title: 'Weekly', date: DATE });
  const plain = JSON.parse((await cli(['new', '--template', 'meeting', '--title', 'Weekly'])).stdout);
  assert.equal(JSON.stringify(doc), JSON.stringify(plain).replace('Date: YYYY-MM-DD', `Date: ${DATE}`));
  await assert.rejects(callTool({}, 'new', { template: 'meeting', date: '2026-02-30' }), invalid(/date must be a day as YYYY-MM-DD/));
});

test('an unknown template is InvalidParams naming the closest', async () => {
  await assert.rejects(callTool({}, 'new', { template: 'meting' }), invalid(/unknown template "meting".*Did you mean meeting\?/));
  await assert.rejects(callTool({}, 'new', { title: 5 }), invalid(/title must be a string/));
});

const DOC = {
  title: 'Guide',
  meta: { summary: 'How to start' },
  blocks: [{ id: 'intro', type: 'paragraph', content: [{ type: 'text', value: 'Hello' }] }],
};

test('set_doc with meta.lang nb and a title changes both and lists them, as set --doc does', async () => {
  const reply = await ok('set_doc', { doc: DOC, set: { title: 'Install guide', 'meta.lang': 'nb' } });
  assert.deepEqual(reply.changed, ['title', 'meta.lang']);
  const file = path.join(tmp, 'guide.json');
  fs.writeFileSync(file, JSON.stringify(DOC));
  const written = await cli(['set', '--doc', file, 'title=Install guide', 'meta.lang=nb']);
  assert.equal(written.status, 0, written.stderr);
  assert.deepEqual(reply.doc, JSON.parse(written.stdout));
  assert.equal(DOC.title, 'Guide', 'the doc sent is not changed');
  assert.deepEqual((await ok('set_doc', { doc: DOC, set: { title: 'Guide' } })).changed, [], 'a key set to the value it holds is left out');
});

test('set_doc unset meta.summary removes it', async () => {
  const reply = await ok('set_doc', { doc: DOC, unset: ['meta.summary', 'meta.lang'] });
  assert.deepEqual(reply.doc.meta, {});
  assert.deepEqual(reply.changed, ['meta.summary']);
});

test('set_doc refuses a title of 5, blocks, other dotted keys and a bare blocks array', async () => {
  await assert.rejects(callTool({}, 'set_doc', { doc: DOC, set: { title: 5 } }), invalid(/title must be a string, got 5/));
  await assert.rejects(callTool({}, 'set_doc', { doc: DOC, set: { blocks: [] } }), invalid(/cannot set blocks/));
  await assert.rejects(callTool({}, 'set_doc', { doc: DOC, set: { 'a.b': 1 } }), invalid(/a\.b is not a doc key/));
  await assert.rejects(callTool({}, 'set_doc', { doc: DOC.blocks, set: { title: 'T' } }), invalid(/bare blocks array has no title or meta/));
  await assert.rejects(callTool({}, 'set_doc', { doc: DOC, set: { title: 'T' }, unset: ['title'] }), invalid(/both set and unset/));
  await assert.rejects(callTool({}, 'set_doc', { doc: DOC }), invalid(/at least one key/));
});

test('set_doc on a doc that does not validate is a tool error with the errors', async () => {
  const reply = await callTool({}, 'set_doc', { doc: { blocks: [{ type: 'no-such-type' }] }, set: { title: 'T' } });
  assert.equal(reply.isError, true);
  assert.match(reply.structuredContent.error, /does not validate/);
  assert.ok(reply.structuredContent.errors.length > 0);
});
