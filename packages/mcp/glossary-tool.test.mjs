// SPDX-License-Identifier: Apache-2.0
// The glossary tool: each glossary term's first use in the docs sent, the unused terms and the undefined
// jargon, as portable-doc glossary --json lists them for the same docs written as files; with link, the
// docs as portable-doc glossary --link writes them. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const heading = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const para = (...content) => ({ type: 'paragraph', content });
const GLOSSARY = {
  title: 'Glossary',
  blocks: [
    heading(2, 'API'),
    para(t('The interface programs call.')),
    heading(2, 'Tide window'),
    para(t('Also: slack water')),
    { type: 'table', id: 'gear', head: [[t('Term')], [t('Meaning')]], rows: [[[t('Bollard')], [t('A post.')]]] },
  ],
};
const DOCS = [
  { name: 'guides/deploy.json', doc: { blocks: [heading(2, 'API keys'), para(t('Call the '), t('API', ['italic']), t(' in the tide window; the API answers. NASA knows.'))] } },
  { name: 'guides/moor.json', doc: { blocks: [para({ type: 'code', value: 'API' }, t(' Moor in slack water, as NASA says.'))] } },
  { name: 'guides/ops.json', doc: { blocks: [para(t('NASA runs it.'))] } },
];

const call = (args) => callTool({}, 'glossary', args).then((r) => r.structuredContent);
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-glossary-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** The CLI run on DOCS written as files under a fresh folder: { status, stdout, stderr, dir }. */
async function cli(args) {
  const dir = fs.mkdtempSync(path.join(tmp, 'run-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'guides'));
  fs.writeFileSync(path.join(dir, 'glossary.json'), JSON.stringify(GLOSSARY));
  for (const { name, doc } of DOCS) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  const r = { stdout: '', stderr: '', dir };
  const io = { stdout: (s) => void (r.stdout += s), stderr: (s) => void (r.stderr += s), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(['glossary', ...DOCS.map((d) => d.name), '--glossary', 'glossary.json', ...args], io);
  } finally {
    process.chdir(back);
  }
  return r;
}

test('glossary is listed, local, read-only and idempotent, and needs docs and glossary', () => {
  const tool = TOOLS.find((x) => x.name === 'glossary');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['docs', 'glossary', 'glossary_name', 'link']);
  assert.deepEqual(tool.inputSchema.required, ['docs', 'glossary']);
});

test('gives the same JSON as portable-doc glossary --json for the same docs written as files', async () => {
  const r = await cli(['--json']);
  assert.equal(r.status, 0, r.stderr);
  const out = await call({ docs: DOCS, glossary: GLOSSARY });
  assert.deepEqual(out, JSON.parse(r.stdout));
  assert.deepEqual(out.links.map((l) => `${l.file} ${l.term} ${l.href}`), ['guides/deploy.json API ../glossary.json#api', 'guides/deploy.json Tide window ../glossary.json#tide-window', 'guides/moor.json Tide window ../glossary.json#tide-window']);
  assert.deepEqual(out.unused, ['Bollard']);
  assert.deepEqual(out.undefined, [{ word: 'NASA', docs: 3 }]);
});

test('link gives each changed doc as glossary --link writes it, and leaves the docs sent as they were', async () => {
  const r = await cli(['--link']);
  assert.equal(r.status, 0, r.stderr);
  const sent = structuredClone(DOCS);
  const out = await call({ docs: sent, glossary: GLOSSARY, link: true });
  assert.deepEqual(sent, DOCS, 'the docs sent are not changed');
  assert.deepEqual(out.docs.map((d) => d.name), ['guides/deploy.json', 'guides/moor.json']);
  for (const { name, doc } of out.docs) assert.deepEqual(doc, JSON.parse(fs.readFileSync(path.join(r.dir, name), 'utf8')), name);
  assert.deepEqual(out.docs[0].doc.blocks[1].content[1], t('API', ['italic', { type: 'link', href: '../glossary.json#api' }]));
  // glossary_name sets where each href leads.
  const named = await call({ docs: DOCS, glossary: GLOSSARY, glossary_name: 'guides/terms.json' });
  assert.equal(named.links[0].href, 'terms.json#api');
});

test('a glossary that is not a doc or a link that is not true or false is InvalidParams', async () => {
  const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
  await assert.rejects(call({ docs: DOCS, glossary: 5 }), invalid(/glossary must be/));
  await assert.rejects(call({ docs: DOCS, glossary: GLOSSARY, link: 'yes' }), invalid(/link must be true or false/));
});
