// SPDX-License-Identifier: Apache-2.0
// master-ref blocks: check's master check names a master that is not there, one outside the doc's folder
// and a master whose meta.version moved on; render writes "Based on <master title> v<version>" linking the
// master; links and graph count the master as a link. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { compareVersions } from './master-ref.js';

// Each call runs the CLI from the temp folder, which has a .git so the config search stops there.
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'master-ref-')));
fs.mkdirSync(path.join(dir, '.git'));
async function call(...args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const write = (name, doc) => {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);
};
const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const derived = (master, version) => ({ title: 'Harbour policy', blocks: [{ type: 'master-ref', master, version }, para('Boats moor at the east quay.')] });

write('docs/templates/policy.json', { title: 'Policy template', meta: { version: '4.1.0' }, blocks: [para('Every boat moors at a quay.')] });
write('docs/old.json', derived('./templates/policy.json', '2.0.0'));
write('docs/current.json', derived('./templates/policy.json', '4.1.0'));
write('docs/gone.json', derived('./templates/lost.json', '1.0.0'));
write('docs/outside.json', derived('../outside.json', '1.0.0'));
write('outside.json', { title: 'Outside', meta: { version: '9.0.0' }, blocks: [para('Not in the folder.')] });

const masterRows = async (...args) => {
  const r = await call('check', ...args, '--json');
  return JSON.parse(r.stdout).filter((p) => p.check === 'master').map((p) => ({ file: path.basename(p.file), rule: p.rule, path: p.path, message: p.message }));
};

test('check names an outdated master with both versions, a missing master and one outside the folder; a matching version passes', async () => {
  const rows = await masterRows('docs');
  const of = (file) => rows.filter((p) => p.file === file);
  assert.deepEqual(of('old.json').map((p) => [p.rule, p.path]), [['master-outdated', '/blocks/0']]);
  assert.match(of('old.json')[0].message, /derived from v2\.0\.0 of .*templates\/policy\.json.*, master is now v4\.1\.0/);
  assert.deepEqual(of('current.json'), []);
  assert.deepEqual(of('gone.json').map((p) => p.rule), ['master-missing']);
  assert.match(of('gone.json')[0].message, /lost\.json.* is not there/);
  assert.deepEqual(of('outside.json').map((p) => p.rule), ['master-outside']);
  assert.match(of('outside.json')[0].message, /outside\.json.* is not a doc inside this doc's folder/);
  assert.equal((await call('check', 'docs/current.json', '--only', 'master')).status, 0);
  assert.equal((await call('check', 'docs/old.json', '--only', 'master')).status, 1);
});

test('--skip master leaves the check out, and --rule picks one of its rules', async () => {
  assert.deepEqual(await masterRows('docs', '--skip', 'master'), []);
  assert.deepEqual((await masterRows('docs', '--rule', 'master-missing')).map((p) => p.file), ['gone.json']);
});

test('a folder without master-refs runs no master check', async () => {
  const r = await call('check', 'docs/templates');
  assert.doesNotMatch(r.stdout + r.stderr, /master/);
});

test('versions compare as semver when both parse, else as strings for equality only', () => {
  assert.ok(compareVersions('2.0.0', '4.1.0') < 0);
  assert.ok(compareVersions('v4.1.0', '4.1.0') === 0);
  assert.ok(compareVersions('4.10.0', '4.9.1') > 0);
  assert.ok(compareVersions('1.0.0-rc.1', '1.0.0') < 0);
  assert.ok(compareVersions('1.0.0-rc.2', '1.0.0-rc.10') < 0);
  assert.equal(compareVersions('spring', 'spring'), 0);
  assert.ok(Number.isNaN(compareVersions('spring', 'autumn')));
});

test('render writes "Based on <master title> v<version>" linking the master, in Markdown, text and email', async () => {
  const md = await call('render', 'docs/old.json', '--format', 'markdown');
  assert.equal(md.status, 0, md.stderr);
  assert.match(md.stdout, /Based on \[Policy template\]\(\.\/templates\/policy\.json\) v2\.0\.0/);
  const text = await call('render', 'docs/old.json', '--format', 'text');
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /Based on Policy template/);
  assert.match(text.stdout, /v2\.0\.0/);
  const email = await call('render', 'docs/old.json', '--format', 'email');
  assert.equal(email.status, 0, email.stderr);
  assert.match(email.stdout, /Based on[\s\S]*Policy template[\s\S]*v2\.0\.0/);
  // A master outside the folder is never read: its address stays words, unlinked.
  const outside = await call('render', 'docs/outside.json', '--format', 'markdown');
  assert.match(outside.stdout, /Based on \.\.\/outside\.json v1\.0\.0/);
  assert.doesNotMatch(outside.stdout, /Outside/);
  // The doc file itself is unchanged.
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'docs/old.json'), 'utf8')).blocks[0].type, 'master-ref');
});

// HTML goes through @portable-doc/react, which CI builds before the tests.
test('render --format html links the master title in the Based on line', async () => {
  const html = await call('render', 'docs/old.json', '--format', 'html');
  assert.equal(html.status, 0, html.stderr);
  assert.match(html.stdout, /Based on <a [^>]*href="\.\/templates\/policy\.json"[^>]*>Policy template<\/a> v2\.0\.0/);
});

test('links lists the master, and graph counts it as an edge', async () => {
  const links = await call('links', 'docs/old.json', '--json');
  assert.equal(links.status, 0, links.stderr);
  const listed = JSON.parse(links.stdout);
  const hrefs = (Array.isArray(listed) ? listed.flatMap((d) => d.links ?? [d]) : listed.links).map((l) => l.href);
  assert.ok(hrefs.includes('./templates/policy.json'), hrefs.join(', '));
  const graph = await call('graph', 'docs', '--json');
  assert.equal(graph.status, 0, graph.stderr);
  const { edges } = JSON.parse(graph.stdout);
  assert.deepEqual(edges.filter((e) => path.basename(e.to) === 'policy.json').map((e) => [path.basename(e.from), e.href]).sort(), [['current.json', './templates/policy.json'], ['old.json', './templates/policy.json']]);
});

test('a master reached through a symlink out of the folder is master-outside: not read, and no title of it rendered', async (t) => {
  if (process.platform === 'win32') return t.skip('symlinks need rights on Windows');
  write('secret/master.json', { title: 'Secret master title', meta: { version: '7.0.0' }, blocks: [para('Not in the folder.')] });
  write('linked/derived.json', derived('./m.json', '1.0.0'));
  fs.symlinkSync(path.join(dir, 'secret/master.json'), path.join(dir, 'linked/m.json'));
  write('linked/via-folder.json', derived('./sub/master.json', '1.0.0'));
  fs.symlinkSync(path.join(dir, 'secret'), path.join(dir, 'linked/sub'), 'dir');
  const rows = await masterRows('linked');
  assert.deepEqual(rows.filter((p) => p.file === 'derived.json').map((p) => p.rule), ['master-outside']);
  assert.deepEqual(rows.filter((p) => p.file === 'via-folder.json').map((p) => p.rule), ['master-outside']);
  assert.equal(rows.some((p) => /7\.0\.0/.test(p.message)), false);
  for (const name of ['linked/derived.json', 'linked/via-folder.json']) {
    const md = await call('render', name, '--format', 'markdown');
    assert.equal(md.status, 0, md.stderr);
    assert.doesNotMatch(md.stdout, /Secret master title/);
  }
});
