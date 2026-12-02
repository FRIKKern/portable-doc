import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-mcp-strings-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const text = (value) => [{ type: 'text', value }];
const doc = {
  title: 'Packing',
  meta: { lang: 'en' },
  blocks: [
    { id: 'start', type: 'heading', level: 2, content: text('Before you go') },
    { id: 'packing', type: 'list', ordered: false, items: [{ content: text('Water') }, { content: text('Snacks') }] },
    { id: 'setup', type: 'code', lang: 'sh', value: 'npm run pack' },
  ],
};
const sent = structuredClone(doc);
fs.writeFileSync(path.join(tmp, 'guide.json'), JSON.stringify(doc));

// The nb words for each unit; /blocks/1/items/1/content is left untranslated.
const nb = { '/title': 'Pakking', '/blocks/0/content': 'Før du drar', '/blocks/1/items/0/content': 'Vann' };
const fillXliff = (xlf, words) => xlf.replace(/(<unit id="u\d+" name="([^"]*)">[\s\S]*?<\/source>)/g, (unit, head, name) => (words[name] ? `${head}<target>${words[name]}</target>` : head));
const fillPo = (po, words) => po.replace(/msgctxt "([^"]*)"\nmsgid "([^"]*)"\nmsgstr ""/g, (entry, name, id) => (words[name] ? `msgctxt "${name}"\nmsgid "${id}"\nmsgstr "${words[name]}"` : entry));

async function cli(args) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(args, io), 0);
  return stdout;
}
const strings = async (args) => {
  const reply = await callTool({}, 'strings', args);
  assert.equal(reply.isError, undefined, JSON.stringify(reply.structuredContent));
  return reply.structuredContent;
};
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('strings is listed after images, local, read-only and idempotent', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'images') + 1]?.name, 'strings');
  const tool = TOOLS.find((t) => t.name === 'strings');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['action', 'doc']);
});

test('export of a heading, a list and a code block gives the text portable-doc strings export writes, code left out', async () => {
  for (const format of ['xliff', 'po']) {
    const got = await strings({ action: 'export', doc, to: 'nb', format, name: 'guide.json' });
    const want = await cli(['strings', 'export', path.join(tmp, 'guide.json'), '--to', 'nb', '--format', format]);
    assert.equal(got.text, want, format);
    assert.equal(got.format, format);
    assert.equal(got.units, 4, 'title, heading and two list items');
    assert.ok(!got.text.includes('npm run pack'), 'the code block is left out');
  }
  assert.equal((await strings({ action: 'export', doc, to: 'nb' })).format, 'xliff', 'xliff by default');
  assert.deepEqual(doc, sent, 'the doc sent is not changed');
});

test('a filled-in copy imported back gives the translated doc with meta.lang, the empty unit listed untranslated', async () => {
  const want = structuredClone(doc);
  want.title = 'Pakking';
  want.meta.lang = 'nb';
  want.blocks[0].content = text('Før du drar');
  want.blocks[1].items[0].content = text('Vann');
  const xlf = fillXliff((await strings({ action: 'export', doc, to: 'nb' })).text, nb);
  const po = fillPo((await strings({ action: 'export', doc, to: 'nb', format: 'po' })).text, nb);
  for (const file of [xlf, po]) {
    const got = await strings({ action: 'import', doc, file });
    assert.deepEqual(got.doc, want);
    assert.equal(got.applied, 3);
    assert.deepEqual(got.untranslated, [{ id: 'packing', path: '/blocks/1/items/1/content' }]);
    assert.deepEqual(got.stale, []);
    assert.deepEqual(got.bad, []);
  }
  assert.equal((await strings({ action: 'import', doc, file: xlf, lang: 'nn' })).doc.meta.lang, 'nn', 'lang overrides the file');
  assert.deepEqual(doc, sent, 'the doc sent is not changed');
});

test('a unit whose source changed since export is listed stale and keeps its words', async () => {
  const xlf = fillXliff((await strings({ action: 'export', doc, to: 'nb' })).text, nb);
  const changed = structuredClone(doc);
  changed.blocks[0].content = text('Before you leave');
  const got = await strings({ action: 'import', doc: changed, file: xlf });
  assert.deepEqual(got.stale, [{ id: 'start', path: '/blocks/0/content' }]);
  assert.deepEqual(got.doc.blocks[0].content, text('Before you leave'));
  assert.equal(got.applied, 2);
});

test('a file for another doc, or one that is not XLIFF 2.0 or PO, is refused with a reason', async () => {
  const other = { blocks: [{ type: 'divider' }, { type: 'divider' }, { type: 'paragraph', content: text('Elsewhere') }] };
  const theirs = fillXliff((await strings({ action: 'export', doc: other, to: 'nb' })).text, { '/blocks/2/content': 'Annensteds' });
  await assert.rejects(callTool({}, 'strings', { action: 'import', doc, file: theirs }), invalid(/name no text of this doc/));
  await assert.rejects(callTool({}, 'strings', { action: 'import', doc, file: '{"blocks":[]}' }), invalid(/neither XLIFF 2\.0 nor gettext PO/));
  await assert.rejects(callTool({}, 'strings', { action: 'import', doc, file: '<?xml version="1.0"?><xliff version="1.2"></xliff>' }), invalid(/not XLIFF 2\.0/));
  await assert.rejects(callTool({}, 'strings', { action: 'export', doc }), invalid(/export needs to/));
  await assert.rejects(callTool({}, 'strings', { action: 'export', doc, to: 'nb', file: 'x' }), invalid(/file is for import/));
});
