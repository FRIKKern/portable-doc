// SPDX-License-Identifier: Apache-2.0
// digest writes one email of the docs published or changed since a day or a git commit: an HTML part
// from the email writer and a plain-text part wrapped at 72 with numbered link notes.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-digest-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git the command spawns: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

const LONG = 'The tide tables for the whole harbour now list every berth, every crane and every fuel dock, so a skipper plans a week ahead.';
const doc = (title, meta, text) => ({ title, meta, blocks: [{ type: 'paragraph', text }] });
// Four docs: two dated after the day, one draft after it, one older.
const DOCS = {
  'tides.json': doc('Tide tables', { date: '2026-11-20', tags: ['harbour'] }, LONG),
  'guides/fuel.json': doc('Fuel dock', { date: '2026-10-01', updated: '2026-11-25', tags: ['fuel'] }, 'Pump hours changed.'),
  'draft.json': doc('Not yet', { date: '2026-11-22', draft: true }, 'A draft.'),
  'old.json': doc('Old news', { date: '2026-10-02' }, 'Last month.'),
};
const put = (dir, docs) => {
  for (const [name, d] of Object.entries(docs)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), `${JSON.stringify(d, null, 2)}\n`);
  }
};
const folder = path.join(tmp, 'docs');
put(folder, DOCS);

/** The .eml's parts by type, each base64 decoded. */
function parts(eml) {
  const boundary = /boundary="([^"]+)"/.exec(eml)[1];
  const out = {};
  for (const chunk of eml.split(`--${boundary}`).slice(1, -1)) {
    const [head, body] = chunk.split('\r\n\r\n');
    out[/Content-Type: ([^;]+)/.exec(head)[1]] = Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8');
  }
  return out;
}

test('digest writes a .eml of the docs since a day: linked titles, excerpts and dates, newest first, the text wrapped at 72 with link notes', async () => {
  const fetched = [];
  const saved = globalThis.fetch;
  globalThis.fetch = async (url) => (fetched.push(url), new Response(''));
  const out = path.join(tmp, 'out', 'digest.eml');
  const r = await call(['digest', folder, '--since', '2026-11-01', '--base-url', 'https://example.org/docs', '-o', out]).finally(() => (globalThis.fetch = saved));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fetched, []);
  assert.equal(r.stderr, `${out}: 2 docs\n`);
  const eml = fs.readFileSync(out, 'utf8');
  assert.match(eml, /^MIME-Version: 1\.0\r\nSubject: Docs since 2026-11-01\r\nX-Unsent: 1\r\nContent-Type: multipart\/alternative; boundary="/);
  const { 'text/html': html, 'text/plain': text } = parts(eml);
  assert.match(html, /<a href="https:\/\/example.org\/docs\/guides\/fuel.html" style="[^"]+">Fuel dock<\/a>[\s\S]*Pump hours changed\.[\s\S]*Updated 2026-11-25/);
  assert.match(html, /<a href="https:\/\/example.org\/docs\/tides.html" style="[^"]+">Tide tables<\/a>[\s\S]*The tide tables for the whole harbour[\s\S]*2026-11-20/);
  assert.ok(html.indexOf('Fuel dock') < html.indexOf('Tide tables'), 'newest first');
  assert.match(html, /<div style="max-width:600px;/);
  assert.doesNotMatch(html + text, /Not yet|Old news/);
  assert.ok(text.split('\n').every((line) => line.length <= 72), text);
  assert.match(text, /^Docs since 2026-11-01\n/);
  assert.match(text, /Fuel dock \[1\]/);
  assert.match(text, /Tide tables \[2\]/);
  assert.match(text, /\[1\] https:\/\/example.org\/docs\/guides\/fuel.html\n/);
  assert.match(text, /\[2\] https:\/\/example.org\/docs\/tides.html\n/);
  assert.ok(!text.includes(LONG) && text.replace(/\s+/g, ' ').includes(LONG), 'the excerpt wraps');
});

test('digest --by tag groups the docs under each tag, and --html and --text write the parts as files', async () => {
  const html = path.join(tmp, 'tag.html');
  const textFile = path.join(tmp, 'tag.txt');
  const r = await call(['digest', folder, '--since', '2026-11-01', '--base-url', 'https://example.org/docs/', '--by', 'tag', '--title', 'Harbour news', '--html', html, '--text', textFile]);
  assert.equal(r.status, 0, r.stderr);
  const text = fs.readFileSync(textFile, 'utf8');
  assert.match(text, /^Harbour news\n[\s\S]*\nfuel\n[\s\S]*Fuel dock \[1\][\s\S]*\nharbour\n[\s\S]*Tide tables \[2\]/);
  assert.match(fs.readFileSync(html, 'utf8'), /<h2 style="[^"]+">fuel<\/h2><h3 style="[^"]+"><a href="https:\/\/example.org\/docs\/guides\/fuel.html"/);
});

test('digest --since a git commit picks the docs added or changed since it', async () => {
  const dir = path.join(tmp, 'repo');
  put(dir, DOCS);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args]);
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 'First');
  put(dir, { 'old.json': doc('Old news', { date: '2026-10-02' }, 'Rewritten today.'), 'new.json': doc('Brand new', {}, 'Just added.') });
  const r = await call(['digest', dir, '--since', 'HEAD', '--base-url', 'https://example.org/']);
  assert.equal(r.status, 0, r.stderr);
  const { 'text/plain': text } = parts(r.stdout);
  assert.match(text, /^Docs since HEAD\n/);
  assert.match(text, /Old news \[1\][\s\S]*Brand new \[2\]/);
  assert.doesNotMatch(text, /Tide tables|Fuel dock|Not yet/);
  const missing = await call(['digest', dir, '--since', 'no-such-ref', '--base-url', 'https://example.org/']);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /--since no-such-ref: no such commit/);
});

test('digest refuses a bad --since day, --by value, or -o with --html', async () => {
  const base = ['digest', folder, '--base-url', 'https://example.org/'];
  for (const [extra, said] of [[['--since', '2026-02-31'], /no day of the calendar/], [['--since', '2026-11-01', '--by', 'author'], /--by takes tag/], [['--since', '2026-11-01', '-o', 'a.eml', '--html', 'a.html'], /-o writes one \.eml/], [[], /--since/]]) {
    const r = await call([...base, ...extra]);
    assert.equal(r.status, 2, extra.join(' '));
    assert.match(r.stderr, said);
  }
});
