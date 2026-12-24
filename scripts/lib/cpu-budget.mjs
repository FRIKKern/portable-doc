import assert from 'node:assert/strict';
import { reference } from './cpu-reference.mjs';
import { threadCpu, threadMicrosSince } from './thread-cpu.mjs';

// A budget here guards against a square or a missing cut: a quadratic walk, or a hostile input read to its end,
// takes tens to thousands of times its budget. It is not a benchmark. Time is this thread's CPU (thread-cpu.mjs),
// so V8's compiler and collector threads do not count. Budgets are set on the owner's Mac Studio,
// in that machine's milliseconds. A run passes under its budget times HEADROOM. Past that, the
// machine's speed is measured on the spot, on REFERENCE (cpu-reference.mjs: fixed work of the same kind as the
// code under test), and the budget is scaled by how much slower than the Studio's REFERENCE_MS the machine is
// now, by at most MAX_SLOWDOWN. So every machine gets the same budget in units of its own REFERENCE time, and a
// run fails only past HEADROOM * MAX_SLOWDOWN (4.5) times its budget, still far short of what a square costs
// (decision 0019). REFERENCE and the work are timed moments apart, so a machine that is slow on the work alone,
// for a moment, reads over with nothing changed. So a reading over is taken once more before it fails (readTwice,
// decision 0025): a spell passes, a square is over both times.
export const HEADROOM = 1.5;
export const MAX_SLOWDOWN = 3;
// REFERENCE's CPU time on the Studio, as its check runs it: the median of REFERENCE_RUNS, read in a run of the
// whole suite. scripts/cpu-budget.test.mjs pins REFERENCE with it: change one, measure and change the other.
export const REFERENCE_MS = 9;
const REFERENCE_RUNS = 7;

/** REFERENCE's CPU time now, in ms: the median of REFERENCE_RUNS runs after one to warm it. */
export function referenceMs() {
  reference();
  const times = [];
  for (let i = 0; i < REFERENCE_RUNS; i++) {
    const started = threadCpu();
    reference();
    times.push(threadMicrosSince(started) / 1000);
  }
  return times.sort((a, b) => a - b)[REFERENCE_RUNS >> 1];
}

// The slowdown this process measured last, 1 before the first. A run under it passes without measuring again,
// so a slow machine pays for REFERENCE once per file, not once per budget; a run over it measures again first.
let lastSlowdown = 1;

/** How much slower than the Studio this machine is now: REFERENCE's time over REFERENCE_MS, from 1 to MAX_SLOWDOWN. */
export function runnerSlowdown() {
  lastSlowdown = Math.min(MAX_SLOWDOWN, Math.max(1, referenceMs() / REFERENCE_MS));
  return lastSlowdown;
}

// A first reading over its budget and more than this many times the second is not a slow moment on the runner: the
// first run left the second less to do (a doc already fixed, a cache).
const MAX_SPELL = 4;

const isPromise = (value) => typeof value?.then === 'function';

/**
 * Run `work` and fail when it used more CPU time (user + system) than `limitMs` allows twice in a row (readTwice).
 * CPU time, not wall time: the gate runs test files side by side, and on a loaded machine wall time measures the queue.
 * `clock` is this thread's, or process.cpuUsage for work that threads share. Work that returns a promise is timed
 * until it settles, and the second run starts only then: await the call.
 *
 * Returns what the last run returned, the one any variable `work` sets also comes from. So `work` must do the same
 * each time. What it changes or uses up (blocks a fix edits in place, a list it fills) is built in `before`, which runs
 * ahead of each run and is not timed.
 */
export function underBudget(limitMs, work, what = '', { clock = threadCpu, before = () => {} } = {}) {
  const read = () => {
    before();
    const started = clock();
    const result = work();
    const reading = () => {
      const { user, system } = clock(started);
      return { used: user + system, result };
    };
    return isPromise(result) ? result.then(reading, reading) : reading();
  };
  const last = readTwice(limitMs, read, what);
  return isPromise(last) ? last.then(({ result }) => result) : last.result;
}

/**
 * Take a reading with `read()`, which runs the work and returns { used } in microseconds of CPU, or a promise of it.
 * Over `limitMs` (fitsBudget), take one more, and fail only when that is over too, on the runner's slowdown measured
 * again then, not the one remembered. Returns the reading that counted, with whatever else `read` put in it. A second
 * reading is told to `say` when it passes; the failure names both. A second reading under a MAX_SPELL-th of the first
 * fails too: no spell is that slow, so the second run was not the same work.
 */
export function readTwice(limitMs, read, what = '', { slowdown = runnerSlowdown, say = console.log } = {}) {
  const judge = (first) => {
    const before = allowance(limitMs, first.used, slowdown);
    if (before.fits) return first;
    const over = `${Math.round(before.usedMs)} ms the first time, allowed ${allowedMs(limitMs, before.times)} ms`;
    const judgeAgain = (second) => {
      const after = allowance(limitMs, second.used, () => slowdown());
      if (!after.fits) assert.fail(`${overBudget(limitMs, after, what)}, read twice: ${over}`);
      if (second.used * MAX_SPELL < first.used) assert.fail(`${what ? `${what}: ` : ''}read twice: ${over}; ${Math.round(second.used / 1000)} ms the second, too little to be the same work. Build what a run changes or uses up anew for each run (underBudget's \`before\`)`);
      say(`cpu-budget: ${what || `a budget of ${limitMs} ms`}: ${over}; ${Math.round(second.used / 1000)} ms the second, which counts`);
      return second;
    };
    const again = read();
    return isPromise(again) ? again.then(judgeAgain) : judgeAgain(again);
  };
  const reading = read();
  return isPromise(reading) ? reading.then(judge) : judge(reading);
}

/**
 * Whether `usedMicros` of CPU time fits `limitMs`: under limitMs * HEADROOM, or, past that, under it times the
 * runner's slowdown measured now (`slowdown()`, called only then).
 */
export function fitsBudget(limitMs, usedMicros, slowdown = runnerSlowdown) {
  return allowance(limitMs, usedMicros, slowdown).fits;
}

function allowance(limitMs, usedMicros, slowdown) {
  const usedMs = usedMicros / 1000;
  if (usedMs < limitMs * HEADROOM) return { fits: true };
  // The slowdown measured last, only for the measure this file shares; a slowdown passed in is always asked.
  if (slowdown === runnerSlowdown && usedMs < limitMs * HEADROOM * lastSlowdown) return { fits: true };
  const times = slowdown();
  return { fits: usedMs < limitMs * HEADROOM * times, times, usedMs };
}

/**
 * Fail when `usedMicros` of CPU time (measured anywhere: this process, or a child that reports its own) does not
 * fit `limitMs` (fitsBudget). The message names the time, the budget and what the runner was allowed. It judges a
 * number, so it cannot read again: where the work can be run once more, use underBudget or readTwice.
 */
export function withinBudget(limitMs, usedMicros, what = '', slowdown = runnerSlowdown) {
  const reading = allowance(limitMs, usedMicros, slowdown);
  if (!reading.fits) assert.fail(overBudget(limitMs, reading, what));
}

const allowedMs = (limitMs, times) => Math.round(limitMs * HEADROOM * times);

const overBudget = (limitMs, { times, usedMs }, what) =>
  `${what ? `${what}: ` : ''}${Math.round(usedMs)} ms of CPU, budget ${limitMs} ms (allowed ${allowedMs(limitMs, times)} ms: ${HEADROOM}x headroom, runner slowdown ${times.toFixed(2)}x)`;
