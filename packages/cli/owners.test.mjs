// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's owners: the last matching entry wins; check, lint and report group or filter by them,
// check --json carries them, owners lists them, and a bad glob is a config error.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { parseConfig } from './config-parse.js';
import { main } from './index.js';
import { ownersOf } from './owners.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-owners-')));
const back = process.cwd();
process.chdir(tmp);
after(() => {
  process.chdir(back);
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const words = (value) => [{ type: 'text', value }];
// A heading jump (h2 then h4): one lint problem.
const jumpy = { title: 'Jumpy', blocks: [{ type: 'heading', level: 2, content: words('Tides') }, { type: 'heading', level: 4, content: words('Times') }] };
const clean = { title: 'Clean', blocks: [{ type: 'paragraph', content: words('The users of the harbour.') }] };
const put = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
};
const OWNERS = [{ path: 'docs/api/**', owners: ['api-team'] }, { path: 'docs/api/auth.json', owners: ['security-team'] }];
put('portable-doc.json', { owners: OWNERS });
put('docs/api/auth.json', jumpy);
put('docs/api/users.json', clean);
put('docs/intro.json', jumpy);

test('the last matching entry wins: auth.json gets the second, the rest of docs/api the first, intro none', () => {
  const whose = ownersOf({ dir: tmp, owners: OWNERS });
  assert.deepEqual(whose('docs/api/auth.json'), ['security-team']);
  assert.deepEqual(whose('docs/api/users.json'), ['api-team']);
  assert.deepEqual(whose('docs/intro.json'), []);
  // A folder glob without ** matches the docs under it too, as exclude's do.
  assert.deepEqual(ownersOf({ dir: tmp, owners: [{ path: 'docs/api', owners: ['a'] }] })('docs/api/users.json'), ['a']);
});

test('check --by-owner groups the problems under each owner, A to Z, then Unowned, with counts', async () => {
  const r = await call(['check', 'docs', '--by-owner']);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.split('\n');
  const head = (owner) => lines.findIndex((l) => l.startsWith(`${owner}: `));
  assert.ok(lines.includes('security-team: 1 problem in 1 doc'), r.stdout);
  assert.ok(lines.includes('Unowned: 1 problem in 1 doc'), r.stdout);
  assert.equal(head('api-team'), -1, 'api-team has no problems, so no group');
  assert.ok(head('security-team') < head('Unowned'));
  assert.match(lines[head('security-team') + 1], /^ {2}docs\/api\/auth\.json: lint heading-jump at /);
  assert.match(lines[head('Unowned') + 1], /^ {2}docs\/intro\.json: lint heading-jump at /);
  assert.ok(lines.includes('lint: 2 problems'), 'the per-check counts follow');
});

test('lint --by-owner groups its lines the same way', async () => {
  const r = await call(['lint', 'docs', '--by-owner']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^security-team: 1 problem in 1 doc\n {2}docs\/api\/auth\.json: heading-jump at /m);
  assert.match(r.stdout, /^Unowned: 1 problem in 1 doc\n {2}docs\/intro\.json: heading-jump at /m);
});

test('check --owner keeps only that owner\'s docs and exits by their problems', async () => {
  const api = await call(['check', 'docs', '--owner', 'api-team']);
  assert.deepEqual([api.status, api.stdout.includes('auth.json'), api.stdout.includes('intro.json')], [0, false, false], api.stdout + api.stderr);
  const security = await call(['check', 'docs', '--owner', 'security-team', '--json']);
  assert.equal(security.status, 1, security.stderr);
  assert.deepEqual([...new Set(JSON.parse(security.stdout).map((p) => p.file))], ['docs/api/auth.json']);
  const typo = await call(['check', 'docs', '--owner', 'api-tem']);
  assert.equal(typo.status, 2);
  assert.match(typo.stderr, /--owner api-tem: portable-doc\.json's owners do not name it; they name api-team, security-team/);
});

test('check --json gives each problem its doc\'s owners', async () => {
  const r = await call(['check', 'docs', '--json']);
  assert.equal(r.status, 1, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows.map((p) => [p.file, p.owners]), [['docs/api/auth.json', ['security-team']], ['docs/intro.json', []]]);
});

test('owners lists each doc with its owners, --unowned only those with none, --json as { file, owners }', async () => {
  const r = await call(['owners', 'docs']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'docs/api/auth.json: security-team\ndocs/api/users.json: api-team\ndocs/intro.json: (none)\n');
  const unowned = await call(['owners', 'docs', '--unowned']);
  assert.deepEqual([unowned.status, unowned.stdout], [0, 'docs/intro.json\n']);
  const json = await call(['owners', 'docs', '--unowned', '--json']);
  assert.deepEqual(JSON.parse(json.stdout), [{ file: 'docs/intro.json', owners: [] }]);
});

test('a bad owners glob or entry is a config error naming where', async () => {
  for (const [entry, at] of [
    [{ path: '../shared/**', owners: ['a'] }, ['owners', 0, 'path']],
    [{ path: '/docs/**', owners: ['a'] }, ['owners', 0, 'path']],
    [{ path: 'docs/{a,b}/**', owners: ['a'] }, ['owners', 0, 'path']],
    [{ path: 'docs/**', owners: [] }, ['owners', 0, 'owners']],
    [{ path: 'docs/**', owner: ['a'] }, ['owners', 0, 'owner']],
  ]) assert.throws(() => parseConfig({ owners: [entry] }), (e) => JSON.stringify(e.at) === JSON.stringify(at), JSON.stringify(entry));
  const dir = path.join(tmp, 'bad');
  put(path.join(dir, 'portable-doc.json'), { owners: [{ path: '../up/**', owners: ['a'] }] });
  put(path.join(dir, 'a.json'), clean);
  process.chdir(dir);
  try {
    const r = await call(['check', 'a.json']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /owners\[0\]\.path" must be a glob from this file's folder/);
  } finally {
    process.chdir(tmp);
  }
});

test('the report page has an Owners table: owner, docs, problems, words', async () => {
  const r = await call(['report', 'docs']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<h2>Owners<\/h2>\n<table class="owners"><thead><tr><th>Owner<\/th><th>Docs<\/th><th>Problems<\/th><th>Words<\/th><\/tr><\/thead>/);
  assert.match(r.stdout, /<tr><td>api-team<\/td><td>1<\/td><td>0<\/td><td>5<\/td><\/tr>/);
  assert.match(r.stdout, /<tr><td>security-team<\/td><td>1<\/td><td>1<\/td><td>\d+<\/td><\/tr>\n<tr><td>Unowned<\/td><td>1<\/td><td>1<\/td>/);
  const json = JSON.parse((await call(['report', 'docs', '--json'])).stdout);
  assert.deepEqual(json.owners.map((o) => o.owner), ['api-team', 'security-team', 'Unowned']);
  assert.equal((await call(['report', 'docs', '--by-owner', '--markdown'])).status, 2);
});
