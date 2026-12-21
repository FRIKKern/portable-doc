// SPDX-License-Identifier: Apache-2.0
// A hard time limit for work that runs an agent's regular expression. The stdio server answers one
// call at a time, so a pattern that backtracks without end, such as (a+)+$, would stall every later
// call. A static check of the pattern can be talked around; a clock cannot. vm's timeout has V8
// stop the running code, a regular expression in the middle of its backtracking too, and the code
// cannot catch that stop. The work runs on a copy (a tool never changes the doc it was sent), so
// nothing is left half-changed.

import vm from 'node:vm';

/** How long one tool call may spend matching an agent's words or regular expression, in ms. */
export const MATCH_TIME_MS = 500;
/**
 * The longest words or regular expression a tool matches, in characters. V8 compiles a pattern without
 * ever stopping to check the clock, so the limit cannot cover compiling; this cap does: the slowest
 * patterns measured at this length ([\p{L}\p{N}] classes, \p{L}{1000} repeats, with the i flag) compile
 * in about 150 ms, where 2 MB of them took minutes.
 */
export const MAX_PATTERN = 4096;

/**
 * Whether `error` is V8 running out of stack while compiling a regular expression: a SyntaxError ending
 * "Stack overflow", thrown when the pattern is first used, not when it is made. How long a pattern fits
 * depends on the Node build, not only on MAX_PATTERN: with the i and u flags, 32,000 plain letters compile
 * in the official Node 22 for macOS, where Homebrew's node@22 (22.23.5, the same V8) overflows from about 2,000.
 * The message holds the whole pattern, so the reply says it in its own words.
 */
function tooDeep(error) {
  return error instanceof SyntaxError && /: Stack overflow$/.test(error.message);
}

const context = vm.createContext({ work: null });
const script = new vm.Script('work()');

/**
 * `work()`'s value, or `onTimeout()` thrown when it runs longer than `ms`, or `onTooLarge(error)` thrown
 * when it builds a string or a regular expression past what V8 holds (a RangeError, such as a replacement
 * of $` a million times, or "regular expression too large"), or a pattern V8 runs out of stack compiling
 * (see tooDeep).
 */
export function withinTime(ms, work, onTimeout, onTooLarge = (error) => error) {
  context.work = work;
  try {
    return script.runInContext(context, { timeout: ms });
  } catch (error) {
    if (error?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw onTimeout();
    if (error instanceof RangeError || (error instanceof SyntaxError && /too large/i.test(error.message))) throw onTooLarge(error);
    if (tooDeep(error)) throw onTooLarge(new RangeError('this Node ran out of stack compiling the pattern (V8 stack overflow)'));
    throw error;
  } finally {
    context.work = null;
  }
}
