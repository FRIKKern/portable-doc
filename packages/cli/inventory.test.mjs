// SPDX-License-Identifier: Apache-2.0
// portable-doc inventory: one row per doc, its counts equal to what stats, links, graph and check give, its last change
// and author from git, and a CSV a spreadsheet opens safely. Synthetic docs in a temp git repo.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { COLUMNS } from './commands/inventory.js';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-inventory-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
// The git the command spawns: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_AUTHOR_NAME: 'Harbour Master', GIT_AUTHOR_EMAIL: 'harbour@example.com', GIT_COMMITTER_NAME: 'Harbour Master', GIT_COMMITTER_EMAIL: 'harbour@example.com', GIT_COMMITTER_DATE: '2026-11-02T10:00:00+00:00', GIT_AUTHOR_DATE: '2026-11-02T10:00:00+00:00' });

const t = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'link', href, children: [t(words)] });
const DOCS = {
  'a.json': { title: '=Tides', meta: { owner: 'Ops', tags: ['tides', 'boats'], summary: 'When the water turns.' }, blocks: [{ type: 'heading', level: 1, text: 'Tides' }, { type: 'paragraph', content: [t('See '), link('./b.json', 'the dock'), t(' and '), link('./c.json', 'the fuel')] }, { type: 'heading', level: 1, text: 'Moon' }] },
  'b.json': { title: 'Fuel, "dock"', blocks: [{ type: 'paragraph', text: 'Diesel is sold at the north pier from six in the morning.' }] },
  'c.json': { title: 'Fuel', blocks: [{ type: 'paragraph', content: [link('./b.json', 'The dock'), t(' and '), link('./gone.json', 'a page that left')] }] },
  'd.json': { title: 'Pier', meta: { kind: 'guide' }, blocks: [{ type: 'heading', level: 1, text: 'Pier' }, { type: 'image', src: './pier.png' }] },
};
const dir = path.join(tmp, 'docs');
fs.mkdirSync(dir);
for (const [name, doc] of Object.entries(DOCS)) fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);
for (const args of [['init', '-q'], ['add', '.'], ['commit', '-q', '-m', 'Add the docs']]) execFileSync('git', ['-C', dir, ...args]);

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (x) => void (r.stdout += x), stderr: (x) => void (r.stderr += x), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

/** RFC 4180 text as rows of fields. */
function parseCsv(text) {
  const rows = [[]];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') rows.at(-1).push(field), (field = '');
    else if (c === '\r' && text[i + 1] === '\n') rows.at(-1).push(field), (field = ''), rows.push([]), i++;
    else field += c;
  }
  rows.pop();
  return rows;
}

const base = (f) => path.basename(f);

test('four docs give four rows whose words, links and problems equal stats, links, graph and check', async () => {
  const r = await call(['inventory', dir, '--format', 'json', '--no-config']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows.map((x) => base(x.path)), ['a.json', 'b.json', 'c.json', 'd.json']);
  assert.deepEqual(Object.keys(rows[0]), COLUMNS);
  const stats = JSON.parse((await call(['stats', dir, '--json', '--no-config'])).stdout).docs;
  const links = JSON.parse((await call(['links', dir, '--json'])).stdout);
  const graph = JSON.parse((await call(['graph', dir, '--json'])).stdout).nodes;
  const problems = JSON.parse((await call(['check', dir, '--json', '--no-config'])).stdout);
  for (const row of rows) {
    const name = base(row.path);
    const s = stats.find((x) => base(x.file) === name);
    assert.deepEqual([row.words, row.minutes, row.images], [s.words, s.minutes, s.images], name);
    assert.equal(row.links_out, links.find((x) => base(x.file) === name).links.length, name);
    assert.equal(row.links_in, graph.find((x) => base(x.file) === name).in, name);
    assert.equal(row.problems, problems.filter((p) => base(p.file) === name).length, name);
  }
  const [a, b, c, d] = rows;
  assert.deepEqual([a.links_out, a.links_in, b.links_in, c.links_out], [2, 0, 2, 2]);
  assert.ok(c.problems >= 1 && d.problems >= 1, 'a dead link and an image with no alt text are problems');
  assert.deepEqual([a.sections, a.owner, a.tags, a.summary], [2, 'Ops', ['tides', 'boats'], 'When the water turns.']);
  assert.deepEqual([d.kind, b.summary], ['guide', 'Diesel is sold at the north pier from six in the morning.']);
  for (const row of rows) assert.deepEqual([Date.parse(row.last_change), row.last_author], [Date.parse('2026-11-02T10:00:00Z'), 'Harbour Master'], base(row.path));
});

test('the CSV has a BOM, a header, a row per doc, neutralised formulas and quoted commas and quotes, the same rows as the JSON', async () => {
  const r = await call(['inventory', dir, '--no-config']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.startsWith('\ufeffpath,title,'), 'a BOM, then the header');
  assert.match(r.stdout, /,'=Tides,/);
  assert.match(r.stdout, /,"Fuel, ""dock""",/);
  const [head, ...rows] = parseCsv(r.stdout.slice(1));
  assert.deepEqual(head, COLUMNS);
  const json = JSON.parse((await call(['inventory', dir, '--format', 'json', '--no-config'])).stdout);
  const plain = (x) => COLUMNS.map((k) => (Array.isArray(x[k]) ? x[k].join(', ') : String(x[k])));
  assert.deepEqual(rows.map((x) => x.map((f) => f.replace(/^'(?=[=+\-@])/, ''))), json.map(plain));
});

test('--columns picks and orders the columns; -o writes the sheet; a bad column or format is a usage error', async () => {
  const r = await call(['inventory', dir, '--columns', 'path,title,words', '--no-config']);
  assert.deepEqual(parseCsv(r.stdout.slice(1)).map((x) => x.length), [3, 3, 3, 3, 3]);
  assert.ok(r.stdout.startsWith('\ufeffpath,title,words\r\n'));
  const json = JSON.parse((await call(['inventory', dir, '--format', 'json', '--columns', 'words,path', '--no-config'])).stdout);
  assert.deepEqual(Object.keys(json[0]), ['words', 'path']);
  const out = path.join(tmp, 'sheet.json');
  assert.equal((await call(['inventory', dir, '-o', out, '--no-config'])).status, 0);
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).length, 4, 'a .json -o writes JSON');
  const bad = await call(['inventory', dir, '--columns', 'path,colour']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /no column "?colour"?; the columns: path, title/);
  assert.equal((await call(['inventory', dir, '--format', 'xlsx'])).status, 2);
});

test('outside git a doc\'s last change is its file time, with no author', async () => {
  const loose = path.join(tmp, 'loose');
  fs.mkdirSync(loose);
  fs.writeFileSync(path.join(loose, 'e.json'), JSON.stringify({ title: 'Ebb', blocks: [] }));
  const when = new Date('2026-10-01T08:00:00Z');
  fs.utimesSync(path.join(loose, 'e.json'), when, when);
  const [row] = JSON.parse((await call(['inventory', loose, '--format', 'json', '--no-config'])).stdout);
  assert.deepEqual([row.last_change, row.last_author], [when.toISOString(), '']);
});
