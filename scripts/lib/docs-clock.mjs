// SPDX-License-Identifier: Apache-2.0
// One clock, zone and locale for the docs site's example runs (CLI examples, MCP examples, recipes), so a
// build gives the same bytes on any day, in any time zone and under any locale. The time is
// SOURCE_DATE_EPOCH when set (whole seconds since 1970), else the time of the checkout's HEAD commit, else
// 1970; every node child started with exampleEnv() reads it through docs-clock-pin.mjs, and git gets it too.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const pin = pathToFileURL(fileURLToPath(new URL('./docs-clock-pin.mjs', import.meta.url))).href;

/** The build's time in whole seconds: SOURCE_DATE_EPOCH, else HEAD's commit time, else 0. */
export function buildEpoch(env = process.env) {
  const given = String(env.SOURCE_DATE_EPOCH ?? '').trim();
  if (/^\d{1,12}$/.test(given)) return Number(given);
  const git = spawnSync('git', ['log', '-1', '--format=%ct'], { cwd: root, encoding: 'utf8', env: { ...env, TZ: 'UTC' } });
  const head = git.status === 0 ? git.stdout.trim() : '';
  return /^\d{1,12}$/.test(head) ? Number(head) : 0;
}

/** `env` for a child that runs examples: the pinned clock (NODE_OPTIONS reaches its own node children), UTC and the C locale. */
export function exampleEnv(env = process.env) {
  const epoch = String(buildEpoch(env));
  const options = [env.NODE_OPTIONS ?? '', `--import=${pin}`].join(' ').trim();
  return { ...env, SOURCE_DATE_EPOCH: epoch, TZ: 'UTC', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8', NODE_OPTIONS: options, GIT_AUTHOR_DATE: `@${epoch} +0000`, GIT_COMMITTER_DATE: `@${epoch} +0000` };
}
