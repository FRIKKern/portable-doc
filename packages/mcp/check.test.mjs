// The check tool gives the rows portable-doc check --json prints for the same file, with one ok, and judges the doc's own links.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

async function cliCheck(doc) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-check-'));
  try {
    const file = path.join(dir, 'tides.json');
    fs.writeFileSync(file, JSON.stringify(doc));
    let stdout = '';
    const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: true };
    const status = await main(['check', file, '--json', '--no-config'], io);
    return { status, rows: JSON.parse(stdout).map(({ file: _, ...row }) => row) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const heading = (value, level) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const link = (href, value) => ({ type: 'paragraph', content: [{ type: 'link', href, children: [{ type: 'text', value }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });

// A heading that jumps from h2 to h4, a #missing link and a [[Nowhere]] wikilink.
const broken = { title: 'Tides', blocks: [heading('Tides', 2), heading('Spring tides', 4), link('#missing', 'the tide table'), wiki('Nowhere')] };
const clean = { title: 'Tides', blocks: [heading('Tides', 2), heading('Spring tides', 3), link('#tides', 'the tide table'), wiki('#spring-tides'), wiki('Tides#spring-tides'), wiki('Spring tides')] };

const call = async (args) => (await callTool({}, 'check', args)).structuredContent;
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('check is listed, local, read-only and idempotent, and takes doc', () => {
  const tool = TOOLS.find((t) => t.name === 'check');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.equal(tool.inputSchema.additionalProperties, false);
});

test('a heading jump, a #missing link and a [[Nowhere]] wikilink give ok false and three rows, as check --json lists them', async () => {
  const reply = await call({ doc: broken });
  assert.equal(reply.ok, false);
  assert.equal(reply.links, 'this doc only');
  assert.deepEqual(reply.counts, { validate: 0, lint: 1, links: 2 });
  assert.deepEqual(
    reply.problems.map((p) => [p.check, p.rule, p.path]),
    [
      ['lint', 'heading-jump', '/blocks/1'],
      ['links', 'missing', '/blocks/2'],
      ['links', 'missing', '/blocks/3'],
    ],
  );
  assert.match(reply.problems[2].message, /\[\[Nowhere\]\] is not there/);
  // The CLI judges the #anchor link and the lint row the same, word for word; it leaves [[targets]] to links --check.
  const cli = await cliCheck(broken);
  assert.equal(cli.status, 1);
  assert.deepEqual(reply.problems.slice(0, 2), cli.rows);
});

test('a clean doc gives ok true and no rows; its #anchor and [[targets]] name its own headings', async () => {
  const reply = await call({ doc: clean });
  assert.deepEqual(reply, { ok: true, counts: { validate: 0, lint: 0, links: 0 }, problems: [], links: 'this doc only' });
  assert.deepEqual((await cliCheck(clean)).rows, []);
});

test('skip lint drops the lint row and counts it null', async () => {
  const reply = await call({ doc: broken, skip: ['lint'] });
  assert.equal(reply.ok, false);
  assert.equal(reply.counts.lint, null);
  assert.equal(reply.skipped.lint, 'skip');
  assert.ok(!reply.problems.some((p) => p.check === 'lint'));
  assert.equal(reply.problems.length, 2);
});

test('a doc that does not validate gives only validate rows, and says lint and links were not run', async () => {
  const doc = { blocks: [heading('Tides', 2), heading('Spring tides', 4), { type: 'nope' }, link('#missing', 'the tide table')] };
  const reply = await call({ doc });
  assert.equal(reply.ok, false);
  assert.ok(reply.problems.length > 0);
  assert.ok(reply.problems.every((p) => p.check === 'validate'));
  assert.deepEqual([reply.counts.lint, reply.counts.links], [null, null]);
  assert.match(reply.skipped.lint, /does not validate/);
  assert.equal((await call({ doc, skip: ['validate'] })).ok, false);
});

test('fix gives the fixed doc and its fixed rows first, then checks the fixed doc', async () => {
  const reply = await call({ doc: broken, fix: true });
  assert.deepEqual(Object.keys(reply).slice(0, 2), ['doc', 'fixed']);
  assert.equal(reply.doc.blocks[1].level, 3);
  assert.deepEqual(reply.fixed, [{ rule: 'heading-jump', path: '/blocks/1', before: 'h4', after: 'h3' }]);
  assert.equal(reply.counts.lint, 0);
  assert.equal(broken.blocks[1].level, 4, 'the doc sent is not changed');
});

test('ignore sets lint; an unknown check, or a lint option with skip lint, is InvalidParams', async () => {
  assert.equal((await call({ doc: broken, ignore: ['heading-jump'] })).counts.lint, 0);
  await assert.rejects(callTool({}, 'check', { doc: broken, skip: ['spelling'] }), invalid(/skip must be an array of check names: validate, lint, links/));
  await assert.rejects(callTool({}, 'check', { doc: broken, skip: ['lint'], ignore: ['heading-jump'] }), invalid(/ignore sets lint/));
  await assert.rejects(callTool({}, 'check', { doc: 'nope' }), invalid(/doc must be an object with a blocks array/));
});
