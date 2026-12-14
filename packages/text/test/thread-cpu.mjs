// The ratio for this package's scale tests, by this thread's CPU (scripts/lib/thread-cpu.mjs's clock, which
// scripts/lib/cpu-budget.mjs's underBudget uses too). A Node 22 without process.threadCpuUsage falls back to
// the whole process.
import { fastest } from '../../../scripts/lib/thread-cpu.mjs';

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
  return fastest(larges) / fastest(smalls);
}
