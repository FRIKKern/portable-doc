// The strings tool gives the file portable-doc strings export writes, and puts a translated one back.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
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

// The import's message for `file`, or null when it imports: what the XLIFF 2.0 check decides. A file it
// takes names no text of `doc`, so it goes on to the another-doc refusal.
const NOT_XLIFF = 'MCP error -32602: file is XML but not XLIFF 2.0; export again with format xliff';
const OTHER_DOC = 'MCP error -32602: file has no unit that names a text of this doc; it was exported from another doc, so export this one again';
const importError = (file) => callTool({}, 'strings', { action: 'import', doc, file }).then(() => null, (e) => e.message);

test('a file is XLIFF 2.0 when some <xliff tag holds version 2.x before its >', async () => {
  const cases = [
    ['<xliff version="2.0">', OTHER_DOC],
    ["<xliff srcLang=\"en\"\n  version = '2.10\">", OTHER_DOC],
    ['<xliff\u2028version="2.0">', OTHER_DOC],
    ['<xliff <xliff version="2.1"', OTHER_DOC],
    ['<xliff> <xliff\tversion="2.0"><x>', OTHER_DOC],
    ['<?xml?><xliff>\r\n<xliff version="2.0">', OTHER_DOC],
    ['<xliff\ud800 version="2.0">', OTHER_DOC],
    ['<xliff>version="2.0"', NOT_XLIFF],
    ['<xliff version="1.2"> version="2.0"', NOT_XLIFF],
    ['<xliffa version="2.0">', NOT_XLIFF],
    ['<xliff_ version="2.0">', NOT_XLIFF],
    ['<xliff version="2.">', NOT_XLIFF],
    ['<xliffversion="2.0">', NOT_XLIFF],
    ['<xliff><xliff><xliff> version="2.0"', NOT_XLIFF],
    ['<xliff', NOT_XLIFF],
  ];
  assert.deepEqual(await Promise.all(cases.map(([file]) => importError(file))), cases.map(([, want]) => want));
});

test('the XLIFF 2.0 check reads many <xliff tags in linear time', async () => {
  // Each <xliff was read to the next > or the file's end: a square for these, seconds at 240 KB.
  for (const file of ['<xliff'.repeat(40_000), '<xliff '.repeat(40_000), `<xliff>${'<xliff\n'.repeat(40_000)}`, `${'<xliff version="1.2" '.repeat(12_000)}`]) {
    assert.equal(await underBudget(250, () => importError(file)), NOT_XLIFF);
  }
  for (const file of [`${'<xliff '.repeat(40_000)}version="2.0">`, `${'<xliff>'.repeat(40_000)}<xliff version="2.0">`]) {
    assert.equal(await underBudget(250, () => importError(file)), OTHER_DOC);
  }
});

test('an older file whose texts are all code still imports: applied, untranslated when empty, and never another doc', async () => {
  const code = (value) => [{ type: 'text', value, marks: ['code'] }];
  const all = { blocks: [{ id: 'save', type: 'paragraph', content: code('Save') }, { id: 'open', type: 'paragraph', content: code('Open') }] };
  const file = [
    'msgid ""\nmsgstr "Language: nb\\n"',
    'msgctxt "/blocks/0/content"\nmsgid "<1>Save</1>"\nmsgstr "<1>Lagre</1>"',
    'msgctxt "/blocks/1/content"\nmsgid "<1>Open</1>"\nmsgstr ""',
  ].join('\n\n');
  const got = await strings({ action: 'import', doc: all, file });
  assert.deepEqual(got.doc.blocks, [{ ...all.blocks[0], content: code('Lagre') }, all.blocks[1]]);
  assert.equal(got.applied, 1);
  assert.deepEqual(got.untranslated, [{ id: 'open', path: '/blocks/1/content' }]);
  assert.deepEqual(got.stale, []);
  assert.deepEqual(got.bad, []);
});
