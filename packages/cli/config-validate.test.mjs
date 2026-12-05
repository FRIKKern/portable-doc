// SPDX-License-Identifier: Apache-2.0
// portable-doc config --validate: every problem of portable-doc.json and its extends chain, each at its line
// and column with the closest known key; other commands still stop at the first problem.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const made = [];
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

/** A temp git root holding `files`, each name to its text; its real path. */
function repo(files) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'config-validate-')));
  made.push(dir);
  fs.mkdirSync(path.join(dir, '.git'));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

/** main(args) run from `dir`. */
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

// Three problems: a mistyped top-level key, a wrong type and an unknown rule; JSONC, so a comment shifts nothing.
const BROKEN = `{
  // the team's settings
  "lnit": {},
  "lint": {
    "maxWords": "many",
    "severity": { "heading-jupm": "error" }
  }
}
`;

test('--validate lists every problem at its line and column, with the closest known key', async () => {
  const dir = repo({ 'portable-doc.json': BROKEN });
  const r = await call(dir, ['config', '--validate']);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stderr.trim().split('\n');
  assert.equal(lines.length, 4, r.stderr);
  assert.match(lines[0], /^portable-doc\.json:3:3: unknown key "lnit".*; did you mean "lint"\?$/);
  assert.match(lines[1], /^portable-doc\.json:5:5: "lint\.maxWords" must be a whole number from 20$/);
  assert.match(lines[2], /^portable-doc\.json:6:19: unknown rule "heading-jupm" in lint\.severity.*; did you mean "heading-jump"\?$/);
  assert.equal(lines[3], '3 problems in portable-doc.json');

  const json = await call(dir, ['config', '--validate', '--json']);
  assert.equal(json.status, 1);
  const out = JSON.parse(json.stdout);
  assert.equal(out.file, 'portable-doc.json');
  assert.equal(out.valid, false);
  assert.deepEqual(out.problems.map((p) => [p.key, p.line, p.column, p.near]), [
    ['lnit', 3, 3, 'lint'],
    ['lint.maxWords', 5, 5, null],
    ['lint.severity.heading-jupm', 6, 19, 'heading-jump'],
  ]);
});

test("a problem in a file the extends chain reaches names that file", async () => {
  const dir = repo({
    'shared/docs.json': '{\n  "extends": "strict",\n  "format": { "canonicl": true }\n}\n',
    'portable-doc.json': '{ "extends": "./shared/docs.json", "exclude": ["drafts/**"] }\n',
  });
  const r = await call(dir, ['config', '--validate', '--json']);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).problems, [
    { file: 'shared/docs.json', line: 3, column: 15, key: 'format.canonicl', message: 'unknown key "format.canonicl"; the format keys: canonical', near: 'canonical' },
  ]);
  const missing = repo({ 'portable-doc.json': '{ "extends": "./gone.json" }' });
  const gone = JSON.parse((await call(missing, ['config', '--validate', '--json'])).stdout).problems;
  assert.deepEqual(gone.map((p) => [p.file, p.key, p.line, p.column]), [['portable-doc.json', 'extends', 1, 3]]);
  assert.match(gone[0].message, /extends "?\.\/gone\.json"? is not a file/);
});

test('a valid config, and a folder with none, exit 0', async () => {
  const dir = repo({ 'portable-doc.json': '{ "extends": "strict", "lint": { "maxWords": 150 } }' });
  const r = await call(dir, ['config', '--validate']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'portable-doc.json is valid\n');
  const json = await call(dir, ['config', '--validate', '--json']);
  assert.deepEqual(JSON.parse(json.stdout), { file: 'portable-doc.json', valid: true, problems: [] });
  const none = repo({});
  assert.equal((await call(none, ['config', '--validate'])).status, 0);
  assert.equal((await call(dir, ['config', '--validate', '--key', 'lint.maxWords'])).status, 2);
});

test('other commands still stop at the first problem', async () => {
  const dir = repo({ 'portable-doc.json': BROKEN });
  const r = await call(dir, ['config', '--check']);
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim().split('\n').length, 1, r.stderr);
  assert.match(r.stderr, /unknown key "lnit"/);
  assert.doesNotMatch(r.stderr, /maxWords|heading-jupm/);
});
