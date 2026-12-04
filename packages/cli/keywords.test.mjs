// SPDX-License-Identifier: Apache-2.0
// portable-doc keywords: ranks each doc's distinctive terms by TF-IDF, --write fills meta.keywords, and
// render --standalone and feed carry them.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { keywordsTag } from './social-meta.js';
import { main } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const doc = (title, ...texts) => ({ title, meta: { date: '2026-12-01' }, blocks: [{ type: 'heading', level: 1, content: [t(title)] }, ...texts.map(p)] });
// Every doc says "guide" and "service"; only the first is about rate limits.
const DOCS = {
  'limits.json': doc(
    'Rate limits',
    'Each service guide sets a rate limit per key. Past the rate limit, calls wait 30 seconds.',
    'A rate limit resets each minute.',
  ),
  'tides.json': doc('Tides', 'This service guide lists high tide and low tide for the moorings.'),
  'fuel.json': doc('Fuel', 'This service guide names the fuel dock and its diesel prices.'),
  'cafe.json': doc('Cafe', 'This service guide names the cafe by the office.'),
  'office.json': doc('Office', 'This service guide says when the office opens.'),
};
DOCS['limits.json'].blocks.push({ type: 'code', language: 'js', code: 'throttle(request, 429)' }, { type: 'paragraph', content: [{ type: 'text', value: 'throttle', marks: ['code'] }, t(' it.')] });

/** A temp git root holding DOCS under docs/. */
function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keywords-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
  for (const [name, d] of Object.entries(DOCS)) fs.writeFileSync(path.join(dir, 'docs', name), `${JSON.stringify(d, null, 2)}\n`);
  return dir;
}

async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (x) => void (r.stdout += x), stderr: (x) => void (r.stderr += x), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const read = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, 'docs', name), 'utf8'));
const termsOf = (rows, name) => rows.find((r) => r.doc === name).keywords.map((k) => k.term);

test('a doc about rate limits ranks "rate limit" first, and words every doc holds not at all', async () => {
  const dir = folder();
  const r = await call(dir, ['keywords', 'docs', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows.map((x) => x.doc), ['docs/cafe.json', 'docs/fuel.json', 'docs/limits.json', 'docs/office.json', 'docs/tides.json']);
  const terms = termsOf(rows, 'docs/limits.json');
  assert.equal(terms[0], 'rate limit');
  for (const shared of ['service', 'guide']) for (const row of rows) assert.ok(!termsOf(rows, row.doc).includes(shared), `${shared} in ${row.doc}`);
  for (const row of rows) for (const k of row.keywords) assert.equal(k.score, Math.round(k.score * 100) / 100);
  const text = await call(dir, ['keywords', 'docs', '--doc', 'docs/limits.json', '--top', '1']);
  assert.match(text.stdout, /^docs\/limits\.json\n {2}\d+\.\d\d {2}rate limit\n$/);
});

test('numbers and words written in code are left out; a plural merges into its singular', async () => {
  const dir = folder();
  const rows = JSON.parse((await call(dir, ['keywords', 'docs', '--json', '--top', '30'])).stdout);
  const terms = termsOf(rows, 'docs/limits.json');
  for (const left of ['30', '429', 'throttle', 'request', 'js', 'limits', 'rate limits']) assert.ok(!terms.includes(left), `${left} listed`);
  assert.ok(terms.includes('key'));
});

test('--write sets meta.keywords and leaves a doc with keywordsManual alone', async () => {
  const dir = folder();
  const manual = read(dir, 'tides.json');
  manual.meta = { ...manual.meta, keywords: ['harbour'], keywordsManual: true };
  fs.writeFileSync(path.join(dir, 'docs', 'tides.json'), `${JSON.stringify(manual, null, 2)}\n`);
  const r = await call(dir, ['keywords', 'docs', '--write', '--top', '3']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(read(dir, 'limits.json').meta.keywords.slice(0, 1), ['rate limit']);
  assert.equal(read(dir, 'limits.json').meta.keywords.length, 3);
  assert.deepEqual(read(dir, 'tides.json').meta.keywords, ['harbour']);
  assert.match(r.stderr, /tides\.json: left as it is, as meta\.keywordsManual is true/);
  const again = await call(dir, ['keywords', 'docs', '--write', '--top', '3']);
  assert.doesNotMatch(again.stderr, /limits\.json: meta\.keywords written/);
});

test('the standalone page writes meta.keywords escaped, and the feed carries them as categories', async () => {
  assert.equal(keywordsTag({ meta: { keywords: ['rate limit', '<b>"x" & y</b>', 'rate limit', ' '] }, blocks: [] }), '<meta name="keywords" content="rate limit, &#60;b&#62;&#34;x&#34; &#38; y&#60;/b&#62;">');
  assert.equal(keywordsTag({ meta: {}, blocks: [] }), '');
  const dir = folder();
  await call(dir, ['keywords', 'docs', '--write', '--top', '2']);
  const atom = await call(dir, ['feed', 'docs', '--base-url', 'https://example.org/']);
  assert.equal(atom.status, 0, atom.stderr);
  assert.match(atom.stdout, /<category term="rate limit"\/>/);
  const json = JSON.parse((await call(dir, ['feed', 'docs', '--base-url', 'https://example.org/', '--format', 'json'])).stdout);
  assert.deepEqual(json.items.find((i) => i.url.endsWith('limits.html')).tags, read(dir, 'limits.json').meta.keywords);
});

// Needs @portable-doc/react built (npm run react:build), as every render --standalone test does.
test('render --standalone writes the keywords meta tag in the head', async () => {
  const dir = folder();
  const d = read(dir, 'limits.json');
  d.meta.keywords = ['rate limit', 'a "quoted" <term>'];
  fs.writeFileSync(path.join(dir, 'docs', 'limits.json'), `${JSON.stringify(d, null, 2)}\n`);
  const r = await call(dir, ['render', 'docs/limits.json', '--format', 'html', '--standalone']);
  assert.equal(r.status, 0, r.stderr);
  const head = r.stdout.slice(0, r.stdout.indexOf('</head>'));
  assert.ok(head.includes('<meta name="keywords" content="rate limit, a &#34;quoted&#34; &#60;term&#62;">'), head);
});
