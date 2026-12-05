// SPDX-License-Identifier: Apache-2.0
// portable-doc tags --suggest: an untagged doc gets the folder's tags whose docs share its words, scored,
// and --apply adds them to meta.tags; lint.tags limits what is suggested; no model, so the same run twice agrees.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { suggestTags } from './tags-suggest.js';

const doc = (title, text, tags) => ({ title, ...(tags ? { meta: { tags } } : {}), blocks: [{ type: 'heading', level: 1, text: title }, { type: 'paragraph', text }] });
const DOCS = {
  'users.json': doc('Users endpoint', 'The users endpoint returns JSON. Send a GET request with your token to the endpoint.', ['api']),
  'orders.json': doc('Orders endpoint', 'The orders endpoint takes a POST request with a JSON body and your token.', ['api']),
  'search.json': doc('Search endpoint', 'Call the search endpoint with a GET request; the JSON response pages results.', ['api']),
  'garden.json': doc('Watering plants', 'Water the tomato plants each morning and mulch the beds in summer.', ['garden']),
  'items.json': doc('Items endpoint', 'The items endpoint answers a GET request with JSON; send your token.', ['draft']),
  'invoices.json': doc('Invoices endpoint', 'The invoices endpoint returns JSON for a GET request with your token; send the token to the endpoint.'),
  'billing.json': doc('Billing', 'Invoices go out monthly by post. Pay by bank transfer within thirty days.'),
};

function folder(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tags-suggest-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
  for (const [name, d] of Object.entries(DOCS)) fs.writeFileSync(path.join(dir, 'docs', name), `${JSON.stringify(d, null, 2)}\n`);
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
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
const rows = () => suggestTags(Object.entries(DOCS).map(([name, d]) => ({ file: name, doc: d })));

test('an untagged endpoint doc gets api above the threshold; the billing doc does not', () => {
  const out = rows();
  assert.deepEqual(out.map((r) => r.doc), ['invoices.json', 'billing.json']);
  const api = out[0].tags.find((t) => t.tag === 'api');
  assert.ok(api && api.score >= 0.3, JSON.stringify(out[0]));
  assert.equal(out[0].tags[0].tag, 'api');
  assert.ok(!out[1].tags.some((t) => t.tag === 'api'), JSON.stringify(out[1]));
});

test('the command prints scores, the same on every run, and writes nothing without --apply', async () => {
  const dir = folder();
  const a = await call(dir, ['tags', 'docs', '--suggest']);
  const b = await call(dir, ['tags', 'docs', '--suggest']);
  assert.equal(a.status, 0, a.stderr);
  assert.equal(a.stdout, b.stdout);
  assert.match(a.stdout, /docs[/\\]invoices\.json\n {2}[01]\.\d\d {2}api\n/);
  assert.match(a.stdout, /docs[/\\]billing\.json\n(?!.*api)/);
  assert.deepEqual(read(dir, 'invoices.json'), DOCS['invoices.json']);
});

test('--apply adds the tag after those a doc has; --dry-run prints it only', async () => {
  const dir = folder();
  const dry = await call(dir, ['tags', 'docs', '--suggest', '--apply', '--dry-run']);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /invoices\.json: \/meta\/tags: \+ api\n/);
  assert.match(dry.stdout, /nothing written/);
  assert.deepEqual(read(dir, 'invoices.json'), DOCS['invoices.json']);
  const done = await call(dir, ['tags', 'docs', '--suggest', '--apply']);
  assert.equal(done.status, 0, done.stderr);
  assert.ok(read(dir, 'invoices.json').meta.tags.includes('api'));
  const items = await call(dir, ['tags', 'docs', '--suggest', '--all', '--apply', '--top', '1', '--min-score', '0.2']);
  assert.equal(items.status, 0, items.stderr);
  assert.deepEqual(read(dir, 'items.json').meta.tags, ['draft', 'api']);
});

test('a tag outside lint.tags is never suggested', async () => {
  const all = rows().concat(suggestTags(Object.entries(DOCS).map(([name, d]) => ({ file: name, doc: d })), { all: true, minScore: 0 }));
  assert.ok(all.some((r) => r.tags.some((t) => t.tag === 'draft')), 'draft scores without a policy');
  const dir = folder({ lint: { tags: ['api', 'garden'] } });
  const r = await call(dir, ['tags', 'docs', '--suggest', '--all', '--min-score', '0']);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /draft/);
  assert.match(r.stdout, /api/);
});

test('--apply and the rest go with --suggest only', async () => {
  const dir = folder();
  for (const args of [['--apply'], ['--top', '2'], ['--suggest', '--json'], ['--suggest', '--dry-run'], ['--suggest', '--min-score', '2']]) {
    const r = await call(dir, ['tags', 'docs', ...args]);
    assert.equal(r.status, 2, args.join(' '));
  }
});
