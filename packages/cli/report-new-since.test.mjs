// SPDX-License-Identifier: Apache-2.0
// report --new-since <ref>: only the docs changed since a git ref, each with only the problems check --new-since
// calls new (the same fingerprints), beside the folder's problem totals at the ref and now; in HTML, Markdown
// and JSON. A doc unchanged since the ref is left out of the lists but counted in the totals. Synthetic docs.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-report-new-since-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp };
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[name];
Object.assign(env, { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const para = (id, text) => ({ id, type: 'paragraph', text });
// Two repeated-word problems, at /blocks/0 and /blocks/1.
const OLD = [para('one', 'Moor the the boat.'), para('two', 'Check the the tide.')];
const doc = (title, blocks) => JSON.stringify({ title, blocks });
let n = 0;

/** A repo whose commit holds docs/a.json with two problems (and `more` docs); the working tree then adds a third to it and a new docs/b.json with one. */
function repo(more = {}) {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { env, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  const put = (rel, text) => fs.writeFileSync(path.join(dir, rel), text);
  put('docs/a.json', doc('Harbour', OLD));
  for (const [rel, text] of Object.entries(more)) put(rel, text);
  git('add', '.');
  git('commit', '-q', '-m', 'docs');
  put('docs/a.json', doc('Harbour', [...OLD, para('three', 'Coil the the rope.')]));
  put('docs/b.json', doc('Tides', [para('one', 'High the the water.')]));
  // --since and --new-since see tracked files only.
  git('add', 'docs/b.json');
  return (...args) => spawnSync(process.execPath, [bin, 'report', 'docs', '--no-config', ...args], { cwd: dir, env, encoding: 'utf8' });
}

test('report --new-since leads with the new problems and lists only those, with the totals then and now', () => {
  const cli = repo();
  const md = cli('--new-since', 'HEAD', '--markdown');
  assert.equal(md.status, 0, md.stderr);
  assert.match(md.stdout, /^2 new problems in 2 docs since HEAD; the folder had 2 problems then and has 4 now\.$/m);
  assert.match(md.stdout, /^\| lint \| 2 \|$/m);
  assert.match(md.stdout, /^## Docs with the most new problems$/m);
  assert.match(md.stdout, /^\| \[docs\/a\.json\]\(docs\/a\.json\) \| Harbour \| \d+ \| 1 \|$/m);
  assert.match(md.stdout, /^\| \[docs\/b\.json\]\(docs\/b\.json\) \| Tides \| \d+ \| 1 \|$/m);

  const json = cli('--new-since', 'HEAD', '--json');
  assert.equal(json.status, 0, json.stderr);
  const data = JSON.parse(json.stdout);
  assert.equal(data.summary.since, 'HEAD');
  assert.deepEqual(data.summary.new, { problems: 2, docs: 2 });
  assert.deepEqual(data.summary.totals, { then: 2, now: 4 });
  assert.equal(data.summary.problems.lint, 2);
  assert.deepEqual(
    data.docs.map((r) => [r.file, r.problems.map((p) => `${p.rule} ${p.path}`)]).sort(),
    [['docs/a.json', ['repeated-word /blocks/2']], ['docs/b.json', ['repeated-word /blocks/0']]],
  );

  const html = cli('--new-since', 'HEAD');
  assert.equal(html.status, 0, html.stderr);
  assert.match(html.stdout, /2 new problems in 2 docs since HEAD; the folder had 2 problems then and has 4 now\./);
  assert.match(html.stdout, /<code>\/blocks\/2<\/code>/);
  assert.doesNotMatch(html.stdout, /<code>\/blocks\/1<\/code>/);

  // --fail-on problems fails on the new ones.
  assert.equal(cli('--new-since', 'HEAD', '--fail-on', 'problems').status, 1);
});

test('report --new-since leaves out a doc unchanged since the ref but counts it in the totals, and fails only on new problems', () => {
  const cli = repo({ 'docs/c.json': doc('Rope', [para('one', 'Tie the the knot.')]) });
  const data = JSON.parse(cli('--new-since', 'HEAD', '--json').stdout);
  assert.deepEqual(data.docs.map((r) => r.file).sort(), ['docs/a.json', 'docs/b.json']);
  assert.deepEqual(data.summary.totals, { then: 3, now: 5 });
  assert.deepEqual(data.summary.new, { problems: 2, docs: 2 });
});

test('report --new-since refuses --since and a baseline, and an unknown ref is exit 2 naming the flag', () => {
  const cli = repo();
  assert.equal(cli('--new-since', 'HEAD', '--markdown', '--since', 'HEAD').status, 2);
  assert.equal(cli('--new-since', 'HEAD', '--baseline', 'base.json').status, 2);
  const unknown = cli('--new-since', 'no-such-ref');
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /--new-since "?no-such-ref"?: no such commit/);
});
