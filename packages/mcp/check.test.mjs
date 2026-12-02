// SPDX-License-Identifier: Apache-2.0
// The check tool: validate, lint and the doc's own links in one call, the rows portable-doc check --json prints.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-check-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const text = (value) => ({ type: 'text', value });
const heading = (level, value, id) => ({ type: 'heading', level, ...(id ? { id } : {}), content: [text(value)] });
const para = (...content) => ({ type: 'paragraph', content });
const link = (href, words) => ({ type: 'link', href, children: [text(words)] });
const wiki = (target) => ({ type: 'wikilink', target, children: [text(target)] });

// A heading jump at /blocks/1, a #missing link at /blocks/2 and a [[Nowhere]] wikilink at /blocks/3.
const doc = { blocks: [heading(2, 'Tides'), heading(4, 'Spring tides'), para(text('See '), link('#missing', 'the setup')), para(text('And '), wiki('Nowhere'))] };
const clean = {
  title: 'Harbour',
  blocks: [
    heading(2, 'Tides'),
    heading(3, 'Moorings', 'berth'),
    para(text('Back to '), link('#tides', 'the tides'), text(' or '), link('#berth', 'the moorings'), text(', or read '), link('./guide.json#nope', 'the guide')),
    para(wiki('Tides'), text(' '), wiki('#berth'), text(' '), wiki('Harbour'), text(' '), wiki('Other page#nowhere')),
  ],
};

const call = async (args) => (await callTool({}, 'check', args)).structuredContent;
const key = ({ check, rule, path }) => ({ check, rule, path });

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

test('check is listed, local, read-only and idempotent, and takes doc', () => {
  const tool = TOOLS.find((t) => t.name === 'check');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
});

test('a heading jump, a #missing link and a [[Nowhere]] wikilink give ok false and the rows portable-doc check --json and links --check give', async () => {
  const reply = await call({ doc });
  assert.equal(reply.ok, false);
  assert.deepEqual(reply.counts, { validate: 0, lint: 1, links: 2 });
  assert.equal(reply.links, 'this doc only');
  assert.deepEqual(reply.problems.map(key), [
    { check: 'lint', rule: 'heading-jump', path: '/blocks/1' },
    { check: 'links', rule: 'missing', path: '/blocks/2' },
    { check: 'links', rule: 'missing', path: '/blocks/3' },
  ]);
  assert.deepEqual(reply.problems.slice(1).map((p) => p.message), ['#missing is not there', '[[Nowhere]] is not there']);

  const file = path.join(tmp, 'tides.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  const checked = await cli(['check', '--json', '--no-config', file]);
  assert.equal(checked.status, 1, checked.stdout + checked.stderr);
  const rows = JSON.parse(checked.stdout);
  // check --json judges #anchors; the wikilink row is the one links --check gives for this file.
  assert.deepEqual(reply.problems.slice(0, 2), rows.map(({ file: _, ...rest }) => rest));
  const linked = await cli(['links', '--check', '--json', file]);
  const wikiRow = JSON.parse(linked.stdout).missing.find((m) => m.href === '[[Nowhere]]');
  assert.equal(wikiRow?.path, reply.problems[2].path, linked.stdout);
});

test('a clean doc gives ok true; anchors, block ids and the title count, other files are not judged', async () => {
  const reply = await call({ doc: clean });
  assert.deepEqual(reply, { ok: true, counts: { validate: 0, lint: 0, links: 0 }, problems: [], links: 'this doc only' });
});

test('skip lint drops the lint row and its count', async () => {
  const reply = await call({ doc, skip: ['lint'] });
  assert.deepEqual(reply.counts, { validate: 0, links: 2 });
  assert.deepEqual(reply.problems.map((p) => p.check), ['links', 'links']);
});

test('a broken doc gives only validate rows and says lint and links were skipped', async () => {
  const broken = { blocks: [{ type: 'nope' }, ...doc.blocks] };
  const reply = await call({ doc: broken });
  assert.equal(reply.ok, false);
  assert.ok(reply.problems.length > 0);
  assert.ok(reply.problems.every((p) => p.check === 'validate'), JSON.stringify(reply.problems));
  assert.deepEqual(Object.keys(reply.counts), ['validate']);
  assert.deepEqual(reply.skipped, ['lint', 'links']);
  assert.match(reply.why, /does not validate/);
  assert.equal(reply.links, undefined);
});

test('fix: true gives the fixed doc and its fix rows first, then checks the fixed doc', async () => {
  const reply = await call({ doc, fix: true });
  assert.deepEqual(Object.keys(reply).slice(0, 2), ['doc', 'fixed']);
  assert.deepEqual(reply.fixed, [{ rule: 'heading-jump', path: '/blocks/1', before: 'h4', after: 'h3' }]);
  assert.equal(reply.doc.blocks[1].level, 3);
  assert.equal(doc.blocks[1].level, 4, 'the doc sent is not changed');
  assert.deepEqual(reply.counts, { validate: 0, lint: 0, links: 2 });
});

test('lint options pass through as the lint tool takes them', async () => {
  const reply = await call({ doc, ignore: ['heading-jump'] });
  assert.deepEqual(reply.counts, { validate: 0, lint: 0, links: 2 });
});

test('an unknown check, skipping all three, a lint option with skip lint and a wrong lint option are InvalidParams', async () => {
  await assert.rejects(callTool({}, 'check', { doc, skip: ['lnks'] }), invalid(/unknown check "lnks" in skip; the checks: validate, lint, links\. Did you mean links\?/));
  await assert.rejects(callTool({}, 'check', { doc, skip: ['validate', 'lint', 'links'] }), invalid(/no check to run/));
  await assert.rejects(callTool({}, 'check', { doc, skip: ['lint'], ignore: ['bare-url'] }), invalid(/ignore sets lint, so it cannot go with skip lint/));
  await assert.rejects(callTool({}, 'check', { doc, ignore: ['nope'] }), invalid(/unknown rule "nope" in ignore/));
  await assert.rejects(callTool({}, 'check', { doc: 'x' }), invalid(/doc must be an object with a blocks array/));
});
