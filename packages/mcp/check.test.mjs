// The check tool: validate, lint and the doc's own links in one call with one ok, the rows
// portable-doc check --json prints for one file, without its file key.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const doc = {
  blocks: [
    { type: 'heading', level: 2, content: text('Tides') },
    { type: 'heading', level: 4, content: text('Spring tides') },
    { type: 'paragraph', content: [{ type: 'link', href: '#missing', children: text('See the chart') }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'Also ' }, { type: 'wikilink', target: 'Nowhere', children: text('Nowhere') }] },
  ],
};
const clean = {
  title: 'Harbour',
  blocks: [
    { type: 'heading', level: 2, content: text('Tides'), id: 'tides' },
    { type: 'paragraph', content: [{ type: 'link', href: '#spring-tides', children: text('On to spring tides') }] },
    { type: 'heading', level: 3, content: text('Spring tides'), id: 'spring-tides' },
    { type: 'paragraph', content: [{ type: 'text', value: 'Also ' }, { type: 'wikilink', target: 'Harbour#spring-tides', children: text('spring tides') }] },
  ],
};
const broken = { blocks: [{ type: 'nope' }, { type: 'heading', level: 2, content: text('Tides') }, { type: 'heading', level: 5, content: text('Deep') }] };

const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const call = async (args) => (await callTool({}, 'check', args)).structuredContent;
const key = (p) => `${p.check} ${p.rule} ${p.path}`;

async function cliCheck(value) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-check-'));
  try {
    const file = path.join(dir, 'doc.json');
    fs.writeFileSync(file, JSON.stringify(value));
    let stdout = '';
    const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
    await main(['check', file, '--json', '--no-config'], io);
    return JSON.parse(stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('check is listed, local and read-only, and takes doc', () => {
  const tool = TOOLS.find((t) => t.name === 'check');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
});

test('a heading jump, a #missing link and a [[Nowhere]] wikilink give ok false and three rows, as check --json gives them', async () => {
  const reply = await call({ doc });
  assert.equal(reply.ok, false);
  assert.deepEqual(reply.counts, { validate: 0, lint: 1, links: 2 });
  assert.equal(reply.links, 'this doc only');
  assert.deepEqual(reply.problems.map(key), ['lint heading-jump /blocks/1', 'links missing /blocks/2', 'links missing /blocks/3']);
  assert.match(reply.problems[2].message, /\[\[Nowhere\]\] is not there/);
  for (const p of reply.problems) assert.deepEqual(Object.keys(p), ['check', 'rule', 'path', 'message', 'severity']);
  assert.deepEqual(reply.problems.map((p) => p.severity), ['warning', 'error', 'error']);
  // The CLI judges #anchors but not wikilinks without a folder of docs; every row it gives is here, word for word, the severity aside.
  const cli = (await cliCheck(doc)).map(({ file, ...p }) => p);
  assert.deepEqual(cli, reply.problems.slice(0, 2).map(({ severity, ...p }) => p));
});

test('a clean doc gives ok true and no rows', async () => {
  assert.deepEqual(await call({ doc: clean }), { ok: true, counts: { validate: 0, lint: 0, links: 0 }, problems: [], links: 'this doc only' });
  assert.deepEqual(await cliCheck(clean), []);
});

test('skip lint drops the lint row and its count', async () => {
  const reply = await call({ doc, skip: ['lint'] });
  assert.deepEqual(reply.problems.map(key), ['links missing /blocks/2', 'links missing /blocks/3']);
  assert.deepEqual(reply.counts, { validate: 0, links: 2 });
  assert.deepEqual(reply.skipped, { lint: 'left out by skip' });
  await assert.rejects(callTool({}, 'check', { doc, skip: ['lint'], ignore: ['heading-jump'] }), invalid(/ignore set lint/));
  await assert.rejects(callTool({}, 'check', { doc, skip: ['lnks'] }), invalid(/unknown check "lnks".*Did you mean links\?/));
});

test('a broken doc gives only validate rows, and says lint and links were skipped', async () => {
  const reply = await call({ doc: broken });
  assert.equal(reply.ok, false);
  assert.ok(reply.problems.length > 0);
  assert.ok(reply.problems.every((p) => p.check === 'validate'));
  assert.deepEqual(Object.keys(reply.counts), ['validate']);
  assert.deepEqual(Object.keys(reply.skipped), ['lint', 'links']);
  const cli = (await cliCheck(broken)).filter((p) => p.check === 'validate').map(({ file, ...p }) => p);
  assert.deepEqual(reply.problems.map(({ severity, ...p }) => p), cli);
  assert.ok(reply.problems.every((p) => p.severity === 'error'));
});

test('fix gives the fixed doc and its fixed rows first, then what is left', async () => {
  const reply = await call({ doc, fix: true });
  assert.deepEqual(Object.keys(reply).slice(0, 2), ['doc', 'fixed']);
  assert.deepEqual(reply.fixed, [{ rule: 'heading-jump', path: '/blocks/1', before: 'h4', after: 'h3' }]);
  assert.equal(reply.doc.blocks[1].level, 3);
  assert.equal(doc.blocks[1].level, 4, 'the doc sent is left as it was');
  assert.deepEqual(reply.problems.map(key), ['links missing /blocks/2', 'links missing /blocks/3']);
});
