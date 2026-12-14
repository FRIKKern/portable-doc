// THROWAWAY (diag branch only, never merged): instead of the suite, run the week-51 fuzz gate (diag-gate/) for
// this shard's seeds, then the importer growth tests alone, 3 times each, so nothing else shares the CPU.
import { spawnSync } from 'node:child_process';
const run = (args) => spawnSync(process.execPath, args, { stdio: 'inherit' }).status;
let rc = run(['diag-gate/run-hosted.mjs', ...process.argv.slice(2)]);
const growth = [
  ['packages/text/template-content.test.mjs', 'scale with the source length'],
  ['packages/text/inline-html.test.mjs', 'linear time|scale with the source length'],
  ['packages/text/raw-text-blocks.test.mjs', 'scale|linear'],
  ['packages/text/raw-html-fuzz.test.mjs', 'scale|linear'],
  ['packages/text/self-closed-raw.test.mjs', 'scale|linear'],
  ['packages/text/raw-text-foreign.test.mjs', 'scale|linear'],
  ['packages/text/table-import.test.mjs', 'linear'],
];
for (let i = 0; i < 3; i++) for (const [file, pattern] of growth) {
  const status = run(['--test', '--test-concurrency=1', `--test-name-pattern=${pattern}`, file]);
  console.log(`GROWTH round ${i + 1} ${file} rc=${status}`);
  rc |= status;
}
process.exit(rc);
