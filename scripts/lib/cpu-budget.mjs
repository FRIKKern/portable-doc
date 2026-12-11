import assert from 'node:assert/strict';
import { threadCpu, threadMicrosSince } from './thread-cpu.mjs';

// A budget here guards against a square or a missing cut: a quadratic walk, or a hostile input read to its end,
// takes tens to thousands of times its budget. It is not a benchmark. Time is this thread's CPU (thread-cpu.mjs),
// so V8's compiler and collector threads do not count. It still moves on a shared runner (a busy neighbour slows
// every instruction), and a budget set
// at the edge of a fast runner's time failed main on a slow one by 1 to 35 percent. So a run passes under its
// budget times HEADROOM. Past that, the runner's speed is measured on the spot, on REFERENCE (fixed work of the
// same kind: objects, strings, JSON), and the budget is scaled by how much slower than REFERENCE_MS the runner is
// now, by at most MAX_SLOWDOWN. A run fails only past all of that: at most HEADROOM * MAX_SLOWDOWN (4.5) times
// its budget, still far short of what a square costs.
export const HEADROOM = 1.5;
export const MAX_SLOWDOWN = 3;
// REFERENCE's CPU time on a GitHub-hosted ubuntu runner at its usual speed, the median of REFERENCE_RUNS. It was
// read by the whole process's clock; this thread's reads a little less, so the slowdown measured now is no larger.
export const REFERENCE_MS = 20;
const REFERENCE_RUNS = 5;

/** Fixed work, about REFERENCE_MS of CPU on a usual runner: 20,000 small blocks to JSON and back, their words counted. */
function reference() {
  const blocks = [];
  for (let i = 0; i < 20_000; i++) blocks.push({ id: `b${i}`, type: 'paragraph', text: `word ${i} `.repeat(4) });
  let words = 0;
  for (const b of JSON.parse(JSON.stringify(blocks))) words += b.text.split(' ').length;
  return words;
}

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

/** How much slower than usual this runner is now: REFERENCE's time over REFERENCE_MS, from 1 to MAX_SLOWDOWN. */
export function runnerSlowdown() {
  return Math.min(MAX_SLOWDOWN, Math.max(1, referenceMs() / REFERENCE_MS));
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

function allowance(limitMs, usedMicros, slowdown) {
  const usedMs = usedMicros / 1000;
  if (usedMs < limitMs * HEADROOM) return { fits: true };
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
