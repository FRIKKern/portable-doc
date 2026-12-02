// The check tool gives the validate, lint and own-link rows portable-doc check --json prints for the same file.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-mcp-check-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// portable-doc check --json on `doc` written to a file: its rows without their file.
async function cli(doc, ...flags) {
  const file = path.join(tmp, `doc-${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(file, JSON.stringify(doc));
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: true };
  await main(['check', file, '--json', '--no-config', ...flags], io);
  return JSON.parse(stdout).map(({ file: _, ...row }) => row);
}

const check = async (args) => (await callTool({}, 'check', args)).structuredContent;
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const heading = (id, level, text) => ({ id, type: 'heading', level, text });
const linked = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });

// A heading jump, a #missing link and a [[Nowhere]] wikilink.
const jumpy = { blocks: [heading('guide', 1, 'Guide'), heading('deep', 3, 'Deep'), linked('the setup notes', '#missing'), wiki('Nowhere')] };

test('check comes after split, local, read-only and idempotent', () => {
  const at = TOOLS.findIndex((t) => t.name === 'split');
  assert.equal(TOOLS[at + 1].name, 'check');
  assert.deepEqual(TOOLS[at + 1].annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.equal(TOOLS[at + 1].inputSchema.additionalProperties, false);
});

test('a heading jump, a #missing link and a [[Nowhere]] wikilink give ok false and three rows; the first two are check --json rows', async () => {
  const reply = await check({ doc: jumpy });
  assert.equal(reply.ok, false);
  assert.deepEqual(reply.counts, { validate: 0, lint: 1, links: 2 });
  assert.equal(reply.links, 'this doc only');
  assert.deepEqual(reply.problems.map((p) => [p.check, p.rule, p.path]), [['lint', 'heading-jump', '/blocks/1'], ['links', 'missing', '/blocks/2'], ['links', 'missing', '/blocks/3']]);
  assert.equal(reply.problems[2].message, '[[Nowhere]] is not there');
  // The CLI's check does not judge wikilinks; every other row is the same, message and all.
  assert.deepEqual(await cli(jumpy), reply.problems.slice(0, 2));
});

test('a clean doc gives ok true: own #links and wikilinks reach a heading or id; other files and the web are not judged', async () => {
  const doc = {
    title: 'Guide',
    blocks: [
      heading('guide', 1, 'Guide'),
      heading('install', 2, 'Install'),
      { id: 'note', type: 'paragraph', text: 'A note.' },
      linked('the install steps', '#install'),
      linked('the note', '#note'),
      wiki('#install'),
      wiki('Install'),
      wiki('Guide#note'),
      linked('the other guide', './other.json#part'),
      linked('the example site', 'https://example.com/'),
    ],
  };
  assert.deepEqual(await check({ doc }), { ok: true, counts: { validate: 0, lint: 0, links: 0 }, problems: [], links: 'this doc only' });
});

test('skip lint drops the lint row and its count; lint options with it are InvalidParams', async () => {
  const reply = await check({ doc: jumpy, skip: ['lint'] });
  assert.deepEqual(reply.counts, { validate: 0, lint: null, links: 2 });
  assert.deepEqual(reply.problems.map((p) => p.check), ['links', 'links']);
  assert.deepEqual(reply.not_run, [{ check: 'lint', why: 'skip' }]);
  assert.deepEqual(await cli(jumpy, '--skip', 'lint'), reply.problems.slice(0, 1));
  await assert.rejects(callTool({}, 'check', { doc: jumpy, skip: ['lint'], ignore: ['bare-url'] }), invalid(/ignore set lint, so they cannot go with skip lint/));
  await assert.rejects(callTool({}, 'check', { doc: jumpy, skip: ['spelling'] }), invalid(/unknown check "spelling" in skip; the checks: validate, lint, links/));
  await assert.rejects(callTool({}, 'check', { doc: jumpy, ignore: ['nope'] }), invalid(/unknown rule "nope" in ignore/));
});

test('ignore leaves a lint rule out, as check --ignore does', async () => {
  const reply = await check({ doc: jumpy, ignore: ['heading-jump'] });
  assert.equal(reply.counts.lint, 0);
  assert.deepEqual(await cli(jumpy, '--ignore', 'heading-jump'), reply.problems.slice(0, 1));
});

test('a broken doc gives only validate rows, the rows check --json prints, and says lint and links did not run', async () => {
  const broken = { blocks: [heading('a', 1, 'A'), { type: 'nope' }, heading('b', 3, 'B'), linked('gone', '#gone')] };
  const reply = await check({ doc: broken });
  assert.equal(reply.ok, false);
  assert.deepEqual(reply.counts, { validate: reply.problems.length, lint: null, links: null });
  assert.ok(reply.problems.length > 0 && reply.problems.every((p) => p.check === 'validate'));
  assert.equal(reply.problems[0].rule, 'unknown_block_type');
  assert.match(reply.problems[0].path, /^\/blocks\/1/);
  assert.deepEqual(reply.not_run.map((n) => n.check), ['lint', 'links']);
  assert.match(reply.not_run[0].why, /does not validate/);
  assert.equal(Object.hasOwn(reply, 'links'), false);
  assert.deepEqual((await cli(broken)).filter((p) => p.check === 'validate'), reply.problems);
  const notDoc = await check({ doc: 'text' });
  assert.equal(notDoc.problems[0].rule, 'not_a_doc');
});

test('fix: true gives the fixed doc and its fixed rows first, then the checks on the fixed doc', async () => {
  const reply = await check({ doc: jumpy, fix: true });
  assert.deepEqual(Object.keys(reply).slice(0, 2), ['doc', 'fixed']);
  assert.deepEqual(reply.fixed, [{ rule: 'heading-jump', path: '/blocks/1', before: 'h3', after: 'h2' }]);
  assert.equal(reply.doc.blocks[1].level, 2);
  assert.equal(jumpy.blocks[1].level, 3, 'the doc sent is not changed');
  assert.deepEqual(reply.counts, { validate: 0, lint: 0, links: 2 });
  const broken = { blocks: [{ type: 'nope' }] };
  const kept = await check({ doc: broken, fix: true });
  assert.deepEqual([kept.doc, kept.fixed], [broken, []]);
  assert.match(kept.reason, /does not validate/);
  await assert.rejects(callTool({}, 'check', { doc: jumpy, fix: 'yes' }), invalid(/fix must be true or false/));
});
