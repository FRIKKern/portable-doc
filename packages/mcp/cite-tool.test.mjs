// The cite tool: the [@key] citations across the docs sent against a references doc, as portable-doc
// cite --json lists them for the same docs written as files. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';
import { MAX_CITE_DOCS } from './tools/cite.js';

const text = (value) => ({ type: 'text', value });
const cite = (value) => ({ type: 'code', value });
const para = (...content) => ({ type: 'paragraph', content });
const REFS = { title: 'References', blocks: ['knuth1984', 'lamport1994', 'unused2001'].map((id) => ({ id, type: 'paragraph', text: id })) };
const DOCS = [
  { name: 'intro.json', doc: { blocks: [para(text('As '), cite('[@knuth1984, p. 4]'), text(' shows.'))] } },
  { name: 'method.json', doc: { blocks: [{ type: 'section', blocks: [para(cite('[@knuth1984; @lamprt1994]'))] }] } },
];

const call = (args) => callTool({}, 'cite', args).then((r) => r.structuredContent);
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-cite-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('cite is listed, local, read-only and idempotent, and takes docs and references', () => {
  const tool = TOOLS.find((t) => t.name === 'cite');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['docs', 'references']);
  assert.deepEqual(tool.inputSchema.required, ['docs']);
});

test('two docs citing knuth1984 and lamprt1994 give knuth1984 cited with its names, lamprt1994 missing with closest lamport1994 and unused2001 unused', async () => {
  assert.deepEqual(await call({ docs: DOCS, references: REFS }), {
    cited: [{ key: 'knuth1984', count: 2, names: ['intro.json', 'method.json'] }],
    missing: [{ key: 'lamprt1994', count: 1, names: ['method.json'], closest: 'lamport1994' }],
    unused: ['unused2001'],
  });
});

test('the reply matches portable-doc cite --json on the same docs and references written as files', async () => {
  const papers = path.join(tmp, 'papers');
  fs.mkdirSync(papers);
  for (const { name, doc } of DOCS) fs.writeFileSync(path.join(papers, name), JSON.stringify(doc));
  const refs = path.join(tmp, 'refs.json');
  fs.writeFileSync(refs, JSON.stringify(REFS));
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: true };
  assert.equal(await main(['cite', papers, '--references', refs, '--json'], io), 0);
  const { references, ...cli } = JSON.parse(stdout);
  const named = ({ docs, ...row }) => ({ ...row, names: docs.map((f) => path.basename(f)) });
  const want = { cited: cli.cited.map(named), missing: cli.missing.map(named), unused: cli.unused };
  assert.equal(want.missing.length, 1);
  assert.deepEqual(await call({ docs: DOCS, references: REFS }), want);
});

test('without references every cited key is cited, and missing and unused are empty', async () => {
  assert.deepEqual(await call({ docs: DOCS }), {
    cited: [{ key: 'knuth1984', count: 2, names: ['intro.json', 'method.json'] }, { key: 'lamprt1994', count: 1, names: ['method.json'] }],
    missing: [],
    unused: [],
  });
});

test('a doc that is not a doc, a name given twice, too many docs or a references value that is not a doc is InvalidParams naming it', async () => {
  await assert.rejects(callTool({}, 'cite', { docs: [{ name: 'a.json', doc: 'nope' }] }), invalid(/docs\[0\]\.doc must be/));
  await assert.rejects(callTool({}, 'cite', { docs: [DOCS[0], DOCS[0]] }), invalid(/docs\[1\]\.name "intro\.json" is already the name/));
  const many = Array.from({ length: MAX_CITE_DOCS + 1 }, (_, i) => ({ name: `d${i}.json`, doc: [] }));
  await assert.rejects(callTool({}, 'cite', { docs: many }), invalid(/1 to 500/));
  await assert.rejects(callTool({}, 'cite', { docs: DOCS, references: 'refs.bib' }), invalid(/references must be/));
});
