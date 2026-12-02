// The strings tool gives what portable-doc strings export writes, and imports a translated file as strings import does.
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
// The tool's XLIFF names doc.json as its original, so the CLI export is of a file by that name.
const file = path.join(tmp, 'doc.json');

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};
const text = (value) => [{ type: 'text', value }];
const doc = {
  title: 'Trip',
  meta: { lang: 'en' },
  blocks: [
    { id: 'start', type: 'heading', level: 2, content: text('Before you go') },
    { id: 'packing', type: 'list', ordered: false, items: [{ content: text('Water') }, { content: [{ type: 'strong', children: text('Snacks') }] }] },
    { id: 'setup', type: 'code', lang: 'sh', value: 'npm run trip' },
  ],
};
fs.writeFileSync(file, JSON.stringify(doc));
const nb = { '/title': 'Tur', '/blocks/0/content': 'Før du drar', '/blocks/1/items/0/content': 'Vann', '/blocks/1/items/1/content': '<pc id="1">Niste</pc>' };
const fill = (xlf, words) => xlf.replace(/(<unit [^>]*name="([^"]+)">[\s\S]*?<\/source>)/g, (all, head, name) => (words[name] === undefined ? all : `${head}<target>${words[name]}</target>`));
const strings = async (args) => (await callTool({}, 'strings', args)).structuredContent;

test('strings comes after split, local, read-only and idempotent', () => {
  const at = TOOLS.findIndex((t) => t.name === 'split');
  assert.equal(TOOLS[at + 1].name, 'strings');
  assert.deepEqual(TOOLS[at + 1].annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.equal(TOOLS[at + 1].inputSchema.additionalProperties, false);
});

test('export of a heading, a list and a code block gives the text portable-doc strings export writes, code left out, as XLIFF and PO', async () => {
  for (const format of ['xliff', 'po']) {
    const got = await strings({ action: 'export', doc, to: 'nb', ...(format === 'po' ? { format } : {}) });
    const out = await cli(['strings', 'export', file, '--to', 'nb', '--format', format]);
    assert.equal(out.status, 0, out.stderr);
    assert.deepEqual(got, { text: out.stdout, format, units: 4 }, format);
    assert.doesNotMatch(got.text, /npm run trip/);
  }
});

test('a filled-in copy imported back gives the translated doc with meta.lang, ids kept, as strings import writes it; one empty unit is untranslated', async () => {
  const before = structuredClone(doc);
  const { text: xlf } = await strings({ action: 'export', doc, to: 'nb' });
  const filled = fill(xlf, { ...nb, '/blocks/1/items/0/content': '' });
  const got = await strings({ action: 'import', doc, file: filled });
  assert.deepEqual(got.untranslated, [{ id: 'packing', path: '/blocks/1/items/0/content' }]);
  assert.deepEqual(got.stale, []);
  assert.deepEqual(got.bad, []);
  assert.equal(got.applied, 3);
  assert.equal(got.doc.meta.lang, 'nb');
  assert.equal(got.doc.title, 'Tur');
  assert.deepEqual(got.doc.blocks[0], { ...doc.blocks[0], content: text('Før du drar') });
  assert.deepEqual(got.doc.blocks[1].items, [{ content: text('Water') }, { content: [{ type: 'strong', children: text('Niste') }] }]);
  assert.deepEqual(got.doc.blocks[2], doc.blocks[2]);
  assert.deepEqual(doc, before, 'the doc sent is not changed');

  fs.writeFileSync(path.join(tmp, 'filled.xlf'), filled);
  const out = await cli(['strings', 'import', file, path.join(tmp, 'filled.xlf')]);
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual(got.doc, JSON.parse(out.stdout));

  const all = await strings({ action: 'import', doc, file: fill(xlf, nb), lang: 'nn' });
  assert.equal(all.applied, 4);
  assert.deepEqual(all.untranslated, []);
  assert.equal(all.doc.meta.lang, 'nn', 'lang overrides the file');
});

test('a PO file imports too, and a changed source is stale', async () => {
  const { text: po } = await strings({ action: 'export', doc, to: 'nb', format: 'po' });
  const filled = po.replace('msgid "Before you go"\nmsgstr ""', 'msgid "Before you leave"\nmsgstr "Før du drar"').replace('msgid "Water"\nmsgstr ""', 'msgid "Water"\nmsgstr "Vann"');
  const got = await strings({ action: 'import', doc, file: filled });
  assert.deepEqual(got.stale, [{ id: 'start', path: '/blocks/0/content' }]);
  assert.equal(got.applied, 1);
  assert.deepEqual(got.doc.blocks[1].items[0].content, text('Vann'));
  assert.deepEqual(got.doc.blocks[0], doc.blocks[0]);
});

test('a file for another doc, a file that is not XLIFF 2.0 or PO, and arguments for the other action are refused with a reason', async () => {
  const other = { blocks: [{ type: 'image', src: 'https://example.com/map.png', alt: 'A map' }, { type: 'paragraph', content: text('Elsewhere') }] };
  const { text: xlf, units } = await strings({ action: 'export', doc: other, to: 'nb' });
  assert.equal(units, 2);
  const foreign = fill(xlf, { '/blocks/0/alt': 'Et kart', '/blocks/1/content': 'Andre steder' });
  await assert.rejects(callTool({}, 'strings', { action: 'import', doc, file: foreign }), invalid(/units name no text of this doc/));
  await assert.rejects(callTool({}, 'strings', { action: 'import', doc, file: '{"blocks":[]}' }), invalid(/not XLIFF 2\.0 or PO/));
  await assert.rejects(callTool({}, 'strings', { action: 'import', doc, file: '<?xml version="1.0"?><xliff version="1.2"></xliff>' }), invalid(/not XLIFF 2\.0/));
  await assert.rejects(callTool({}, 'strings', { action: 'export', doc }), invalid(/export needs to/));
  await assert.rejects(callTool({}, 'strings', { action: 'export', doc, to: 'nb', file: '' }), invalid(/file is for action import/));
  await assert.rejects(callTool({}, 'strings', { action: 'export', doc, to: 'not a tag' }), invalid(/language tag/));
  await assert.rejects(callTool({}, 'strings', { action: 'translate', doc }), invalid(/action must be export or import/));
});
