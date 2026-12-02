// SPDX-License-Identifier: Apache-2.0
// portable-doc explain says what MCP explain says: for the same doc, the same where, under,
// guess, first and fix in --json, and the human output and --markdown print them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { explainAll } from './explain-text.js';
import { main } from './index.js';
import { explainError, shown } from './words.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-explain-parity-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const brokenDir = new URL('../../fixtures/broken/', import.meta.url);

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const typeless = { blocks: [{ type: 'h2', text: 'Pictures' }, { type: 'paragraph', text: 'Below.' }, { src: 'a.png', alt: 'A' }] };
const slot = { blocks: [{ type: 'h2', text: 'Install' }, { type: 'card', slots: { body: [{ type: 'paragraph', text: 'Fine.' }, { type: 'paragraph', content: 'Hi' }] } }] };
const docs = [
  ...fs.readdirSync(brokenDir).filter((f) => f.endsWith('.json')).sort().map((f) => [f, JSON.parse(fs.readFileSync(new URL(f, brokenDir), 'utf8')).doc]),
  ['typeless.json', typeless],
  ['slot.json', slot],
];

/** The doc's errors as explain --json gives them, MCP explain's reply for the same errors and doc, and the human output. */
async function both(name, doc) {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, JSON.stringify(doc));
  const json = await call(['explain', '--json', file]);
  assert.equal(json.status, 1, `${name}: ${json.stderr}`);
  const errors = JSON.parse(json.stdout).files[0].errors;
  const asked = errors.map(({ code, path: at, message }) => (message === undefined ? { code, path: at } : { code, path: at, message }));
  const mcp = (await callTool({}, 'explain', { errors: asked, doc })).structuredContent.explanations;
  const human = (await call(['explain', file])).stdout;
  return { file, errors, mcp, human };
}

test('every broken fixture, a typeless block and a slot error: explain --json gives MCP explain\'s where, under, guess, first and fix', async () => {
  assert.ok(docs.length > 30, 'the broken fixtures are read');
  for (const [name, doc] of docs) {
    const { errors, mcp } = await both(name, doc);
    assert.ok(errors.length > 0, name);
    assert.equal(mcp.length, errors.length, name);
    errors.forEach((e, i) => {
      const m = mcp[i];
      const label = `${name} ${e.path}`;
      assert.equal(e.where, m.where, label);
      assert.equal(e.under, m.under, label);
      assert.equal(e.first, m.first ?? null, label);
      assert.equal(e.fix, m.fix, label);
      if (e.guess === null) assert.doesNotMatch(m.text, /Did you mean|content takes inline nodes/, label);
      else assert.ok(m.text.includes(` ${e.guess} Refused when `), `${label}: ${m.text}`);
    });
  }
});

test('the typeless {src, alt} block gets type "image" as its guess, under its heading, printed too', async () => {
  const { errors, human } = await both('typeless.json', typeless);
  const e = errors.find((x) => x.path === '/blocks/2/type');
  assert.ok(e, JSON.stringify(errors));
  assert.equal(e.guess, 'Did you mean type "image"?');
  assert.equal(e.under, 'Pictures');
  assert.equal(e.where, 'block 3 › field "type"');
  assert.ok(human.includes('   At block 3 › field "type", under the heading "Pictures".\n'), human);
  assert.ok(human.includes('\n   Did you mean type "image"?\n'), human);
  assert.ok(human.includes(`\n   Fix: ${e.fix}\n`), human);
});

test('a slot error is named by the slot, with the inline shape as its guess, in the output and --markdown', async () => {
  const { file, errors, human } = await both('slot.json', slot);
  const e = errors.find((x) => x.path === '/blocks/1/slots/body/1/content');
  assert.ok(e, JSON.stringify(errors));
  assert.equal(e.where, 'block 2 (card) › body, block 2 (paragraph) › field "content"');
  assert.equal(e.under, 'Install');
  assert.match(e.guess, /^content takes inline nodes: \[\{ "type": "text", "value": "Hi" \}\]/);
  assert.ok(human.includes(`   At ${e.where}, under the heading "Install".\n`), human);
  const md = (await call(['explain', '--markdown', file])).stdout;
  assert.ok(md.includes('body, block 2'), md);
  assert.ok(md.includes('content takes inline nodes'), md);
  assert.ok(md.includes('Fix: '), md);
});

test('a duplicate id names the first block in --json, the output and --github', async () => {
  const doc = { blocks: [{ id: 'a', type: 'paragraph', text: 'One.' }, { type: 'section', blocks: [{ id: 'a', type: 'paragraph', text: 'Two.' }] }] };
  const { file, errors, mcp, human } = await both('dupe.json', doc);
  const i = errors.findIndex((x) => x.code === 'duplicate_block_id');
  assert.equal(errors[i].first, '/blocks/0');
  assert.equal(mcp[i].first, '/blocks/0');
  assert.ok(human.includes('\n   The first block with this id is at block 1 (paragraph, id "a").\n'), human);
  const github = (await call(['explain', '--github', file])).stdout;
  assert.ok(github.includes('The first block with this id is at block 1 (paragraph, id "a").'), github);
});

test('a table cell error reads as row and cell, as MCP explain reads it, and explain prints it', async () => {
  const doc = { blocks: [{ type: 'h2', text: 'Prices' }, { type: 'table', id: 'prices', rows: [['Tea', '3'], ['Coffee', '4', 'z', [{ type: 'bannr' }]]] }] };
  const error = { code: 'unknown_block_type', path: '/blocks/1/rows/1/3/0/type', message: '"bannr" is not a PortableDoc block type' };
  const [told] = explainAll([error], doc);
  const [mcp] = (await callTool({}, 'explain', { errors: [error], doc })).structuredContent.explanations;
  assert.equal(told.where, 'block 2 (table, id "prices") › row 2, cell 4 › item 1 (bannr) › field "type"');
  assert.equal(told.where, mcp.where);
  assert.equal(told.under, 'Prices');
  assert.equal(told.under, mcp.under);
  const lines = explainError(error, doc, shown, told);
  assert.equal(lines[1], `At ${told.where}, under the heading "Prices".`);
});
