// SPDX-License-Identifier: Apache-2.0
// check, lint and links --check with --format ndjson: one JSON object per problem as each doc is checked, then
// a summary line; the problems are the set --json gives, a baseline holds back the same ones, and a message
// with a newline stays on one line. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { ndjsonWriter } from './ndjson.js';

const para = (id, text) => ({ id, type: 'paragraph', text });
const link = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'See ' }, { type: 'link', href, children: [{ type: 'text', value: 'the chart' }] }] });

/** A temp folder holding docs/ with three docs, each with problems; each call runs the CLI from it. */
function repo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-ndjson-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
  const docs = {
    'a.json': { title: 'Harbour', blocks: [para('one', 'Moor the the boat.'), link('./gone.json')] },
    'b.json': { title: 'Tides', blocks: [{ type: 'nope' }, para('two', 'Check the the tide.')] },
    'c.json': { title: 'Ropes', blocks: [para('three', 'Coil the the rope.'), link('./lost\nchart.json')] },
  };
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, 'docs', name), JSON.stringify(doc, null, 2));
  return dir;
}

async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

/** stdout as its lines, each parsed: the problem lines and the summary, which must come last. */
function lines(r) {
  assert.ok(r.stdout.endsWith('\n'), r.stdout);
  const all = r.stdout.slice(0, -1).split('\n').map((l) => JSON.parse(l));
  const summary = all.pop();
  assert.equal(summary.type, 'summary', r.stdout);
  assert.ok(all.every((l) => l.type === 'problem'), r.stdout);
  assert.equal(summary.exit, r.status);
  assert.equal(summary.problems, all.length);
  assert.equal(summary.errors + summary.warnings, all.length);
  assert.equal(summary.errors, all.filter((p) => p.severity === 'error').length);
  return { problems: all, summary };
}

const key = (p) => [p.file, p.check, p.rule, p.path, p.message].join(' | ');
const keys = (rows) => rows.map(key).sort();

test('check --format ndjson prints a line per problem and a summary, the same problems as --json', async () => {
  const dir = repo();
  const r = await call(dir, ['check', 'docs', '--format', 'ndjson', '--no-config']);
  const json = await call(dir, ['check', 'docs', '--json', '--no-config']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(json.status, r.status);
  const { problems, summary } = lines(r);
  assert.deepEqual(keys(problems), keys(JSON.parse(json.stdout)));
  assert.deepEqual(new Set(problems.map((p) => p.check)), new Set(['validate', 'lint', 'links']));
  assert.equal(summary.docs, 3);
  for (const p of problems) {
    assert.equal(p.code, `${p.check}/${p.rule}`);
    assert.ok(Number.isInteger(p.line) && p.line > 1 && Number.isInteger(p.col), JSON.stringify(p));
  }
  // Each doc's problems come together, as it is checked, not one check over every doc at a time.
  const files = problems.map((p) => p.file);
  assert.deepEqual(files, [...files].sort());
});

test('lint and links --check print the same lines, their problems those --json gives', async () => {
  const dir = repo();
  const lint = await call(dir, ['lint', 'docs', '--format', 'ndjson', '--no-config']);
  const lintJson = await call(dir, ['lint', 'docs', '--json', '--no-config']);
  assert.equal(lint.status, lintJson.status);
  const fromJson = JSON.parse(lintJson.stdout).flatMap((d) => d.problems.map((p) => ({ file: d.file, check: 'lint', ...p })));
  assert.deepEqual(keys(lines(lint).problems), keys(fromJson));
  assert.ok(fromJson.length >= 3);

  const links = await call(dir, ['links', 'docs', '--check', '--format', 'ndjson']);
  const linksJson = await call(dir, ['links', 'docs', '--check', '--json']);
  assert.equal(links.status, 1, links.stderr);
  assert.equal(links.status, linksJson.status);
  const got = lines(links);
  const { missing, checked, skipped } = JSON.parse(linksJson.stdout);
  assert.deepEqual(got.problems.map((p) => `${p.file} ${p.path}`).sort(), missing.map((m) => `${m.file} ${m.path}`).sort());
  assert.deepEqual([got.summary.checked, got.summary.skipped], [checked, skipped]);
  assert.ok(got.problems.every((p) => p.check === 'links' && p.rule === 'missing' && p.severity === 'error'));
});

test('with a baseline only the new problems appear, as with --json, and --fail-on holds', async () => {
  const dir = repo();
  assert.equal((await call(dir, ['check', 'docs', '--write-baseline', 'base.json', '--no-config'])).status, 0);
  const doc = JSON.parse(fs.readFileSync(path.join(dir, 'docs/a.json'), 'utf8'));
  doc.blocks.push(para('four', 'Stow the the sails.'));
  fs.writeFileSync(path.join(dir, 'docs/a.json'), JSON.stringify(doc, null, 2));
  const r = await call(dir, ['check', 'docs', '--format', 'ndjson', '--baseline', 'base.json', '--no-config']);
  const json = await call(dir, ['check', 'docs', '--json', '--baseline', 'base.json', '--no-config']);
  const { problems, summary } = lines(r);
  assert.equal(problems.length, 1, r.stdout);
  assert.equal(problems[0].rule, 'repeated-word');
  assert.deepEqual(keys(problems), keys(JSON.parse(json.stdout).problems));
  assert.equal(summary.baselined, JSON.parse(json.stdout).baselined);
  // The one new problem is a lint warning, so --fail-on error passes the run.
  const lenient = await call(dir, ['check', 'docs', '--format', 'ndjson', '--baseline', 'base.json', '--fail-on', 'error', '--no-config']);
  assert.equal(lenient.status, 0);
  assert.equal(lines(lenient).summary.exit, 0);
  assert.match((await call(dir, ['check', 'docs', '--format', 'ndjson', '--write-baseline', 'b2.json', '--no-config'])).stderr, /--write-baseline .*cannot go with --format ndjson/);
});

test('a message with a newline stays on one line', async () => {
  const out = [];
  const writer = ndjsonWriter({ stdout: (t) => out.push(t) });
  writer.problems([{ file: '-', check: 'lint', rule: 'x', path: '/blocks/0', message: 'two\nlines\r\u2028here' }]);
  writer.summary(1, 1);
  const text = out.join('');
  assert.equal(text.split('\n').length, 3, text);
  assert.equal(JSON.parse(text.split('\n')[0]).message, 'two\nlines\r\u2028here');
  // In the CLI too: c.json's address has a newline, and every line still parses.
  const r = await call(repo(), ['links', 'docs', '--check', '--format', 'ndjson']);
  assert.ok(lines(r).problems.some((p) => p.file.endsWith('c.json') && p.message.includes('chart.json')), r.stdout);
});
