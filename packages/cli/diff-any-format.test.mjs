// SPDX-License-Identifier: Apache-2.0
// diff reads a Markdown note, an HTML page or a notebook as import reads it, so a re-wrapped paragraph,
// a renumbered list or a notebook's execution counts are no change. Each file is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-diff-any-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git that diff --rev spawns inherits these: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, {
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: empty,
  GIT_CEILING_DIRECTORIES: tmp,
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
});

let n = 0;
const write = (name, text) => {
  const dir = path.join(tmp, `case-${n++}`);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, text);
  return file;
};

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const OLD_NOTE = `# Field notes

The quick brown fox jumps over the lazy dog by the river.

A long paragraph that is wrapped at one width in the first version of the
note and at another in the second, so a line diff would show every line.

1. First step
2. Second step
3. Third step
`;
// One sentence reworded, the second paragraph re-wrapped, the list renumbered as 1. 1. 1.
const NEW_NOTE = `# Field notes

The quick brown fox leaps over the lazy dog by the river.

A long paragraph that is wrapped at one width in the first
version of the note and at another in the second, so a line diff would
show every line.

1. First step
1. Second step
1. Third step
`;

test('two versions of a note that differ by a reworded sentence and a re-wrapped paragraph show one changed block', async () => {
  const [a, b] = [write('a.md', OLD_NOTE), write('b.md', NEW_NOTE)];
  const json = await call(['diff', a, b, '--json']);
  assert.equal(json.status, 1, json.stderr);
  const out = JSON.parse(json.stdout);
  assert.deepEqual(out.summary, { added: 0, removed: 0, moved: 0, changed: 1, doc: false });
  assert.equal(out.changes[0].type, 'paragraph');
  const words = out.changes[0].fields.flatMap((f) => f.words ?? []).filter((w) => w.op !== '=').map((w) => `${w.op}${w.text}`);
  assert.deepEqual(words, ['-jumps', '+leaps']);
  const listing = await call(['diff', a, b]);
  assert.equal(listing.status, 1, listing.stderr);
  const lines = listing.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 2, listing.stdout);
  assert.match(lines[1], /^~ paragraph at \[1\]: .*\[-jumps-\]\{\+leaps\+\}/);
  assert.deepEqual([(await call(['diff', a, b, '--stat'])).stdout, (await call(['diff', a, a])).status], ['1 changed\n', 0]);
  const md = await call(['diff', a, b, '--markdown']);
  assert.match(md.stdout, /^- \*\*changed\*\* paragraph/m);
  const text = await call(['diff', a, b, '--text']);
  assert.equal(text.status, 1);
  assert.match(text.stdout, /^-The quick brown fox jumps/m);
});

test('--html works for two notes', async () => {
  const [a, b] = [write('a.md', OLD_NOTE), write('b.md', NEW_NOTE)];
  const r = await call(['diff', a, b, '--html']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^<!doctype html>/);
  assert.match(r.stdout, /<del>jumps<\/del><ins>leaps<\/ins>/);
});

test('a note against the doc import writes from it is the same; an HTML page is imported too', async () => {
  const note = write('guide.md', OLD_NOTE);
  const imported = await call(['import', note]);
  assert.equal(imported.status, 0, imported.stderr);
  const doc = path.join(path.dirname(note), 'guide.json');
  fs.writeFileSync(doc, imported.stdout);
  assert.deepEqual(await call(['diff', doc, note]), { stdout: '', stderr: '', status: 0 });
  const [a, b] = [write('a.html', '<title>T</title><p>One small step.</p><p>Stays.</p>'), write('b.html', '<title>T</title>\n<p>One   big\nstep.</p>\n<p>Stays.</p>')];
  const r = await call(['diff', a, b, '--stat']);
  assert.deepEqual([r.status, r.stdout], [1, '1 changed\n']);
});

/** A repo with guide.md committed, then its first paragraph reworded on disk and not committed. */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  git('init', '-q');
  const file = path.join(dir, 'guide.md');
  fs.writeFileSync(file, OLD_NOTE);
  git('add', '.');
  git('commit', '-q', '-m', 'one');
  fs.writeFileSync(file, NEW_NOTE);
  return { dir, file };
}

