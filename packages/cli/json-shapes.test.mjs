// SPDX-License-Identifier: Apache-2.0
// Each command's --json output has a written shape in json-shapes/<command>.json, and this runs every
// command on the same two sample docs and checks its real output against that shape: a missing
// required field, a wrong type or a top-level field the shape does not name fails, naming both.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { CHECK_NAMES, RUN } from './commands/check.js';
import { watchFolder } from './commands/watch.js';
import { main } from './index.js';
import { loadCommands } from './registry.js';

const shapes = new URL('./json-shapes/', import.meta.url);
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-json-shapes-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git that blame and history spawn: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const text = (value) => ({ type: 'text', value });
const SAMPLES = {
  'a.json': { title: 'Harbour', blocks: [
    { type: 'heading', level: 1, id: 'intro', text: 'Harbour notes' },
    { type: 'paragraph', content: [text('Read '), { type: 'link', href: './b.json#tides', children: [text('the tides')] }, text(' first. TODO check')] },
    { type: 'image', src: 'boat.png', alt: 'A boat' },
    { type: 'list', ordered: false, task: true, items: [{ checked: false, text: 'Check the tide' }] },
  ] },
  'b.json': { title: 'Tides', blocks: [{ type: 'heading', level: 2, id: 'tides', text: 'Tides' }, { type: 'paragraph', text: 'High water at noon.' }] },
};

let n = 0;
/** A fresh copy of the samples, so a command that writes leaves the next one the same folder. */
function samples({ git = false } = {}) {
  const dir = path.join(tmp, `run-${n++}`);
  fs.mkdirSync(dir);
  for (const [name, doc] of Object.entries(SAMPLES)) fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);
  if (git) for (const args of [['init', '-q'], ['add', '.'], ['commit', '-q', '-m', 'Add the samples']]) execFileSync('git', ['-C', dir, ...args]);
  return dir;
}

