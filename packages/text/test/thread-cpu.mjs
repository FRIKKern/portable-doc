// The clock for this package's scale tests: CPU time of this thread, which runs the import or writer.
// process.cpuUsage() counts the whole process, V8's background compiler and parallel GC threads too.
// Their share grows with the heap and the machine's load, so a 4x window read about 5x by it and a
// loaded runner tipped a 6x bar ('<? a > w1x ?>' cost 1.8 us a repetition at 500 and 3.3 at 16000,
// on main too). By this thread's CPU every shape stays flat. A Node 22 without
// process.threadCpuUsage falls back to the whole process.
import { withinBudget } from '../../../scripts/lib/cpu-budget.mjs';

/** process.threadCpuUsage(start), or process.cpuUsage(start) on a Node without it: { user, system } in microseconds. */
export const threadCpu = (start) => (process.threadCpuUsage ? process.threadCpuUsage(start) : process.cpuUsage(start));

/** The CPU microseconds (user + system) this thread spent in `work`. */
export function threadMicros(work) {
  const start = threadCpu();
  work();
  const { user, system } = threadCpu(start);
  return user + system;
}

/** Of `list`, the smallest. */
const least = (list) => list.reduce((a, b) => (b < a ? b : a), Infinity);

/**
 * `measure(large)` over `measure(small)`, each the fastest of `runs` runs, taken in turn. A loaded runner
 * only adds time, so the fastest run is the one nearest a size's own cost. `measure(n)` returns CPU time.
 */
export function fastestRatio(measure, small, large, runs = 7) {
  const smalls = [];
  const larges = [];
  for (let run = 0; run < runs; run++) {
    smalls.push(measure(small));
    larges.push(measure(large));
  }
  return least(larges) / least(smalls);
}

/** scripts/lib/cpu-budget.mjs's underBudget, timed by this thread's CPU: the same budget, headroom and runner slowdown. */
export function underThreadBudget(limitMs, work) {
  const start = threadCpu();
  const result = work();
  const { user, system } = threadCpu(start);
  withinBudget(limitMs, user + system);
  return result;
}
