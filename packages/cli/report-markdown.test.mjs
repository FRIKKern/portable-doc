// SPDX-License-Identifier: Apache-2.0
// report --markdown writes the folder's health as escaped Markdown: the totals, a table of counts
// by check, the docs with the most problems, the dead links and orphans; --since lists only changed docs.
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
const put = (name, doc) => fs.writeFileSync(path.join(dir, 'docs', name), JSON.stringify(doc));
const git = (...args) => execFileSync('git', ['-C', dir, ...args], { env, encoding: 'utf8' });
const cli = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, env, encoding: 'utf8' });

// home links to guide and to a missing page; guide links home; lone is invalid, an orphan, and its title holds | and `.
fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
put('home.json', { title: 'Home', blocks: [para([link('./guide.json', 'the guide'), { type: 'text', value: ' and ' }, link('./gone.json', 'a dead page')])] });
put('guide.json', { title: 'Guide', blocks: [para([link('./home.json', 'home')])] });
put('lone.json', { title: 'A | b `c`', blocks: [{ type: 'nope' }] });
git('init', '-q', '-b', 'main');
git('add', '.');
git('commit', '-q', '-m', 'docs');

test('--markdown gives the totals, a counts table, the invalid doc first, the dead link and the orphan, escaped', () => {
  const r = cli('report', 'docs', '--markdown', '--no-config');
  assert.equal(r.status, 0, r.stderr);
  const json = JSON.parse(cli('report', 'docs', '--json', '--no-config').stdout);
  const p = json.summary.problems;
  const out = r.stdout;
  assert.ok(out.startsWith('# Docs report\n\n'), out);
  assert.ok(out.includes(`\n3 docs; problems: validate ${p.validate}, lint ${p.lint}, links 1; 1 orphan; 1 dead link\n`), out);
  assert.ok(out.includes(`| Check | Problems |\n| --- | ---: |\n| validate | ${p.validate} |\n| lint | ${p.lint} |\n| links | 1 |\n`), out);
  const worst = out.slice(out.indexOf('| File | Title | Words | Problems |')).split('\n');
  const lone = json.docs.find((d) => d.file.endsWith('lone.json'));
  assert.equal(worst[2], `| [docs/lone.json](docs/lone.json) | A \\| b \\\`c\\\` | 0 | ${lone.problems.length} |`, out);
  assert.match(worst[3], /^\| \[docs\/home\.json\]\(docs\/home\.json\) \| Home \| 8 \| 1 \|$/);
  assert.equal(worst[4], '', 'guide has no problems, so no row');
  assert.ok(out.includes('## Dead links\n\n- docs/home.json at /blocks/0: ./gone.json is not there\n'), out);
  assert.ok(out.includes('## Orphans\n\n- docs/lone.json\n'), out);
  assert.ok(!out.includes('A | b'), 'the | in the title is escaped');
});

test('-o links each doc from the folder the Markdown lands in; --json and --markdown together is a usage error', () => {
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
  const r = cli('report', 'docs', '--markdown', '-o', 'out/health.md', '--no-config');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.readFileSync(path.join(dir, 'out', 'health.md'), 'utf8').includes('| [docs/lone.json](../docs/lone.json) |'));
  assert.equal(cli('report', 'docs', '--markdown', '--json').status, 2);
});

test('--since HEAD lists only the docs changed since, as Markdown', () => {
  put('guide.json', { title: 'Guide', blocks: [para([link('./home.json', 'home'), { type: 'text', value: ' again' }])] });
  try {
    const r = cli('report', 'docs', '--markdown', '--since', 'HEAD', '--no-config');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stdout.startsWith('# Docs report since HEAD\n\n1 doc; problems: validate 0, lint 0, links 0; 0 orphans; 0 dead links\n'), r.stdout);
    assert.ok(r.stdout.includes('## Docs with the most problems\n\nNo problems.\n'), r.stdout);
    assert.ok(!r.stdout.includes('lone.json') && !r.stdout.includes('home.json'), r.stdout);
    assert.ok(r.stdout.includes('No dead links.') && r.stdout.includes('No orphans'), r.stdout);
    const bad = cli('report', 'docs', '--markdown', '--since', 'no-such-ref', '--no-config');
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /--since no-such-ref: no such commit/);
  } finally {
    git('checkout', '--', 'docs/guide.json');
  }
});
