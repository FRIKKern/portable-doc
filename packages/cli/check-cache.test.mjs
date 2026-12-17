// SPDX-License-Identifier: Apache-2.0
// check --cache over 50 docs: a rerun checks no doc and prints what a full run prints; an edited doc is
// the only one checked again; a changed portable-doc.json checks every doc again; a heading another doc
// links to, renamed, checks every doc's links again; a corrupt cache is ignored with one line. Docs
// checked are counted through a spy on each check. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { RUN } from './commands/check.js';
import { main } from './index.js';

// Each check run, as "check file".
const calls = [];
for (const check of Object.keys(RUN)) {
  const real = RUN[check];
  RUN[check] = (file, ...rest) => {
    calls.push(`${check} ${path.basename(file)}`);
    return real(file, ...rest);
  };
}

async function call(dir, args) {
  calls.length = 0;
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  r.calls = [...calls];
  r.count = (check) => r.calls.filter((c) => c.startsWith(`${check} `)).length;
  return r;
}

const name = (i) => `d${String(i).padStart(2, '0')}.json`;
// Every tenth doc has a repeated word; d01 links to d00's Install heading.
function docOf(i, heading = 'Install', title = `Doc ${i}`) {
  const blocks = [{ type: 'heading', level: 2, text: heading }, { type: 'paragraph', text: i % 10 === 0 ? 'Moor the the boat.' : `Note ${i} on the tide.` }];
  if (i === 1) blocks.push({ type: 'paragraph', content: [{ type: 'text', value: 'See the install', marks: [{ type: 'link', href: './d00.json#install' }] }] });
  return { title, blocks };
}

test('check --cache checks again only what changed and prints what a full run prints', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-')));
  const put = (i, heading, title) => fs.writeFileSync(path.join(dir, 'docs', name(i)), JSON.stringify(docOf(i, heading, title)));
  const cacheFile = path.join(dir, '.portable-doc-cache.json');
  try {
    fs.mkdirSync(path.join(dir, '.git'));
    fs.mkdirSync(path.join(dir, 'docs'));
    for (let i = 0; i < 50; i += 1) put(i);
    const fullRun = async () => (await call(dir, ['check', 'docs'])).stdout;

    let full = await fullRun();
    assert.match(full, /^docs\/d10\.json: lint repeated-word /m);
    let r = await call(dir, ['check', 'docs', '--cache']);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.equal(r.stdout, full);
    assert.equal(r.count('validate'), 50);
    assert.ok(fs.existsSync(cacheFile), 'the first run writes the cache');

    // Nothing changed: no doc is checked, the same problems are printed.
    r = await call(dir, ['check', 'docs', '--cache']);
    assert.deepEqual(r.calls, []);
    assert.equal(r.stdout, full);
    assert.equal(r.stderr, '');
    assert.equal(r.status, 1);

    // One doc edited, its anchors the same: only it is checked.
    put(5, 'Install', 'Doc five');
    r = await call(dir, ['check', 'docs', '--cache']);
    assert.deepEqual(r.calls, ['validate d05.json', 'lint d05.json', 'links d05.json']);
    assert.equal(r.stdout, await fullRun());

    // portable-doc.json changed: every doc is checked again, then none.
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { maxWords: 100 } }));
    r = await call(dir, ['check', 'docs', '--cache']);
    assert.equal(r.count('validate'), 50);
    assert.equal(r.count('lint'), 50);
    assert.equal(r.stdout, await fullRun());
    assert.deepEqual((await call(dir, ['check', 'docs', '--cache'])).calls, []);

    // The heading d01 links to renamed: d00 is checked again, and every doc's links.
    put(0, 'Setup');
    r = await call(dir, ['check', 'docs', '--cache']);
    assert.equal(r.count('validate'), 1);
    assert.equal(r.count('links'), 50);
    assert.match(r.stdout, /^docs\/d01\.json: links missing at /m);
    full = await fullRun();
    assert.equal(r.stdout, full);

    // A corrupt cache is ignored with one line, and every doc checked.
    fs.writeFileSync(cacheFile, '{ not json');
    r = await call(dir, ['check', 'docs', '--cache']);
    assert.match(r.stderr, /^[^\n]*\.portable-doc-cache\.json: is not a cache check can read; checking every doc\n$/);
    assert.equal(r.count('validate'), 50);
    assert.equal(r.stdout, full);
    assert.deepEqual((await call(dir, ['check', 'docs', '--cache'])).calls, []);

    // --cache-file keeps it elsewhere, and goes only with --cache.
    r = await call(dir, ['check', 'docs', '--cache', '--cache-file', 'ci-cache.json']);
    assert.equal(r.count('validate'), 50);
    assert.ok(fs.existsSync(path.join(dir, 'ci-cache.json')));
    assert.equal((await call(dir, ['check', 'docs', '--cache-file', 'ci-cache.json'])).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('check --cache never writes through a .portable-doc-cache.json that is a symlink (a repo can hold one)', { skip: process.platform === 'win32' }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-link-')));
  const away = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-away-')));
  try {
    fs.mkdirSync(path.join(dir, '.git'));
    fs.mkdirSync(path.join(dir, 'docs'));
    fs.writeFileSync(path.join(dir, 'docs', name(1)), JSON.stringify(docOf(2)));
    fs.writeFileSync(path.join(away, 'victim.txt'), 'KEEP');
    fs.symlinkSync(path.join(away, 'victim.txt'), path.join(dir, '.portable-doc-cache.json'));
    const r = await call(dir, ['check', 'docs', '--cache']);
    assert.equal(fs.readFileSync(path.join(away, 'victim.txt'), 'utf8'), 'KEEP');
    assert.equal(fs.lstatSync(path.join(dir, '.portable-doc-cache.json')).isSymbolicLink(), true);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /\.portable-doc-cache\.json: .*not written through/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(away, { recursive: true, force: true });
  }
});

test('check --cache reports deeply nested JSON like an uncached check', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-deep-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const deep = '['.repeat(12_000) + '0' + ']'.repeat(12_000);
  fs.writeFileSync(path.join(dir, 'deep.json'), `{"blocks":[{"type":"paragraph","text":"Hello.","extra":${deep}}]}`);
  const plain = await call(dir, ['check', '--no-config', '--json', 'deep.json']);
  assert.equal(plain.status, 1, plain.stderr);
  assert.ok(JSON.parse(plain.stdout).some((p) => p.rule === 'too_deep'));
  const cached = await call(dir, ['check', '--no-config', '--json', '--cache', 'deep.json']);
  assert.deepEqual([cached.status, cached.stdout, cached.stderr], [1, plain.stdout, '']);
});

test('check --cache-file refuses to replace a file given as a doc', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-cache-doc-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const doc = path.join(dir, 'doc.json');
  const content = JSON.stringify(docOf(1));
  fs.writeFileSync(doc, content);
  const r = await call(dir, ['check', 'doc.json', '--cache', '--cache-file', './doc.json']);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /--cache-file would overwrite an input/);
  assert.equal(fs.readFileSync(doc, 'utf8'), content);
});