// How each command runs for the check; a function gets the samples folder. `call` runs it in place of
// main (watch never returns there), and `lines` reads stdout as one JSON object per line, checked as their list.
const RUNS = {
  accessibility: { args: (d) => ['accessibility', d, '--json'] },
  anchors: { args: (d) => ['anchors', d, '--json'] },
  preflight: { args: (d) => ['preflight', d, '--json'] },
  // b.json approved, then changed: a stale row with who approved it and when.
  approve: { args: (d) => {
    const b = path.join(d, 'b.json');
    fs.writeFileSync(b, JSON.stringify({ ...JSON.parse(fs.readFileSync(b, 'utf8')), meta: { approval: { by: 'Ana', date: '2026-12-05', hash: '0'.repeat(64) } } }));
    return ['approve', '--status', d, '--json'];
  } },
  append: { args: (d) => ['append', `${d}/a.json`, '--under', 'Harbour notes', '--json'], stdin: '- Check the moorings\n' },
  apply: { args: (d) => ['apply', `${d}/a.json`, '--json'], stdin: '[{"op":"remove-block","id":"intro"}]' },
  blame: { args: (d) => ['blame', `${d}/a.json`, '--json'], git: true },
  check: { args: (d) => ['check', d, '--json', '--no-config'] },
  cite: { args: (d) => ['cite', d, '--references', `${d}/b.json`, '--json'] },
  codes: { args: () => ['codes', '--json'] },
  config: { args: (d) => ['config', d, '--json'] },
  convert: { args: (d) => ['convert', `${d}/a.json`, `${d}/a.md`, '--report', '--json'] },
  diff: { args: (d) => ['diff', `${d}/a.json`, `${d}/b.json`, '--json'] },
  doctor: { args: (d) => ['doctor', d, '--json'] },
  'email-audit': { args: (d) => ['email-audit', `${d}/a.json`, '--json'] },
  excerpt: { args: (d) => ['excerpt', d, '--json'] },
  explain: { args: (d) => ['explain', d, '--json'] },
  find: { args: (d) => ['find', 'tides', d, '--json'] },
  formats: { args: () => ['formats', '--json'] },
  graph: { args: (d) => ['graph', d, '--json'] },
  history: { args: (d) => ['history', `${d}/a.json`, '--json'], git: true },
  images: { args: (d) => ['images', d, '--json'] },
  init: { args: (d) => ['init', d, '--json'], git: true },
  import: { args: () => ['import', '--json'], stdin: '# Harbour\n\nRead the tides.\n' },
  links: { args: (d) => ['links', d, '--json'] },
  lint: { args: (d) => ['lint', d, '--json', '--no-config'] },
  'move-section': { args: (d) => ['move-section', `${d}/b.json`, '#tides', `${d}/c.json`, '--root', d, '--json'] },
  outline: { args: (d) => ['outline', d, '--json'] },
  redact: { args: (d) => ['redact', d, '--json'] },
  related: { args: (d) => ['related', d, '--json'] },
  // A copy of b.json beside it, so the shape checks a real group.
  duplicates: { args: (d) => (fs.copyFileSync(`${d}/b.json`, `${d}/c.json`), ['duplicates', d, '--json', '--min-words', '3']) },
  relink: { args: (d) => ['relink', './b.json', 'b.json', d, '--json'] },
  rename: { args: (d) => ['rename', `${d}/b.json`, `${d}/tides.json`, '--root', d, '--json'] },
  replace: { args: (d) => ['replace', 'Harbour', 'Haven', d, '--json'] },
  report: { args: (d) => ['report', d, '--json', '--no-config'] },
  search: { args: (d) => ['search', 'tides', d, '--json'] },
  which: { args: (d) => ['which', 'tides', d, '--json'] },
  split: { args: (d) => ['split', `${d}/a.json`, '-o', `${d}/parts`, '--level', '1', '--dry-run', '--json'] },
  stats: { args: (d) => ['stats', d, '--json'] },
  tags: { args: (d) => ['tags', d, '--json'] },
  tasks: { args: (d) => ['tasks', d, '--json'] },
  terms: { args: (d) => ['terms', '--suggest', d, '--json'] },
  // b.nb.json lacks b.json's section and a.json has no nb: an incomplete and a missing problem.
  translations: { args: (d) => (fs.writeFileSync(`${d}/b.nb.json`, '{"blocks":[]}'), ['translations', d, '--json']) },
  tree: { args: (d) => ['tree', `${d}/a.json`, '--json'] },
  'tui-surface': { args: (d) => ['tui-surface', `${d}/a.json`, '--json'] },
  'web-audit': {
    args: () => ['web-audit', '--json'],
    stdin: JSON.stringify({ blocks: [
      { type: 'heading', role: 'main', level: 1, text: 'Harbour notes' },
      { type: 'image', src: 'boat.png', alt: 'A boat' },
      { type: 'code', value: 'x'.repeat(80) },
    ] }),
  },
  types: { args: () => ['types', '--json'] },
  upgrade: { args: (d) => ['upgrade', '--check', d, '--json'] },
  validate: { args: (d) => ['validate', d, '--json', '--no-config'] },
  // With a portable-doc.json beside the samples, so the rows are real ones.
  vars: { args: (d) => (fs.writeFileSync(path.join(d, 'portable-doc.json'), '{ "vars": { "place": "Harbour" } }\n'), ['vars', d, '--json']) },
  versions: { args: (d) => {
    for (const v of ['v1', 'v2']) fs.mkdirSync(path.join(d, v)), fs.copyFileSync(path.join(d, 'a.json'), path.join(d, v, 'a.json'));
    fs.copyFileSync(path.join(d, 'b.json'), path.join(d, 'v1', 'b.json'));
    fs.writeFileSync(path.join(d, 'portable-doc.json'), JSON.stringify({ versions: { folders: ['v1', 'v2'] } }));
    return ['versions', d, '--json'];
  } },
  watch: { call: (d, io) => watchFolder(d, { json: true, noConfig: true }, io, { watch: () => ({ close() {}, on() {} }), stopped: Promise.resolve() }), lines: true },
  words: { args: (d) => ['words', d, '--json'] },
};

