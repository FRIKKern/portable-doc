// SPDX-License-Identifier: Apache-2.0
// report --markdown writes the folder's health as escaped Markdown: totals, counts, the worst docs, dead links and orphans;
// with --since only the docs changed since the ref are listed.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-report-md-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp };
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[name];
Object.assign(env, { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const para = (content) => ({ type: 'paragraph', content });
const link = (href, value) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const dir = path.join(tmp, 'repo');
fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
const write = (name, doc) => fs.writeFileSync(path.join(dir, 'docs', name), JSON.stringify(doc));
const git = (...args) => execFileSync('git', ['-C', dir, ...args], { env, encoding: 'utf8' });
const cli = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, env, encoding: 'utf8' });

// home links to guide and to a missing page; guide links home; lone (an orphan) is invalid and has a title holding | and `.
write('home.json', { title: 'Home', blocks: [para([link('./guide.json', 'the guide'), { type: 'text', value: ' and ' }, link('./gone.json', 'a dead page')])] });
write('guide.json', { title: 'Guide', blocks: [para([link('./home.json', 'home')])] });
write('lone.json', { title: 'Pipes | and `ticks`', blocks: [{ type: 'nope' }, { type: 'nope' }] });

test('--markdown gives the totals, a counts table, the invalid doc first, the dead link and the orphan, all escaped', () => {
  const r = cli('report', 'docs', '--markdown', '--no-config');
  assert.equal(r.status, 0, r.stderr);
  const data = JSON.parse(cli('report', 'docs', '--json', '--no-config').stdout);
  const p = data.summary.problems;
  const md = r.stdout;
  assert.match(md, /^# Docs report\n/);
  assert.ok(md.includes(`3 docs; problems: validate ${p.validate}, lint ${p.lint}, links 1; 1 orphan; 1 dead link\n`), md);
  assert.ok(md.includes(`| Check | Problems |\n|---|---:|\n| validate | ${p.validate} |\n| lint | ${p.lint} |\n| links | 1 |\n`), md);
  const rows = md.split('\n').filter((l) => l.startsWith('| [docs/'));
  const lone = data.docs.find((d) => d.file.endsWith('lone.json'));
  assert.equal(rows[0], `| [docs/lone.json](docs/lone.json) | Pipes \\| and \\\`ticks\\\` | 0 | ${lone.problems.length} |`, md);
  assert.ok(md.includes('## Dead links\n\n- [docs/home.json](docs/home.json) at /blocks/0: ./gone.json is not there\n'), md);
  assert.ok(md.includes('## Orphans\n\n- [docs/lone.json](docs/lone.json)\n'), md);
  assert.doesNotMatch(md, /Pipes \|/, 'no raw | from a title');
});

test('-o puts the links relative to the Markdown file; --json and --markdown together is a usage error', () => {
  fs.mkdirSync(path.join(dir, 'out'));
  const r = cli('report', 'docs', '--markdown', '--no-config', '-o', 'out/health.md');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.readFileSync(path.join(dir, 'out', 'health.md'), 'utf8').includes('- [docs/lone.json](../docs/lone.json)\n'));
  assert.equal(cli('report', 'docs', '--markdown', '--json').status, 2);
  assert.equal(cli('report', 'docs', '--since', 'HEAD').status, 2, '--since goes with --markdown');
});

test('--since HEAD lists only the docs changed since, and refuses outside a checkout or an unknown ref', () => {
  assert.equal(cli('report', 'docs', '--markdown', '--since', 'HEAD').status, 2, 'not a checkout yet');
  git('init', '-q', '-b', 'main');
  git('add', '.');
  git('commit', '-q', '-m', 'docs');
  write('guide.json', { title: 'Guide, edited', blocks: [para([link('./home.json', 'home again')])] });
  const r = cli('report', 'docs', '--markdown', '--since', 'HEAD', '--no-config');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes('Docs changed since HEAD.'), r.stdout);
  assert.ok(r.stdout.includes('1 doc; problems: validate 0, lint 0, links 0; 0 orphans; 0 dead links\n'), r.stdout);
  assert.ok(r.stdout.includes('No doc has a problem.\n'), r.stdout);
  assert.doesNotMatch(r.stdout, /lone\.json|home\.json/);
  assert.equal(cli('report', 'docs', '--markdown', '--since', 'no-such-ref').status, 2);
});
