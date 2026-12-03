// SPDX-License-Identifier: Apache-2.0
// portable-doc new --set name=value fills any {{name}} a team template holds, as text; a name left
// unfilled is a usage error naming it unless --keep-placeholders; --list shows the names a template
// needs; MCP new's set fills a doc the same way. Synthetic templates in a temporary folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';
import { callTool } from '../mcp/tools.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const text = (value) => [{ type: 'text', value }];
const RUNBOOK = {
  title: '{{title}}',
  meta: { description: 'what to do when a service is down' },
  blocks: [
    { type: 'heading', level: 1, content: text('{{title}}: {{service}}') },
    { type: 'paragraph', content: text('Owner: {{owner}}. Service: {{service}}.') },
    { type: 'heading', level: 2, content: text('Steps') },
    { type: 'paragraph', content: text('Restart {{service}}.') },
  ],
};

/** A folder with portable-doc.json { templates: "templates" } and templates/runbook.json, as the working folder. */
async function team(body) {
  const home = process.cwd();
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pd-new-set-')));
  try {
    fs.mkdirSync(path.join(dir, '.git'));
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ templates: 'templates' }));
    fs.mkdirSync(path.join(dir, 'templates'));
    fs.writeFileSync(path.join(dir, 'templates', 'runbook.json'), JSON.stringify(RUNBOOK));
    process.chdir(dir);
    await body(dir);
  } finally {
    process.chdir(home);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('--set service=billing --set owner=ada fills both names in place, and the doc validates', () => team(async () => {
  const r = await call(['new', '--template', 'runbook', '--title', 'Down', '--set', 'service=billing', '--set=owner=ada']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.title, 'Down');
  assert.deepEqual(doc.blocks[0].content, text('Down: billing'));
  assert.deepEqual(doc.blocks[1].content, text('Owner: ada. Service: billing.'));
  assert.deepEqual(doc.blocks[3].content, text('Restart billing.'));
  assert.deepEqual(validate(doc), { ok: true });
}));

test('a name left unfilled is a usage error naming it and the template, and nothing is written', () => team(async (dir) => {
  const r = await call(['new', 'out.json', '--template', 'runbook', '--set', 'service=billing']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /template runbook needs \{\{owner\}\}: give --set owner=VALUE, or --keep-placeholders/);
  assert.doesNotMatch(r.stderr.split('\n')[0], /service/);
  assert.equal(fs.existsSync(path.join(dir, 'out.json')), false);
  const none = await call(['new', '--template', 'runbook']);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /needs \{\{service\}\}, \{\{owner\}\}/);
}));

test('--keep-placeholders keeps {{owner}} and the doc still validates', () => team(async () => {
  const r = await call(['new', '--template', 'runbook', '--set', 'service=billing', '--keep-placeholders']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(doc.blocks[1].content, text('Owner: {{owner}}. Service: billing.'));
  assert.deepEqual(validate(doc), { ok: true });
}));

test('a value is text: "} {", JSON, Markdown, $& and another {{name}} stay as written', () => team(async () => {
  const odd = '"} { **bold** $& {{owner}}';
  const r = await call(['new', '--template', 'runbook', '--set', `service=${odd}`, '--set', 'owner=a=b']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(doc.blocks[1].content, text(`Owner: a=b. Service: ${odd}.`));
  assert.deepEqual(validate(doc), { ok: true });
}));

test('--set refuses a bad name, a name given twice and use without --template or --like', async () => {
  for (const [args, pattern] of [
    [['new', '--template', 'guide', '--set', 'owner'], /--set needs NAME=VALUE/],
    [['new', '--template', 'guide', '--set', '=ada'], /--set needs NAME=VALUE/],
    [['new', '--template', 'guide', '--set', 'a=1', '--set', 'a=2'], /--set a given twice/],
    [['new', '--set', 'a=1'], /--set and --keep-placeholders are for --template or --like/],
    [['new', '--list', '--set', 'a=1'], /--list takes nothing else/],
  ]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, pattern, args.join(' '));
  }
});

test('new --list shows the names a team template needs from --set, title and date left out', () => team(async () => {
  const r = await call(['new', '--list']);
  assert.equal(r.status, 0, r.stderr);
  const row = r.stdout.split('\n').find((line) => line.startsWith('runbook'));
  assert.deepEqual(row.split(/\s{2,}/), ['runbook', path.join('templates', 'runbook.json'), 'what to do when a service is down', 'set: service, owner']);
  assert.match(r.stdout, /^guide +built-in +a how-to/m);
}));

test('MCP new with set fills a like doc as portable-doc new --like --keep-text --set does, and refuses a name left', () => team(async (dir) => {
  const source = { title: 'Runbook', blocks: [RUNBOOK.blocks[2], RUNBOOK.blocks[3], { type: 'paragraph', content: text('Ask {{owner}}.') }] };
  fs.writeFileSync(path.join(dir, 'source.json'), JSON.stringify(source));
  const set = { service: 'billing', owner: '"} {' };
  const doc = (await callTool({}, 'new', { like: source, keep_text: true, set })).structuredContent.doc;
  const r = await call(['new', '--like', 'source.json', '--keep-text', '--set', 'service=billing', '--set', 'owner="} {']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(doc, JSON.parse(r.stdout));
  assert.ok(doc.blocks.some((b) => b.type === 'paragraph' && b.content[0].value === 'Restart billing.'));
  assert.ok(doc.blocks.some((b) => b.type === 'paragraph' && b.content[0].value === 'Ask "} {.'));
  assert.deepEqual(validate(doc), { ok: true });
  const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
  await assert.rejects(callTool({}, 'new', { like: source, keep_text: true, set: { service: 'billing' } }), invalid(/\{\{owner\}\}/));
  await assert.rejects(callTool({}, 'new', { set: { service: 1 } }), invalid(/set\.service must be a string/));
  await assert.rejects(callTool({}, 'new', { set: ['service'] }), invalid(/set must be an object/));
}));