async function run(name) {
  const { args, call, lines, git, stdin = '' } = RUNS[name];
  const dir = samples({ git });
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => stdin, stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await (call ? call(dir, io) : main(args(dir), io));
  if (lines) r.stdout = `[${r.stdout.trimEnd().split('\n').join(',')}]`;
  return r;
}

const KEYWORDS = new Set(['$schema', 'title', 'description', 'type', 'required', 'properties', 'additionalProperties', 'items', 'enum']);
const kind = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
const fits = (type, v) => type === kind(v) || (type === 'number' && kind(v) === 'integer');

/** The ways `value` breaks `shape`, one line each, naming the field by its JSON pointer. */
function mismatches(shape, value, at = '') {
  for (const key of Object.keys(shape)) if (!KEYWORDS.has(key)) throw new Error(`${at || '/'}: the checker does not know the keyword ${key}`);
  const out = [];
  const types = [].concat(shape.type ?? []);
  if (types.length && !types.some((t) => fits(t, value))) return [`${at || '/'}: ${types.join(' or ')} expected, got ${kind(value)}`];
  if (shape.enum && !shape.enum.includes(value)) out.push(`${at || '/'}: ${JSON.stringify(value)} is not one of ${shape.enum.map((e) => JSON.stringify(e)).join(', ')}`);
  if (kind(value) === 'object') {
    for (const key of shape.required ?? []) if (!Object.hasOwn(value, key)) out.push(`${at}/${key}: missing`);
    for (const [key, child] of Object.entries(value)) {
      if (shape.properties && Object.hasOwn(shape.properties, key)) out.push(...mismatches(shape.properties[key], child, `${at}/${key}`));
      else if (shape.additionalProperties === false) out.push(`${at}/${key}: not in the shape`);
    }
  }
  if (kind(value) === 'array' && shape.items) value.forEach((item, i) => out.push(...mismatches(shape.items, item, `${at}/${i}`)));
  return out;
}

const shapeOf = (name) => JSON.parse(fs.readFileSync(new URL(`${name}.json`, shapes), 'utf8'));

test('every command with --json has a shape, and every shape is a command with --json', async () => {
  const withJson = [...(await loadCommands()).values()].filter((c) => c.usage.includes('--json')).map((c) => c.name).sort();
  const files = fs.readdirSync(shapes).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
  assert.deepEqual(files, withJson);
  assert.deepEqual(Object.keys(RUNS).sort(), withJson);
  for (const name of files) {
    const shape = shapeOf(name);
    assert.ok(shape.description, `json-shapes/${name}.json has a description`);
    const top = shape.type === 'array' ? shape.items : shape;
    assert.equal(top.additionalProperties, false, `json-shapes/${name}.json names every top-level field`);
  }
});

for (const name of Object.keys(RUNS).sort()) {
  test(`${name} --json matches json-shapes/${name}.json`, async () => {
    const r = await run(name);
    assert.notEqual(r.status, 2, `${name}: ${r.stderr}`);
    let output;
    assert.doesNotThrow(() => (output = JSON.parse(r.stdout)), `${name}: stdout is one JSON value\n${r.stdout}`);
    assert.deepEqual(mismatches(shapeOf(name), output).map((m) => `${name}: ${m}`), []);
  });
}

