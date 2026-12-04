// SPDX-License-Identifier: Apache-2.0
// stats --by tag, kind and owner sum the docs per topic, doc kind or owner with stats' own counters:
// a doc with several tags counts under each (and a note says so), a doc without one under (none).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-stats-by-tag-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const doc = (n, meta, ...more) => ({ title: 'Doc', meta, blocks: [{ type: 'paragraph', text: words(n) }, ...more] });
// Five docs with overlapping tags: ops holds a, c and e; onboarding a and b; billing (a #tag) c; d has none.
const TREE = {
  'a.json': doc(10, { tags: ['onboarding', 'ops'], kind: 'rfc', owner: 'docs-team' }),
  'b.json': doc(20, { tags: ['onboarding'], kind: 'runbook', owner: ['ops-team', 'docs-team'] }),
  'c.json': doc(30, { tags: ['ops'], owner: 'ops-team' }, { type: 'paragraph', content: [{ type: 'text', value: 'See ' }, { type: 'tag', name: 'billing' }] }),
  'd.json': doc(40, { kind: 'runbook' }),
  'rfcs/e.json': doc(5, { tags: ['ops', 'ops'] }),
};

let n = 0;
function tree() {
  const root = path.join(tmp, `docs-${n++}`);
  for (const [name, d] of Object.entries(TREE)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), `${JSON.stringify(d, null, 2)}\n`);
  }
  return root;
}

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['stats', ...args], io);
  return r;
}

// What plain stats counts for these files together: the numbers each group must equal.
async function subset(root, names) {
  const r = await call([...names.map((f) => path.join(root, f)), '--json']);
  assert.equal(r.status, 0, r.stderr);
  const { docs, words: w, headings, links, images, minutes } = JSON.parse(r.stdout).total ?? { docs: 1, ...JSON.parse(r.stdout) };
  return { docs, words: w, headings, links, images, minutes };
}

async function groups(root, by, args = []) {
  const r = await call([root, '--by', by, '--json', ...args]);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

async function expected(root, members) {
  const rows = [];
  for (const [group, names] of Object.entries(members)) rows.push({ group, ...(await subset(root, names)) });
  return rows;
}

test('--by tag: each tag with its docs and stats counts, most words first, a doc under each of its tags', async () => {
  const root = tree();
  const out = await groups(root, 'tag');
  assert.equal(out.by, 'tag');
  assert.equal(out.overlap, true);
  assert.deepEqual(out.groups, await expected(root, { ops: ['a.json', 'c.json', 'rfcs/e.json'], '(none)': ['d.json'], billing: ['c.json'], onboarding: ['a.json', 'b.json'] }));
  assert.equal(out.total.docs, 5, 'the total counts each doc once');
  const all = await subset(root, Object.keys(TREE));
  assert.equal(out.total.words, all.words);
});

test('--by tag as text: the same lines as --by folder, then the note that the tags overlap', async () => {
  const root = tree();
  const r = await call([root, '--by', 'tag']);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.deepEqual(lines.map((l) => l.split(':')[0]), ['ops', '(none)', 'billing', 'onboarding', 'total', '(a doc counts under each of its tags, so the tags add up to more than the total)']);
  assert.match(lines[0], /^ops: 3 docs, \d+ words, 0 headings, 0 links, 0 images, 1 min read$/);
  assert.match(lines[4], /^total: 5 docs, /);
  const md = await call([root, '--by', 'tag', '--markdown']);
  assert.match(md.stdout, /^\| Tag \| Docs \| Words \|/);
});

test('--by kind groups by meta.kind, (none) for a doc without one', async () => {
  const root = tree();
  const out = await groups(root, 'kind');
  assert.equal(out.overlap, false);
  assert.deepEqual(out.groups, await expected(root, { runbook: ['b.json', 'd.json'], '(none)': ['c.json', 'rfcs/e.json'], rfc: ['a.json'] }));
});

test("--by kind takes the portable-doc.json kind whose match takes a doc without meta.kind", async () => {
  const root = tree();
  fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify({ kinds: { rfc: { match: 'rfcs/**', sections: [{ heading: 'Problem' }] } } }));
  const back = process.cwd();
  process.chdir(root);
  try {
    const out = await groups(root, 'kind');
    assert.deepEqual(out.groups, await expected(root, { runbook: ['b.json', 'd.json'], '(none)': ['c.json'], rfc: ['a.json', 'rfcs/e.json'] }));
    const off = await groups(root, 'kind', ['--no-config']);
    assert.deepEqual(off.groups.map((g) => g.group), ['runbook', '(none)', 'rfc']);
  } finally {
    process.chdir(back);
  }
});

test('--by owner uses meta.owner, a list counting under each name', async () => {
  const root = tree();
  const out = await groups(root, 'owner');
  assert.equal(out.overlap, true);
  assert.deepEqual(out.groups, await expected(root, { 'ops-team': ['b.json', 'c.json'], '(none)': ['d.json', 'rfcs/e.json'], 'docs-team': ['a.json', 'b.json'] }));
});

test('--by takes folder, tag, kind or owner; --depth and --since go with folder only', async () => {
  const root = tree();
  for (const [args, message] of [
    [['--by', 'topic'], /--by takes folder, tag, kind or owner, not "topic"/],
    [['--by', 'tag', '--depth', '2'], /--depth goes with --by folder/],
    [['--by', 'owner', '--since', 'HEAD'], /--by owner cannot be used with --since/],
    [['--by', 'kind', '--csv'], /--by kind cannot be used with --csv/],
  ]) {
    const r = await call([root, ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, message);
  }
});
