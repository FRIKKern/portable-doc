// npm run fences: the repo-wide scans `npm run check` runs, alone, so a change meets them before
// CI does. They read the whole repo's source and docs for a rule (no spread into a call, numbers
// through numberText, depths from validate, the NOT_A_WRITER pin, no wall clock in tests, links
// and doc rules, no import format writing a secret its fixture plants, lsp tests that kill their
// server), so a change can break one far from its own tests. Each names its fix when red.
// It takes seconds and builds nothing; it needs the installed modules (npm ci) for the TypeScript
// parser. writer-registry.test.mjs runs only its pin here: its other tests run the writers, which
// need React's build. CI runs every one of these in `npm run check` too.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

/** The checks `npm run check` runs as scripts of their own. */
export const CHECKS = ['scripts/check-links.mjs', 'scripts/check-docs.mjs', 'scripts/check-readme.mjs'];

/** The scan test files, run whole. */
export const SCANS = [
  'scripts/depth-numbers.test.mjs',
  'scripts/import-secrets.test.mjs',
  'scripts/import-table.test.mjs',
  'scripts/lsp-child.test.mjs',
  'scripts/no-spread-into-call.test.mjs',
  'scripts/number-door-scan.test.mjs',
  'scripts/react-sources.test.mjs',
  'scripts/style-formats.test.mjs',
  'scripts/types-parse.test.mjs',
  'scripts/wall-clock.test.mjs',
  'scripts/write-readme.test.mjs',
];

/** The one test of writer-registry.test.mjs that runs with no React build. */
export const PIN = { file: 'scripts/writer-registry.test.mjs', name: 'NOT_A_WRITER holds exactly the pinned names, each with its pinned reason' };

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function main() {
  // A pin renamed in its file would match no test, and `node --test` passes a run of none.
  if (!fs.readFileSync(path.join(root, PIN.file), 'utf8').includes(`test('${PIN.name}'`)) {
    console.error(`fences: ${PIN.file} has no test named "${PIN.name}"; rename PIN in scripts/fences.mjs with it`);
    return 1;
  }
  const run = (args) => spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' }).status ?? 1;
  const red = [];
  for (const check of CHECKS) if (run([check]) !== 0) red.push(check);
  if (run(['--test', ...SCANS]) !== 0) red.push('the scan tests');
  if (run(['--test', `--test-name-pattern=^${escape(PIN.name)}$`, PIN.file]) !== 0) red.push(`${PIN.file} (its NOT_A_WRITER pin)`);
  if (red.length) {
    console.error(`fences: red: ${red.join(', ')}. Each failure above has a "Fix:" line that says what to change.`);
    return 1;
  }
  console.log('fences: all green');
  return 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main();