// The run above has no portable-doc.json, so it shows only the checks that need none. This one sets what the rest need.
test('watch --json with settings gives a row from every check it runs, each named in json-shapes/watch.json and check.json', async () => {
  const names = ['read', ...CHECK_NAMES.filter((c) => RUN[c])].sort();
  const dir = samples();
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000001900000012c0802000000', 'hex'); // a PNG's first bytes: 400 by 300
  fs.writeFileSync(path.join(dir, 'boat.png'), png);
  fs.writeFileSync(path.join(dir, 'half.json'), '{ "blocks": [');
  fs.writeFileSync(path.join(dir, 'c.json'), JSON.stringify({ blocks: [
    { type: 'nope' },
    { type: 'paragraph', content: [text('Moor the the boat at {{harbour}}, then read '), { type: 'link', href: './gone.json', children: [text('the tides')] }] },
    { type: 'image', src: './boat.png', alt: 'A boat', width: 400, height: 400 },
  ] }));
  const configFile = path.join(dir, 'portable-doc.json');
  fs.writeFileSync(configFile, JSON.stringify({ budget: { docWords: 3 }, kinds: { log: { match: 'c.json', sections: [{ heading: 'Weather' }] } }, vars: { place: 'Harbour' }, approvals: { required: ['c.json'] } }));
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr() {} };
  assert.equal(await watchFolder(dir, { json: true, configFile }, io, { watch: () => ({ close() {}, on() {} }), stopped: Promise.resolve() }), 0);
  const lines = stdout.trimEnd().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual([...new Set(lines.flatMap((l) => l.problems).map((p) => p.check))].sort(), names, 'the docs show a problem from every check watch runs');
  assert.deepEqual(mismatches(shapeOf('watch'), lines), []);
  const named = (shape) => shape.properties.check.enum;
  assert.deepEqual([...named(shapeOf('watch').items.properties.problems.items)].sort(), names, 'json-shapes/watch.json names what watch gives, no more');
  assert.deepEqual(names.filter((c) => !named(shapeOf('check').items).includes(c)), [], 'json-shapes/check.json names them too');
});

// --format ndjson: check, lint and links --check print the lines json-shapes/ndjson/problems.json names.
const NDJSON = {
  check: (d) => ['check', d, '--format', 'ndjson', '--no-config'],
  // The samples lint clean, so a third doc repeats a word.
  lint: (d) => (fs.writeFileSync(path.join(d, 'c.json'), '{ "blocks": [{ "type": "paragraph", "text": "Moor the the boat." }] }\n'), ['lint', d, '--format', 'ndjson', '--no-config']),
  links: (d) => (fs.writeFileSync(path.join(d, 'c.json'), '{ "blocks": [{ "type": "paragraph", "content": [{ "type": "link", "href": "./gone.json", "children": [] }] }] }\n'), ['links', d, '--check', '--format', 'ndjson']),
};
for (const [name, args] of Object.entries(NDJSON)) {
  test(`${name} --format ndjson matches json-shapes/ndjson/problems.json`, async () => {
    const r = { stdout: '', stderr: '' };
    const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
    const status = await main(args(samples()), io);
    assert.notEqual(status, 2, `${name}: ${r.stderr}`);
    const lines = r.stdout.trimEnd().split('\n').map((l) => JSON.parse(l));
    assert.ok(lines.length > 1, `${name}: a problem line and the summary\n${r.stdout}`);
    assert.deepEqual(lines.map((l) => l.type), [...lines.slice(0, -1).map(() => 'problem'), 'summary']);
    assert.equal(lines.at(-1).exit, status);
    assert.deepEqual(mismatches(JSON.parse(fs.readFileSync(new URL('ndjson/problems.json', shapes), 'utf8')), lines).map((m) => `${name}: ${m}`), []);
  });
}

test('a renamed field fails, naming the command and the field', async () => {
  const { docs, total } = JSON.parse((await run('stats')).stdout);
  assert.deepEqual(mismatches(shapeOf('stats'), { docs, totals: total }).map((m) => `stats: ${m}`), ['stats: /total: missing', 'stats: /totals: not in the shape']);
  const [row] = JSON.parse((await run('tasks')).stdout);
  const { checked, ...rest } = row;
  assert.deepEqual(mismatches(shapeOf('tasks'), [{ ...rest, done: checked }]), ['/0/checked: missing', '/0/done: not in the shape']);
  assert.deepEqual(mismatches({ type: 'object', properties: { n: { type: 'number' } } }, { n: '1' }), ['/n: number expected, got string']);
});
