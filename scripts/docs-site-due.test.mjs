// When the published docs site is built again (docs-site-due.mjs), over small git repositories: which commit a green
// check and a finished sync vouch for, and whether that commit is due against the one the site says it shows.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { greenCommit, isDue, main, publishedCommit, SITE } from './docs-site-due.mjs';

const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'portable-doc-site-due-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const PERSON = ['Example Person', 'person@example.com'];
const BOT = ['github-actions[bot]', '41898282+github-actions[bot]@users.noreply.github.com'];
const SYNC = 'Sync from Barkpark 0123456789ab: stamp a → b (#1)';

let made = 0;
/** A new repository on the branch main; commit(file, subject, author) adds one commit and gives its sha. */
function repo() {
  const cwd = path.join(tmp, `repo-${made += 1}`);
  fs.mkdirSync(cwd);
  const git = (...args) => {
    const run = spawnSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.trim();
  };
  git('init', '-q', '-b', 'main');
  let n = 0;
  const commit = (file, subject = 'A change', [name, email] = PERSON) => {
    fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    fs.writeFileSync(path.join(cwd, file), `${n += 1}\n`);
    git('add', '-A');
    git('-c', `user.name=${name}`, '-c', `user.email=${email}`, 'commit', '-qm', subject);
    return git('rev-parse', 'HEAD');
  };
  return { cwd, git, commit };
}
const green = (cwd, workflow, head) => greenCommit({ workflow, head, main: 'main', cwd });

test('after check: the commit it ran on, also when main has moved, and none that is not on main', () => {
  const { cwd, git, commit } = repo();
  const first = commit('a.txt');
  commit('b.txt');
  assert.deepEqual(green(cwd, 'check', first), { commit: first });
  git('checkout', '-qb', 'side');
  const side = commit('c.txt');
  assert.deepEqual(green(cwd, 'check', side), { why: `${side} is not on main` });
  assert.throws(() => green(cwd, 'check', ''), /names no commit/);
  assert.throws(() => green(cwd, 'other', first), /unknown workflow/);
});

test("after the sync: its merge onto the commit it started from, whatever came after", () => {
  const { cwd, commit } = repo();
  const head = commit('a.txt');
  assert.deepEqual(green(cwd, 'sync-from-barkpark', head), { why: 'the sync merged nothing' });
  const merged = commit('spec/x.json', SYNC, BOT);
  assert.deepEqual(green(cwd, 'sync-from-barkpark', head), { commit: merged });
  commit('b.txt');
  assert.deepEqual(green(cwd, 'sync-from-barkpark', head), { commit: merged });
});

test('after the sync: nothing when main moved before its merge, or when the next commit is not the sync\'s', () => {
  const NONE = { why: 'the sync merged nothing onto the commit it started from' };
  const moved = repo();
  const start = moved.commit('a.txt');
  moved.commit('b.txt');
  moved.commit('spec/x.json', SYNC, BOT);
  assert.deepEqual(green(moved.cwd, 'sync-from-barkpark', start), NONE);
  for (const [subject, author] of [[SYNC, PERSON], ['chore: refresh the README', BOT]]) {
    const { cwd, commit } = repo();
    const head = commit('a.txt');
    commit('spec/x.json', subject, author);
    assert.deepEqual(green(cwd, 'sync-from-barkpark', head), NONE, `${subject} by ${author[0]}`);
  }
});

test('due when a file the site is built from changed since the commit it shows, not for tests or other files', () => {
  const { cwd, commit } = repo();
  const inputs = ['packages/text/**', 'SPEC.md'];
  const shown = commit('packages/text/index.js');
  commit('README.md');
  const other = commit('packages/text/index.test.mjs');
  assert.deepEqual(isDue({ published: shown, commit: other, cwd, inputs }), { due: false, why: `nothing the site is built from changed since ${shown}` });
  commit('packages/text/deep/er.js');
  const later = commit('other.txt');
  assert.deepEqual(isDue({ published: shown, commit: later, cwd, inputs }), { due: true, why: `1 of the files the site is built from changed since ${shown}, the first packages/text/deep/er.js` }, 'an earlier commit that was never deployed counts too');
  assert.deepEqual(isDue({ published: later, commit: later, cwd, inputs }), { due: false, why: 'the site already shows it' });
  assert.deepEqual(isDue({ published: later, commit: shown, cwd, inputs }), { due: false, why: `the site already shows a newer commit, ${later}` });
});

test("when the site cannot be read, names no commit or one this repository lacks, main's newest commit is due and an older one never", () => {
  const { cwd, commit } = repo();
  const old = commit('SPEC.md');
  const newest = commit('README.md');
  for (const published of [null, undefined, 'main', 'f'.repeat(40)]) {
    assert.deepEqual(isDue({ published, commit: newest, main: 'main', cwd }), { due: true, why: "the site does not say which commit of this repository it shows, and this is main's newest" });
    assert.deepEqual(isDue({ published, commit: old, main: 'main', cwd }), { due: false, why: "the site does not say which commit of this repository it shows, and this is not main's newest" });
  }
});

const answers = (value, ok = true) => async (url) => {
  assert.equal(url, `${SITE}build-manifest.json`);
  return { ok, json: async () => value };
};

test('the published commit is read from the build manifest; anything else is null', async () => {
  const commit = 'a'.repeat(40);
  assert.equal(await publishedCommit(answers({ site: { commit } })), commit);
  assert.equal(await publishedCommit(answers({ site: { commit } }, false)), null);
  for (const value of [{}, { site: { commit: null } }, { site: { commit: 'main; echo' } }]) assert.equal(await publishedCommit(answers(value)), null);
  assert.equal(await publishedCommit(async () => { throw new Error('offline'); }), null);
});

test('the workflow gets the commit to build, or an empty one', async (t) => {
  t.mock.method(console, 'log', () => {});
  const { cwd, git, commit } = repo();
  const shown = commit('SPEC.md');
  const now = commit('packages/text/index.js');
  git('update-ref', 'refs/remotes/origin/main', now);
  const out = path.join(cwd, 'output.txt');
  const env = { RAN_WORKFLOW: 'check', RAN_ON: now, GITHUB_OUTPUT: out };
  assert.equal(await main(env, { cwd, get: answers({ site: { commit: shown } }) }), now);
  assert.equal(await main(env, { cwd, get: answers({ site: { commit: now } }) }), null);
  // An old check started again, with the site down or without a commit, builds nothing; the newest is built.
  for (const get of [answers({}), answers({}, false), async () => { throw new Error('offline'); }]) {
    assert.equal(await main({ ...env, RAN_ON: shown }, { cwd, get }), null);
    assert.equal(await main(env, { cwd, get }), now);
  }
  assert.equal(fs.readFileSync(out, 'utf8'), `commit=${now}\ncommit=\n${`commit=\ncommit=${now}\n`.repeat(3)}`);
});
