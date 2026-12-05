// SPDX-License-Identifier: Apache-2.0
// The suggest tool gives the tags portable-doc tags --suggest lists and the summary portable-doc
// meta --suggest-summary drafts for a folder holding the same docs, from the same functions; what
// leaves the other key out, and nothing is written. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-suggest-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', value: text }] });
const doc = (title, tags, ...texts) => ({ title, ...(tags ? { meta: { tags } } : {}), blocks: [{ type: 'heading', level: 1, text: title }, ...texts.map(para)] });
const docs = [
  { name: 'billing/invoices.json', doc: doc('Invoices', ['billing'], 'Every invoice lists the plan, the seats and the tax.', 'An invoice is sent on the first day of the month.') },
  { name: 'billing/refunds.json', doc: doc('Refunds', ['billing', 'support'], 'A refund goes back to the card the invoice was paid with.', 'Ask support for a refund within thirty days.') },
  { name: 'ops/pager.json', doc: doc('Pager', ['ops'], 'The pager wakes the person on call when a server falls over.', 'Hand the pager over every Monday morning.') },
  { name: 'taxes.json', doc: doc('Taxes', null, 'The tax on an invoice follows the country of the card.', 'A refund gives the tax back too.', 'Seats bought mid-month are billed on the next invoice.') },
];
const dir = path.join(tmp, 'docs');
for (const { name, doc: d } of docs) {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), JSON.stringify(d));
}
const bytes = () => docs.map(({ name }) => fs.readFileSync(path.join(dir, name), 'utf8'));
const before = bytes();
const rel = (file) => path.relative(dir, path.resolve(file)).split(path.sep).join('/');

async function cli(args) {
  let stdout = '';
  const io = { stdout: (x) => void (stdout += x), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  assert.equal(await main(args, io), 0);
  return stdout;
}

/** tags --suggest on the folder, as { name: [{ tag, score }] }. */
async function cliTags(extra = []) {
  const rows = {};
  let at;
  for (const line of (await cli(['tags', dir, '--suggest', ...extra])).split('\n')) {
    const scored = /^ {2}(\d\.\d\d) {2}(.+)$/.exec(line);
    if (scored) rows[at].push({ tag: scored[2], score: Number(scored[1]) });
    else if (line && !line.startsWith('  ')) rows[(at = rel(line))] = [];
  }
  return rows;
}

/** meta --suggest-summary on the folder, as { name: summary }. */
async function cliSummaries() {
  const rows = {};
  for (const line of (await cli(['meta', dir, '--suggest-summary'])).trimEnd().split('\n')) {
    const cut = line.indexOf(': ');
    rows[rel(line.slice(0, cut))] = line.slice(cut + 2);
  }
  return rows;
}

const suggest = async (args) => (await callTool({}, 'suggest', { docs, ...args })).structuredContent.docs;

test("the untagged doc's tags and scores are those tags --suggest lists, and its summary the one meta --suggest-summary drafts", async () => {
  // Short docs share few words, so the least score is 0.1 on both sides.
  const rows = await suggest({ min_score: 0.1 });
  assert.deepEqual(rows.map((r) => r.name), docs.map((d) => d.name));
  const taxes = rows.find((r) => r.name === 'taxes.json');
  assert.deepEqual(taxes.tags.map((t) => t.tag), ['billing', 'support']);
  const tags = await cliTags(['--min-score', '0.1']);
  assert.deepEqual(Object.keys(tags), ['taxes.json']);
  assert.deepEqual(taxes.tags, tags['taxes.json']);
  // A doc that has tags gets none without all.
  for (const r of rows) if (r.name !== 'taxes.json') assert.deepEqual(r.tags, []);
  const summaries = await cliSummaries();
  for (const r of rows) assert.equal(r.summary, summaries[r.name], r.name);
  assert.notEqual(taxes.summary, '');
});

test('all, top and min_score give what tags --suggest --all --top --min-score gives', async () => {
  const rows = await suggest({ what: 'tags', all: true, top: 1, min_score: 0 });
  const tags = await cliTags(['--all', '--top', '1', '--min-score', '0']);
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.name, r.tags])), tags);
});

test('what tags gives no summary, what summary gives no tags, and sentences is meta --sentences', async () => {
  for (const r of await suggest({ what: 'tags' })) assert.deepEqual(Object.keys(r), ['name', 'tags']);
  const rows = await suggest({ what: 'summary', sentences: 1 });
  for (const r of rows) assert.deepEqual(Object.keys(r), ['name', 'summary']);
  const one = {};
  for (const line of (await cli(['meta', dir, '--suggest-summary', '--sentences', '1'])).trimEnd().split('\n')) one[rel(line.slice(0, line.indexOf(': ')))] = line.slice(line.indexOf(': ') + 2);
  for (const r of rows) assert.equal(r.summary, one[r.name], r.name);
});

test('nothing is written: the docs sent and the files are as they were', async () => {
  const sent = JSON.stringify(docs);
  await suggest({ all: true, min_score: 0 });
  assert.equal(JSON.stringify(docs), sent);
  assert.deepEqual(bytes(), before);
});

test('a bad what, top, min_score or sentences, and a name used twice, are InvalidParams', async () => {
  for (const [args, message] of [
    [{ what: 'title' }, /what must be tags, summary or both/],
    [{ top: 11 }, /top must be a whole number from 1 to 10/],
    [{ min_score: 2 }, /min_score must be a number from 0 to 1/],
    [{ sentences: 0 }, /sentences must be a whole number from 1 to 10/],
    [{ docs: [docs[0], docs[0]] }, /already the name of an earlier doc/],
  ]) {
    await assert.rejects(callTool({}, 'suggest', { docs, ...args }), (error) => error.code === ErrorCode.InvalidParams && message.test(error.message));
  }
});
