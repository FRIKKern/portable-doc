// SPDX-License-Identifier: Apache-2.0
// publish --readme: a repo's README.md from one doc, links and images fixed for the repo's top, --check for a stale one.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const text = (value, href) => [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const WORDS = 'Type {{ x }} or { } and <script>alert(1)</script> as words';

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

const INTRO = {
  title: 'Harbour',
  blocks: [
    { type: 'paragraph', content: [...text('Read '), ...text('the setup', './setup.json#run'), ...text(' or '), ...text('the site', 'https://example.com/a.json')] },
    { type: 'image', src: './img/a.png', alt: 'A map' },
    { type: 'callout', tone: 'warning', title: 'Mind the tide', content: text('Low water at noon.') },
    { type: 'diagram', source: 'graph TD; A-->B' },
    { type: 'paragraph', content: text(WORDS) },
  ],
};

/** A repo (it holds .git) with docs/intro.json, docs/setup.json and docs/img/a.png, inside a folder of its own. */
function repo() {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-readme-')));
  made.push(top);
  const dir = path.join(top, 'repo');
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'docs', 'img'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'docs', 'intro.json'), JSON.stringify(INTRO));
  fs.writeFileSync(path.join(dir, 'docs', 'setup.json'), JSON.stringify({ title: 'Setup', blocks: [] }));
  fs.writeFileSync(path.join(dir, 'docs', 'img', 'a.png'), png);
  return { top, dir };
}

async function run(args, cwd) {
  const r = { stdout: '', stderr: '' };
  const was = process.cwd();
  process.chdir(cwd);
  try {
    r.status = await main(['publish', ...args], { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
  } finally {
    process.chdir(was);
  }
  return r;
}
const read = (file) => fs.readFileSync(file, 'utf8');

test('publish --readme writes README.md at the repo top with links and images fixed, alerts and mermaid', async () => {
  const { dir } = repo();
  const r = await run(['--readme', 'docs/intro.json'], dir);
  assert.equal(r.status, 0, r.stderr);
  const md = read(path.join(dir, 'README.md'));
  assert.match(md.split('\n')[0], /^<!-- Generated from docs\/intro\.json by portable-doc publish --readme\. .* -->$/);
  assert.match(md, /^# Harbour$/m);
  assert.match(md, /\[the setup\]\(\.\/docs\/setup\.md#run\)/);
  assert.match(md, /!\[A map\]\(\.\/docs\/img\/a\.png\)/);
  assert.match(md, /\(https:\/\/example\.com\/a\.json\)/, 'a full address stays as written');
  assert.match(md, /^> \[!WARNING\]$/m);
  assert.match(md, /^```mermaid\ngraph TD; A-->B\n```$/m);
  // Doc words stay words: no raw tag reaches GitHub, { } are kept as typed.
  assert.doesNotMatch(md, /(?<!\\)<script>/);
  assert.match(md, /\{\{ x \}\} or \{ \}/);
  // The same doc again: unchanged, the same bytes.
  assert.equal((await run(['--readme', 'docs/intro.json'], dir)).status, 0);
  assert.equal(read(path.join(dir, 'README.md')), md);
});

test('a README in a subfolder gets paths from its own folder; -o names it', async () => {
  const { dir } = repo();
  fs.mkdirSync(path.join(dir, 'pkg'));
  const r = await run(['--readme', 'docs/intro.json', '-o', 'pkg/README.md'], dir);
  assert.equal(r.status, 0, r.stderr);
  const md = read(path.join(dir, 'pkg', 'README.md'));
  assert.match(md, /\(\.\.\/docs\/setup\.md#run\)/);
  assert.match(md, /\(\.\.\/docs\/img\/a\.png\)/);
});

test('--check exits 1 once the doc changed, 0 after publishing again, and writes nothing', async () => {
  const { dir } = repo();
  assert.equal((await run(['--readme', 'docs/intro.json'], dir)).status, 0);
  assert.equal((await run(['--readme', 'docs/intro.json', '--check'], dir)).status, 0);
  const before = read(path.join(dir, 'README.md'));
  fs.writeFileSync(path.join(dir, 'docs', 'intro.json'), JSON.stringify({ ...INTRO, blocks: [...INTRO.blocks, { type: 'paragraph', content: text('One more line.') }] }));
  const stale = await run(['--readme', 'docs/intro.json', '--check'], dir);
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /README\.md: stale/);
  assert.equal(read(path.join(dir, 'README.md')), before, '--check writes nothing');
  assert.equal((await run(['--readme', 'docs/intro.json'], dir)).status, 0);
  assert.equal((await run(['--readme', 'docs/intro.json', '--check'], dir)).status, 0);
  // No README yet is stale too.
  fs.rmSync(path.join(dir, 'README.md'));
  assert.equal((await run(['--readme', 'docs/intro.json', '--check'], dir)).status, 1);
});

test('a hand-written README is refused without --force, replaced with it', async () => {
  const { dir } = repo();
  fs.writeFileSync(path.join(dir, 'README.md'), '# My own words\n');
  const r = await run(['--readme', 'docs/intro.json'], dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not written by publish --readme/);
  assert.equal(read(path.join(dir, 'README.md')), '# My own words\n');
  assert.equal((await run(['--readme', 'docs/intro.json', '--force'], dir)).status, 0);
  assert.match(read(path.join(dir, 'README.md')), /^<!-- Generated from docs\/intro\.json/);
});

test('a ../ README or doc outside the repo is refused, --force or not', async () => {
  const { top, dir } = repo();
  fs.writeFileSync(path.join(top, 'outside.json'), JSON.stringify(INTRO));
  for (const args of [['--readme', 'docs/intro.json', '-o', '../README.md', '--force'], ['--readme', '../outside.json']]) {
    const r = await run(args, dir);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /(outside|not a file inside) the repo/);
  }
  assert.equal(fs.existsSync(path.join(top, 'README.md')), false);
  assert.equal(fs.existsSync(path.join(dir, 'README.md')), false);
});

test('a symlink that leads out of the repo is refused, as the README and as the doc', { skip: process.platform === 'win32' }, async () => {
  const { top, dir } = repo();
  fs.writeFileSync(path.join(top, 'theirs.md'), 'not yours\n');
  fs.writeFileSync(path.join(top, 'outside.json'), JSON.stringify(INTRO));
  fs.symlinkSync(path.join(top, 'theirs.md'), path.join(dir, 'README.md'));
  fs.symlinkSync(path.join(top, 'outside.json'), path.join(dir, 'docs', 'linked.json'));
  const out = await run(['--readme', 'docs/intro.json', '--force'], dir);
  assert.equal(out.status, 2, out.stderr);
  assert.equal(read(path.join(top, 'theirs.md')), 'not yours\n');
  const doc = await run(['--readme', 'docs/linked.json', '-o', 'OTHER.md'], dir);
  assert.equal(doc.status, 2, doc.stderr);
  assert.equal(fs.existsSync(path.join(dir, 'OTHER.md')), false);
});

test('--readme takes no folder or site flags, and --check needs --readme', async () => {
  const { dir } = repo();
  assert.equal((await run(['--readme', 'docs/intro.json', 'docs'], dir)).status, 2);
  assert.equal((await run(['--readme', 'docs/intro.json', '--to', 'mkdocs'], dir)).status, 2);
  assert.equal((await run(['docs', '--to', 'mkdocs', '-o', 'site', '--check'], dir)).status, 2);
  assert.equal(fs.existsSync(path.join(dir, 'README.md')), false);
});
