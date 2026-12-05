// SPDX-License-Identifier: Apache-2.0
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
const put = (name, doc) => {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(doc));
  return file;
};
const table = (more = {}) => ({ type: 'table', columns: [{ key: 'a', label: 'A' }], rows: [{ a: '1' }], ...more });
const a = put('a.json', { blocks: [table({ spans: [{ row: 0, col: 'a', rowSpan: 1 }] }), { type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Hi', marks: [{ type: 'strong' }] }] }] });
const b = put('b.json', { blocks: [{ type: 'callout', slots: { body: [table()] } }] });
put('sub/c.json', { blocks: [{ type: 'h2', text: 'Tide' }, table(), { type: 'paragraph', content: [{ type: 'text', value: 'x', marks: ['em', { type: 'strong' }] }] }] });

test('types --usage counts block types, nested ones too, marks and fields, with the docs using each', async () => {
  const r = await call(['types', '--usage', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Block types in 3 docs:\n {2}table +3 +3 docs$/m);
  assert.match(r.stdout, /^ {2}callout +2 +2 docs$/m);
  assert.match(r.stdout, /^ {2}table\.spans +1 +1 doc$/m);
  assert.match(r.stdout, /^Marks:\n {2}strong +2 +2 docs\n {2}em +1 +1 doc$/m);
});

test('types --usage counts an aliased type under its current name, with a note', async () => {
  const r = await call(['types', '--usage', dir]);
  assert.match(r.stdout, /^ {2}heading +1 +1 doc +\(1 as h2\)$/m);
  assert.doesNotMatch(r.stdout, /^ {2}h2 /m);
  const where = await call(['types', '--usage', dir, '--where', 'h2']);
  assert.equal(where.status, 0, where.stderr);
  assert.match(where.stdout, /c\.json {2}\/blocks\/0\n$/);
});

test('types --usage --where table.spans lists the doc and path; --where table finds the nested one', async () => {
  const r = await call(['types', '--usage', dir, '--where', 'table.spans']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${a}  /blocks/0/spans\n`);
  const all = await call(['types', '--usage', dir, '--where', 'table', '--json']);
  assert.ok(JSON.parse(all.stdout).some((p) => p.file === b && p.path === '/blocks/0/slots/body/0'), all.stdout);
  const none = await call(['types', '--usage', dir, '--where', 'image.darkSrc']);
  assert.equal(none.status, 1);
  assert.match(none.stderr, /no doc uses image\.darkSrc/);
});

test('types --usage --unused lists the spec types no doc uses', async () => {
  const r = await call(['types', '--usage', dir, '--unused', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const types = JSON.parse(r.stdout);
  assert.ok(types.includes('image'));
  for (const used of ['table', 'callout', 'heading', 'paragraph']) assert.ok(!types.includes(used), used);
  assert.match((await call(['types', '--usage', dir, '--unused'])).stdout, /^Block types no doc uses:\n {2}\S/);
});

test('types --usage --json gives { blocks, marks, fields }', async () => {
  const r = await call(['types', '--usage', dir, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const u = JSON.parse(r.stdout);
  assert.deepEqual(Object.keys(u), ['blocks', 'marks', 'fields']);
  assert.deepEqual(u.blocks[0], { type: 'table', count: 3, docs: 3 });
  assert.deepEqual(u.blocks.find((x) => x.type === 'heading'), { type: 'heading', count: 1, docs: 1, aliases: { h2: 1 } });
  assert.deepEqual(u.marks, [{ type: 'strong', count: 2, docs: 2 }, { type: 'em', count: 1, docs: 1 }]);
  assert.deepEqual(u.fields.find((x) => x.field === 'table.spans'), { field: 'table.spans', count: 1, docs: 1 });
});

test('types --where or --unused without --usage, or --usage with --field, is a usage error', async () => {
  assert.equal((await call(['types', '--where', 'table'])).status, 2);
  assert.equal((await call(['types', '--unused'])).status, 2);
  assert.equal((await call(['types', '--usage', dir, '--field', 'alt'])).status, 2);
  assert.equal((await call(['types', '--usage', dir, '--where', 'table', '--unused'])).status, 2);
});
