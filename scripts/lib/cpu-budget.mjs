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
// (decision 0019).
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

/**
 * Run `work` and fail when this thread used more CPU time (user + system) in it than `limitMs` allows (withinBudget).
 * CPU time, not wall time: the gate runs test files side by side, and on a loaded machine wall time measures the queue.
 * Returns what `work` returns.
 */
export function underBudget(limitMs, work) {
  const started = threadCpu();
  const result = work();
  withinBudget(limitMs, threadMicrosSince(started));
  return result;
}

/**
 * Whether `usedMicros` of CPU time fits `limitMs`: under limitMs * HEADROOM, or, past that, under it times the
 * runner's slowdown measured now (`slowdown()`, called only then).
 */
export function fitsBudget(limitMs, usedMicros, slowdown = runnerSlowdown) {
  return allowance(limitMs, usedMicros, slowdown).fits;
}

const place = () => (/(?:packages|scripts)\/[^\s)]*\.test\.mjs:\d+/.exec(new Error().stack) ?? ['?'])[0];
function allowance(limitMs, usedMicros, slowdown) {
  const usedMs = usedMicros / 1000;
  // Readings only, on a branch that is never merged: what each budget used, and what this runner would be allowed now.
  if (slowdown === runnerSlowdown && usedMs > limitMs * 0.5) {
    const now = Math.min(MAX_SLOWDOWN, Math.max(1, referenceMs() / REFERENCE_MS));
    process.stderr.write(`PDBUDGET ${place()} ${limitMs} ${usedMs.toFixed(1)} ${(limitMs * HEADROOM * now).toFixed(1)}\n`);
  }
  if (usedMs < limitMs * HEADROOM) return { fits: true };
  // The slowdown measured last, only for the measure this file shares; a slowdown passed in is always asked.
  if (slowdown === runnerSlowdown && usedMs < limitMs * HEADROOM * lastSlowdown) return { fits: true };
  const times = slowdown();
  return { fits: usedMs < limitMs * HEADROOM * times, times, usedMs };
}

/**
 * Fail when `usedMicros` of CPU time (measured anywhere: this process, or a child that reports its own) does not
 * fit `limitMs` (fitsBudget). The message names the time, the budget and what the runner was allowed.
 */
export function withinBudget(limitMs, usedMicros, what = '', slowdown = runnerSlowdown) {
  const { fits, times, usedMs } = allowance(limitMs, usedMicros, slowdown);
  if (fits) return;
  const allowed = Math.round(limitMs * HEADROOM * times);
  assert.fail(`${what ? `${what}: ` : ''}${Math.round(usedMs)} ms of CPU, budget ${limitMs} ms (allowed ${allowed} ms: ${HEADROOM}x headroom, runner slowdown ${times.toFixed(2)}x)`);
}
