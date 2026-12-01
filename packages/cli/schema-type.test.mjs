import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

// A small check, no dependency: required keys, then each given field against its const,
// enum, type and bounds, where any branch of an anyOf may accept it.
function accepts(node, value) {
  if (Object.hasOwn(node, 'const') && value !== node.const) return false;
  if (node.enum && !node.enum.includes(value)) return false;
  if (node.anyOf && !node.anyOf.some((branch) => accepts(branch, value))) return false;
  if (node.type === 'integer' && !Number.isInteger(value)) return false;
  if (node.type === 'string' && typeof value !== 'string') return false;
  if (node.minimum !== undefined && !(value >= node.minimum)) return false;
  if (node.maximum !== undefined && !(value <= node.maximum)) return false;
  if (node.type !== 'object') return true;
  if (typeof value !== 'object' || value === null) return false;
  for (const key of node.required ?? []) if (!Object.hasOwn(value, key)) return false;
  for (const [key, field] of Object.entries(value)) if (node.properties?.[key] && !accepts(node.properties[key], field)) return false;
  return true;
}

test('schema --type prints a standalone JSON Schema for one block type, aliases resolved', async () => {
  const r = await call(['schema', '--type', 'heading']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const schema = JSON.parse(r.stdout);
  assert.equal(schema.$schema, 'http://json-schema.org/draft-07/schema#');
  assert.ok(schema.properties.level, 'properties hold level');
  assert.ok(schema.required.includes('type'), 'required holds type');
  assert.ok(schema.definitions.block, 'nested blocks resolve inside the file');
  assert.equal(accepts(schema, { type: 'heading', level: 2, text: 'A' }), true);
  assert.equal(accepts(schema, { type: 'heading', level: 9, text: 'A' }), false);
  assert.equal(accepts(schema, { type: 'paragraph', text: 'A' }), false);
  assert.equal(accepts(schema, { level: 2 }), false);

  const alias = await call(['schema', '--type', 'h2']);
  assert.equal(alias.status, 0, alias.stderr);
  assert.deepEqual(JSON.parse(alias.stdout), schema);

  const typo = await call(['schema', '--type', 'hedaing']);
  assert.equal(typo.status, 2);
  assert.equal(typo.stdout, '');
  assert.match(typo.stderr, /unknown block type "hedaing"\nDid you mean heading\?/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'schema-type-'));
  const file = path.join(dir, 'callout.schema.json');
  const written = await call(['schema', '--type', 'callout', '-o', file]);
  assert.equal(written.status, 0, written.stderr);
  const callout = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(callout.properties.type.const, 'callout');
  assert.equal(callout.properties.slots.properties.body.items.$ref, '#/definitions/block');
  fs.rmSync(dir, { recursive: true });

  const whole = await call(['schema']);
  assert.ok(JSON.parse(whole.stdout).anyOf, 'without --type the whole doc schema is unchanged');
});
