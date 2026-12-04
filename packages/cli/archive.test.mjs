// SPDX-License-Identifier: Apache-2.0
// archive --unchanged-for <duration> moves docs nobody links to and nobody has committed to since into an archive
// folder with git mv, sets meta.archived and rewrites the links to them. Each repo is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-archive-')));
const home = process.cwd();
after(() => (process.chdir(home), fs.rmSync(tmp, { recursive: true, force: true })));

// The git that archive spawns inherits these: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['archive', ...args], io);
  return r;
}

const para = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }] });
const doc = (title, ...blocks) => ({ title, blocks });

// A year ago: index, old (no links to it), linked, pinned, policy/rule (kept by archive.keep) and guide/deep (linking
// the fresh doc). Today: fresh, which links linked by address and by [[wikilink]].
const repo = path.join(tmp, 'repo');
const git = (args, date) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', env: { ...process.env, ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}) } });
const put = (name, value) => (fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true }), fs.writeFileSync(path.join(repo, name), JSON.stringify(value, null, 2)));
const read = (name) => JSON.parse(fs.readFileSync(path.join(repo, name), 'utf8'));
fs.mkdirSync(repo);
git(['init', '-q']);
put('portable-doc.json', { archive: { keep: ['policy/**'] } });
put('index.json', doc('Home', para('Welcome.')));
put('old.json', doc('Old launch', para('The 2024 launch plan.')));
put('linked.json', doc('Linked', para('Still read.')));
put('pinned.json', { ...doc('Pinned', para('Keep me.')), meta: { pinned: true } });
put('policy/rule.json', doc('Rule', para('A standing rule.')));
put('guide/deep.json', doc('Deep', para('See the fresh doc', '../fresh.json')));
git(['add', '.']);
const yearAgo = new Date();
yearAgo.setUTCFullYear(yearAgo.getUTCFullYear() - 1);
git(['commit', '-q', '-m', 'Old pages'], yearAgo.toISOString());
put('fresh.json', doc('Fresh', para('Read the linked doc', './linked.json'), { type: 'paragraph', content: [{ type: 'text', value: 'Also ' }, { type: 'wikilink', target: 'linked' }] }));
git(['add', '.']);
git(['commit', '-q', '-m', 'Fresh page']);
process.chdir(repo);

test('--dry-run lists the old unlinked docs with their age and inbound links, and moves nothing', async () => {
  const r = await call(['.', '--unchanged-for', '180d', '--dry-run', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.candidates.map((c) => c.file).sort(), [path.join('guide', 'deep.json'), 'old.json']);
  for (const c of out.candidates) assert.ok(c.days >= 364 && c.links === 0, JSON.stringify(c));
  assert.deepEqual([out.moved, out.changed], [[], []]);
  assert.ok(fs.existsSync('old.json') && !fs.existsSync('archive'));
  const text = await call(['--unchanged-for', '180d', '--dry-run']);
  assert.match(text.stdout, /^old\.json: unchanged 36\d days, 0 links in$/m);
  assert.deepEqual((await call(['--unchanged-for', '2y', '--dry-run'])).stdout, 'no doc to archive\n');
});

test('a run moves them with git mv to the same path under archive/, sets meta.archived and leaves no dead link', async () => {
  const r = await call(['--unchanged-for', '26w']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^old\.json -> archive\/old\.json$/m);
  assert.match(r.stdout, /^guide\/deep\.json -> archive\/guide\/deep\.json$/m);
  const staged = git(['diff', '--cached', '--name-status', '-M']);
  assert.match(staged, /^R\d+\told\.json\tarchive\/old\.json$/m);
  assert.match(staged, /^R\d+\tguide\/deep\.json\tarchive\/guide\/deep\.json$/m);
  const today = new Date().toISOString().slice(0, 10);
  assert.equal(read('archive/old.json').meta.archived, today);
  // The moved doc's own link still names the fresh doc from its new folder.
  assert.equal(read('archive/guide/deep.json').blocks[0].content[0].marks[0].href, '../../fresh.json');
  for (const stays of ['index.json', 'linked.json', 'pinned.json', 'policy/rule.json', 'fresh.json']) assert.ok(fs.existsSync(stays), stays);
  assert.ok(!fs.existsSync('old.json') && !fs.existsSync('guide/deep.json'));
});

test('--include-linked moves a linked doc too and rewrites the address to it; the wikilink still names it', async () => {
  const r = await call(['--unchanged-for', '180d', '--include-linked', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.candidates, [{ file: 'linked.json', days: out.candidates[0].days, links: 2 }]);
  assert.deepEqual(out.moved, [{ from: 'linked.json', to: path.join('archive', 'linked.json') }]);
  const fresh = read('fresh.json');
  assert.equal(fresh.blocks[0].content[0].marks[0].href, './archive/linked.json');
  assert.equal(fresh.blocks[1].content[1].target, 'linked');
  assert.ok(fs.existsSync('archive/linked.json') && fs.existsSync('pinned.json') && fs.existsSync('index.json'));
});

test('a bad duration, no duration, or a folder outside git exits 2', async () => {
  assert.equal((await call(['--unchanged-for', 'soon'])).status, 2);
  assert.equal((await call(['.'])).status, 2);
  const outside = path.join(tmp, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'a.json'), JSON.stringify(doc('A', para('Hi.'))));
  const r = await call([outside, '--unchanged-for', '1d']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /is not in a git checkout/);
});