test('diff --rev HEAD on a committed note shows the working change, and a note the commit lacks is all added', async () => {
  const { dir, file } = repo();
  const r = await call(['diff', file, '--rev', 'HEAD']);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.ok(lines[0].startsWith(`${file}@HEAD → ${file}: 0 added, 0 removed, 0 moved, 1 changed`), lines[0]);
  assert.match(lines[1], /\[-jumps-\]\{\+leaps\+\}/);
  const fresh = path.join(dir, 'new.md');
  fs.writeFileSync(fresh, '# New\n\nOne.\n');
  const added = await call(['diff', fresh, '--rev', 'HEAD']);
  assert.equal(added.status, 1, added.stderr);
  assert.deepEqual(added.stdout.trimEnd().split('\n').slice(1), ['+ heading at [0]', '+ paragraph at [1]']);
});

/** A notebook: a Markdown cell, then one code cell with its execution count, id and stream output. */
const notebook = ({ count, id, said, html = false }) =>
  JSON.stringify({
    nbformat: 4,
    nbformat_minor: 5,
    metadata: { kernelspec: { language: 'python', name: 'python3' } },
    cells: [
      { cell_type: 'markdown', id: `${id}-md`, metadata: {}, source: ['# Rows\n', '\n', 'Counts the loaded rows.'] },
      {
        cell_type: 'code',
        id,
        execution_count: count,
        metadata: {},
        source: ['print(len(rows), "rows loaded from the sample table")'],
        outputs: [
          { output_type: 'stream', name: 'stdout', text: [`${said} rows loaded from the sample table\n`] },
          ...(html ? [{ output_type: 'display_data', metadata: {}, data: { 'text/html': ['<b>table</b>'], 'text/plain': ['table'] } }] : []),
        ],
      },
    ],
  });

test('two notebooks differing only in execution counts, cell ids and outputs show no change; --outputs shows the output change', async () => {
  const [a, b] = [write('a.ipynb', notebook({ count: 3, id: 'c1', said: 4 })), write('b.ipynb', notebook({ count: 9, id: 'zz', said: 5 }))];
  assert.deepEqual(await call(['diff', a, b]), { stdout: '', stderr: '', status: 0 });
  assert.deepEqual((await call(['diff', a, b, '--stat'])).stdout, 'no changes\n');
  const r = await call(['diff', a, b, '--outputs', '--json']);
  assert.equal(r.status, 1, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.equal, false);
  assert.ok(out.changes.length && out.changes.every((c) => c.type === 'terminal'), r.stdout);
  const same = await call(['diff', a, write('c.ipynb', notebook({ count: 1, id: 'q', said: 4 })), '--outputs']);
  assert.equal(same.status, 0, same.stdout);
});

test('import notices are counted on stderr, and listed with --verbose', async () => {
  const [a, b] = [write('a.ipynb', notebook({ count: 1, id: 'c1', said: 4, html: true })), write('b.ipynb', notebook({ count: 1, id: 'c1', said: 4, html: true }))];
  assert.equal((await call(['diff', a, b])).stderr, '');
  const counted = await call(['diff', a, b, '--outputs']);
  assert.equal(counted.status, 0);
  assert.equal(counted.stderr, `${a}: imported with 1 notice (--verbose lists them)\n${b}: imported with 1 notice (--verbose lists them)\n`);
  const listed = await call(['diff', a, b, '--outputs', '--verbose']);
  assert.match(listed.stderr, /notebook_html_left_out/);
});

test('two folders of notes pair them by path and compare each as a doc', async () => {
  const root = path.join(tmp, `folders-${n++}`);
  for (const [side, text] of [['old', OLD_NOTE], ['new', NEW_NOTE]]) {
    fs.mkdirSync(path.join(root, side), { recursive: true });
    fs.writeFileSync(path.join(root, side, 'a.md'), text);
    fs.writeFileSync(path.join(root, side, 'same.md'), '# Same\n\nNothing\nchanges.\n');
  }
  fs.writeFileSync(path.join(root, 'new', 'same.md'), '# Same\n\nNothing changes.\n');
  const r = await call(['diff', path.join(root, 'old'), path.join(root, 'new')]);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(r.stdout.trimEnd().split('\n')[0], '~ a.md  1 changed');
});

test('a notebook that is not JSON is a side that cannot be read, exit 2', async () => {
  const [a, b] = [write('a.ipynb', 'not json'), write('b.ipynb', notebook({ count: 1, id: 'c', said: 1 }))];
  const r = await call(['diff', a, b]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /not a Jupyter notebook/);
});
