// The site only ever moves forward on main: the check docs-site.yml's deploy job makes right before it deploys, run
// here as it stands in the workflow, with a small git repository as main and a made-up site that answers what each
// test says, a copy from Pages' cache included.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { isDue } from './docs-site-due.mjs';

const workflow = fs.readFileSync(new URL('../.github/workflows/docs-site.yml', import.meta.url), 'utf8');
const [, block] = /\n {8}id: forward\n[\s\S]*?\n {8}run: \|\n((?: {10}.*\n)+)/.exec(workflow);
const script = block.replace(/^ {10}/gm, '');

const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'portable-doc-site-forward-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const gitEnv = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull, GIT_TERMINAL_PROMPT: '0' };
const git = (cwd, ...args) => {
  const run = spawnSync('git', ['-c', 'user.name=Example Person', '-c', 'user.email=person@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env: gitEnv });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout.trim();
};

// main holds four commits, each with a change to the spec; one more stands on a branch beside it.
const main = path.join(tmp, 'main');
fs.mkdirSync(main);
git(main, 'init', '-q', '-b', 'main');
const change = (n) => {
  fs.writeFileSync(path.join(main, 'SPEC.md'), `${n}\n`);
  git(main, 'add', '-A');
  git(main, 'commit', '-qm', `Change ${n}`);
  return git(main, 'rev-parse', 'HEAD');
};
const [first, second, third, newest] = [1, 2, 3, 4].map(change);
git(main, 'checkout', '-qb', 'beside');
const beside = change('beside');
git(main, 'checkout', '-q', 'main');

// curl gives the next answer, the last one again after that; sleep only counts.
const bin = path.join(tmp, 'bin');
fs.mkdirSync(bin);
const command = (name, text) => fs.writeFileSync(path.join(bin, name), `#!/usr/bin/env bash\n${text}`, { mode: 0o755 });
command('curl', `n=$(($(cat "$ANSWERS/asked" 2>/dev/null || echo 0) + 1)); echo "$n" > "$ANSWERS/asked"; echo "\${@: -1}" >> "$ANSWERS/urls"
while [ "$n" -gt 1 ] && [ ! -e "$ANSWERS/$n.head" ]; do n=$((n - 1)); done
[ -e "$ANSWERS/$n.body" ] || exit 22
while [ $# -gt 0 ]; do case "$1" in -D) cp "$ANSWERS/$n.head" "$2";; -o) cp "$ANSWERS/$n.body" "$2";; esac; shift; done
`);
command('sleep', 'echo "$1" >> "$ANSWERS/slept"\n');

const DOWN = null;
/** The site's answer: the commit it shows, and how many seconds old the copy is (null: it does not say). */
const shows = (commit, age = 0) => ({ body: JSON.stringify({ schema: 1, ...(commit && { site: { commit } }) }), age });

let runs = 0;
/** Runs the check for a built `commit` against the site's `answers`, in order: { go, said, asked }. */
function forward(commit, ...answers) {
  const dir = path.join(tmp, `run-${runs += 1}`);
  fs.mkdirSync(dir);
  answers.forEach((answer, i) => {
    fs.writeFileSync(path.join(dir, `${i + 1}.head`), `HTTP/2 200 \r\nServer: example\r\n${answer?.age == null ? '' : `Age: ${answer.age}\r\n`}\r\n`);
    if (answer) fs.writeFileSync(path.join(dir, `${i + 1}.body`), answer.body);
  });
  const env = { ...gitEnv, PATH: `${bin}${path.delimiter}${process.env.PATH}`, ANSWERS: dir, RUNNER_TEMP: dir, GITHUB_OUTPUT: path.join(dir, 'output'), GITHUB_SERVER_URL: `file://${tmp}`, GITHUB_REPOSITORY: 'main', SITE: 'https://site.example/', COMMIT: commit };
  const run = spawnSync('bash', ['-e', '-c', script], { cwd: dir, encoding: 'utf8', env });
  const read = (name) => (fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), 'utf8') : '');
  for (const url of read('urls').split('\n').filter(Boolean)) assert.equal(url, 'https://site.example/build-manifest.json');
  return { status: run.status, go: read('output') === 'go=true\n', said: run.stdout.trim(), asked: Number(read('asked')), slept: read('slept').split('\n').filter(Boolean).reduce((sum, s) => sum + Number(s), 0) };
}
const refused = (run, why) => {
  assert.equal(run.status, 0);
  assert.equal(run.go, false, run.said);
  assert.match(run.said, why);
};

test("the first deploy, when the site names no commit yet: main's newest goes out, an older one does not", () => {
  assert.equal(forward(newest, shows(null)).go, true);
  refused(forward(third, shows(null)), /the site names no commit, and this is not the newest on main/);
});

test('two runs crossing: the older one finishes last and is not deployed, also when the cache still gives the site from before', () => {
  for (const commit of [second, third]) assert.equal(isDue({ published: first, commit, main: 'main', cwd: main }).due, true, 'both were due when they started');
  assert.equal(forward(third, shows(first)).go, true, 'the newer one is ready first');
  refused(forward(second, shows(third)), /the site shows [0-9a-f]{40}, which is not older/);
  const cached = forward(second, shows(first, 300), shows(first, 315), shows(third, 0));
  refused(cached, /which is not older/);
  assert.equal(cached.asked, 3, 'an answer from before the job began does not count');
});

test('an old check started again: nothing with the site down, nothing with the site up', () => {
  const down = forward(first, DOWN);
  refused(down, /the site gave no fresh answer/);
  assert.ok(down.slept > 600, 'it waits longer than Pages may keep a copy');
  refused(forward(first, shows(newest)), /which is not older/);
  refused(forward(first, shows(first)), /the site shows it already/);
  assert.equal(forward(newest, DOWN).go, true, "main's newest needs no answer: nothing on main is newer");
});

test('a commit main has moved on from is still deployed when it is newer than the one the site shows', () => {
  assert.equal(forward(third, shows(first)).go, true);
  assert.equal(forward(third, DOWN, shows(first, 40), shows(second, 0)).go, true);
});

test('nothing goes out on an answer that proves nothing', () => {
  refused(forward(second, shows(first, null)), /no fresh answer/);
  refused(forward(second, { body: '<h1>Not found</h1>', age: 0 }), /names no commit/);
  refused(forward(second, shows('main', 0)), /names no commit/);
  refused(forward(second, shows('f'.repeat(40))), /which is not older/);
  refused(forward(third, shows(beside)), /which is not older/);
});

test('a commit main does not hold is never deployed, and a build that names none fails', () => {
  refused(forward(beside, shows(first)), /main does not hold it/);
  for (const commit of ['', 'main', `${newest}; echo`]) {
    const run = forward(commit, shows(first));
    assert.equal(run.status, 1);
    assert.equal(run.go, false);
  }
});
