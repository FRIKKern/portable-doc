// The sync workflow's merge job runs no node, so it folds Barkpark's split spec (core and its packs) into the
// example schema it expects in jq. This runs that part of sync-from-barkpark.yml, as written, in a real shell
// and holds it equal to what the sync job's script writes: makeDocSchema of packages/validate/spec-merge.js's
// readBlockSchema. Key order counts, as the job compares JSON streams. A pack the JS fold refuses, jq refuses too.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { makeDocSchema } from '../packages/cli/doc-schema.js';
import { mergeBlockSchema, readBlockSchema } from '../packages/validate/spec-merge.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const text = fs.readFileSync(new URL('../.github/workflows/sync-from-barkpark.yml', import.meta.url), 'utf8');
const lines = text.split('\n');
const from = lines.findIndex((l) => l.trim() === '# block schema: from');
const to = lines.findIndex((l, i) => i > from && l.trimEnd().endsWith('> "$RUNNER_TEMP/schema-expected.json"'));
const indent = lines[from]?.match(/^ */)[0] ?? '';
const block = lines.slice(from, to + 1).map((l) => l.slice(indent.length)).join('\n');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-schema-jq-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let n = 0;

/** The workflow's block run in `cwd`: its exit code, stderr, and the schema it expects (or undefined). */
function jqExpected(cwd) {
  const temp = fs.mkdtempSync(path.join(tmp, 'runner-'));
  fs.writeFileSync(path.join(temp, 'schema-base.json'), JSON.stringify({ ...makeDocSchema({}), definitions: { stale: true } }));
  const r = spawnSync('bash', ['-c', `set -euo pipefail\n${block}`], { cwd, encoding: 'utf8', env: { ...process.env, RUNNER_TEMP: temp } });
  const out = path.join(temp, 'schema-expected.json');
  return { code: r.status, err: r.stderr, schema: r.status === 0 ? JSON.parse(fs.readFileSync(out, 'utf8')) : undefined };
}

/** Equal values with keys in the same order, as jq --stream sees them. */
const same = (a, b, message) => assert.equal(JSON.stringify(a), JSON.stringify(b), message);

function spec(files) {
  const dir = path.join(tmp, `spec-${n++}`);
  for (const [file, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, 'spec', file)), { recursive: true });
    fs.writeFileSync(path.join(dir, 'spec', file), typeof value === 'string' ? value : JSON.stringify(value));
  }
  return dir;
}

const row = (group, type) => ({ if: { properties: { type: { const: type } }, required: ['type'] }, then: { $ref: `#/definitions/${group}/${type}` } });
const core = () => ({
  $comment: 'core',
  $schema: 'http://json-schema.org/draft-07/schema#',
  allOf: [row('blocks', 'para'), row('aliases', 'p'), { if: { required: ['children'] }, then: { properties: { children: { items: { $ref: '#' } } } } }, row('blocks', 'heading')],
  definitions: { aliases: { p: { $ref: '#/definitions/blocks/para' } }, blocks: { para: { type: 'object' }, heading: { type: 'object' } }, inline: { type: 'string' } },
  properties: { type: { enum: ['para', 'heading', 'p'] } },
  required: ['type'],
  type: 'object',
});
const pack = (types, extra = {}) => ({
  allOf: types.map((t) => row('blocks', t)),
  definitions: { blocks: Object.fromEntries(types.map((t) => [t, { type: 'object' }])), ...extra },
  properties: { type: { enum: types } },
});

test('the block is in the workflow, ending where the expected schema is written', () => {
  assert.ok(from > 0 && to > from, 'sync-from-barkpark.yml has "# block schema: from" and the jq writing schema-expected.json after it');
  assert.match(block, /spec\/core\.schema\.json/);
  assert.match(block, /spec\/packs/);
});

test("the repo's own spec gives the schema the sync script writes", () => {
  const r = jqExpected(root);
  assert.equal(r.code, 0, r.err);
  same(r.schema, makeDocSchema(readBlockSchema(path.join(root, 'spec'))));
  const types = readBlockSchema(path.join(root, 'spec')).properties.type.enum;
  assert.ok(types.length > 0, 'the spec names block types');
  assert.deepEqual(Object.keys(r.schema.definitions.blocks ?? {}).filter((t) => !types.includes(t)), [], 'every block definition is a type the schema names');
});

