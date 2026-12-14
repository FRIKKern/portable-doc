// THROWAWAY (diag branch only, never merged): instead of the suite, run the DIAG measurement alone on this
// runner, then the real scale tests alone (template-content and inline-html), so nothing else shares the CPU.
import { spawnSync } from 'node:child_process';
const run = (args) => spawnSync(process.execPath, args, { stdio: 'inherit' }).status;
console.log(`diag: shard ${process.argv.slice(2).join(' ')}, ${(await import('node:os')).cpus().length} cpus`);
run(['--test', '--test-concurrency=1', '--test-name-pattern=DIAG', 'packages/text/template-content.test.mjs']);
let rc = 0;
for (let i = 0; i < 3; i++) {
  rc |= run(['--test', '--test-concurrency=1', '--test-name-pattern=scale with the source length', 'packages/text/template-content.test.mjs']);
  rc |= run(['--test', '--test-concurrency=1', '--test-name-pattern=reads in linear time', 'packages/text/inline-html.test.mjs']);
}
process.exit(rc);
