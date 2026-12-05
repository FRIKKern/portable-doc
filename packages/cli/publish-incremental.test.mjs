// SPDX-License-Identifier: Apache-2.0
// publish --incremental: only the pages whose doc, or a doc it links to, changed are rendered again, and the
// site it leaves is the one a full publish writes, byte for byte.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

const para = (id, value, href) => ({ id, type: 'paragraph', content: [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }] });

// Four synthetic docs: berths links to a heading of tides; two carry a tag, so --tag-pages adds tags/sea and tags/index.
function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-incremental-')));
  made.push(dir);
  fs.mkdirSync(path.join(dir, 'src'));
  put(dir, 'setup', { title: 'Setup', meta: { tags: ['sea'] }, blocks: [para('p', 'Bring a rope.')] });
  put(dir, 'tides', { title: 'Tides', meta: { tags: ['sea'] }, blocks: [{ id: 'hw', type: 'heading', level: 2, content: [{ type: 'text', value: 'High water' }] }, para('p', 'Twice a day.')] });
  put(dir, 'berths', { title: 'Berths', blocks: [para('p', 'See high water', './tides.json#high-water')] });
  put(dir, 'fuel', { title: 'Fuel', blocks: [para('p', 'Diesel on the north quay.')] });
  return dir;
}
const put = (dir, name, doc) => fs.writeFileSync(path.join(dir, 'src', `${name}.json`), JSON.stringify(doc));
const edit = (dir, name, change) => put(dir, name, change(JSON.parse(fs.readFileSync(path.join(dir, 'src', `${name}.json`), 'utf8'))));

async function publish(dir, out, ...more) {
  const r = { stdout: '', stderr: '' };
  const was = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(['publish', 'src', '--to', 'mkdocs', '-o', out, '--tag-pages', ...more], { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
  } finally {
    process.chdir(was);
  }
  assert.equal(r.status, 0, r.stderr);
  return r;
}

// Every file of a site folder but publish's own record, path -> bytes.
function tree(at, rel = '') {
  const out = {};
  for (const e of fs.readdirSync(path.join(at, rel), { withFileTypes: true })) {
    const name = path.posix.join(rel, e.name);
    if (e.isDirectory()) Object.assign(out, tree(at, name));
    else if (name !== '.portable-doc-publish') out[name] = fs.readFileSync(path.join(at, name)).toString('base64');
  }
  return out;
}

// After an --incremental publish into `site`, a full publish of the same docs into a fresh folder writes the same files.
async function sameAsFull(dir, site, ...more) {
  const full = `full-${made.length}-${Math.random().toString(36).slice(2)}`;
  await publish(dir, full, ...more);
  assert.deepEqual(tree(path.join(dir, site)), tree(path.join(dir, full)));
}

const counts = (r) => /(\d+) pages? rendered, (\d+) skipped/.exec(r.stderr)?.slice(1).map(Number);

test('an edit to one doc renders that page and the tag pages again, skips the rest, and leaves what a full publish writes', async () => {
  const dir = folder();
  await publish(dir, 'site');
  assert.deepEqual(counts(await publish(dir, 'site', '--incremental')), [2, 4], 'nothing changed: only tags/sea and tags/index');
  edit(dir, 'fuel', (doc) => ((doc.blocks[0].content[0].value = 'Diesel and petrol on the north quay.'), doc));
  const r = await publish(dir, 'site', '--incremental');
  assert.deepEqual(counts(r), [3, 3], r.stderr);
  assert.match(fs.readFileSync(path.join(dir, 'site/docs/fuel.md'), 'utf8'), /Diesel and petrol/);
  await sameAsFull(dir, 'site');
});

test('renaming a heading another doc links to renders the linking doc again too', async () => {
  const dir = folder();
  await publish(dir, 'site');
  edit(dir, 'tides', (doc) => ((doc.blocks[0].content[0].value = 'High tide'), doc));
  const r = await publish(dir, 'site', '--incremental');
  assert.deepEqual(counts(r), [4, 2], `tides, berths and the two tag pages: ${r.stderr}`);
  await sameAsFull(dir, 'site');
});

test('a changed publish option renders every page again', async () => {
  const dir = folder();
  await publish(dir, 'site');
  const more = ['--sitemap', '--base-url', 'https://docs.example.org/'];
  assert.deepEqual(counts(await publish(dir, 'site', '--incremental', ...more)), [6, 0]);
  assert.deepEqual(counts(await publish(dir, 'site', '--incremental', ...more)), [2, 4], 'the same option again keeps the pages');
  await sameAsFull(dir, 'site', ...more);
});

test('a page edited by hand since is rendered again, and --incremental does not go with --watch', async () => {
  const dir = folder();
  await publish(dir, 'site');
  fs.appendFileSync(path.join(dir, 'site/docs/setup.md'), 'by hand\n');
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  assert.equal(await main(['publish', path.join(dir, 'src'), '--to', 'mkdocs', '-o', path.join(dir, 'site'), '--tag-pages', '--incremental'], io), 1, 'the hand edit is in the way, as on a full publish');
  assert.match(r.stderr, /setup\.md: publish did not write it/);
  assert.equal(await main(['publish', path.join(dir, 'src'), '--to', 'mkdocs', '-o', path.join(dir, 'site'), '--incremental', '--watch'], io), 2);
});

test('a record whose paths leave the site folder or the docs folder is not followed: nothing is written or read outside', async () => {
  const dir = folder();
  await publish(dir, 'site');
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'SECRET outside the docs folder');
  fs.mkdirSync(path.join(dir, 'away'));
  fs.symlinkSync(path.join(dir, 'away'), path.join(dir, 'site', 'docs', 'out'), 'dir');
  const at = path.join(dir, 'site', '.portable-doc-publish');
  const record = JSON.parse(fs.readFileSync(at, 'utf8'));
  const page = record.pages.fuel;
  assert.ok(page, Object.keys(record.pages).join(' '));
  // Read outside: the page's file "copied" from ../secret.txt. Write outside: a page file at ../victim.md, and one
  // inside by text but through a symlinked folder, both copied from a doc of the folder.
  // Inside both folders but not the page's to say: a file of the docs folder the doc does not show, copied to a
  // workflow or a page path, and a site path under a dot folder.
  fs.writeFileSync(path.join(dir, 'src', 'payload.png'), 'not shown by any doc');
  page.files = [['docs/fuel.md', '../secret.txt'], ['../victim.md', 'fuel.json'], ['docs/out/victim.md', 'fuel.json'], ['.github/workflows/x.yml', 'fuel.json'], ['docs/leak.png', 'payload.png']];
  fs.writeFileSync(at, JSON.stringify(record));
  const r = await publish(dir, 'site', '--incremental', '--force');
  assert.equal(fs.existsSync(path.join(dir, 'victim.md')), false, r.stderr);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'away')), [], r.stderr);
  assert.equal(fs.existsSync(path.join(dir, 'site/.github')), false, r.stderr);
  assert.equal(fs.existsSync(path.join(dir, 'site/docs/leak.png')), false, r.stderr);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'site/docs/fuel.md'), 'utf8'), /SECRET/);
  assert.match(fs.readFileSync(path.join(dir, 'site/docs/fuel.md'), 'utf8'), /Diesel on the north quay/, 'the page rendered again');
});
