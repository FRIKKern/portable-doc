// How far this repo's copy of Barkpark's pack is behind: the number of commits on Barkpark main that touch
// api/priv/portable_doc and are newer than the commit SOURCE.json is stamped with. Also prints how old the
// oldest of them is, and when a sync last landed here (the last "Sync from Barkpark" commit that changed SOURCE.json).
// The guard in the core-and-add-ons plan reads this number: it should reach 0 within 48 h of a Barkpark change.
//
// It reports and never gates: npm run check does not run it, so a lagging sync can never turn main red.
// Exit 0 with the numbers; exit 2, saying why, when Barkpark could not be read; exit 1 on bad arguments.
//
// Barkpark is read from a local clone when one is given (--barkpark <dir> or BARKPARK_DIR) or sits at .barkpark/,
// and the clone is full (not shallow) and holds the stamp; it fetches origin main first unless --no-fetch. The count
// is then `git log <stamp>..origin/main -- api/priv/portable_doc`, the plan's own count.
// Otherwise it reads through `gh api` (public repo; gh's own login, nothing stored here): GitHub's path history of
// main, kept to the commits after the stamp. GitHub simplifies merged history its own way, so with merges in the
// range it can count a few fewer than git; both are 0 exactly when nothing touching the pack came after the stamp.
// The output names its source. An "oldest" date is the commit's own date, which for a merged branch can be older
// than the merge that brought it to main.
//
//   npm run sync-lag                    one line of text
//   npm run sync-lag -- --json          { lag, stamp, head, oldest, oldestHours, lastSync, lastSyncDays, source }
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { BARKPARK_PACK, BARKPARK_REPO } from './lib/pack.mjs';

const HOUR = 3600 * 1000;
const SHA = /^[0-9a-f]{40}$/;

/** The commits in `newer` (shas after the stamp on main) that also touch the pack (`touching`: [{ sha, at }]), oldest first. */
export function lagCommits(newer, touching) {
  const after = new Set(newer);
  return touching.filter((c) => after.has(c.sha)).sort((a, b) => a.at.localeCompare(b.at));
}

/** The report for the commits behind, at `now`. lastSync is the ISO date of the last sync commit here, or null. */
export function report({ stamp, head, behind, lastSync, source }, now = new Date()) {
  const oldest = behind[0]?.at ?? null;
  const hours = (iso) => (iso ? Math.floor((now - new Date(iso)) / HOUR) : null);
  return {
    lag: behind.length,
    stamp,
    head,
    oldest,
    oldestHours: hours(oldest),
    lastSync,
    lastSyncDays: lastSync === null ? null : Math.floor(hours(lastSync) / 24),
    source,
  };
}

export function text(r) {
  const short = (s) => s.slice(0, 10);
  const since = r.lag ? `, the oldest ${r.oldestHours} h old (${r.oldest})` : '';
  const last = r.lastSync ? `; last sync landed ${r.lastSyncDays} d ago (${r.lastSync})` : '';
  return `sync lag: ${r.lag} Barkpark commit${r.lag === 1 ? '' : 's'} touch ${BARKPARK_PACK} after the stamp ${short(r.stamp)} (Barkpark main ${short(r.head)})${since}${last} [${r.source}]\n`;
}

