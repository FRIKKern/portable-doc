// SPDX-License-Identifier: Apache-2.0
// report --save <file> keeps the folder's health as JSON; --compare <file> adds a Changes section against it:
// docs added and removed, problems new and fixed, dead links gained and fixed, words per doc. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-report-compare-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const para = (id, text) => ({ id, type: 'paragraph', text });
const link = (id, href) => ({ id, type: 'paragraph', content: [{ type: 'text', value: 'see the page', marks: [{ type: 'link', href }] }] });
let n = 0;

/** A docs folder saved as a report, then changed: two problems fixed and the doc grown, a dead link added, a doc added. */
async function changed() {
  const dir = path.join(tmp, `case-${n++}`);
  const docs = path.join(dir, 'docs');
  fs.mkdirSync(docs, { recursive: true });
  const put = (name, title, blocks) => fs.writeFileSync(path.join(docs, name), JSON.stringify({ title, blocks }));
  put('a.json', 'Harbour', [para('one', 'Moor the the boat.'), para('two', 'Check the the tide.')]);
  put('b.json', 'Tides', [para('one', 'High water comes twice a day.')]);
  const saved = path.join(dir, 'saved.json');
  const first = await call(['report', docs, '--no-config', '--save', saved]);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(JSON.parse(fs.readFileSync(saved, 'utf8')).kind, 'portable-doc report');
  put('a.json', 'Harbour', [para('one', 'Moor the boat.'), para('two', 'Check the tide.'), para('three', 'Coil the rope and stow the oars before the wind turns.')]);
  put('b.json', 'Tides', [para('one', 'High water comes twice a day.'), link('two', './gone.json')]);
  put('c.json', 'Ropes', [para('one', 'Knots.')]);
  return { docs, saved };
}

test('--compare lists the new doc, the fixed problems, the new dead link and the word growth', async () => {
  const { docs, saved } = await changed();
  const json = await call(['report', docs, '--no-config', '--compare', saved, '--json']);
  assert.equal(json.status, 0, json.stderr);
  const c = JSON.parse(json.stdout).changes;
  const names = (list) => list.map((f) => path.basename(f));
  assert.deepEqual(names(c.docs.added), ['c.json']);
  assert.deepEqual(c.docs.removed, []);
  assert.equal(c.problems.fixed.length, 2);
  assert.ok(c.problems.fixed.every((p) => p.check === 'lint'));
  assert.equal(c.deadLinks.new.length, 1);
  assert.equal(path.basename(c.deadLinks.new[0].file), 'b.json');
  assert.deepEqual(c.deadLinks.fixed, []);
  const grown = c.words.docs.find((w) => path.basename(w.file) === 'a.json');
  assert.ok(grown.after > grown.before, 'a.json grew');
  assert.equal(path.basename(c.words.docs[0].file), 'a.json', 'largest change first');
  assert.ok(c.words.after > c.words.before);

  const page = await call(['report', docs, '--no-config', '--compare', saved]);
  assert.equal(page.status, 0, page.stderr);
  assert.match(page.stdout, /<h2>Changes<\/h2>/);
  assert.match(page.stdout, /1 doc added, 0 removed; [\s\S]*, 2 fixed; 1 new dead link, 0 fixed/);
  assert.match(page.stdout, /<h3>Fixed problems<\/h3>/);
});

test('--markdown gives the same Changes as lists', async () => {
  const { docs, saved } = await changed();
  const r = await call(['report', docs, '--no-config', '--compare', saved, '--markdown']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^## Changes$/m);
  assert.match(r.stdout, /^1 doc added, 0 removed; .*, 2 fixed; 1 new dead link, 0 fixed; words \d+ then, \d+ now\.$/m);
  assert.match(r.stdout, /^### Docs added\n\n- .*c\.json$/m);
  assert.equal(r.stdout.match(/^### Fixed problems\n\n((?:- .*\n)+)/m)[1].trim().split('\n').length, 2);
  assert.match(r.stdout, /^### New dead links\n\n- .*b\.json at /m);
  assert.match(r.stdout, /^### Words\n\n- .*a\.json: \d+ to \d+ \(\+\d+\)$/m);
});

test('a saved report from a newer version reads leniently; a JSON that is not one exits 2', async () => {
  const { docs, saved } = await changed();
  const data = JSON.parse(fs.readFileSync(saved, 'utf8'));
  fs.writeFileSync(saved, JSON.stringify({ ...data, version: 9, shiny: { more: true }, docs: data.docs.map((d) => ({ ...d, extra: 1 })) }));
  const r = await call(['report', docs, '--no-config', '--compare', saved, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).changes.problems.fixed.length, 2);

  const other = path.join(tmp, 'other.json');
  fs.writeFileSync(other, JSON.stringify({ title: 'A doc', blocks: [] }));
  const bad = await call(['report', docs, '--no-config', '--compare', other]);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /is not a report --save wrote/);
  const gone = await call(['report', docs, '--no-config', '--compare', path.join(tmp, 'missing.json')]);
  assert.equal(gone.status, 2);
  assert.match(gone.stderr, /missing\.json.*cannot read/);
});
