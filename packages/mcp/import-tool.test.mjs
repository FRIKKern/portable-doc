import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { readMarkdown } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { TOOLS, callTool } from './tools.js';

const MARKDOWN = ['# Plan', '', '- [ ] draft', '- [x] review', '', '```portabledoc', 'not json', '```', ''].join('\n');

test('import_markdown is listed, local, read-only and idempotent, and takes markdown, and ids', () => {
  const tool = TOOLS.find((t) => t.name === 'import_markdown');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['markdown']);
  assert.equal(tool.inputSchema.properties.markdown.type, 'string');
});

test('a heading, a task list and an unknown fence give blocks that validate and one fence_not_json notice', async () => {
  const reply = await callTool({}, 'import_markdown', { markdown: MARKDOWN });
  assert.equal(reply.isError, undefined);
  const { doc, notices } = reply.structuredContent;
  assert.deepEqual(validate(doc), { ok: true });
  assert.equal(doc.blocks[0].type, 'heading');
  assert.ok(doc.blocks.length >= 3, `only ${doc.blocks.length} blocks`);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].code, 'fence_not_json');
  assert.match(notices[0].path, /^\/blocks/);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  // The same import as portable-doc import.
  const read = readMarkdown(MARKDOWN);
  assert.deepEqual(reply.structuredContent, { doc: { blocks: read.blocks }, notices: read.notices });
});

test('markdown that is not a string, or missing, is InvalidParams naming it', async () => {
  for (const args of [{ markdown: 5 }, { markdown: null }, { markdown: ['# x'] }, {}]) {
    await assert.rejects(callTool({}, 'import_markdown', args), (e) => {
      assert.equal(e.code, ErrorCode.InvalidParams, JSON.stringify(args));
      assert.match(e.message, /markdown/);
      return true;
    });
  }
  await assert.rejects(callTool({}, 'import_markdown', { markdown: '', doc: {} }), (e) => e.code === ErrorCode.InvalidParams && /takes no argument "doc"/.test(e.message));
});

test('plain front matter gives the doc its title and meta, as portable-doc import does', async () => {
  const reply = await callTool({}, 'import_markdown', { markdown: '---\ntitle: T\nauthor: Ada\n---\n# Plan\n' });
  const { doc, notices } = reply.structuredContent;
  assert.equal(doc.title, 'T');
  assert.deepEqual(doc.meta, { author: 'Ada' });
  assert.equal(doc.blocks[0].type, 'heading');
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(notices, []);
  const kept = (await callTool({}, 'import_markdown', { markdown: '---\ncount: 1e3\n---\n# Plan\n' })).structuredContent;
  assert.equal(kept.doc.title, undefined);
  assert.equal(kept.notices[0].code, 'front_matter_kept');
});

test('ids: true gives every block an id, each with an id_added notice, as portable-doc import --ids', async () => {
  const markdown = '# Plan\n\nDraft the notes.\n';
  const { doc, notices } = (await callTool({}, 'import_markdown', { markdown, ids: true })).structuredContent;
  assert.deepEqual(validate(doc), { ok: true });
  assert.equal(doc.blocks[0].id, 'plan');
  assert.ok(doc.blocks.every((b) => typeof b.id === 'string' && b.id !== ''));
  assert.deepEqual(notices.map((n) => [n.code, n.path]), doc.blocks.map((b, i) => ['id_added', `/blocks/${i}`]));
  assert.ok((await callTool({}, 'import_markdown', { markdown })).structuredContent.doc.blocks.every((b) => b.id === undefined));
  await assert.rejects(callTool({}, 'import_markdown', { markdown, ids: 'yes' }), (e) => e.code === ErrorCode.InvalidParams && /ids must be true or false/.test(e.message));
});