function git(dir, args) {
  return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/** A usable local clone: a git work tree, not shallow, holding the stamp. Else null, and the caller uses gh api. */
function localClone(dir, stamp, fetch) {
  if (!dir || !fs.existsSync(path.join(dir, '.git'))) return null;
  try {
    if (git(dir, ['rev-parse', '--is-shallow-repository']) === 'true') return null;
    if (fetch) git(dir, ['fetch', '-q', 'origin', 'main']);
    git(dir, ['cat-file', '-e', `${stamp}^{commit}`]);
    return dir;
  } catch {
    return null;
  }
}

function fromClone(dir, stamp) {
  const head = git(dir, ['rev-parse', 'origin/main']);
  const rows = (args) => git(dir, args).split('\n').filter(Boolean);
  const newer = rows(['rev-list', `${stamp}..origin/main`]);
  const touching = rows(['log', '--format=%H %cI', `${stamp}..origin/main`, '--', BARKPARK_PACK]).map((l) => {
    const [sha, at] = l.split(' ');
    return { sha, at: new Date(at).toISOString() };
  });
  return { head, behind: lagCommits(newer, touching), source: 'local clone' };
}

function gh(args) {
  return execFileSync('gh', ['api', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }).trim();
}

function fromGitHub(stamp) {
  const head = gh([`repos/${BARKPARK_REPO}/commits/main`, '--jq', '.sha']);
  // Every commit after the stamp on main, paged (compare caps an unpaged answer at 250).
  const newer = gh(['--paginate', `repos/${BARKPARK_REPO}/compare/${stamp}...${head}?per_page=100`, '--jq', '.commits[].sha']).split('\n').filter(Boolean);
  // The pack's commits since a week before the stamp's date: a margin for commit dates out of order; the
  // intersection with `newer` keeps only those after the stamp.
  const stampAt = new Date(gh([`repos/${BARKPARK_REPO}/commits/${stamp}`, '--jq', '.commit.committer.date']));
  const since = new Date(stampAt - 7 * 24 * HOUR).toISOString();
  const touching = gh(['--paginate', `repos/${BARKPARK_REPO}/commits?sha=${head}&path=${BARKPARK_PACK}&since=${since}&per_page=100`, '--jq', '.[] | "\\(.sha) \\(.commit.committer.date)"'])
    .split('\n').filter(Boolean).map((l) => {
      const [sha, at] = l.split(' ');
      return { sha, at: new Date(at).toISOString() };
    });
  return { head, behind: lagCommits(newer, touching), source: 'gh api' };
}

function lastSyncHere(root) {
  try {
    const at = git(root, ['log', '-1', '--format=%cI', '--grep=^Sync from Barkpark ', '--', 'SOURCE.json']);
    return at ? new Date(at).toISOString() : null;
  } catch {
    return null;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  let values;
  try {
    ({ values } = parseArgs({ options: { json: { type: 'boolean' }, barkpark: { type: 'string' }, 'no-fetch': { type: 'boolean' }, root: { type: 'string' } } }));
  } catch (e) {
    console.error(`sync-lag: ${e.message}\nusage: node scripts/sync-lag.mjs [--json] [--barkpark <clone>] [--no-fetch]`);
    process.exit(1);
  }
  const root = values.root ? path.resolve(values.root) : fileURLToPath(new URL('..', import.meta.url));
  let stamp;
  try {
    stamp = JSON.parse(fs.readFileSync(path.join(root, 'SOURCE.json'), 'utf8')).commit;
  } catch (e) {
    console.error(`sync-lag: cannot read SOURCE.json: ${e.message}`);
    process.exit(2);
  }
  if (!SHA.test(stamp ?? '')) {
    console.error('sync-lag: SOURCE.json has no 40-hex commit');
    process.exit(2);
  }
  const dirs = [values.barkpark, process.env.BARKPARK_DIR, path.join(root, '.barkpark')].filter(Boolean).map((d) => path.resolve(d));
  const clone = dirs.map((d) => localClone(d, stamp, !values['no-fetch'])).find(Boolean);
  let read;
  try {
    read = clone ? fromClone(clone, stamp) : fromGitHub(stamp);
  } catch (e) {
    console.error(`sync-lag: could not read ${BARKPARK_REPO}: ${String(e.stderr || e.message).trim()}`);
    process.exit(2);
  }
  const r = report({ stamp, ...read, lastSync: lastSyncHere(root) });
  process.stdout.write(values.json ? `${JSON.stringify(r, null, 2)}\n` : text(r));
}
