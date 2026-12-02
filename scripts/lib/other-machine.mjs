// SPDX-License-Identifier: Apache-2.0
// "Another machine" for the determinism tests (packages/text/writers-deterministic.test.mjs and
// packages/cli/writers-deterministic.test.mjs): a fresh node process in a time zone fourteen hours
// ahead of UTC, a Turkish locale (its dotted and dotless i break naive case folding), and another
// Math.random seed. Each test runs its own file there, which prints what it wrote as JSON.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const OTHER_MACHINE = { TZ: 'Pacific/Kiritimati', LANG: 'tr_TR.UTF-8', LC_ALL: 'tr_TR.UTF-8' };
/** Set in the child's environment: the test file prints its outputs instead of testing. */
export const CHILD = 'PORTABLE_DOC_OTHER_MACHINE';

/** True in the child process onOtherMachine starts. */
export const inChild = () => process.env[CHILD] === '1';

/** The clock's offset from UTC, in minutes, on 2026-01-01: -840 in Kiritimati. */
export const zoneOffset = () => new Date(Date.UTC(2026, 0, 1)).getTimezoneOffset();

/**
 * Runs test file `url` (its import.meta.url) as the other machine, with `env` added, and gives the
 * JSON it prints. Throws with its stderr when it fails.
 */
export function onOtherMachine(url, env = {}) {
  const r = spawnSync(process.execPath, ['--random-seed=20261202', fileURLToPath(url)], {
    env: { ...process.env, ...OTHER_MACHINE, ...env, [CHILD]: '1' },
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`the other machine's run failed (${r.status ?? r.signal}):\n${r.stderr}`);
  return JSON.parse(r.stdout);
}
