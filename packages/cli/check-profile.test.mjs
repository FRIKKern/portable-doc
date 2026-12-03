// SPDX-License-Identifier: Apache-2.0
// check --profile: after the usual output, each check's total, the ten slowest docs and the ten
// slowest lint rules; --json carries it as profile; without the flag the output is unchanged.
// Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { RUN } from './commands/check.js';
import { main } from './index.js';

// Each call runs the CLI from a temp folder with a .git in it, so the config search stops there.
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

const text = (value) => [{ type: 'text', value }];
const name = (i) => `d${String(i).padStart(2, '0')}.json`;
// Twenty docs, each linking to the next, one of them to a doc that is not there.
const doc = (i) => ({
  title: `Harbour ${i}`,
  blocks: [
    { type: 'heading', level: 2, content: text(`Harbour ${i}`) },
    { type: 'paragraph', content: text('Boats leave the quiet harbour at noon when tides rise.') },
    { type: 'paragraph', content: [{ type: 'text', value: 'The next harbour', marks: [{ type: 'link', href: i === 19 ? './gone.json' : `./${name(i + 1)}` }] }] },
    { type: 'image', src: 'boat.png', alt: 'A boat at the quay' },
  ],
});

function repo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-profile-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'content'));
  for (let i = 0; i < 20; i += 1) fs.writeFileSync(path.join(dir, 'content', name(i)), JSON.stringify(doc(i)));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ budget: { docWords: 3000 } }));
  return dir;
}

/** The profile lines as { header, checks, docs, rules }, each table row as [ms, what]. */
function parse(lines) {
  const all = lines.split('\n').filter(Boolean);
  const row = (l) => {
    const m = /^ {2}( *\d+\.\d) ms {2}(.+)$/.exec(l);
    assert.ok(m, `a table row: ${JSON.stringify(l)}`);
    return [Number(m[1]), m[2]];
  };
  const docsAt = all.indexOf('slowest docs:');
  const rulesAt = all.indexOf('slowest rules:');
  assert.ok(docsAt > 0 && rulesAt > docsAt, lines);
  return { header: all[0], checks: all.slice(1, docsAt).map(row), docs: all.slice(docsAt + 1, rulesAt).map(row), rules: all.slice(rulesAt + 1).map(row) };
}

// Busy for `ms` of CPU time, so the rule it runs in costs at least that.
const spin = (ms) => {
  const until = process.cpuUsage().user + ms * 1000;
  while (process.cpuUsage().user < until);
};

test('check --profile prints, after the output, totals for each check, the ten slowest docs and the ten slowest rules', async () => {
  const dir = repo();
  const plain = await call(dir, ['check', 'content']);
  const timed = await call(dir, ['check', 'content', '--profile']);
  assert.equal(plain.status, 1, plain.stdout + plain.stderr);
  assert.equal(timed.status, plain.status);
  assert.match(plain.stdout, /links missing at \/blocks\/2: \.\/gone\.json is not there/);
  assert.doesNotMatch(plain.stdout + plain.stderr, /profile|slowest/);
  // The usual output comes first, byte for byte; the profile follows it.
  assert.ok(timed.stdout.startsWith(plain.stdout), timed.stdout);
  const p = parse(timed.stdout.slice(plain.stdout.length));
  assert.match(p.header, /^profile: \d+\.\d ms over 20 docs$/);
  assert.deepEqual(p.checks.map(([, check]) => check), ['validate', 'lint', 'links', 'budget']);
  assert.equal(p.docs.length, 10);
  for (const [, what] of p.docs) assert.match(what, /^content[/\\]d\d\d\.json \(validate \d+\.\d, lint \d+\.\d, links \d+\.\d, budget \d+\.\d\)$/);
  assert.equal(p.rules.length, 10);
  // Slowest first.
  for (const table of [p.docs, p.rules]) assert.deepEqual(table.map(([t]) => t), table.map(([t]) => t).sort((a, b) => b - a));
  fs.rmSync(dir, { recursive: true });
});

test('a lint rule slowed in the test tops the rules table', async () => {
  const dir = repo();
  const lint = RUN.lint;
  // lint calls mark after each rule's pass; spinning before it is passed on bills the time to alt-long.
  RUN.lint = (file, d, o) => lint(file, d, { ...o, mark: (rule) => (rule === 'alt-long' && spin(5), o.mark(rule)) });
  try {
    const r = await call(dir, ['check', 'content', '--profile', '--json']);
    assert.equal(r.status, 1, r.stderr);
    const { profile } = JSON.parse(r.stdout);
    assert.equal(profile.rules[0].rule, 'alt-long', JSON.stringify(profile.rules));
    const p = parse((await call(dir, ['check', 'content', '--profile'])).stdout.split(/^budget: .*\n/m)[1]);
    assert.equal(p.rules[0][1], 'alt-long');
  } finally {
    RUN.lint = lint;
  }
  fs.rmSync(dir, { recursive: true });
});

test('--json with --profile is { problems, profile }; without it the list is unchanged', async () => {
  const dir = repo();
  const plain = await call(dir, ['check', 'content', '--json']);
  const timed = await call(dir, ['check', 'content', '--json', '--profile']);
  const rows = JSON.parse(plain.stdout);
  assert.ok(Array.isArray(rows));
  const out = JSON.parse(timed.stdout);
  assert.deepEqual(Object.keys(out), ['problems', 'profile']);
  assert.deepEqual(out.problems, rows);
  assert.deepEqual(Object.keys(out.profile), ['total', 'checked', 'checks', 'docs', 'rules']);
  assert.deepEqual(Object.keys(out.profile.checks), ['validate', 'lint', 'links', 'budget']);
  assert.equal(out.profile.checked, 20);
  assert.equal(out.profile.docs.length, 10);
  assert.equal(out.profile.rules.length, 10);
  assert.deepEqual(Object.keys(out.profile.docs[0].checks), ['validate', 'lint', 'links', 'budget']);
  assert.equal(timed.stderr, '');
  fs.rmSync(dir, { recursive: true });
});

test('with --format compact the profile goes to stderr and stdout is unchanged; --dry-run cannot go with it', async () => {
  const dir = repo();
  const plain = await call(dir, ['check', 'content', '--format', 'compact']);
  const timed = await call(dir, ['check', 'content', '--format', 'compact', '--profile']);
  assert.equal(timed.stdout, plain.stdout);
  assert.equal(timed.status, plain.status);
  assert.equal(parse(timed.stderr).docs.length, 10);
  const refused = await call(dir, ['check', 'content', '--fix', '--dry-run', '--profile']);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /--profile times the checks, and --dry-run runs none/);
  fs.rmSync(dir, { recursive: true });
});
