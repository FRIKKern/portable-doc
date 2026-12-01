import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { compile } from '@portable-doc/validate';
import { main } from './index.js';

const FIXTURES = new URL('../../fixtures/', import.meta.url);
const fixture = (dir, file) => JSON.parse(fs.readFileSync(new URL(`${dir}/${file}`, FIXTURES), 'utf8'));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

// compile() takes its root as one block and checks each block of a doc against it, so the
// printed doc schema goes in as the shape of one field, `doc`, its definitions at the root.
function docChecker(schema) {
  const { $schema, title, description, definitions, ...shape } = schema;
  const check = compile({ definitions, type: 'object', properties: { doc: shape } });
  return (doc) => check([{ doc }]);
}

test('schema prints a draft-07 JSON Schema that accepts every valid fixture and refuses an unknown block type', async () => {
  const r = await call(['schema']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const schema = JSON.parse(r.stdout);
  assert.equal(schema.$schema, 'http://json-schema.org/draft-07/schema#');
  assert.ok(!r.stdout.includes('"$ref": "#"'), 'every ref points inside the file');
  const check = docChecker(schema);
  const valid = fs.readdirSync(new URL('valid/', FIXTURES)).filter((f) => f.endsWith('.json'));
  assert.ok(valid.length > 0, 'fixtures/valid has docs to check');
  for (const file of valid) {
    const result = check(fixture('valid', file));
    assert.ok(result.ok, `${file}: ${JSON.stringify(result.errors)}`);
  }
  assert.equal(check(fixture('broken', 'unknown_block_type-top.json')).ok, false);
  assert.equal(check({ title: 'No blocks' }).ok, false);
});

test('schema -o writes the same bytes it prints', async () => {
  const printed = (await call(['schema'])).stdout;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-schema-'));
  try {
    const file = path.join(dir, 'doc.schema.json');
    const r = await call(['schema', '-o', file]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '');
    assert.equal(fs.readFileSync(file, 'utf8'), printed);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('schema takes no file', async () => {
  const r = await call(['schema', 'notes.json']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /schema takes no file/);
});
