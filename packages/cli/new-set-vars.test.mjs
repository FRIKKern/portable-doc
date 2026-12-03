import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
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
  meta: { description: 'what to do when {{service}} is down' },
  blocks: [
    { type: 'heading', level: 1, content: text('{{title}}') },
    { type: 'paragraph', content: text('Service: {{service}}. Owner: {{owner}}.') },
  ],
};

/** A folder with portable-doc.json { templates: "templates" } and runbook.json under templates/, as the working folder. */
function team(body) {
  return async () => {
    const home = process.cwd();
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pd-new-set-vars-')));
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

test('--set service=billing --set owner=ada fills both, and the doc validates', team(async () => {
  const r = await call(['new', '--template', 'runbook', '--title', 'DB failover', '--set', 'service=billing', '--set=owner=ada']);
  assert.deepEqual([r.status, r.stderr], [0, '']);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(validate(doc), { ok: true });
  assert.equal(doc.title, 'DB failover');
  assert.equal(doc.meta.description, 'what to do when billing is down');
  assert.equal(doc.blocks[1].content[0].value, 'Service: billing. Owner: ada.');
}));

test('leaving owner out is a usage error naming owner and the template, and nothing is written', team(async (dir) => {
  const r = await call(['new', 'out.json', '--template', 'runbook', '--set', 'service=billing']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /template runbook needs \{\{owner\}\}; give --set owner=VALUE, or --keep-placeholders/);
  assert.doesNotMatch(r.stderr, /service/);
  assert.equal(fs.existsSync(path.join(dir, 'out.json')), false);
  const none = await call(['new', '--template', 'runbook']);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /needs \{\{service\}\}, \{\{owner\}\}/);
}));

test('--keep-placeholders keeps {{owner}} as written', team(async () => {
  const r = await call(['new', '--template', 'runbook', '--set', 'service=billing', '--keep-placeholders']);
  assert.deepEqual([r.status, r.stderr], [0, '']);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.blocks[1].content[0].value, 'Service: billing. Owner: {{owner}}.');
  assert.deepEqual(validate(doc), { ok: true });
}));

test('a value holding "} {", quotes, $& or {{owner}} stays text, and the doc validates', team(async () => {
  const value = '"} {"x": 1, $& **bold** {{owner}}';
  const r = await call(['new', '--template', 'runbook', '--set', `service=${value}`, '--set', 'owner=ada']);
  assert.deepEqual([r.status, r.stderr], [0, '']);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(validate(doc), { ok: true });
  assert.equal(doc.blocks[1].content[0].value, `Service: ${value}. Owner: ada.`);
  assert.equal(doc.blocks[1].content.length, 1);
}));

test('a bad --set is a usage error', team(async () => {
  for (const [args, pattern] of [
    [['--set', 'owner'], /--set needs name=value/],
    [['--set', '=ada'], /--set needs name=value/],
    [['--set', 'owner=ada', '--set', 'owner=bo'], /--set owner given twice/],
    [['--set', 'title=X'], /give the title with --title/],
  ]) {
    const r = await call(['new', '--template', 'runbook', ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, pattern, args.join(' '));
  }
  const bare = await call(['new', '--set', 'owner=ada']);
  assert.equal(bare.status, 2);
  assert.match(bare.stderr, /--set and --keep-placeholders are for --template/);
}));

test('new --list shows the names a team template needs from --set', team(async () => {
  const r = await call(['new', '--list']);
  assert.equal(r.status, 0, r.stderr);
  const row = r.stdout.split('\n').find((line) => line.startsWith('runbook '));
  assert.match(row, /what to do when \{\{service\}\} is down \(--set service, owner\)$/);
}));

test('MCP new with set matches portable-doc new --set, and refuses a bad set', async () => {
  const reply = await callTool({}, 'new', { template: 'meeting', title: 'Weekly', set: { service: 'billing' } });
  assert.equal(reply.isError, undefined);
  const cli = await call(['new', '--template', 'meeting', '--title', 'Weekly', '--set', 'service=billing']);
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(reply.structuredContent.doc, JSON.parse(cli.stdout));
  for (const [set, pattern] of [[['x'], /set must be an object/], [{ 'a b': 'x' }, /set names letters/], [{ owner: 1 }, /set.owner must be a string/], [{ title: 'x' }, /give the title as title/]]) {
    await assert.rejects(callTool({}, 'new', { set }), (e) => pattern.test(e.message), JSON.stringify(set));
  }
  await assert.rejects(callTool({}, 'new', { like: { title: 'x', blocks: [] }, set: {} }), /not with like/);
});
