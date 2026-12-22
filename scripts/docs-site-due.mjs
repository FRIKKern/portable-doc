// Does the published docs site need a new build? docs-site.yml asks after every run of check or the Barkpark sync
// on main. It prints the commit to build and why, or why nothing is built, and gives the commit to the workflow as
// the output `commit` (empty: build nothing).
//
// Which commit: after check, the one it ran on. The sync merges with a token whose push starts no check, so after a
// sync it is the sync's merge, and only when main stood still meanwhile: then the merge holds the very files the
// sync's own check passed. If main moved, that merge waits for the next green check on main.
// Due: a file under SITE_INPUTS differs from the commit the published site says it shows (build-manifest.json,
// site.commit), so a deploy that was missed is caught up later. When the site cannot be read or names no commit of
// this repository, only main's newest commit is due. The site never goes back: the workflow's deploy job looks at main
// and the site once more right before it deploys, as another run may have deployed meanwhile.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SITE = 'https://frikkern.github.io/portable-doc/';

// What the site is built from, as git pathspecs. scripts/docs-site-inputs.test.mjs records what a build reads and
// fails on a file outside this list, and on an entry nothing reads.
export const SITE_INPUTS = Object.freeze([
  'SPEC.md',
  'SOURCE.json',
  'spec/**',
  'goldens/**',
  'conformance/**',
  'docs/images/hosts/**',
  'docs/recipes/**',
  'examples/**',
  'fixtures/**',
  'packages/cli/**',
  'packages/mcp/**',
  'packages/react/**',
  'packages/text/**',
  'packages/validate/**',
  'scripts/generate-docs-site.mjs',
  'scripts/docs-search.mjs',
  'scripts/lib/**',
  'scripts/playground/**',
  'package.json',
  'package-lock.json',
  '.github/workflows/docs-site.yml',
]);
export const pathspecs = (inputs = SITE_INPUTS) => [...inputs.map((input) => `:(glob)${input}`), ':(exclude,glob)**/*.test.*'];

const SHA = /^[0-9a-f]{40}$/;
const SYNC_AUTHOR = '41898282+github-actions[bot]@users.noreply.github.com';
const SYNC_SUBJECT = 'Sync from Barkpark ';

function git(cwd, args, allowed = [0]) {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (!allowed.includes(run.status)) throw new Error(`git ${args[0]} failed: ${(run.stderr || String(run.error ?? '')).trim()}`);
  return { status: run.status, out: run.stdout.trim() };
}

/** The green commit the finished run vouches for, as { commit } or { why } when there is none. `head` is the run's own commit. */
export function greenCommit({ workflow, head, main = 'origin/main', cwd = process.cwd() }) {
  if (!SHA.test(head ?? '')) throw new Error(`the run names no commit: ${JSON.stringify(head)}`);
  if (git(cwd, ['merge-base', '--is-ancestor', head, main], [0, 1]).status !== 0) return { why: `${head} is not on main` };
  if (workflow === 'check') return { commit: head };
  if (workflow !== 'sync-from-barkpark') throw new Error(`unknown workflow ${JSON.stringify(workflow)}`);
  const next = git(cwd, ['rev-list', '--first-parent', '--reverse', `${head}..${main}`]).out.split('\n')[0];
  if (!next) return { why: 'the sync merged nothing' };
  const [parents, author, subject] = git(cwd, ['log', '-1', '--format=%P%n%ae%n%s', next]).out.split('\n');
  if (parents !== head || author !== SYNC_AUTHOR || !subject.startsWith(SYNC_SUBJECT)) return { why: 'the sync merged nothing onto the commit it started from' };
  return { commit: next };
}

/** Whether `commit` is to be built when the site shows `published` (null when it does not say), and why. */
export function isDue({ published, commit, main = 'origin/main', cwd = process.cwd(), inputs = SITE_INPUTS }) {
  const known = SHA.test(published ?? '') && git(cwd, ['cat-file', '-e', `${published}^{commit}`], [0, 1, 128]).status === 0;
  if (!known) {
    const newest = commit === git(cwd, ['rev-parse', main]).out;
    return { due: newest, why: `the site does not say which commit of this repository it shows, and this is ${newest ? '' : 'not '}main's newest` };
  }
  if (published === commit) return { due: false, why: 'the site already shows it' };
  if (git(cwd, ['merge-base', '--is-ancestor', commit, published], [0, 1]).status === 0) return { due: false, why: `the site already shows a newer commit, ${published}` };
  const changed = git(cwd, ['diff', '--name-only', '--no-renames', published, commit, '--', ...pathspecs(inputs)]).out.split('\n').filter(Boolean);
  if (changed.length === 0) return { due: false, why: `nothing the site is built from changed since ${published}` };
  return { due: true, why: `${changed.length} of the files the site is built from changed since ${published}, the first ${changed[0]}` };
}

/** The commit the published site says it shows, or null when it cannot be read or does not say. */
export async function publishedCommit(get = fetch, site = SITE) {
  try {
    const answer = await get(`${site}build-manifest.json`, { signal: AbortSignal.timeout(20_000) });
    if (!answer.ok) return null;
    const commit = (await answer.json())?.site?.commit;
    return SHA.test(commit ?? '') ? commit : null;
  } catch {
    return null;
  }
}

export async function main(env = process.env, { get = fetch, cwd = process.cwd() } = {}) {
  const green = greenCommit({ workflow: env.RAN_WORKFLOW, head: env.RAN_ON, cwd });
  const { due, why } = green.commit ? isDue({ published: await publishedCommit(get), commit: green.commit, cwd }) : { due: false, why: green.why };
  console.log(due ? `build ${green.commit}: ${why}` : `build nothing: ${why}`);
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `commit=${due ? green.commit : ''}\n`);
  return due ? green.commit : null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
