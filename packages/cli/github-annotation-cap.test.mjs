// SPDX-License-Identifier: Apache-2.0
// check --github stays within GitHub's annotation limits: GitHub shows at most 10 error and 10 warning
// annotations per step and drops the rest unseen, so check annotates the first 10 of each by file and
// line, then one ::notice counts the rest, which follow as plain lines; the exit code counts them all.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'github-annotation-cap-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args, env = {}) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, env };
  r.status = await main(args, io);
  return r;
}

const linked = (n) => ({ type: 'paragraph', content: [{ type: 'text', value: `the guide ${n}`, marks: [{ type: 'link', href: `./missing-${n}.json` }] }] });

// Five docs, each with five unknown blocks (a validate error each) between three dead links (a links
// warning each): 25 errors and 15 warnings. Each block on its own lines, so file and line order is
// file, then block; the checks find them check by check, in another order.
const dir = path.join(tmp, 'docs');
fs.mkdirSync(dir);
const expected = []; // [file, block, kind] in file and line order
for (let f = 1; f <= 5; f += 1) {
  const file = path.join(dir, `doc-${f}.json`);
  const blocks = [];
  for (let b = 0; b < 8; b += 1) {
    const error = b % 2 === 0 || b === 7;
    blocks.push(error ? { type: 'nope' } : linked(`${f}-${b}`));
    expected.push([file, b, error ? 'error' : 'warning']);
  }
  fs.writeFileSync(file, `${JSON.stringify({ blocks }, null, 2)}\n`);
}
assert.equal(expected.filter((e) => e[2] === 'error').length, 25);

const annotated = (out) =>
  out
    .split('\n')
    .filter((l) => /^::(error|warning) /.test(l))
    .map((l) => {
      const [, kind, file, block] = /^::(error|warning) file=([^,]+),title=[^:]+::\/blocks\/(\d+)/.exec(l);
      return [file.replaceAll('%3A', ':').replaceAll('%2C', ','), Number(block), kind];
    });

/** The first `cap` errors and `cap` warnings of `expected`, in its order. */
function firstOf(cap) {
  const seen = { error: 0, warning: 0 };
  return expected.filter((e) => (seen[e[2]] += 1) <= cap);
}

test('check --github annotates 10 errors and 10 warnings by file and line, then one notice counting the rest', async () => {
  const r = await call(['check', '--github', '--no-config', dir]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, '');
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.filter((l) => l.startsWith('::error ')).length, 10);
  assert.equal(lines.filter((l) => l.startsWith('::warning ')).length, 10);
  assert.deepEqual(annotated(r.stdout), firstOf(10));
  const notices = lines.filter((l) => l.startsWith('::notice '));
  assert.deepEqual(notices, [
    '::notice title=check::15 errors and 5 warnings more, past the 10 of each annotated; listed in the lines below',
    '::notice title=check::validate: 25 problems; lint: 0 problems; links: 15 problems',
  ]);
  // After the first notice, a plain line for each of the 20 left, in the same order, then the counts.
  const rest = lines.slice(lines.indexOf(notices[0]) + 1, -1);
  assert.equal(rest.length, 20);
  assert.ok(rest.every((l) => !l.startsWith('::')), rest.join('\n'));
  assert.equal(lines.indexOf(notices[0]), 20);
  const leftOver = expected.filter((e) => !firstOf(10).includes(e));
  assert.deepEqual(rest.map((l) => [l.slice(0, l.indexOf(': ')), Number(/at \/blocks\/(\d+)/.exec(l)[1])]), leftOver.map(([file, block]) => [file, block]));
});

test('--annotation-limit 5 halves the annotations; the exit code still counts every problem', async () => {
  const r = await call(['check', '--github', '--no-config', '--annotation-limit', '5', dir]);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(annotated(r.stdout), firstOf(5));
  assert.match(r.stdout, /^::notice title=check::20 errors and 10 warnings more, past the 5 of each annotated; listed in the lines below$/m);
});

test('the order is the same on two runs, and a job summary is named when GitHub sets one', async () => {
  const one = await call(['check', '--github', '--no-config', dir]);
  const two = await call(['check', '--github', '--no-config', dir]);
  assert.equal(one.stdout, two.stdout);
  const summary = path.join(tmp, 'summary.md');
  const r = await call(['check', '--github', '--no-config', dir], { GITHUB_STEP_SUMMARY: summary });
  assert.match(r.stdout, /^::notice title=check::15 errors and 5 warnings more, past the 10 of each annotated; listed in the lines below and counted in the job summary$/m);
  assert.match(fs.readFileSync(summary, 'utf8'), /\| validate \| 25 \|/);
});

test('--annotation-limit is a usage error without --github', async () => {
  const r = await call(['check', '--no-config', '--annotation-limit', '5', dir]);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /--annotation-limit goes with --github/);
});
