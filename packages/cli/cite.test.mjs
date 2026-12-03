// SPDX-License-Identifier: Apache-2.0
// portable-doc cite: each cited key with its count and docs, the citations no reference has (with the
// closest key) and the references nobody cites, against --references or portable-doc.json's references.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-cite-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Each run starts in `dir`, a temp folder with a .git in it, so the config search stops there.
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

const text = (value) => ({ type: 'text', value });
const cite = (value) => ({ type: 'code', value });
const para = (...content) => ({ type: 'paragraph', content });
const refs = { title: 'References', blocks: ['knuth1984', 'lamport1994', 'unused2001'].map((id) => ({ id, type: 'paragraph', text: id })) };

let n = 0;
/** A temp git root holding papers/ with `docs` ({ name: doc }) and refs.json beside it. */
function folder(docs, extra = {}) {
  const dir = path.join(tmp, `run-${n++}`);
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'papers'));
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, 'papers', name), JSON.stringify(doc));
  for (const [name, data] of Object.entries({ 'refs.json': refs, ...extra })) fs.writeFileSync(path.join(dir, name), JSON.stringify(data));
  return dir;
}

const PAPERS = {
  'a.json': { blocks: [para(text('As '), cite('[@knuth1984, p. 4]'), text(' shows.'))] },
  'b.json': { blocks: [{ type: 'section', blocks: [para(cite('[@knuth1984; @lamprt1994]'))] }] },
};
const WANT = {
  references: 'refs.json',
  cited: [{ key: 'knuth1984', count: 2, docs: ['papers/a.json', 'papers/b.json'] }],
  missing: [{ key: 'lamprt1994', count: 1, docs: ['papers/b.json'], closest: 'lamport1994' }],
  unused: ['unused2001'],
};

test('cite lists each cited key with its count and docs, then missing with the closest key, then unused', async () => {
  const dir = folder(PAPERS);
  const r = await call(dir, ['cite', 'papers', '--references', 'refs.json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'cited:\n  knuth1984  2  papers/a.json, papers/b.json\nmissing:\n  lamprt1994  1  papers/b.json  closest lamport1994\nunused:\n  unused2001\n');
  assert.equal(r.stderr, '');
});

test('--check exits 1 when a citation is missing and 0 when every one has a reference', async () => {
  const dir = folder(PAPERS);
  assert.equal((await call(dir, ['cite', 'papers', '--references', 'refs.json', '--check'])).status, 1);
  const fine = folder({ 'a.json': PAPERS['a.json'] });
  const r = await call(fine, ['cite', 'papers', '--references', 'refs.json', '--check']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^missing:\n {2}none$/m);
});

test('--json gives the three lists, and portable-doc.json names the references doc when no --references is given', async () => {
  const dir = folder(PAPERS);
  const r = await call(dir, ['cite', 'papers', '--references', 'refs.json', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), WANT);
  const configured = folder(PAPERS, { 'portable-doc.json': { references: 'refs.json' } });
  const c = await call(configured, ['cite', 'papers', '--json']);
  assert.equal(c.status, 0, c.stderr);
  assert.deepEqual(JSON.parse(c.stdout), WANT);
});

test('the references doc inside the folder is not read for citations', async () => {
  const dir = folder({ ...PAPERS, 'refs.json': { blocks: [...refs.blocks, para(cite('[@inside2000]'))] } });
  const r = await call(dir, ['cite', 'papers', '--references', 'papers/refs.json', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).missing.map((m) => m.key), ['lamprt1994']);
});

test('without a references doc every cited key is listed, --check is a usage error, and a bad doc exits 2', async () => {
  const dir = folder(PAPERS);
  const r = await call(dir, ['cite', 'papers', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { references: null, cited: [WANT.cited[0], { key: 'lamprt1994', count: 1, docs: ['papers/b.json'] }], missing: [], unused: [] });
  assert.match(r.stderr, /missing and unused not checked/);
  const check = await call(dir, ['cite', 'papers', '--check']);
  assert.equal(check.status, 2);
  assert.match(check.stderr, /--check needs a references doc/);
  fs.writeFileSync(path.join(dir, 'papers', 'bad.json'), '{ "blocks": [ }');
  const bad = await call(dir, ['cite', 'papers', '--references', 'refs.json']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /bad\.json/);
  assert.match(bad.stdout, /knuth1984 {2}2/);
});
