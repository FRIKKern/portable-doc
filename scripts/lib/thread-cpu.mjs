// The clock for CPU budgets: CPU time of this thread, the one that runs the work.
// process.cpuUsage() counts the whole process: V8's background compiler and parallel GC threads too, and in a
// worker every other thread as well. Their share grows with the heap and the machine's load, so a budget or a
// ratio read by it moves with the runner, not with the work (fuzz week 51: a 4x window read about 5x, and a
// loaded runner tipped a 6x bar). By this thread's CPU the work reads flat. A Node 22 without
// process.threadCpuUsage falls back to the whole process.
// Shared by scripts/ and every package (scripts/lib/cpu-budget.mjs times underBudget with it), so a package's
// own copy can import this one.

/** process.threadCpuUsage(start), or process.cpuUsage(start) on a Node without it: { user, system } in microseconds. */
export const threadCpu = (start) => (process.threadCpuUsage ? process.threadCpuUsage(start) : process.cpuUsage(start));

/** The CPU microseconds (user + system) this thread has spent since `start` (from threadCpu()). */
export function threadMicrosSince(start) {
  const { user, system } = threadCpu(start);
  return user + system;
}

/** The CPU microseconds (user + system) this thread spent in `work`, which runs synchronously. */
export function threadMicros(work) {
  const start = threadCpu();
  work();
  return threadMicrosSince(start);
}

/** Of `list`, the smallest. A loaded runner only adds time, so the fastest run is the one nearest the work's own cost. */
export const fastest = (list) => list.reduce((a, b) => (b < a ? b : a), Infinity);
