// No committed symbolic links. Any entry with git mode 120000, in the index or in HEAD's tree,
// fails the check, named once by its path (a link left in HEAD after `git rm --cached` counts,
// and a conflicted one with three stages is named once): a link points at files that may exist on one machine only, or leads out of the
// repo. Should a link ever be needed, it gets a small allow-list file of exact paths with a
// reason each, and a listed link must still be relative, inside the repo and pass through no
// other link; that comes in its own change, when one is needed.
// The check requires this repo's Git checkout to read its index and HEAD.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * The paths of the committed links at `root`, in the index and then in HEAD, each once. Read
 * NUL-separated, so any name reads whole. A repo with no commit yet has only its index.
 */
export function committedLinks(root) {
  const options = { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] };
  const read = (args) => execFileSync('git', args, options).split('\0').filter(Boolean);
  const index = read(['ls-files', '-s', '-z']);
  const head = spawnSync('git', ['rev-parse', '--verify', '--quiet', 'HEAD'], options);
  let tree = [];
  if (head.status === 0) {
    try {
      tree = read(['ls-tree', '-r', '-z', 'HEAD']);
    } catch (error) {
      throw new Error(`cannot read HEAD: ${error.stderr?.trim() || error.message}`);
    }
  } else {
    const branch = spawnSync('git', ['symbolic-ref', '--quiet', 'HEAD'], options);
    if (head.status !== 1 || head.stderr || branch.status !== 0) throw new Error('cannot read HEAD');
  }
  if (index.length === 0 && tree.length === 0) throw new Error('the Git index and HEAD have no entries to check');
  // "<mode> <object> <stage>\t<path>" and "<mode> <type> <object>\t<path>": the path is
  // everything after the first tab.
  const links = new Set();
  for (const entry of [...index, ...tree]) {
    const tab = entry.indexOf('\t');
    if (tab !== -1 && entry.startsWith('120000 ')) links.add(entry.slice(tab + 1));
  }
  return [...links];
}

function main() {
  if (process.argv.length > 2) {
    console.error('usage: node scripts/check-links.mjs');
    return 2;
  }
  const root = fs.realpathSync(fileURLToPath(new URL('..', import.meta.url)));
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: root, encoding: 'utf8' });
  if (top.status !== 0) {
    console.error(`check-links: cannot read the Git index and HEAD: ${top.error?.message || top.stderr?.trim() || 'git rev-parse failed'}`);
    return 1;
  }
  if (fs.realpathSync(top.stdout.replace(/\n$/, '')) !== root) {
    console.error('check-links: this folder is not the top of its git checkout, so its index and HEAD cannot be read; run the check in the repo itself');
    return 1;
  }
  let links;
  try {
    links = committedLinks(root);
  } catch (error) {
    console.error(`check-links: ${error.message}`);
    return 1;
  }
  for (const file of links) console.error(`check-links: ${JSON.stringify(file)} is a committed symbolic link; the repo holds none. Fix: commit the file it points at in its place, or drop it.`);
  return links.length ? 1 : 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main();
