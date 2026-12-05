import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-types-usage-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const cell = (value) => [{ type: 'text', value }];
const table = (extra = {}) => ({ type: 'table', head: [cell('Item')], rows: [[cell('Rope')]], ...extra });
const put = (name, doc) => fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
put('a.json', { title: 'A', blocks: [table({ spans: [{ row: 0, col: 0, rowspan: 1, colspan: 1 }] }), { type: 'h2', text: 'Berths' }] });
put('b.json', {
  title: 'B',
  blocks: [table(), { type: 'callout', tone: 'info', slots: { body: [table()] } }, { type: 'paragraph', content: [{ type: 'text', value: 'See', marks: [{ type: 'link', href: './a.json' }] }] }],
});
put('c.json', { title: 'C', blocks: [{ type: 'callout', content: [{ type: 'strong', children: [{ type: 'text', value: 'Mind the tide.' }] }] }] });

test('types --usage counts block types, nested ones too, marks and fields, with the docs using each', async () => {
  const r = await call(['types', '--usage', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Block types:\n {2}table +3 +2 docs$/m);
  assert.match(r.stdout, /^ {2}callout +2 +2 docs$/m);
  assert.match(r.stdout, /^ {2}table\.spans +1 +1 doc$/m);
  assert.match(r.stdout, /^ {2}link +1 +1 doc$/m);
  assert.match(r.stdout, /^ {2}strong +1 +1 doc$/m);
});

test('an alias is counted under its current name, with a note', async () => {
  const r = await call(['types', '--usage', dir]);
  assert.match(r.stdout, /^ {2}heading +1 +1 doc +\(1 as h2\)$/m);
  assert.doesNotMatch(r.stdout, /^ {2}h2 /m);
});

test('types --usage --where table.spans lists the doc and block path; nothing using it exits 1', async () => {
  const r = await call(['types', '--usage', dir, '--where', 'table.spans']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${path.join(dir, 'a.json')}  /blocks/0  table\n`);
  const nested = await call(['types', '--usage', dir, '--where', 'table']);
  assert.match(nested.stdout, /b\.json {2}\/blocks\/1\/slots\/body\/0 {2}table$/m);
  const strong = await call(['types', '--usage', dir, '--where', 'strong']);
  assert.equal(strong.stdout, `${path.join(dir, 'c.json')}  /blocks/0  callout\n`);
  const none = await call(['types', '--usage', dir, '--where', 'image.darkSrc']);
  assert.equal(none.status, 1);
  assert.equal(none.stdout, '');
});

test('types --usage --unused lists the spec types no doc uses', async () => {
  const r = await call(['types', '--usage', dir, '--unused']);
  assert.equal(r.status, 0, r.stderr);
  const unused = r.stdout.trim().split('\n');
  assert.ok(unused.includes('image') && unused.includes('code'));
  for (const used of ['table', 'callout', 'heading', 'paragraph']) assert.ok(!unused.includes(used), used);
});

test('types --usage --json gives { blocks, marks, fields }', async () => {
  const json = JSON.parse((await call(['types', '--usage', dir, '--json'])).stdout);
  assert.deepEqual(Object.keys(json), ['blocks', 'marks', 'fields']);
  assert.deepEqual(json.blocks.find((b) => b.type === 'table'), { type: 'table', tier: json.blocks.find((b) => b.type === 'table').tier, count: 3, docs: 2 });
  assert.deepEqual(json.blocks.find((b) => b.type === 'heading').aliases, { h2: 1 });
  assert.deepEqual(json.fields.find((f) => f.field === 'table.spans'), { field: 'table.spans', count: 1, docs: 1 });
  assert.deepEqual(json.marks.find((m) => m.type === 'link'), { type: 'link', count: 1, docs: 1 });
});

test('--where and --unused need --usage, and --usage takes no --field', async () => {
  assert.equal((await call(['types', '--where', 'table'])).status, 2);
  assert.equal((await call(['types', '--usage', dir, '--field', 'caption'])).status, 2);
  assert.equal((await call(['types', '--usage', dir, '--where', 'table', '--unused'])).status, 2);
});
