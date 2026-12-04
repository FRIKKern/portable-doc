// SPDX-License-Identifier: Apache-2.0
// stats --by tag, kind and owner sum the docs per tag (meta.tags and #tag nodes), kind (meta.kind, else
// portable-doc.json's kinds match) and owner (meta.owner), (none) for a doc without one, with a note when
// the groups overlap; each group's numbers equal stats on its docs alone. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-stats-by-tag-')));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
fs.mkdirSync(path.join(dir, '.git')); // the config search stops here

const words = (n, from) => Array.from({ length: n }, (_, i) => `word${from + i}`).join(' ');
const para = (n, from, ...more) => ({ type: 'paragraph', content: [{ type: 'text', value: words(n, from) }, ...more] });
const heading = (text) => ({ type: 'heading', level: 2, content: [{ type: 'text', value: text }] });
const doc = (meta, ...blocks) => ({ title: 'Harbour', meta, blocks });

// Five docs: tags overlap (a and e have two), c's tag is a #tag node, d has none; e's kind comes from kinds' match.
const FILES = {
  'a.json': doc({ tags: ['onboarding', 'ops'], kind: 'guide', owner: 'docs' }, para(10, 0)),
  'b.json': doc({ tags: ['onboarding'], kind: 'runbook', owner: ['docs', 'ops'] }, heading('Steps'), para(20, 100), heading('Rollback'), para(5, 200)),
  'c.json': doc({ owner: 'ops' }, para(30, 300, { type: 'tag', name: 'ops' })),
  'd.json': doc({}, para(40, 400)),
  'rfcs/e.json': doc({ tags: ['ops', 'boats', 'ops'] }, para(5, 500)),
};
for (const [name, value] of Object.entries(FILES)) {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
}
fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ kinds: { rfc: { match: 'rfcs/**', sections: [{ heading: 'Problem' }] } } }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(['stats', ...args], io);
  } finally {
    process.chdir(back);
  }
  return r;
}

// What plain stats --sections says of `names` alone: the row a group of them should get.
async function expected(group, names) {
  const r = await call([...names, '--sections', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  const list = out.docs ?? [out];
  return { group, docs: list.length, words: list.reduce((n, d) => n + d.words, 0), minutes: names.length > 1 ? out.total.minutes : out.minutes, sections: list.reduce((n, d) => n + d.sections.length, 0) };
}

const byWords = (rows) => [...rows].sort((a, b) => b.words - a.words || (a.group < b.group ? -1 : 1));

test('--by tag lists each tag with stats\' numbers for its docs, and notes the overlap', async () => {
  const r = await call(['.', '--by', 'tag', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const want = byWords([
    await expected('onboarding', ['a.json', 'b.json']),
    await expected('ops', ['a.json', 'c.json', 'rfcs/e.json']),
    await expected('boats', ['rfcs/e.json']),
    await expected('(none)', ['d.json']),
  ]);
  assert.deepEqual(JSON.parse(r.stdout), want);
  assert.deepEqual(Object.keys(want[0]), ['group', 'docs', 'words', 'minutes', 'sections']);
  assert.ok(want.some((g) => g.sections > g.docs), 'b.json has more than one section');

  const text = await call(['.', '--by', 'tag']);
  assert.equal(text.status, 0, text.stderr);
  const lines = text.stdout.split('\n');
  const all = await expected('total', Object.keys(FILES));
  assert.match(text.stdout, /^ops: 3 docs, \d+ words, \d+ min read, \d+ sections\n/);
  assert.ok(lines.includes(`total: 5 docs, ${all.words} words, ${all.minutes} min read, ${all.sections} sections`), text.stdout);
  assert.match(text.stdout, /note: a doc with more than one tag counts under each/);
});

test('--by kind groups by meta.kind, else the kinds match, with (none) for the rest', async () => {
  const r = await call(['.', '--by', 'kind', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(
    JSON.parse(r.stdout),
    byWords([await expected('guide', ['a.json']), await expected('runbook', ['b.json']), await expected('rfc', ['rfcs/e.json']), await expected('(none)', ['c.json', 'd.json'])]),
  );
  assert.doesNotMatch((await call(['.', '--by', 'kind'])).stdout, /note:/);
});

test('--by owner uses meta.owner, a list counting under each, and --markdown gives a table', async () => {
  const r = await call(['.', '--by', 'owner', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), byWords([await expected('docs', ['a.json', 'b.json']), await expected('ops', ['b.json', 'c.json']), await expected('(none)', ['d.json', 'rfcs/e.json'])]));
  const md = await call(['.', '--by', 'owner', '--markdown']);
  assert.equal(md.status, 0, md.stderr);
  assert.match(md.stdout, /^\| Owner \| Docs \| Words \| Minutes \| Sections \|\n\| --- \| ---: \| ---: \| ---: \| ---: \|\n/);
  assert.match(md.stdout, /\| \*\*Total\*\* \| 5 \|/);
  assert.match(md.stdout, /note: a doc with more than one owner counts under each/);
});

test('a wrong --by, or --by tag with --depth, --since or a flag --by folder cannot take, is a usage error', async () => {
  for (const args of [['--by', 'author'], ['--by', 'tag', '--depth', '2'], ['--by', 'kind', '--since', 'HEAD'], ['--by', 'owner', '--csv'], ['--by', 'tag', '--top', '2']]) {
    const r = await call(['.', ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '', args.join(' '));
  }
});
