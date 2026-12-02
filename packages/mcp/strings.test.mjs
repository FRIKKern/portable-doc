// The strings tool gives the file portable-doc strings export writes, and puts a translated one back.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-strings-'));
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

const strings = async (args) => {
  const reply = await callTool({}, 'strings', args);
  assert.ok(!reply.isError, reply.content[0].text);
  return reply.structuredContent;
};

const doc = {
  title: 'Guide',
  meta: { lang: 'en' },
  blocks: [
    { id: 'start', type: 'heading', level: 2, content: [{ type: 'text', value: 'Before you start' }] },
    { id: 'packing', type: 'list', ordered: false, items: [{ content: [{ type: 'text', value: 'Water' }] }, { content: [{ type: 'strong', children: [{ type: 'text', value: 'Snacks' }] }] }] },
    { id: 'setup', type: 'code', lang: 'sh', value: 'npm run extract' },
  ],
};
fs.writeFileSync(path.join(tmp, 'doc.json'), JSON.stringify(doc));

const nb = { '/title': 'Veiledning', '/blocks/0/content': 'Før du begynner', '/blocks/1/items/0/content': 'Vann' };

test('strings is listed', () => {
  assert.ok(TOOLS.some((t) => t.name === 'strings'));
});

for (const format of ['xliff', 'po']) {
  test(`export as ${format} gives the text portable-doc strings export writes, code left out`, async () => {
    const out = await cli(['strings', 'export', path.join(tmp, 'doc.json'), '--to', 'nb', '--format', format]);
    assert.equal(out.status, 0, out.stderr);
    const got = await strings({ action: 'export', doc, to: 'nb', ...(format === 'po' ? { format } : {}) });
    assert.equal(got.text, out.stdout);
    assert.equal(got.format, format);
    assert.equal(got.units, 4);
    assert.doesNotMatch(got.text, /npm run extract/);
  });
}

test('a filled-in XLIFF imported back gives the translated doc with meta.lang; the empty unit is untranslated', async () => {
  const { text } = await strings({ action: 'export', doc, to: 'nb' });
  const filled = text.replace(/(<unit [^>]*name="([^"]+)">[\s\S]*?<\/source>)/g, (all, head, name) => (nb[name] === undefined ? all : `${head}<target>${nb[name]}</target>`));
  const got = await strings({ action: 'import', doc, file: filled });
  const want = structuredClone(doc);
  want.title = 'Veiledning';
  want.meta.lang = 'nb';
  want.blocks[0].content = [{ type: 'text', value: 'Før du begynner' }];
  want.blocks[1].items[0].content = [{ type: 'text', value: 'Vann' }];
  assert.deepEqual(got.doc, want);
  assert.equal(got.applied, 3);
  assert.deepEqual(got.untranslated, [{ id: 'packing', path: '/blocks/1/items/1/content' }]);
  assert.deepEqual(got.stale, []);
  assert.equal(doc.title, 'Guide', 'the doc sent is not changed');
});

test('a filled-in PO imported with lang sets that language', async () => {
  const { text } = await strings({ action: 'export', doc, to: 'nb', format: 'po' });
  const filled = text.replace(/msgctxt "([^"]+)"\nmsgid (".*")\nmsgstr ""/g, (all, ctx, id) => (nb[ctx] === undefined ? all : `msgctxt "${ctx}"\nmsgid ${id}\nmsgstr "${nb[ctx]}"`));
  const got = await strings({ action: 'import', doc, file: filled, lang: 'nn' });
  assert.equal(got.doc.meta.lang, 'nn');
  assert.equal(got.doc.blocks[0].content[0].value, 'Før du begynner');
  assert.equal(got.applied, 3);
});

test('a changed source is stale', async () => {
  const { text } = await strings({ action: 'export', doc, to: 'nb' });
  const changed = structuredClone(doc);
  changed.blocks[0].content[0].value = 'Before you go';
  const got = await strings({ action: 'import', doc: changed, file: text.replace('<source>Before you start</source>', '<source>Before you start</source><target>Før du begynner</target>') });
  assert.deepEqual(got.stale, [{ id: '/blocks/0/content' }]);
  assert.equal(got.doc.blocks[0].content[0].value, 'Before you go');
});

test('a file for another doc, or one that is not XLIFF 2.0 or PO, is refused', async () => {
  // Its one unit is /blocks/3/content, a pointer this doc has no text at.
  const other = { blocks: [{}, {}, {}, { type: 'paragraph', content: [{ type: 'text', value: 'Elsewhere' }] }] };
  const { text } = await strings({ action: 'export', doc: other, to: 'nb' });
  await assert.rejects(callTool({}, 'strings', { action: 'import', doc, file: text }), invalid(/another doc/));
  await assert.rejects(callTool({}, 'strings', { action: 'import', doc, file: 'id,source,target\n' }), invalid(/not XLIFF 2\.0 or PO/));
  await assert.rejects(callTool({}, 'strings', { action: 'import', doc, file: '<?xml version="1.0"?><xliff version="1.2"></xliff>' }), invalid(/not XLIFF 2\.0/));
  await assert.rejects(callTool({}, 'strings', { action: 'export', doc, to: 'not a tag' }), invalid(/language tag/));
});
