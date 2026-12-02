// The strings tool gives the text portable-doc strings export writes, and puts a translated file back as strings import does.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-strings-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};
const call = async (args) => (await callTool({}, 'strings', args)).structuredContent;

const doc = {
  title: 'Trail guide',
  meta: { lang: 'en' },
  blocks: [
    { id: 'start', type: 'heading', level: 2, content: [{ type: 'text', value: 'Before you go' }] },
    { id: 'packing', type: 'list', ordered: false, items: [{ content: [{ type: 'text', value: 'Water' }] }, { content: [{ type: 'text', value: 'A ' }, { type: 'text', value: 'warm', marks: ['strong'] }, { type: 'text', value: ' coat' }] }] },
    { id: 'setup', type: 'code', lang: 'sh', value: 'npm run trail' },
  ],
};
const sent = structuredClone(doc);
fs.writeFileSync(path.join(tmp, 'doc.json'), JSON.stringify(doc));

const nb = { '/title': 'Turguide', '/blocks/0/content': 'Før du går', '/blocks/1/items/0/content': 'Vann' };

test('strings is one tool, listed with its actions', () => {
  const tool = TOOLS.find((t) => t.name === 'strings');
  assert.ok(tool, 'strings is listed');
  assert.deepEqual(tool.inputSchema.properties.action.enum, ['export', 'import']);
  assert.deepEqual(tool.inputSchema.required, ['doc', 'action']);
});

for (const format of ['xliff', 'po']) {
  test(`export as ${format} gives the text portable-doc strings export writes, code left out`, async () => {
    const out = await cli(['strings', 'export', path.join(tmp, 'doc.json'), '--to', 'nb', '--format', format]);
    assert.equal(out.status, 0, out.stderr);
    const reply = await call({ doc, action: 'export', to: 'nb', ...(format === 'po' ? { format } : {}) });
    assert.deepEqual(reply, { text: out.stdout, format, units: 4 });
    assert.doesNotMatch(reply.text, /npm run trail/);
    assert.deepEqual(doc, sent, 'the doc sent is not changed');
  });
}

test('a filled-in XLIFF imported back gives the translated doc with meta.lang; the empty unit is listed untranslated', async () => {
  const { text } = await call({ doc, action: 'export', to: 'nb' });
  const filled = text.replace(/(<unit [^>]*name="([^"]+)">[\s\S]*?<\/source>)/g, (all, head, name) => (nb[name] === undefined ? all : `${head}<target>${nb[name]}</target>`));
  const reply = await call({ doc, action: 'import', file: filled });
  const want = structuredClone(doc);
  want.title = 'Turguide';
  want.meta.lang = 'nb';
  want.blocks[0].content = [{ type: 'text', value: 'Før du går' }];
  want.blocks[1].items[0].content = [{ type: 'text', value: 'Vann' }];
  assert.deepEqual(reply, { doc: want, applied: 3, untranslated: [{ id: '/blocks/1/items/1/content', path: '/blocks/1' }], stale: [] });
  assert.deepEqual(doc, sent, 'the doc sent is not changed');
});

test('a filled-in PO imported back with lang sets that language, and a changed source is stale', async () => {
  const { text } = await call({ doc, action: 'export', to: 'nb', format: 'po' });
  const filled = text.replace(/msgctxt "([^"]+)"\nmsgid (".*")\nmsgstr ""/g, (all, name, id) => (nb[name] === undefined ? all : `msgctxt "${name}"\nmsgid ${id}\nmsgstr "${nb[name]}"`));
  const changed = structuredClone(doc);
  changed.title = 'Trail guide, second edition';
  const reply = await call({ doc: changed, action: 'import', file: filled, lang: 'nn' });
  assert.equal(reply.doc.meta.lang, 'nn');
  assert.equal(reply.doc.title, 'Trail guide, second edition');
  assert.deepEqual(reply.doc.blocks[0].content, [{ type: 'text', value: 'Før du går' }]);
  assert.equal(reply.applied, 2);
  assert.deepEqual(reply.stale, [{ id: '/title' }]);
});

test('a file for another doc, or one that is not XLIFF 2.0 or PO, is refused with the reason', async () => {
  const other = { blocks: [{ id: 'x', type: 'paragraph', content: [{ type: 'text', value: 'Elsewhere' }] }, { id: 'y', type: 'paragraph', content: [{ type: 'text', value: 'Else' }] }] };
  const { text } = await call({ doc: other, action: 'export', to: 'nb' });
  await assert.rejects(call({ doc, action: 'import', file: text.replace('name="/blocks/0/content"', 'name="/blocks/9/content"').replace('name="/blocks/1/content"', 'name="/blocks/8/content"') }), invalid(/name no text of this doc/));
  await assert.rejects(call({ doc, action: 'import', file: 'id,source,target\n/title,Trail guide,Turguide\n' }), invalid(/not XLIFF 2\.0 or PO/));
  await assert.rejects(call({ doc, action: 'import', file: '<?xml version="1.0"?>\n<xliff version="1.2"><file></file></xliff>' }), invalid(/not version 2\.0/));
  await assert.rejects(call({ doc, action: 'export', to: 'nb', file: text }), invalid(/file is for import/));
  await assert.rejects(call({ doc, action: 'export' }), invalid(/export needs to/));
});
