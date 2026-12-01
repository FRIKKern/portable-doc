import assert from 'node:assert/strict';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

test('types --field alt lists image with the field\'s JSON type and exits 0', async () => {
  const r = await call(['types', '--field', 'alt']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Block types with alt:\n/);
  assert.match(r.stdout, /^ {2}image +string +(required|optional)$/m);
});

test('types --field level lists heading as required or optional as the schema says; the h2 alias comes under heading', async () => {
  const r = await call(['types', '--field', 'level']);
  assert.equal(r.status, 0, r.stderr);
  const level = JSON.parse((await call(['types', 'heading', '--json'])).stdout).fields.find((f) => f.name === 'level');
  assert.match(r.stdout, new RegExp(`^ {2}heading +integer \\| string +${level.required ? 'required' : 'optional'} +1 to 6`, 'm'));
  assert.doesNotMatch(r.stdout, /^ {2}h2 /m);
});

test('types --field captoin exits 1 and names caption', async () => {
  const r = await call(['types', '--field', 'captoin']);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, 'portable-doc types: no block type has captoin; did you mean caption?\n');
});

test('types --field --json gives rows of { type, field }; --markdown a table', async () => {
  const rows = JSON.parse((await call(['types', '--field', 'caption', '--json'])).stdout);
  assert.ok(rows.length > 1);
  for (const row of rows) assert.deepEqual(Object.keys(row), ['type', 'field']);
  const figure = rows.find((row) => row.type === 'figure');
  assert.equal(figure.field.name, 'caption');
  assert.equal(typeof figure.field.required, 'boolean');
  const md = (await call(['types', '--field', 'caption', '--markdown'])).stdout;
  assert.match(md, /^\| Type \| Field type \| Required \| Allowed values and notes \|$/m);
  assert.match(md, /^\| figure \| [^|]+ \| (yes|no) \|/m);
});

test('types --field with a type or --example is a usage error; --tier narrows the list', async () => {
  assert.equal((await call(['types', '--field', 'alt', 'image'])).status, 2);
  assert.equal((await call(['types', '--field', 'alt', '--example'])).status, 2);
  assert.equal((await call(['types', '--field', 'alt', '--tier', 'element'])).status, 0);
  const widget = await call(['types', '--field', 'alt', '--tier', 'widget']);
  assert.equal(widget.status, 1);
  assert.match(widget.stderr, /^portable-doc types: no widget type has alt/);
});
