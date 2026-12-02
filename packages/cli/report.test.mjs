// SPDX-License-Identifier: Apache-2.0
// report <folder> writes one offline HTML page (or --json) whose counts match check --json and graph --orphans.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { standalonePolicy } from './shared.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-report-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const para = (content) => ({ type: 'paragraph', content });
const link = (href, value) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const docs = path.join(tmp, 'docs');
fs.mkdirSync(docs);
const write = (name, doc) => fs.writeFileSync(path.join(docs, name), JSON.stringify(doc));
// home links to guide and to a missing page; guide links home; lone (an orphan) is invalid and has a title to escape.
const evil = '<script>alert("t&t")</script>';
write('home.json', { title: 'Home', blocks: [para([link('./guide.json', 'the guide'), { type: 'text', value: ' and ' }, link('./gone.json', 'a dead page')])] });
write('guide.json', { title: 'Guide', blocks: [para([link('./home.json', 'home')])] });
write('lone.json', { title: evil, blocks: [{ type: 'nope' }] });

test('the page counts what check --json and graph --orphans find, has a row per doc, escapes titles and carries the CSP', async () => {
  const out = path.join(tmp, 'report.html');
  const r = await call(['report', docs, '-o', out, '--no-config']);
  assert.equal(r.status, 0, r.stderr);
  const page = fs.readFileSync(out, 'utf8');
  const problems = JSON.parse((await call(['check', docs, '--json', '--no-config'])).stdout);
  const orphans = JSON.parse((await call(['graph', docs, '--orphans', '--json'])).stdout);
  assert.deepEqual(orphans, [path.join(docs, 'lone.json')]);
  const by = (check) => problems.filter((p) => p.check === check).length;
  assert.ok(by('validate') > 0 && by('links') === 1, JSON.stringify(problems));
  assert.ok(page.includes(`3 docs; problems: validate ${by('validate')}, lint ${by('lint')}, links ${by('links')}; 1 orphan; 1 dead link</p>`), page);
  assert.equal(page.match(/<details class="row/g).length, 3);
  assert.ok(!page.includes(evil) && !page.includes('<script>alert'), 'the title is escaped');
  assert.ok(page.includes('&#60;script&#62;alert(&#34;t&#38;t&#34;)&#60;/script&#62;'));
  assert.ok(page.includes(`<meta http-equiv="Content-Security-Policy" content="${standalonePolicy}">`));
  assert.doesNotMatch(page, /<(?:link|img|iframe)\b|src=|https?:\/\//, 'no outside assets');
  assert.match(page, /<h2>Orphans<\/h2>\n<ul>\n<li><code>[^<]*lone\.json<\/code><\/li>\n<\/ul>\n/);
});

test('--json holds the same data: counts, rows with words and links, dead links and orphans', async () => {
  const r = await call(['report', docs, '--json', '--no-config']);
  assert.equal(r.status, 0, r.stderr);
  const data = JSON.parse(r.stdout);
  const problems = JSON.parse((await call(['check', docs, '--json', '--no-config'])).stdout);
  assert.deepEqual(data.summary, { docs: 3, problems: { validate: problems.filter((p) => p.check === 'validate').length, lint: problems.filter((p) => p.check === 'lint').length, links: 1 }, orphans: 1, deadLinks: 1 });
  assert.deepEqual(data.docs.flatMap((d) => d.problems.map((p) => ({ file: d.file, ...p }))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))), [...problems].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
  assert.deepEqual(data.docs.map((d) => [path.basename(d.file), d.title, d.words, d.in, d.out]), [['guide.json', 'Guide', 2, 1, 1], ['home.json', 'Home', 8, 1, 1], ['lone.json', evil, 0, 0, 0]]);
  assert.deepEqual(data.deadLinks, [{ file: path.join(docs, 'home.json'), path: '/blocks/0', message: './gone.json is not there' }]);
  assert.deepEqual(data.orphans, [path.join(docs, 'lone.json')]);
});

test('--fail-on problems exits 1 when a check lists one; another value is a usage error', async () => {
  assert.equal((await call(['report', docs, '--json', '--fail-on', 'problems', '--no-config'])).status, 1);
  const clean = path.join(tmp, 'clean');
  fs.mkdirSync(clean);
  fs.writeFileSync(path.join(clean, 'a.json'), JSON.stringify({ blocks: [para([{ type: 'text', value: 'Fine.' }])] }));
  assert.equal((await call(['report', clean, '--json', '--fail-on', 'problems', '--no-config'])).status, 0);
  const bad = await call(['report', docs, '--fail-on', 'warnings']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--fail-on takes problems, not warnings/);
});
