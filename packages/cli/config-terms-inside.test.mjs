// SPDX-License-Identifier: Apache-2.0
// lint.terms names a file under the repo: an absolute path, ../ out of the repo, a symlink out, a FIFO or a file
// over the cap is refused with why, and the refusal never echoes the file's text.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { MAX_TERMS_BYTES } from './config.js';

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Send an e-mail.' }] }] };
const SECRET = { 'SECRET-OUTSIDE-WORD': 'leaked' };

// top/outside.json lies outside the repo top/repo (which holds .git), as does top/plain.txt.
function repo(terms) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'config-terms-')));
  made.push(top);
  const dir = path.join(top, 'repo');
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  fs.writeFileSync(path.join(top, 'outside.json'), JSON.stringify(SECRET));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc));
  fs.writeFileSync(path.join(dir, 'terms.json'), JSON.stringify({ 'e-mail': 'email' }));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { terms: typeof terms === 'function' ? terms(top) : terms } }));
  return { top, dir };
}

async function lint(dir) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(['lint', 'doc.json'], io);
  } catch (error) {
    r.status = 'threw';
    r.stderr += String(error?.message);
  } finally {
    process.chdir(back);
  }
  return r;
}

const refused = (r, why) => {
  assert.notEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stderr, new RegExp(`lint\\.terms file .* cannot be read as JSON \\(${why}\\)`), r.stderr);
  assert.doesNotMatch(r.stdout + r.stderr, /SECRET|leaked/);
};

test('a terms file inside the repo is read', async () => {
  const { dir } = repo('terms.json');
  const r = await lint(dir);
  assert.match(r.stdout, /"e-mail" is not the word the team uses; write "email"/, r.stderr);
});

test('an absolute path, ../ out of the repo and a symlink out of it are refused, not read', async () => {
  refused(await lint(repo((top) => path.join(top, 'outside.json')).dir), 'it is not under the repo');
  refused(await lint(repo('../outside.json').dir), 'it is not under the repo');
  if (process.platform !== 'win32') {
    const { top, dir } = repo('link.json');
    fs.symlinkSync(path.join(top, 'outside.json'), path.join(dir, 'link.json'));
    refused(await lint(dir), 'it is not under the repo');
    const zero = repo('zero.json');
    fs.symlinkSync('/dev/zero', path.join(zero.dir, 'zero.json'));
    refused(await lint(zero.dir), 'it is not under the repo');
  }
});

test('a huge terms file and a FIFO are refused; a file that is not JSON is named so without its text', async () => {
  const big = repo('big.json');
  fs.writeFileSync(path.join(big.dir, 'big.json'), `{"a":"${'x'.repeat(MAX_TERMS_BYTES)}"}`);
  refused(await lint(big.dir), 'it is too big');
  const bad = repo('bad.json');
  fs.writeFileSync(path.join(bad.dir, 'bad.json'), 'SECRET-OUTSIDE-WORD is not JSON');
  refused(await lint(bad.dir), 'it is not valid JSON');
  if (process.platform !== 'win32') {
    const fifo = repo('pipe.json');
    if (spawnSync('mkfifo', [path.join(fifo.dir, 'pipe.json')]).status === 0) refused(await lint(fifo.dir), 'it is not a plain file');
  }
});