test('core with packs: every pack type is in, rows and definitions in the order the JS fold gives', () => {
  const dir = spec({
    'blocks.schema.json': core(),
    'core.schema.json': core(),
    'packs/b-viz.schema.json': pack(['zeta', 'chart'], { aliases: { graph: { $ref: '#/definitions/blocks/chart' } }, marks: { glow: { type: 'string' } } }),
    'packs/a-dev.schema.json': pack(['terminal']),
    'packs/notes.txt': 'not a pack',
  });
  const js = makeDocSchema(readBlockSchema(path.join(dir, 'spec')));
  for (const t of ['zeta', 'chart', 'terminal', 'para']) assert.ok(js.definitions.blocks[t], `${t} is in the JS schema`);
  assert.ok(js.definitions.marks.glow, 'a group only a pack has joins');
  const r = jqExpected(dir);
  assert.equal(r.code, 0, r.err);
  same(r.schema, js);
});

test('core without packs, and a spec from before the split, give the same as the JS', () => {
  for (const files of [{ 'blocks.schema.json': core(), 'core.schema.json': core() }, { 'blocks.schema.json': core() }]) {
    const dir = spec(files);
    const r = jqExpected(dir);
    assert.equal(r.code, 0, r.err);
    same(r.schema, makeDocSchema(readBlockSchema(path.join(dir, 'spec'))));
  }
});

const refused = {
  'a pack with no definitions.blocks': [{ definitions: { aliases: {} } }, /no definitions\.blocks/],
  'a definition core has': [pack(['para']), /definitions\.blocks\.para is already defined/],
  'a type core has': [{ ...pack(['fresh']), properties: { type: { enum: ['heading'] } } }, /type "heading" is already a block type/],
  'a group named __proto__': ['{"definitions":{"blocks":{},"__proto__":{"polluted":{"type":"object"}}}}', /definitions\.__proto__ is a name no group may have/],
  'a group named constructor': [pack(['x'], { constructor: { y: {} } }), /definitions\.constructor is a name no group may have/],
  'a definition named __proto__': ['{"definitions":{"blocks":{"__proto__":{"type":"object"}}}}', /definitions\.blocks\.__proto__ is a name no definition may have/],
  'a definition named prototype': [pack(['prototype']), /definitions\.blocks\.prototype is a name no definition may have/],
};

for (const [name, [value, message]] of Object.entries(refused)) {
  test(`both refuse ${name}, naming the pack`, () => {
    const dir = spec({ 'blocks.schema.json': core(), 'core.schema.json': core(), 'packs/bad.schema.json': value });
    assert.throws(() => readBlockSchema(path.join(dir, 'spec')), (e) => message.test(e.message) && e.message.startsWith('spec/packs/bad.schema.json: '));
    const r = jqExpected(dir);
    assert.notEqual(r.code, 0, 'jq refused it too');
    assert.match(r.err, message);
    assert.match(r.err, /spec\/packs\/bad\.schema\.json/);
  });
}

test('both refuse a pack group that core holds as something other than an object, false and null included', () => {
  for (const value of [false, null, 0, 'x', []]) {
    const base = { ...core(), definitions: { ...core().definitions, extra: value } };
    const dir = spec({ 'blocks.schema.json': base, 'core.schema.json': base, 'packs/bad.schema.json': { definitions: { blocks: {}, extra: { x: {} } } } });
    const message = /spec\/packs\/bad\.schema\.json: definitions\.extra is not an object in core/;
    assert.throws(() => readBlockSchema(path.join(dir, 'spec')), message, JSON.stringify(value));
    const r = jqExpected(dir);
    assert.notEqual(r.code, 0, `jq refused core extra = ${JSON.stringify(value)} too`);
    assert.match(r.err, message);
  }
});

test('a pack naming __proto__ reaches no prototype, and changes neither argument', () => {
  const evil = JSON.parse('{"definitions":{"blocks":{},"__proto__":{"polluted":{"type":"object"}}}}');
  const base = core();
  const before = JSON.stringify(base);
  assert.throws(() => mergeBlockSchema(base, [['evil.schema.json', evil]]), /__proto__ is a name no group may have/);
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal({}.polluted, undefined);
  assert.equal(JSON.stringify(base), before);
  const merged = mergeBlockSchema(base, [['ok.schema.json', pack(['chart'])]]);
  assert.equal(Object.getPrototypeOf(merged.definitions.blocks), Object.prototype);
  assert.equal(JSON.stringify(base), before);
});
