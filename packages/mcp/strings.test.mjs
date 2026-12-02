// The strings tool gives what portable-doc strings export writes, and puts a translated file back as strings import does.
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

const text = (value) => [{ type: 'text', value }];
const doc = {
  title: 'Trip',
  meta: { lang: 'en' },
  blocks: [
    { id: 'start', type: 'heading', level: 2, content: text('Before you start') },
    { id: 'packing', type: 'list', ordered: false, items: [{ content: text('Water') }, { content: text('Snacks') }] },
    { id: 'setup', type: 'code', lang: 'sh', value: 'npm run extract' },
  ],
};
const nb = { '/title': 'Tur', '/blocks/0/content': 'Før du begynner', '/blocks/1/items/0/content': 'Vann' };
const fill = (xlf, words) => xlf.replace(/(<unit [^>]*name="([^"]+)">[\s\S]*?<\/source>)/g, (all, head, name) => (words[name] === undefined ? all : `${head}<target>${words[name]}</target>`));
const call = async (args) => (await callTool({}, 'strings', args)).structuredContent;

test('strings is listed, local and read-only', () => {
  const tool = TOOLS.find((t) => t.name === 'strings');
  assert.ok(tool, 'strings is in TOOLS');
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.deepEqual(tool.inputSchema.required, ['doc', 'action']);
});

test('export gives the text portable-doc strings export writes, XLIFF and PO, code left out', async () => {
  fs.writeFileSync(path.join(tmp, 'doc.json'), JSON.stringify(doc));
  for (const format of ['xliff', 'po']) {
    const out = await cli(['strings', 'export', path.join(tmp, 'doc.json'), '--to', 'nb', '--format', format]);
    assert.equal(out.status, 0, out.stderr);
    const got = await call({ doc, action: 'export', to: 'nb', ...(format === 'po' ? { format } : {}) });
    assert.deepEqual(got, { text: out.stdout, format, units: 4 }, format);
    assert.doesNotMatch(got.text, /npm run extract/);
  }
  const named = await call({ doc, action: 'export', to: 'nb', name: 'trip.json' });
  assert.match(named.text, /original="trip\.json"/);
});

test('import of a filled-in copy gives the translated doc with meta.lang; an empty unit is untranslated; the doc sent is kept', async () => {
  const before = structuredClone(doc);
  const { text: xlf } = await call({ doc, action: 'export', to: 'nb' });
  const got = await call({ doc, action: 'import', file: fill(xlf, nb) });
  const want = structuredClone(doc);
  want.title = 'Tur';
  want.meta.lang = 'nb';
  want.blocks[0].content = text('Før du begynner');
  want.blocks[1].items[0].content = text('Vann');
  assert.deepEqual(got, { doc: want, applied: 3, untranslated: [{ id: 'packing', path: '/blocks/1/items/1/content' }], stale: [], bad: [] });
  assert.deepEqual(doc, before, 'the doc sent is not changed');

  const po = (await call({ doc, action: 'export', to: 'nb', format: 'po' })).text;
  const filled = po.replace('msgctxt "/title"\nmsgid "Trip"\nmsgstr ""', 'msgctxt "/title"\nmsgid "Trip"\nmsgstr "Tur"');
  const fromPo = await call({ doc, action: 'import', file: filled, lang: 'nn' });
  assert.equal(fromPo.doc.title, 'Tur');
  assert.equal(fromPo.doc.meta.lang, 'nn', 'lang overrides the file');
  assert.equal(fromPo.applied, 1);
  assert.equal(fromPo.untranslated.length, 3);
});

test('a unit whose source changed is stale and keeps its words', async () => {
  const { text: xlf } = await call({ doc, action: 'export', to: 'nb' });
  const changed = structuredClone(doc);
  changed.blocks[0].content = text('Before you go');
  const got = await call({ doc: changed, action: 'import', file: fill(xlf, nb) });
  assert.deepEqual(got.stale, [{ id: 'start', path: '/blocks/0/content' }]);
  assert.deepEqual(got.doc.blocks[0].content, text('Before you go'));
  assert.equal(got.applied, 2);
});

test('a file for another doc, or one that is not XLIFF 2.0 or PO, is refused with a reason', async () => {
  const other = { title: 'Recipes', blocks: [{ type: 'paragraph', content: text('Stir well') }] };
  const { text: xlf } = await call({ doc: other, action: 'export', to: 'nb' });
  await assert.rejects(callTool({}, 'strings', { doc, action: 'import', file: fill(xlf, { '/title': 'Oppskrifter' }) }), invalid(/none of the file's 2 units matches a text of this doc/));
  await assert.rejects(callTool({}, 'strings', { doc, action: 'import', file: 'Tur\nVann\n' }), invalid(/not XLIFF 2\.0 .* or gettext PO/));
  await assert.rejects(callTool({}, 'strings', { doc, action: 'import', file: xlf.replace('version="2.0"', 'version="1.2"') }), invalid(/not XLIFF 2\.0/));
});

test('wrong or misplaced arguments are InvalidParams naming them', async () => {
  await assert.rejects(callTool({}, 'strings', { doc, action: 'export' }), invalid(/export needs to/));
  await assert.rejects(callTool({}, 'strings', { doc, action: 'export', to: 'not a tag' }), invalid(/to takes a language tag/));
  await assert.rejects(callTool({}, 'strings', { doc, action: 'export', to: 'nb', format: 'csv' }), invalid(/format must be xliff or po/));
  await assert.rejects(callTool({}, 'strings', { doc, action: 'export', to: 'nb', file: 'x' }), invalid(/file is for action import/));
  await assert.rejects(callTool({}, 'strings', { doc, action: 'import', file: 'msgid ""', to: 'nb' }), invalid(/to is for action export/));
  await assert.rejects(callTool({}, 'strings', { doc, action: 'translate' }), invalid(/action must be export or import/));
  await assert.rejects(callTool({}, 'strings', { doc: 'nope', action: 'export', to: 'nb' }), invalid(/doc must be an object with a blocks array/));
});
