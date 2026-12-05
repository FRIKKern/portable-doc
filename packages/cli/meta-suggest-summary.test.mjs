// SPDX-License-Identifier: Apache-2.0
// portable-doc meta --suggest-summary: a doc's summary drafted from its own best-scored sentences, in the
// doc's order, never from code, tables or callouts; --write fills an empty summary and keeps a hand-written
// one unless --force; a long pick is cut at 600 characters after a whole word; the same run twice agrees.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { MAX_SUMMARY, cutSummary, suggestSummaries } from './summary-suggest.js';

const para = (text) => ({ type: 'paragraph', text });
const RATE = [
  'Welcome to the developer guide for the service.',
  'Every account has a rate limit of 100 requests a minute and a daily quota of 10000 requests.',
  'The team behind the service started in a small office.',
  'Past the rate limit or the quota, the service answers 429 until the limit and quota reset.',
];
const RATE_DOC = {
  title: 'Rate limits',
  blocks: [
    { type: 'heading', level: 1, text: 'Rate limits and quotas' },
    para(RATE[0]),
    para(RATE[1]),
    { type: 'code', language: 'sh', code: 'Rate limit quota. Rate limit quota rate limit quota X-RateLimit-Remaining.' },
    para(RATE[2]),
    { type: 'table', rows: [['Plan quota limit', 'Rate limit quota'], ['Burst quota limit rate', 'Rate limit quota']] },
    { type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Rate limit quota rate limit quota in a callout.' }] },
    para(RATE[3]),
  ],
};
const DOCS = {
  'rate.json': RATE_DOC,
  'billing.json': { title: 'Billing', meta: { summary: 'How invoices work, written by hand.' }, blocks: [para('The service sends an invoice each month.'), para('Pay the invoice by bank transfer within thirty days.')] },
  'empty.json': { title: 'Empty', meta: { summary: '  ' }, blocks: [para('The office opens at nine.'), para('Visitors sign in at the desk by the door.')] },
};

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meta-suggest-'));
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

test('a doc about rate limits gets its two rate limit and quota sentences, in document order, never code, table or callout text', async () => {
  const dir = folder();
  const r = await call(dir, ['meta', 'docs/rate.json', '--suggest-summary']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${RATE[1]} ${RATE[3]}\n`);
  for (const word of ['X-RateLimit', 'Burst', 'Plan quota', 'callout']) assert.ok(!r.stdout.includes(word), `picked ${word}`);
  const [row] = suggestSummaries([{ file: 'rate.json', doc: RATE_DOC }], { sentences: 1 });
  assert.equal(row.summary, RATE[1]);
});

test('a folder prints one line per doc, and two runs print the same bytes', async () => {
  const dir = folder();
  const first = await call(dir, ['meta', 'docs', '--suggest-summary']);
  const second = await call(dir, ['meta', 'docs', '--suggest-summary']);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout, second.stdout);
  assert.deepEqual(first.stdout.trim().split('\n').map((l) => l.split(': ')[0]), ['docs/billing.json', 'docs/empty.json', 'docs/rate.json'].map((f) => path.normalize(f)));
});

test('a tie goes to the earlier sentence', () => {
  const doc = { blocks: [para('Boats float well in the harbour.'), para('Well, in the harbour boats float.'), para('Gulls.')] };
  assert.equal(suggestSummaries([{ file: 'a.json', doc }], { sentences: 1 })[0].summary, 'Boats float well in the harbour.');
});

test('--write fills an empty summary and keeps a hand-written one unless --force', async () => {
  const dir = folder();
  const r = await call(dir, ['meta', 'docs', '--suggest-summary', '--write']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(read(dir, 'rate.json').meta.summary, `${RATE[1]} ${RATE[3]}`);
  assert.equal(read(dir, 'empty.json').meta.summary, 'The office opens at nine. Visitors sign in at the desk by the door.');
  assert.equal(read(dir, 'billing.json').meta.summary, 'How invoices work, written by hand.');
  assert.match(r.stderr, /billing\.json: kept its own summary; --force replaces it/);
  assert.match(r.stdout, /2 summaries written\n$/);
  const forced = await call(dir, ['meta', 'docs/billing.json', '--suggest-summary', '--write', '--force', '--sentences', '1']);
  assert.equal(forced.status, 0, forced.stderr);
  assert.notEqual(read(dir, 'billing.json').meta.summary, 'How invoices work, written by hand.');
  assert.match(forced.stdout, /How invoices work, written by hand\. -> /);
  const bad = await call(dir, ['meta', 'docs', '--suggest-summary', '--force']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--force goes with --write/);
});

test('a 700-character pick is cut at 600 after a whole word', () => {
  const long = `${'Harbour pilots guide every ferry past the north pier at dawn '.repeat(12).trim()}.`;
  assert.ok(long.length > 700);
  const cut = cutSummary(long);
  assert.ok(cut.length <= MAX_SUMMARY, `${cut.length} characters`);
  assert.ok(cut.endsWith('…'));
  const kept = cut.slice(0, -1);
  assert.ok(long.startsWith(kept) && long[kept.length] === ' ', 'cut inside a word');
  assert.ok(kept.length > MAX_SUMMARY - 20);
  const [row] = suggestSummaries([{ file: 'long.json', doc: { blocks: [para(long), para('Short.')] } }], { sentences: 2 });
  assert.equal(row.summary, cut);
});
