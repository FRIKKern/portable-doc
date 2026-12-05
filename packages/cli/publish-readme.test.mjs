// SPDX-License-Identifier: Apache-2.0
// publish --readme: a repo README.md written from one doc, its relative paths fixed for the README's folder,
// --check for staleness, a hand-written README kept, and no README written outside the repo.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const t = (value, href) => ({ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) });
const INTRO = {
  title: 'Harbour',
  blocks: [
    { type: 'paragraph', content: [t('Set up first', './setup.json#tides'), t(' and keep {x} <script>alert(1)</script> as words.')] },
    { type: 'image', src: './img/a.png', alt: 'A map' },
    { type: 'callout', tone: 'warning', content: [t('Mind the tide.')] },
    { type: 'diagram', source: 'graph TD; A-->B' },
    { type: 'paragraph', content: [t('Away', '../../away.json'), t(' and '), t('the web', 'https://example.com/a.json')] },
  ],
};

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

/** A repo (a folder with .git) holding docs/intro.json and docs/setup.json. */
function repo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-readme-')));
  made.push(dir);
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs/img'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'docs/intro.json'), JSON.stringify(INTRO));
  fs.writeFileSync(path.join(dir, 'docs/setup.json'), JSON.stringify({ title: 'Setup', blocks: [] }));
  return dir;
}

async function run(args, cwd) {
  const r = { stdout: '', stderr: '' };
  const was = process.cwd();
  process.chdir(cwd);
  try {
    r.status = await main(args, { stdout: (s) => void (r.stdout += s), stderr: (s) => void (r.stderr += s), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
  } finally {
    process.chdir(was);
  }
  return r;
}
const readme = (dir) => fs.readFileSync(path.join(dir, 'README.md'), 'utf8');

test('--readme writes README.md at the repo top: paths fixed for it, alerts, mermaid, the title and a generated comment', async () => {
  const dir = repo();
  // Run from docs/: the repo is the folder up that holds .git, and README.md goes there.
  const r = await run(['publish', '--readme', 'intro.json'], path.join(dir, 'docs'));
  assert.equal(r.status, 0, r.stderr);
  const md = readme(dir);
  assert.match(md, /^<!-- Generated from docs\/intro\.json by portable-doc publish --readme; edit that doc, not this file\. -->\n\n# Harbour\n/);
  assert.match(md, /\[Set up first\]\(\.\/docs\/setup\.md#tides\)/);
  assert.match(md, /!\[A map\]\(\.\/docs\/img\/a\.png\)/);
  assert.match(md, /> \[!WARNING\]\n>\n> Mind the tide\./);
  assert.match(md, /```mermaid\ngraph TD; A-->B\n```/);
  // An address out of the repo stays as written and is named; a web address is not touched.
  assert.match(md, /\[Away\]\(\.\.\/\.\.\/away\.json\)/);
  assert.match(md, /\[the web\]\(https:\/\/example\.com\/a\.json\)/);
  assert.match(r.stderr, /\.\.\/\.\.\/away\.json at \/blocks\/4 leads out of the repo; left as written/);
});

test('{ } < > in the doc text stay text: no tag reaches the README', async () => {
  const dir = repo();
  assert.equal((await run(['publish', '--readme', 'docs/intro.json'], dir)).status, 0);
  const md = readme(dir);
  assert.doesNotMatch(md, /(?<!\\)<\/?script>/);
  assert.match(md, /keep \{x\} \\<script>alert\(1\)\\<\/script> as words\./);
});

test('--check exits 1 after the doc changes and 0 once written again; it writes nothing', async () => {
  const dir = repo();
  assert.equal((await run(['publish', '--readme', 'docs/intro.json'], dir)).status, 0);
  let r = await run(['publish', '--readme', 'docs/intro.json', '--check'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /README\.md: up to date with docs\/intro\.json/);
  const was = readme(dir);
  fs.writeFileSync(path.join(dir, 'docs/intro.json'), JSON.stringify({ ...INTRO, title: 'Harbour guide' }));
  r = await run(['publish', '--readme', 'docs/intro.json', '--check'], dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /README\.md: stale; portable-doc publish --readme docs\/intro\.json writes it again/);
  assert.equal(readme(dir), was);
  assert.equal((await run(['publish', '--readme', 'docs/intro.json'], dir)).status, 0);
  assert.equal((await run(['publish', '--readme', 'docs/intro.json', '--check'], dir)).status, 0);
  assert.match(readme(dir), /# Harbour guide/);
});

test('a hand-written README is kept unless --force', async () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'README.md'), '# Mine\n');
  const r = await run(['publish', '--readme', 'docs/intro.json'], dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /README\.md: not written by publish --readme \(no generated comment at its top\); not overwritten \(--force overwrites it\)/);
  assert.equal(readme(dir), '# Mine\n');
  assert.equal((await run(['publish', '--readme', 'docs/intro.json', '--force'], dir)).status, 0);
  assert.match(readme(dir), /^<!-- Generated from docs\/intro\.json/);
});

test('a README outside the repo, by ../ or through a symlink that leads out, is refused and nothing is written', async () => {
  const dir = repo();
  const away = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-readme-away-')));
  made.push(away);
  fs.symlinkSync(away, path.join(dir, 'out'));
  const above = path.join(path.dirname(dir), 'README.md');
  const had = fs.existsSync(above);
  for (const output of ['../README.md', 'out/README.md']) {
    const r = await run(['publish', '--readme', 'docs/intro.json', '-o', output], dir);
    assert.equal(r.status, 2, output);
    assert.match(r.stderr, new RegExp(`-o ${output.replace(/\./g, '\\.')} is not inside the repo`));
  }
  assert.deepEqual(fs.readdirSync(away), []);
  assert.equal(fs.existsSync(above), had);
});
