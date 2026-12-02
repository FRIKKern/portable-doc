import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const doc = {
  title: 'Harbour guide',
  meta: { lang: 'en' },
  blocks: [
    { id: 'start', type: 'heading', level: 2, content: text('Before you sail') },
    { id: 'packing', type: 'list', ordered: false, items: [{ content: text('Water') }, { content: text('Rope') }] },
    { id: 'setup', type: 'code', lang: 'sh', value: 'npm run tide' },
  ],
};
const sent = structuredClone(doc);
// Rope is left out, so its unit stays empty.
const NB = { 'Harbour guide': 'Havneguide', 'Before you sail': 'Før du seiler', Water: 'Vann' };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-mcp-strings-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const docFile = path.join(tmp, 'guide.json');
fs.writeFileSync(docFile, JSON.stringify(doc));

async function cli(...args) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['strings', ...args], io), 0);
  return stdout;
}

const call = async (args) => {
  const reply = await callTool({}, 'strings', args);
  assert.equal(reply.isError, undefined);
  return reply.structuredContent;
};
const refused = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};
const fillXliff = (xliff) => xliff.replace(/<source>([^<]*)<\/source>/g, (m, s) => `${m}\n        <target>${NB[s] ?? ''}</target>`);
const fillPo = (po) => po.replace(/msgid "(.*)"\nmsgstr ""/g, (m, s) => `msgid "${s}"\nmsgstr "${NB[s] ?? ''}"`);

test('strings is listed, local, read-only and idempotent, and needs action and doc', () => {
  const tool = TOOLS.find((t) => t.name === 'strings');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['action', 'doc']);
  assert.deepEqual(tool.inputSchema.properties.action.enum, ['export', 'import']);
});

test('export gives the text portable-doc strings export writes, XLIFF and PO, with code left out', async () => {
  const xliff = await call({ action: 'export', doc, to: 'nb', name: 'guide.json' });
  assert.equal(xliff.text, await cli('export', docFile, '--to', 'nb'));
  assert.equal(xliff.format, 'xliff');
  assert.equal(xliff.units, 4);
  assert.doesNotMatch(xliff.text, /npm run tide/);
  const po = await call({ action: 'export', doc, to: 'nb', format: 'po' });
  assert.equal(po.text, await cli('export', docFile, '--to', 'nb', '--format', 'po'));
  assert.deepEqual({ format: po.format, units: po.units }, { format: 'po', units: 4 });
  assert.deepEqual(doc, sent);
});

test('a filled-in XLIFF comes back as the translated doc with meta.lang, the empty unit listed untranslated', async () => {
  const { text: exported } = await call({ action: 'export', doc, to: 'nb' });
  const got = await call({ action: 'import', doc, file: fillXliff(exported) });
  assert.equal(got.doc.title, 'Havneguide');
  assert.deepEqual(got.doc.meta, { lang: 'nb' });
  assert.deepEqual(got.doc.blocks[0], { id: 'start', type: 'heading', level: 2, content: text('Før du seiler') });
  assert.deepEqual(got.doc.blocks[1].items.map((i) => i.content), [text('Vann'), text('Rope')]);
  assert.deepEqual(got.doc.blocks[2], doc.blocks[2]);
  assert.equal(got.applied, 3);
  assert.deepEqual(got.untranslated, [{ id: 'packing', path: '/blocks/1/items/1/content' }]);
  assert.deepEqual(got.stale, []);
  assert.deepEqual(got.bad, []);
  assert.deepEqual(validate(got.doc), { ok: true });
  assert.deepEqual(doc, sent);
});

test('a filled-in PO comes back the same way, and lang overrides the file', async () => {
  const { text: exported } = await call({ action: 'export', doc, to: 'nb', format: 'po' });
  const got = await call({ action: 'import', doc, file: fillPo(exported), lang: 'nn' });
  assert.equal(got.doc.title, 'Havneguide');
  assert.deepEqual(got.doc.meta, { lang: 'nn' });
  assert.deepEqual(got.untranslated, [{ id: 'packing', path: '/blocks/1/items/1/content' }]);
});

test('a file for another doc, or not XLIFF 2.0 or PO, is refused with the reason', async () => {
  const other = { title: 'Fuel dock', blocks: [{ id: 'fuel', type: 'heading', level: 2, content: text('Opening hours') }, { id: 'list', type: 'list', ordered: false, items: [{ content: text('Diesel') }, { content: text('Petrol') }] }] };
  const { text: theirs } = await call({ action: 'export', doc: other, to: 'nb' });
  await assert.rejects(callTool({}, 'strings', { action: 'import', doc, file: fillXliff(theirs) }), refused(/none of the file's 4 units matches a text of this doc/));
  await assert.rejects(callTool({}, 'strings', { action: 'import', doc, file: 'Harbour guide in Norwegian' }), refused(/not XLIFF 2\.0 or PO/));
  await assert.rejects(callTool({}, 'strings', { action: 'import', doc, file: '<?xml version="1.0"?>\n<xliff version="1.2"></xliff>' }), refused(/XLIFF 1\.2; strings reads XLIFF 2\.0/));
  await assert.rejects(callTool({}, 'strings', { action: 'export', doc }), refused(/export needs to/));
  await assert.rejects(callTool({}, 'strings', { action: 'export', doc, to: 'nb', file: '' }), refused(/file is for import, not export/));
  assert.deepEqual(doc, sent);
});
