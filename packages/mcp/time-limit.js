// SPDX-License-Identifier: Apache-2.0
// A hard time limit for work that runs an agent's regular expression. The stdio server answers one
// call at a time, so a pattern that backtracks without end, such as (a+)+$, would stall every later
// call. A static check of the pattern can be talked around; a clock cannot. vm's timeout has V8
// stop the running code, a regular expression in the middle of its backtracking too, and the code
// cannot catch that stop. The work runs on a copy (a tool never changes the doc it was sent), so
// nothing is left half-changed.

import vm from 'node:vm';

/** How long one tool call may spend matching an agent's regular expression, in ms. */
export const REGEX_TIME_MS = 500;

const context = vm.createContext({ work: null });
const script = new vm.Script('work()');

/** `work()`'s value, or `onTimeout()` thrown when it runs longer than `ms`. */
export function withinTime(ms, work, onTimeout) {
  context.work = work;
  try {
    return script.runInContext(context, { timeout: ms });
  } catch (error) {
    if (error?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw onTimeout();
    throw error;
  } finally {
    context.work = null;
  }
}
