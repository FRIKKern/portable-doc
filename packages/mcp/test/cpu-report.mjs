// Loaded with `--import` into the server by tests that hold it to a CPU budget: after
// each write to stdout (each reply), the server writes its main thread's CPU time so far
// to stderr, as `cpu-us <user + system microseconds>`. The parent's clock cannot see a
// child's CPU, and a child's wall time measures the machine's load. The main thread runs
// every tool; V8's compiler and collector threads are left out (scripts/lib/thread-cpu.mjs).
import { threadCpu } from '../../../scripts/lib/thread-cpu.mjs';

const write = process.stdout.write.bind(process.stdout);
process.stdout.write = (...args) => {
  const written = write(...args);
  const { user, system } = threadCpu();
  process.stderr.write(`cpu-us ${user + system}\n`);
  return written;
};
