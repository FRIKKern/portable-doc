// SPDX-License-Identifier: Apache-2.0
// portable-doc versions: with versions [v1, v2], a v1 link into v2 is a problem and one into latest/ is not,
// a v1 page v2 lacks is missing unless a v2 doc's meta.aliases names it or it has meta.removed, --check
// exits 1, publish --latest writes latest/ as v2's pages and leads v1's pages with a callout to v2, and a
// version folder that is not there is a config error.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-versions-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const t = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'paragraph', content: [{ type: 'link', href, children: [t(words)] }] });
const doc = (title, more = [], meta) => ({ title, ...(meta ? { meta } : {}), blocks: [{ type: 'heading', level: 1, text: title }, { type: 'paragraph', text: `${title} words.` }, ...more] });
const DOCS = {
  'v1/setup.json': doc('Setup'),
  'v1/guide.json': doc('Guide', [link('../v2/setup.json', 'the new setup'), link('../latest/setup.json', 'the latest setup')]),
  'v1/legacy.json': doc('Legacy'),
  'v1/renamed.json': doc('Renamed'),
  'v1/gone.json': doc('Gone', [], { removed: true }),
  'v2/setup.json': doc('Setup'),
  'v2/guide.json': doc('Guide', [link('./setup.json', 'setup')]),
  'v2/fresh.json': doc('Fresh', [], { aliases: ['renamed.json'] }),
};

/** A folder holding DOCS and a portable-doc.json with `versions`. */
function folder(name, versions = { folders: ['v1', 'v2'] }) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ versions }));
  for (const [rel, d] of Object.entries(DOCS)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), JSON.stringify(d));
  }
  return dir;
}

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (x) => void (r.stdout += x), stderr: (x) => void (r.stderr += x), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('a link into another version is a problem, one into latest/ is not; a page v2 lacks is missing unless aliased or removed', async () => {
  const dir = folder('report');
  const r = await call(['versions', dir, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.latest, 'latest');
  assert.equal(out.problems, 2);
  const [v1, v2] = out.versions;
  assert.deepEqual(v1.links.map((l) => [l.doc, l.href, l.to]), [['v1/guide.json', '../v2/setup.json', 'v2']]);
  assert.deepEqual(v1.missing, ['v1/legacy.json']);
  assert.deepEqual(v1.removed, ['v1/gone.json']);
  assert.deepEqual([v2.docs, v2.links, v2.missing, v2.removed], [3, [], [], []]);
  const text = await call(['versions', dir]);
  assert.match(text.stdout, /^v1: 5 docs, 1 link to another version, 1 missing from v2, 1 removed$/m);
  assert.match(text.stdout, /v1\/legacy\.json.*not in .*v2/);
});

test('--check exits 1 on a problem and 0 once there is none', async () => {
  const dir = folder('check');
  assert.equal((await call(['versions', dir, '--check'])).status, 1);
  fs.writeFileSync(path.join(dir, 'v1/guide.json'), JSON.stringify(doc('Guide', [link('../latest/setup.json', 'the latest setup')])));
  fs.writeFileSync(path.join(dir, 'v1/legacy.json'), JSON.stringify(doc('Legacy', [], { removed: true })));
  const r = await call(['versions', dir, '--check']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('publish --latest writes latest/ as a copy of v2 and leads each v1 page v2 has with a callout to it', async () => {
  const dir = folder('publish');
  const site = path.join(tmp, 'site');
  const r = await call(['publish', dir, '--to', 'mkdocs', '-o', site, '--latest']);
  assert.equal(r.status, 0, r.stderr);
  const page = (rel) => fs.readFileSync(path.join(site, 'docs', rel), 'utf8');
  for (const name of ['setup', 'guide', 'fresh']) assert.equal(page(`latest/${name}.md`), page(`v2/${name}.md`), name);
  assert.match(page('v1/setup.md'), /!!! warning[\s\S]*This page is for v1\. \[Read it for v2\]\(\.\.\/v2\/setup\.md\)[\s\S]*# Setup/);
  assert.match(page('v1/renamed.md'), /\[Read it for v2\]\(\.\.\/v2\/fresh\.md\)/);
  assert.doesNotMatch(page('v1/legacy.md'), /This page is for/);
  assert.doesNotMatch(page('v2/setup.md'), /This page is for/);
  const plain = path.join(tmp, 'plain');
  assert.equal((await call(['publish', dir, '--to', 'mkdocs', '-o', plain])).status, 0);
  assert.ok(!fs.existsSync(path.join(plain, 'docs/latest')));
  assert.doesNotMatch(fs.readFileSync(path.join(plain, 'docs/v1/setup.md'), 'utf8'), /This page is for/);
});

test('a version folder that is not there is a config error', async () => {
  const dir = folder('unknown', { folders: ['v1', 'v3'] });
  const r = await call(['versions', dir]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /versions\.folders names .*v3.*not a folder/);
  assert.equal((await call(['publish', dir, '--to', 'mkdocs', '-o', path.join(tmp, 'never'), '--latest'])).status, 2);
  assert.equal((await call(['config', '--check', dir])).status, 1);
});
