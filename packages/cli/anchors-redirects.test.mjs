// SPDX-License-Identifier: Apache-2.0
// anchors --since --redirects writes a map from each removed anchor to its one clear new anchor, as JSON or a
// small script that swaps an old #hash on page load; --merge adds to an earlier map.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import vm from 'node:vm';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-anchors-redirects-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git the command spawns: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const heading = (text) => ({ type: 'heading', level: 2, text });
const para = (id, text) => ({ id, type: 'paragraph', text });
const GUIDE = { title: 'Guide', blocks: [heading('Guide'), heading('Install'), para('p1', 'Run npm install.'), para('step1', 'First.')] };
const put = (dir, name, doc) => fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);

let n = 0;
/** A fresh repository with docs/guide.json committed, then renamed Install to Installation in the working tree. */
function repo() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  const git = (...args) => execFileSync('git', ['-C', dir, ...args]);
  git('init', '-q');
  put(dir, 'docs/guide.json', GUIDE);
  git('add', '.');
  git('commit', '-q', '-m', 'Add the guide');
  put(dir, 'docs/guide.json', { ...GUIDE, blocks: [heading('Guide'), heading('Installation'), para('p1', 'Run npm install.'), para('step1', 'First.')] });
  return { dir, git };
}

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

/** Run a redirects script on a page at `pathname` with `hash`: the hash after it ran. */
function load(script, pathname, hash) {
  const location = { pathname, hash };
  const history = { state: null, replaceState: (state, title, url) => void (location.hash = url) };
  vm.runInNewContext(script, { location, history });
  return location.hash;
}

test('--redirects writes { doc, from, to } for a renamed heading, and --since stays as it was on stdout', async () => {
  const { dir } = repo();
  const map = path.join(tmp, `map-${n}.json`);
  const r = await call(['anchors', path.join(dir, 'docs'), '--since', 'HEAD', '--redirects', map]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /guide\.json: #install removed \(was "Install"\), likely now #installation\n/);
  assert.deepEqual(JSON.parse(fs.readFileSync(map, 'utf8')), [{ doc: 'docs/guide.json', from: 'install', to: 'installation' }]);
});

test('--redirects-format js writes a small script that swaps #install for #installation on that page only', async () => {
  const { dir } = repo();
  const file = path.join(tmp, `redirects-${n}.js`);
  const r = await call(['anchors', path.join(dir, 'docs'), '--since', 'HEAD', '--redirects', file, '--redirects-format', 'js']);
  assert.equal(r.status, 0, r.stderr);
  const script = fs.readFileSync(file, 'utf8');
  assert.ok(script.length - JSON.stringify([{ doc: 'docs/guide.json', from: 'install', to: 'installation' }]).length < 1024, `${script.length} bytes`);
  assert.doesNotMatch(script, /\beval\b|Function\(|fetch|XMLHttpRequest|import\(/);
  assert.equal(load(script, '/docs/guide.html', '#install'), '#installation');
  assert.equal(load(script, '/guide/', '#install'), '#installation');
  assert.equal(load(script, '/docs/guide', '#p1'), '#p1');
  assert.equal(load(script, '/docs/other.html', '#install'), '#install');
});

test('--merge keeps an earlier entry and leads one that pointed at a now-removed anchor on to its new one', async () => {
  const { dir } = repo();
  const map = path.join(tmp, `merge-${n}.json`);
  fs.writeFileSync(map, JSON.stringify([{ doc: 'docs/tides.json', from: 'noon', to: 'midday' }, { doc: 'docs/guide.json', from: 'setup', to: 'install' }]));
  const r = await call(['anchors', path.join(dir, 'docs'), '--since', 'HEAD', '--redirects', map, '--merge']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(map, 'utf8')), [
    { doc: 'docs/tides.json', from: 'noon', to: 'midday' },
    { doc: 'docs/guide.json', from: 'setup', to: 'installation' },
    { doc: 'docs/guide.json', from: 'install', to: 'installation' },
  ]);
  // A js map is read back for --merge too (here written out as JSON), and without --merge the file is replaced.
  const js = path.join(tmp, `merge-${n}.js`);
  assert.equal((await call(['anchors', path.join(dir, 'docs'), '--since', 'HEAD', '--redirects', js, '--redirects-format', 'js'])).status, 0);
  assert.equal((await call(['anchors', path.join(dir, 'docs'), '--since', 'HEAD', '--redirects', js, '--merge'])).status, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(js, 'utf8')), [{ doc: 'docs/guide.json', from: 'install', to: 'installation' }]);
  assert.equal((await call(['anchors', path.join(dir, 'docs'), '--since', 'HEAD', '--redirects', map])).status, 0);
  assert.equal(JSON.parse(fs.readFileSync(map, 'utf8')).length, 1);
  const bad = path.join(tmp, `bad-${n}.json`);
  fs.writeFileSync(bad, '{"not": "a map"}');
  const refused = await call(['anchors', path.join(dir, 'docs'), '--since', 'HEAD', '--redirects', bad, '--merge']);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /not a redirects map, so --merge cannot add to it/);
  assert.equal(fs.readFileSync(bad, 'utf8'), '{"not": "a map"}');
});

test('an anchor with two equally likely new ones is named on stderr and left out of the map', async () => {
  const { dir } = repo();
  put(dir, 'docs/guide.json', { ...GUIDE, blocks: [heading('Guide'), heading('Installation'), para('p1', 'Run npm install.'), para('step2', 'First.'), para('step3', 'Then.')] });
  const map = path.join(tmp, `tied-${n}.json`);
  const r = await call(['anchors', path.join(dir, 'docs'), '--since', 'HEAD', '--redirects', map]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /guide\.json: #step1 has no one clear new anchor \(#step2 or #step3\), left out of the redirects\n/);
  assert.deepEqual(JSON.parse(fs.readFileSync(map, 'utf8')), [{ doc: 'docs/guide.json', from: 'install', to: 'installation' }]);
});

test('--redirects needs --since, and --merge and --redirects-format need --redirects', async () => {
  const { dir } = repo();
  const doc = path.join(dir, 'docs', 'guide.json');
  for (const [args, words] of [
    [['--redirects', 'm.json'], /--redirects goes with --since/],
    [['--since', 'HEAD', '--merge'], /--merge goes with --redirects/],
    [['--since', 'HEAD', '--redirects', 'm.json', '--redirects-format', 'html'], /--redirects-format takes json or js, not html/],
  ]) {
    const r = await call(['anchors', doc, ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, words);
  }
});
