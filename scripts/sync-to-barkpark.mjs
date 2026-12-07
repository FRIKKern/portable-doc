// Dry run of a sync from here to Barkpark: compares spec/ and goldens/ in this repo with Barkpark's
// api/priv/portable_doc in a checkout given as an argument, and prints the pull request a sync would open in
// FRIKKern/barkpark (branch, title, the changed files, and a body listing each with its sha256), or
// "nothing to sync". It reads the two folders and writes nothing: no network, no git, no push.
// Opening the pull request for real is owner-only and needs a cross-repo token (.github/workflows/sync-to-barkpark.yml).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { BARKPARK_PACK, BARKPARK_REPO, listFiles, sha256 } from './lib/pack.mjs';

export const DIRS = ['spec', 'goldens'];
const USAGE = 'usage: node scripts/sync-to-barkpark.mjs <barkpark checkout> --commit <portable-doc commit sha> [--from <portable-doc root>]';

/** { 'spec/x.json': sha256 } for the files under DIRS in root. */
function files(root) {
  const out = {};
  for (const dir of DIRS) for (const f of listFiles(path.join(root, dir))) out[`${dir}/${f}`] = sha256(path.join(root, dir, f));
  return out;
}

/** The text the dry run prints for the portable-doc folder `from`, Barkpark's pack folder `to`, at portable-doc `commit`. */
export function dryRun(from, to, commit) {
  const ours = files(from);
  const theirs = files(to);
  const changes = [...new Set([...Object.keys(ours), ...Object.keys(theirs)])].sort()
    .map((f) => [f, !(f in theirs) ? 'A' : !(f in ours) ? 'D' : ours[f] !== theirs[f] ? 'M' : null])
    .filter(([, kind]) => kind);
  if (!changes.length) return `nothing to sync: spec/ and goldens/ match ${BARKPARK_REPO} ${BARKPARK_PACK}\n`;
  const short = commit.slice(0, 12);
  const words = { A: 'added', M: 'changed', D: 'removed' };
  return [
    `Dry run: the pull request a sync would open in ${BARKPARK_REPO}. Nothing was pushed or opened.`,
    '',
    `branch: sync/portable-doc-${short}`,
    `title: Sync spec and goldens from portable-doc ${short}`,
    '',
    'files:',
    ...changes.map(([f, kind]) => `  ${kind} ${BARKPARK_PACK}/${f}`),
    '',
    'body:',
    `Copies \`spec/\` and \`goldens/\` from FRIKKern/portable-doc at ${commit} into \`${BARKPARK_PACK}/\`: ${changes.length} file${changes.length === 1 ? '' : 's'}.`,
    '',
    '| File | Change | sha256 |',
    '|---|---|---|',
    ...changes.map(([f, kind]) => `| \`${f}\` | ${words[kind]} | ${kind === 'D' ? '-' : `\`${ours[f]}\``} |`),
    '',
  ].join('\n');
}

function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  let args;
  try {
    args = parseArgs({ allowPositionals: true, options: { commit: { type: 'string' }, from: { type: 'string', default: root } } });
  } catch (e) {
    console.error(`${e.message}\n${USAGE}`);
    process.exit(2);
  }
  const { values, positionals } = args;
  if (positionals.length !== 1 || !/^[0-9a-f]{40}$/.test(values.commit ?? '')) {
    console.error(USAGE);
    process.exit(2);
  }
  const to = path.join(positionals[0], BARKPARK_PACK);
  for (const dir of [values.from, to]) {
    if (!fs.existsSync(path.join(dir, 'spec'))) {
      console.error(`sync-to-barkpark: ${dir} has no spec/ folder; is it the right checkout?\n${USAGE}`);
      process.exit(2);
    }
  }
  process.stdout.write(dryRun(values.from, to, values.commit));
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
