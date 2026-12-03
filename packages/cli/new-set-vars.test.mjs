// SPDX-License-Identifier: Apache-2.0
// new --template fills any {{name}} a team template holds from --set name=value, as text; a name
// with no value is a usage error naming it and the template, unless --keep-placeholders; --list
// shows the names; MCP new takes set the same way. Synthetic templates.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';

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
  ],
};

/** A folder with portable-doc.json { templates: "templates" } and templates/runbook.json, as the working folder. */
function team(body) {
  return async () => {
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
  };
}

test('--set service=billing --set owner=ada fills both names in place, and the doc validates', team(async () => {
  const r = await call(['new', '--template', 'runbook', '--title', 'Outage', '--set', 'service=billing', '--set=owner=ada']);
  assert.deepEqual([r.status, r.stderr], [0, '']);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.title, 'Outage');
  assert.deepEqual(doc.blocks[0].content, text('Outage: billing'));
  assert.deepEqual(doc.blocks[1].content, text('Owner: ada. Service: billing.'));
  assert.deepEqual(validate(doc), { ok: true });
}));

test('leaving owner out is a usage error naming owner and the template, and nothing is written', team(async (dir) => {
  const r = await call(['new', 'out.json', '--template', 'runbook', '--set', 'service=billing']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /templates[/\\]runbook\.json: no value for \{\{owner\}\}; give --set owner=<value>, or --keep-placeholders/);
  assert.doesNotMatch(r.stderr.split('\n')[0], /service/);
  assert.equal(fs.existsSync(path.join(dir, 'out.json')), false);
  const none = await call(['new', '--template', 'runbook']);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /no value for \{\{service\}\} and \{\{owner\}\}; give --set service=<value> --set owner=<value>/);
}));

test('--keep-placeholders keeps {{owner}} as written', team(async () => {
  const r = await call(['new', '--template', 'runbook', '--set', 'service=billing', '--keep-placeholders']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(doc.blocks[1].content, text('Owner: {{owner}}. Service: billing.'));
  assert.deepEqual(validate(doc), { ok: true });
}));

test('a value holding "} {", JSON, Markdown, $& or a placeholder stays text, and the doc validates', team(async () => {
  const owner = 'a"} {"type": "x" **b** $& {{service}}';
  const r = await call(['new', '--template', 'runbook', '--set', 'service=} {', '--set', `owner=${owner}`]);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(doc.blocks[1].content, text(`Owner: ${owner}. Service: } {.`));
  assert.equal(doc.blocks.length, 2);
  assert.deepEqual(validate(doc), { ok: true });
}));

test('a bad or repeated --set, and --set with --list, are usage errors', team(async () => {
  for (const [args, why] of [
    [['--set', 'owner'], /--set takes NAME=VALUE/],
    [['--set', '1x=y'], /--set takes NAME=VALUE/],
    [['--set', 'owner=a', '--set', 'owner=b'], /--set owner given twice/],
    [['--set'], /--set needs a value/],
  ]) {
    const r = await call(['new', '--template', 'runbook', ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, why);
  }
  assert.match((await call(['new', '--list', '--set', 'owner=ada'])).stderr, /--list takes nothing else/);
}));

test('new --list shows the names each team template needs beyond title and date', team(async () => {
  const r = await call(['new', '--list']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^runbook +templates[/\\]runbook\.json +what to do when a service is down \(--set service, owner\)$/m);
  assert.match(r.stdout, /^guide +built-in +a how-to/m);
}));

test('MCP new with set fills a like doc as new --like --keep-text --set does, and names a missing one', team(async (dir) => {
  const source = { title: 'Cache', blocks: [{ type: 'heading', level: 1, content: text('Cache') }, { type: 'paragraph', content: text('Ask {{owner}} about {{service}}.') }] };
  const file = path.join(dir, 'cache.json');
  fs.writeFileSync(file, JSON.stringify(source));
  const cli = await call(['new', '--like', file, '--keep-text', '--set', 'service=billing', '--set', 'owner=ada']);
  assert.equal(cli.status, 0, cli.stderr);
  const tool = (await callTool({}, 'new', { like: source, keep_text: true, set: { service: 'billing', owner: 'ada' } })).structuredContent.doc;
  assert.deepEqual(tool, JSON.parse(cli.stdout));
  assert.deepEqual(tool.blocks[1].content, text('Ask ada about billing.'));
  const kept = (await callTool({}, 'new', { like: source, keep_text: true, set: { service: 'billing' }, keep_placeholders: true })).structuredContent.doc;
  assert.deepEqual(kept, JSON.parse((await call(['new', '--like', file, '--keep-text', '--set', 'service=billing', '--keep-placeholders'])).stdout));
  await assert.rejects(callTool({}, 'new', { like: source, keep_text: true, set: { service: 'billing' } }), (e) => e.code === ErrorCode.InvalidParams && /\{\{owner\}\}/.test(e.message));
  await assert.rejects(callTool({}, 'new', { set: { service: 7 } }), (e) => e.code === ErrorCode.InvalidParams && /service/.test(e.message));
}));
