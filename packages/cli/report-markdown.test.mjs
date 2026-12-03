// SPDX-License-Identifier: Apache-2.0
// report --markdown writes the folder health summary as escaped Markdown: the totals, a counts table, the worst docs,
// the dead links and orphans; with --since <ref> only the docs changed since the ref are listed.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LISTED, reportMarkdown } from './report-markdown.js';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-report-markdown-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp };
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[name];
Object.assign(env, { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const para = (content) => ({ type: 'paragraph', content });
const link = (href, value) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const dir = path.join(tmp, 'repo');
const put = (name, doc) => {
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'docs', name), JSON.stringify(doc));
};
const git = (...args) => execFileSync('git', ['-C', dir, ...args], { env, encoding: 'utf8' });
const cli = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, env, encoding: 'utf8' });

// home links to guide and to a missing page; guide links home; lone is invalid, an orphan, and its title holds | and `.
const title = 'Pipe | and `tick`';
put('home.json', { title: 'Home', blocks: [para([link('./guide.json', 'the guide'), { type: 'text', value: ' and ' }, link('./gone.json', 'a dead page')])] });
put('guide.json', { title: 'Guide', blocks: [para([link('./home.json', 'home')])] });
put('lone.json', { title, blocks: [{ type: 'nope' }, { type: 'nope' }] });
git('init', '-q', '-b', 'main');
git('add', '.');
git('commit', '-q', '-m', 'docs');

test('--markdown gives the totals, a counts table, the invalid doc first, the dead link and the orphan, escaped', () => {
  const r = cli('report', 'docs', '--markdown', '--no-config');
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout;
  assert.match(out, /^# Docs report\n\n3 docs; \d+ problems; 1 orphan; 1 dead link\n/);
  assert.match(out, /\| Check \| Problems \|\n\| --- \| ---: \|\n\| validate \| [1-9]\d* \|\n\| lint \| \d+ \|\n\| links \| 1 \|\n/);
  const worst = out.split('## Docs with the most problems\n\n')[1].split('\n## ')[0].split('\n');
  assert.equal(worst[0], '| File | Title | Words | Problems |');
  assert.match(worst[2], /^\| \[docs\/lone\.json\]\(docs\/lone\.json\) \| Pipe \\\| and \\`tick\\` \| 0 \| \d+ \|$/);
  assert.match(worst[3], /^\| \[docs\/home\.json\]\(docs\/home\.json\) \| Home \| 8 \| 1 \|$/);
  assert.ok(!out.includes(title), 'the title is escaped');
  assert.ok(!out.includes('guide.json) |'), 'a doc with no problem is not in the worst docs');
  assert.ok(out.includes('## Dead links\n\n- [docs/home.json](docs/home.json) at /blocks/0: ./gone.json is not there\n'), out);
  assert.ok(out.includes('## Orphans\n\n- [docs/lone.json](docs/lone.json)\n'), out);
});

test('-o puts the links relative to the Markdown file', () => {
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
  const r = cli('report', 'docs', '--markdown', '-o', 'out/report.md', '--no-config');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.readFileSync(path.join(dir, 'out', 'report.md'), 'utf8').includes('- [docs/lone.json](../docs/lone.json)\n'));
});

test('--since HEAD lists only the docs changed since, orphans and dead links still worked out over the folder', () => {
  put('home.json', { title: 'Home again', blocks: [para([link('./guide.json', 'the guide'), { type: 'text', value: ' and ' }, link('./gone.json', 'a dead page')])] });
  try {
    const r = cli('report', 'docs', '--markdown', '--since', 'HEAD', '--no-config');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^# Docs report\n\n1 doc changed since HEAD; 1 problem; 0 orphans; 1 dead link\n/);
    assert.match(r.stdout, /^\| \[docs\/home\.json\]\(docs\/home\.json\) \| Home again \| \d+ \| 1 \|$/m);
    assert.ok(!r.stdout.includes('lone.json') && !r.stdout.includes('guide.json'), r.stdout);
    assert.ok(r.stdout.includes('## Orphans\n\nNo orphans: every doc has a link to it.\n'));
  } finally {
    git('checkout', '-q', '--', 'docs/home.json');
  }
});

test('--since needs --markdown and a known ref; --json and --markdown do not go together', () => {
  assert.equal(cli('report', 'docs', '--since', 'HEAD').status, 2);
  assert.equal(cli('report', 'docs', '--json', '--markdown').status, 2);
  const r = cli('report', 'docs', '--markdown', '--since', 'no-such-ref');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--since no-such-ref: no such commit/);
});

test('each list stops at its cap with an "and N more" line', () => {
  const orphans = Array.from({ length: LISTED + 3 }, (_, i) => `d${i}.json`);
  const data = { summary: { docs: orphans.length, problems: { validate: 0 }, orphans: orphans.length, deadLinks: 0 }, docs: [], deadLinks: [], orphans };
  const out = reportMarkdown(data, { from: '/', pathOf: (f) => `/${f}` });
  assert.equal(out.match(/^- \[d\d+\.json\]/gm).length, LISTED);
  assert.ok(out.endsWith('- and 3 more\n'), out);
  assert.ok(out.includes('No doc has a problem.\n'));
});
