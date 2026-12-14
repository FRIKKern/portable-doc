import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { HEADROOM, MAX_SLOWDOWN, REFERENCE_MS, fitsBudget, referenceMs, runnerSlowdown, withinBudget } from './lib/cpu-budget.mjs';

// Timing tests measure CPU time (scripts/lib/cpu-budget.mjs), never the wall clock: the
// gate runs test files side by side, and on a loaded machine wall time measures the queue.
// A test may read the wall clock only to stop a wait that would otherwise hang, and says so
// with a `hang deadline` comment on that line or the line above. packages/editor is a
// synced copy of Barkpark's editor and is checked there.

const root = fileURLToPath(new URL('..', import.meta.url));
const CLOCK = /\b(?:Date\.now|performance\.now|process\.hrtime(?:\.bigint)?)\s*\(|new Date\(\s*\)\s*\.getTime\s*\(/;

/** 1-based numbers of the lines in `source` that read the wall clock without a `hang deadline` mark. */
export function unmarkedClockReads(source) {
  const lines = source.split('\n');
  return lines.flatMap((line, i) => (CLOCK.test(line) && !/hang deadline/.test(line) && !/hang deadline/.test(lines[i - 1] ?? '') ? [i + 1] : []));
}

/** Test files and test helpers outside packages/editor, node_modules and build output. */
function testFiles() {
  const out = [];
  const walk = (dir, inTests) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = path.relative(root, path.join(dir, entry.name));
      if (entry.isDirectory()) {
        if (['node_modules', 'dist', '.git'].includes(entry.name) || rel === path.join('packages', 'editor')) continue;
        walk(path.join(dir, entry.name), inTests || entry.name === 'test' || entry.name === 'tests');
      } else if (/\.(?:mjs|cjs|js|ts|tsx)$/.test(entry.name) && (inTests || /\.test\.[a-z]+$/.test(entry.name))) out.push(rel);
    }
  };
  walk(path.join(root, 'packages'), false);
  walk(path.join(root, 'scripts'), false);
  return out.sort();
}

test('the guard finds a wall-clock read, and lets a marked hang deadline through', () => {
  assert.deepEqual(unmarkedClockReads('const t = performance.now();\nwork();\nassert.ok(performance.now() - t < 500);'), [1, 3]);
  assert.deepEqual(unmarkedClockReads('const started = Date.now();\nassert.ok(Date.now() - started < 5000);'), [1, 2]);
  assert.deepEqual(unmarkedClockReads('const t = process.hrtime.bigint();\nconst u = new Date().getTime();'), [1, 2]);
  assert.deepEqual(unmarkedClockReads('const end = Date.now() + 4000; // hang deadline\n// hang deadline: give up on a wait that never ends\nif (Date.now() > end) throw new Error();'), []);
  assert.deepEqual(unmarkedClockReads('const { user } = process.cpuUsage();\nsetTimeout(done, 50);'), []);
});

test('no test outside packages/editor reads the wall clock, except to stop a wait that would hang', () => {
  // This file's own samples are strings, checked by the test above.
  const files = testFiles().filter((file) => file !== path.join('scripts', 'wall-clock.test.mjs'));
  assert.ok(files.includes(path.join('packages', 'mcp', 'server.test.mjs')) && files.includes(path.join('packages', 'react', 'tests', 'PortableDoc.test.tsx')), 'the walk reaches the test files');
  const found = files.flatMap((file) => unmarkedClockReads(fs.readFileSync(path.join(root, file), 'utf8')).map((line) => `${file}:${line}`));
  assert.deepEqual(found, [], `Fix: time with underBudget from scripts/lib/cpu-budget.mjs; mark a wait that only stops a hang with a "hang deadline" comment\n${found.join('\n')}`);
});

test('withinBudget fails exactly at the budget times its headroom on a runner at its usual speed, not on time that rounds up to it', () => {
  const usual = () => 1;
  withinBudget(2, 2999, '', usual);
  withinBudget(2000, 2999600, '', usual);
  assert.throws(() => withinBudget(2, 3000, '', usual), /3 ms of CPU, budget 2 ms \(allowed 3 ms/);
});

test('past its headroom, a budget grows with the runner slowdown measured then, and only then', () => {
  let asked = 0;
  const twice = () => (asked++, 2);
  withinBudget(100, 149_000, '', twice);
  assert.equal(asked, 0, 'a run under the headroom measures nothing');
  withinBudget(100, 299_000, '', twice);
  assert.equal(asked, 1);
  assert.throws(() => withinBudget(100, 300_000, 'slow', twice), /^AssertionError.*slow: 300 ms of CPU, budget 100 ms \(allowed 300 ms: 1\.5x headroom, runner slowdown 2\.00x\)/s);
  assert.equal(fitsBudget(100, 300_000, twice), false);
});

test('the runner slowdown stays from 1 to MAX_SLOWDOWN, so a square still fails on the slowest runner', (t) => {
  const now = referenceMs();
  t.diagnostic(`reference work: ${now.toFixed(1)} ms of CPU (Studio ${REFERENCE_MS} ms); slowdown ${Math.min(MAX_SLOWDOWN, Math.max(1, now / REFERENCE_MS)).toFixed(2)}x`);
  const slowdown = runnerSlowdown();
  assert.ok(slowdown >= 1 && slowdown <= MAX_SLOWDOWN, String(slowdown));
  // No runner stretches a budget past five times it: a square on a hostile input costs tens to thousands of times.
  assert.ok(HEADROOM * MAX_SLOWDOWN <= 5, `${HEADROOM * MAX_SLOWDOWN}`);
});
